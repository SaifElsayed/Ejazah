// 003:T110: `payments.caseAmount`'s service (`case-amount.service.ts`): the case's enrollment and
// reason read through moderation's entry, the enrollment through booking's, its sessions through
// sessions' (a disputed one by its frozen outcome, a make-up by its original), the orders and the
// releases from payments' own; an unknown case refused. The amounts are `case-amount.rules.spec.ts`'s.
// The example: a 10,000 EGP recitation package of 10 sessions, the teacher's share at 70%.
import { money, piasters } from '@ijazah/money';
import { addDays } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { CaseRecord, EnrollmentCase } from '../moderation/index.js';
import type { EnrollmentSessionRow } from '../sessions/index.js';
import type { CaseOrder } from './case-amount.rules.js';
import { caseAmount, type CaseAmountReads, refundLeftByEndOf } from './case-amount.service.js';
import { orderInPounds } from './share-release.fixtures.js';
import type { ReleaseRow } from './share-release.repository.js';
import type { ReleaseEnrollment } from './share-release.rules.js';

const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const CASE = id(1);
const ENROLLMENT = id(2);
const TEACHER = id(3);
const STUDENT = id(4);
const ORDER = id(5);
const TX = { stand: 'in' } as unknown as Transaction;
const EGP = (pounds: number) => piasters(pounds * 100);

const record = (overrides: Partial<CaseRecord> = {}): CaseRecord => ({
  caseId: CASE,
  kind: 'compensation_case',
  enrollmentId: ENROLLMENT,
  reason: 'teacher_ended',
  status: 'open',
  resolution: null,
  resolutionNotes: null,
  createdAt: new Date('2026-10-20T10:00:00Z'),
  resolvedAt: null,
  ...overrides,
});

/** Session `n` ends on 2026-10-0n at 10:00 UTC, the next day for the next. */
const FIRST_END = new Date('2026-10-01T10:00:00Z');
const session = (n: number, status: string, outcomeUnderDispute?: string): EnrollmentSessionRow =>
  ({
    id: id(100 + n),
    sequenceNumber: n,
    endsAt: new Date(addDays(FIRST_END, n - 1)),
    status,
    ...(outcomeUnderDispute === undefined ? {} : { outcomeUnderDispute }),
  }) as unknown as EnrollmentSessionRow;

const enrollment = (
  track: ReleaseEnrollment['track'] = 'recitation',
  programme = false,
  status: ReleaseEnrollment['status'] = 'cancelled',
): ReleaseEnrollment => ({
  enrollmentId: ENROLLMENT,
  teacherUserId: TEACHER,
  studentUserId: STUDENT,
  track,
  status,
  sessionCount: 10,
  cancellationReason: null,
  // 006:T027 (rule d; FR-747): a programme's enrollment carries its row, which tells it.
  programme: programme
    ? {
        state: 'closed',
        total_piasters: EGP(10_000),
        payByAt: null,
        closedAt: new Date('2026-11-01T08:00:00Z'),
        payBlockedOpen: false,
      }
    : null,
});

interface Fake {
  readonly reads: CaseAmountReads;
  readonly asked: unknown[][];
}

