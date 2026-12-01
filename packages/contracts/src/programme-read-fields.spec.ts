// B-FA lane x (T030; the owner's approval of lanes p's and a's questions, «موافق», review session,
// 2026-12-01): the read fields the phone's screens need, additive (R-API-9), each optional so an
// earlier answer still parses. Written before the fields and run red first: an unknown key is
// stripped by `z.object`, so each case fails until its field exists.
//   - Q-p1: `sessions.get`'s waiting «did not happen» claim, `notHeldClaim`;
//   - Q-p2: `sessions.get`'s `noTimeCancelOpensAt`, the instant the student's cancel is admitted from;
//   - Q-p3: `programme.get`'s `assessmentKind` and `refundRequestOpen`;
//   - Q-p4: the profile's programme package's `bookAgainOpen`;
//   - Q-p5: `offerTerms`' `track` and `assessmentDeducted_piasters`;
//   - Q-p6: `platform.publicConfig`'s `recitationProgrammeEnabled`;
//   - Q-p8: `setRenewal`'s late open lists name the student.
import { describe, expect, it } from 'vitest';

import { discoveryProgrammePackage } from './discovery.js';
import { packagesSetRenewalOutput } from './packages.js';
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

describe('the offer form’s terms: the track and the fee (Q-p5)', () => {
  const TERMS = {
    slotMinutes: 45,
    prices: { m30_piasters: 15_000, m45_piasters: 25_000, m60_piasters: 30_000 },
  };

  it('carries the track', () => {
    expect(programmeOfferTerms.parse({ ...TERMS, track: 'recitation' }).track).toBe('recitation');
  });

  it('carries the fee the rest is reduced by (500 EGP paid; 0 free or none)', () => {
    expect(
      programmeOfferTerms.parse({ ...TERMS, assessmentDeducted_piasters: 50_000 })
        .assessmentDeducted_piasters,
    ).toBe(50_000);
    expect(
      programmeOfferTerms.parse({ ...TERMS, assessmentDeducted_piasters: 0 })
        .assessmentDeducted_piasters,
    ).toBe(0);
  });

  it('refuses a negative or fractional fee', () => {
    expect(
      programmeOfferTerms.safeParse({ ...TERMS, assessmentDeducted_piasters: -1 }).success,
    ).toBe(false);
    expect(
      programmeOfferTerms.safeParse({ ...TERMS, assessmentDeducted_piasters: 0.5 }).success,
    ).toBe(false);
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

describe('platform.publicConfig’s recitationProgrammeEnabled (Q-p6)', () => {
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

  it('carries the recitation programme’s switch', () => {
    expect(
      publicConfigOutput.parse({ ...CONFIG, recitationProgrammeEnabled: true })
        .recitationProgrammeEnabled,
    ).toBe(true);
  });
});

describe('setRenewal’s late open names the student (Q-p8)', () => {
  it('names the student of a renewal opened', () => {
    const answer = {
      renewalEnabled: true,
      lateOpen: {
        opened: [{ endedEnrollmentId: ENROLLMENT, enrollmentId: OTHER, studentName: 'آمال' }],
        notOpened: [],
      },
    };
    expect(packagesSetRenewalOutput.parse(answer)).toStrictEqual(answer);
  });

  it('names the student of a renewal not opened', () => {
    const answer = {
      renewalEnabled: true,
      lateOpen: {
        opened: [],
        notOpened: [{ endedEnrollmentId: ENROLLMENT, cause: 'time_taken', studentName: 'آمال' }],
      },
    };
    expect(packagesSetRenewalOutput.parse(answer)).toStrictEqual(answer);
  });
});
