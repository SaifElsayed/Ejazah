// 003:T129 (SRS DEC-111; ERD changelog rows 82 to 84, §15 rules 19 as amended, 85, 86 and 87) — the
// make-up times' schema over the real tables, `20261129105931_makeup_times` applied.
//
//   - RULE 85: a day outside 0–6 and a length outside 30, 45 and 60 refused; DELETE and TRUNCATE
//     refused to the application role (removal by `deleted_at` only); a time names an
//     existing account (its foreign key);
//   - RULE 86: a session names a make-up time only when it is a make-up;
//   - RULE 87: a fallback reason only on a remedy placed on the proposal, and `placement` defaults to
//     `proposal`;
//   - RULE 19 as amended: a `makeup_withdrawn` session frees both parties' time, as `postponed` does.
//
// Every probe runs in a rolled-back transaction, as the application role.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  attempt,
  connectAsApplication,
  type Db,
  enrollmentValues,
  inRollback,
  insertRow,
  makeOffer,
  makeSession,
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

const INSERT_TIME = `INSERT INTO makeup_times (teacher_user_id, day_of_week, start_time_local,
    duration_minutes, timezone, updated_at) VALUES ($1, $2, '20:00:00', $3, 'Africa/Cairo', now()) RETURNING id`;

async function makeupTime(probe: Db, teacherId: string): Promise<string> {
  const { rows } = await probe.query<{ id: string }>(INSERT_TIME, [teacherId, 3, 60]);
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('no make-up time inserted');
  return id;
}

/** A remedy on `sessionId`, its columns as the offer writes them, with `extra` beside. */
function insertRemedy(probe: Db, sessionId: string, extra: string, values: readonly unknown[]) {
  return attempt(
    probe,
    `INSERT INTO session_remedies (session_id, kind, status, offered_at, choice_closes_at,
       snapshot_answer_window_hours, snapshot_first_session_lead_hours, updated_at${extra === '' ? '' : `, ${extra}`})
     VALUES ($1, 'makeup', 'awaiting_choice', now(), now() + interval '7 days', 72, 24, now()${values
       .map((_, index) => `, $${String(index + 2)}`)
       .join('')})`,
    [sessionId, ...values],
  );
}

describe('rule 85: a make-up time’s day and length, kept by soft deletion', () => {
  it('refuses a day outside 0–6 and a length outside 30, 45 and 60, and takes each allowed one', async () => {
    await inRollback(db, async (probe) => {
      const teacherId = await makeUser(probe, { gender: 'male' });
      expect(await attempt(probe, INSERT_TIME, [teacherId, -1, 30])).toBe(SQLSTATE.checkViolation);
      expect(await attempt(probe, INSERT_TIME, [teacherId, 7, 30])).toBe(SQLSTATE.checkViolation);
      expect(await attempt(probe, INSERT_TIME, [teacherId, 0, 40])).toBe(SQLSTATE.checkViolation);
      expect(await attempt(probe, INSERT_TIME, [teacherId, 0, 90])).toBe(SQLSTATE.checkViolation);
      for (const [day, minutes] of [
        [0, 30],
        [6, 45],
        [3, 60],
      ] as const) {
        expect(await attempt(probe, INSERT_TIME, [teacherId, day, minutes])).toBeNull();
      }
    });
  });

  it('refuses the application role a DELETE and a TRUNCATE, and takes a soft deletion', async () => {
    await inRollback(db, async (probe) => {
      const teacherId = await makeUser(probe, { gender: 'male' });
      const id = await makeupTime(probe, teacherId);
      expect(await attempt(probe, 'DELETE FROM makeup_times WHERE id = $1', [id])).toBe(
        SQLSTATE.insufficientPrivilege,
      );
      expect(await attempt(probe, 'TRUNCATE makeup_times')).toBe(SQLSTATE.insufficientPrivilege);
      expect(
        await attempt(probe, 'UPDATE makeup_times SET deleted_at = now() WHERE id = $1', [id]),
      ).toBeNull();
    });
  });

  it('refuses a time for nobody', async () => {
    await inRollback(db, async (probe) => {
      expect(await attempt(probe, INSERT_TIME, [randomUUID(), 1, 30])).toBe('23503');
    });
  });
});

