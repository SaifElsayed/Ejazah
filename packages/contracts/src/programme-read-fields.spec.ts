// B-FA lane x (T030; the owner's approval of lanes p's and a's questions, «موافق», review session,
// 2026-12-01): the read fields the phone's screens need, additive (R-API-9), each optional so an
// earlier answer still parses. Written before the fields and run red first: an unknown key is
// stripped by `z.object`, so each case fails until its field exists.
//   - Q-p1: `sessions.get`'s waiting «did not happen» claim, `notHeldClaim`;
//   - Q-p2: `sessions.get`'s `noTimeCancelOpensAt`, the instant the student's cancel is admitted from;
//   - Q-p3: `programme.get`'s `assessmentKind` and `refundRequestOpen`;
//   - Q-p4: the profile's programme package's `bookAgainOpen`;
//   - (Q-p5, `offerTerms`' track and fee, removed by B-FA lane k on the review session's decision of
//     2026-12-01, the owner's «شيل الخمسة»: the offer form shows the package price only.)
//   - Q-p6: `platform.publicConfig`'s per-track `packageCreation` (lane x's `recitationProgrammeEnabled`
//     replaced by B-FA lane k, 006:T034, the review session's decision of 2026-12-01).
// (Q-p8, `setRenewal`'s late lists naming the student, went with the package's switch: B-FA lane r2,
// 2026-12-01, the owner's «لا انا عايز زر التجديد يكون لكل اشتراك».)
import { describe, expect, it } from 'vitest';

import { discoveryProgrammePackage } from './discovery.js';
import { publicConfigOutput } from './platform.js';
import { programmeGetOutput, programmeOfferTerms } from './programme.js';
import { sessionsGetOutput } from './sessions.js';

const SESSION = '0199d0a0-0000-7000-8000-000000003a01';
const ENROLLMENT = '0199d0a0-0000-7000-8000-000000003a02';
const OTHER = '0199d0a0-0000-7000-8000-000000003a03';
const PACKAGE = '0199d0a0-0000-7000-8000-000000003a04';
const SUBJECT = '0199d0a0-0000-7000-8000-000000003a05';

const GOT = {
  sessionId: SESSION,
  enrollmentId: ENROLLMENT,
  sequenceNumber: 1,
  localDate: '2026-12-02',
  startTimeLocal: '17:00',
  timezone: 'Africa/Cairo',
  startsAt: '2026-12-02T15:00:00.000Z',
  endsAt: '2026-12-02T15:30:00.000Z',
  lengthMinutes: 30,
  status: 'done',
  counterparty: { userId: OTHER, displayName: 'أحمد سالم', deleted: false },
  join: { opensAt: '2026-12-02T14:50:00.000Z', closesAt: '2026-12-02T15:30:00.000Z' },
  counterpartyInRoom: false,
} as const;

/** A claim on Wed 12/2 18:00 Cairo, answerable for 48 hours: until Fri 12/4 18:00 Cairo. */
const CLAIM = {
  by: 'teacher',
  reason: 'الطالب لم يدخل',
  claimedAt: '2026-12-02T16:00:00.000Z',
  answerBy: '2026-12-04T16:00:00.000Z',
} as const;

describe('sessions.get’s waiting claim (Q-p1)', () => {
  it('carries who claimed, the reason, when, and the answer’s deadline', () => {
    expect(sessionsGetOutput.parse({ ...GOT, notHeldClaim: CLAIM }).notHeldClaim).toEqual(CLAIM);
  });

  it('takes null (none waiting) and absence', () => {
    expect(sessionsGetOutput.parse({ ...GOT, notHeldClaim: null }).notHeldClaim).toBeNull();
    expect(sessionsGetOutput.parse(GOT).notHeldClaim).toBeUndefined();
  });

  it('refuses a claim by anyone else, a blank reason or a time not an instant', () => {
    for (const refused of [
      { ...CLAIM, by: 'admin' },
      { ...CLAIM, reason: ' ' },
      { ...CLAIM, answerBy: '2026-12-04' },
    ]) {
      expect(sessionsGetOutput.safeParse({ ...GOT, notHeldClaim: refused }).success).toBe(false);
    }
  });
});

describe('sessions.get’s noTimeCancelOpensAt (Q-p2)', () => {
  it('carries the instant the student’s cancel is admitted from (postponed Mon: Thu 00:00 Cairo)', () => {
    const opensAt = '2026-12-03T22:00:00.000Z';
    expect(
      sessionsGetOutput.parse({ ...GOT, noTimeCancelOpensAt: opensAt }).noTimeCancelOpensAt,
    ).toBe(opensAt);
  });

  it('takes null and absence, and refuses a date that is no instant', () => {
    expect(
      sessionsGetOutput.parse({ ...GOT, noTimeCancelOpensAt: null }).noTimeCancelOpensAt,
    ).toBeNull();
    expect(sessionsGetOutput.parse(GOT).noTimeCancelOpensAt).toBeUndefined();
    expect(sessionsGetOutput.safeParse({ ...GOT, noTimeCancelOpensAt: '2026-12-04' }).success).toBe(
      false,
    );
  });
});

