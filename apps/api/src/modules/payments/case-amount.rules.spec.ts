// 003:T110: what a compensation case that closes an enrollment shows (`case-amount.rules.ts`).
// The worked example throughout: a 10,000 EGP package of 10 sessions (1,000,000 piasters, 1,000 EGP
// a session), the teacher's share at 70% (7,000 EGP, 700 EGP a session), the ijazah half at 25%
// (1,750 EGP).
import { type Money, money, type Piasters, piasters } from '@ijazah/money';
import { addDays } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import {
  type CaseAmountFacts,
  caseAmountOf,
  type CaseOrder,
  type CaseRelease,
} from './case-amount.rules.js';
import { orderInPounds } from './share-release.fixtures.js';
import type { ReleaseSession } from './share-release.rules.js';

/** Each figure in the orders' currency, and the pounds beside it. */
const BESIDE = {
  total: 'total_piasters',
  refund: 'refund_piasters',
  owed: 'owed_piasters',
  decision: 'decision_piasters',
  refunded: 'refunded_piasters',
} as const;

/** 006:T063: the amount in pounds, each figure in the orders' currency (pounds here) the same. */
function inPounds(facts: CaseAmountFacts): Partial<Record<string, unknown>> | undefined {
  const amount = caseAmountOf(facts);
  if (amount === undefined) return undefined;
  const { instalmentFee, ...rest } = { instalmentFee: undefined, ...amount };
  if (instalmentFee !== undefined) expect(instalmentFee).toEqual(money('EGP', 0));
  const pounds: Partial<Record<string, unknown>> = { ...rest };
  for (const [name, beside] of Object.entries(BESIDE)) {
    if (!(name in pounds)) continue;
    expect((pounds[name] as Money).amount_minor, name).toBe(pounds[beside]);
    delete pounds[name];
  }
  return pounds;
}

const EGP = (pounds: number): Piasters => piasters(pounds * 100);
const ORDER = '0199d0a0-0000-7000-8000-000000000004';
const SECOND_ORDER = '0199d0a0-0000-7000-8000-000000000005';

/** Session `n` ends on 2026-10-0n at 10:00 UTC, the next day for the next. */
const FIRST_END = new Date('2026-10-01T10:00:00Z');
const at = (n: number, outcome: string | undefined, madeUpSequence?: number): ReleaseSession => ({
  sequenceNumber: n,
  endsAt: new Date(addDays(FIRST_END, n - 1)),
  outcome,
  ...(madeUpSequence === undefined ? {} : { madeUpSequence }),
});

/** Ten sessions: `outcomes[i]` for session i + 1, the rest cancelled at the close. */
const tenWith = (...outcomes: string[]): ReleaseSession[] =>
  Array.from({ length: 10 }, (_, index) => at(index + 1, outcomes[index] ?? 'cancelled_by_admin'));

const HALF_MARKED: CaseRelease = {
  milestone: 'ijazah_half',
  amount_piasters: EGP(1_750),
  topup_piasters: piasters(0),
  marked: true,
};

function facts(overrides: Partial<CaseAmountFacts> = {}): CaseAmountFacts {
  return {
    kind: 'compensation_case',
    reason: 'teacher_ended',
    track: 'recitation',
    sessionCount: 10,
    orders: [
      {
        paymentId: ORDER,
        kind: 'package',
        instalmentMonth: null,
        ...orderInPounds(EGP(10_000), EGP(7_000)),
      },
    ],
    sessions: tenWith(),
    releases: [],
    coversSuspension: false,
    // 006:T027 (FR-747): a package unless the enrollment carries a programme row.
    programme: false,
    ...overrides,
  };
}

