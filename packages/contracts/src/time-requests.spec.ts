// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-123, DEC-125; FR-774 to FR-786, FR-790):
// the time requests' contract, user and administrator, each case run red first on its own assertion.
import { describe, expect, it } from 'vitest';

import {
  enrollmentsCancelTimeRequestInput,
  enrollmentsReturnTimeRequestInput,
  enrollmentsTimeRequestActionOutput,
  timeRequestAdminRefusal,
} from './admin/time-requests.js';
import {
  timeRequestActionInput,
  timeRequestGetOutput,
  timeRequestKind,
  timeRequestNextMonthInput,
  timeRequestNextMonthOutput,
  timeRequestNextOptionsInput,
  timeRequestNextLeavingInput,
  timeRequestNextRefusal,
  timeRequestOptionsOutput,
  timeRequestRefusal,
  timeRequestSendInput,
  timeRequestSendNextInput,
  timeRequestUndoCause,
  timeRequestView,
} from './time-requests.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000e1001';
const REQUEST = '0199d0a0-0000-7000-8000-0000000e1002';
const OLD = '0199d0a0-0000-7000-8000-0000000e1011';
const NEW = '0199d0a0-0000-7000-8000-0000000e1012';
const KEY = 'time-request-key-0001';

const SEND = {
  enrollmentId: ENROLLMENT,
  replacedSlotId: OLD,
  proposedSlotId: NEW,
  idempotencyKey: KEY,
};

const VIEW = {
  id: REQUEST,
  enrollmentId: ENROLLMENT,
  kind: 'swap',
  sentBy: 'student',
  state: 'open',
  replaced: { slotId: OLD, dayOfWeek: 2, startTimeLocal: '18:00' },
  proposed: { slotId: NEW, dayOfWeek: 4, startTimeLocal: '18:00' },
  answerDueAt: '2026-08-14T10:00:00.000Z',
  pausedAt: null,
  graceEndsAt: '2026-08-12T10:10:00.000Z',
  createdAt: '2026-08-12T10:00:00.000Z',
  closedAt: null,
  proposedActive: true,
};

describe('006:T041 programme.timeRequests (user surface)', () => {
  it('sends a swap naming the enrollment, the time it replaces and the proposed one, keyed', () => {
    expect(timeRequestSendInput.parse(SEND)).toEqual(SEND);
  });

  it('refuses any field naming a party or a gender (R-GENDER-4)', () => {
    expect(timeRequestSendInput.safeParse({ ...SEND, gender: 'female' }).success).toBe(false);
    expect(timeRequestSendInput.safeParse({ ...SEND, sentBy: 'teacher' }).success).toBe(false);
  });

  it('refuses a send with no key, and an answer with no request', () => {
    const { idempotencyKey: _key, ...unkeyed } = SEND;
    expect(timeRequestSendInput.safeParse(unkeyed).success).toBe(false);
    expect(timeRequestActionInput.safeParse({ idempotencyKey: KEY }).success).toBe(false);
  });

  it('answers the request as both parties see it, the window, the pause and the grace', () => {
    expect(timeRequestView.parse(VIEW)).toEqual(VIEW);
    expect(timeRequestView.safeParse({ ...VIEW, state: 'pending' }).success).toBe(false);
  });

  it('answers the open request and the caller’s next allowed date', () => {
    const answer = { open: VIEW, nextAllowedAt: '2026-08-19T10:00:00.000Z' };
    expect(timeRequestGetOutput.parse(answer)).toEqual(answer);
    expect(timeRequestGetOutput.parse({ open: null, nextAllowedAt: null })).toEqual({
      open: null,
      nextAllowedAt: null,
    });
  });

  it('lists the times a swap may propose, the enrollment’s own marked', () => {
    const times = { times: [{ slotId: NEW, dayOfWeek: 4, startTimeLocal: '18:00', own: false }] };
    expect(timeRequestOptionsOutput.parse(times)).toEqual(times);
  });

  it('names every request cause', () => {
    expect(timeRequestRefusal.options).toEqual(
      expect.arrayContaining([
        'not_in_subscription',
        'feature_off',
        'time_request_open',
        'time_request_wait',
        'time_not_held',
        'swap_time_not_offered',
        'weekly_times_same_day',
        'weekly_times_mixed_zones',
        'time_request_not_open',
        'time_request_own',
        'time_request_other',
        'time_request_grace_passed',
        'time_request_paused',
        'time_request_expired',
      ]),
    );
  });

  // PR #167 r1 Minor 1: a time an accepted next-month swap replaces is not swapped mid-month.
  it('names open_matter, a time an accepted next-month swap replaces', () => {
    expect(timeRequestRefusal.options).toContain('open_matter');
  });
});

