// 006:T024 (B-FA; SRS DEC-115 to DEC-118; ERD changelog rows 86 to 90, §15 rules 88 to 93) — the
// migration `20261130235000_free_assessment_and_recitation_programme` over the real tables:
//
//   - RULE 88: one open free offer per track (a partial unique); the end's instant and reason set
//     together, the administrator named exactly for `admin`; `ends_at` after the start; the period's
//     days NULL exactly for `none`, else 1 to 365; DELETE, TRUNCATE and UPDATE of any column but the
//     end's refused to the application role, the end's columns admitted; the starting administrator
//     must exist;
//   - RULE 89: a programme names a free offer exactly when its assessment is `free`, `paid` by
//     default; a return's instant and reason set together;
//   - RULE 90: the three rates each 0 to 100, the half NULL exactly on a recitation programme; the
//     back-fill takes them from the first processed assessment order only, and its guard stops on a
//     programme with no such order (the owner's Q-d1), both run as the migration writes them over
//     temporary tables that shadow the real ones in this transaction;
//   - RULE 91: the «did not happen» claim's four columns set together, its reason 1 to 500 and not
//     blank, its party a `role`; the answer and its instant set together, only on a claim (Q-d4 (a));
//   - RULE 92: a programme package on the recitation track admitted, the other shape unchanged; a
//     programme's track the enrollment's (the composite foreign key, ADR 0027); a recitation
//     programme in full only with no month count, an ijazah-track one by months as before (Q-d2 (b));
//   - RULE 93 as amended (B-FA lane r2, 2026-12-01; changelog row 92): `programmes.renewal_enabled`
//     on by default on every new programme, and no package carries a switch any more;
//   - `cancellation_reason` takes `assessment_not_suitable`.
//
// As makeup-times-schema.spec.ts: each probe first writes the rows the rule admits, so a refusal is
// the rule and not a broken row; every probe runs as the application role in a rolled-back
// transaction. Observed red: every case on this database before the migration.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
  makeSession,
  makeSubject,
  makeUser,
  SQLSTATE,
} from './harness';

let db: Db;

beforeAll(async () => {
  db = await connectAsApplication();
});

afterAll(async () => {
  await db?.end();
});

/** One row written under a savepoint, with no `RETURNING id` (a programme is keyed by its enrollment). */
async function tryRow(
  probe: Db,
  table: string,
  values: Readonly<Record<string, unknown>>,
): Promise<string | null> {
  const { sql, params } = await insertStatement(probe, table, values);
  return attempt(probe, sql.replace(/ RETURNING id$/, ''), params);
}

const STARTED_AT = '2026-12-01T08:00:00Z';
const COUNTS = JSON.stringify({ count: 1, every_days: 1, daily_cap: 20 });

/** The columns of an open offer on `track`, started by `adminId`, with no period. */
function openOffer(adminId: string, track = 'recitation'): Record<string, unknown> {
  return {
    track,
    started_at: STARTED_AT,
    started_by: adminId,
    period_mode: 'none',
    started_with: COUNTS,
  };
}

const ENDED_BY_ADMIN = { ended_at: '2026-12-02T08:00:00Z', end_reason: 'admin' };

describe('rule 88: one open free offer per track', () => {
  it('admits one open offer on each track and a new one once the old has ended', async () => {
    await inRollback(db, async (probe) => {
      const adminId = await makeAdmin(probe);
      // An open offer a committed probe left would answer for its track; none may stand.
      const { rows } = await probe.query<{ track: string }>(
        'SELECT track FROM free_assessment_offers WHERE ended_at IS NULL',
      );
      const free = ['recitation', 'ijazah_track'].filter(
        (track) => !rows.some((row) => row.track === track),
      );
      expect(free).toEqual(['recitation', 'ijazah_track']);
      const first = await insertRow(probe, 'free_assessment_offers', openOffer(adminId));
      expect(
        await tryRow(probe, 'free_assessment_offers', openOffer(adminId, 'ijazah_track')),
      ).toBeNull();
      expect(await tryRow(probe, 'free_assessment_offers', openOffer(adminId))).toBe(
        SQLSTATE.uniqueViolation,
      );
      await probe.query(
        `UPDATE free_assessment_offers SET ended_at = $2, ended_by = $3, end_reason = 'admin'
          WHERE id = $1`,
        [first, ENDED_BY_ADMIN.ended_at, adminId],
      );
      expect(await tryRow(probe, 'free_assessment_offers', openOffer(adminId))).toBeNull();
    });
  });
});

