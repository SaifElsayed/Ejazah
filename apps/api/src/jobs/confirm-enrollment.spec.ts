// T039 (R-215, FR-361, FR-362, FR-375, FR-PAYG-19; ARCHITECTURE §8.1): the `confirm-enrollment`
// job's decisions, over recorded steps. Which branch a paid order takes, in R-215's order: an order
// that is not `paid` (a `refunded` one) or that a compensation case already covers is ignored (the
// note under T035); an enrollment whose `confirmed` event names another order gets one
// `duplicate_payment` case and nothing else (FR-375), while a replay of the confirming order does
// nothing; an order no case covers, on an enrollment whose cases were all closed before it was
// paid, gets one `duplicate_payment` case (T082, FR-PAYG-19 as amended 2026-11-04); one R-219
// cancelled takes the refusal at once (`party_restricted`); an active hold is converted and the
// enrollment confirmed
// with its sessions, no party checked; a late one checks the parties (`party_restricted` when they
// may not book), then re-holds and confirms; the database's four named refusals are refused in a
// new transaction (`slot_unavailable`), anything else rethrown. The same steps over the real tables
// are `tests/db-integrity/confirm-enrollment.spec.ts`. T027 of specs/004-sessions (FR-466, H3; the
// note under T027, Q2 (a)): the late branch reads the reservations of both parties, under the locks
// it already holds, over the sessions generation would write, and takes the refusal branch
// (`slot_unavailable`, a case) when one would overlap, re-holding nothing; the branch converting a
// still-active hold reads none. Over the real tables: `tests/db-integrity/remedy-reservations.spec.ts`.
import { addDays } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { LockedEnrollment } from '../modules/booking/index.js';
import type { CaseInstants } from '../modules/moderation/index.js';
import type { Transaction } from '../platform/db/prisma.repository.js';
import { publisherOn } from '../platform/live/live-publisher.js';
import { DomainError } from '../platform/errors/domain-error.js';
import type { SettingsReader } from '../platform/settings/settings-reader.js';
import {
  CONFIRM_ENROLLMENT,
  type ConfirmationSteps,
  confirmEnrollment,
  createZeroOrders,
} from './confirm-enrollment.js';
import { runOnceAndTwice } from './double-run.js';

const NOW = new Date('2026-11-03T08:00:00Z');
const PAYMENT = '019a4a00-0000-7000-8000-000000000001';
const OTHER_PAYMENT = '019a4a00-0000-7000-8000-000000000002';
const ENROLLMENT = '019a4a00-0000-7000-8000-000000000003';
const STUDENT = '019a4a00-0000-7000-8000-000000000004';
const TEACHER = '019a4a00-0000-7000-8000-000000000005';
const SLOT = '019a4a00-0000-7000-8000-000000000006';
const HOLD = '019a4a00-0000-7000-8000-000000000007';
/** 006:T039: a second weekly time of the enrollment, Sunday 18:00. */
const SUNDAY_SLOT = '019a4a00-0000-7000-8000-000000000008';
/** 006:T039: the enrollment's one time when the world names none, Thursday 09:00 (as before T039). */
const THURSDAY = { slotId: SLOT, dayOfWeek: 4, startTimeLocal: '09:00:00' };
const SUNDAY = { slotId: SUNDAY_SLOT, dayOfWeek: 0, startTimeLocal: '18:00:00' };
const PAID_AT = new Date('2026-11-03T07:59:00Z');

const SETTINGS: Record<string, number> = {
  slot_hold_ttl_minutes: 10,
  slot_hold_grace_minutes: 5,
  first_session_lead_hours: 24,
  slot_release_buffer_weeks: 0,
};

const settings: SettingsReader = {
  read: async (key, schema) => schema.parse(SETTINGS[key]),
};

interface World {
  /** The order as the payments module reads it under the lock. */
  status: 'paid' | 'refunded' | 'created';
  paidRecordedAt: Date | null;
  /** The enrollment's compensation cases as moderation folds them; null when it has none. */
  cases: CaseInstants | null;
  enrollment: Partial<LockedEnrollment>;
  bookable: boolean;
  /** No order has the payment's id. */
  orderMissing?: boolean;
  /** Thrown by the step named, once, in the first transaction. */
  failAt?: { step: 'rehold' | 'generate' | 'confirm'; error: Error };
  /** The times open remedies reserve for the parties (T027). */
  reserved?: readonly { startsAt: Date; endsAt: Date }[];
  /** 006:T005: the order's kind; `package` when not named. */
  kind?: 'package' | 'assessment' | 'rest_in_full' | 'instalment';
  /** 006:T006: an instalment's month, and the order's marker when already set (V-3). */
  instalmentMonth?: number;
  confirmedAt?: Date;
  /** 006:T006: the enrollment's other programme orders the confirm step already processed. */
  processed?: readonly { kind: 'rest_in_full' | 'instalment'; instalmentMonth: number | null }[];
  /** 006:T006: an open suspension case of the enrollment. */
  suspension?: 'teacher_suspended' | 'student_suspended';
  /** 003:T144: the two parties' declared genders differ. */
  gendersDiffer?: boolean;
  /** 006:T006: the enrollment's sessions, by number and end. */
  sessions?: readonly { sequenceNumber: number; endsAt: Date }[];
  /** 006:T024: the order's two rates; 70 and 25 when not named. */
  shareRate?: number | null;
  halfRate?: number | null;
  /**
   * 006:T027 (Q-m1 (a)): `teacher_share_percent` in force at the confirm step, 70 when not named;
   * null when the store holds none.
   */
  shareSetting?: number | null;
  /**
   * 006:T039 (ADR 0028 D1): the enrollment's current weekly times, in the student's order; THURSDAY
   * alone when not named. `window`: the reservations' window generation would cover, when named.
   */
  times?: readonly { slotId: string; dayOfWeek: number; startTimeLocal: string }[];
  window?: { from: Date; to: Date };
}

interface Recorded {
  readonly calls: string[];
  /** 006:T009 (Q-C1 (a)): the programme's payment each attempt wrote, as `<plan> <months paid>`. */
  readonly programmePaid: string[];
  /** 006:T016: the log each `recordProgrammePaid` was handed (the job's own, for its lines). */
  readonly paidLogs: unknown[];
  readonly transactions: number;
  /** 005:T016: the work each attempt queued on its own after-commit list, as it was sent. */
  readonly sent: string[];
  /** 006:T024: the rates each programme was started with. */
  readonly starts: unknown[];
  /** 006:T027: the settings the job read, by key, in order. */
  readonly settingReads: string[];
}

function locked(overrides: Partial<LockedEnrollment>): LockedEnrollment {
  return {
    id: ENROLLMENT,
    studentUserId: STUDENT,
    teacherUserId: TEACHER,
    slotId: SLOT,
    status: 'pending_payment',
    cancellationReason: null,
    snapshotSessionCount: 4,
    snapshotDurationMinutes: 60,
    snapshotSlotTimezone: 'Africa/Cairo',
    activeHoldId: HOLD,
    confirmingPaymentId: null,
    confirmed: false,
    cancelledByTermination: false,
    // 006:T006 (rule d): no programme unless the world names one.
    programmeState: null,
    // 006:T009 (rule d): no programme, no pay_by.
    ...overrides,
  };
}