describe('a teacher’s dropout on the ijazah track (DEC-85)', () => {
  // 006:T027 (SRS DEC-119): the recitation dropout's 0 to the teacher leaves the ijazah track as
  // DEC-85 has it, for both closes; red under mutant M-m3 (the 0 applied to the ijazah dropout too).
  it('006:T027 red first (mutant M-m3): DEC-119 leaves the ijazah dropout whole: 5,250 + 3,000 + 1,750, on both closes', () => {
    for (const reason of ['teacher_ended', 'absence_termination']) {
      expect(
        inPounds(
          facts({
            track: 'ijazah_track',
            reason,
            sessions: tenWith('done', 'done', 'done', 'done', 'done'),
            releases: [HALF_MARKED],
          }),
        ),
      ).toMatchObject({
        cause: 'ijazah_dropout',
        total_piasters: EGP(10_000),
        held_piasters: EGP(5_250),
        platformPart_piasters: EGP(3_000),
        released_piasters: EGP(1_750),
      });
    }
  });

  it('shows 10,000 paid as 5,250 held + 3,000 the platform’s part + 1,750 released', () => {
    expect(
      inPounds(
        facts({
          track: 'ijazah_track',
          sessions: tenWith('done', 'done', 'done', 'done', 'done'),
          releases: [HALF_MARKED],
        }),
      ),
    ).toEqual({
      cause: 'ijazah_dropout',
      total_piasters: EGP(10_000),
      held_piasters: EGP(5_250),
      platformPart_piasters: EGP(3_000),
      released_piasters: EGP(1_750),
      refunded_piasters: EGP(0),
    });
  });

  it('counts as released only the releases marked done, a due one still held', () => {
    const amount = inPounds(
      facts({
        track: 'ijazah_track',
        reason: 'absence_termination',
        releases: [{ ...HALF_MARKED, marked: false }],
      }),
    );
    expect(amount).toMatchObject({
      cause: 'ijazah_dropout',
      held_piasters: EGP(7_000),
      released_piasters: EGP(0),
    });
  });

  it('takes every order of the enrollment', () => {
    const amount = inPounds(
      facts({
        track: 'ijazah_track',
        orders: [
          ...facts().orders,
          {
            paymentId: SECOND_ORDER,
            kind: 'package',
            instalmentMonth: null,
            ...orderInPounds(EGP(2_000), EGP(1_400)),
          },
        ],
        releases: [HALF_MARKED],
      }),
    );
    expect(amount).toMatchObject({
      total_piasters: EGP(12_000),
      held_piasters: EGP(6_650),
      platformPart_piasters: EGP(3_600),
      released_piasters: EGP(1_750),
    });
  });
});

describe('a teacher’s dropout on recitation (DEC-85; 006:T027, DEC-119)', () => {
  it('006:T027 red first: refunds the untaken sessions, a make-up valued as its original, and releases nothing to the teacher (DEC-119)', () => {
    // Sessions 1–4 done, 5 a Teacher-No-Show made up by session 11 (done), 6–10 cancelled at the end.
    const sessions = [
      ...tenWith('done', 'done', 'done', 'done', 'teacher_no_show'),
      at(11, 'done', 5),
    ];
    expect(inPounds(facts({ sessions }))).toEqual({
      cause: 'recitation_dropout',
      refund_piasters: EGP(5_000),
      release_piasters: EGP(0),
      refunded_piasters: EGP(0),
    });
  });

  it('006:T027 red first: never refunds a session the student missed (Q-C3 (b)), and releases nothing for it (DEC-119)', () => {
    const amount = inPounds(
      facts({ sessions: tenWith('done', 'done', 'done', 'done', 'student_no_show') }),
    );
    expect(amount).toMatchObject({ refund_piasters: EGP(5_000), release_piasters: EGP(0) });
  });
});

// 003:T112 (Q-4 (a), rule d): the complaint close is the administrator's end on a teacher's complaint
// against the student, `student_complaint_ended`; a ban's and a confirmed fault's close is T124's below.
describe('a close on a complaint against the student (DEC-86)', () => {
  it('refunds the sessions after the close and releases the delivered and the missed ones’ share', () => {
    const sessions = tenWith('done', 'done', 'done', 'student_no_show', 'student_no_show');
    expect(inPounds(facts({ reason: 'student_complaint_ended', sessions }))).toEqual({
      cause: 'student_complaint_close',
      refund_piasters: EGP(5_000),
      release_piasters: EGP(3_500),
      refunded_piasters: EGP(0),
    });
  });

  it('takes an earlier release off the teacher’s, never its own (Q-B1-5 (a))', () => {
    const sessions = tenWith('done', 'done', 'done', 'done', 'done', 'student_no_show');
    const amount = inPounds(
      facts({
        reason: 'student_complaint_ended',
        track: 'ijazah_track',
        sessions,
        releases: [
          HALF_MARKED,
          {
            milestone: 'student_complaint_close',
            amount_piasters: EGP(2_450),
            topup_piasters: piasters(0),
            marked: false,
          },
        ],
      }),
    );
    expect(amount).toMatchObject({
      cause: 'student_complaint_close',
      refund_piasters: EGP(4_000),
      release_piasters: EGP(2_450),
    });
  });
});