describe('rule 88: an offer’s end, end date and period', () => {
  it('sets the end’s instant and reason together, naming the administrator exactly for admin', async () => {
    await inRollback(db, async (probe) => {
      const adminId = await makeAdmin(probe);
      const ended = (values: Record<string, unknown>) =>
        tryRow(probe, 'free_assessment_offers', { ...openOffer(adminId), ...values });
      expect(await ended({ ...ENDED_BY_ADMIN, ended_by: adminId })).toBeNull();
      expect(await ended({ ended_at: '2026-12-02T08:00:00Z', end_reason: 'end_date' })).toBeNull();
      expect(await ended({ ended_at: '2026-12-02T08:00:00Z' })).toBe(SQLSTATE.checkViolation);
      expect(await ended({ end_reason: 'end_date' })).toBe(SQLSTATE.checkViolation);
      expect(await ended(ENDED_BY_ADMIN)).toBe(SQLSTATE.checkViolation);
      expect(
        await ended({
          ended_at: '2026-12-02T08:00:00Z',
          end_reason: 'end_date',
          ended_by: adminId,
        }),
      ).toBe(SQLSTATE.checkViolation);
      expect(await ended({ ended_by: adminId })).toBe(SQLSTATE.checkViolation);
    });
  });

  it('takes an end date after the start only', async () => {
    await inRollback(db, async (probe) => {
      const adminId = await makeAdmin(probe);
      const dated = (endsAt: string) =>
        tryRow(probe, 'free_assessment_offers', {
          ...openOffer(adminId),
          ...ENDED_BY_ADMIN,
          ended_by: adminId,
          ends_at: endsAt,
        });
      expect(await dated(STARTED_AT)).toBe(SQLSTATE.checkViolation);
      expect(await dated('2026-11-30T08:00:00Z')).toBe(SQLSTATE.checkViolation);
      expect(await dated('2026-12-08T08:00:00Z')).toBeNull();
    });
  });

  it('holds the period’s days NULL exactly for none, else 1 to 365', async () => {
    await inRollback(db, async (probe) => {
      const adminId = await makeAdmin(probe);
      const period = (mode: string, days: number | null) =>
        tryRow(probe, 'free_assessment_offers', {
          ...openOffer(adminId),
          ...ENDED_BY_ADMIN,
          ended_by: adminId,
          period_mode: mode,
          period_days: days,
        });
      expect(await period('none', null)).toBeNull();
      expect(await period('none', 7)).toBe(SQLSTATE.checkViolation);
      for (const mode of ['same_day_for_all', 'days_from_signup']) {
        expect(await period(mode, null)).toBe(SQLSTATE.checkViolation);
        expect(await period(mode, 0)).toBe(SQLSTATE.checkViolation);
        expect(await period(mode, 366)).toBe(SQLSTATE.checkViolation);
        expect(await period(mode, 1)).toBeNull();
        expect(await period(mode, 365)).toBeNull();
      }
    });
  });

  it('refuses an offer started by nobody', async () => {
    await inRollback(db, async (probe) => {
      expect(await tryRow(probe, 'free_assessment_offers', openOffer(randomUUID()))).toBe('23503');
    });
  });
});