function fake({
  found = record(),
  track = 'recitation',
  known = true,
  programme = false,
  status = 'cancelled',
  sessions = [
    session(1, 'done'),
    session(2, 'disputed', 'done'),
    session(3, 'teacher_no_show'),
    ...[4, 5, 6, 7, 8, 9, 10].map((n) => session(n, 'cancelled_by_admin')),
    session(11, 'done'),
  ],
  releases = [],
  orders = [
    {
      paymentId: ORDER,
      kind: 'package',
      instalmentMonth: null,
      ...orderInPounds(EGP(10_000), EGP(7_000)),
    },
  ],
  cases = [],
  records = [],
}: {
  readonly found?: CaseRecord | null;
  readonly track?: ReleaseEnrollment['track'];
  readonly known?: boolean;
  /** 006:T027: the enrollment carries a programme row. */
  readonly programme?: boolean;
  /** 006:T084: the enrollment's status now. */
  readonly status?: ReleaseEnrollment['status'];
  readonly sessions?: readonly EnrollmentSessionRow[];
  readonly releases?: readonly ReleaseRow[];
  readonly orders?: readonly CaseOrder[];
  /** 006:T012: the enrollment's compensation cases, moderation's. */
  readonly cases?: readonly EnrollmentCase[];
  /** 006:T012: further cases `caseRecordOf` answers by id. */
  readonly records?: readonly CaseRecord[];
} = {}): Fake {
  const asked: unknown[][] = [];
  return {
    asked,
    reads: {
      caseRecordOf: async (tx, caseId) => {
        asked.push(['case', tx, caseId]);
        return caseId === CASE ? found : (records.find((one) => one.caseId === caseId) ?? null);
      },
      caseOrdersOf: async (tx, enrollmentId) => {
        asked.push(['orders', tx, enrollmentId]);
        return orders;
      },
      casesAmong: async (tx, ids) => {
        asked.push(['cases', tx, ids]);
        return new Map([[ENROLLMENT, cases]]);
      },
      releasesOf: async (tx, ids) => {
        asked.push(['releases', tx, ids]);
        return releases;
      },
      enrollmentsAmong: async (tx, ids) => {
        asked.push(['enrollments', tx, ids]);
        return new Map(known ? [[ENROLLMENT, enrollment(track, programme, status)]] : []);
      },
      sessionsAmong: async (tx, ids) => {
        asked.push(['sessions', tx, ids]);
        return new Map([[ENROLLMENT, sessions]]);
      },
      // Session 11 makes up session 3, the teacher's absence.
      makeupsAmong: async (tx, ids) => {
        asked.push(['makeups', tx, ids]);
        return new Map([[id(111), id(103)]]);
      },
      // B-FA lane x (rule d; Q-a3): no excused release admitted unless a case says so.
      excusedAddOf: async () => ({ cause: 'not_teacher_dropout' as const }),
    },
  };
}