describe('rule 86: a session names a make-up time only when it is a make-up', () => {
  it('refuses the time on an original, and takes it on a make-up of that original', async () => {
    await inRollback(db, async (probe) => {
      const original = await makeSession(probe);
      const timeId = await makeupTime(probe, original.teacherId);
      expect(
        await attempt(probe, 'UPDATE sessions SET makeup_time_id = $2 WHERE id = $1', [
          original.sessionId,
          timeId,
        ]),
      ).toBe(SQLSTATE.checkViolation);
      expect(
        await attempt(
          probe,
          `INSERT INTO sessions (enrollment_id, teacher_user_id, student_user_id, sequence_number,
             scheduled_date_local, scheduled_start_time_local, timezone, scheduled_start_at,
             scheduled_end_at, status, makeup_for_session_id, makeup_time_id, updated_at)
           VALUES ($1, $2, $3, 2, '2026-10-07', '20:00:00', 'Africa/Cairo',
             '2026-10-07T17:00:00Z', '2026-10-07T18:00:00Z', 'scheduled', $4, $5, now())`,
          [
            original.enrollmentId,
            original.teacherId,
            original.studentId,
            original.sessionId,
            timeId,
          ],
        ),
      ).toBeNull();
    });
  });
});

describe('rule 87: a fallback reason only on the proposal', () => {
  it('defaults the placement to proposal, refuses a reason on make-up times, and takes one on the proposal', async () => {
    await inRollback(db, async (probe) => {
      const first = await makeSession(probe);
      expect(await insertRemedy(probe, first.sessionId, '', [])).toBeNull();
      const { rows } = await probe.query<{ placement: string; fallback_reason: string | null }>(
        'SELECT placement, fallback_reason FROM session_remedies WHERE session_id = $1',
        [first.sessionId],
      );
      expect(rows).toEqual([{ placement: 'proposal', fallback_reason: null }]);

      const second = await makeSession(probe);
      expect(
        await insertRemedy(probe, second.sessionId, 'placement, fallback_reason', [
          'makeup_times',
          'too_few_times',
        ]),
      ).toBe(SQLSTATE.checkViolation);
      expect(await insertRemedy(probe, second.sessionId, 'placement', ['makeup_times'])).toBeNull();

      const third = await makeSession(probe);
      expect(
        await insertRemedy(probe, third.sessionId, 'placement, fallback_reason', [
          'proposal',
          'no_free_occurrence',
        ]),
      ).toBeNull();
    });
  });
});

describe('rule 19 as amended: a withdrawn make-up frees both parties’ time', () => {
  it.each([['teacher'], ['student']])(
    'admits a session over the %s’s makeup_withdrawn one, refused while it was scheduled',
    async (party) => {
      await inRollback(db, async (probe) => {
        const first = await makeSession(probe);
        const offer = await makeOffer(probe);
        const otherStudent = await makeUser(probe, { gender: 'male' });
        const enrollmentId = await insertRow(probe, 'enrollments', {
          ...enrollmentValues(offer, otherStudent),
          ...(party === 'teacher'
            ? { teacher_user_id: first.teacherId }
            : { student_user_id: first.studentId }),
        });
        const overlapping = `INSERT INTO sessions (enrollment_id, teacher_user_id, student_user_id,
            sequence_number, scheduled_date_local, scheduled_start_time_local, timezone,
            scheduled_start_at, scheduled_end_at, status, updated_at)
          VALUES ($1, $2, $3, 1, '2026-10-04', '09:00:00', 'Africa/Cairo',
            '2026-10-04T06:30:00Z', '2026-10-04T07:30:00Z', 'scheduled', now())`;
        const params = [
          enrollmentId,
          party === 'teacher' ? first.teacherId : offer.teacherId,
          party === 'teacher' ? otherStudent : first.studentId,
        ];
        expect(await attempt(probe, overlapping, params)).toBe(SQLSTATE.exclusionViolation);
        await probe.query(`UPDATE sessions SET status = 'makeup_withdrawn' WHERE id = $1`, [
          first.sessionId,
        ]);
        expect(await attempt(probe, overlapping, params)).toBeNull();
      });
    },
  );
});
