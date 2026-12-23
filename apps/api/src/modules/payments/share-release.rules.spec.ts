// 003:T105: the releases an enrollment owes and when each falls due (`share-release.rules.ts`).
// The worked example throughout: a 10,000 EGP package of 10 sessions, the teacher's share at 70%
// (7,000 EGP, 700,000 piasters, 700 EGP a session), the ijazah half at 25% (1,750 EGP), the dispute
// window 72 hours.
import { money, type Piasters, piasters, shareLeft, toPlainNumber } from '@ijazah/money';
import { addDays, addHours, addMinutes } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import { refundInPounds } from './share-release.fixtures.js';
import {
  asksRenewal,
  complaintCloseAmount,
  excusedAddOf,
  excusedCapOf,
  halfReached,
  halfWindowHours,
  type PlannedRelease,
  plannedReleases,
  programmeRowMissing,
  type ReleaseFacts,
  type ReleaseOrder,
  type ReleaseProgramme,
  type ReleaseSession,
  refundPartsOf,
  refundShareOf,
  withheldBy,
} from './share-release.rules.js';

const WINDOW = 72;
const ENROLLMENT = '0199d0a0-0000-7000-8000-000000000001';
const TEACHER = '0199d0a0-0000-7000-8000-000000000002';
const STUDENT = '0199d0a0-0000-7000-8000-000000000003';
const PAYMENT = '0199d0a0-0000-7000-8000-000000000004';

/** Session `n` ends on 2026-10-0n at 10:00 UTC (n ≤ 9), then 2026-10-10 and on. */
const FIRST_END = new Date('2026-10-01T10:00:00Z');
const endOf = (n: number): Date => new Date(addDays(FIRST_END, n - 1));
const at = (n: number, outcome: string | undefined): ReleaseSession => ({
  sequenceNumber: n,
  endsAt: endOf(n),
  outcome,
});
/** Ten sessions, the first `done` of them delivered, the rest still `scheduled`. */
const sessionsWith = (done: number, count = 10): ReleaseSession[] =>
  Array.from({ length: count }, (_, index) => at(index + 1, index < done ? 'done' : 'scheduled'));

/** Long after every session's window. */
const LATER = new Date('2026-12-01T00:00:00Z');

function facts(
  overrides: Partial<ReleaseFacts> & {
    readonly track?: 'recitation' | 'ijazah_track';
    readonly status?: ReleaseFacts['enrollment']['status'];
    readonly count?: number;
  } = {},
): ReleaseFacts {
  const { track = 'recitation', status = 'completed', count = 10, ...rest } = overrides;
  const order = rest.order ?? {
    paymentId: PAYMENT,
    kind: 'package' as const,
    instalmentMonth: null,
    paid_piasters: piasters(1_000_000),
    share_piasters: piasters(700_000),
    topup_piasters: piasters(0),
    sharePercent: 70,
    halfPercent: track === 'ijazah_track' ? 25 : null,
    refund: null,
  };
  return {
    enrollment: {
      enrollmentId: ENROLLMENT,
      teacherUserId: TEACHER,
      studentUserId: STUDENT,
      track,
      status,
      sessionCount: count,
      cancellationReason: null,
      programme: null,
    },
    order,
    orders: [order],
    sessions: sessionsWith(count, count),
    caseReasons: [],
    caseOpen: false,
    coversSuspension: false,
    written: [],
    ...rest,
  };
}

const plain = (plan: readonly PlannedRelease[]) =>
  plan.map(({ milestone, amount_piasters, dueAt, due, waitsForCase }) => ({
    milestone,
    amount: amount_piasters === null ? null : toPlainNumber(amount_piasters),
    dueAt: dueAt?.toISOString(),
    due,
    waitsForCase,
  }));

const plan = (input: ReleaseFacts, now: Date = LATER) =>
  plain(plannedReleases(input, { windowHours: WINDOW, now }));

/** The instant 72 hours after session `n` ends. */
const windowAfter = (n: number): string => new Date(addHours(endOf(n), 72)).toISOString();

/**
 * PR #149's review, round 1, Minor 2 (Saif's case): ten sessions, session 3 a teacher no-show, its
 * make-up (#11) booked from the teacher's free times inside the package and ending on day 4, and
 * session 10 ending on day 10. The make-up has the highest sequence number; session 10 ends last.
 */
const madeUpMidPackage = (): ReleaseSession[] => [
  ...Array.from({ length: 10 }, (_, index) =>
    at(index + 1, index === 2 ? 'teacher_no_show' : 'done'),
  ),
  {
    sequenceNumber: 11,
    endsAt: new Date(addHours(endOf(4), 6)),
    outcome: 'done',
    madeUpSequence: 3,
  },
];