describe('rule 88: an offer is kept, and only its end is written', () => {
  it('refuses the application role a DELETE, a TRUNCATE and an UPDATE of any other column', async () => {
    await inRollback(db, async (probe) => {
      const adminId = await makeAdmin(probe);
      const id = await insertRow(probe, 'free_assessment_offers', {
        ...openOffer(adminId),
        ...ENDED_BY_ADMIN,
        ended_by: adminId,
      });
      expect(await attempt(probe, 'DELETE FROM free_assessment_offers WHERE id = $1', [id])).toBe(
        SQLSTATE.insufficientPrivilege,
      );
      expect(await attempt(probe, 'TRUNCATE free_assessment_offers')).toBe(
        SQLSTATE.insufficientPrivilege,
      );
      for (const set of [
        `track = 'ijazah_track'`,
        `started_at = now()`,
        `started_by = started_by`,
        `ends_at = NULL`,
        `period_mode = 'none'`,
        `period_days = NULL`,
        `started_with = '{}'::jsonb`,
        `created_at = now()`,
      ]) {
        expect(
          await attempt(probe, `UPDATE free_assessment_offers SET ${set} WHERE id = $1`, [id]),
          set,
        ).toBe(SQLSTATE.insufficientPrivilege);
      }
    });
  });

  it('takes an end by an administrator and by the end date, with updated_at, on an open offer', async () => {
    await inRollback(db, async (probe) => {
      const adminId = await makeAdmin(probe);
      const { rows } = await probe.query<{ id: string }>(
        `SELECT id FROM free_assessment_offers WHERE ended_at IS NULL AND track = 'recitation'`,
      );
      expect(rows).toEqual([]);
      const id = await insertRow(probe, 'free_assessment_offers', openOffer(adminId));
      expect(
        await attempt(
          probe,
          `UPDATE free_assessment_offers SET ended_at = now(), ended_by = $2, end_reason = 'admin',
             updated_at = now() WHERE id = $1`,
          [id, adminId],
        ),
      ).toBeNull();
      const second = await insertRow(probe, 'free_assessment_offers', openOffer(adminId));
      expect(
        await attempt(
          probe,
          `UPDATE free_assessment_offers SET ended_at = now(), end_reason = 'end_date',
             updated_at = now() WHERE id = $1`,
          [second],
        ),
      ).toBeNull();
    });
  });

  it('lets the application role lock an offer FOR UPDATE (the row lock of §2.6)', async () => {
    await inRollback(db, async (probe) => {
      const adminId = await makeAdmin(probe);
      const id = await insertRow(probe, 'free_assessment_offers', {
        ...openOffer(adminId),
        ...ENDED_BY_ADMIN,
        ended_by: adminId,
      });
      expect(
        await attempt(probe, 'SELECT 1 FROM free_assessment_offers WHERE id = $1 FOR UPDATE', [id]),
      ).toBeNull();
    });
  });
});

/** The track and rates of a recitation programme (`makeEnrollment`'s track), its half NULL. */
const RECITATION = {
  track: 'recitation',
  teacher_share_percent: 70,
  assessment_teacher_percent: 70,
  half_release_percent: null,
};
const IJAZAH = { ...RECITATION, track: 'ijazah_track', half_release_percent: 25 };

/** A fresh enrollment, on the ijazah track when asked. */
async function enrollmentOn(probe: Db, track: 'recitation' | 'ijazah_track'): Promise<string> {
  const { enrollmentId } = await makeEnrollment(probe);
  await probe.query('UPDATE enrollments SET snapshot_track = $2 WHERE id = $1', [
    enrollmentId,
    track,
  ]);
  return enrollmentId;
}

/** A programme of a fresh recitation enrollment with the columns given. */
async function tryProgramme(
  probe: Db,
  values: Readonly<Record<string, unknown>>,
): Promise<string | null> {
  const { enrollmentId } = await makeEnrollment(probe);
  return tryRow(probe, 'programmes', {
    enrollment_id: enrollmentId,
    state: 'awaiting_offer',
    ...RECITATION,
    ...values,
  });
}

