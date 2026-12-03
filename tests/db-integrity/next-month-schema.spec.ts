// 006:T042 (B-MW lane e2; owner-decisions §H 58, §H 59, the owner's «Approve all» of 2026-12-03;
// ERD changelog row 99, §15 rules 103 and 104, rules 100 and 102 amended) — the migration
// `<stamp>_next_month_times` over the real tables:
//
//   - `enrollment_slots.leaves_at`: NULL by default, any instant on a current time.
//   - RULE 103: `enrollment_time_requests.close_cause` agrees with the state; NULL is admitted.
//   - RULE 104: `enrollment_events.slot_id` set exactly on `times_cut_at_renewal`.
//   - RULES 100 AND 102 AMENDED: `preferred_session_count` is gone from `slot_holds` and `programmes`.
//
// As multiple-weekly-times-schema.spec.ts: each probe first writes the rows the rule admits, so a
// refusal is the rule and not a broken row; every probe runs as the application role in a
// rolled-back transaction.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  attempt,
  connectAsApplication,
  type Db,
  inRollback,
  insertRow,
  insertStatement,
  makeEnrollment,
  SQLSTATE,
} from './harness';

let db: Db;

beforeAll(async () => {
  db = await connectAsApplication();
});

afterAll(async () => {
  await db?.end();
});

async function tryRow(
  probe: Db,
  table: string,
  values: Readonly<Record<string, unknown>>,
): Promise<string | null> {
  const { sql, params } = await insertStatement(probe, table, values);
  return attempt(probe, sql, params);
}

function slotOf(probe: Db, teacherId: string, day: number): Promise<string> {
  return insertRow(probe, 'availability_slots', {
    teacher_user_id: teacherId,
    day_of_week: day,
    start_time_local: '09:00:00',
    duration_minutes: 60,
    timezone: 'Africa/Cairo',
    is_active: true,
  });
}

async function world(probe: Db) {
  const { enrollmentId, teacherId } = await makeEnrollment(probe);
  const sunday = await slotOf(probe, teacherId, 0);
  const timeId = await insertRow(probe, 'enrollment_slots', {
    enrollment_id: enrollmentId,
    slot_id: sunday,
    day_of_week: 0,
    position: 1,
  });
  return { enrollmentId, timeId, sunday, proposedSlotId: await slotOf(probe, teacherId, 3) };
}

describe('enrollment_slots.leaves_at: the next month’s removal', () => {
  it('is NULL by default and takes an instant', async () => {
    await inRollback(db, async (probe) => {
      const { timeId } = await world(probe);
      const { rows } = await probe.query('SELECT leaves_at FROM enrollment_slots WHERE id = $1', [
        timeId,
      ]);
      expect(rows).toEqual([{ leaves_at: null }]);
      await probe.query(
        `UPDATE enrollment_slots SET leaves_at = '2027-03-02T17:00:00Z' WHERE id = $1`,
        [timeId],
      );
    });
  });
});

describe('rule 103: a time request’s close cause agrees with its state', () => {
  const pairs: readonly (readonly [string, string])[] = [
    ['accepted', 'accepted'],
    ['withdrawn', 'withdrawn'],
    ['expired', 'expired'],
    ['cancelled', 'cancelled_by_admin'],
    ['refused', 'refused_by_receiver'],
    ['refused', 'closed_enrollment_ended'],
    ['refused', 'closed_time_inactive'],
    ['refused', 'closed_renewal_off'],
    ['refused', 'closed_at_renewal'],
  ];

  it('takes each agreeing pair and NULL, and refuses a cause on another state', async () => {
    await inRollback(db, async (probe) => {
      const request = async (state: string, closeCause: string | null) => {
        const { enrollmentId, timeId, proposedSlotId } = await world(probe);
        return tryRow(probe, 'enrollment_time_requests', {
          enrollment_id: enrollmentId,
          sent_by: 'student',
          kind: 'swap',
          replaced_enrollment_slot_id: timeId,
          proposed_slot_id: proposedSlotId,
          state,
          closed_at: '2026-12-03T10:00:00Z',
          close_cause: closeCause,
        });
      };
      for (const [state, cause] of pairs) {
        expect(await request(state, cause), `${state} ${cause}`).toBeNull();
      }
      expect(await request('refused', null)).toBeNull();
      expect(await request('accepted', 'refused_by_receiver')).toBe(SQLSTATE.checkViolation);
      expect(await request('refused', 'expired')).toBe(SQLSTATE.checkViolation);
      expect(await request('cancelled', 'closed_at_renewal')).toBe(SQLSTATE.checkViolation);
    });
  });
});

describe('rule 104: a cut at the renewal carries its slot', () => {
  it('takes the slot exactly on times_cut_at_renewal', async () => {
    await inRollback(db, async (probe) => {
      const { enrollmentId, sunday } = await world(probe);
      const event = (kind: string, slotId: string | null) =>
        tryRow(probe, 'enrollment_events', {
          enrollment_id: enrollmentId,
          kind,
          slot_id: slotId,
          occurred_at: '2026-12-03T10:00:00Z',
        });
      expect(await event('times_cut_at_renewal', sunday)).toBeNull();
      expect(await event('times_cut_at_renewal', null)).toBe(SQLSTATE.checkViolation);
      expect(await event('completed', sunday)).toBe(SQLSTATE.checkViolation);
      expect(await event('completed', null)).toBeNull();
    });
  });
});

describe('rules 100 and 102 amended: the student states no session count', () => {
  it('has no preferred_session_count on slot_holds or programmes', async () => {
    const { rows } = await db.query(
      `SELECT table_name FROM information_schema.columns
        WHERE column_name = 'preferred_session_count' AND table_schema = current_schema()`,
    );
    expect(rows).toEqual([]);
  });
});