describe('recitation_end (ADR 0025 D2: the whole share at the package’s end)', () => {
  it('falls due for the whole share once the package completed and its last session’s window passed', () => {
    expect(plan(facts())).toEqual([
      {
        milestone: 'recitation_end',
        amount: 700_000,
        dueAt: windowAfter(10),
        due: true,
        waitsForCase: false,
      },
    ]);
  });

  it('is held, with when it falls due, inside the last session’s window', () => {
    const inside = new Date(addHours(endOf(10), 71));
    expect(plan(facts(), inside)).toEqual([
      {
        milestone: 'recitation_end',
        amount: 700_000,
        dueAt: windowAfter(10),
        due: false,
        waitsForCase: false,
      },
    ]);
  });

  it('is held while a case is open on the enrollment', () => {
    expect(plan(facts({ caseOpen: true }))).toEqual([
      {
        milestone: 'recitation_end',
        amount: 700_000,
        dueAt: windowAfter(10),
        due: false,
        waitsForCase: true,
      },
    ]);
  });

  it('is held, with its estimate, while the package runs', () => {
    expect(plan(facts({ status: 'confirmed', sessions: sessionsWith(4) }))).toEqual([
      {
        milestone: 'recitation_end',
        amount: 700_000,
        dueAt: windowAfter(10),
        due: false,
        waitsForCase: false,
      },
    ]);
  });

  it('falls due 72 h after the last session to end, not after a make-up with the highest number (#149 r1, Minor 2): 2026-10-13T10:00Z', () => {
    expect(plan(facts({ sessions: madeUpMidPackage() }))).toMatchObject([
      { milestone: 'recitation_end', dueAt: '2026-10-13T10:00:00.000Z' },
    ]);
  });

  it('is owed once: a written release is not planned again', () => {
    expect(
      plan(
        facts({
          written: [
            {
              milestone: 'recitation_end',
              amount_piasters: piasters(700_000),
              topup_piasters: piasters(0),
            },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it('takes off the teacher’s share of a refund recorded outside a case (Q-B1-1 (a)): 1,000 EGP refunded, 700 EGP off', () => {
    const refunded = facts();
    expect(
      plan({
        ...refunded,
        order: {
          ...refunded.order,
          refund: refundInPounds(piasters(100_000), piasters(1_000_000)),
        },
      }),
    ).toMatchObject([{ milestone: 'recitation_end', amount: 630_000 }]);
  });

  it('owes nothing once the whole order was refunded (never below nothing)', () => {
    const refunded = facts();
    expect(
      plan({
        ...refunded,
        order: {
          ...refunded.order,
          refund: refundInPounds(piasters(1_000_000), piasters(1_000_000)),
        },
      }),
    ).toEqual([]);
  });
});

describe('the ijazah track (ADR 0025 D2: 25% at half the sessions, the rest at the end; Q-4 (a))', () => {
  it('falls due for the half (1,750 EGP) after the window of the 5th of 10 delivered, and holds the rest (5,250 EGP)', () => {
    expect(
      plan(facts({ track: 'ijazah_track', status: 'confirmed', sessions: sessionsWith(5) })),
    ).toEqual([
      {
        milestone: 'ijazah_half',
        amount: 175_000,
        dueAt: windowAfter(5),
        due: true,
        waitsForCase: false,
      },
      {
        milestone: 'ijazah_end',
        amount: 525_000,
        dueAt: windowAfter(10),
        due: false,
        waitsForCase: false,
      },
    ]);
  });

  it('holds the half at 4 of 10, with the half-th session’s end as its estimate', () => {
    expect(
      plan(facts({ track: 'ijazah_track', status: 'confirmed', sessions: sessionsWith(4) })),
    ).toEqual([
      {
        milestone: 'ijazah_half',
        amount: 175_000,
        dueAt: windowAfter(5),
        due: false,
        waitsForCase: false,
      },
      {
        milestone: 'ijazah_end',
        amount: 525_000,
        dueAt: windowAfter(10),
        due: false,
        waitsForCase: false,
      },
    ]);
  });

  // 003:T112 (SRS FR-POSTPONE-2, DEC-81; Q-6 (a)): a postponed session counts toward the half only once
  // delivered, through its make-up; postponed itself it is nothing delivered. A pin of T105's rule.
  it('never counts a postponed session toward the half: 4 done and 1 postponed hold it (003:T112)', () => {
    const sessions = sessionsWith(4).map((one) =>
      one.sequenceNumber === 5 ? { ...one, outcome: 'postponed' } : one,
    );
    expect(plan(facts({ track: 'ijazah_track', status: 'confirmed', sessions }))).toMatchObject([
      { milestone: 'ijazah_half', due: false },
      { milestone: 'ijazah_end', due: false },
    ]);
  });

  it('holds the half inside the 72-hour window of the session that reached it (Q-B1-3 (a))', () => {
    const inside = new Date(addHours(endOf(5), 71));
    expect(
      plan(
        facts({ track: 'ijazah_track', status: 'confirmed', sessions: sessionsWith(5) }),
        inside,
      ),
    ).toMatchObject([
      { milestone: 'ijazah_half', due: false },
      { milestone: 'ijazah_end', due: false },
    ]);
  });

  it('takes the refund’s share off the rest at the end (Q-B1-1 (a)): 5,250 − 700 EGP', () => {
    const base = facts({
      track: 'ijazah_track',
      written: [
        {
          milestone: 'ijazah_half',
          amount_piasters: piasters(175_000),
          topup_piasters: piasters(0),
        },
      ],
    });
    expect(
      plan({
        ...base,
        order: {
          ...base.order,
          refund: refundInPounds(piasters(100_000), piasters(1_000_000)),
        },
      }),
    ).toMatchObject([{ milestone: 'ijazah_end', amount: 455_000 }]);
  });

  it('holds the half while a case is open', () => {
    expect(
      plan(
        facts({
          track: 'ijazah_track',
          status: 'confirmed',
          sessions: sessionsWith(6),
          caseOpen: true,
        }),
      ),
    ).toMatchObject([
      { milestone: 'ijazah_half', due: false, waitsForCase: true },
      { milestone: 'ijazah_end', due: false },
    ]);
  });

  it('counts a disputed session by its frozen outcome, and one with none written as nothing', () => {
    // Sessions 1 to 4 delivered; session 5 disputed, its outcome frozen or not yet written.
    const sessions = sessionsWith(4);
    const frozen = sessions.map((one) =>
      one.sequenceNumber === 5 ? { ...one, outcome: 'done' } : one,
    );
    const unwritten = sessions.map((one) =>
      one.sequenceNumber === 5 ? { ...one, outcome: undefined } : one,
    );
    expect(
      plan(facts({ track: 'ijazah_track', status: 'confirmed', sessions: frozen })),
    ).toMatchObject([{ milestone: 'ijazah_half', due: true }, { milestone: 'ijazah_end' }]);
    expect(
      plan(facts({ track: 'ijazah_track', status: 'confirmed', sessions: unwritten })),
    ).toMatchObject([{ milestone: 'ijazah_half', due: false }, { milestone: 'ijazah_end' }]);
  });

  it('falls due for the rest at the end, the share less the half already released', () => {
    expect(
      plan(
        facts({
          track: 'ijazah_track',
          written: [
            {
              milestone: 'ijazah_half',
              amount_piasters: piasters(175_000),
              topup_piasters: piasters(0),
            },
          ],
        }),
      ),
    ).toEqual([
      {
        milestone: 'ijazah_end',
        amount: 525_000,
        dueAt: windowAfter(10),
        due: true,
        waitsForCase: false,
      },
    ]);
  });

  it('falls due at the end 72 h after the last session to end, not after a make-up with the highest number (#149 r1, Minor 2): 2026-10-13T10:00Z', () => {
    expect(
      plan(
        facts({
          track: 'ijazah_track',
          sessions: madeUpMidPackage(),
          written: [
            {
              milestone: 'ijazah_half',
              amount_piasters: piasters(175_000),
              topup_piasters: piasters(0),
            },
          ],
        }),
      ),
    ).toMatchObject([{ milestone: 'ijazah_end', dueAt: '2026-10-13T10:00:00.000Z' }]);
  });

  it('falls due for both at once when the half was never written before the end', () => {
    expect(plan(facts({ track: 'ijazah_track' }))).toMatchObject([
      { milestone: 'ijazah_half', amount: 175_000, due: true },
      { milestone: 'ijazah_end', amount: 525_000, due: true },
    ]);
  });

  it('owes no half when the package completed short of it: the end alone, the 3 delivered (003:T149)', () => {
    const sessions = sessionsWith(10).map((one) =>
      one.sequenceNumber > 3 ? { ...one, outcome: 'student_no_show' } : one,
    );
    expect(plan(facts({ track: 'ijazah_track', sessions }))).toEqual([
      {
        milestone: 'ijazah_end',
        amount: 210_000,
        dueAt: windowAfter(10),
        due: true,
        waitsForCase: false,
      },
    ]);
  });

  it('owes no half on an ijazah order with no kept percent: the end releases the whole share', () => {
    const base = facts({ track: 'ijazah_track' });
    expect(plan({ ...base, order: { ...base.order, halfPercent: null } })).toEqual([
      {
        milestone: 'ijazah_end',
        amount: 700_000,
        dueAt: windowAfter(10),
        due: true,
        waitsForCase: false,
      },
    ]);
  });

  it('releases nothing more on an ijazah dropout (DEC-85)', () => {
    expect(
      plan(
        facts({
          track: 'ijazah_track',
          status: 'cancelled',
          sessions: sessionsWith(6),
          caseReasons: ['teacher_ended'],
        }),
      ),
    ).toEqual([]);
  });
});

describe('the closes that release (Q-5 (a))', () => {
  const closed = (reason: string, sessions: ReleaseSession[] = sessionsWith(3)) =>
    facts({ status: 'cancelled', sessions, caseReasons: [reason] });

  // 006:T027 (SRS DEC-119; the owner's Q-m2 re-asked, 2026-12-01): a recitation teacher's dropout
  // releases nothing to the teacher, replacing 003:T110's share of the delivered and missed sessions
  // (Q-C3 (b)); no release row is planned, so none waits and none is written at 0.
  it('006:T027 red first: releases nothing on a recitation teacher’s dropout, 3 sessions delivered (DEC-119)', () => {
    for (const reason of ['teacher_ended', 'absence_termination']) {
      expect(plan(closed(reason))).toEqual([]);
    }
  });

  it('006:T027 red first: releases nothing for a missed session either (DEC-119, replacing Q-C3 (b))', () => {
    const sessions = sessionsWith(4).map((one) =>
      one.sequenceNumber === 5
        ? { ...one, outcome: 'student_no_show' }
        : one.sequenceNumber > 5
          ? { ...one, outcome: 'cancelled_by_admin' }
          : one,
    );
    expect(plan(closed('teacher_ended', sessions))).toEqual([]);
  });

  it('releases the delivered and missed sessions’ share on a complaint against the student', () => {
    const sessions = [
      at(1, 'done'),
      at(2, 'done'),
      at(3, 'student_no_show'),
      ...sessionsWith(10)
        .slice(3)
        .map((one) => ({ ...one, outcome: 'cancelled_by_admin' })),
    ];
    for (const reason of ['student_fault_confirmed', 'student_banned']) {
      expect(
        plan(facts({ status: 'terminated_no_show', sessions, caseReasons: [reason] })),
      ).toEqual([
        {
          milestone: 'student_complaint_close',
          amount: 210_000,
          dueAt: windowAfter(3),
          due: true,
          waitsForCase: false,
        },
      ]);
    }
  });

  // 003:T112 (SRS FR-POSTPONE-6, DEC-90; Q-4 (a)): the administrator's end on a teacher's complaint
  // against the student closes as a complaint close: the same release.
  it('releases the delivered and missed sessions’ share on the end on a complaint against the student (003:T112)', () => {
    const sessions = [
      at(1, 'done'),
      at(2, 'done'),
      at(3, 'student_no_show'),
      ...sessionsWith(10)
        .slice(3)
        .map((one) => ({ ...one, outcome: 'cancelled_by_admin' })),
    ];
    expect(
      plan(facts({ status: 'cancelled', sessions, caseReasons: ['student_complaint_ended'] })),
    ).toEqual([
      {
        milestone: 'student_complaint_close',
        amount: 210_000,
        dueAt: windowAfter(3),
        due: true,
        waitsForCase: false,
      },
    ]);
  });

  // 006:T027 (rule d; DEC-119): the machinery below is shown on the end on a complaint against the
  // student, the recitation dropout releasing nothing now.
  it('holds a close’s release while its case is open, and inside the last counted window', () => {
    expect(plan({ ...closed('student_complaint_ended'), caseOpen: true })).toMatchObject([
      { milestone: 'student_complaint_close', due: false, waitsForCase: true },
    ]);
    expect(plan(closed('student_complaint_ended'), new Date(addHours(endOf(3), 1)))).toMatchObject([
      { milestone: 'student_complaint_close', due: false, waitsForCase: false },
    ]);
  });

  it('values a delivered make-up as the session it makes up (Q-B1-4 (a))', () => {
    // Sessions 1 and 2 delivered, 3 the teacher missed, made up as session 11 and delivered.
    const sessions = [
      at(1, 'done'),
      at(2, 'done'),
      at(3, 'teacher_no_show'),
      ...sessionsWith(10)
        .slice(3)
        .map((one) => ({ ...one, outcome: 'cancelled_by_admin' })),
      { sequenceNumber: 11, endsAt: endOf(11), outcome: 'done', madeUpSequence: 3 },
    ];
    expect(
      plan(facts({ status: 'cancelled', sessions, caseReasons: ['student_complaint_ended'] })),
    ).toEqual([
      {
        milestone: 'student_complaint_close',
        amount: 210_000,
        dueAt: windowAfter(11),
        due: true,
        waitsForCase: false,
      },
    ]);
  });

  it('gives a make-up of the last session the last one’s value, remainder included', () => {
    const base = facts({
      status: 'cancelled',
      count: 3,
      caseReasons: ['student_complaint_ended'],
      sessions: [
        at(1, 'done'),
        at(2, 'done'),
        at(3, 'teacher_no_show'),
        { sequenceNumber: 4, endsAt: endOf(4), outcome: 'done', madeUpSequence: 3 },
      ],
    });
    expect(
      plan({ ...base, order: { ...base.order, share_piasters: piasters(1_000) } }),
    ).toMatchObject([{ milestone: 'student_complaint_close', amount: 1_000 }]);
  });

  // 003:T125 (SRS DEC-104; an approved rewrite): `admin_ended`, `account_deleted` and
  // `gender_correction` now release `direct_end` (below); any other reason still releases nothing.
  it('releases nothing on any other reason', () => {
    for (const reason of ['admin_cancellation', 'makeup_refused', 'refund_choice']) {
      expect(plan(closed(reason))).toEqual([]);
    }
  });

  it('releases nothing on a dropout before any delivered session', () => {
    expect(plan(closed('teacher_ended', sessionsWith(0)))).toEqual([]);
  });

  it('takes the newest reason that releases', () => {
    expect(
      plan(
        facts({
          status: 'cancelled',
          sessions: sessionsWith(3),
          // 003:T125 (rule d): `gender_correction` now releases, so a reason that never does leads.
          caseReasons: ['makeup_refused', 'student_banned', 'teacher_ended'],
        }),
      ),
    ).toMatchObject([{ milestone: 'student_complaint_close' }]);
  });

  it('takes the half already released off a close after it (Q-B1-5 (a)): 4,200 − 1,750 EGP', () => {
    expect(
      plan(
        facts({
          track: 'ijazah_track',
          status: 'cancelled',
          sessions: sessionsWith(6),
          caseReasons: ['student_banned'],
          written: [
            {
              milestone: 'ijazah_half',
              amount_piasters: piasters(175_000),
              topup_piasters: piasters(0),
            },
          ],
        }),
      ),
    ).toMatchObject([{ milestone: 'student_complaint_close', amount: 245_000 }]);
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T011 (FR-703, FR-706b, FR-725, FR-728; R-512; DEC-94; Q-5 (a)): the programme's releases. The
// worked example: an offer of 40 sessions × 250 EGP = 10,000 EGP, the assessment's fee 500 EGP, the
// share 70 %, the half 25 %; the snapshot's count N + 1 = 41, the assessment session 1. Orders: the
// assessment 50,000 pt (share 35,000), the rest in full 950,000 (share 665,000), or a month
// 100,000 (share 70,000).

const programmeOrder = (
  n: number,
  kind: ReleaseOrder['kind'],
  gross: number,
  share: number,
): ReleaseOrder => ({
  paymentId: `0199d0a0-0000-7000-8000-0000000006${String(n).padStart(2, '0')}`,
  kind,
  instalmentMonth: kind === 'instalment' ? n - 1 : null,
  paid_piasters: piasters(gross),
  share_piasters: piasters(share),
  topup_piasters: piasters(0),
  sharePercent: 70,
  halfPercent: 25,
  refund: null,
});
const ASSESSMENT = programmeOrder(0, 'assessment', 50_000, 35_000);
const REST_IN_FULL = programmeOrder(1, 'rest_in_full', 950_000, 665_000);
/** Months 1 to `count` paid, 100,000 pt each (4 × 25,000), share 70,000. */
const months = (count: number): ReleaseOrder[] =>
  Array.from({ length: count }, (_, index) =>
    programmeOrder(index + 2, 'instalment', 100_000, 70_000),
  );

/**
 * 006:T027 (SRS DEC-117, FR-748): months 1 to `count` paid after the fee, (10,000 − 500) ÷ 40 × 4 =
 * 95,000 pt each, share 66,500.
 */
const monthsAfterFee = (count: number): ReleaseOrder[] =>
  Array.from({ length: count }, (_, index) =>
    programmeOrder(index + 2, 'instalment', 95_000, 66_500),
  );

/** The offer sent 2026-10-03 12:00 UTC; its 48 hours end 2026-10-05 12:00 UTC. */
const PAY_BY = new Date('2026-10-05T12:00:00Z');

function programmeFacts({
  orders,
  status = 'confirmed',
  cancellationReason = null,
  programme = {},
  delivered = 1,
  count = 41,
  caseOpen = false,
  written = [],
}: {
  readonly orders: readonly ReleaseOrder[];
  readonly status?: ReleaseFacts['enrollment']['status'];
  readonly cancellationReason?: string | null;
  readonly programme?: Partial<ReleaseProgramme>;
  readonly delivered?: number;
  readonly count?: number;
  readonly caseOpen?: boolean;
  readonly written?: ReleaseFacts['written'];
}): ReleaseFacts {
  const [first = ASSESSMENT] = orders;
  return {
    enrollment: {
      enrollmentId: ENROLLMENT,
      teacherUserId: TEACHER,
      studentUserId: STUDENT,
      track: 'ijazah_track',
      status,
      sessionCount: count,
      cancellationReason,
      programme: {
        state: 'active',
        total_piasters: piasters(1_000_000),
        payByAt: PAY_BY,
        closedAt: null,
        payBlockedOpen: false,
        ...programme,
      },
    },
    order: first,
    orders,
    sessions: sessionsWith(delivered, count),
    caseReasons: [],
    caseOpen,
    coversSuspension: false,
    written,
  };
}

/** 003:T149: the sessions after the assessment in their months, 4 each, as the job writes them. */
const inMonths = (sessions: readonly ReleaseSession[]): ReleaseSession[] =>
  sessions.map((one) =>
    one.sequenceNumber === 1
      ? one
      : { ...one, programmeMonth: Math.ceil((one.sequenceNumber - 1) / 4) },
  );

const milestonesOf = (input: ReleaseFacts, now: Date = LATER) =>
  plan(input, now).map(({ milestone }) => milestone);

describe('006:T011 the assessment while the student has not continued (FR-703, R-512; B-P1 lane e follow-up)', () => {
  it('lists no `ijazah_half` for an assessment-only enrollment (count 1, session 1 delivered)', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT],
      count: 1,
      programme: { state: 'awaiting_offer', total_piasters: piasters(50_000), payByAt: null },
    });
    expect(milestonesOf(input)).not.toContain('ijazah_half');
    expect(plan(input)).toEqual([]);
  });

  it('lists nothing while the offer waits for the student: offered, the 48 hours running', () => {
    expect(plan(programmeFacts({ orders: [ASSESSMENT], programme: { state: 'offered' } }))).toEqual(
      [],
    );
  });

  it('lists no `assessment` release, nor any other, while a `pay_blocked` item is open past pay_by (FR-706b)', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT],
      programme: { state: 'offered', payBlockedOpen: true },
    });
    expect(plan(input)).toEqual([]);
  });

  it('never lets the `assessment` release fall due while a `pay_blocked` item is open (FR-706b)', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT],
      status: 'cancelled',
      cancellationReason: 'offer_lapsed',
      programme: {
        state: 'closed',
        closedAt: new Date('2026-10-07T08:00:00Z'),
        payBlockedOpen: true,
      },
    });
    expect(plan(input)).toEqual([
      {
        milestone: 'assessment',
        amount: 35_000,
        dueAt: '2026-10-07T08:00:00.000Z',
        due: false,
        waitsForCase: false,
      },
    ]);
  });
});