function harness(world: World) {
  const calls: string[] = [];
  const sent: string[] = [];
  const programmePaid: string[] = [];
  const paidLogs: unknown[] = [];
  const starts: unknown[] = [];
  const settingReads: string[] = [];
  const logged: [object, string][] = [];
  let transactions = 0;
  let failed = false;
  const tx = {} as Transaction;
  const failing = (step: 'rehold' | 'generate' | 'confirm') => {
    if (world.failAt?.step === step && !failed) {
      failed = true;
      throw world.failAt.error;
    }
  };
  const steps: ConfirmationSteps = {
    orderEnrollmentOf: async (_tx, paymentId) => {
      calls.push(`order ${paymentId === PAYMENT ? 'this' : 'other'}`);
      return world.orderMissing === true ? null : ENROLLMENT;
    },
    partiesOf: async () => ({
      id: ENROLLMENT,
      studentUserId: STUDENT,
      teacherUserId: TEACHER,
      slotId: SLOT,
    }),
    lock: async () => {
      calls.push('lock');
      return locked(world.enrollment);
    },
    paidOrderOf: async () => ({ status: world.status, paidRecordedAt: world.paidRecordedAt }),
    // 006:T005: the order's kind, read under the locks with its status.
    orderTermsOf: async (_tx, paymentId) => {
      expect(paymentId).toBe(PAYMENT);
      return {
        kind: world.kind ?? 'package',
        instalmentMonth: world.instalmentMonth ?? null,
        confirmedAt: world.confirmedAt ?? null,
        teacherShareRatePercent: world.shareRate === undefined ? 70 : world.shareRate,
        halfReleaseRatePercent: world.halfRate === undefined ? 25 : world.halfRate,
      };
    },
    // 006:T006: the per-order marker, the processed programme orders, a suspension, the sessions.
    // 006:T009 (Q-C1 (a)): the programme's payment, through booking's entry.
    recordProgrammePaid: async (_tx, enrollmentId, payment, log) => {
      expect(enrollmentId).toBe(ENROLLMENT);
      paidLogs.push(log);
      programmePaid.push(`${payment.plan} ${String(payment.monthsPaid)}`);
    },
    // 006:T009, PR #156 r2 Follow-up 1: no instant of the job's; the marker reads the database's.
    // 006:T035 (B-FA lane k, rule d; FR-765): the database's clock under the locks, NOW here.
    clock: async () => NOW,
    markConfirmed: async (...args: unknown[]) => {
      expect(args.slice(1)).toEqual([PAYMENT]);
      calls.push('mark confirmed');
    },
    programmeOrdersOf: async (_tx, enrollmentId) => {
      expect(enrollmentId).toBe(ENROLLMENT);
      return world.processed ?? [];
    },
    openCaseOf: async (_tx, enrollmentId, reason) => {
      expect(enrollmentId).toBe(ENROLLMENT);
      return world.suspension === reason ? 'open-case' : null;
    },
    gendersDiffer: async (_tx, { studentUserId, teacherUserId }) => {
      expect([studentUserId, teacherUserId]).toEqual([STUDENT, TEACHER]);
      return world.gendersDiffer ?? false;
    },
    sessionsOf: async (_tx, enrollmentId) => {
      expect(enrollmentId).toBe(ENROLLMENT);
      return world.sessions ?? [];
    },
    startProgramme: async (_tx, enrollmentId, rates) => {
      expect(enrollmentId).toBe(ENROLLMENT);
      starts.push(rates);
      calls.push('programme awaiting_offer');
    },
    casesOf: async (_tx, enrollmentId) => {
      expect(enrollmentId).toBe(ENROLLMENT);
      return world.cases;
    },
    openCase: async (_tx, enrollmentId, reason) => {
      calls.push(`case ${reason}`);
      expect(enrollmentId).toBe(ENROLLMENT);
    },
    confirm: async (_tx, { enrollmentId, paymentId, at }) => {
      failing('confirm');
      expect([enrollmentId, paymentId, at]).toEqual([ENROLLMENT, PAYMENT, NOW]);
      const converted = world.enrollment.activeHoldId !== null || calls.includes('rehold');
      calls.push(converted ? 'confirm' : 'confirm: no hold');
      // 005:T016: booking's writer queues the push on the attempt's own list, as the real one does.
      if (converted) publisherOn(_tx)?.afterCommitDo?.(() => void sent.push('payment_confirmed'));
      return converted ? 'confirmed' : 'no_active_hold';
    },
    bookablePair: async (_tx, student, teacher) => {
      calls.push('pair');
      expect([student, teacher]).toEqual([STUDENT, TEACHER]);
      return world.bookable;
    },
    // 006:T039: the enrollment's current weekly times (booking's reader).
    timesOf: async (_tx, enrollmentId) => {
      expect(enrollmentId).toBe(ENROLLMENT);
      return (world.times ?? [THURSDAY]).map(({ slotId }) => slotId);
    },
    rehold: async (_tx, enrollment, terms) => {
      failing('rehold');
      expect(enrollment).toEqual({
        id: ENROLLMENT,
        slotId: SLOT,
        slotIds: (world.times ?? [THURSDAY]).map(({ slotId }) => slotId),
        studentUserId: STUDENT,
      });
      expect([terms.now, terms.ttlMinutes, terms.graceMinutes]).toEqual([NOW, 10, 5]);
      calls.push('rehold');
    },
    refuse: async (_tx, enrollment, refusal, at) => {
      expect([enrollment.id, at]).toEqual([ENROLLMENT, NOW]);
      calls.push(`refuse ${refusal}`);
      publisherOn(_tx)?.afterCommitDo?.(() => void sent.push(`refused ${refusal}`));
    },
    slotOf: async (_tx, slotId) => {
      const time = (world.times ?? [THURSDAY]).find((one) => one.slotId === slotId);
      expect(time).toBeDefined();
      return { dayOfWeek: time?.dayOfWeek ?? -1, startTimeLocal: time?.startTimeLocal ?? '' };
    },
    reservedTimesOf: async (_tx, userIds, window) => {
      calls.push('reserved');
      expect([...userIds].sort()).toEqual([STUDENT, TEACHER].sort());
      // The four Thursdays generation would write from NOW with a lead of 24 hours; 006:T005: an
      // assessment's one Thursday, for its 30 minutes.
      expect(window).toEqual(
        world.window ??
          (world.kind === 'assessment'
            ? { from: new Date('2026-11-05T07:00:00Z'), to: new Date('2026-11-05T07:30:00Z') }
            : { from: new Date('2026-11-05T07:00:00Z'), to: new Date('2026-11-26T08:00:00Z') }),
      );
      return (world.reserved ?? []).map((time) => ({ remedyId: 'r', sessionId: 's', ...time }));
    },
    generate: async (_tx, enrollment, confirmedAt, leadHours, plan) => {
      failing('generate');
      expect(enrollment).toEqual({
        id: ENROLLMENT,
        teacherUserId: TEACHER,
        studentUserId: STUDENT,
        snapshotSessionCount: world.enrollment.snapshotSessionCount ?? 4,
        snapshotDurationMinutes: world.enrollment.snapshotDurationMinutes ?? 60,
        snapshotSlotTimezone: 'Africa/Cairo',
        slot: { dayOfWeek: 4, startTimeLocal: '09:00:00' },
        // 006:T039 (ADR 0028 D4): every current weekly time, the first one also `slot`.
        slots: (world.times ?? [THURSDAY]).map(({ dayOfWeek, startTimeLocal }) => ({
          dayOfWeek,
          startTimeLocal,
        })),
      });
      if (plan === undefined || plan.months === undefined) {
        expect([confirmedAt, leadHours]).toEqual([NOW, 24]);
      }
      calls.push(
        plan === undefined
          ? 'generate'
          : `generate ${String(plan.count)} from ${String(plan.firstSequenceNumber)}${
              plan.months === undefined ? '' : ` months ${plan.months.join(',')}`
            } after ${confirmedAt.toISOString()} lead ${String(leadHours)}`,
      );
    },
  };
  const options: Parameters<typeof confirmEnrollment>[0] = {
    database: {
      $transaction: (async (work: (tx: Transaction) => Promise<unknown>) => {
        transactions += 1;
        calls.push('begin');
        return work(tx);
      }) as never,
    },
    settings: {
      read: (key, schema) => {
        settingReads.push(key);
        if (key !== 'teacher_share_percent') return settings.read(key, schema);
        const share = world.shareSetting === undefined ? 70 : world.shareSetting;
        return share === null
          ? Promise.reject(new Error('Setting "teacher_share_percent" is missing'))
          : Promise.resolve(schema.parse(share));
      },
    },
    // 005:T016: the steps are stand-ins here; the port reaches booking's writer in the real steps.
    notices: { record: () => Promise.reject(new Error('the stand-in steps record no push')) },
    steps,
    clock: () => NOW,
    enrollments: { enrollmentFor: async () => null },
    log: {
      // Two arguments only, as the job writes them: its fields and its message.
      info: ((fields: object, message: string) => void logged.push([fields, message])) as never,
    },
  };
  const job = confirmEnrollment(options);
  return {
    job,
    /** 006:T061: the checkout's own transaction over the job's step, for an order of 0. */
    settleZero: async () => {
      const step = await createZeroOrders({ ...options, address: 'https://api.example' }).prepare();
      await step.lock(tx, ENROLLMENT);
      await step.settle(tx, PAYMENT);
    },
    recorded: (): Recorded => ({
      calls: [...calls],
      programmePaid: [...programmePaid],
      paidLogs: [...paidLogs],
      transactions,
      sent: [...sent],
      starts: [...starts],
      settingReads: [...settingReads],
    }),
    logged,
  };
}

