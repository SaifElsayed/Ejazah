// 006:T036 (B-MW; ADR 0028 D1–D3, D5; SRS DEC-121 to DEC-125; ERD changelog rows 93 to 96, §15 rules
// 95 to 100) — the migration `<stamp>_multiple_weekly_times` over the real tables:
//
//   - RULE 95: `enrollment_slots`, one row per weekly time of an enrollment: never two current times
//     on one day (a partial unique over the rows not replaced; the slot's stored day, the teacher's
//     zone); a replaced time frees its day; `held_until_at` only on a replaced time; the day 0–6
//     and the position 1–7; DELETE and TRUNCATE refused to the application role, a replacement
//     written by UPDATE; the back-fill, every
//     enrollment at position 1 with its slot's day, as the migration writes it, over temporary
//     tables that shadow the real ones in this transaction;
//   - RULE 96: `slot_holds.group_id`: a hold inserted with no group is its own group; one active
//     group per student (the per-student unique moved to the lead hold, `id = group_id`); a follower
//     joins its lead's group on another slot; the per-slot unique unchanged; a group names a hold;
//     the back-fill `group_id = id`, as the migration writes it;
//   - RULES 97 TO 99: `enrollment_time_requests`: one open request per enrollment; the replaced time
//     set exactly on a swap's kinds; the close's instant set exactly when the request is no longer
//     open; the administrator's return, its instant, its administrator and its reason set together,
//     the reason 1 to 500 characters and not blank; DELETE and TRUNCATE refused;
//   - RULE 100: `programmes`' preferences, information only: the length 30, 45 or 60, the count at
//     least 1, both NULL by default.
//
// As free-assessment-schema.spec.ts: each probe first writes the rows the rule admits, so a refusal
// is the rule and not a broken row; every probe runs as the application role in a rolled-back
// transaction.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  attempt,
  connectAsApplication,
  type Db,
  inRollback,
  insertRow,
  insertStatement,
  makeAdmin,
  makeEnrollment,
  makeOffer,
  makeUser,
  SQLSTATE,
} from './harness';

const FOREIGN_KEY_VIOLATION = '23503';

let db: Db;

beforeAll(async () => {
  db = await connectAsApplication();
});

afterAll(async () => {
  await db?.end();
});

/** One row written under a savepoint; `RETURNING id` dropped for a table keyed otherwise. */
async function tryRow(
  probe: Db,
  table: string,
  values: Readonly<Record<string, unknown>>,
): Promise<string | null> {
  const { sql, params } = await insertStatement(probe, table, values);
  return attempt(probe, sql, params);
}

/** A weekly slot of `teacherId` on `day` (the teacher's zone, as every slot of an enrollment). */
function slotOf(probe: Db, teacherId: string, day: number, start = '09:00:00'): Promise<string> {
  return insertRow(probe, 'availability_slots', {
    teacher_user_id: teacherId,
    day_of_week: day,
    start_time_local: start,
    duration_minutes: 60,
    timezone: 'Africa/Cairo',
    is_active: true,
  });
}

/** The columns of one weekly time of `enrollmentId`. */
function timeOf(
  enrollmentId: string,
  slotId: string,
  day: number,
  position: number,
): Record<string, unknown> {
  return { enrollment_id: enrollmentId, slot_id: slotId, day_of_week: day, position };
}

