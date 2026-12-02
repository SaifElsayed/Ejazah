// B-FA lane x (T031, T032's panel; the owner's approval of lane a's questions, «موافق», review
// session, 2026-12-01): the read fields the panel's screens need, additive (R-API-9), each optional
// so an earlier answer still parses. Written before the fields and run red first: an unknown key is
// stripped by `z.object`, so each case fails until its field exists.
//   - Q-a1: `programmes.get`'s assessment kind, free return, both postponements and the «did not
//     happen» claim with its answer; the session monitor's `notHeldAgreed`;
//   - Q-a2: the free offers list names the administrators who started and ended each offer;
//   - Q-a3: the case amount's `excusableCap_piasters` (4 × 200, fee 300, 2 taken: 385.00; 006:T035).
import { describe, expect, it } from 'vitest';

import { freeOfferItem } from './free-offers.js';
import { paymentsCaseAmountOutput } from './payments.js';
import { programmesGetOutput } from './programme.js';
import { monitorSession } from './sessions.js';

const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;

const PROGRAMME = {
  enrollmentId: id(1),
  teacher: { displayName: 'المعلمة سارة' },
  student: { displayName: 'آمال' },
  state: 'awaiting_offer',
  offerDueAt: null,
  payBy: null,
  offer: null,
  plan: null,
  monthsPaid: 0,
  monthCount: null,
  nextDueAt: null,
  pausedAt: null,
  closedAt: null,
  orders: [],
  requests: [],
  cardSaved: false,
} as const;

describe('programmes.get’s assessment lines (Q-a1)', () => {
  it('carries the assessment kind', () => {
    expect(programmesGetOutput.parse({ ...PROGRAMME, assessmentKind: 'free' }).assessmentKind).toBe(
      'free',
    );
  });

  it('carries the free return: its instant and reason, or null', () => {
    const freeReturn = { returnedAt: '2026-12-01T10:00:00.000Z', reason: 'teacher_absent' };
    expect(programmesGetOutput.parse({ ...PROGRAMME, freeReturn }).freeReturn).toEqual(freeReturn);
    expect(programmesGetOutput.parse({ ...PROGRAMME, freeReturn: null }).freeReturn).toBeNull();
  });

  it('refuses a free return reason outside the stored list', () => {
    expect(
      programmesGetOutput.safeParse({
        ...PROGRAMME,
        freeReturn: { returnedAt: '2026-12-01T10:00:00.000Z', reason: 'gift' },
      }).success,
    ).toBe(false);
  });

  it('carries both parties’ postponement instants', () => {
    const postponements = {
      studentPostponedAt: '2026-12-01T08:00:00.000Z',
      teacherPostponedAt: null,
    };
    expect(programmesGetOutput.parse({ ...PROGRAMME, postponements }).postponements).toEqual(
      postponements,
    );
  });

  it('carries the «did not happen» claim and its answer', () => {
    const notHeld = {
      by: 'student',
      reason: 'المعلم لم يدخل',
      claimedAt: '2026-12-02T16:00:00.000Z',
      sessionId: id(2),
      answer: 'agreed',
      answeredAt: '2026-12-03T09:00:00.000Z',
    };
    expect(programmesGetOutput.parse({ ...PROGRAMME, notHeld }).notHeld).toEqual(notHeld);
  });

  it('carries a waiting claim, its answer null, and none as null', () => {
    const waiting = {
      by: 'teacher',
      reason: 'الطالب لم يدخل',
      claimedAt: '2026-12-02T16:00:00.000Z',
      sessionId: id(2),
      answer: null,
      answeredAt: null,
    };
    expect(programmesGetOutput.parse({ ...PROGRAMME, notHeld: waiting }).notHeld).toEqual(waiting);
    expect(programmesGetOutput.parse({ ...PROGRAMME, notHeld: null }).notHeld).toBeNull();
  });
});