const paid = (overrides: Partial<World> = {}): World => ({
  status: 'paid',
  paidRecordedAt: PAID_AT,
  cases: null,
  enrollment: {},
  bookable: true,
  ...overrides,
});

async function run(world: World): Promise<Recorded> {
  const { job, recorded } = harness(world);
  await job.handle({ paymentId: PAYMENT });
  return recorded();
}

/** The database's refusal as `@prisma/adapter-pg` reports it (T006). */
function refusedBy(code: '23505' | '23P01', constraint: string): Error {
  return Object.assign(new Error('refused'), {
    name: 'DriverAdapterError',
    cause: {
      originalCode: code,
      originalMessage: `violates constraint "${constraint}"`,
      constraint: code === '23505' ? { index: constraint } : undefined,
    },
  });
}

const PREAMBLE = ['begin', 'order this', 'lock'];

describe('confirm-enrollment: the job', () => {
  it('is named as its file and takes the payment id alone (R-SEC-2)', async () => {
    const { job } = harness(paid());
    expect([job.name, job.schedule]).toEqual([CONFIRM_ENROLLMENT, undefined]);
    expect(CONFIRM_ENROLLMENT).toBe('confirm-enrollment');
    await expect(job.handle({ paymentId: 'not-an-id' })).rejects.toThrow();
  });
});

describe('confirm-enrollment: with the hold active (FR-361)', () => {
  it('converts the hold, confirms and generates in one transaction, checking no party', async () => {
    expect((await run(paid())).calls).toEqual([...PREAMBLE, 'confirm', 'generate']);
  });

  it('confirms an enrollment kept awaiting payment whose hold is still active', async () => {
    const recorded = await run(paid({ enrollment: { status: 'pending_payment' } }));
    expect(recorded.transactions).toBe(1);
  });
});

describe('confirm-enrollment: an assessment (006:T005; FR-701, R-504)', () => {
  /** The assessment's snapshot: one session of 30 minutes. */
  const assessment = { snapshotSessionCount: 1, snapshotDurationMinutes: 30 };

  it('confirms the hold, generates session 1 only and writes the programme awaiting its offer', async () => {
    expect((await run(paid({ kind: 'assessment', enrollment: assessment }))).calls).toEqual([
      ...PREAMBLE,
      'confirm',
      'generate 1 from 1 after 2026-11-03T08:00:00.000Z lead 24',
      'programme awaiting_offer',
      'mark confirmed',
    ]);
  });

  // 006:T024 (B-FA; the owner's Q-d1 of 2026-12-01): the programme is started with the assessment
  // order's rates, its share as both the package's and the assessment's; an order with no share rate
  // stops the job, nothing written (no rate is defaulted).
  // 006:T027 (SRS DEC-117; the owner's Q-m1 (a), 2026-12-01): the programme's share is
  // `teacher_share_percent` in force at the confirm step; its assessment percent the order's rate
  // (created at `assessment_teacher_share_percent`); its half the order's.
  it('starts the programme at today’s defaults with 70, 70 and the half 25', async () => {
    expect((await run(paid({ kind: 'assessment', enrollment: assessment }))).starts).toEqual([
      { teacherSharePercent: 70, assessmentTeacherPercent: 70, halfReleasePercent: 25 },
    ]);
  });

  it('006:T027 red first: starts the programme with the share in force (70) and the order’s assessment percent (60) (Q-m1 (a))', async () => {
    const sixty = await run(paid({ kind: 'assessment', enrollment: assessment, shareRate: 60 }));
    expect(sixty.starts).toEqual([
      { teacherSharePercent: 70, assessmentTeacherPercent: 60, halfReleasePercent: 25 },
    ]);
    expect(sixty.settingReads).toContain('teacher_share_percent');
    const recitation = paid({
      kind: 'assessment',
      enrollment: assessment,
      shareRate: 60,
      halfRate: null,
      shareSetting: 65,
    });
    expect((await run(recitation)).starts).toEqual([
      { teacherSharePercent: 65, assessmentTeacherPercent: 60, halfReleasePercent: null },
    ]);
  });

  it('006:T027 red first: a missing share setting stops the job, starting no programme (no rate is defaulted)', async () => {
    const { job, recorded } = harness(
      paid({ kind: 'assessment', enrollment: assessment, shareSetting: null }),
    );
    await expect(job.handle({ paymentId: PAYMENT })).rejects.toThrow(/teacher_share_percent/);
    expect(recorded().starts).toEqual([]);
  });

  it('refuses an assessment order with no share rate, starting no programme', async () => {
    const { job, recorded } = harness(
      paid({ kind: 'assessment', enrollment: assessment, shareRate: null }),
    );
    await expect(job.handle({ paymentId: PAYMENT })).rejects.toThrow(/no teacher share rate/);
    expect(recorded().starts).toEqual([]);
  });

  it('does the same on a late payment, after the parties’ check and the re-hold', async () => {
    const late = { ...assessment, activeHoldId: null, status: 'cancelled' as const };
    expect((await run(paid({ kind: 'assessment', enrollment: late }))).calls).toEqual([
      ...PREAMBLE,
      'confirm: no hold',
      'pair',
      'reserved',
      'rehold',
      'confirm',
      'generate 1 from 1 after 2026-11-03T08:00:00.000Z lead 24',
      'programme awaiting_offer',
      'mark confirmed',
    ]);
  });

  it('writes no programme for a package’s order, and no plan', async () => {
    const { calls } = await run(paid());
    expect(calls).not.toContain('programme awaiting_offer');
    expect(calls.at(-1)).toBe('generate');
  });

  it('writes no programme when the assessment’s confirmation is refused', async () => {
    const { calls } = await run(
      paid({ kind: 'assessment', enrollment: { ...assessment, cancelledByTermination: true } }),
    );
    expect(calls).not.toContain('programme awaiting_offer');
  });
});