/** An awaiting programme, as `programme.get` answers it before these fields. */
const AWAITING = {
  state: 'awaiting_offer',
  offerDueAt: null,
  payBy: null,
  offer: null,
  plan: null,
  monthsPaid: 0,
  monthCount: null,
  nextDueAt: null,
  paused: null,
  renewOpen: false,
  chargePending: false,
  payeePending: false,
  payBlocked: false,
  teacherUnavailable: false,
  card: null,
  stopRequestFrom: null,
  payReminderFrom: null,
  offerTerms: null,
  stopRequestOpen: false,
} as const;

describe('programme.get’s assessment kind and refund request (Q-p3)', () => {
  it('carries the assessment kind', () => {
    for (const kind of ['paid', 'free', 'none'] as const) {
      expect(programmeGetOutput.parse({ ...AWAITING, assessmentKind: kind }).assessmentKind).toBe(
        kind,
      );
    }
  });

  it('refuses a kind outside the three', () => {
    expect(programmeGetOutput.safeParse({ ...AWAITING, assessmentKind: 'gift' }).success).toBe(
      false,
    );
  });

  it('carries whether the refund request is open (the teacher absent twice)', () => {
    expect(
      programmeGetOutput.parse({ ...AWAITING, refundRequestOpen: true }).refundRequestOpen,
    ).toBe(true);
    expect(programmeGetOutput.safeParse({ ...AWAITING, refundRequestOpen: 'yes' }).success).toBe(
      false,
    );
  });
});

// B-FA lane k, second run (the review session's decision, 2026-12-01; the owner's «شيل الخمسة»): the
// offer form's terms are the slot and the prices alone; lane x's Q-p5 track and fee are removed.
// Red first on the contract that still named them.
describe('the offer form’s terms: the slot and the prices only (Q-p5 removed)', () => {
  it('names no track and no fee', () => {
    // 006:T035 (B-FA lane k, rule d; FR-765): and the offer's cap. 006:T040 (B-MW lane d, rule d;
    // FR-771): and the times and the student's preferences; 2026-12-03 (§H 45): the free times to
    // swap to.
    expect(Object.keys(programmeOfferTerms.shape).sort()).toEqual([
      // 006:T060 (rule d; FR-808): the teacher's expected shares.
      'expectedShares',
      'freeTimes',
      // 006:T046 (rule d; FR-796): the pair's last notes.
      'lastNotes',
      'maxSessionCount',
      'preferences',
      'prices',
      'slotMinutes',
      'times',
    ]);
  });
});

describe('the profile’s programme package: bookAgainOpen (Q-p4)', () => {
  const SHOWN = {
    packageId: PACKAGE,
    subject: { id: SUBJECT, nameAr: 'تسميع', nameEn: 'Recitation' },
    track: 'recitation',
    isProgramme: true,
    prices: { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 },
    priceRange: { lowest_piasters: 15_000, highest_piasters: 25_000 },
    assessmentPrice_piasters: 30_000,
  } as const;

  it('carries whether the student may book it again with no assessment', () => {
    expect(discoveryProgrammePackage.parse({ ...SHOWN, bookAgainOpen: true }).bookAgainOpen).toBe(
      true,
    );
  });
});

describe('platform.publicConfig’s packageCreation (Q-p6, replaced by 006:T034)', () => {
  const CONFIG = {
    supportEmail: 'support@example.com',
    termsVersion: '1',
    checkout: {
      confirmationTimeoutSeconds: 60,
      processingPollSeconds: 3,
      confirmingPollSeconds: 5,
      confirmingPollWindowMinutes: 10,
    },
    teacherSharePercent: 85,
    paymentMode: 'test',
    programmeEnabled: true,
  } as const;

  it('carries whether each track takes a new package', () => {
    const packageCreation = { ijazah: false, recitation: true };
    expect(publicConfigOutput.parse({ ...CONFIG, packageCreation }).packageCreation).toEqual(
      packageCreation,
    );
  });
});

// 006:T050 (R4; the owner's approval of 2026-12-15): that the offer lapsed, and nothing of any other
// closing: the field has no room for a reason.
describe('programme.get’s offerLapsed', () => {
  const said = (value: unknown) =>
    (
      programmeGetOutput.parse({ ...AWAITING, state: 'closed', ...(value as object) }) as {
        offerLapsed?: unknown;
      }
    ).offerLapsed;

  it('carries whether booking again is open, and is absent from an older server', () => {
    expect(said({ offerLapsed: { bookAgainOpen: true } })).toEqual({ bookAgainOpen: true });
    expect(said({})).toBeUndefined();
  });

  it('drops a reason put beside it', () => {
    expect(said({ offerLapsed: { bookAgainOpen: false, reason: 'teacher_suspended' } })).toEqual({
      bookAgainOpen: false,
    });
    expect(
      programmeGetOutput.parse({ ...AWAITING, cancellationReason: 'admin' }),
    ).not.toHaveProperty('cancellationReason');
  });
});