describe('rule 95: an enrollment’s weekly times, never two on one day', () => {
  it('takes one current time a day, refuses a second on the same day, and frees the day once replaced', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId, teacherId } = await makeEnrollment(probe);
      const sunday = await slotOf(probe, teacherId, 0, '09:00:00');
      const sundayLater = await slotOf(probe, teacherId, 0, '18:00:00');
      const tuesday = await slotOf(probe, teacherId, 2);
      const first = await insertRow(probe, 'enrollment_slots', timeOf(enrollmentId, sunday, 0, 1));
      expect(
        await tryRow(probe, 'enrollment_slots', timeOf(enrollmentId, tuesday, 2, 2)),
      ).toBeNull();
      expect(await tryRow(probe, 'enrollment_slots', timeOf(enrollmentId, sundayLater, 0, 3))).toBe(
        SQLSTATE.uniqueViolation,
      );
      await probe.query('UPDATE enrollment_slots SET replaced_at = now() WHERE id = $1', [first]);
      expect(
        await tryRow(probe, 'enrollment_slots', timeOf(enrollmentId, sundayLater, 0, 3)),
      ).toBeNull();
    });
  });

  it('takes the same day on two enrollments', async () => {
    await inRollback(db, async (probe) => {
      const one = await makeEnrollment(probe);
      const two = await makeEnrollment(probe);
      const slotOne = await slotOf(probe, one.teacherId, 4);
      const slotTwo = await slotOf(probe, two.teacherId, 4);
      expect(
        await tryRow(probe, 'enrollment_slots', timeOf(one.enrollmentId, slotOne, 4, 1)),
      ).toBeNull();
      expect(
        await tryRow(probe, 'enrollment_slots', timeOf(two.enrollmentId, slotTwo, 4, 1)),
      ).toBeNull();
    });
  });

  it('refuses a day outside 0–6 and a position outside 1–7, and takes each edge', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId, teacherId } = await makeEnrollment(probe);
      const slotId = await slotOf(probe, teacherId, 0);
      const row = (day: number, position: number) =>
        tryRow(probe, 'enrollment_slots', timeOf(enrollmentId, slotId, day, position));
      expect(await row(-1, 1)).toBe(SQLSTATE.checkViolation);
      expect(await row(7, 1)).toBe(SQLSTATE.checkViolation);
      expect(await row(0, 0)).toBe(SQLSTATE.checkViolation);
      expect(await row(0, 8)).toBe(SQLSTATE.checkViolation);
      expect(await row(0, 1)).toBeNull();
      expect(await row(6, 7)).toBeNull();
    });
  });

  it('refuses a time of no enrollment and a time of no slot', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId, teacherId } = await makeEnrollment(probe);
      const slotId = await slotOf(probe, teacherId, 1);
      expect(await tryRow(probe, 'enrollment_slots', timeOf(randomUUID(), slotId, 1, 1))).toBe(
        FOREIGN_KEY_VIOLATION,
      );
      expect(
        await tryRow(probe, 'enrollment_slots', timeOf(enrollmentId, randomUUID(), 1, 1)),
      ).toBe(FOREIGN_KEY_VIOLATION);
    });
  });

  it('holds `held_until_at` only on a replaced time, NULL by default (Q-a1 (a))', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId, teacherId } = await makeEnrollment(probe);
      const monday = await slotOf(probe, teacherId, 1);
      const thursday = await slotOf(probe, teacherId, 4);
      const until = '2026-12-13T17:00:00Z';
      expect(
        await tryRow(probe, 'enrollment_slots', {
          ...timeOf(enrollmentId, monday, 1, 1),
          held_until_at: until,
        }),
      ).toBe(SQLSTATE.checkViolation);
      const id = await insertRow(probe, 'enrollment_slots', timeOf(enrollmentId, thursday, 4, 1));
      const { rows } = await probe.query<{ held_until_at: Date | null }>(
        'SELECT held_until_at FROM enrollment_slots WHERE id = $1',
        [id],
      );
      expect(rows[0]?.held_until_at).toBeNull();
      expect(
        await attempt(
          probe,
          'UPDATE enrollment_slots SET replaced_at = now(), held_until_at = $2 WHERE id = $1',
          [id, until],
        ),
      ).toBeNull();
      expect(
        await attempt(probe, 'UPDATE enrollment_slots SET replaced_at = NULL WHERE id = $1', [id]),
      ).toBe(SQLSTATE.checkViolation);
    });
  });

  it('refuses the application role a DELETE and a TRUNCATE, and takes a replacement', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId, teacherId } = await makeEnrollment(probe);
      const slotId = await slotOf(probe, teacherId, 3);
      const id = await insertRow(probe, 'enrollment_slots', timeOf(enrollmentId, slotId, 3, 1));
      expect(await attempt(probe, 'DELETE FROM enrollment_slots WHERE id = $1', [id])).toBe(
        SQLSTATE.insufficientPrivilege,
      );
      expect(await attempt(probe, 'TRUNCATE enrollment_slots')).toBe(
        SQLSTATE.insufficientPrivilege,
      );
      expect(
        await attempt(probe, 'UPDATE enrollment_slots SET replaced_at = now() WHERE id = $1', [id]),
      ).toBeNull();
    });
  });
});