describe('payments.caseAmount’s service', () => {
  it('reads every owner for the case’s enrollment on the call’s transaction, a disputed session by its frozen outcome and a make-up by its original', async () => {
    const { reads, asked } = fake();
    // Sessions 1, 2 (disputed, frozen done) and 11 (making up 3) taken: 7 × 1,000 back, and
    // nothing released on a recitation dropout (006:T027, rule d; SRS DEC-119).
    expect(await caseAmount(TX, CASE, reads)).toEqual({
      amount: {
        cause: 'recitation_dropout',
        refund_piasters: EGP(7_000),
        refund: money('EGP', EGP(7_000)),
        release_piasters: EGP(0),
        refunded_piasters: EGP(0),
        refunded: money('EGP', EGP(0)),
      },
      // 006:T082 (rule d): session 2 is under a dispute.
      awaitsRuling: true,
    });
    expect(asked).toEqual(
      expect.arrayContaining([
        ['case', TX, CASE],
        ['orders', TX, ENROLLMENT],
        ['releases', TX, [ENROLLMENT]],
        ['enrollments', TX, [ENROLLMENT]],
        ['sessions', TX, [ENROLLMENT]],
        ['makeups', TX, [ENROLLMENT]],
      ]),
    );
  });

  it('counts as released on an ijazah dropout only the releases marked done', async () => {
    const release = (milestone: ReleaseRow['milestone'], markedAt: Date | null): ReleaseRow => ({
      id: id(200),
      enrollmentId: ENROLLMENT,
      teacherUserId: TEACHER,
      milestone,
      amount_piasters: EGP(1_750),
      dueAt: new Date('2026-10-10T10:00:00Z'),
      markedAt,
      // 003:T127 (rule d): a release row carries the refund share an end release took off.
      refundTakenOff_piasters: EGP(0),
      topup_piasters: EGP(0),
    });
    const { reads } = fake({
      track: 'ijazah_track',
      releases: [release('ijazah_half', new Date('2026-10-12T10:00:00Z'))],
    });
    expect(await caseAmount(TX, CASE, reads)).toEqual({
      amount: {
        cause: 'ijazah_dropout',
        total_piasters: EGP(10_000),
        total: money('EGP', EGP(10_000)),
        instalmentFee: money('EGP', 0),
        held_piasters: EGP(5_250),
        platformPart_piasters: EGP(3_000),
        released_piasters: EGP(1_750),
        refunded_piasters: EGP(0),
        refunded: money('EGP', EGP(0)),
      },
    });
    const due = fake({ track: 'ijazah_track', releases: [release('ijazah_half', null)] });
    expect(await caseAmount(TX, CASE, due.reads)).toMatchObject({
      amount: { held_piasters: EGP(7_000), released_piasters: EGP(0) },
    });
  });

  it('refuses an unknown case as NOT_FOUND, reading nothing more', async () => {
    const { reads, asked } = fake({ found: null });
    const thrown = await caseAmount(TX, CASE, reads).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(thrown).toBeInstanceOf(DomainError);
    expect((thrown as DomainError).code).toBe('NOT_FOUND');
    expect(asked).toEqual([['case', TX, CASE]]);
  });

  it('answers no amount for a reason outside the map, reading nothing more', async () => {
    // 003:T125 (rule d): `gender_correction` now gives an amount; a reason that never does here.
    const { reads, asked } = fake({ found: record({ reason: 'makeup_refused' }) });
    expect(await caseAmount(TX, CASE, reads)).toEqual({});
    expect(asked).toEqual([['case', TX, CASE]]);
  });

  // 003:T125 (SRS DEC-104, DEC-96): a student's deletion by an administrator opens its own case,
  // `account_deleted`, read past the map as an end by the administration. Run red first.
  it('reads an `account_deleted` case as an end by the administration: 3 taken, refund 7,000 EGP, release 2,100 EGP', async () => {
    const { reads } = fake({ found: record({ reason: 'account_deleted' }) });
    expect(await caseAmount(TX, CASE, reads)).toEqual({
      amount: {
        cause: 'direct_end',
        refund_piasters: EGP(7_000),
        refund: money('EGP', EGP(7_000)),
        release_piasters: EGP(2_100),
        refunded_piasters: EGP(0),
        refunded: money('EGP', EGP(0)),
      },
      // 006:T082 (rule d): session 2 is under a dispute.
      awaitsRuling: true,
    });
  });

  // 006:T082 (SRS DEC-199; PR #188's first review, finding 1).
  describe('the assessment’s fee after a teacher’s dropout', () => {
    const FEE = {
      paymentId: ORDER,
      kind: 'assessment' as const,
      instalmentMonth: null,
      ...orderInPounds(EGP(75), EGP(52.5)),
    };
    const dropout: EnrollmentCase = {
      caseId: id(9),
      reason: 'teacher_ended',
      status: 'dismissed',
      createdAt: new Date('2026-10-20T10:00:00Z'),
    };
    const ask = (
      reason: string,
      assessment: EnrollmentSessionRow,
      extra: Parameters<typeof fake>[0] = {},
    ) =>
      caseAmount(
        TX,
        CASE,
        fake({
          found: record({ reason }),
          programme: true,
          orders: [FEE],
          sessions: [assessment],
          cases: [dropout],
          ...extra,
        }).reads,
      );

    it('the case a ruling opens for it shows the dropout’s amount, 75.00', async () => {
      const { amount, ...rest } = await ask('assessment_refund_request', session(1, 'done'));
      expect(amount).toMatchObject({
        cause: 'recitation_dropout',
        assessmentOnly: true,
        refund_piasters: 7_500,
        release_piasters: 0,
      });
      expect(rest).toEqual({});
    });

    it('no amount on a request closed for want of an offer, no close behind it', async () => {
      const other = { ...dropout, reason: 'no_free_makeup_time' as const };
      for (const cases of [[], [other]]) {
        expect(await ask('assessment_refund_request', session(1, 'done'), { cases })).toEqual({});
      }
    });

    // PR #188's fourth review, Minor 2: opened at the first ruling of two, it said nothing of the second.
    it('there, a dispute still open is said while the case is open, and only on the case for the fee', async () => {
      const disputed = session(1, 'disputed', 'both_no_show');
      const waits = (status: CaseRecord['status'], reason: CaseRecord['reason']) =>
        caseAmount(
          TX,
          CASE,
          fake({ found: record({ reason, status }), sessions: [disputed] }).reads,
        );
      expect(await waits('open', 'assessment_refund_request')).toEqual({ awaitsRuling: true });
      expect(await waits('resolved', 'assessment_refund_request')).toEqual({});
      expect(await waits('open', 'admin_opened_for_student')).toEqual({});
    });

    // PR #189's first review, Minor 2: an outcome in the review queue is as undecided as a disputed one.
    it.each(['provider_outage', 'under_threshold'] as const)(
      'there, the assessment in the review queue as %s is said too, beside a dispute of its make-up',
      async (status) => {
        const found = record({ reason: 'assessment_refund_request', status: 'open' });
        const waits = (...sessions: EnrollmentSessionRow[]) =>
          caseAmount(TX, CASE, fake({ found, sessions }).reads);
        expect(await waits(session(1, status))).toEqual({ awaitsReview: true });
        expect(await waits(session(1, status), session(2, 'disputed', 'student_no_show'))).toEqual({
          awaitsRuling: true,
          awaitsReview: true,
        });
      },
    );

    it.each(['provider_outage', 'under_threshold'] as const)(
      'a session in the review queue as %s is said beside the amount, until it is settled',
      async (status) => {
        const answer = await ask('teacher_ended', session(1, status));
        expect(answer.amount).toBeDefined();
        expect(answer).toMatchObject({ awaitsReview: true });
        expect(answer).not.toHaveProperty('awaitsRuling');
        expect(await ask('teacher_ended', session(1, 'both_no_show'))).not.toHaveProperty(
          'awaitsReview',
        );
        expect(
          await ask('teacher_ended', session(1, status), { track: 'ijazah_track' }),
        ).not.toHaveProperty('awaitsReview');
      },
    );

    it('while the assessment is under a dispute the case says so beside its 0', async () => {
      const disputed = session(1, 'disputed', 'student_no_show');
      const { amount, awaitsRuling } = await ask('teacher_ended', disputed);
      expect(amount).toMatchObject({ refund_piasters: 0 });
      expect(awaitsRuling).toBe(true);
      expect(await ask('teacher_ended', session(1, 'student_no_show'))).not.toHaveProperty(
        'awaitsRuling',
      );
    });

    it('nothing of the kind on the ijazah track, where the whole goes back whatever the ruling', async () => {
      const disputed = session(1, 'disputed', 'student_no_show');
      const answer = await ask('teacher_ended', disputed, { track: 'ijazah_track' });
      expect(answer.amount?.cause).toBe('ijazah_dropout');
      expect(answer).not.toHaveProperty('awaitsRuling');
    });
  });

  // 006:T084 (SRS DEC-203): 10,000 EGP for 10 sessions; the end's own case is closed.
  describe('what a ruling added after the case of the end was closed', () => {
    const past = (reason: string, status = 'resolved', n = 9): EnrollmentCase =>
      ({
        caseId: id(n),
        reason,
        status,
        createdAt: new Date('2026-10-20T10:00:00Z'),
      }) as EnrollmentCase;
    const refunded = (pounds: number) => [
      {
        paymentId: ORDER,
        kind: 'package' as const,
        instalmentMonth: null,
        ...orderInPounds(EGP(10_000), EGP(7_000), EGP(pounds)),
      },
    ];
    // Sessions 1 and 2 were taken, 8 of 10 were not: 8,000 is due back.
    const taken = [
      session(1, 'done'),
      session(2, 'student_no_show'),
      ...[3, 4, 5, 6, 7, 8, 9, 10].map((n) => session(n, 'cancelled_by_admin')),
    ];
    const left = (options: Parameters<typeof fake>[0]) =>
      refundLeftByEndOf(TX, ENROLLMENT, fake({ sessions: taken, ...options }).reads);

    it.each(['teacher_ended', 'admin_ended', 'account_deleted', 'student_complaint_ended'])(
      'after %s, 7,000 of the 8,000 due was refunded: it is left; the whole refunded, nothing is',
      async (reason) => {
        const cases = [past(reason)];
        expect(await left({ cases, orders: refunded(7_000) })).toBe(true);
        expect(await left({ cases, orders: refunded(8_000) })).toBe(false);
      },
    );

    it.each(['teacher_ended', 'admin_ended', 'assessment_refund_request', 'ruling_after_close'])(
      'an open %s case shows it already, and nothing is left to ask',
      async (reason) => {
        const cases = [past(reason, 'open', 8), past('teacher_ended')];
        expect(await left({ cases })).toBe(false);
      },
    );

    // DEC-91: session 3 was owed before the close (1,000), the other 7 are the administrator's decision.
    it('on the student’s ban what was refunded may be the decision, so only the whole ends it', async () => {
      const cases = [past('student_banned')];
      const owed = [...taken.slice(0, 2), session(3, 'both_no_show'), ...taken.slice(3)];
      expect(await left({ cases, sessions: owed })).toBe(true);
      expect(await left({ cases, sessions: owed, orders: refunded(3_000) })).toBe(true);
      expect(await left({ cases, sessions: owed, orders: refunded(8_000) })).toBe(false);
      expect(await left({ cases })).toBe(false);
    });

    it('an open case of another matter shows none of it', async () => {
      const cases = [past('admin_opened_for_student', 'open', 8), past('teacher_ended')];
      expect(await left({ cases })).toBe(true);
    });

    it('nothing with no end behind it, nor on an enrollment restored since', async () => {
      expect(await left({ cases: [] })).toBe(false);
      expect(await left({ cases: [past('admin_opened_for_student')] })).toBe(false);
      const cases = [past('absence_termination', 'dismissed')];
      expect(await left({ cases })).toBe(true);
      expect(await left({ cases, status: 'confirmed' })).toBe(false);
      expect(await left({ cases, status: 'completed' })).toBe(false);
    });

    it('nothing on the ijazah track’s dropout, whose case showed the whole (DEC-85)', async () => {
      const cases = [past('teacher_ended')];
      expect(await left({ cases, track: 'ijazah_track' })).toBe(false);
      expect(await left({ cases: [past('admin_ended')], track: 'ijazah_track' })).toBe(true);
    });

    it('nor where only the assessment was paid: its own case asks for that', async () => {
      const orders = [{ ...refunded(0)[0]!, kind: 'assessment' as const }];
      const sessions = [session(1, 'done')];
      const cases = [past('teacher_ended')];
      expect(await left({ cases, orders, sessions, programme: true })).toBe(false);
    });

    it('its case shows the end’s amount as it is now', async () => {
      const { amount } = await caseAmount(
        TX,
        CASE,
        fake({
          found: record({ reason: 'ruling_after_close' }),
          sessions: taken,
          orders: refunded(7_000),
          cases: [past('ruling_after_close', 'open', 1), past('teacher_ended')],
        }).reads,
      );
      expect(amount).toMatchObject({
        cause: 'recitation_dropout',
        refund_piasters: EGP(8_000),
        refunded_piasters: EGP(7_000),
      });
    });
  });

  it('answers no amount for an enrollment no read returns', async () => {
    expect(await caseAmount(TX, CASE, fake({ known: false }).reads)).toEqual({});
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T012 (R-512, FR-729): a programme's case. The example: an offer of 40 × 250 EGP, the fee 500,
// the share 70 %; months 1 and 2 paid (1,000 EGP each), or the rest in full (9,500 EGP).

const programmeOrder = (
  n: number,
  kind: CaseOrder['kind'],
  paid: number,
  share: number,
  instalmentMonth: number | null = null,
): CaseOrder => ({
  paymentId: id(600 + n),
  kind,
  instalmentMonth,
  ...orderInPounds(piasters(paid), piasters(share)),
});
const ASSESSMENT = programmeOrder(0, 'assessment', 50_000, 35_000);
const REST_IN_FULL = programmeOrder(1, 'rest_in_full', 950_000, 665_000);
const SUSPENSION_CASE = id(20);

/** Session `n`, its month when it is an offer session (k + 1 in month ⌈k ÷ 4⌉ for the first 8). */
const programmeSession = (n: number, status: string): EnrollmentSessionRow =>
  ({
    ...session(n, status),
    ...(n === 1 ? {} : { programmeMonth: n <= 5 ? 1 : 2 }),
  }) as unknown as EnrollmentSessionRow;

describe('payments.caseAmount’s service on a programme (006:T012)', () => {
  it('hands the rules each session’s programme month: by months, refund 3 × 250 EGP and release 350 + 5 × 175 EGP', async () => {
    const { reads } = fake({
      found: record({ reason: 'student_complaint_ended' }),
      track: 'ijazah_track',
      programme: true,
      orders: [
        ASSESSMENT,
        programmeOrder(2, 'instalment', 100_000, 70_000, 1),
        programmeOrder(3, 'instalment', 100_000, 70_000, 2),
      ],
      sessions: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) =>
        programmeSession(n, n <= 6 ? 'done' : 'cancelled_by_admin'),
      ),
    });
    expect(await caseAmount(TX, CASE, reads)).toEqual({
      amount: {
        cause: 'student_complaint_close',
        refund_piasters: piasters(75_000),
        refund: money('EGP', piasters(75_000)),
        release_piasters: piasters(122_500),
        refunded_piasters: piasters(0),
        refunded: money('EGP', piasters(0)),
      },
    });
  });

  it('006:T027 red first: hands the rules the programme row: a free assessment’s programme, no assessment order, session 1 worth nothing (FR-747)', async () => {
    const { reads } = fake({
      found: record({ reason: 'student_complaint_ended' }),
      track: 'ijazah_track',
      programme: true,
      orders: [
        programmeOrder(2, 'instalment', 100_000, 70_000, 1),
        programmeOrder(3, 'instalment', 100_000, 70_000, 2),
      ],
      sessions: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) =>
        programmeSession(n, n <= 6 ? 'done' : 'cancelled_by_admin'),
      ),
    });
    expect(await caseAmount(TX, CASE, reads)).toEqual({
      amount: {
        cause: 'student_complaint_close',
        refund_piasters: piasters(75_000),
        refund: money('EGP', piasters(75_000)),
        release_piasters: piasters(87_500),
        refunded_piasters: piasters(0),
        refunded: money('EGP', piasters(0)),
      },
    });
  });

  const suspended = (notes: string, reason = 'teacher_suspended') =>
    fake({
      found: record({ reason: 'admin_ended' }),
      track: 'ijazah_track',
      programme: true,
      orders: [ASSESSMENT, REST_IN_FULL],
      cases: [
        { caseId: CASE, reason: 'admin_ended', status: 'open', createdAt: new Date('2026-10-20') },
        {
          caseId: SUSPENSION_CASE,
          reason,
          status: 'resolved',
          createdAt: new Date('2026-10-10'),
        },
      ],
      records: [
        record({
          caseId: SUSPENSION_CASE,
          reason,
          status: 'resolved',
          resolution: 'compensation_ordered',
          resolutionNotes: notes,
        }),
      ],
    });

  it('an administrator’s end that covered the programme’s teacher_suspended case shows the whole of every order (DEC-85)', async () => {
    const { reads, asked } = suspended('ended_meanwhile');
    expect(await caseAmount(TX, CASE, reads)).toEqual({
      amount: {
        cause: 'ijazah_dropout',
        total_piasters: piasters(1_000_000),
        total: money('EGP', piasters(1_000_000)),
        instalmentFee: money('EGP', 0),
        held_piasters: piasters(700_000),
        platformPart_piasters: piasters(300_000),
        released_piasters: piasters(0),
        refunded_piasters: piasters(0),
        refunded: money('EGP', piasters(0)),
      },
    });
    expect(asked).toEqual(
      expect.arrayContaining([
        ['cases', TX, [ENROLLMENT]],
        ['case', TX, SUSPENSION_CASE],
      ]),
    );
  });

  // 003:T125 (SRS DEC-104; an approved rewrite of T012's placeholders): outside the dropout set, the
  // end is the student's stop.
  it('an administrator’s end after the teacher’s reinstatement closed the suspension is the student’s stop (T125)', async () => {
    expect(await caseAmount(TX, CASE, suspended('reinstated').reads)).toMatchObject({
      amount: { cause: 'direct_end' },
    });
  });

  it('an administrator’s direct end of a programme never suspended is the student’s stop (T125)', async () => {
    const { reads } = fake({
      found: record({ reason: 'admin_ended' }),
      track: 'ijazah_track',
      programme: true,
      orders: [ASSESSMENT, REST_IN_FULL],
    });
    expect(await caseAmount(TX, CASE, reads)).toMatchObject({ amount: { cause: 'direct_end' } });
  });
});