describe('confirm-enrollment: a late payment (FR-362, FR-PAYG-19)', () => {
  const late = { activeHoldId: null, status: 'cancelled' as const };

  it('checks the parties, then re-holds, confirms and generates', async () => {
    expect((await run(paid({ enrollment: late }))).calls).toEqual([
      ...PREAMBLE,
      'confirm: no hold',
      'pair',
      'reserved',
      'rehold',
      'confirm',
      'generate',
    ]);
  });

  it('takes the refusal branch, re-holding nothing, when a session it would generate overlaps a reservation of either party (T027, H3)', async () => {
    const { job, recorded, logged } = harness(
      paid({
        enrollment: late,
        // The third Thursday, 2026-11-19 09:00 Cairo, partly over a reserved time.
        reserved: [
          { startsAt: new Date('2026-11-19T07:30:00Z'), endsAt: new Date('2026-11-19T08:30:00Z') },
        ],
      }),
    );
    await job.handle({ paymentId: PAYMENT });
    expect(recorded().calls).toEqual([
      ...PREAMBLE,
      'confirm: no hold',
      'pair',
      'reserved',
      'refuse slot_unavailable',
      'case slot_unavailable',
    ]);
    expect(recorded().transactions).toBe(1);
    expect(logged).toEqual([
      [
        { enrollmentId: ENROLLMENT, paymentId: PAYMENT, reason: 'reservation_overlap' },
        'Late payment refused: a session would overlap a reserved time',
      ],
    ]);
  });

  it('re-holds when a reserved time only touches a session it would generate, end to start', async () => {
    const recorded = await run(
      paid({
        enrollment: late,
        reserved: [
          { startsAt: new Date('2026-11-19T08:00:00Z'), endsAt: new Date('2026-11-19T09:00:00Z') },
        ],
      }),
    );
    expect(recorded.calls).toContain('rehold');
  });

  it('refuses for a party when the pair may not book, re-holding nothing', async () => {
    const recorded = await run(paid({ enrollment: late, bookable: false }));
    expect(recorded.calls).toEqual([
      ...PREAMBLE,
      'confirm: no hold',
      'pair',
      'refuse party_restricted',
      'case party_restricted',
    ]);
  });

  it.each([
    ['the slot held by another student', refusedBy('23505', 'slot_holds_slot_id_active_key')],
    [
      'the student holding another slot',
      refusedBy('23505', 'slot_holds_student_user_id_active_key'),
    ],
  ])('on %s refuses in a new transaction with slot_unavailable', async (_name, error) => {
    const recorded = await run(paid({ enrollment: late, failAt: { step: 'rehold', error } }));
    expect(recorded.calls).toEqual([
      ...PREAMBLE,
      'confirm: no hold',
      'pair',
      'reserved',
      ...PREAMBLE,
      'refuse slot_unavailable',
      'case slot_unavailable',
    ]);
    expect(recorded.transactions).toBe(2);
  });

  it.each([
    ['the teacher', refusedBy('23P01', 'sessions_teacher_no_overlap')],
    ['the student', refusedBy('23P01', 'sessions_student_no_overlap')],
  ])('on a session overlapping one of %s refuses in a new transaction', async (_name, error) => {
    const recorded = await run(paid({ failAt: { step: 'generate', error } }));
    expect(recorded.calls).toEqual([
      ...PREAMBLE,
      'confirm',
      ...PREAMBLE,
      'refuse slot_unavailable',
      'case slot_unavailable',
    ]);
  });

  it.each([
    ['another unique index', refusedBy('23505', 'users_phone_key')],
    ['another exclusion', refusedBy('23P01', 'some_other_exclusion')],
    ['any other error', new Error('connection lost')],
  ])('rethrows %s, refusing nothing', async (_name, error) => {
    const { job, recorded } = harness(
      paid({ enrollment: late, failAt: { step: 'rehold', error } }),
    );
    await expect(job.handle({ paymentId: PAYMENT })).rejects.toBe(error);
    expect(recorded().transactions).toBe(1);
    expect(recorded().calls.some((call) => call.startsWith('refuse'))).toBe(false);
  });
});

describe('confirm-enrollment: an enrollment R-219 cancelled (FR-362)', () => {
  it('takes the refusal at once with party_restricted, checking no hold and no party', async () => {
    const recorded = await run(
      paid({
        enrollment: {
          status: 'cancelled',
          cancellationReason: 'teacher_suspended',
          cancelledByTermination: true,
          activeHoldId: null,
        },
      }),
    );
    expect(recorded.calls).toEqual([
      ...PREAMBLE,
      'refuse party_restricted',
      'case party_restricted',
    ]);
  });
});

describe('confirm-enrollment: a confirmed enrollment (FR-375)', () => {
  const confirmedBy = (paymentId: string) => ({
    status: 'confirmed' as const,
    confirmed: true,
    activeHoldId: null,
    confirmingPaymentId: paymentId,
  });

  it('opens a duplicate_payment case for another order and changes nothing else', async () => {
    const recorded = await run(paid({ enrollment: confirmedBy(OTHER_PAYMENT) }));
    expect(recorded.calls).toEqual([...PREAMBLE, 'case duplicate_payment']);
  });

  it('checks the duplicate before the early return on an existing case', async () => {
    const resolvedEarlier: CaseInstants = {
      open: false,
      lastOpenedAt: new Date('2026-11-03T07:00:00Z'),
      lastClosedAt: new Date('2026-11-03T07:30:00Z'),
    };
    const recorded = await run(
      paid({ enrollment: confirmedBy(OTHER_PAYMENT), cases: resolvedEarlier }),
    );
    expect(recorded.calls).toEqual([...PREAMBLE, 'case duplicate_payment']);
  });

  it('does nothing on a replay of the confirming order', async () => {
    expect((await run(paid({ enrollment: confirmedBy(PAYMENT) }))).calls).toEqual(PREAMBLE);
  });

  it('opens a duplicate_payment case for a confirmed enrollment with no confirmed event', async () => {
    const recorded = await run(
      paid({ enrollment: { status: 'confirmed', confirmed: true, activeHoldId: null } }),
    );
    expect(recorded.calls).toEqual([...PREAMBLE, 'case duplicate_payment']);
  });
});

/** Cases opened at `openedAt`, open, or closed at `closedAt`. */
const casesOf = (openedAt: string, closedAt: string | null, open = false): CaseInstants => ({
  open,
  lastOpenedAt: new Date(openedAt),
  lastClosedAt: closedAt === null ? null : new Date(closedAt),
});

describe('confirm-enrollment: what it ignores (FR-PAYG-19; the note under T035)', () => {
  const duplicate = {
    status: 'confirmed' as const,
    confirmed: true,
    confirmingPaymentId: OTHER_PAYMENT,
  };

  it.each([
    ['a refunded order', paid({ status: 'refunded' })],
    ['an order not paid', paid({ status: 'created', paidRecordedAt: null })],
    [
      'an order a case opened after its paid event covers',
      paid({ cases: casesOf('2026-11-03T07:59:30Z', null, true), enrollment: duplicate }),
    ],
    [
      'an order paid while a case of its enrollment is open (T082)',
      paid({
        cases: casesOf('2026-11-03T07:00:00Z', null, true),
        enrollment: { status: 'cancelled' },
      }),
    ],
    [
      'an order paid while a case was open, the case since resolved (T082)',
      paid({
        cases: casesOf('2026-11-03T07:00:00Z', '2026-11-03T07:59:30Z'),
        enrollment: { status: 'cancelled' },
      }),
    ],
    [
      'an order of a confirmed enrollment paid while its duplicate case is open (T082)',
      paid({ cases: casesOf('2026-11-03T07:00:00Z', null, true), enrollment: duplicate }),
    ],
    [
      'an order paid after one case was closed while another is open (T082)',
      paid({
        cases: { ...casesOf('2026-11-03T07:00:00Z', '2026-11-03T07:30:00Z'), open: true },
        enrollment: { status: 'cancelled' },
      }),
    ],
  ])('ignores %s', async (_name, world) => {
    expect((await run(world)).calls).toEqual(PREAMBLE);
  });

  it('counts a case opened in the same millisecond as the paid event as covering it', async () => {
    const recorded = await run(
      paid({
        cases: { open: false, lastOpenedAt: PAID_AT, lastClosedAt: null },
        enrollment: duplicate,
      }),
    );
    expect(recorded.calls).toEqual(PREAMBLE);
  });

  it('fails loudly on a payment id no order holds, writing nothing', async () => {
    const { job, recorded } = harness(paid({ orderMissing: true }));
    await expect(job.handle({ paymentId: PAYMENT })).rejects.toThrow(/no order/i);
    expect(recorded().calls).toEqual(['begin', 'order this']);
  });
});