describe('006:T011 the `assessment` release when the student does not continue (DEC-94: 350 of a 500 fee)', () => {
  it('on `offer_declined` falls due at pay_by, the later of the close and pay_by, after session 1’s 72 h', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT],
      status: 'cancelled',
      cancellationReason: 'offer_declined',
      programme: { state: 'closed', closedAt: new Date('2026-10-03T18:00:00Z') },
    });
    expect(plan(input)).toEqual([
      {
        milestone: 'assessment',
        amount: 35_000,
        dueAt: PAY_BY.toISOString(),
        due: true,
        waitsForCase: false,
      },
    ]);
    expect(plan(input, new Date('2026-10-05T11:59:59Z'))).toMatchObject([{ due: false }]);
  });

  it('on `offer_lapsed` falls due at the close when it comes after pay_by (an item approved later)', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT],
      status: 'cancelled',
      cancellationReason: 'offer_lapsed',
      programme: { state: 'closed', closedAt: new Date('2026-10-07T08:00:00Z') },
    });
    expect(plan(input)).toMatchObject([
      { milestone: 'assessment', amount: 35_000, dueAt: '2026-10-07T08:00:00.000Z', due: true },
    ]);
  });

  it('on `assessment_refused` with no offer sent falls due at the close', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT],
      count: 1,
      status: 'cancelled',
      cancellationReason: 'assessment_refused',
      programme: {
        state: 'closed',
        total_piasters: piasters(50_000),
        payByAt: null,
        closedAt: new Date('2026-10-06T09:00:00Z'),
      },
    });
    expect(plan(input)).toMatchObject([
      { milestone: 'assessment', amount: 35_000, dueAt: '2026-10-06T09:00:00.000Z', due: true },
    ]);
  });

  it('waits for session 1’s 72 h when they end after the close and pay_by', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT],
      count: 1,
      status: 'cancelled',
      cancellationReason: 'assessment_refused',
      programme: {
        state: 'closed',
        total_piasters: piasters(50_000),
        payByAt: null,
        closedAt: new Date('2026-10-02T09:00:00Z'),
      },
    });
    expect(plan(input)).toMatchObject([
      { milestone: 'assessment', dueAt: windowAfter(1), due: true },
    ]);
    expect(plan(input, new Date(addHours(endOf(1), 71)))).toMatchObject([{ due: false }]);
  });

  it('waits for an assessment made up: the make-up’s 72 h, not the missed session’s', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT],
      count: 1,
      status: 'cancelled',
      cancellationReason: 'assessment_refused',
      programme: {
        state: 'closed',
        total_piasters: piasters(50_000),
        payByAt: null,
        closedAt: new Date('2026-10-02T09:00:00Z'),
      },
    });
    const madeUp = {
      ...input,
      sessions: [
        at(1, 'teacher_no_show'),
        { sequenceNumber: 2, endsAt: endOf(3), outcome: 'done', madeUpSequence: 1 },
      ],
    };
    expect(plan(madeUp)).toMatchObject([{ milestone: 'assessment', dueAt: windowAfter(3) }]);
  });

  // PR #158 r1 Follow-up 1 (a), the owner, «صلح ومتابعة أ»: no `assessment` share where no assessment
  // was held (session 1's chain consumed by neither `done` nor `student_no_show`); the 500 EGP fee is
  // left to the administrator's compensation case, the teacher's 350 not owed.
  const refusedClose = (sessions: ReleaseFacts['sessions']): ReleaseFacts => ({
    ...programmeFacts({
      orders: [ASSESSMENT],
      count: 1,
      status: 'cancelled',
      cancellationReason: 'assessment_refused',
      programme: {
        state: 'closed',
        total_piasters: piasters(50_000),
        payByAt: null,
        closedAt: new Date('2026-10-06T09:00:00Z'),
      },
    }),
    sessions,
  });

  it('lists no `assessment` release where session 1 was a teacher’s no-show whose remedy lapsed (no assessment held)', () => {
    expect(plan(refusedClose([at(1, 'teacher_no_show')]))).toEqual([]);
  });

  it('lists no `assessment` release where session 1 ended with no make-up (an administrator’s cancellation)', () => {
    expect(plan(refusedClose([at(1, 'cancelled_by_admin')]))).toEqual([]);
  });

  it('lists no `assessment` release where session 1’s make-up was itself not held', () => {
    const sessions = [
      at(1, 'teacher_no_show'),
      { sequenceNumber: 2, endsAt: endOf(3), outcome: 'both_no_show', madeUpSequence: 1 },
    ];
    expect(plan(refusedClose(sessions))).toEqual([]);
  });

  it('owes the `assessment` release where the student missed session 1 (`student_no_show`, consumed)', () => {
    expect(plan(refusedClose([at(1, 'student_no_show')]))).toMatchObject([
      { milestone: 'assessment', amount: 35_000, due: true },
    ]);
  });

  it('is held while a case is open on the enrollment', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT],
      status: 'cancelled',
      cancellationReason: 'offer_declined',
      programme: { state: 'closed', closedAt: new Date('2026-10-03T18:00:00Z') },
      caseOpen: true,
    });
    expect(plan(input)).toMatchObject([
      { milestone: 'assessment', due: false, waitsForCase: true },
    ]);
  });

  it('is owed once: a written `assessment` release is not planned again', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT],
      status: 'cancelled',
      cancellationReason: 'offer_declined',
      programme: { state: 'closed', closedAt: new Date('2026-10-03T18:00:00Z') },
      written: [
        { milestone: 'assessment', amount_piasters: piasters(35_000), topup_piasters: piasters(0) },
      ],
    });
    expect(plan(input)).toEqual([]);
  });

  it('lists no `assessment` release on any other close (a programme stopped after paying)', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT, ...months(4)],
      status: 'cancelled',
      cancellationReason: 'programme_stopped',
      delivered: 12,
      programme: { state: 'closed', closedAt: new Date('2026-10-20T08:00:00Z') },
    });
    expect(milestonesOf(input)).not.toContain('assessment');
  });
});