// 003:T124 (SRS DEC-91, FR-ADMIN-5, FR-AUTH-11; ADR 0018 D5; Q-7 (a), Q-7a (a), Q-7b (a)): a close on
// the student's ban or confirmed fault shows no refund for the sessions the close took. The sessions
// owed before it are a refund due; the rest not taken is the administrator's decision; the teacher's
// release is the complaint close's, unchanged. Written before the rule, run red first.
describe('a close on a student’s ban or confirmed fault (003:T124, DEC-91)', () => {
  /** 8 sessions of a 1,000 EGP package (125 EGP each), the teacher's share 70 % (87.50 EGP each). */
  const eight = (sessions: ReleaseSession[]): Partial<CaseAmountFacts> => ({
    sessionCount: 8,
    orders: [
      {
        paymentId: ORDER,
        kind: 'package',
        instalmentMonth: null,
        ...orderInPounds(EGP(1_000), EGP(700)),
      },
    ],
    sessions,
  });

  it.each(['student_banned', 'student_fault_confirmed'])(
    'the task’s example on %s: 3 delivered, 1 missed by each party, 3 cancelled: owed 125, decision 375, release 350 EGP',
    (reason) => {
      const sessions = [
        at(1, 'done'),
        at(2, 'done'),
        at(3, 'done'),
        at(4, 'student_no_show'),
        at(5, 'teacher_no_show'),
        at(6, 'cancelled_by_admin'),
        at(7, 'cancelled_by_admin'),
        at(8, 'cancelled_by_admin'),
      ];
      expect(inPounds(facts({ reason, ...eight(sessions) }))).toEqual({
        cause: 'student_fault_close',
        owed_piasters: EGP(125),
        decision_piasters: EGP(375),
        release_piasters: EGP(350),
        refunded_piasters: EGP(0),
      });
    },
  );

  it('owes a both-parties absence, an agreed cancellation and a postponement not made up, never one taken through its make-up (Q-7b (a))', () => {
    const sessions = [
      at(1, 'done'),
      at(2, 'teacher_no_show'),
      at(3, 'both_no_show'),
      at(4, 'cancelled_by_agreement'),
      at(5, 'postponed'),
      at(6, 'cancelled_by_admin'),
      at(7, 'cancelled_by_admin'),
      at(8, 'cancelled_by_admin'),
      // Session 2's make-up, delivered: session 2 was taken.
      at(9, 'done', 2),
    ];
    expect(inPounds(facts({ reason: 'student_banned', ...eight(sessions) }))).toEqual({
      cause: 'student_fault_close',
      owed_piasters: EGP(375),
      decision_piasters: EGP(375),
      release_piasters: EGP(175),
      refunded_piasters: EGP(0),
    });
  });

  // 003:T131 (SRS DEC-111, Q-8a): a make-up the teacher's dispute withdrew owes nothing and takes
  // nothing: its original is still owed, as before its make-up was booked.
  it('owes the original of a withdrawn make-up, the withdrawn one owing and taking nothing (003:T131)', () => {
    const sessions = [
      at(1, 'done'),
      at(2, 'done'),
      at(3, 'done'),
      at(4, 'student_no_show'),
      at(5, 'teacher_no_show'),
      at(6, 'cancelled_by_admin'),
      at(7, 'cancelled_by_admin'),
      at(8, 'cancelled_by_admin'),
      // Session 5's make-up, withdrawn by the teacher's dispute before it started.
      at(9, 'makeup_withdrawn', 5),
    ];
    expect(inPounds(facts({ reason: 'student_banned', ...eight(sessions) }))).toEqual({
      cause: 'student_fault_close',
      owed_piasters: EGP(125),
      decision_piasters: EGP(375),
      release_piasters: EGP(350),
      refunded_piasters: EGP(0),
    });
  });

  it('takes an earlier release off the teacher’s, as a complaint close does (Q-B1-5 (a))', () => {
    const sessions = tenWith('done', 'done', 'done', 'done', 'done', 'student_no_show');
    expect(
      inPounds(
        facts({
          reason: 'student_fault_confirmed',
          track: 'ijazah_track',
          sessions,
          releases: [HALF_MARKED],
        }),
      ),
    ).toMatchObject({ cause: 'student_fault_close', release_piasters: EGP(2_450) });
  });
});

describe('the refunds already recorded (Q-C1 (a))', () => {
  it('are shown beside the amount, nothing taken off it', () => {
    const amount = inPounds(
      facts({
        orders: [{ ...facts().orders[0]!, refunded: money('EGP', EGP(1_000)) }],
        sessions: tenWith('done', 'done', 'done', 'done'),
      }),
    );
    expect(amount).toMatchObject({ refund_piasters: EGP(6_000), refunded_piasters: EGP(1_000) });
  });
});