describe('confirm-enrollment: an order paid after every case was closed (T082, FR-PAYG-19)', () => {
  const closedBeforePaid = casesOf('2026-11-03T07:00:00Z', '2026-11-03T07:30:00Z');

  it.each([
    ['cancelled with its refusal’s case resolved', { status: 'cancelled' as const }],
    [
      'R-219 cancelled, its party_restricted case dismissed',
      {
        status: 'cancelled' as const,
        cancellationReason: 'teacher_suspended' as const,
        cancelledByTermination: true,
        activeHoldId: null,
      },
    ],
  ])(
    'opens one duplicate_payment case on an enrollment %s, and nothing else',
    async (_name, enrollment) => {
      const recorded = await run(paid({ cases: closedBeforePaid, enrollment }));
      expect(recorded.calls).toEqual([...PREAMBLE, 'case duplicate_payment']);
    },
  );

  it('counts a closed case with no recorded closing as closed when it was opened', async () => {
    const recorded = await run(
      paid({
        cases: casesOf('2026-11-03T07:00:00Z', null),
        enrollment: { status: 'cancelled' },
      }),
    );
    expect(recorded.calls).toEqual([...PREAMBLE, 'case duplicate_payment']);
  });

  it('a second run opens no second case: the first one’s case, open, covers the order', async () => {
    const { once, twice } = await runOnceAndTwice({
      world: () => {
        const world = paid({ cases: closedBeforePaid, enrollment: { status: 'cancelled' } });
        const { job, recorded } = harness(world);
        return { world, job, recorded };
      },
      run: async ({ world, job }) => {
        await job.handle({ paymentId: PAYMENT });
        world.cases = { ...closedBeforePaid, open: true, lastOpenedAt: NOW };
      },
      observe: ({ recorded }) =>
        recorded().calls.filter((call) => !['begin', 'order this', 'lock'].includes(call)),
    });
    expect(once).toEqual(['case duplicate_payment']);
    expect(twice).toEqual(once);
  });
});

describe('confirm-enrollment: idempotent (R-API-14)', () => {
  it('leaves after two runs what one run leaves', async () => {
    // A world whose second run sees the first's confirmation, as the database would show it.
    const { once, twice } = await runOnceAndTwice({
      world: () => {
        const world = paid();
        const { job, recorded } = harness(world);
        return { world, job, recorded };
      },
      run: async ({ world, job }) => {
        await job.handle({ paymentId: PAYMENT });
        world.enrollment = {
          status: 'confirmed',
          confirmed: true,
          activeHoldId: null,
          confirmingPaymentId: PAYMENT,
        };
      },
      observe: ({ recorded }) =>
        recorded().calls.filter((call) => !['begin', 'order this', 'lock'].includes(call)),
    });
    expect(once).toEqual(['confirm', 'generate']);
    expect(twice).toEqual(once);
  });
});

describe('confirm-enrollment: each attempt’s own after-commit list (005:T016, Q-N3 (a))', () => {
  it('sends the confirmation’s push once its transaction has committed', async () => {
    const recorded = await run(paid());
    expect(recorded.sent).toEqual(['payment_confirmed']);
  });

  it('drops the push of a confirm attempt the database refuses; the refuse attempt sends only its own', async () => {
    const recorded = await run(
      paid({
        failAt: { step: 'generate', error: refusedBy('23P01', 'sessions_student_no_overlap') },
      }),
    );
    expect(recorded.transactions).toBe(2);
    expect(recorded.sent).toEqual(['refused slot_unavailable']);
  });

  it('sends nothing when the attempt fails and is not refused', async () => {
    const { job, recorded } = harness(
      paid({ failAt: { step: 'generate', error: new Error('lost') } }),
    );
    await expect(job.handle({ paymentId: PAYMENT })).rejects.toThrow('lost');
    expect(recorded().sent).toEqual([]);
  });
});

describe('confirm-enrollment: the per-order marker (006:T006; R-502, V-3)', () => {
  const assessment = { snapshotSessionCount: 1, snapshotDurationMinutes: 30 };

  it('does nothing on a replay of an order the step already processed', async () => {
    const replay = paid({ kind: 'assessment', enrollment: assessment, confirmedAt: PAID_AT });
    expect((await run(replay)).calls).toEqual(PREAMBLE);
  });

  it('writes no marker on a package’s order, which keeps the enrollment’s own', async () => {
    expect((await run(paid())).calls).not.toContain('mark confirmed');
  });

  it('confirms an expected assessment over an open case that would cover a package’s order', async () => {
    const recorded = await run(
      paid({
        kind: 'assessment',
        enrollment: assessment,
        cases: { open: true, lastOpenedAt: new Date('2026-11-03T07:00:00Z'), lastClosedAt: null },
      }),
    );
    expect(recorded.calls).toContain('programme awaiting_offer');
    expect(recorded.calls).not.toContain('case duplicate_payment');
  });
});

