// 006:T028 of specs/006-programme (B-FA; SRS DEC-116, FR-748, FR-761; lane r's brief, «offerSessionCount
// on a `none` programme»): a programme with no assessment (`assessment_kind = 'none'`, `bookAgain`)
// has no session 1, so its enrollment's snapshot holds the offer's N alone and the offer's count is
// all of it, never N − 1. Read by `programme.pay` (`payEnrollmentOf`), the month steps and
// `programme.renew` (`programmeMonthOf`) and the reads (`programmeViewOf`). The worked example: 40
// sessions × 250 EGP = 10,000 EGP, no fee: by months 4 × 250 = 1,000 a month (never 10,000 ÷ 39 × 4 =
// 1,025.64), in full 10,000. Over a recording stand-in of the client.
import { piasters, programmeMonthAmount, toPlainNumber } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { payEnrollmentOf, programmeMonthOf, programmeViewOf } from './programmes.repository.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000028e1';
const STUDENT = '0199d0a0-0000-7000-8000-0000000028a1';
const TEACHER = '0199d0a0-0000-7000-8000-0000000028b1';
const AT = new Date('2026-12-01T10:00:00Z');

/** 40 × 250 EGP, in piasters. */
const TOTAL = 1_000_000n;

function clientAnswering(row: unknown): Pick<Transaction, 'programme'> {
  return {
    programme: { findFirst: async () => row },
  } as unknown as Pick<Transaction, 'programme'>;
}

function rowOf(kind: 'paid' | 'none', snapshotSessionCount: number) {
  return {
    state: 'offered',
    payByAt: AT,
    offerDueAt: AT,
    // 006:T046 (rule d): the notes in place of the three.
    assessmentNotes: 'يحفظ جزء عم',
    offeredAt: AT,
    paymentPlan: null,
    monthsPaid: 0,
    monthCount: null,
    nextDueAt: null,
    firstFailureAt: null,
    retriesDone: 0,
    pausedAt: null,
    closedAt: null,
    assessmentKind: kind,
    teacherSharePercent: 70,
    assessmentTeacherPercent: 70,
    halfReleasePercent: null,
    enrollment: {
      id: ENROLLMENT,
      studentUserId: STUDENT,
      teacherUserId: TEACHER,
      status: 'confirmed',
      slotId: ENROLLMENT,
      snapshotSlotTimezone: 'Africa/Cairo',
      snapshotSessionCount,
      snapshotDurationMinutes: 45,
      snapshotPricePiasters: TOTAL,
      snapshotTrack: 'recitation',
      // 006:T040 (rule d; §H 52 (1)): the current weekly times.
      _count: { weeklyTimes: 1 },
    },
  };
}

describe('a `none` programme’s offer count (no session 1)', () => {
  it('programme.pay reads 40 offer sessions of a 40-session snapshot, so month 1 is 1,000 EGP', async () => {
    const read = await payEnrollmentOf(clientAnswering(rowOf('none', 40)), ENROLLMENT);
    expect(read?.offerSessionCount).toBe(40);
    const month_piasters = programmeMonthAmount(
      piasters(Number(TOTAL)),
      read?.offerSessionCount ?? 0,
      1,
    );
    expect(toPlainNumber(month_piasters)).toBe(100_000);
    expect(toPlainNumber(read?.total_piasters ?? piasters(0))).toBe(1_000_000);
  });

  it('the month steps and programme.renew read 40 offer sessions', async () => {
    const read = await programmeMonthOf(clientAnswering(rowOf('none', 40)), ENROLLMENT);
    expect(read?.offerSessionCount).toBe(40);
  });

  it('programme.get reads the offer’s 40 sessions', async () => {
    const read = await programmeViewOf(clientAnswering(rowOf('none', 40)), ENROLLMENT);
    expect(read?.offer?.sessionCount).toBe(40);
  });

  it('a programme with an assessment (`paid`) still leaves session 1 out: 40 of 41', async () => {
    const client = clientAnswering(rowOf('paid', 41));
    expect((await payEnrollmentOf(client, ENROLLMENT))?.offerSessionCount).toBe(40);
    expect((await programmeMonthOf(client, ENROLLMENT))?.offerSessionCount).toBe(40);
    expect((await programmeViewOf(client, ENROLLMENT))?.offer?.sessionCount).toBe(40);
  });
});

// 006:T040 (owner-decisions §H 52 (1); ADR 0028 D1): N for an enrollment with no current
// `enrollment_slots` row is its `slot_id` alone, one weekly time, as the confirm job's month count
// and `#scheduleOf` read it; never 0, which `programmeMonthSessions` refuses.
describe('the weekly times of an enrollment with no `enrollment_slots` row', () => {
  it('programme.pay and the month steps read one weekly time, its `slot_id`', async () => {
    const row = rowOf('none', 40);
    const client = clientAnswering({
      ...row,
      enrollment: { ...row.enrollment, _count: { weeklyTimes: 0 } },
    });
    expect((await payEnrollmentOf(client, ENROLLMENT))?.weeklyTimes).toBe(1);
    expect((await programmeMonthOf(client, ENROLLMENT))?.weeklyTimes).toBe(1);
  });
});