describe('rule 89: a free assessment names its offer, and a return its reason', () => {
  it('defaults the kind to paid, and names an offer exactly on a free one', async () => {
    await inRollback(db, async (probe) => {
      const adminId = await makeAdmin(probe);
      const offerId = await insertRow(probe, 'free_assessment_offers', {
        ...openOffer(adminId),
        ...ENDED_BY_ADMIN,
        ended_by: adminId,
      });
      const { enrollmentId } = await makeEnrollment(probe);
      expect(
        await tryRow(probe, 'programmes', {
          enrollment_id: enrollmentId,
          state: 'awaiting_offer',
          ...RECITATION,
        }),
      ).toBeNull();
      const { rows } = await probe.query<{ assessment_kind: string }>(
        'SELECT assessment_kind FROM programmes WHERE enrollment_id = $1',
        [enrollmentId],
      );
      expect(rows).toEqual([{ assessment_kind: 'paid' }]);
      expect(
        await tryProgramme(probe, { assessment_kind: 'free', free_offer_id: offerId }),
      ).toBeNull();
      expect(await tryProgramme(probe, { assessment_kind: 'none' })).toBeNull();
      expect(await tryProgramme(probe, { assessment_kind: 'free' })).toBe(SQLSTATE.checkViolation);
      expect(await tryProgramme(probe, { assessment_kind: 'paid', free_offer_id: offerId })).toBe(
        SQLSTATE.checkViolation,
      );
      expect(await tryProgramme(probe, { assessment_kind: 'none', free_offer_id: offerId })).toBe(
        SQLSTATE.checkViolation,
      );
      expect(
        await tryProgramme(probe, { assessment_kind: 'free', free_offer_id: randomUUID() }),
      ).toBe('23503');
    });
  });

  it('sets a return’s instant and reason together', async () => {
    await inRollback(db, async (probe) => {
      const adminId = await makeAdmin(probe);
      const offerId = await insertRow(probe, 'free_assessment_offers', {
        ...openOffer(adminId),
        ...ENDED_BY_ADMIN,
        ended_by: adminId,
      });
      const free = { assessment_kind: 'free', free_offer_id: offerId };
      for (const reason of [
        'teacher_cancelled',
        'admin_cancelled',
        'teacher_absent',
        'teacher_postponed_no_time',
      ]) {
        expect(
          await tryProgramme(probe, {
            ...free,
            free_returned_at: '2026-12-03T08:00:00Z',
            free_return_reason: reason,
          }),
          reason,
        ).toBeNull();
      }
      expect(await tryProgramme(probe, { ...free, free_returned_at: '2026-12-03T08:00:00Z' })).toBe(
        SQLSTATE.checkViolation,
      );
      expect(await tryProgramme(probe, { ...free, free_return_reason: 'teacher_absent' })).toBe(
        SQLSTATE.checkViolation,
      );
    });
  });
});

describe('rule 91: the «did not happen» claim is whole, once', () => {
  it('takes the four columns together, its reason 1 to 500 and not blank', async () => {
    await inRollback(db, async (probe) => {
      const session = await makeSession(probe);
      const claim = {
        not_held_by: 'student',
        not_held_at: '2026-10-04T08:00:00Z',
        not_held_reason: 'The teacher never opened the room',
        not_held_session_id: session.sessionId,
      };
      const claimed = (values: Record<string, unknown>) =>
        tryRow(probe, 'programmes', {
          enrollment_id: session.enrollmentId,
          state: 'awaiting_offer',
          ...RECITATION,
          ...values,
        });
      expect(await claimed({ ...claim, not_held_by: 'admin' })).toBe('22P02');
      for (const missing of Object.keys(claim)) {
        expect(await claimed({ ...claim, [missing]: null }), missing).toBe(SQLSTATE.checkViolation);
      }
      expect(await claimed({ ...claim, not_held_reason: '   ' })).toBe(SQLSTATE.checkViolation);
      expect(await claimed({ ...claim, not_held_reason: 'x'.repeat(501) })).toBe(
        SQLSTATE.checkViolation,
      );
      expect(await claimed({ ...claim, not_held_session_id: randomUUID() })).toBe('23503');
      expect(
        await claimed({ ...claim, not_held_by: 'teacher', not_held_reason: 'x'.repeat(500) }),
      ).toBeNull();
    });
  });

  it('takes the answer and its instant together, and only on a claim (Q-d4 (a))', async () => {
    await inRollback(db, async (probe) => {
      const session = await makeSession(probe);
      const claim = {
        not_held_by: 'teacher',
        not_held_at: '2026-10-04T08:00:00Z',
        not_held_reason: 'The student could not connect',
        not_held_session_id: session.sessionId,
      };
      const answered = (values: Record<string, unknown>) =>
        tryRow(probe, 'programmes', {
          enrollment_id: session.enrollmentId,
          state: 'awaiting_offer',
          ...RECITATION,
          ...values,
        });
      const at = '2026-10-05T08:00:00Z';
      expect(await answered({ not_held_answer: 'agreed', not_held_answered_at: at })).toBe(
        SQLSTATE.checkViolation,
      );
      expect(await answered({ ...claim, not_held_answer: 'agreed' })).toBe(SQLSTATE.checkViolation);
      expect(await answered({ ...claim, not_held_answered_at: at })).toBe(SQLSTATE.checkViolation);
      expect(await answered({ ...claim, not_held_answer: 'maybe', not_held_answered_at: at })).toBe(
        '22P02',
      );
      expect(
        await answered({ ...claim, not_held_answer: 'refused', not_held_answered_at: at }),
      ).toBeNull();
    });
  });

  it('keeps each party’s postponement in its own column', async () => {
    await inRollback(db, async (probe) => {
      expect(
        await tryProgramme(probe, {
          student_postponed_at: '2026-10-03T08:00:00Z',
          teacher_postponed_at: '2026-10-03T09:00:00Z',
        }),
      ).toBeNull();
    });
  });
});