describe('006:T041 enrollments.cancelTimeRequest and .returnTimeRequest (administrator)', () => {
  const ACTION = { requestId: REQUEST, reason: 'طلب من الطالب', idempotencyKey: KEY };

  it('takes a request, a mandatory reason and a key', () => {
    expect(enrollmentsCancelTimeRequestInput.parse(ACTION)).toEqual(ACTION);
    expect(enrollmentsReturnTimeRequestInput.parse(ACTION)).toEqual(ACTION);
    expect(enrollmentsCancelTimeRequestInput.safeParse({ ...ACTION, reason: '  ' }).success).toBe(
      false,
    );
  });

  it('bounds the reason at 500 characters, the column’s (ERD §15 rule 98)', () => {
    const long = { ...ACTION, reason: 'x'.repeat(501) };
    expect(enrollmentsReturnTimeRequestInput.safeParse(long).success).toBe(false);
    expect(
      enrollmentsReturnTimeRequestInput.safeParse({ ...ACTION, reason: 'x'.repeat(500) }).success,
    ).toBe(true);
  });

  it('answers the request’s state and whether it is returned', () => {
    const out = {
      requestId: REQUEST,
      enrollmentId: ENROLLMENT,
      state: 'cancelled',
      returned: false,
    };
    expect(enrollmentsTimeRequestActionOutput.parse(out)).toEqual(out);
  });

  it('names the administrator’s causes', () => {
    expect(timeRequestAdminRefusal.options).toEqual([
      'time_request_not_open',
      'time_request_open',
      'time_request_returned',
      'time_request_not_counted',
    ]);
  });
});