/** The migration's own text: its back-fills are run as written. */
function migrationText(): string {
  const root = join(import.meta.dirname, '../../prisma/migrations');
  const folder = readdirSync(root).find((name) => name.endsWith('_multiple_weekly_times'));
  if (folder === undefined) throw new Error('No migration named <stamp>_multiple_weekly_times');
  return readFileSync(join(root, folder, 'migration.sql'), 'utf8');
}

function statementOf(pattern: RegExp): string {
  const found = migrationText().match(pattern);
  if (found === null)
    throw new Error(`The migration holds no statement matching ${String(pattern)}`);
  return found[0];
}

async function plant(probe: Db, table: string, row: Record<string, unknown>): Promise<void> {
  const columns = Object.keys(row);
  await probe.query(
    `INSERT INTO pg_temp.${table} (${columns.join(', ')}) VALUES (${columns
      .map((_, index) => `$${String(index + 1)}`)
      .join(', ')})`,
    Object.values(row),
  );
}

describe('rule 95: the back-fill, every enrollment at position 1, as the migration writes it', () => {
  it('writes each enrollment’s own slot and its day at position 1, once, and skips one already written', async () => {
    const backfill = statementOf(/INSERT INTO "enrollment_slots"[\s\S]*?;/);
    await inRollback(db, async (probe) => {
      // Temporary tables with the columns the statement reads and writes shadow the real ones for
      // this transaction (the temporary schema is searched first).
      await probe.query(
        `CREATE TEMPORARY TABLE enrollments (id uuid, slot_id uuid) ON COMMIT DROP`,
      );
      await probe.query(
        `CREATE TEMPORARY TABLE availability_slots (id uuid, day_of_week smallint) ON COMMIT DROP`,
      );
      await probe.query(`CREATE TEMPORARY TABLE enrollment_slots (
          id uuid DEFAULT gen_random_uuid(), enrollment_id uuid, slot_id uuid, day_of_week smallint,
          position smallint, created_at timestamptz DEFAULT now(), updated_at timestamptz)
          ON COMMIT DROP`);
      const [first, second, written] = [randomUUID(), randomUUID(), randomUUID()];
      const [sunday, wednesday, saturday] = [randomUUID(), randomUUID(), randomUUID()];
      await plant(probe, 'availability_slots', { id: sunday, day_of_week: 0 });
      await plant(probe, 'availability_slots', { id: wednesday, day_of_week: 3 });
      await plant(probe, 'availability_slots', { id: saturday, day_of_week: 6 });
      await plant(probe, 'enrollments', { id: first, slot_id: sunday });
      await plant(probe, 'enrollments', { id: second, slot_id: wednesday });
      await plant(probe, 'enrollments', { id: written, slot_id: saturday });
      await plant(probe, 'enrollment_slots', {
        enrollment_id: written,
        slot_id: saturday,
        day_of_week: 6,
        position: 1,
      });
      await probe.query(backfill);
      const { rows } = await probe.query<Record<string, unknown>>(
        `SELECT enrollment_id, slot_id, day_of_week, position, updated_at IS NOT NULL AS stamped
           FROM pg_temp.enrollment_slots ORDER BY day_of_week`,
      );
      expect(rows).toEqual([
        { enrollment_id: first, slot_id: sunday, day_of_week: 0, position: 1, stamped: true },
        { enrollment_id: second, slot_id: wednesday, day_of_week: 3, position: 1, stamped: true },
        { enrollment_id: written, slot_id: saturday, day_of_week: 6, position: 1, stamped: false },
      ]);
    });
  });
});

/** The columns of one hold of `studentId` on `slotId` for the offer's package. */
function holdOf(
  studentId: string,
  slotId: string,
  packageId: string,
  values: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    slot_id: slotId,
    student_user_id: studentId,
    package_id: packageId,
    session_count: 4,
    expires_at: '2026-12-02T10:15:00Z',
    ...values,
  };
}