describe('rule 90: a programme’s three rates', () => {
  it('takes each from 0 to 100, the half set exactly on an ijazah-track programme', async () => {
    await inRollback(db, async (probe) => {
      const ijazah = async (values: Record<string, unknown>) =>
        tryRow(probe, 'programmes', {
          enrollment_id: await enrollmentOn(probe, 'ijazah_track'),
          state: 'awaiting_offer',
          ...IJAZAH,
          ...values,
        });
      expect(await ijazah({})).toBeNull();
      expect(await ijazah({ teacher_share_percent: 0, half_release_percent: 100 })).toBeNull();
      expect(await ijazah({ half_release_percent: null })).toBe(SQLSTATE.checkViolation);
      expect(await tryProgramme(probe, { half_release_percent: 25 })).toBe(SQLSTATE.checkViolation);
      for (const column of [
        'teacher_share_percent',
        'assessment_teacher_percent',
        'half_release_percent',
      ]) {
        expect(await ijazah({ [column]: 101 }), column).toBe(SQLSTATE.checkViolation);
        expect(await ijazah({ [column]: -1 }), column).toBe(SQLSTATE.checkViolation);
      }
      expect(await ijazah({ teacher_share_percent: null })).toBe(SQLSTATE.notNullViolation);
      expect(await ijazah({ assessment_teacher_percent: null })).toBe(SQLSTATE.notNullViolation);
    });
  });
});

/** The migration's text, from which the back-fill and its guard are run as written. */
const MIGRATION = readFileSync(
  join(
    import.meta.dirname,
    '../../prisma/migrations/20261130235000_free_assessment_and_recitation_programme/migration.sql',
  ),
  'utf8',
);

function statementOf(pattern: RegExp): string {
  const found = MIGRATION.match(pattern);
  if (found === null)
    throw new Error(`The migration holds no statement matching ${String(pattern)}`);
  return found[0];
}

const RATES_BACKFILL = statementOf(
  /UPDATE "programmes" AS "p"\s+SET "teacher_share_percent"[\s\S]*?;/,
);
const RATES_GUARD = statementOf(/DO \$\$[\s\S]*?END \$\$;/);

/**
 * Temporary `programmes` and `payments` with the columns the two statements read, which shadow the
 * real tables for this transaction (the temporary schema is searched first), so the statements run
 * over the probe's rows only, as the migration runs them over a database's.
 */
async function shadowTables(probe: Db): Promise<void> {
  await probe.query(`CREATE TEMPORARY TABLE programmes (
      enrollment_id uuid, track package_track, teacher_share_percent smallint,
      assessment_teacher_percent smallint, half_release_percent smallint) ON COMMIT DROP`);
  await probe.query(`CREATE TEMPORARY TABLE payments (
      id uuid, enrollment_id uuid, kind order_kind, confirmed_at timestamptz,
      teacher_share_rate_percent smallint, half_release_rate_percent smallint) ON COMMIT DROP`);
}

const order = (id: number, enrollmentId: string, values: Record<string, unknown>) => ({
  id: `0199d0a0-0000-7000-8000-${String(id).padStart(12, '0')}`,
  enrollment_id: enrollmentId,
  kind: 'assessment',
  confirmed_at: '2026-11-20T08:00:00Z',
  teacher_share_rate_percent: 70,
  half_release_rate_percent: 25,
  ...values,
});

async function plant(probe: Db, table: string, row: Record<string, unknown>): Promise<void> {
  const columns = Object.keys(row);
  await probe.query(
    `INSERT INTO pg_temp.${table} (${columns.join(', ')}) VALUES (${columns
      .map((_, index) => `$${String(index + 1)}`)
      .join(', ')})`,
    Object.values(row),
  );
}