describe('confirm-enrollment: a month paid, the path with no hold (006:T006; FR-718, R-502, R-507)', () => {
  /** An offer of 10 sessions after the assessment: N + 1 = 11, three months (4, 4, 2). */
  const offered = (state: 'offered' | 'active' | 'paused' = 'active') => ({
    status: 'confirmed' as const,
    activeHoldId: null,
    confirmed: true,
    confirmingPaymentId: OTHER_PAYMENT,
    snapshotSessionCount: 11,
    snapshotDurationMinutes: 60,
    programmeState: state,
    // 006:T009: the offer's 48 hours end on Wednesday 2026-11-04 at 10:00Z.
  });
  /** Month 1's four sessions after the assessment, the last ending 2026-12-03 08:00Z. */
  const monthOne = [
    { sequenceNumber: 1, endsAt: new Date('2026-11-01T08:00:00Z') },
    { sequenceNumber: 2, endsAt: new Date('2026-11-02T08:00:00Z') },
    { sequenceNumber: 3, endsAt: new Date('2026-11-03T08:00:00Z') },
    { sequenceNumber: 4, endsAt: new Date('2026-11-04T08:00:00Z') },
    { sequenceNumber: 5, endsAt: new Date('2026-12-03T08:00:00Z') },
  ];

  it('generates month 2’s four sessions from the last number + 1, after month 1’s last session, with its month', async () => {
    const recorded = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 2,
        enrollment: offered(),
        processed: [{ kind: 'instalment', instalmentMonth: 1 }],
        sessions: monthOne,
      }),
    );
    expect(recorded.calls).toEqual([
      ...PREAMBLE,
      'generate 4 from 6 months 2,2,2,2 after 2026-12-03T08:00:00.000Z lead 0',
      'mark confirmed',
    ]);
  });

  it('generates month m+1 while month m’s duplicate_payment case is open: the case gates are skipped', async () => {
    const recorded = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 2,
        enrollment: offered(),
        processed: [{ kind: 'instalment', instalmentMonth: 1 }],
        sessions: monthOne,
        cases: { open: true, lastOpenedAt: new Date('2026-11-03T07:00:00Z'), lastClosedAt: null },
      }),
    );
    expect(recorded.calls).toContain(
      'generate 4 from 6 months 2,2,2,2 after 2026-12-03T08:00:00.000Z lead 0',
    );
    expect(recorded.calls).not.toContain('case duplicate_payment');
  });

  it('generates the last month’s remainder: month 3 of 4, 4 and 2 sessions', async () => {
    const recorded = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 3,
        enrollment: offered('paused'),
        processed: [
          { kind: 'instalment', instalmentMonth: 1 },
          { kind: 'instalment', instalmentMonth: 2 },
        ],
        sessions: [{ sequenceNumber: 9, endsAt: new Date('2026-10-01T08:00:00Z') }],
      }),
    );
    expect(recorded.calls).toContain(
      'generate 2 from 10 months 3,3 after 2026-11-03T08:00:00.000Z lead 24',
    );
  });

  // 006:T009 (the conflict check's settled reading): the first payment's sessions. 006:T035 (B-FA lane
  // k; FR-765; the owner's «تبدأ من أول حد …»): from the first weekly occurrence at least the lead after
  // the confirmation by the database's clock, never after pay_by_at (an early payment does not wait).
  it('generates the rest in full, every session from 2 with its month, from the confirmation with the lead (006:T035)', async () => {
    const recorded = await run(
      paid({
        kind: 'rest_in_full',
        enrollment: offered('offered'),
        sessions: [{ sequenceNumber: 1, endsAt: new Date('2026-10-29T08:00:00Z') }],
      }),
    );
    expect(recorded.calls).toEqual([
      ...PREAMBLE,
      'generate 10 from 2 months 1,1,1,1,2,2,2,2,3,3 after 2026-11-03T08:00:00.000Z lead 24',
      'mark confirmed',
    ]);
  });

  // 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-761; lane r's Q-r3): a programme with no
  // assessment (`bookAgain`) has no session 1, its snapshot the offer's N alone: all N sessions are
  // generated, numbered from 1 (never N − 1: 10 paid, 9 given).
  it('generates every one of a `none` programme’s N sessions, from 1, in full', async () => {
    const recorded = await run(
      paid({
        kind: 'rest_in_full',
        enrollment: {
          ...offered('offered'),
          snapshotSessionCount: 10,
          programmeAssessmentKind: 'none',
        },
        sessions: [],
      }),
    );
    // 006:T035 (rule d): from the confirmation with the lead.
    expect(recorded.calls).toContain(
      'generate 10 from 1 months 1,1,1,1,2,2,2,2,3,3 after 2026-11-03T08:00:00.000Z lead 24',
    );
  });

  it('generates month 1’s four sessions from 2, from the confirmation with the lead (006:T035)', async () => {
    const recorded = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 1,
        enrollment: offered('offered'),
        sessions: [{ sequenceNumber: 1, endsAt: new Date('2026-10-29T08:00:00Z') }],
      }),
    );
    expect(recorded.calls).toEqual([
      ...PREAMBLE,
      'generate 4 from 2 months 1,1,1,1 after 2026-11-03T08:00:00.000Z lead 24',
      'mark confirmed',
    ]);
  });

  it('generates month 1 after the assessment’s make-up when it ends past the lead (006:T035)', async () => {
    const recorded = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 1,
        enrollment: offered('offered'),
        sessions: [
          { sequenceNumber: 1, endsAt: new Date('2026-10-29T08:00:00Z') },
          { sequenceNumber: 2, endsAt: new Date('2026-11-05T08:00:00Z') },
        ],
      }),
    );
    expect(recorded.calls).toContain(
      'generate 4 from 3 months 1,1,1,1 after 2026-11-05T08:00:00.000Z lead 0',
    );
  });

  // 006:T015 (PR #158 r1 Follow-up 3, settled by its text): a first payment confirmed after
  // `pay_by_at` (paid in time, processed late) starts after the confirm instant. 006:T035 (rule d;
  // FR-765): with the lead, as every month.
  it('generates month 1 after the confirm instant when it is processed after pay_by_at (006:T015, FU3)', async () => {
    const recorded = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 1,
        enrollment: offered('offered'),
        sessions: [{ sequenceNumber: 1, endsAt: new Date('2026-10-29T08:00:00Z') }],
      }),
    );
    expect(recorded.calls.filter((call) => call.startsWith('generate'))).toEqual([
      'generate 4 from 2 months 1,1,1,1 after 2026-11-03T08:00:00.000Z lead 24',
    ]);
  });

  it('generates the rest in full after the confirm instant when it is processed after pay_by_at (006:T015, FU3)', async () => {
    const recorded = await run(
      paid({
        kind: 'rest_in_full',
        enrollment: offered('offered'),
        sessions: [{ sequenceNumber: 1, endsAt: new Date('2026-10-29T08:00:00Z') }],
      }),
    );
    expect(recorded.calls.filter((call) => call.startsWith('generate'))).toEqual([
      'generate 10 from 2 months 1,1,1,1,2,2,2,2,3,3 after 2026-11-03T08:00:00.000Z lead 24',
    ]);
  });

  it('treats a second paid order for a paid month as duplicate_payment, generating nothing', async () => {
    const recorded = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 1,
        enrollment: offered(),
        processed: [{ kind: 'instalment', instalmentMonth: 1 }],
        sessions: monthOne,
      }),
    );
    expect(recorded.calls).toEqual([...PREAMBLE, 'case duplicate_payment', 'mark confirmed']);
  });

  it('treats a month after the rest was paid in full, and the rest twice, as duplicate_payment', async () => {
    for (const [kind, instalmentMonth] of [
      ['instalment', 2],
      ['rest_in_full', undefined],
    ] as const) {
      const recorded = await run(
        paid({
          kind,
          ...(instalmentMonth === undefined ? {} : { instalmentMonth }),
          enrollment: offered(),
          processed: [{ kind: 'rest_in_full', instalmentMonth: null }],
        }),
      );
      expect(recorded.calls).toEqual([...PREAMBLE, 'case duplicate_payment', 'mark confirmed']);
    }
  });

  // PR #156 r1 Major 1: the awaited month comes from the months processed, not their count, so a
  // duplicate already processed never moves the next month (PROBE-P1).
  it('generates month 2 after month 1 was processed twice (the second a duplicate)', async () => {
    const recorded = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 2,
        enrollment: offered(),
        processed: [
          { kind: 'instalment', instalmentMonth: 1 },
          { kind: 'instalment', instalmentMonth: 1 },
        ],
        sessions: monthOne,
      }),
    );
    expect(recorded.calls).toEqual([
      ...PREAMBLE,
      'generate 4 from 6 months 2,2,2,2 after 2026-12-03T08:00:00.000Z lead 0',
      'mark confirmed',
    ]);
  });

  it('generates month 3 after month 1 twice, then month 2 twice; a third month 2 is a duplicate', async () => {
    const processed = [
      { kind: 'instalment', instalmentMonth: 1 },
      { kind: 'instalment', instalmentMonth: 1 },
      { kind: 'instalment', instalmentMonth: 2 },
      { kind: 'instalment', instalmentMonth: 2 },
    ] as const;
    const sessions = [{ sequenceNumber: 9, endsAt: new Date('2026-10-01T08:00:00Z') }];
    const third = await run(
      paid({ kind: 'instalment', instalmentMonth: 3, enrollment: offered(), processed, sessions }),
    );
    expect(third.calls).toContain(
      'generate 2 from 10 months 3,3 after 2026-11-03T08:00:00.000Z lead 24',
    );
    const again = await run(
      paid({ kind: 'instalment', instalmentMonth: 2, enrollment: offered(), processed, sessions }),
    );
    expect(again.calls).toEqual([...PREAMBLE, 'case duplicate_payment', 'mark confirmed']);
  });

  it('generates month 2 after month 1 and a rest_in_full that was itself a duplicate', async () => {
    const recorded = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 2,
        enrollment: offered(),
        processed: [
          { kind: 'instalment', instalmentMonth: 1 },
          { kind: 'rest_in_full', instalmentMonth: null },
        ],
        sessions: monthOne,
      }),
    );
    expect(recorded.calls).toContain(
      'generate 4 from 6 months 2,2,2,2 after 2026-12-03T08:00:00.000Z lead 0',
    );
  });

  it('treats a rest_in_full after month 1 as duplicate_payment', async () => {
    const recorded = await run(
      paid({
        kind: 'rest_in_full',
        enrollment: offered(),
        processed: [{ kind: 'instalment', instalmentMonth: 1 }],
        sessions: monthOne,
      }),
    );
    expect(recorded.calls).toEqual([...PREAMBLE, 'case duplicate_payment', 'mark confirmed']);
  });

  it('treats a month order on a programme not awaiting a payment as duplicate_payment', async () => {
    for (const programmeState of ['awaiting_offer', 'closed', null] as const) {
      const recorded = await run(
        paid({
          kind: 'instalment',
          instalmentMonth: 1,
          enrollment: { ...offered(), programmeState },
        }),
      );
      expect(recorded.calls).toEqual([...PREAMBLE, 'case duplicate_payment', 'mark confirmed']);
    }
  });

  it('opens a case instead of generating while a suspension case is open, one log line', async () => {
    for (const suspension of ['teacher_suspended', 'student_suspended'] as const) {
      const { job, recorded, logged } = harness(
        paid({
          kind: 'instalment',
          instalmentMonth: 1,
          enrollment: offered('offered'),
          suspension,
        }),
      );
      await job.handle({ paymentId: PAYMENT });
      expect(recorded().calls).toEqual([...PREAMBLE, 'case party_restricted', 'mark confirmed']);
      expect(logged).toEqual([
        [
          { enrollmentId: ENROLLMENT, paymentId: PAYMENT, reason: 'party_suspended' },
          'A paid programme order was not generated',
        ],
      ]);
    }
  });

  // 003:T144: a gender corrected while a month's payment was under way.
  it('opens a case instead of generating for a pair whose genders differ, one log line', async () => {
    const { job, recorded, logged } = harness(
      paid({
        kind: 'instalment',
        instalmentMonth: 1,
        enrollment: offered('offered'),
        gendersDiffer: true,
      }),
    );
    await job.handle({ paymentId: PAYMENT });
    expect(recorded().calls).toEqual([...PREAMBLE, 'case party_restricted', 'mark confirmed']);
    expect(recorded().programmePaid).toHaveLength(1);
    expect(logged).toEqual([
      [
        { enrollmentId: ENROLLMENT, paymentId: PAYMENT, reason: 'gender_mismatch' },
        'A paid programme order was not generated',
      ],
    ]);
  });

  it('never cancels a programme on a refused generation: the order stays paid, a case, one log line', async () => {
    const { job, recorded, logged } = harness(
      paid({
        kind: 'instalment',
        instalmentMonth: 1,
        enrollment: offered('offered'),
        failAt: { step: 'generate', error: refusedBy('23P01', 'sessions_student_no_overlap') },
      }),
    );
    await job.handle({ paymentId: PAYMENT });
    expect(recorded().calls).toEqual([
      // The first attempt's generation is refused by the database (the stand-in throws before it
      // records), the second transaction settles it.
      ...PREAMBLE,
      ...PREAMBLE,
      'case slot_unavailable',
      'mark confirmed',
    ]);
    expect(recorded().calls.some((call) => call.startsWith('refuse'))).toBe(false);
    expect(logged).toEqual([
      [
        { enrollmentId: ENROLLMENT, paymentId: PAYMENT, reason: 'generation_refused' },
        'A paid programme order was not generated',
      ],
    ]);
  });

  it('does nothing on a replay of a month already processed', async () => {
    const recorded = await run(
      paid({ kind: 'instalment', instalmentMonth: 1, enrollment: offered(), confirmedAt: PAID_AT }),
    );
    expect(recorded.calls).toEqual(PREAMBLE);
  });
});