describe('rule 96: grouped holds, one active group per student', () => {
  it('makes a hold inserted with no group its own group', async () => {
    await inRollback(db, async (probe) => {
      const offer = await makeOffer(probe);
      const studentId = await makeUser(probe, { gender: 'male' });
      const id = await insertRow(
        probe,
        'slot_holds',
        holdOf(studentId, offer.slotId, offer.packageId),
      );
      const { rows } = await probe.query<{ own: boolean }>(
        'SELECT group_id = id AS own FROM slot_holds WHERE id = $1',
        [id],
      );
      expect(rows).toEqual([{ own: true }]);
    });
  });

  it('takes followers in the lead’s group on other slots, and refuses a second group for the student', async () => {
    await inRollback(db, async (probe) => {
      const offer = await makeOffer(probe);
      const tuesday = await slotOf(probe, offer.teacherId, 2);
      const thursday = await slotOf(probe, offer.teacherId, 4);
      const saturday = await slotOf(probe, offer.teacherId, 6);
      const studentId = await makeUser(probe, { gender: 'male' });
      const lead = await insertRow(
        probe,
        'slot_holds',
        holdOf(studentId, offer.slotId, offer.packageId),
      );
      const follow = (slotId: string) =>
        tryRow(probe, 'slot_holds', holdOf(studentId, slotId, offer.packageId, { group_id: lead }));
      expect(await follow(tuesday)).toBeNull();
      expect(await follow(thursday)).toBeNull();
      expect(await tryRow(probe, 'slot_holds', holdOf(studentId, saturday, offer.packageId))).toBe(
        SQLSTATE.uniqueViolation,
      );
      await probe.query(
        `UPDATE slot_holds SET released_at = now(), release_reason = 'expired' WHERE group_id = $1`,
        [lead],
      );
      expect(
        await tryRow(probe, 'slot_holds', holdOf(studentId, saturday, offer.packageId)),
      ).toBeNull();
    });
  });

  it('keeps one active hold per slot across groups', async () => {
    await inRollback(db, async (probe) => {
      const offer = await makeOffer(probe);
      const tuesday = await slotOf(probe, offer.teacherId, 2);
      const one = await makeUser(probe, { gender: 'male' });
      const two = await makeUser(probe, { gender: 'male' });
      await insertRow(probe, 'slot_holds', holdOf(one, offer.slotId, offer.packageId));
      const lead = await insertRow(probe, 'slot_holds', holdOf(two, tuesday, offer.packageId));
      expect(
        await tryRow(
          probe,
          'slot_holds',
          holdOf(two, offer.slotId, offer.packageId, { group_id: lead }),
        ),
      ).toBe(SQLSTATE.uniqueViolation);
    });
  });

  it('refuses a group that names no hold', async () => {
    await inRollback(db, async (probe) => {
      const offer = await makeOffer(probe);
      const studentId = await makeUser(probe, { gender: 'male' });
      expect(
        await tryRow(
          probe,
          'slot_holds',
          holdOf(studentId, offer.slotId, offer.packageId, { group_id: randomUUID() }),
        ),
      ).toBe(FOREIGN_KEY_VIOLATION);
    });
  });

  it('back-fills every hold as its own group, as the migration writes it', async () => {
    const backfill = statementOf(/UPDATE "slot_holds"\s+SET "group_id" = "id"[\s\S]*?;/);
    await inRollback(db, async (probe) => {
      await probe.query(
        `CREATE TEMPORARY TABLE slot_holds (id uuid, group_id uuid) ON COMMIT DROP`,
      );
      const [one, two] = [randomUUID(), randomUUID()];
      await plant(probe, 'slot_holds', { id: one });
      await plant(probe, 'slot_holds', { id: two });
      await probe.query(backfill);
      const { rows } = await probe.query<{ own: boolean }>(
        'SELECT group_id = id AS own FROM pg_temp.slot_holds',
      );
      expect(rows).toEqual([{ own: true }, { own: true }]);
    });
  });
});

/** An enrollment with two weekly times and a free third slot of its teacher. */
async function requestWorld(probe: Db): Promise<{
  enrollmentId: string;
  timeId: string;
  proposedSlotId: string;
}> {
  const { enrollmentId, teacherId } = await makeEnrollment(probe);
  const sunday = await slotOf(probe, teacherId, 0);
  const timeId = await insertRow(probe, 'enrollment_slots', timeOf(enrollmentId, sunday, 0, 1));
  const proposedSlotId = await slotOf(probe, teacherId, 3);
  return { enrollmentId, timeId, proposedSlotId };
}