describe('006:T011 `ijazah_half` once the student continued (FR-728, DEC-94: 25 % of the share of the price as paid)', () => {
  it('in full: 1,750 EGP (25 % × 70 % × 10,000) after the window of the 20th of the 40 offer sessions (session 21), not the first order’s 87.50', () => {
    const input = programmeFacts({ orders: [ASSESSMENT, REST_IN_FULL], delivered: 21 });
    expect(plan(input)).toEqual([
      {
        milestone: 'ijazah_half',
        amount: 175_000,
        dueAt: windowAfter(21),
        due: true,
        waitsForCase: false,
      },
      {
        milestone: 'ijazah_end',
        amount: 525_000,
        dueAt: windowAfter(41),
        due: false,
        waitsForCase: false,
      },
    ]);
  });

  it('006:T027 red first: by months: 1,750 EGP too (DEC-117: 25 % × 70 % × the offer’s 10,000, the fee not in the base, not 1,837.50), months 1 to 6 paid', () => {
    const input = programmeFacts({ orders: [ASSESSMENT, ...monthsAfterFee(6)], delivered: 21 });
    expect(plan(input)).toMatchObject([
      { milestone: 'ijazah_half', amount: 175_000, dueAt: windowAfter(21), due: true },
      // The end held: the shares paid so far (35,000 + 6 × 66,500) less the half.
      { milestone: 'ijazah_end', amount: 259_000, due: false },
    ]);
  });

  it('is capped at the paid orders’ shares: months 1 and 2 paid give 35,000 + 2 × 70,000 = 175,000', () => {
    const input = programmeFacts({ orders: [ASSESSMENT, ...months(2)], delivered: 21 });
    expect(plan(input)).toMatchObject([{ milestone: 'ijazah_half', amount: 175_000 }]);
  });

  it('is capped at the paid orders’ shares less the releases written: 175,000 − a stop’s 105,000', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT, ...months(2)],
      delivered: 21,
      written: [
        {
          milestone: 'programme_stopped',
          amount_piasters: piasters(105_000),
          topup_piasters: piasters(0),
        },
      ],
    });
    expect(plan(input)).toMatchObject([{ milestone: 'ijazah_half', amount: 70_000 }]);
  });

  it('is held at 19 of the 40 offer sessions (sessions 1 to 20 delivered), the assessment never counted', () => {
    const input = programmeFacts({ orders: [ASSESSMENT, REST_IN_FULL], delivered: 20 });
    expect(plan(input)).toMatchObject([
      { milestone: 'ijazah_half', amount: 175_000, dueAt: windowAfter(21), due: false },
      { milestone: 'ijazah_end', due: false },
    ]);
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T027 (SRS DEC-116, DEC-117; FR-747 to FR-751, FR-753; the owner's Q-5 (a) to Q-7 (a)): the
// programme told by its row; the 25 % of the offer's total in both plans; the half over the offer's
// sessions, the assessment never counted (a `none` programme has no session 1); a free session 1 worth
// nothing; the recitation programme's end and dropout by its own orders.

/** Session 1 the assessment (no month) when `assessment`, then the offer's sessions in months of 4. */
const offerSessions = (
  count: number,
  delivered: number,
  { assessment }: { readonly assessment: boolean },
): ReleaseSession[] =>
  Array.from({ length: count }, (_, index) => {
    const offerIndex = assessment ? index - 1 : index;
    return {
      ...at(index + 1, index < delivered ? 'done' : 'scheduled'),
      ...(offerIndex < 0 ? {} : { programmeMonth: Math.floor(offerIndex / 4) + 1 }),
    };
  });

/**
 * 006:T027: a recitation programme, the fee 300 at 70 %. 006:T035 (B-FA lane k, rule d; FR-765): one
 * month, 4 sessions × 200 EGP = 800 (was 12 × 200 = 2,400), the rest in full 500 (share 350).
 */
const recitationOrder = (n: number, kind: ReleaseOrder['kind'], gross: number, share: number) => ({
  ...programmeOrder(n, kind, gross, share),
  halfPercent: null,
});
const RECITATION_ASSESSMENT = recitationOrder(0, 'assessment', 30_000, 21_000);
const RECITATION_REST = recitationOrder(1, 'rest_in_full', 50_000, 35_000);

function recitationFacts({
  orders,
  status,
  delivered,
  cancellationReason = null,
  caseReasons = [],
}: {
  readonly orders: readonly ReleaseOrder[];
  readonly status: ReleaseFacts['enrollment']['status'];
  readonly delivered: number;
  readonly cancellationReason?: string | null;
  readonly caseReasons?: readonly string[];
}): ReleaseFacts {
  const base = programmeFacts({ orders, status, cancellationReason, count: 5 });
  return {
    ...base,
    enrollment: {
      ...base.enrollment,
      track: 'recitation',
      programme: {
        ...(base.enrollment.programme as ReleaseProgramme),
        total_piasters: piasters(80_000),
      },
    },
    sessions: offerSessions(5, delivered, { assessment: true }).map((one) =>
      one.outcome === 'scheduled' && status === 'cancelled'
        ? { ...one, outcome: 'cancelled_by_admin' }
        : one,
    ),
    caseReasons,
  };
}

describe('006:T027 the half over the offer’s sessions and the 25 % of its total (FR-749; Q-6 (a))', () => {
  it('red first: of 41 offer sessions the half is the 21st (session 22), not session 21; of 40 the 20th (session 21)', () => {
    const odd = {
      ...programmeFacts({ orders: [ASSESSMENT, REST_IN_FULL], count: 42 }),
      sessions: offerSessions(42, 21, { assessment: true }),
    };
    expect(plan(odd)).toMatchObject([
      { milestone: 'ijazah_half', dueAt: windowAfter(22), due: false },
      { milestone: 'ijazah_end', due: false },
    ]);
    const even = {
      ...programmeFacts({ orders: [ASSESSMENT, REST_IN_FULL], count: 41 }),
      sessions: offerSessions(41, 21, { assessment: true }),
    };
    expect(plan(even)).toMatchObject([
      { milestone: 'ijazah_half', amount: 175_000, dueAt: windowAfter(21), due: true },
      { milestone: 'ijazah_end', due: false },
    ]);
  });

  it('red first: a programme with no assessment session (`none`, DEC-116, 40 sessions by months at 1,000): 1,750 at the 20th, session 20', () => {
    const input = {
      ...programmeFacts({ orders: months(6), count: 40 }),
      sessions: offerSessions(40, 20, { assessment: false }),
    };
    expect(plan(input)).toMatchObject([
      { milestone: 'ijazah_half', amount: 175_000, dueAt: windowAfter(20), due: true },
      // The end held: the six months' shares less the half.
      { milestone: 'ijazah_end', amount: 245_000, due: false },
    ]);
  });
});

describe('006:T027 what the teacher gets, paid or free (FR-750, FR-751; Q-7 (a))', () => {
  const completed = (orders: readonly ReleaseOrder[], total: number): ReleaseFacts => ({
    ...programmeFacts({
      orders,
      status: 'completed',
      programme: { state: 'active', total_piasters: piasters(total) },
    }),
    sessions: offerSessions(41, 41, { assessment: true }),
  });
  const sumOfPlan = (input: ReleaseFacts): number =>
    plan(input).reduce((sum, { amount }) => sum + (amount ?? 0), 0);

  // 006:T027 (FR-751; the owner's Q-m1 (a)): checkout creates the assessment's order at
  // `assessment_teacher_share_percent`; the release is that order's own share, as the gateway split it.
  it('red first (mutant M-m1): not continued, the assessment’s order at 60 % releases its 300 of 500, not 70 %’s 350', () => {
    const atSixty = { ...ASSESSMENT, share_piasters: piasters(30_000), sharePercent: 60 };
    const input = programmeFacts({
      orders: [atSixty],
      status: 'cancelled',
      cancellationReason: 'offer_declined',
      programme: { state: 'closed', closedAt: new Date('2026-10-03T18:00:00Z') },
    });
    expect(plan(input)).toMatchObject([{ milestone: 'assessment', amount: 30_000, due: true }]);
  });

  it('red first: free and continued, the offer 9,500: the package share only, 6,650, in either plan, nothing for the assessment', () => {
    const inFull = completed([programmeOrder(1, 'rest_in_full', 950_000, 665_000)], 950_000);
    expect(plan(inFull)).toMatchObject([
      { milestone: 'ijazah_half', amount: 166_250 },
      { milestone: 'ijazah_end', amount: 498_750 },
    ]);
    expect(sumOfPlan(inFull)).toBe(665_000);
    // By months: (9,500 − 0) ÷ 40 × 4 = 950 a month, 665 its share.
    const byMonths = completed(
      Array.from({ length: 10 }, (_, index) =>
        programmeOrder(index + 2, 'instalment', 95_000, 66_500),
      ),
      950_000,
    );
    expect(plan(byMonths)).toMatchObject([
      { milestone: 'ijazah_half', amount: 166_250 },
      { milestone: 'ijazah_end', amount: 498_750 },
    ]);
    expect(milestonesOf(byMonths)).not.toContain('assessment');
  });

  it('red first: paid and continued: 350 + 6,650 = 7,000, the half 1,750 and the end 5,250 in either plan', () => {
    const inFull = completed([ASSESSMENT, REST_IN_FULL], 1_000_000);
    const byMonths = completed([ASSESSMENT, ...monthsAfterFee(10)], 1_000_000);
    for (const input of [inFull, byMonths]) {
      expect(plan(input)).toMatchObject([
        { milestone: 'ijazah_half', amount: 175_000 },
        { milestone: 'ijazah_end', amount: 525_000 },
      ]);
      expect(sumOfPlan(input)).toBe(700_000);
    }
  });

  it('red first: a free session 1 is worth nothing at a close: the 5 offer sessions taken by their months, 665 + 166.25 = 831.25', () => {
    const sessions = offerSessions(9, 6, { assessment: true }).map((one) =>
      one.outcome === 'scheduled' ? { ...one, outcome: 'cancelled_by_admin' } : one,
    );
    const input: ReleaseFacts = {
      ...programmeFacts({
        orders: monthsAfterFee(2),
        status: 'cancelled',
        cancellationReason: 'admin',
        count: 9,
        programme: { state: 'closed', closedAt: new Date('2026-11-01T08:00:00Z') },
      }),
      sessions,
      caseReasons: ['student_complaint_ended'],
    };
    expect(plan(input)).toMatchObject([
      { milestone: 'student_complaint_close', amount: 66_500 + 16_625, dueAt: windowAfter(6) },
    ]);
  });
});

describe('006:T027 the recitation programme’s end and dropout by its own orders (DEC-116, FR-753)', () => {
  it('red first: lists nothing while the student decides (the assessment taken, no rest paid)', () => {
    expect(
      plan(recitationFacts({ orders: [RECITATION_ASSESSMENT], status: 'confirmed', delivered: 1 })),
    ).toEqual([]);
  });

  it('red first: the end releases the paid shares, the assessment’s and the rest’s: 210 + 350 = 560', () => {
    expect(
      plan(
        recitationFacts({
          orders: [RECITATION_ASSESSMENT, RECITATION_REST],
          status: 'completed',
          delivered: 5,
        }),
      ),
    ).toEqual([
      {
        milestone: 'recitation_end',
        amount: 56_000,
        dueAt: windowAfter(5),
        due: true,
        waitsForCase: false,
      },
    ]);
  });

  it('006:T027 red first: a teacher’s dropout after 2 sessions releases nothing, the assessment’s share included (DEC-119: the teacher 0)', () => {
    expect(
      plan(
        recitationFacts({
          orders: [RECITATION_ASSESSMENT, RECITATION_REST],
          status: 'cancelled',
          cancellationReason: 'admin',
          delivered: 3,
          caseReasons: ['teacher_ended'],
        }),
      ),
    ).toEqual([]);
  });
});

// 006:T014 (#158 r1 FU4; B-P3's Q-5 (a)): the shares read only the orders the confirm step awaited,
// walked as it walks them (`confirmed_at`, then id; the unprocessed after, in id order); a duplicate
// and its refunds are the `duplicate_payment` case's. Month 1 paid twice, 1,000 EGP each: 350 + 700.
describe('006:T014 a duplicate paid programme order is left out of the shares (Q-5 (a))', () => {
  const at = (minute: number) => new Date(addMinutes(new Date('2026-10-06T10:00:00Z'), minute));
  const [m1, m2] = months(2) as [ReleaseOrder, ReleaseOrder];
  const duplicateOf1: ReleaseOrder = {
    ...programmeOrder(20, 'instalment', 100_000, 70_000),
    instalmentMonth: 1,
  };
  const stopped = (orders: readonly ReleaseOrder[]) =>
    programmeFacts({
      orders: [ASSESSMENT, ...orders],
      status: 'cancelled',
      cancellationReason: 'programme_stopped',
      delivered: 4,
      programme: { state: 'closed', closedAt: new Date('2026-10-20T08:00:00Z') },
    });

  it('month 1 paid twice: the stop releases 350 + 700 EGP, not 350 + 700 + 700', () => {
    expect(
      plan(
        stopped([
          { ...m1, processedAt: at(1) },
          { ...duplicateOf1, processedAt: at(2) },
        ]),
      ),
    ).toMatchObject([{ milestone: 'programme_stopped', amount: 105_000 }]);
  });

  it('walks by the instant the confirm step processed them: the later one is the duplicate', () => {
    // The earlier-processed order carries a share of 600 EGP here, so which one counts shows.
    const processedFirst = {
      ...duplicateOf1,
      share_piasters: piasters(60_000),
      topup_piasters: piasters(0),
      processedAt: at(2),
    };
    expect(plan(stopped([{ ...m1, processedAt: at(5) }, processedFirst]))).toMatchObject([
      { milestone: 'programme_stopped', amount: 95_000 },
    ]);
  });

  it('takes off no refund of the duplicate: its 500 EGP refund is the case’s', () => {
    expect(
      plan(
        stopped([
          { ...m1, processedAt: at(1) },
          {
            ...duplicateOf1,
            processedAt: at(2),
            refund: refundInPounds(piasters(50_000), piasters(50_000)),
          },
        ]),
      ),
    ).toMatchObject([{ milestone: 'programme_stopped', amount: 105_000 }]);
  });

  it('counts the awaited month still unprocessed, and leaves out a rest in full after a month', () => {
    const rest: ReleaseOrder = {
      ...REST_IN_FULL,
      paymentId: programmeOrder(30, 'rest_in_full', 0, 0).paymentId,
    };
    expect(
      plan(stopped([{ ...m1, processedAt: at(1) }, m2, { ...rest, processedAt: at(3) }])),
    ).toMatchObject([{ milestone: 'programme_stopped', amount: 175_000 }]);
  });
});

describe('006:T011 `ijazah_end` and `programme_stopped` (U-4; Q-5 (a): − every release written and the half owed)', () => {
  it('in full: the end is 5,250 EGP after the half 1,750 written', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT, REST_IN_FULL],
      status: 'completed',
      delivered: 41,
      written: [
        {
          milestone: 'ijazah_half',
          amount_piasters: piasters(175_000),
          topup_piasters: piasters(0),
        },
      ],
    });
    expect(plan(input)).toEqual([
      {
        milestone: 'ijazah_end',
        amount: 525_000,
        dueAt: windowAfter(41),
        due: true,
        waitsForCase: false,
      },
    ]);
  });

  it('by months, all 10 paid: the half 1,750 and the end 5,250 due together (006:T027, DEC-117: the months after the fee, the half of the total)', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT, ...monthsAfterFee(10)],
      status: 'completed',
      delivered: 41,
    });
    expect(plan(input)).toMatchObject([
      { milestone: 'ijazah_half', amount: 175_000, due: true },
      { milestone: 'ijazah_end', amount: 525_000, due: true },
    ]);
  });

  it('takes off every release written, a first stop’s included, so a reopened programme never pays it again', () => {
    // Months 1 to 4 paid, stopped at 12 delivered (35,000 + 4 × 66,500 = 301,000 released),
    // reopened, months 5 to 10 paid (006:T027: the months after the fee).
    const input = programmeFacts({
      orders: [ASSESSMENT, ...monthsAfterFee(10)],
      status: 'completed',
      delivered: 41,
      written: [
        {
          milestone: 'programme_stopped',
          amount_piasters: piasters(301_000),
          topup_piasters: piasters(0),
        },
      ],
    });
    expect(plan(input)).toMatchObject([
      { milestone: 'ijazah_half', amount: 175_000 },
      { milestone: 'ijazah_end', amount: 700_000 - 301_000 - 175_000 },
    ]);
  });

  it('takes off the teacher’s share of a refund: a month of 1,000 EGP refunded, 700 EGP off', () => {
    const [first, ...rest] = months(10);
    const input = programmeFacts({
      orders: [
        ASSESSMENT,
        {
          ...(first as ReleaseOrder),
          refund: refundInPounds(piasters(100_000), piasters(100_000)),
        },
        ...rest,
      ],
      status: 'completed',
      delivered: 41,
      written: [
        {
          milestone: 'ijazah_half',
          amount_piasters: piasters(183_750),
          topup_piasters: piasters(0),
        },
      ],
    });
    expect(plan(input)).toMatchObject([{ milestone: 'ijazah_end', amount: 551_250 - 70_000 }]);
  });

  it('an approved stop releases the paid orders’ shares after the last delivered session’s 72 h', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT, ...months(4)],
      status: 'cancelled',
      cancellationReason: 'programme_stopped',
      delivered: 12,
      programme: { state: 'closed', closedAt: new Date('2026-10-20T08:00:00Z') },
    });
    expect(plan(input)).toEqual([
      {
        milestone: 'programme_stopped',
        amount: 315_000,
        dueAt: windowAfter(12),
        due: true,
        waitsForCase: false,
      },
    ]);
  });

  it('an approved stop after the half takes the half written off: 455,000 − 183,750', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT, ...months(6)],
      status: 'cancelled',
      cancellationReason: 'programme_stopped',
      delivered: 23,
      programme: { state: 'closed', closedAt: new Date('2026-11-02T08:00:00Z') },
      written: [
        {
          milestone: 'ijazah_half',
          amount_piasters: piasters(183_750),
          topup_piasters: piasters(0),
        },
      ],
    });
    expect(plan(input)).toMatchObject([
      { milestone: 'programme_stopped', amount: 271_250, dueAt: windowAfter(23), due: true },
    ]);
  });

  it('an approved stop is held while a case is open', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT, ...months(4)],
      status: 'cancelled',
      cancellationReason: 'programme_stopped',
      delivered: 12,
      programme: { state: 'closed', closedAt: new Date('2026-10-20T08:00:00Z') },
      caseOpen: true,
    });
    expect(plan(input)).toMatchObject([
      { milestone: 'programme_stopped', due: false, waitsForCase: true },
    ]);
  });

  it('an approved stop falls due after the last consumed session’s window: a student no-show after the last done (FU-E2 (a))', () => {
    const stopped = programmeFacts({
      orders: [ASSESSMENT, ...months(4)],
      status: 'cancelled',
      cancellationReason: 'programme_stopped',
      delivered: 12,
      programme: { state: 'closed', closedAt: new Date('2026-10-20T08:00:00Z') },
    });
    // Session 13, the student's no-show, ends after session 12, the last done.
    const input = {
      ...stopped,
      sessions: inMonths(stopped.sessions).map((one) =>
        one.sequenceNumber === 13 ? { ...one, outcome: 'student_no_show' } : one,
      ),
    };
    // 003:T149: session 13, month 3's, stays with the platform: 315,000 − 17,500.
    expect(plan(input)).toEqual([
      {
        milestone: 'programme_stopped',
        amount: 297_500,
        dueAt: windowAfter(13),
        due: true,
        waitsForCase: false,
      },
    ]);
    expect(plan(input, new Date(addHours(endOf(13), 71)))).toMatchObject([{ due: false }]);
  });
});

