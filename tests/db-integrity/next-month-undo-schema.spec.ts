// Finding 3 (a1) of B-MW (lane h; owner-decisions §H 63 (1), the owner's «الخيار أ كويس» and «موافق»
// typed 2026-12-03 in B-MW's implementing session; runs/b-mw/lane-e2/finding3-plan-a.md and the
// reviewer's ruling under it; ERD changelog row 100, §15 rule 105, rule 98's note) — the migration
// `<stamp>_next_month_undo` over the real tables:
//
//   - `enrollment_time_requests.undone_at` and `undo_cause` (new enum `time_request_undo_cause`):
//     NULL by default; set together, and only on an accepted next-month request (rule 105).
//   - Rules 98 and 103 unchanged: an undone request stays `accepted`, its `closed_at` and its
//     `close_cause` as the accept wrote them.
//
// As next-month-schema.spec.ts: each probe first writes the rows the rule admits, so a refusal is the
// rule and not a broken row; every probe runs as the application role in a rolled-back transaction.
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

/**
 * The enrollment of the last `requestRow`, so a spec reads its own request back (PR #167 CI: the
 * newest `created_at` in a shared database can be another spec's committed row).
 */
let lastEnrollmentId = '';

/** One request of `kind` closed in `state` (an open one when `state` is `open`). */
async function requestRow(
  probe: Db,
  kind: 'swap' | 'next_add' | 'next_swap',
  state: string,
  undo: Readonly<Partial<Record<'undone_at' | 'undo_cause', string | null>>>,
): Promise<string | null> {
  const { enrollmentId, teacherId } = await makeEnrollment(probe);
  lastEnrollmentId = enrollmentId;
  const sunday = await slotOf(probe, teacherId, 0);
  const timeId = await insertRow(probe, 'enrollment_slots', {
    enrollment_id: enrollmentId,
    slot_id: sunday,
    day_of_week: 0,
    position: 1,
  });
  const closed = state !== 'open';
  const { sql, params } = await insertStatement(probe, 'enrollment_time_requests', {
    enrollment_id: enrollmentId,
    sent_by: 'student',
    kind,
    replaced_enrollment_slot_id: kind === 'next_add' ? null : timeId,
    proposed_slot_id: await slotOf(probe, teacherId, 3),
    state,
    closed_at: closed ? '2026-12-03T10:00:00Z' : null,
    close_cause: state === 'accepted' ? 'accepted' : null,
    ...undo,
  });
  return attempt(probe, sql, params);
}

const UNDONE = { undone_at: '2026-12-03T12:00:00Z', undo_cause: 'removed_by_student' } as const;
/** PostgreSQL's refusal of a value outside an enum. */
const INVALID_TEXT_REPRESENTATION = '22P02';

describe('rule 105: an accepted next-month request undone, with its cause', () => {
  it('is NULL by default on every request', async () => {
    await inRollback(db, async (probe) => {
      expect(await requestRow(probe, 'next_add', 'accepted', {})).toBeNull();
      const { rows } = await probe.query(
        'SELECT undone_at, undo_cause FROM enrollment_time_requests WHERE enrollment_id = $1',
        [lastEnrollmentId],
      );
      expect(rows).toEqual([{ undone_at: null, undo_cause: null }]);
    });
  });

  it('takes the instant and the cause together on an accepted next_add or next_swap, still accepted (rules 98, 103)', async () => {
    await inRollback(db, async (probe) => {
      expect(await requestRow(probe, 'next_add', 'accepted', UNDONE)).toBeNull();
      expect(await requestRow(probe, 'next_swap', 'accepted', UNDONE)).toBeNull();
    });
  });

  it('refuses the instant without the cause, and the cause without the instant', async () => {
    await inRollback(db, async (probe) => {
      expect(await requestRow(probe, 'next_add', 'accepted', { ...UNDONE, undo_cause: null })).toBe(
        SQLSTATE.checkViolation,
      );
      expect(await requestRow(probe, 'next_add', 'accepted', { ...UNDONE, undone_at: null })).toBe(
        SQLSTATE.checkViolation,
      );
    });
  });

  it('refuses an undo on a mid-subscription swap, and on a request not accepted', async () => {
    await inRollback(db, async (probe) => {
      expect(await requestRow(probe, 'swap', 'accepted', UNDONE)).toBe(SQLSTATE.checkViolation);
      for (const state of ['open', 'refused', 'withdrawn', 'expired', 'cancelled']) {
        expect(await requestRow(probe, 'next_add', state, UNDONE), state).toBe(
          SQLSTATE.checkViolation,
        );
      }
    });
  });

  it('refuses a cause outside the enum', async () => {
    await inRollback(db, async (probe) => {
      expect(
        await requestRow(probe, 'next_add', 'accepted', { ...UNDONE, undo_cause: 'other' }),
      ).toBe(INVALID_TEXT_REPRESENTATION);
    });
  });
});