describe('rule 90: the rates’ back-fill and its guard, as the migration writes them (Q-d1)', () => {
  it('copies the first processed assessment order’s share as both rates, and its half', async () => {
    await inRollback(db, async (probe) => {
      await shadowTables(probe);
      const first = randomUUID();
      await plant(probe, 'programmes', { enrollment_id: first, track: 'ijazah_track' });
      // An earlier order not processed, the first processed one, a later processed one, a package's.
      await plant(
        probe,
        'payments',
        order(1, first, { confirmed_at: null, teacher_share_rate_percent: 50 }),
      );
      await plant(probe, 'payments', order(2, first, {}));
      await plant(
        probe,
        'payments',
        order(3, first, { teacher_share_rate_percent: 60, half_release_rate_percent: 20 }),
      );
      await plant(
        probe,
        'payments',
        order(4, first, { kind: 'package', teacher_share_rate_percent: 40 }),
      );
      await probe.query(RATES_GUARD);
      await probe.query(RATES_BACKFILL);
      const { rows } = await probe.query(
        'SELECT teacher_share_percent, assessment_teacher_percent, half_release_percent FROM pg_temp.programmes',
      );
      expect(rows).toEqual([
        { teacher_share_percent: 70, assessment_teacher_percent: 70, half_release_percent: 25 },
      ]);
    });
  });

  it('passes a recitation programme whose order has no half', async () => {
    await inRollback(db, async (probe) => {
      await shadowTables(probe);
      const id = randomUUID();
      await plant(probe, 'programmes', { enrollment_id: id, track: 'recitation' });
      await plant(probe, 'payments', order(5, id, { half_release_rate_percent: null }));
      expect(await attempt(probe, RATES_GUARD)).toBeNull();
    });
  });

  it.each([
    ['no assessment order at all', [] as const, 'recitation'],
    ['only an order the confirm step has not processed', [{ confirmed_at: null }], 'recitation'],
    ['only a package’s order', [{ kind: 'package' }], 'recitation'],
    ['a processed order with no share rate', [{ teacher_share_rate_percent: null }], 'recitation'],
    [
      'an ijazah-track programme whose order has no half',
      [{ half_release_rate_percent: null }],
      'ijazah_track',
    ],
  ] as const)(
    'stops the migration on a programme with %s, naming the count',
    async (_case, orders, track) => {
      await inRollback(db, async (probe) => {
        await shadowTables(probe);
        const id = randomUUID();
        await plant(probe, 'programmes', { enrollment_id: id, track });
        for (const [index, values] of orders.entries())
          await plant(probe, 'payments', order(10 + index, id, values));
        await probe.query('SAVEPOINT guard');
        const refused = await probe.query(RATES_GUARD).then(
          () => null,
          (error: { code?: string; message?: string }) => error,
        );
        await probe.query('ROLLBACK TO SAVEPOINT guard');
        expect(refused?.code).toBe('P0001');
        expect(refused?.message).toContain('1 programme(s) have no processed assessment order');
      });
    },
  );
});

describe('rule 92: a programme’s track is its enrollment’s, and a recitation one is paid in full (Q-d2 (b))', () => {
  it('refuses a track other than the enrollment’s, and takes the same one', async () => {
    await inRollback(db, async (probe) => {
      const recitationEnrollment = await enrollmentOn(probe, 'recitation');
      expect(
        await tryRow(probe, 'programmes', {
          enrollment_id: recitationEnrollment,
          state: 'awaiting_offer',
          ...IJAZAH,
        }),
      ).toBe('23503');
      const ijazahEnrollment = await enrollmentOn(probe, 'ijazah_track');
      expect(
        await tryRow(probe, 'programmes', {
          enrollment_id: ijazahEnrollment,
          state: 'awaiting_offer',
          ...RECITATION,
        }),
      ).toBe('23503');
      expect(
        await tryRow(probe, 'programmes', {
          enrollment_id: ijazahEnrollment,
          state: 'awaiting_offer',
          ...IJAZAH,
        }),
      ).toBeNull();
    });
  });

  it('refuses a recitation programme by months or with a month count', async () => {
    await inRollback(db, async (probe) => {
      const offered = { state: 'active', offered_at: '2026-11-22T09:00:00Z' };
      expect(await tryProgramme(probe, { ...offered, payment_plan: 'monthly' })).toBe(
        SQLSTATE.checkViolation,
      );
      expect(
        await tryProgramme(probe, { ...offered, payment_plan: 'in_full', month_count: 1 }),
      ).toBe(SQLSTATE.checkViolation);
      expect(
        await tryProgramme(probe, {
          state: 'offered',
          offered_at: '2026-11-22T09:00:00Z',
          month_count: 3,
        }),
      ).toBe(SQLSTATE.checkViolation);
    });
  });

  it('takes a recitation programme paid in full, and its renewal’s shape: offered, then active in full', async () => {
    await inRollback(db, async (probe) => {
      const at = '2026-11-22T09:00:00Z';
      expect(
        await tryProgramme(probe, { state: 'offered', offered_at: at, pay_by_at: at }),
      ).toBeNull();
      expect(
        await tryProgramme(probe, {
          state: 'active',
          offered_at: at,
          payment_plan: 'in_full',
          assessment_kind: 'none',
        }),
      ).toBeNull();
    });
  });

  it('still takes an ijazah-track programme by months, as `programme.renew` moves it', async () => {
    await inRollback(db, async (probe) => {
      const enrollmentId = await enrollmentOn(probe, 'ijazah_track');
      expect(
        await tryRow(probe, 'programmes', {
          enrollment_id: enrollmentId,
          state: 'active',
          offered_at: '2026-11-22T09:00:00Z',
          month_count: 10,
          payment_plan: 'monthly',
          months_paid: 1,
          ...IJAZAH,
        }),
      ).toBeNull();
      expect(
        await attempt(probe, 'UPDATE programmes SET months_paid = 2 WHERE enrollment_id = $1', [
          enrollmentId,
        ]),
      ).toBeNull();
    });
  });
});