describe('006:T011 `package` orders keep today’s rules', () => {
  it('an ijazah package with a duplicate paid order is still judged on its first order alone (Q-B1-10 (a))', () => {
    const first = facts({ track: 'ijazah_track', status: 'confirmed', count: 10 });
    const duplicate = { ...first.order, paymentId: '0199d0a0-0000-7000-8000-000000000699' };
    const input = {
      ...first,
      orders: [first.order, duplicate],
      sessions: sessionsWith(5),
    };
    expect(plan(input)).toEqual([
      {
        milestone: 'ijazah_half',
        amount: 175_000,
        dueAt: windowAfter(5),
        due: true,
        waitsForCase: false,
      },
      {
        milestone: 'ijazah_end',
        amount: 525_000,
        dueAt: windowAfter(10),
        due: false,
        waitsForCase: false,
      },
    ]);
  });

  it('a recitation package with a duplicate paid order releases its first order’s share alone', () => {
    const first = facts();
    const duplicate = { ...first.order, paymentId: '0199d0a0-0000-7000-8000-000000000699' };
    expect(plan({ ...first, orders: [first.order, duplicate] })).toMatchObject([
      { milestone: 'recitation_end', amount: 700_000 },
    ]);
  });
});

describe('006:T012 a programme’s close on a complaint against the student releases each session by its own order (R-512, G-3)', () => {
  /**
   * Session 1 the assessment, then sessions 2 to `last` with their months (`months[k]` for session
   * k + 2); the first `taken` delivered, the rest cancelled at the close.
   */
  const closedSessions = (
    last: number,
    taken: number,
    months: readonly number[],
  ): ReleaseSession[] =>
    Array.from({ length: last }, (_, index) => {
      const month = index === 0 ? undefined : months[index - 1];
      return {
        ...at(index + 1, index < taken ? 'done' : 'cancelled_by_admin'),
        ...(month === undefined ? {} : { programmeMonth: month }),
      };
    });
  const closedOn = (
    orders: readonly ReleaseOrder[],
    sessions: readonly ReleaseSession[],
  ): ReleaseFacts => {
    const [first = ASSESSMENT] = orders;
    return {
      enrollment: {
        enrollmentId: ENROLLMENT,
        teacherUserId: TEACHER,
        studentUserId: STUDENT,
        track: 'ijazah_track',
        status: 'cancelled',
        sessionCount: sessions.length,
        cancellationReason: 'admin',
        programme: {
          state: 'closed',
          total_piasters: piasters(1_000_000),
          payByAt: PAY_BY,
          closedAt: new Date('2026-11-01T08:00:00Z'),
          payBlockedOpen: false,
        },
      },
      order: first,
      orders,
      sessions,
      caseReasons: ['student_complaint_ended'],
      caseOpen: false,
      coversSuspension: false,
      written: [],
    };
  };
  /** Months of 4: offer session k in month ⌈k ÷ 4⌉. */
  const inMonthsOf4 = (count: number): number[] =>
    Array.from({ length: count }, (_, index) => Math.floor(index / 4) + 1);

  it('in full, the assessment and 5 sessions taken: 350 + 5 × 166.25 = 1,181.25 EGP, not the first order’s 51.22', () => {
    expect(
      plan(closedOn([ASSESSMENT, REST_IN_FULL], closedSessions(41, 6, inMonthsOf4(40)))),
    ).toEqual([
      {
        milestone: 'student_complaint_close',
        amount: 118_125,
        dueAt: windowAfter(6),
        due: true,
        waitsForCase: false,
      },
    ]);
  });

  it('a second paid order for month 1 shifts no later month (FR-718): month 2, the last of 2 sessions, is valued by its own order', () => {
    // An offer of 6 sessions: month 1 four (1,000 EGP, share 700), month 2 two (500 EGP, share 350).
    const month1 = programmeOrder(2, 'instalment', 100_000, 70_000);
    const duplicate = { ...month1, paymentId: '0199d0a0-0000-7000-8000-000000000698' };
    const month2 = programmeOrder(3, 'instalment', 50_000, 35_000);
    expect(
      plan(
        closedOn([ASSESSMENT, month1, duplicate, month2], closedSessions(7, 6, [1, 1, 1, 1, 2, 2])),
      ),
    ).toMatchObject([
      // 350 + 4 × 175 + 1 × 175 EGP: month 2's session is 350 ÷ 2, not the duplicate's 700 ÷ 2.
      { milestone: 'student_complaint_close', amount: 35_000 + 70_000 + 17_500 },
    ]);
  });
});

describe('006:T011 FU-E3 a programme enrollment with no programme row (should not happen)', () => {
  const withoutRow = (input: ReleaseFacts): ReleaseFacts => ({
    ...input,
    enrollment: { ...input.enrollment, programme: null },
  });

  it('gives no half by months either (not 25 % × 70 % × the fee 500 = 87.50), the end holding every paid share', () => {
    const input = withoutRow(programmeFacts({ orders: [ASSESSMENT, ...months(6)], delivered: 21 }));
    expect(plan(input)).toEqual([
      {
        milestone: 'ijazah_end',
        amount: 455_000,
        dueAt: windowAfter(41),
        due: false,
        waitsForCase: false,
      },
    ]);
  });

  it('gives no half in full either', () => {
    const input = withoutRow(programmeFacts({ orders: [ASSESSMENT, REST_IN_FULL], delivered: 21 }));
    expect(milestonesOf(input)).toEqual(['ijazah_end']);
  });

  it('is told by `programmeRowMissing`: a programme’s orders and no row', () => {
    const programme = programmeFacts({ orders: [ASSESSMENT, REST_IN_FULL] });
    expect(programmeRowMissing(withoutRow(programme))).toBe(true);
    expect(programmeRowMissing(programme)).toBe(false);
    expect(programmeRowMissing(facts({ track: 'ijazah_track' }))).toBe(false);
  });
});

describe('the open points, each behind one function (Q-B1-1 to Q-B1-5)', () => {
  const order = facts().order;
  const share_piasters = piasters(700_000);
  const refunded = {
    share_piasters,
    refund: refundInPounds(piasters(100_000), piasters(1_000_000)),
  };

  it('«عليه»: the teacher’s share of a refund is the refund × the order’s rate, rounded up (Q-6)', () => {
    expect(toPlainNumber(refundShareOf(refunded))).toBe(70_000);
    expect(
      toPlainNumber(
        refundShareOf({
          share_piasters,
          refund: refundInPounds(piasters(1_001), piasters(1_000_000)),
        }),
      ),
    ).toBe(701);
    expect(toPlainNumber(refundShareOf({ share_piasters, refund: null }))).toBe(0);
  });

  it('Q-B1-2 (a): the half is reached at 5 of 9 and 5 of 10, not at 4', () => {
    expect([halfReached(4, 9), halfReached(5, 9), halfReached(4, 10), halfReached(5, 10)]).toEqual([
      false,
      true,
      false,
      true,
    ]);
  });

  it('Q-B1-3 (a): the half waits for the dispute window', () => {
    expect(halfWindowHours(WINDOW)).toBe(72);
  });

  it('Q-B1-5 (a): a close’s amount is its sessions’ share less earlier releases, never below nothing', () => {
    const released: Piasters[] = [piasters(175_000)];
    expect(toPlainNumber(complaintCloseAmount(piasters(420_000), released))).toBe(245_000);
    expect(toPlainNumber(complaintCloseAmount(piasters(100_000), released))).toBe(0);
  });
});

// 006:T010 of specs/006-programme (FR-728; research R-501, R-512's trigger; SRS DEC-94): the half
// is counted over the enrollment's N+1 snapshot count, the assessment its session 1 (40 + 1 = 41,
// the half at 21), never over the session rows that exist: a programme's months are generated one
// paid month at a time. A pin of today's rule.
describe('the ijazah half over the N+1 snapshot count (006:T010, DEC-94: 41 → 21)', () => {
  it('reaches the half at 21 of 41, not at 20', () => {
    expect([halfReached(20, 41), halfReached(21, 41)]).toEqual([false, true]);
  });

  it('counts the snapshot’s 41, not the 21 rows of the months generated so far: 11 delivered hold the half, estimated at the 21st', () => {
    const sessions = sessionsWith(11, 21);
    expect(
      plan(facts({ track: 'ijazah_track', status: 'confirmed', count: 41, sessions })),
    ).toMatchObject([
      { milestone: 'ijazah_half', due: false, dueAt: windowAfter(21) },
      { milestone: 'ijazah_end' },
    ]);
  });

  it('falls due at the 21st of 41 delivered, after its window, and not at the 20th', () => {
    const at20 = facts({
      track: 'ijazah_track',
      status: 'confirmed',
      count: 41,
      sessions: sessionsWith(20, 25),
    });
    const at21 = { ...at20, sessions: sessionsWith(21, 25) };
    expect(plan(at20)).toMatchObject([
      { milestone: 'ijazah_half', due: false },
      { milestone: 'ijazah_end' },
    ]);
    expect(plan(at21)).toMatchObject([
      { milestone: 'ijazah_half', due: true, dueAt: windowAfter(21) },
      { milestone: 'ijazah_end' },
    ]);
  });
});