// 006:T009 (the owner's Q-C1 (a), 2026-11-23): the confirm step writes the programme's payment.
describe('confirm-enrollment: the programme’s payment written (006:T009, Q-C1 (a))', () => {
  const offeredTen = (state: 'offered' | 'active' | 'paused' = 'offered') => ({
    status: 'confirmed' as const,
    activeHoldId: null,
    confirmed: true,
    confirmingPaymentId: OTHER_PAYMENT,
    snapshotSessionCount: 11,
    snapshotDurationMinutes: 60,
    programmeState: state,
  });
  const assessmentOnly = [{ sequenceNumber: 1, endsAt: new Date('2026-10-29T08:00:00Z') }];

  it('writes the rest in full as months_paid = month_count (3 of 4, 4, 2), the plan in_full', async () => {
    const recorded = await run(
      paid({ kind: 'rest_in_full', enrollment: offeredTen(), sessions: assessmentOnly }),
    );
    expect(recorded.programmePaid).toEqual(['in_full 3']);
  });

  it('writes month 1 as months_paid 1, the plan monthly; month 2 as 2', async () => {
    const first = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 1,
        enrollment: offeredTen(),
        sessions: assessmentOnly,
      }),
    );
    expect(first.programmePaid).toEqual(['monthly 1']);
    const second = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 2,
        enrollment: offeredTen('active'),
        processed: [{ kind: 'instalment', instalmentMonth: 1 }],
        sessions: assessmentOnly,
      }),
    );
    expect(second.programmePaid).toEqual(['monthly 2']);
  });

  it('writes the payment of a month paid during a suspension, whose sessions wait for its case', async () => {
    const recorded = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 1,
        enrollment: offeredTen(),
        suspension: 'teacher_suspended',
      }),
    );
    expect(recorded.programmePaid).toEqual(['monthly 1']);
  });

  // 006:T016 (FR-724, B-P3’s conflict check): booking's entry resumes a paused programme and
  // withdraws an open stop with one line, written through the job's own log.
  it('red first: hands booking’s entry the job’s log for the resume’s and the withdrawal’s lines (006:T016)', async () => {
    const { job, recorded, logged } = harness(
      paid({
        kind: 'instalment',
        instalmentMonth: 2,
        enrollment: offeredTen('paused'),
        processed: [{ kind: 'instalment', instalmentMonth: 1 }],
        sessions: assessmentOnly,
      }),
    );
    await job.handle({ paymentId: PAYMENT });
    const [log] = recorded().paidLogs as [{ info?: (fields: object, message: string) => void }?];
    expect(log?.info).toBeTypeOf('function');
    log?.info?.({ probe: true }, 'probe');
    expect(logged).toContainEqual([{ probe: true }, 'probe']);
  });

  it('never takes a second first payment as a fresh one: no payment written, a duplicate_payment case', async () => {
    for (const [kind, instalmentMonth] of [
      ['rest_in_full', undefined],
      ['instalment', 1],
    ] as const) {
      const recorded = await run(
        paid({
          kind,
          ...(instalmentMonth === undefined ? {} : { instalmentMonth }),
          enrollment: offeredTen('active'),
          processed: [{ kind: 'instalment', instalmentMonth: 1 }],
          sessions: assessmentOnly,
        }),
      );
      expect(recorded.programmePaid).toEqual([]);
      expect(recorded.calls).toContain('case duplicate_payment');
    }
  });
});

// 006:T039 of specs/006-programme (ADR 0028 D1, D4; SRS DEC-121, FR-BOOK-9): an enrollment of N
// weekly times. The job reads its current times (booking's reader) under the locks, generates over
// all of them merged in instant order, reads the reservations over the merged sessions, and the
// late branch re-holds every time.
describe('confirm-enrollment: N weekly times (006:T039; ADR 0028 D4)', () => {
  const twoTimes = [THURSDAY, SUNDAY];
  const late = { activeHoldId: null, status: 'cancelled' as const };

  it('generates over every current time when the hold is active', async () => {
    // The harness's `generate` asserts `slots` holds Thursday and Sunday, Thursday as `slot`.
    expect((await run(paid({ times: twoTimes }))).calls).toEqual([
      ...PREAMBLE,
      'confirm',
      'generate',
    ]);
  });

  it('re-holds every time on a late payment, after reading the reservations over the merged sessions', async () => {
    // From Tuesday 2026-11-03 10:00 Cairo and a lead of 24 hours, the four sessions are Thursday
    // 11-05 09:00, Sunday 11-08 18:00, Thursday 11-12 09:00 and Sunday 11-15 18:00 (until 19:00).
    const recorded = await run(
      paid({
        enrollment: late,
        times: twoTimes,
        window: { from: new Date('2026-11-05T07:00:00Z'), to: new Date('2026-11-15T17:00:00Z') },
      }),
    );
    // The harness's `rehold` asserts the slot ids of both times, in the student's order.
    expect(recorded.calls).toEqual([
      ...PREAMBLE,
      'confirm: no hold',
      'pair',
      'reserved',
      'rehold',
      'confirm',
      'generate',
    ]);
  });

  it('refuses a late payment whose second time’s session overlaps a reservation', async () => {
    const recorded = await run(
      paid({
        enrollment: late,
        times: twoTimes,
        window: { from: new Date('2026-11-05T07:00:00Z'), to: new Date('2026-11-15T17:00:00Z') },
        // Sunday 2026-11-08 18:00 Cairo, the second time's first session, half reserved.
        reserved: [
          { startsAt: new Date('2026-11-08T16:30:00Z'), endsAt: new Date('2026-11-08T17:30:00Z') },
        ],
      }),
    );
    expect(recorded.calls).toEqual([
      ...PREAMBLE,
      'confirm: no hold',
      'pair',
      'reserved',
      'refuse slot_unavailable',
      'case slot_unavailable',
    ]);
  });

  it('generates a paid month over every current time', async () => {
    const recorded = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 2,
        times: twoTimes,
        enrollment: {
          status: 'confirmed',
          activeHoldId: null,
          confirmed: true,
          confirmingPaymentId: OTHER_PAYMENT,
          snapshotSessionCount: 11,
          programmeState: 'active',
        },
        processed: [{ kind: 'instalment', instalmentMonth: 1 }],
        sessions: [{ sequenceNumber: 5, endsAt: new Date('2026-12-03T08:00:00Z') }],
      }),
    );
    // 006:T040 (SRS DEC-122): two times make a month of 8, so month 2 of the offer's 10 is its last 2.
    expect(recorded.calls).toContain(
      'generate 2 from 6 months 2,2 after 2026-12-03T08:00:00.000Z lead 0',
    );
  });
});