describe('rules 92 and 93: a programme package on either track, and its renewal switch', () => {
  // 006:T054 (rule 121): an active programme package is priced in US cents.
  const PRICES = { price_30_usd_cents: 500, price_45_usd_cents: 750, price_60_usd_cents: 1000 };
  const NO_OLD = { session_count: null, session_duration_minutes: null, price_piasters: null };

  async function tryPackage(probe: Db, values: Readonly<Record<string, unknown>>) {
    const teacherId = await makeUser(probe);
    const subjectId = await makeSubject(probe);
    return tryRow(probe, 'packages', {
      teacher_user_id: teacherId,
      subject_id: subjectId,
      is_active: true,
      ...values,
    });
  }

  it('admits a recitation programme package, and still refuses one with an old column', async () => {
    await inRollback(db, async (probe) => {
      const recitation = { track: 'recitation', is_programme: true, ...NO_OLD, ...PRICES };
      expect(await tryPackage(probe, recitation)).toBeNull();
      expect(await tryPackage(probe, { ...recitation, track: 'ijazah_track' })).toBeNull();
      expect(await tryPackage(probe, { ...recitation, session_count: 12 })).toBe(
        SQLSTATE.checkViolation,
      );
      expect(await tryPackage(probe, { ...recitation, price_30_usd_cents: null })).toBe(
        SQLSTATE.checkViolation,
      );
    });
  });

  // B-FA lane r2 (rule d; 006:T028 amended; rule 93 as amended, changelog row 92; the owner's «يبقى
  // شغال ديفولت»): the switch is each programme's, on by default; the package's column is dropped.
  // Red before `20261201115318_programme_renewal_switch` (no such column on programmes).
  it('keeps each new programme’s renewal switch on by default, and no package carries one', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId } = await makeEnrollment(probe);
      expect(
        await tryRow(probe, 'programmes', {
          enrollment_id: enrollmentId,
          state: 'awaiting_offer',
          ...RECITATION,
        }),
      ).toBeNull();
      const { rows } = await probe.query<{ renewal_enabled: boolean }>(
        'SELECT renewal_enabled FROM programmes WHERE enrollment_id = $1',
        [enrollmentId],
      );
      expect(rows).toEqual([{ renewal_enabled: true }]);
      const { rows: columns } = await probe.query<{ column_name: string }>(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'packages' AND column_name = 'renewal_enabled'",
      );
      expect(columns).toEqual([]);
    });
  });
});

describe('cancellation_reason gains assessment_not_suitable (ERD changelog row 89)', () => {
  it('cancels an enrollment for it', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId } = await makeEnrollment(probe);
      expect(
        await attempt(
          probe,
          `UPDATE enrollments SET status = 'cancelled', cancellation_reason = 'assessment_not_suitable'
            WHERE id = $1`,
          [enrollmentId],
        ),
      ).toBeNull();
    });
  });
});