// ---------------------------------------------------------------------------------------------
// 003:T125 (SRS DEC-104, DEC-96; ADR 0025 as amended; Q-1 (a), Q-2 (a), Q-3 (a)): an end by the
// administration, the student's stop (`admin_ended`), a student's deletion by an administrator
// (`account_deleted`) and a gender correction (`gender_correction`), releases as `direct_end` the
// share of the consumed sessions less what was already released (`complaintCloseAmount`'s
// arithmetic), on both tracks, held while the case is open, due after the last consumed session's
// window. A programme's `admin_ended` that covered its suspension stays a dropout (T012 as amended):
// nothing more. Written before the rule, run red first.
describe('003:T125 an end by the administration releases `direct_end` (DEC-104)', () => {
  /** Ten sessions, the first `taken` delivered, the rest cancelled at the end. */
  const ended = (reason: string, taken = 4) =>
    facts({
      status: 'cancelled',
      sessions: sessionsWith(10).map((one, index) =>
        index < taken ? one : { ...one, outcome: 'cancelled_by_admin' },
      ),
      caseReasons: [reason],
    });

  it.each(['admin_ended', 'account_deleted', 'gender_correction'])(
    'recitation, 10,000 EGP, 4 of 10 delivered, %s: the teacher 2,800 EGP after the 4th session’s window',
    (reason) => {
      expect(plan(ended(reason))).toEqual([
        {
          milestone: 'direct_end',
          amount: 280_000,
          dueAt: windowAfter(4),
          due: true,
          waitsForCase: false,
        },
      ]);
    },
  );

  it('counts a session the student missed as consumed: 3 done + 1 missed = 2,800 EGP', () => {
    const input = ended('account_deleted', 3);
    const sessions = input.sessions.map((one) =>
      one.sequenceNumber === 4 ? { ...one, outcome: 'student_no_show' } : one,
    );
    expect(plan({ ...input, sessions })).toMatchObject([
      { milestone: 'direct_end', amount: 280_000, dueAt: windowAfter(4) },
    ]);
  });

  it('is held while its case is open, waiting for the administrator’s resolution', () => {
    for (const reason of ['admin_ended', 'account_deleted', 'gender_correction']) {
      expect(plan({ ...ended(reason), caseOpen: true })).toEqual([
        {
          milestone: 'direct_end',
          amount: 280_000,
          dueAt: windowAfter(4),
          due: false,
          waitsForCase: true,
        },
      ]);
    }
  });

  it('ijazah, 6 of 10 delivered, the half (1,750 EGP) released: 2,450 EGP more (4,200 in all)', () => {
    expect(
      plan({
        ...ended('admin_ended', 6),
        enrollment: { ...ended('admin_ended', 6).enrollment, track: 'ijazah_track' },
        written: [
          {
            milestone: 'ijazah_half',
            amount_piasters: piasters(175_000),
            topup_piasters: piasters(0),
          },
        ],
      }),
    ).toEqual([
      {
        milestone: 'direct_end',
        amount: 245_000,
        dueAt: windowAfter(6),
        due: true,
        waitsForCase: false,
      },
    ]);
  });

  it('006:T027 red first: the teacher’s stop releases nothing more on the ijazah track (DEC-85), and nothing on recitation (DEC-119)', () => {
    const stopped = ended('teacher_ended', 6);
    expect(
      plan({
        ...stopped,
        enrollment: { ...stopped.enrollment, track: 'ijazah_track' },
        written: [
          {
            milestone: 'ijazah_half',
            amount_piasters: piasters(175_000),
            topup_piasters: piasters(0),
          },
        ],
      }),
    ).toEqual([]);
    expect(plan(ended('teacher_ended'))).toEqual([]);
  });

  describe('a programme (006:T012 as amended)', () => {
    /** Session 1 the assessment, then 40 offer sessions of the rest in full; `taken` delivered. */
    const programmeEnded = (taken: number, coversSuspension: boolean): ReleaseFacts => {
      const base = programmeFacts({
        orders: [ASSESSMENT, REST_IN_FULL],
        status: 'cancelled',
        cancellationReason: 'admin',
      });
      return {
        ...base,
        sessions: Array.from({ length: 41 }, (_, index) => ({
          ...at(index + 1, index < taken ? 'done' : 'cancelled_by_admin'),
          ...(index === 0 ? {} : { programmeMonth: Math.floor((index - 1) / 4) + 1 }),
        })),
        caseReasons: ['admin_ended'],
        coversSuspension,
      };
    };

    it('the student’s stop releases each session by its own order: 350 + 5 × 166.25 = 1,181.25 EGP', () => {
      expect(plan(programmeEnded(6, false))).toEqual([
        {
          milestone: 'direct_end',
          amount: 118_125,
          dueAt: windowAfter(6),
          due: true,
          waitsForCase: false,
        },
      ]);
    });

    it('an end that covered the programme’s suspension stays a dropout: nothing more', () => {
      expect(plan(programmeEnded(6, true))).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------------------------------------
// 003:T127 (SRS DEC-98; ERD §15 rule 83; Q-4 (a)): an end release (`recitation_end`, `ijazah_end`,
// `programme_stopped`) carries the teacher's share of the refunds it took off when it was written,
// `refundShareOf` or the programme's refund; every other release carries nothing. Once written, that
// share alone is the teacher's «عليك»; a refund recorded afterwards is the platform's, given to the
// enrollment's refunded orders in id order (`refundPartsOf`). Written before the field, run red first.
describe('003:T127 the refund share an end release takes off (DEC-98)', () => {
  const takenOff = (input: ReleaseFacts) =>
    plannedReleases(input, { windowHours: WINDOW, now: LATER }).map(
      ({ milestone, refundTakenOff_piasters }) => [
        milestone,
        toPlainNumber(refundTakenOff_piasters),
      ],
    );
  const refundedOrder = (input: ReleaseFacts, refunded: number): ReleaseFacts => ({
    ...input,
    order: { ...input.order, refund: refundInPounds(piasters(refunded), piasters(1_000_000)) },
    orders: [{ ...input.order, refund: refundInPounds(piasters(refunded), piasters(1_000_000)) }],
  });

  it('recitation_end, 1,000 EGP refunded before it: takes 700 EGP off and keeps it', () => {
    expect(takenOff(refundedOrder(facts(), 100_000))).toEqual([['recitation_end', 70_000]]);
  });

  it('ijazah_end on a package keeps the 700 EGP it took off', () => {
    const base = facts({
      track: 'ijazah_track',
      written: [
        {
          milestone: 'ijazah_half',
          amount_piasters: piasters(175_000),
          topup_piasters: piasters(0),
        },
      ],
    });
    expect(takenOff(refundedOrder(base, 100_000))).toEqual([['ijazah_end', 70_000]]);
  });

  it('a programme’s ijazah_end and programme_stopped keep the programme’s refund share', () => {
    const [first, ...rest] = months(10);
    const refundedMonth = {
      ...(first as ReleaseOrder),
      refund: refundInPounds(piasters(100_000), piasters(100_000)),
    };
    expect(
      takenOff(
        programmeFacts({
          orders: [ASSESSMENT, refundedMonth, ...rest],
          status: 'completed',
          delivered: 41,
          written: [
            {
              milestone: 'ijazah_half',
              amount_piasters: piasters(183_750),
              topup_piasters: piasters(0),
            },
          ],
        }),
      ),
    ).toEqual([['ijazah_end', 70_000]]);
    expect(
      takenOff(
        programmeFacts({
          orders: [ASSESSMENT, refundedMonth, ...months(4).slice(1)],
          status: 'cancelled',
          cancellationReason: 'programme_stopped',
          delivered: 12,
          programme: { state: 'closed', closedAt: new Date('2026-10-20T08:00:00Z') },
        }),
      ),
    ).toEqual([['programme_stopped', 70_000]]);
  });

  it('a closing release takes nothing off, a refund recorded or not (rule 83)', () => {
    const closed = (reason: string) =>
      refundedOrder(
        facts({ status: 'cancelled', sessions: sessionsWith(3), caseReasons: [reason] }),
        100_000,
      );
    expect(takenOff(closed('student_banned'))).toEqual([['student_complaint_close', 0]]);
    expect(takenOff(closed('admin_ended'))).toEqual([['direct_end', 0]]);
  });

  describe('refundPartsOf: each refunded order’s share, the teacher’s and the platform’s', () => {
    const refunded = (refunded_piasters: Piasters) => ({
      share_piasters: piasters(700_000),
      refund: refundInPounds(refunded_piasters, piasters(1_000_000)),
    });
    const parts = (orders: ReturnType<typeof refunded>[], end_piasters: Piasters | undefined) =>
      refundPartsOf(orders, end_piasters).map(({ teacher_piasters, platform_piasters }) => [
        toPlainNumber(teacher_piasters),
        toPlainNumber(platform_piasters),
      ]);

    it('with no end release written, every share is the teacher’s (as today)', () => {
      expect(parts([refunded(piasters(100_000))], undefined)).toEqual([[70_000, 0]]);
    });

    it('«due 7,000», then 1,000 EGP refunded: the 700 EGP is the platform’s, none the teacher’s', () => {
      expect(parts([refunded(piasters(100_000))], piasters(0))).toEqual([[0, 70_000]]);
    });

    it('a refund before the release stays the teacher’s, one after it the platform’s', () => {
      expect(parts([refunded(piasters(200_000))], piasters(70_000))).toEqual([[70_000, 70_000]]);
    });

    it('gives the share taken off to the orders in id order', () => {
      expect(
        parts([refunded(piasters(50_000)), refunded(piasters(50_000))], piasters(50_000)),
      ).toEqual([
        [35_000, 0],
        [15_000, 20_000],
      ]);
    });
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T032 (B-FA; SRS DEC-120, FR-762; the owner's «ب» on DEC-119's excuse, 2026-12-01): the cap of an
// administrator's excused release on a recitation teacher's dropout, the share the teacher would
// have had before DEC-119 (003:T110's computation), each session by its own order; a computation,
// never a planned release.
/** 003:T147: the sessions a cap counts, and nothing of it the platform's: no discount. */
const OWN = (sessions: number) => ({ addition_piasters: piasters(0), sessions });

describe('006:T032 the excused release’s cap (DEC-120, FR-762)', () => {
  const dropout = (overrides: Parameters<typeof recitationFacts>[0]) => recitationFacts(overrides);

  // 006:T035 (rule d; FR-765): the example is one month now, 4 × 200 with 2 taken.
  it('red first: 4 × 200, the fee 300, 2 taken: the cap is 210 + 2 × 87.50 = 385.00, on either close', () => {
    for (const reason of ['teacher_ended', 'absence_termination']) {
      expect(
        excusedCapOf(
          dropout({
            orders: [RECITATION_ASSESSMENT, RECITATION_REST],
            status: 'cancelled',
            cancellationReason: 'admin',
            delivered: 3,
            caseReasons: [reason],
          }),
        ),
      ).toEqual({ cause: 'capped', cap_piasters: piasters(38_500), ...OWN(3) });
    }
  });

  it('red first: a recitation package, 3 sessions delivered and 1 missed of 10: 4 × 700 = 2,800', () => {
    const sessions = sessionsWith(3).map((one) =>
      one.sequenceNumber === 4
        ? { ...one, outcome: 'student_no_show' }
        : one.sequenceNumber > 4
          ? { ...one, outcome: 'cancelled_by_admin' }
          : one,
    );
    expect(
      excusedCapOf(facts({ status: 'cancelled', sessions, caseReasons: ['teacher_ended'] })),
    ).toEqual({ cause: 'capped', cap_piasters: piasters(280_000), ...OWN(4) });
  });

  it('red first: an administrator’s end that covered the programme’s suspension is a dropout too', () => {
    const covered = {
      ...dropout({
        orders: [RECITATION_ASSESSMENT, RECITATION_REST],
        status: 'cancelled',
        cancellationReason: 'admin',
        delivered: 3,
        caseReasons: ['admin_ended'],
      }),
      coversSuspension: true,
    };
    expect(excusedCapOf(covered)).toEqual({
      cause: 'capped',
      cap_piasters: piasters(38_500),
      ...OWN(3),
    });
    expect(excusedCapOf({ ...covered, coversSuspension: false })).toEqual({
      cause: 'not_teacher_dropout',
    });
  });

  it('red first: refuses the ijazah track, and a recitation enrollment not closed as a teacher’s dropout', () => {
    expect(
      excusedCapOf(
        facts({ track: 'ijazah_track', status: 'cancelled', caseReasons: ['teacher_ended'] }),
      ),
    ).toEqual({ cause: 'not_recitation' });
    expect(
      excusedCapOf(facts({ status: 'cancelled', caseReasons: ['student_complaint_ended'] })),
    ).toEqual({ cause: 'not_teacher_dropout' });
    // A running enrollment is no close, whatever its cases say.
    expect(excusedCapOf(facts({ status: 'confirmed', caseReasons: ['teacher_ended'] }))).toEqual({
      cause: 'not_teacher_dropout',
    });
  });
});

// B-FA lane x (T032's panel; Q-a3, the owner's «موافق», 2026-12-01): `payouts.addExcused`'s whole
// admission after the amount (the track, the cap, the one live excused release), one function the
// add and the case amount's `excusableCap_piasters` both read. Written before it, run red first.
describe('B-FA lane x: the excused release’s admission (Q-a3)', () => {
  const closed = () =>
    recitationFacts({
      orders: [RECITATION_ASSESSMENT, RECITATION_REST],
      status: 'cancelled',
      cancellationReason: 'admin',
      delivered: 3,
      caseReasons: ['teacher_ended'],
    });

  it('admits a recitation dropout with no excused release, at the cap (385.00)', () => {
    expect(excusedAddOf('recitation', { facts: closed(), written: [] })).toEqual({
      cause: 'capped',
      cap_piasters: piasters(38_500),
      ...OWN(3),
    });
  });

  it('refuses one while an excused release is live: excused_live', () => {
    expect(
      excusedAddOf('recitation', { facts: closed(), written: [{ milestone: 'dropout_excused' }] }),
    ).toEqual({ cause: 'excused_live' });
  });

  it('refuses the ijazah track before anything: not_recitation', () => {
    expect(excusedAddOf('ijazah_track', { facts: closed(), written: [] })).toEqual({
      cause: 'not_recitation',
    });
  });

  it('caps at nothing with no paid order', () => {
    expect(excusedAddOf('recitation', undefined)).toEqual({
      cause: 'capped',
      cap_piasters: piasters(0),
      ...OWN(0),
    });
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T062 (SRS DEC-149; FR-812 to FR-814; ADR 0031 D6, D7): an order in another currency counts for
// nothing until its pounds are known, and the platform's addition goes with the share. The worked case:
// the whole offer 10,000 EGP, the assessment's fee 150, a discount of 50 % the platform bears alone: the
// student pays 75 and 4,925, the share of each 52.50 and 3,447.50, and the same is added.

describe('006:T062 an order whose pounds are not known (FR-813)', () => {
  const AWAITED: ReleaseOrder = { ...REST_IN_FULL, paid_piasters: null, share_piasters: null };

  it('names its releases with no amount, and none of them ever falls due', () => {
    const planned = plan(programmeFacts({ orders: [ASSESSMENT, AWAITED], delivered: 41 }));
    expect(planned.map(({ milestone, amount, due }) => [milestone, amount, due])).toEqual([
      ['ijazah_half', null, false],
      ['ijazah_end', null, false],
    ]);
  });

  it('lets what was due go once the pounds are known: 76.00 SAR that brought 1,013.33, 698.14', () => {
    const order: ReleaseOrder = {
      ...facts().order,
      paid_piasters: piasters(101_333),
      share_piasters: piasters(69_814),
    };
    const waiting = { ...order, paid_piasters: null, share_piasters: null };
    expect(plan(facts({ order: waiting, orders: [waiting] }))).toMatchObject([
      { milestone: 'recitation_end', amount: null, due: false },
    ]);
    expect(plan(facts({ order, orders: [order] }))).toMatchObject([
      { milestone: 'recitation_end', amount: 69_814, due: true },
    ]);
  });

  it('keeps the amount of a release that does not rest on it', () => {
    const stopped = programmeFacts({
      orders: [ASSESSMENT, { ...AWAITED, kind: 'package' }],
      status: 'cancelled',
      cancellationReason: 'offer_declined',
      programme: { state: 'closed', closedAt: new Date('2026-10-03T18:00:00Z') },
    });
    expect(plan(stopped)).toMatchObject([{ milestone: 'assessment', amount: 35_000, due: true }]);
  });
});

describe('006:T062 the platform’s addition goes with the share, at its milestones (FR-814)', () => {
  const added = (order: ReleaseOrder, paid: number, share: number): ReleaseOrder => ({
    ...order,
    paid_piasters: piasters(paid),
    share_piasters: piasters(share),
    topup_piasters: piasters(share),
  });
  const FEE = added(ASSESSMENT, 7_500, 5_250);
  const REST = added(REST_IN_FULL, 492_500, 344_750);
  const base = programmeFacts({
    orders: [FEE, REST],
    delivered: 41,
    programme: { total_piasters: piasters(500_000) },
  });
  const offered = { ...base, offerAddition_piasters: piasters(350_000) };
  const parts = (input: ReleaseFacts) =>
    plannedReleases(input, { windowHours: 72, now: LATER }).map(
      ({ milestone, amount_piasters, topup_piasters }) => [
        milestone,
        amount_piasters,
        topup_piasters,
      ],
    );

  it('in full at 50 %: the releases add up to the share and the addition, 3,500 and 3,500', () => {
    expect(parts(offered)).toEqual([
      ['ijazah_half', 175_000, 87_500],
      ['ijazah_end', 525_000, 262_500],
    ]);
  });

  it('an order of 0 has the addition alone, released as a share is', () => {
    const order: ReleaseOrder = {
      ...facts().order,
      paid_piasters: piasters(0),
      share_piasters: piasters(0),
      topup_piasters: piasters(700_000),
    };
    expect(parts(facts({ order, orders: [order] }))).toEqual([
      ['recitation_end', 700_000, 700_000],
    ]);
  });

  it('the addition is known while the order’s pounds are not', () => {
    const waiting = { ...REST, paid_piasters: null, share_piasters: null };
    expect(parts({ ...offered, orders: [FEE, waiting] })).toEqual([
      ['ijazah_half', null, 87_500],
      ['ijazah_end', null, 262_500],
    ]);
  });

  it('the end takes the half’s own two parts off, each off its own', () => {
    expect(
      parts({
        ...offered,
        written: [
          {
            milestone: 'ijazah_half',
            amount_piasters: piasters(175_000),
            topup_piasters: piasters(87_500),
          },
        ],
      }),
    ).toEqual([['ijazah_end', 525_000, 262_500]]);
  });

  it('the teacher’s own withdrawal releases no addition', () => {
    const left = { ...offered, enrollment: { ...base.enrollment, status: 'cancelled' as const } };
    const releases = parts({
      ...left,
      sessions: sessionsWith(10, 41),
      caseReasons: ['teacher_ended'],
    });
    expect(releases.every(([, , topup]) => topup === 0)).toBe(true);
  });

  it('an excused release has no cap while what the sessions taken brought is not known', () => {
    const order = { ...facts().order, paid_piasters: null, share_piasters: null };
    const ended = facts({
      order,
      orders: [order],
      status: 'cancelled',
      sessions: sessionsWith(5),
      caseReasons: ['teacher_ended'],
    });
    expect(excusedCapOf(ended)).toEqual({ cause: 'egp_awaited' });
  });
});

describe('006:T063 a refund in the order’s currency, its effect on the teacher in pounds (FR-816)', () => {
  const price = money('SAR', 7_480);
  const riyals = (refunded: number, overrides: Partial<ReleaseOrder> = {}): ReleaseOrder => ({
    ...facts().order,
    paid_piasters: piasters(101_333),
    share_piasters: piasters(69_814),
    refund: { refunded: money('SAR', refunded), price, refunded_piasters: piasters(49_867) },
    ...overrides,
  });
  const planned = (order: ReleaseOrder) =>
    plannedReleases(facts({ order, orders: [order] }), { windowHours: WINDOW, now: LATER }).map(
      ({ amount_piasters, topup_piasters, refundTakenOff_piasters }) => [
        amount_piasters,
        topup_piasters,
        refundTakenOff_piasters,
      ],
    );
  const unknown = { paid_piasters: null, share_piasters: null };

  it('37.40 of a 76.00 order (1.20 the fee) takes off half the share: 349.07 of 698.14', () => {
    expect(planned(riyals(3_740))).toEqual([[34_907, 0, 34_907]]);
  });

  it('stops the same part of the addition not released, the share’s part alone kept as taken off', () => {
    expect(planned(riyals(3_740, { topup_piasters: piasters(10_000) }))).toEqual([
      [39_907, 5_000, 34_907],
    ]);
  });

  it('an order refunded whole releases nothing, its pounds known or not; a part of it waits', () => {
    expect(planned(riyals(7_480))).toEqual([]);
    expect(planned(riyals(7_480, unknown))).toEqual([]);
    expect(planned(riyals(3_740, unknown))).toEqual([[null, 0, expect.anything()]]);
  });
});

// ---------------------------------------------------------------------------------------------
// 003:T149 (SRS DEC-162; the owner, 2026-11-30 and 2026-12-17): the student who stopped attending. The
// owner's example: 8 lessons of 200 EGP at 70 %, 140 a lesson.
describe('003:T149 the absences after the last lesson delivered stay with the platform', () => {
  const EIGHT: ReleaseOrder = {
    ...facts().order,
    paid_piasters: piasters(160_000),
    share_piasters: piasters(112_000),
  };
  /** Eight sessions, `missed` by the student, the rest delivered. */
  const held = (missed: readonly number[]): ReleaseSession[] =>
    Array.from({ length: 8 }, (_, index) =>
      at(index + 1, missed.includes(index + 1) ? 'student_no_show' : 'done'),
    );
  const ended = (missed: readonly number[], order: ReleaseOrder = EIGHT) =>
    facts({ count: 8, order, orders: [order], sessions: held(missed) });
  const amounts = (input: ReleaseFacts) =>
    plannedReleases(input, { windowHours: WINDOW, now: LATER }).map(
      ({ milestone, amount_piasters, absences_piasters }) => [
        milestone,
        amount_piasters,
        absences_piasters,
      ],
    );

  it('held to the fifth, absent for 6 to 8: 700 to the teacher, not 1,120, at today’s date', () => {
    const input = ended([6, 7, 8]);
    expect(amounts(input)).toEqual([['recitation_end', 70_000, 42_000]]);
    expect(plan(input)).toMatchObject([{ dueAt: windowAfter(8), due: true }]);
  });

  it('absent for 3 and 4, held to 8: the whole 1,120', () => {
    expect(amounts(ended([3, 4]))).toEqual([['recitation_end', 112_000, 0]]);
  });

  it('absent for 3 and for 7 and 8: the third is paid, the last two are not', () => {
    expect(amounts(ended([3, 7, 8]))).toEqual([['recitation_end', 84_000, 28_000]]);
  });

  it('absent for every lesson: nothing is owed', () => {
    expect(amounts(ended([1, 2, 3, 4, 5, 6, 7, 8]))).toEqual([]);
  });

  it('a make-up delivered after the absences, whatever its number, brings them back in', () => {
    const sessions: ReleaseSession[] = [
      ...held([7, 8]).map((one) =>
        one.sequenceNumber === 2 ? { ...one, outcome: 'teacher_no_show' } : one,
      ),
      { sequenceNumber: 9, endsAt: endOf(9), outcome: 'done', madeUpSequence: 2 },
    ];
    expect(amounts({ ...ended([]), sessions })).toEqual([['recitation_end', 112_000, 0]]);
  });

  it('an absence corrected to a lesson delivered before the release is written counts again', () => {
    expect(amounts(ended([6, 7]))).toEqual([['recitation_end', 112_000, 0]]);
  });

  it('says nothing of them while the package runs', () => {
    const running = { ...ended([6, 7, 8]) };
    expect(
      amounts({ ...running, enrollment: { ...running.enrollment, status: 'confirmed' } }),
    ).toEqual([['recitation_end', 112_000, 0]]);
  });

  it('takes the platform’s addition by the same rule: the discount of 50 % changes nothing', () => {
    const half = {
      ...EIGHT,
      paid_piasters: piasters(80_000),
      share_piasters: piasters(56_000),
      topup_piasters: piasters(56_000),
    };
    const [release] = plannedReleases(ended([6, 7, 8], half), { windowHours: WINDOW, now: LATER });
    expect(release).toMatchObject({
      amount_piasters: 70_000,
      topup_piasters: 35_000,
      absences_piasters: 42_000,
    });
  });

  it('a refund and the absences both come off, never below nothing', () => {
    const refunded = (amount: number) => ({
      ...EIGHT,
      refund: refundInPounds(piasters(amount), piasters(160_000)),
    });
    // 20,000 refunded: 14,000 of his share.
    expect(amounts(ended([6, 7, 8], refunded(20_000)))).toEqual([
      ['recitation_end', 56_000, 42_000],
    ]);
    expect(amounts(ended([6, 7, 8], refunded(120_000)))).toEqual([]);
  });

  // As amended (the owner, 2026-12-23): the student who went on with the same teacher.
  describe('the next month renewed and paid', () => {
    const FOUR: ReleaseOrder = {
      ...facts().order,
      paid_piasters: piasters(80_000),
      share_piasters: piasters(56_000),
    };
    const four = (missed: readonly number[], change: Partial<ReleaseFacts> = {}) => ({
      ...facts({
        count: 4,
        order: FOUR,
        orders: [FOUR],
        sessions: held(missed).slice(0, 4),
      }),
      ...change,
    });
    /** Paid at the very end of the 72 hours. */
    const renewed = { renewedAt: new Date(windowAfter(4)) };
    const late = { renewedAt: new Date(addMinutes(new Date(windowAfter(4)), 1)) };

    it('the owner’s example: 3 of 4 held, the fourth missed: 560 renewed, 420 not', () => {
      expect(amounts(four([4], renewed))).toEqual([['recitation_end', 56_000, 0]]);
      expect(amounts(four([4], late))).toEqual([['recitation_end', 42_000, 14_000]]);
      expect(amounts(four([4]))).toEqual([['recitation_end', 42_000, 14_000]]);
      // Due at the same moment either way.
      expect(plan(four([4], renewed))).toMatchObject([{ dueAt: windowAfter(4), due: true }]);
    });

    it('two absences at the end: 560 renewed, 280 not; every lesson missed: 560, and nothing', () => {
      expect(amounts(four([3, 4], renewed))).toEqual([['recitation_end', 56_000, 0]]);
      expect(amounts(four([3, 4]))).toEqual([['recitation_end', 28_000, 28_000]]);
      expect(amounts(four([1, 2, 3, 4], renewed))).toEqual([['recitation_end', 56_000, 0]]);
      expect(amounts(four([1, 2, 3, 4]))).toEqual([]);
    });

    // PR #186 r1 m1: with nothing owed no release marks the month as judged, so it is judged again.
    it('paid after the 72 hours changes nothing, however late, a case or nothing owed in between', () => {
      expect(amounts(four([1, 2, 3, 4], late))).toEqual([]);
      expect(amounts(four([1, 2, 3, 4], { renewedAt: LATER }))).toEqual([]);
      expect(amounts(four([4], { ...late, caseOpen: true }))).toEqual([
        ['recitation_end', 42_000, 14_000],
      ]);
    });

    // PR #186 r2 m1: the gateway's word came, the confirm step has not run.
    it('paid in time and not yet settled: the end waits; paid late, or another settled in time: not', () => {
      const unsettled = { renewalUnsettledAt: renewed.renewedAt };
      expect(plan(four([4], unsettled))).toMatchObject([{ due: false }]);
      const paidLate = four([4], { renewalUnsettledAt: late.renewedAt });
      expect(plan(paidLate)).toMatchObject([{ due: true }]);
      expect(amounts(paidLate)).toEqual([['recitation_end', 42_000, 14_000]]);
      const both = four([4], { ...unsettled, ...renewed });
      expect(plan(both)).toMatchObject([{ due: true }]);
      expect(amounts(both)).toEqual([['recitation_end', 56_000, 0]]);
    });

    it('a refund still comes off, and never more than without the renewal (L1-1’s case)', () => {
      // 400 of 8 lessons at 200, the seventh and eighth missed: 280 of his share refunded.
      const order = { ...EIGHT, refund: refundInPounds(piasters(40_000), piasters(160_000)) };
      expect(amounts({ ...ended([7, 8], order), renewedAt: new Date(windowAfter(8)) })).toEqual([
        ['recitation_end', 84_000, 0],
      ]);
      expect(amounts(ended([7, 8], order))).toEqual([['recitation_end', 56_000, 28_000]]);
    });

    it('the platform’s addition is released whole with the share', () => {
      const half = {
        ...FOUR,
        paid_piasters: piasters(40_000),
        share_piasters: piasters(28_000),
        topup_piasters: piasters(28_000),
      };
      const input = four([4], { order: half, orders: [half], ...renewed });
      expect(plannedReleases(input, { windowHours: WINDOW, now: LATER })).toMatchObject([
        { amount_piasters: 56_000, topup_piasters: 28_000, absences_piasters: 0 },
      ]);
    });

    it('an ijazah programme has no next month: its end is as before', () => {
      const input = facts({
        track: 'ijazah_track',
        sessions: sessionsWith(10).map((one) =>
          one.sequenceNumber > 6 ? { ...one, outcome: 'student_no_show' } : one,
        ),
      });
      expect(amounts({ ...input, ...renewed })).toEqual(amounts(input));
      expect(asksRenewal(input)).toBe(false);
    });

    it('is asked only where it decides: ended, the end not written, absences at its end', () => {
      const written = [
        {
          milestone: 'recitation_end' as const,
          amount_piasters: piasters(42_000),
          topup_piasters: piasters(0),
        },
      ];
      const running = four([4]);
      expect(asksRenewal(four([4]))).toBe(true);
      expect(asksRenewal(four([3]))).toBe(false);
      expect(asksRenewal(four([4], { written }))).toBe(false);
      expect(
        asksRenewal({ ...running, enrollment: { ...running.enrollment, status: 'confirmed' } }),
      ).toBe(false);
      // One written is planned no more, whatever came after it.
      expect(amounts(four([4], { written, ...renewed }))).toEqual([]);
    });
  });

  describe('on the ijazah track', () => {
    const HALF = {
      milestone: 'ijazah_half' as const,
      amount_piasters: piasters(175_000),
      topup_piasters: piasters(0),
    };
    const tenHeld = (done: number, written: ReleaseFacts['written'] = []) =>
      facts({
        track: 'ijazah_track',
        sessions: sessionsWith(10).map((one) =>
          one.sequenceNumber > done ? { ...one, outcome: 'student_no_show' } : one,
        ),
        written,
      });

    it('the half is not touched, the end is: held to the sixth of 10, 1,750 then 4,200 − 1,750', () => {
      expect(amounts(tenHeld(6))).toEqual([
        ['ijazah_half', 175_000, 0],
        ['ijazah_end', 245_000, 280_000],
      ]);
      expect(amounts(tenHeld(6, [HALF]))).toEqual([['ijazah_end', 245_000, 280_000]]);
    });

    it('a half paid is not asked back: lessons worth less than it end at nothing', () => {
      expect(amounts(tenHeld(2, [HALF]))).toEqual([]);
    });

    it('each month’s absences by its own order: 40 sessions, the last 4 missed, 4 × 166.25', () => {
      const input = programmeFacts({
        orders: [ASSESSMENT, ...monthsAfterFee(10)],
        status: 'completed',
        delivered: 41,
      });
      const sessions = inMonths(input.sessions).map((one) =>
        one.sequenceNumber > 37 ? { ...one, outcome: 'student_no_show' } : one,
      );
      expect(amounts({ ...input, sessions })).toEqual([
        ['ijazah_half', 175_000, 0],
        ['ijazah_end', 525_000 - 66_500, 66_500],
      ]);
    });
  });
});

describe('006:T071 a programme’s last release has no date before its last month exists (FR-703)', () => {
  /** `exist` sessions of the offer's 40, its assessment before them, `delivered` of them all. */
  const programme = (orders: readonly ReleaseOrder[], exist: number, delivered = 5) => {
    const input = programmeFacts({ orders, delivered, count: 41 });
    return {
      ...input,
      sessions: inMonths(input.sessions).slice(0, exist + 1),
    };
  };
  const end = (input: ReleaseFacts) =>
    plan(input).find(({ milestone }) => milestone === 'ijazah_end');

  it('10 months, 3 paid: no date, and not due', () => {
    expect(end(programme([ASSESSMENT, ...monthsAfterFee(3)], 12))).toMatchObject({
      dueAt: undefined,
      due: false,
    });
  });

  it('the tenth month paid: its last session’s window, not due before the end', () => {
    expect(end(programme([ASSESSMENT, ...monthsAfterFee(10)], 40))).toMatchObject({
      dueAt: windowAfter(41),
      due: false,
    });
  });

  it('paid in full: the date as today', () => {
    expect(end(programme([ASSESSMENT, REST_IN_FULL], 40))).toMatchObject({
      dueAt: windowAfter(41),
      due: false,
    });
  });

  it('a make-up is not one of the offer’s: 39 and a make-up give no date', () => {
    const input = programme([ASSESSMENT, REST_IN_FULL], 39);
    const makeup = {
      sequenceNumber: 42,
      endsAt: endOf(42),
      outcome: 'scheduled',
      madeUpSequence: 3,
      programmeMonth: 1,
    };
    expect(end({ ...input, sessions: [...input.sessions, makeup] })?.dueAt).toBeUndefined();
  });

  it('a completed programme keeps its date', () => {
    const input = programme([ASSESSMENT, ...monthsAfterFee(10)], 40, 41);
    expect(
      end({ ...input, enrollment: { ...input.enrollment, status: 'completed' } }),
    ).toMatchObject({ dueAt: windowAfter(41), due: true });
  });
});

describe('003:T147 the excused release’s cap is of the price before the discount (DEC-160)', () => {
  // The worked example: 4 × 200 with the fee 300 in it, the assessment and 2 lessons taken, 385.00.
  const discounted = (paidPercent: number) => {
    const cut = (order: ReleaseOrder): ReleaseOrder => {
      const of = (full_piasters: Piasters | null) =>
        piasters(((full_piasters ?? 0) * paidPercent) / 100);
      const share_piasters = of(order.share_piasters);
      return {
        ...order,
        paid_piasters: of(order.paid_piasters),
        share_piasters,
        topup_piasters: shareLeft(
          order.share_piasters ?? piasters(0),
          [share_piasters],
          piasters(0),
        ),
      };
    };
    return recitationFacts({
      orders: [cut(RECITATION_ASSESSMENT), cut(RECITATION_REST)],
      status: 'cancelled',
      cancellationReason: 'admin',
      delivered: 3,
      caseReasons: ['teacher_ended'],
    });
  };

  it.each([
    ['no discount', 100, 0],
    ['a discount of 50 %', 50, 19_250],
    ['a discount of 100 %', 0, 38_500],
  ])('385.00 at %s', (_, paid, addition) => {
    expect(excusedCapOf(discounted(paid))).toEqual({
      cause: 'capped',
      cap_piasters: 38_500,
      addition_piasters: addition,
      sessions: 3,
    });
  });
});

describe('003:T120 a written release that is not to be paid now (DEC-85)', () => {
  const left = facts({
    track: 'ijazah_track',
    status: 'cancelled',
    sessions: sessionsWith(6),
    caseReasons: ['teacher_ended'],
  });

  it('the teacher left the ijazah programme: withdrawn, whether or not its case is open', () => {
    expect(withheldBy(left, 'ijazah_half')).toBe('withdrawn');
    expect(withheldBy({ ...left, caseOpen: true }, 'ijazah_half')).toBe('withdrawn');
  });

  it('a matter open on the enrollment: it waits for the case', () => {
    const running = facts({ track: 'ijazah_track', status: 'confirmed', caseOpen: true });
    expect(withheldBy(running, 'ijazah_half')).toBe('waits_for_case');
    expect(withheldBy({ ...running, caseOpen: false }, 'ijazah_half')).toBeUndefined();
  });

  it('an end that covered the programme’s suspension is a dropout too, another end is not', () => {
    const input = programmeFacts({
      orders: [ASSESSMENT, REST_IN_FULL],
      status: 'cancelled',
      cancellationReason: 'admin',
    });
    const covered = { ...input, caseReasons: ['admin_ended'], coversSuspension: true };
    expect(withheldBy(covered, 'ijazah_half')).toBe('withdrawn');
    expect(withheldBy({ ...covered, coversSuspension: false }, 'ijazah_half')).toBeUndefined();
  });

  it('a close on the student’s fault withholds nothing once its case is settled', () => {
    expect(
      withheldBy({ ...left, caseReasons: ['student_complaint_ended'] }, 'ijazah_half'),
    ).toBeUndefined();
  });

  it('never the excused release, the administrator’s own decision on an open case (FR-762)', () => {
    const excused = facts({ status: 'cancelled', caseReasons: ['teacher_ended'], caseOpen: true });
    expect(withheldBy(excused, 'dropout_excused')).toBeUndefined();
  });
});