// 006:T042 (B-MW lane e2; SRS DEC-124; FR-778 to FR-781): the next month's requests and section.
describe('006:T042 programme.timeRequests, the next month', () => {
  const NEXT_SWAP = {
    enrollmentId: ENROLLMENT,
    kind: 'next_swap',
    replacedSlotId: OLD,
    proposedSlotId: NEW,
    idempotencyKey: KEY,
  };
  const NEXT_ADD = {
    enrollmentId: ENROLLMENT,
    kind: 'next_add',
    proposedSlotId: NEW,
    idempotencyKey: KEY,
  };

  it('sends a next-month swap naming the time it replaces, and an add naming none', () => {
    expect(timeRequestSendNextInput.parse(NEXT_SWAP)).toEqual(NEXT_SWAP);
    expect(timeRequestSendNextInput.parse(NEXT_ADD)).toEqual(NEXT_ADD);
  });

  it('refuses a swap with no replaced time and an add naming one', () => {
    const { replacedSlotId: _replaced, ...swapWithout } = NEXT_SWAP;
    expect(timeRequestSendNextInput.safeParse(swapWithout).success).toBe(false);
    expect(timeRequestSendNextInput.safeParse({ ...NEXT_ADD, replacedSlotId: OLD }).success).toBe(
      false,
    );
  });

  it('refuses the mid-subscription kind, a party, a gender, and no key', () => {
    expect(timeRequestSendNextInput.safeParse({ ...NEXT_SWAP, kind: 'swap' }).success).toBe(false);
    expect(timeRequestSendNextInput.safeParse({ ...NEXT_SWAP, gender: 'male' }).success).toBe(
      false,
    );
    expect(timeRequestSendNextInput.safeParse({ ...NEXT_SWAP, sentBy: 'student' }).success).toBe(
      false,
    );
    const { idempotencyKey: _key, ...unkeyed } = NEXT_ADD;
    expect(timeRequestSendNextInput.safeParse(unkeyed).success).toBe(false);
  });

  it('asks the options of an add or a swap the same way', () => {
    expect(
      timeRequestNextOptionsInput.parse({ enrollmentId: ENROLLMENT, kind: 'next_add' }),
    ).toEqual({
      enrollmentId: ENROLLMENT,
      kind: 'next_add',
    });
    expect(
      timeRequestNextOptionsInput.safeParse({ enrollmentId: ENROLLMENT, kind: 'next_swap' })
        .success,
    ).toBe(false);
  });

  it('answers a next month of 0, under a discount of 100 % (PR #176 r2, follow-up 1)', () => {
    const section = {
      shown: true,
      sendable: true,
      opensAt: '2026-12-20T16:45:00.000Z',
      cutoffAt: '2026-12-25T16:00:00.000Z',
      times: [{ slotId: OLD, dayOfWeek: 2, startTimeLocal: '18:00' }],
      cap: 3,
      cut: [],
      leaving: [],
      current: { sessionCount: 8, total_piasters: 0 },
      next: { sessionCount: 8, sessionPrice_piasters: 0, total_piasters: 0 },
    };
    expect(timeRequestNextMonthOutput.parse(section)).toEqual(section);
  });

  it('answers the section: the window, the times that renew, the cap’s cut and the price in numbers', () => {
    const section = {
      shown: true,
      sendable: true,
      opensAt: '2026-12-20T16:45:00.000Z',
      cutoffAt: '2026-12-25T16:00:00.000Z',
      times: [{ slotId: OLD, dayOfWeek: 2, startTimeLocal: '18:00' }],
      cap: 3,
      cut: [],
      leaving: [NEW],
      current: { sessionCount: 8, total_piasters: 80_000 },
      next: { sessionCount: 12, sessionPrice_piasters: 10_000, total_piasters: 120_000 },
    };
    expect(timeRequestNextMonthOutput.parse(section)).toEqual(section);
    expect(
      timeRequestNextMonthInput.safeParse({ enrollmentId: ENROLLMENT, userId: OLD }).success,
    ).toBe(false);
  });

  it('names the next month’s causes: the three, and the student’s removal’s two (§H 59 (1))', () => {
    expect(timeRequestNextRefusal.options).toEqual([
      'next_month_not_open',
      'next_month_cutoff_passed',
      'weekly_times_above_cap',
      'next_leaving_student_only',
      'next_times_none_kept',
      // §H 67 (lane h; rule d): the return's two.
      'next_return_not_returnable',
      'next_return_student_only',
    ]);
  });

  // §H 67 (B-MW lane h; ERD §15 rule 106): the student's return from an accepted next-month swap.
  it('sends a return naming the swap it returns from and its old time, and only a return names one', () => {
    const RETURN = {
      enrollmentId: ENROLLMENT,
      kind: 'next_return',
      returnsRequestId: NEW,
      proposedSlotId: OLD,
      idempotencyKey: KEY,
    };
    expect(timeRequestSendNextInput.parse(RETURN)).toEqual(RETURN);
    const { returnsRequestId: _swap, ...unnamed } = RETURN;
    expect(timeRequestSendNextInput.safeParse(unnamed).success).toBe(false);
    expect(timeRequestSendNextInput.safeParse({ ...RETURN, replacedSlotId: OLD }).success).toBe(
      false,
    );
    expect(timeRequestSendNextInput.safeParse({ ...NEXT_SWAP, returnsRequestId: NEW }).success).toBe(
      false,
    );
    expect(timeRequestSendNextInput.safeParse({ ...NEXT_ADD, returnsRequestId: NEW }).success).toBe(
      false,
    );
  });

  it('answers a return’s freed time, the section’s returnable swaps, and the undo by a return', () => {
    expect(timeRequestKind.options).toContain('next_return');
    expect(timeRequestUndoCause.options).toEqual(['removed_by_student', 'returned_by_request']);
    const time = { slotId: OLD, dayOfWeek: 2, startTimeLocal: '18:00' };
    const later = { slotId: NEW, dayOfWeek: 4, startTimeLocal: '18:00' };
    const section = {
      shown: true,
      sendable: true,
      opensAt: '2026-12-20T16:45:00.000Z',
      cutoffAt: '2026-12-25T16:00:00.000Z',
      times: [later],
      cap: 3,
      cut: [],
      leaving: [],
      returnable: [{ requestId: ENROLLMENT, from: time, to: later }],
      current: null,
      next: null,
    };
    expect(timeRequestNextMonthOutput.parse(section)).toEqual(section);
    expect(
      timeRequestNextMonthOutput.safeParse({ ...section, returnable: [{ requestId: ENROLLMENT }] })
        .success,
    ).toBe(false);
  });

  // B-MW lane h, round 6 (the coordinator’s items after the return): additive, both optional.
  it('answers the requests left within the count, and a next-month time’s accepted change', () => {
    const base = { open: null, nextAllowedAt: null };
    expect(timeRequestGetOutput.parse({ ...base, requests: { left: 1, total: 2 } }).requests).toEqual({
      left: 1,
      total: 2,
    });
    expect(timeRequestGetOutput.safeParse({ ...base, requests: { left: 3, total: 2 } }).success).toBe(
      false,
    );
    expect(timeRequestGetOutput.safeParse({ ...base, requests: { left: 0, total: 0 } }).success).toBe(
      false,
    );
    const old = { slotId: OLD, dayOfWeek: 2, startTimeLocal: '18:00' };
    const swapped = {
      slotId: NEW,
      dayOfWeek: 4,
      startTimeLocal: '18:00',
      acceptedChange: { kind: 'next_swap', requestId: ENROLLMENT, replaced: old },
    };
    const section = {
      shown: true,
      sendable: true,
      opensAt: '2026-12-20T16:45:00.000Z',
      cutoffAt: '2026-12-25T16:00:00.000Z',
      times: [swapped, old],
      cap: 3,
      cut: [],
      leaving: [],
      current: null,
      next: null,
    };
    expect(timeRequestNextMonthOutput.parse(section)).toEqual(section);
    const returned = { ...swapped, acceptedChange: { ...swapped.acceptedChange, kind: 'next_return' } };
    expect(timeRequestNextMonthOutput.safeParse({ ...section, times: [returned] }).success).toBe(false);
  });

  // 006:T042 (§C2 16; §H 59 (1); red first): the student's removal, the whole set of his times
  // leaving at once (none: every time taken back), keyed, the times distinct.
  it('takes the student’s leaving times as one set, keyed', () => {
    const leaving = { enrollmentId: ENROLLMENT, leavingSlotIds: [OLD], idempotencyKey: KEY };
    expect(timeRequestNextLeavingInput.parse(leaving)).toEqual(leaving);
    expect(timeRequestNextLeavingInput.parse({ ...leaving, leavingSlotIds: [] })).toEqual({
      ...leaving,
      leavingSlotIds: [],
    });
    expect(
      timeRequestNextLeavingInput.safeParse({ ...leaving, leavingSlotIds: [OLD, OLD] }).success,
    ).toBe(false);
    expect(
      timeRequestNextLeavingInput.safeParse({ ...leaving, leavingSlotIds: ['x'] }).success,
    ).toBe(false);
    const { idempotencyKey: _key, ...unkeyed } = leaving;
    expect(timeRequestNextLeavingInput.safeParse(unkeyed).success).toBe(false);
    expect(timeRequestNextLeavingInput.safeParse({ ...leaving, userId: OLD }).success).toBe(false);
  });
});