describe('the session monitor’s agreed claim (Q-a1)', () => {
  const SESSION = {
    sessionId: id(3),
    sequenceNumber: 1,
    localDate: '2026-12-02',
    startTimeLocal: '17:00',
    timezone: 'Africa/Cairo',
    startsAt: '2026-12-02T15:00:00.000Z',
    endsAt: '2026-12-02T15:30:00.000Z',
    status: 'cancelled_by_agreement',
    cancellable: false,
    correctable: false,
  } as const;
  const agreed = {
    by: 'student',
    reason: 'المعلم لم يدخل',
    answeredAt: '2026-12-03T09:00:00.000Z',
  };

  it('carries notHeldAgreed, the phone’s shape', () => {
    expect(monitorSession.parse({ ...SESSION, notHeldAgreed: agreed }).notHeldAgreed).toEqual(
      agreed,
    );
  });

  it('refuses a claim by anyone else', () => {
    expect(
      monitorSession.safeParse({ ...SESSION, notHeldAgreed: { ...agreed, by: 'admin' } }).success,
    ).toBe(false);
  });
});

describe('the free offers list names the administrators (Q-a2)', () => {
  const OFFER = {
    offerId: id(4),
    track: 'recitation',
    startedAt: '2026-12-01T08:00:00.000Z',
    startedBy: id(5),
    endsAt: '2026-12-20T22:00:00.000Z',
    endedAt: '2026-12-20T22:00:00.000Z',
    endedBy: null,
    endReason: 'end_date',
    periodMode: 'none',
    periodDays: null,
    startedWith: { count: 1, everyDays: 0, dailyCap: 0 },
  } as const;

  it('names the administrator who started it', () => {
    expect(freeOfferItem.parse({ ...OFFER, startedByName: 'سعيد' }).startedByName).toBe('سعيد');
  });

  it('names the administrator who ended it, null while open or for an end at the end date', () => {
    expect(freeOfferItem.parse({ ...OFFER, endedByName: 'منى' }).endedByName).toBe('منى');
    expect(freeOfferItem.parse({ ...OFFER, endedByName: null }).endedByName).toBeNull();
  });
});

describe('the case amount’s excusable cap (Q-a3)', () => {
  // 006:T035 (FR-765): 4 × 200 EGP, the fee 300, 2 taken: the untaken 250 refunded, nothing released
  // (DEC-119); the excused release's cap 210 + 2 × 87.50 = 385.00 (DEC-120).
  const DROPOUT = {
    cause: 'recitation_dropout',
    refund_piasters: 25_000,
    release_piasters: 0,
    refunded_piasters: 0,
  } as const;

  it('carries the cap on a recitation dropout', () => {
    const amount = { ...DROPOUT, excusableCap_piasters: 38_500 };
    expect(paymentsCaseAmountOutput.parse({ amount }).amount).toEqual(amount);
  });

  it('carries the cap on an end by the administration that covered a suspension', () => {
    const amount = {
      cause: 'direct_end',
      refund_piasters: 25_000,
      release_piasters: 0,
      refunded_piasters: 0,
      excusableCap_piasters: 38_500,
    };
    expect(paymentsCaseAmountOutput.parse({ amount }).amount).toEqual(amount);
  });

  it('refuses a negative or fractional cap', () => {
    for (const cap of [-1, 0.5]) {
      expect(
        paymentsCaseAmountOutput.safeParse({ amount: { ...DROPOUT, excusableCap_piasters: cap } })
          .success,
      ).toBe(false);
    }
  });
});

// B-FA lane r2 (the review session's Q-a6 (a), under the owner's Q-a3 approval, 2026-12-01): the
// case amount says an excused release is already live (`excusedLive: true`), from the same
// `excusedAddOf` answer; admin-only, additive (R-API-9). Written before the field, run red first.
describe('the case amount’s live excused release (Q-a6 (a))', () => {
  const DROPOUT = {
    cause: 'recitation_dropout',
    refund_piasters: 25_000,
    release_piasters: 0,
    refunded_piasters: 0,
  } as const;

  it('carries excusedLive on a recitation dropout and on an end that covered one', () => {
    for (const amount of [
      { ...DROPOUT, excusedLive: true },
      { ...DROPOUT, cause: 'direct_end', excusedLive: true },
    ]) {
      expect(paymentsCaseAmountOutput.parse({ amount }).amount).toEqual(amount);
    }
  });

  it('takes only true', () => {
    expect(
      paymentsCaseAmountOutput.safeParse({ amount: { ...DROPOUT, excusedLive: false } }).success,
    ).toBe(false);
  });
});