/** An open swap the student sent on `world`. */
function swapOf(
  world: Awaited<ReturnType<typeof requestWorld>>,
  values: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    enrollment_id: world.enrollmentId,
    sent_by: 'student',
    kind: 'swap',
    replaced_enrollment_slot_id: world.timeId,
    proposed_slot_id: world.proposedSlotId,
    state: 'open',
    answer_due_at: '2026-12-04T10:00:00Z',
    ...values,
  };
}

const CLOSED = { state: 'refused', closed_at: '2026-12-03T10:00:00Z' };

describe('rule 97: one open time request per enrollment', () => {
  it('refuses a second open request, and takes a new one once the first is closed', async () => {
    await inRollback(db, async (probe) => {
      const world = await requestWorld(probe);
      const first = await insertRow(probe, 'enrollment_time_requests', swapOf(world));
      expect(
        await tryRow(probe, 'enrollment_time_requests', swapOf(world, { sent_by: 'teacher' })),
      ).toBe(SQLSTATE.uniqueViolation);
      await probe.query(
        `UPDATE enrollment_time_requests SET state = 'accepted', closed_at = now() WHERE id = $1`,
        [first],
      );
      expect(
        await tryRow(probe, 'enrollment_time_requests', swapOf(world, { sent_by: 'teacher' })),
      ).toBeNull();
    });
  });

  it('takes an open request on each of two enrollments', async () => {
    await inRollback(db, async (probe) => {
      expect(
        await tryRow(probe, 'enrollment_time_requests', swapOf(await requestWorld(probe))),
      ).toBeNull();
      expect(
        await tryRow(probe, 'enrollment_time_requests', swapOf(await requestWorld(probe))),
      ).toBeNull();
    });
  });
});

describe('rule 98: a request’s replaced time, its close and the administrator’s return', () => {
  it('names the replaced time exactly on a swap’s kinds', async () => {
    await inRollback(db, async (probe) => {
      const world = await requestWorld(probe);
      const request = (values: Record<string, unknown>) =>
        tryRow(probe, 'enrollment_time_requests', swapOf(world, { ...CLOSED, ...values }));
      expect(await request({ kind: 'swap' })).toBeNull();
      expect(await request({ kind: 'next_swap' })).toBeNull();
      expect(await request({ kind: 'next_add', replaced_enrollment_slot_id: null })).toBeNull();
      expect(await request({ kind: 'swap', replaced_enrollment_slot_id: null })).toBe(
        SQLSTATE.checkViolation,
      );
      expect(await request({ kind: 'next_swap', replaced_enrollment_slot_id: null })).toBe(
        SQLSTATE.checkViolation,
      );
      expect(await request({ kind: 'next_add' })).toBe(SQLSTATE.checkViolation);
    });
  });

  it('sets the close’s instant exactly when the request is no longer open', async () => {
    await inRollback(db, async (probe) => {
      const world = await requestWorld(probe);
      const request = (values: Record<string, unknown>) =>
        tryRow(probe, 'enrollment_time_requests', swapOf(world, values));
      for (const state of ['accepted', 'refused', 'withdrawn', 'expired', 'cancelled']) {
        expect(await request({ state }), state).toBe(SQLSTATE.checkViolation);
        expect(await request({ state, closed_at: '2026-12-03T10:00:00Z' }), state).toBeNull();
      }
      expect(await request({ closed_at: '2026-12-03T10:00:00Z' })).toBe(SQLSTATE.checkViolation);
    });
  });

  it('sets the return’s instant, administrator and reason together, the reason 1 to 500 and not blank', async () => {
    await inRollback(db, async (probe) => {
      const world = await requestWorld(probe);
      const adminId = await makeAdmin(probe);
      const returned = {
        returned_at: '2026-12-05T10:00:00Z',
        returned_by_admin_id: adminId,
        return_reason: 'The teacher asked by mistake',
      };
      const request = (values: Record<string, unknown>) =>
        tryRow(probe, 'enrollment_time_requests', swapOf(world, { ...CLOSED, ...values }));
      expect(await request(returned)).toBeNull();
      for (const missing of Object.keys(returned)) {
        expect(await request({ ...returned, [missing]: null }), missing).toBe(
          SQLSTATE.checkViolation,
        );
      }
      expect(await request({ ...returned, return_reason: '   ' })).toBe(SQLSTATE.checkViolation);
      expect(await request({ ...returned, return_reason: 'x'.repeat(501) })).toBe(
        SQLSTATE.checkViolation,
      );
      expect(await request({ ...returned, return_reason: 'x'.repeat(500) })).toBeNull();
    });
  });

  it('counts a request by default and refuses a kind or a state outside its enum', async () => {
    await inRollback(db, async (probe) => {
      const world = await requestWorld(probe);
      const id = await insertRow(probe, 'enrollment_time_requests', swapOf(world));
      const { rows } = await probe.query<{ is_counted: boolean }>(
        'SELECT is_counted FROM enrollment_time_requests WHERE id = $1',
        [id],
      );
      expect(rows).toEqual([{ is_counted: true }]);
      expect(
        await tryRow(probe, 'enrollment_time_requests', swapOf(world, { ...CLOSED, kind: 'add' })),
      ).toBe('22P02');
      expect(
        await tryRow(
          probe,
          'enrollment_time_requests',
          swapOf(world, { ...CLOSED, state: 'lapsed' }),
        ),
      ).toBe('22P02');
    });
  });
});