// B-FA lane x (T032's panel; Q-a3, the owner's «موافق», 2026-12-01): a recitation close that admits an
// excused release shows its cap, `payouts.addExcused`'s own admission (`excusedAddOf`) read through
// `excusedAddOf`; absent where the add would be refused, and never read on the ijazah track. Written
// before the field, run red first.
describe('payments.caseAmount’s excusable cap (B-FA lane x, Q-a3)', () => {
  const withAdmission = (
    admission: unknown,
    track: ReleaseEnrollment['track'] = 'recitation',
    reason = 'teacher_ended',
  ) => {
    const asked: string[] = [];
    const { reads } = fake({ track, found: record({ reason }) });
    return {
      asked,
      reads: {
        ...reads,
        excusedAddOf: async (_tx: Transaction, enrollmentId: string) => {
          asked.push(enrollmentId);
          return admission;
        },
      } as CaseAmountReads,
    };
  };

  it('shows the cap where an excused release may be added (385.00, 006:T035’s example)', async () => {
    const { reads } = withAdmission({ cause: 'capped', cap_piasters: piasters(38_500) });
    expect((await caseAmount(TX, CASE, reads)).amount).toMatchObject({
      cause: 'recitation_dropout',
      excusableCap_piasters: 38_500,
    });
  });

  it('shows none while an excused release is live', async () => {
    const { reads } = withAdmission({ cause: 'excused_live' });
    expect((await caseAmount(TX, CASE, reads)).amount).not.toHaveProperty('excusableCap_piasters');
  });

  it('shows none at a cap of nothing (no amount above zero is admitted)', async () => {
    const { reads } = withAdmission({ cause: 'capped', cap_piasters: piasters(0) });
    expect((await caseAmount(TX, CASE, reads)).amount).not.toHaveProperty('excusableCap_piasters');
  });

  // B-FA lane r2 (the review session's Q-a6 (a), under the owner's Q-a3 approval, 2026-12-01): the
  // same answer says an excused release is live, so the panel shows it instead of an add. Red first.
  it('says excusedLive, with no cap, while an excused release is live', async () => {
    const { reads } = withAdmission({ cause: 'excused_live' });
    const { amount } = await caseAmount(TX, CASE, reads);
    expect(amount).toMatchObject({ cause: 'recitation_dropout', excusedLive: true });
    expect(amount).not.toHaveProperty('excusableCap_piasters');
  });

  it('says neither at a cap of nothing, nor on a close with no add yet beside its cap', async () => {
    const nothing = (
      await caseAmount(
        TX,
        CASE,
        withAdmission({ cause: 'capped', cap_piasters: piasters(0) }).reads,
      )
    ).amount;
    expect(nothing).not.toHaveProperty('excusedLive');
    expect(nothing).not.toHaveProperty('excusableCap_piasters');
    const open = (
      await caseAmount(
        TX,
        CASE,
        withAdmission({ cause: 'capped', cap_piasters: piasters(38_500) }).reads,
      )
    ).amount;
    expect(open).not.toHaveProperty('excusedLive');
    expect(open).toMatchObject({ excusableCap_piasters: 38_500 });
  });

  it('says neither on the ijazah track, an end by the administration included', async () => {
    for (const reason of ['teacher_ended', 'account_deleted']) {
      const { reads } = withAdmission({ cause: 'excused_live' }, 'ijazah_track', reason);
      expect((await caseAmount(TX, CASE, reads)).amount, reason).not.toHaveProperty('excusedLive');
    }
  });

  it('never reads it on the ijazah track, an end by the administration included', async () => {
    for (const reason of ['teacher_ended', 'account_deleted']) {
      const { reads, asked } = withAdmission(
        { cause: 'capped', cap_piasters: piasters(38_500) },
        'ijazah_track',
        reason,
      );
      expect((await caseAmount(TX, CASE, reads)).amount, reason).not.toHaveProperty(
        'excusableCap_piasters',
      );
      expect(asked, reason).toEqual([]);
    }
  });
});

describe('006:T063 payments.caseAmount where an order’s pounds are not known (FR-813)', () => {
  const waiting: CaseOrder = {
    ...orderInPounds(piasters(0), piasters(0)),
    paymentId: ORDER,
    kind: 'package',
    instalmentMonth: null,
    charged: money('SAR', 7_600),
    instalmentFee: money('SAR', 120),
    refunded: money('SAR', 0),
    paid_piasters: null,
    share_piasters: null,
  };

  it('answers what the student is owed in riyals, and marks the pounds as awaited', async () => {
    const { reads } = fake({ orders: [waiting] });
    const { amount } = await caseAmount(TX, CASE, reads);
    expect(amount).toMatchObject({
      refund: money('SAR', 5_236),
      refund_piasters: 0,
      egpAwaited: true,
    });
    expect((await caseAmount(TX, CASE, fake().reads)).amount).not.toHaveProperty('egpAwaited');
  });
});