describe('no amount', () => {
  // 003:T125 (SRS DEC-104; an approved rewrite): `admin_ended` and `gender_correction` now show the
  // end by the administration (`direct_end`, below); any other reason outside the map still none.
  it.each(['admin_cancellation', 'makeup_refused', 'refund_choice'])(
    'for a reason outside the map: %s',
    (reason) => {
      expect(inPounds(facts({ reason }))).toBeUndefined();
    },
  );

  it('for a complaint or a session dispute, whatever its text', () => {
    expect(inPounds(facts({ kind: 'absence_complaint' }))).toBeUndefined();
    expect(inPounds(facts({ kind: 'session_dispute' }))).toBeUndefined();
  });

  it('for an enrollment with no paid order carrying a share', () => {
    expect(inPounds(facts({ orders: [] }))).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T012 (FR-729, FR-730; R-512 «the closes' amounts per session»; G-3, G-4; DEC-85, DEC-86, DEC-91,
// DEC-94). The worked example: an offer of 40 sessions × 250 EGP = 10,000 EGP, the assessment's fee
// 500 EGP, the share 70 %; the snapshot's count N + 1 = 41, the assessment session 1. Each session
// is valued by its own order: the assessment 500 EGP (share 350); in full (10,000 − 500) ÷ 40 =
// 237.50 EGP (share 166.25); by months a 1,000 EGP month ÷ its 4 sessions = 250 EGP (share 175).

const programmeOrder = (
  n: number,
  kind: CaseOrder['kind'],
  paid: number,
  share: number,
  instalmentMonth: number | null = null,
): CaseOrder => ({
  paymentId: `0199d0a0-0000-7000-8000-0000000006${String(n).padStart(2, '0')}`,
  kind,
  instalmentMonth,
  ...orderInPounds(piasters(paid), piasters(share)),
});
const ASSESSMENT = programmeOrder(0, 'assessment', 50_000, 35_000);
const REST_IN_FULL = programmeOrder(1, 'rest_in_full', 950_000, 665_000);
const monthOrder = (month: number): CaseOrder =>
  programmeOrder(month + 1, 'instalment', 100_000, 70_000, month);

/**
 * A programme's sessions: session 1 the assessment (no month), then the offer's sessions 2 to
 * `last`, session k + 1 in month ⌈k ÷ 4⌉; `outcomes[i]` for session i + 1, the rest cancelled at
 * the close.
 */
const MONTHS = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5];
const programmeSessions = (last: number, ...outcomes: string[]): ReleaseSession[] =>
  Array.from({ length: last }, (_, index) => {
    const month = index === 0 ? undefined : (MONTHS[index - 1] ?? 10);
    return {
      ...at(index + 1, outcomes[index] ?? 'cancelled_by_admin'),
      ...(month === undefined ? {} : { programmeMonth: month }),
    };
  });

const done = (count: number): string[] => Array.from({ length: count }, () => 'done');

const programme = (overrides: Partial<CaseAmountFacts>): CaseAmountFacts =>
  facts({ track: 'ijazah_track', sessionCount: 41, programme: true, ...overrides });

describe('006:T012 a programme’s close on a complaint against the student: each session by its own order', () => {
  it('006:T027 red first: a free assessment’s programme is told by its row, its session 1 worth nothing: refund 3 × 250, release 4 × 175 + 175 (FR-747, FR-750)', () => {
    expect(
      inPounds(
        programme({
          reason: 'student_complaint_ended',
          orders: [monthOrder(1), monthOrder(2)],
          sessions: programmeSessions(9, ...done(6)),
        }),
      ),
    ).toEqual({
      cause: 'student_complaint_close',
      refund_piasters: piasters(75_000),
      release_piasters: piasters(87_500),
      refunded_piasters: piasters(0),
    });
  });

  it('in full, the assessment and 5 sessions taken: refund 35 × 237.50 = 8,312.50 EGP; release 350 + 5 × 166.25 = 1,181.25 EGP', () => {
    expect(
      inPounds(
        programme({
          reason: 'student_complaint_ended',
          orders: [ASSESSMENT, REST_IN_FULL],
          sessions: programmeSessions(41, ...done(6)),
        }),
      ),
    ).toEqual({
      cause: 'student_complaint_close',
      refund_piasters: piasters(831_250),
      release_piasters: piasters(118_125),
      refunded_piasters: piasters(0),
    });
  });

  it('by months, months 1 and 2 paid, the assessment and 5 sessions taken: refund 3 × 250 EGP; release 350 + 5 × 175 EGP; an unpaid month refunds nothing', () => {
    expect(
      inPounds(
        programme({
          reason: 'student_complaint_ended',
          orders: [ASSESSMENT, monthOrder(1), monthOrder(2)],
          sessions: programmeSessions(9, ...done(6)),
        }),
      ),
    ).toEqual({
      cause: 'student_complaint_close',
      refund_piasters: piasters(75_000),
      release_piasters: piasters(122_500),
      refunded_piasters: piasters(0),
    });
  });

  it('values a delivered make-up as the session it makes up, in that session’s month', () => {
    // Month 1: session 3 the teacher's no-show, made up by session 10 (done); month 2 not taken.
    const sessions = [
      ...programmeSessions(9, 'done', 'done', 'teacher_no_show', 'done', 'done'),
      { ...at(10, 'done'), madeUpSequence: 3 },
    ];
    expect(
      inPounds(
        programme({
          reason: 'student_complaint_ended',
          orders: [ASSESSMENT, monthOrder(1), monthOrder(2)],
          sessions,
        }),
      ),
    ).toMatchObject({ refund_piasters: piasters(100_000), release_piasters: piasters(105_000) });
  });

  it('takes the releases already written off the release, never below nothing', () => {
    expect(
      inPounds(
        programme({
          reason: 'student_complaint_ended',
          orders: [ASSESSMENT, REST_IN_FULL],
          sessions: programmeSessions(41, ...done(6)),
          releases: [
            {
              milestone: 'ijazah_half',
              amount_piasters: piasters(100_000),
              topup_piasters: piasters(0),
              marked: true,
            },
          ],
        }),
      ),
    ).toMatchObject({ release_piasters: piasters(18_125) });
  });

  it('shows the refunds already recorded on every one of the programme’s orders', () => {
    expect(
      inPounds(
        programme({
          reason: 'student_complaint_ended',
          orders: [ASSESSMENT, { ...monthOrder(1), refunded: money('EGP', 25_000) }],
          sessions: programmeSessions(5, ...done(3)),
        }),
      ),
    ).toMatchObject({ refunded_piasters: piasters(25_000) });
  });
});

describe('006:T012 a programme’s close on the student’s ban or confirmed fault (DEC-91): each session by its own order', () => {
  it('in full, a teacher’s no-show owed 237.50 EGP, the rest not taken the administrator’s decision', () => {
    expect(
      inPounds(
        programme({
          reason: 'student_banned',
          orders: [ASSESSMENT, REST_IN_FULL],
          sessions: programmeSessions(41, 'done', 'done', 'teacher_no_show'),
        }),
      ),
    ).toEqual({
      cause: 'student_fault_close',
      owed_piasters: piasters(23_750),
      decision_piasters: piasters(902_500),
      release_piasters: piasters(51_625),
      refunded_piasters: piasters(0),
    });
  });

  it('by months, an assessment owed is the fee (500 EGP) and a month’s session 250 EGP', () => {
    expect(
      inPounds(
        programme({
          reason: 'student_fault_confirmed',
          orders: [ASSESSMENT, monthOrder(1)],
          sessions: programmeSessions(5, 'teacher_no_show', 'done', 'teacher_no_show'),
        }),
      ),
    ).toEqual({
      cause: 'student_fault_close',
      owed_piasters: piasters(75_000),
      decision_piasters: piasters(50_000),
      release_piasters: piasters(17_500),
      refunded_piasters: piasters(0),
    });
  });
});

describe('006:T012 the dropout set for a programme (FR-729; DEC-85: every order refunded)', () => {
  const ended = (reason: string, coversSuspension = false) =>
    inPounds(
      programme({
        reason,
        coversSuspension,
        orders: [ASSESSMENT, REST_IN_FULL],
        sessions: programmeSessions(41, ...done(6)),
      }),
    );
  const everything = {
    cause: 'ijazah_dropout',
    total_piasters: piasters(1_000_000),
    held_piasters: piasters(700_000),
    platformPart_piasters: piasters(300_000),
    released_piasters: piasters(0),
    refunded_piasters: piasters(0),
  };

  it('an administrator’s end of a suspended programme (`admin_ended` covering its `teacher_suspended` case) refunds every order', () => {
    expect(ended('admin_ended', true)).toEqual(everything);
  });

  it.each(['teacher_ended', 'absence_termination'])('%s refunds every order', (reason) => {
    expect(ended(reason)).toEqual(everything);
  });

  // 003:T125 (SRS DEC-104; an approved rewrite): the student’s stop, each session by its own order.
  it('an administrator’s direct end of an unsuspended programme is the student’s stop: refund 35 × 237.50 EGP, release 350 + 5 × 166.25 EGP', () => {
    expect(ended('admin_ended', false)).toEqual({
      cause: 'direct_end',
      refund_piasters: piasters(831_250),
      release_piasters: piasters(118_125),
      refunded_piasters: piasters(0),
    });
  });

  it('a suspension shows no refund: its open `teacher_suspended` case is a pause', () => {
    expect(ended('teacher_suspended')).toBeUndefined();
    expect(ended('teacher_suspended', true)).toBeUndefined();
  });

  // 003:T125 (rule d): outside B-P2’s set, a package’s end covering a suspension is the student’s stop.
  it('a package’s administrator end covering a suspension stays outside B-P2’s set: the end by the administration (T125)', () => {
    expect(inPounds(facts({ reason: 'admin_ended', coversSuspension: true }))).toMatchObject({
      cause: 'direct_end',
    });
    expect(
      inPounds(facts({ track: 'ijazah_track', reason: 'admin_ended', coversSuspension: true })),
    ).toMatchObject({ cause: 'direct_end' });
  });
});

// ---------------------------------------------------------------------------------------------
// 003:T125 (SRS DEC-104, DEC-96; Q-1 (a) to Q-3 (a)): the case of an end by the administration, the
// student’s stop (`admin_ended`), a student’s deletion by an administrator (`account_deleted`) and a
// gender correction (`gender_correction`), shows `direct_end`: the refund of the sessions not taken
// and the teacher’s release of those consumed less what was already released, on both tracks.
// Written before the rule, run red first.
describe('003:T125 an end by the administration (DEC-104)', () => {
  it.each(['admin_ended', 'account_deleted', 'gender_correction'])(
    'recitation, 10,000 EGP, 4 of 10 delivered, %s: the student 6,000 EGP, the teacher 2,800 EGP',
    (reason) => {
      expect(
        inPounds(facts({ reason, sessions: tenWith('done', 'done', 'done', 'done') })),
      ).toEqual({
        cause: 'direct_end',
        refund_piasters: EGP(6_000),
        release_piasters: EGP(2_800),
        refunded_piasters: EGP(0),
      });
    },
  );

  it('ijazah, 6 of 10 delivered, the half (1,750) released: the student 4,000 EGP, the teacher 2,450 EGP more', () => {
    expect(
      inPounds(
        facts({
          reason: 'account_deleted',
          track: 'ijazah_track',
          sessions: tenWith(...Array.from({ length: 6 }, () => 'done')),
          releases: [
            HALF_MARKED,
            {
              milestone: 'direct_end',
              amount_piasters: EGP(2_450),
              topup_piasters: piasters(0),
              marked: false,
            },
          ],
        }),
      ),
    ).toEqual({
      cause: 'direct_end',
      refund_piasters: EGP(4_000),
      release_piasters: EGP(2_450),
      refunded_piasters: EGP(0),
    });
  });

  it('the teacher’s stop from the end (`teacher_ended`) on the ijazah track shows the whole amount paid (DEC-85)', () => {
    expect(
      inPounds(
        facts({
          reason: 'teacher_ended',
          track: 'ijazah_track',
          sessions: tenWith(...Array.from({ length: 6 }, () => 'done')),
          releases: [HALF_MARKED],
        }),
      ),
    ).toEqual({
      cause: 'ijazah_dropout',
      total_piasters: EGP(10_000),
      held_piasters: EGP(5_250),
      platformPart_piasters: EGP(3_000),
      released_piasters: EGP(1_750),
      refunded_piasters: EGP(0),
    });
  });
});

// 006:T027 (SRS DEC-116, FR-753; the owner's Q-m2 (a), 2026-12-01): a recitation programme's
// teacher's dropout refunds the untaken sessions by their own orders (`programmePlaces`), the fee
// never. 006:T035 (B-FA lane k, rule d; FR-765: a recitation programme is a month at most; the example
// was 12 × 200 with 5 taken): 4 × 200 = 800 EGP, the fee 300 (share 210), the rest in full 500 (share
// 350), 125 a session. Two taken: 2 × 125 = 250 back; the teacher's 210 + 2 × 87.50 = 385.00; the
// platform's part 165. 006:T027 (SRS DEC-119, Q-m2 re-asked): the teacher 0, the platform 550.
describe('006:T027 a recitation programme’s teacher dropout (FR-753, Q-m2 (a))', () => {
  it('006:T027 red first: refunds 250 and releases 0 to the teacher (DEC-119: 800 − 250 = 550 the platform’s), the fee not refunded', () => {
    const amount = inPounds(
      facts({
        track: 'recitation',
        sessionCount: 5,
        programme: true,
        orders: [
          programmeOrder(0, 'assessment', 30_000, 21_000),
          programmeOrder(1, 'rest_in_full', 50_000, 35_000),
        ],
        sessions: Array.from({ length: 5 }, (_, index) => ({
          ...at(index + 1, index < 3 ? 'done' : 'cancelled_by_admin'),
          ...(index === 0 ? {} : { programmeMonth: Math.floor((index - 1) / 4) + 1 }),
        })),
      }),
    );
    expect(amount).toEqual({
      cause: 'recitation_dropout',
      refund_piasters: EGP(250),
      release_piasters: piasters(0),
      refunded_piasters: EGP(0),
    });
  });
});

// 006:T082 (SRS DEC-199; the owner, 2026-12-24, «الـ500 ترجع للطالب كاملة، والمعلم ياخد 0»): the teacher does not go
// on before the rest is paid: the assessment's fee, 500 EGP, goes back whole, taken or not.
describe('006:T082 the assessment’s fee where the teacher does not go on (DEC-199)', () => {
  const FEE = programmeOrder(0, 'assessment', 50_000, 35_000);
  const REST = programmeOrder(1, 'rest_in_full', 50_000, 35_000);
  const closed = (
    outcomes: readonly ReleaseSession[],
    more: Partial<CaseAmountFacts> = {},
  ): CaseAmountFacts =>
    facts({
      reason: 'teacher_ended',
      sessionCount: 5,
      programme: true,
      orders: [FEE],
      sessions: outcomes,
      ...more,
    });
  const WHOLE = {
    cause: 'recitation_dropout',
    assessmentOnly: true,
    refund_piasters: EGP(500),
    release_piasters: EGP(0),
    refunded_piasters: EGP(0),
  };

  it.each([
    ['held', [at(1, 'done')]],
    ['not held yet', [at(1, 'cancelled_by_admin')]],
    ['held at its make-up', [at(1, 'teacher_no_show'), at(6, 'done', 1)]],
  ])('%s: 500 back, 0 to the teacher', (_name, sessions) => {
    expect(inPounds(closed(sessions))).toEqual(WHOLE);
  });

  it('an administrator’s end that covered the teacher’s suspension is the same', () => {
    expect(
      inPounds(closed([at(1, 'done')], { reason: 'admin_ended', coversSuspension: true })),
    ).toEqual(WHOLE);
    expect(inPounds(closed([at(1, 'done')], { reason: 'admin_ended' }))).toMatchObject({
      cause: 'direct_end',
      refund_piasters: EGP(0),
    });
  });

  // The owner's «موافق عالكل» (2026-12-24): the case said a share here that the release never pays (DEC-119).
  it('the rest paid, the end that covered the teacher’s suspension is the teacher’s dropout: the sessions left back, 0 to the teacher', () => {
    const paid = (reason: string, coversSuspension = false) =>
      inPounds(
        closed([at(1, 'done'), at(2, 'done')], {
          orders: [FEE, REST],
          reason,
          coversSuspension,
        }),
      );
    expect(paid('admin_ended', true)).toEqual(paid('teacher_ended'));
    expect(paid('admin_ended', true)).toMatchObject({
      cause: 'recitation_dropout',
      release_piasters: EGP(0),
    });
    expect(paid('admin_ended')).toMatchObject({ cause: 'direct_end' });
  });

  it.each([
    ['the assessment', [at(1, 'student_no_show')]],
    ['its make-up', [at(1, 'teacher_no_show'), at(6, 'student_no_show', 1)]],
  ])('the student missed %s: nothing back, nothing to the teacher', (_name, sessions) => {
    expect(inPounds(closed(sessions))).toEqual({
      cause: 'recitation_dropout',
      refund_piasters: EGP(0),
      release_piasters: EGP(0),
      refunded_piasters: EGP(0),
    });
  });

  it('once the rest is paid the assessment held is not refunded (DEC-119)', () => {
    const amount = inPounds(
      closed([at(1, 'done'), { ...at(2, 'cancelled_by_admin'), programmeMonth: 1 }], {
        orders: [FEE, REST],
      }),
    );
    expect(amount).toMatchObject({ refund_piasters: EGP(500), release_piasters: EGP(0) });
    expect(amount).not.toHaveProperty('assessmentOnly');
  });

  it('a package booked again that paid nothing itself has nothing to refund (DEC-186)', () => {
    expect(caseAmountOf(closed([], { orders: [], carriedFee: FEE }))).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T063 (SRS DEC-151; FR-816; ADR 0031 D6). The worked programme in Egypt, under 50 %: the assessment
// 75.00 EGP, each month 501.52, 9.00 of it the instalment fee, so the share of a month is 70 % of 492.52.

describe('006:T063 the instalment fee is given back only where the ijazah teacher withdraws', () => {
  const FEE_OF_9 = { instalmentFee: money('EGP', 900) };
  const assessment = programmeOrder(0, 'assessment', 7_500, 5_250);
  const month = (n: number): CaseOrder => ({
    ...programmeOrder(n + 1, 'instalment', 50_152, 34_476, n),
    ...FEE_OF_9,
  });

  it('his withdrawal after three months: 3 × 501.52 + 75 = 1,579.56, 27 of it the fee', () => {
    const amount = caseAmountOf(
      programme({
        track: 'ijazah_track',
        reason: 'teacher_ended',
        orders: [assessment, month(1), month(2), month(3)],
        sessions: programmeSessions(13, ...done(9)),
      }),
    );
    expect(amount).toMatchObject({
      cause: 'ijazah_dropout',
      total: money('EGP', 157_956),
      total_piasters: 157_956,
      instalmentFee: money('EGP', 2_700),
    });
  });

  it('any other whole refund of a month is 492.52, the 9 left out', () => {
    const amount = caseAmountOf(
      programme({
        track: 'ijazah_track',
        reason: 'student_complaint_ended',
        orders: [assessment, month(1)],
        sessions: programmeSessions(5, ...done(1)),
      }),
    );
    expect(amount).toMatchObject({
      refund: money('EGP', 49_252),
      refund_piasters: 49_252,
      release_piasters: 5_250,
    });
    expect(amount).not.toHaveProperty('instalmentFee');
  });
});

describe('006:T063 an order in riyals: the student’s in riyals, the teacher’s in pounds', () => {
  /** 76.00 SAR, 1.20 of it the fee; it brought 1,013.33 EGP, the share of the rest 698.14. */
  const riyals = (overrides: Partial<CaseOrder> = {}): CaseOrder => ({
    paymentId: ORDER,
    kind: 'package',
    instalmentMonth: null,
    charged: money('SAR', 7_600),
    instalmentFee: money('SAR', 120),
    refunded: money('SAR', 0),
    paid_piasters: piasters(101_333),
    share_piasters: piasters(69_814),
    topup_piasters: piasters(0),
    ...overrides,
  });
  const half = (order: CaseOrder, overrides: Partial<CaseAmountFacts> = {}) =>
    caseAmountOf(
      facts({
        reason: 'student_complaint_ended',
        sessionCount: 4,
        orders: [order],
        sessions: tenWith('done', 'done').slice(0, 4),
        ...overrides,
      }),
    );

  it('two of four sessions back: 37.40 SAR, 498.67 EGP of what it brought; 349.06 released (each session rounded down, the last taking the rest)', () => {
    expect(half(riyals({ refunded: money('SAR', 760) }))).toEqual({
      cause: 'student_complaint_close',
      refund: money('SAR', 3_740),
      refund_piasters: 49_867,
      release_piasters: 34_906,
      refunded: money('SAR', 760),
      refunded_piasters: 10_133,
    });
  });

  it('the pounds not known: the riyals stand, every amount in pounds on them unknown, never 0', () => {
    const order = riyals({ paid_piasters: null, share_piasters: null });
    expect(half(order)).toMatchObject({
      refund: money('SAR', 3_740),
      refund_piasters: null,
      release_piasters: null,
      refunded_piasters: null,
    });
    expect(half(order, { track: 'ijazah_track', reason: 'teacher_ended' })).toMatchObject({
      total: money('SAR', 7_600),
      total_piasters: null,
      held_piasters: null,
      platformPart_piasters: null,
      released_piasters: 0,
    });
  });

  it('the addition: named in the release of the sessions taken, and stopped by the withdrawal', () => {
    const order = riyals({ topup_piasters: piasters(10_000) });
    expect(half(order)).toMatchObject({
      release_piasters: 39_906,
      releaseAddition_piasters: 5_000,
    });
    const withdrawn = half(order, {
      track: 'ijazah_track',
      reason: 'teacher_ended',
      releases: [
        {
          milestone: 'ijazah_half',
          amount_piasters: piasters(19_954),
          topup_piasters: piasters(2_500),
          marked: true,
        },
      ],
    });
    expect(withdrawn).toMatchObject({
      released_piasters: 17_454,
      held_piasters: 52_360,
      additionReleased_piasters: 2_500,
      additionStopped_piasters: 7_500,
    });
  });
});

// 006:T080 (SRS DEC-186): a package booked again carries an earlier assessment's fee, paid on that
// enrollment's own order: here its rest, 9,500, and the 500 of the earlier one.
describe('006:T080 a package that carries an earlier assessment’s fee', () => {
  const booked = (reason: string, track: 'ijazah_track' | 'recitation') =>
    inPounds(
      programme({
        reason,
        track,
        orders: [REST_IN_FULL],
        sessions: [],
        carriedFee: ASSESSMENT,
      }),
    );

  it('the ijazah teacher’s dropout names it beside the whole of the package, in none of its parts', () => {
    expect(booked('teacher_ended', 'ijazah_track')).toMatchObject({
      cause: 'ijazah_dropout',
      total_piasters: piasters(950_000),
      earlierAssessment_piasters: piasters(50_000),
    });
  });

  it('no other close gives it back: its session was held', () => {
    expect(booked('teacher_ended', 'recitation')).not.toHaveProperty('earlierAssessment_piasters');
    expect(booked('admin_ended', 'ijazah_track')).not.toHaveProperty('earlierAssessment_piasters');
  });
});