// 006:T040 of specs/006-programme (B-MW lane d; SRS DEC-122; FR-BOOK-16's note of 2026-12-02; spec
// FR-772; ADR 0024 D2's note): a month is four sessions per weekly time, on both tracks, so the job
// numbers the offer's sessions into months of 4 × N, N the enrollment's current times read under the
// locks; the months are ⌈count ÷ 4N⌉, the last the remainder.
describe('confirm-enrollment: a month of 4 × N sessions (006:T040; DEC-122)', () => {
  const programmeOf = (state: 'offered' | 'active') => ({
    status: 'confirmed' as const,
    activeHoldId: null,
    confirmed: true,
    confirmingPaymentId: OTHER_PAYMENT,
    // The offer's 10 sessions and the assessment.
    snapshotSessionCount: 11,
    snapshotDurationMinutes: 60,
    programmeState: state,
  });
  const assessment = [{ sequenceNumber: 1, endsAt: new Date('2026-10-29T08:00:00Z') }];
  const TUESDAY = {
    slotId: '019a4a00-0000-7000-8000-000000000009',
    dayOfWeek: 2,
    startTimeLocal: '09:00:00',
  };
  const THREE = [THURSDAY, SUNDAY, TUESDAY];

  it('numbers the rest in full into months of 8 at N = 2: 8 of month 1, 2 of month 2', async () => {
    const recorded = await run(
      paid({
        kind: 'rest_in_full',
        times: [THURSDAY, SUNDAY],
        enrollment: programmeOf('offered'),
        sessions: assessment,
      }),
    );
    expect(recorded.calls).toContain(
      'generate 10 from 2 months 1,1,1,1,1,1,1,1,2,2 after 2026-11-03T08:00:00.000Z lead 24',
    );
  });

  it('generates month 1’s 8 sessions at N = 2', async () => {
    const recorded = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 1,
        times: [THURSDAY, SUNDAY],
        enrollment: programmeOf('offered'),
        sessions: assessment,
      }),
    );
    expect(recorded.calls).toContain(
      'generate 8 from 2 months 1,1,1,1,1,1,1,1 after 2026-11-03T08:00:00.000Z lead 24',
    );
  });

  it('generates month 2’s remainder at N = 2: the offer’s last 2 sessions, from 10', async () => {
    const monthOne = Array.from({ length: 9 }, (_, index) => ({
      sequenceNumber: index + 1,
      endsAt: new Date(addDays(new Date('2026-11-01T08:00:00Z'), index)),
    }));
    const recorded = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 2,
        times: [THURSDAY, SUNDAY],
        enrollment: programmeOf('active'),
        processed: [{ kind: 'instalment', instalmentMonth: 1 }],
        sessions: monthOne,
      }),
    );
    expect(recorded.calls).toContain(
      'generate 2 from 10 months 2,2 after 2026-11-09T08:00:00.000Z lead 0',
    );
  });

  it('holds the whole offer of 10 in month 1 at N = 3 (a month of 12)', async () => {
    const recorded = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 1,
        times: THREE,
        enrollment: programmeOf('offered'),
        sessions: assessment,
      }),
    );
    expect(recorded.calls).toContain(
      'generate 10 from 2 months 1,1,1,1,1,1,1,1,1,1 after 2026-11-03T08:00:00.000Z lead 24',
    );
  });

  it('refuses a month past ⌈count ÷ 4N⌉ as duplicate_payment: month 2 of 10 sessions at N = 3', async () => {
    const recorded = await run(
      paid({
        kind: 'instalment',
        instalmentMonth: 2,
        times: THREE,
        enrollment: programmeOf('active'),
        processed: [{ kind: 'instalment', instalmentMonth: 1 }],
        sessions: assessment,
      }),
    );
    expect(recorded.calls).toEqual([...PREAMBLE, 'case duplicate_payment', 'mark confirmed']);
  });
});

// 006:T061 (FR-815; ADR 0031 D7): the same step inside the checkout's transaction, for an order of 0.
describe('createZeroOrders', () => {
  const assessment = { snapshotSessionCount: 1, snapshotDurationMinutes: 30 };

  it('settles an assessment as the job does, opening no transaction of its own', async () => {
    const { settleZero, recorded } = harness(paid({ kind: 'assessment', enrollment: assessment }));
    await settleZero();
    const { calls, transactions } = recorded();
    expect(transactions).toBe(0);
    expect(calls.filter((call) => call !== 'lock' && call !== 'order this')).toEqual([
      'confirm',
      'generate 1 from 1 after 2026-11-03T08:00:00.000Z lead 24',
      'programme awaiting_offer',
      'mark confirmed',
    ]);
  });

  it.each([
    ['23P01', 'sessions_teacher_no_overlap'],
    ['23P01', 'sessions_student_no_overlap'],
  ] as const)(
    'a time the database refuses (%s %s) is SLOT_TAKEN, one line, no case',
    async (code, constraint) => {
      const world = harness(
        paid({
          kind: 'assessment',
          enrollment: assessment,
          failAt: { step: 'generate', error: refusedBy(code, constraint) },
        }),
      );
      const refused = await world.settleZero().catch((error: unknown) => error);
      expect(refused).toBeInstanceOf(DomainError);
      expect((refused as DomainError).code).toBe('SLOT_TAKEN');
      expect(world.logged).toEqual([
        [{ paymentId: PAYMENT, reason: 'slot_taken' }, 'An order of 0 was refused'],
      ]);
      expect(world.recorded().calls.some((call) => /case|refuse/.test(call))).toBe(false);
    },
  );

  it('what the job would refuse or open a case for throws, so nothing of the order stays', async () => {
    const terminated = {
      ...assessment,
      cancelledByTermination: true,
      status: 'cancelled' as const,
    };
    const { settleZero, recorded } = harness(paid({ kind: 'assessment', enrollment: terminated }));
    await expect(settleZero()).rejects.toMatchObject({ code: 'ORDER_NOT_PAYABLE' });
    expect(recorded().calls.some((call) => /case|refuse|confirm$/.test(call))).toBe(false);
  });

  it('another error is thrown as it is', async () => {
    const error = new Error('the database is away');
    const { settleZero } = harness(
      paid({ kind: 'assessment', enrollment: assessment, failAt: { step: 'confirm', error } }),
    );
    await expect(settleZero()).rejects.toBe(error);
  });
});