describe('rule 99: a time request is kept', () => {
  it('refuses the application role a DELETE and a TRUNCATE, and takes a close', async () => {
    await inRollback(db, async (probe) => {
      const id = await insertRow(
        probe,
        'enrollment_time_requests',
        swapOf(await requestWorld(probe)),
      );
      expect(await attempt(probe, 'DELETE FROM enrollment_time_requests WHERE id = $1', [id])).toBe(
        SQLSTATE.insufficientPrivilege,
      );
      expect(await attempt(probe, 'TRUNCATE enrollment_time_requests')).toBe(
        SQLSTATE.insufficientPrivilege,
      );
      expect(
        await attempt(
          probe,
          `UPDATE enrollment_time_requests SET state = 'withdrawn', closed_at = now(), is_counted = false
            WHERE id = $1`,
          [id],
        ),
      ).toBeNull();
    });
  });
});

const RECITATION = {
  track: 'recitation',
  teacher_share_percent: 70,
  assessment_teacher_percent: 70,
  half_release_percent: null,
};

describe('rule 100: a programme’s preferences, information only', () => {
  it('leaves both NULL by default, takes 30, 45 or 60 and a count of at least 1, and refuses the rest', async () => {
    await inRollback(db, async (probe) => {
      const programme = async (values: Record<string, unknown>) => {
        const { enrollmentId } = await makeEnrollment(probe);
        const { sql, params } = await insertStatement(probe, 'programmes', {
          enrollment_id: enrollmentId,
          state: 'awaiting_offer',
          ...RECITATION,
          ...values,
        });
        return attempt(probe, sql.replace(/ RETURNING id$/, ''), params);
      };
      const { enrollmentId } = await makeEnrollment(probe);
      const { sql, params } = await insertStatement(probe, 'programmes', {
        enrollment_id: enrollmentId,
        state: 'awaiting_offer',
        ...RECITATION,
      });
      await probe.query(sql.replace(/ RETURNING id$/, ''), params);
      const { rows } = await probe.query(
        `SELECT preferred_duration_minutes, preferred_session_count FROM programmes
          WHERE enrollment_id = $1`,
        [enrollmentId],
      );
      expect(rows).toEqual([{ preferred_duration_minutes: null, preferred_session_count: null }]);
      for (const minutes of [30, 45, 60]) {
        expect(
          await programme({ preferred_duration_minutes: minutes }),
          String(minutes),
        ).toBeNull();
      }
      expect(await programme({ preferred_duration_minutes: 40 })).toBe(SQLSTATE.checkViolation);
      expect(await programme({ preferred_session_count: 1 })).toBeNull();
      expect(await programme({ preferred_session_count: 0 })).toBe(SQLSTATE.checkViolation);
    });
  });
});
