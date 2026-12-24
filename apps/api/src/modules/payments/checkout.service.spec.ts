// T036, T037 — the checkout's orchestration (ARCHITECTURE §8.1, FR-BOOK-12, FR-354 to FR-357; the
// owner's decisions of 2026-11-03: keyed in two steps), over fakes standing for the idempotency
// store, the gateway, the cipher and the transaction-level steps. What the fakes show plainly: that
// the gateway is called outside any transaction and never for a completed key, that a payable
// previous order is cancelled before the hold is placed again, and that an order the transaction
// refused or a duplicate made unnecessary is cancelled at the gateway. Over the real tables and the
// stand-in gateway: `tests/db-integrity/checkout.spec.ts`.
import type { CheckoutWeeklyTime, MoneyAmount } from '@ijazah/contracts';
import { money, type Money, piasters, rateOfText, usdCents } from '@ijazah/money';
import { addSeconds } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { JsonValue } from '../../platform/idempotency/idempotency.service.js';
import type {
  CancelOutcome,
  Checkout,
  CheckoutPayee,
} from '../../platform/ports/payment/payment.port.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  type CheckoutHold,
  type CheckoutEnrollmentRow,
  type HeldRow,
  PayableCheckout,
} from '../booking/index.js';
import type { ProgrammePayTarget, ProgrammeRenewTarget } from '../booking/index.js';
import type { Quote } from '../pricing/index.js';
import type { AssessmentOrder, ZeroOrder } from './checkout.repository.js';
import {
  CHECKOUT_URL_COLUMN,
  CheckoutService,
  type CheckoutSteps,
  type ZeroOrders,
} from './checkout.service.js';
import { createProgrammePayee, type PaymentMode } from './programme-payee.js';
import { bindEgpView } from '../catalog/index.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindEgpView({
  database: {} as Transaction,
  rates: { ratesInForce: async () => new Map([['EGP', rateOfText('50')]]) },
  discounts: { discountOf: async () => null },
});

const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const STUDENT = id(10);
const TEACHER = id(90);
const PACKAGE = id(30);
const SLOT = id(40);
const HOLD = id(50);
const ENROLLMENT = id(60);
const PAYMENT = id(70);
const OTHER_PAYMENT = id(71);
const KEY = 'checkout-attempt-0001';
const student = { userId: STUDENT, gender: 'female' as RequesterGender };

/** Tuesday 2026-11-03, 10:00 in Cairo. */
const NOW = new Date('2026-11-03T08:00:00Z');
/** The hold placed at NOW: ten minutes of checkout and five of grace. */
const HOLD_EXPIRES = new Date('2026-11-03T08:15:00Z');
const ORDER_EXPIRES = new Date('2026-11-03T08:10:00Z');

/**
 * 006:T009: an offer of 40 sessions at 250 EGP, 10,000 EGP in all (10 months of 1,000), its 48 hours
 * ending Thursday 2026-11-05 at 08:00Z; the assessment paid 500 EGP at 70 % and 25 %.
 */
const PROGRAMME: ProgrammePayTarget = {
  enrollmentId: ENROLLMENT,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
  track: 'ijazah_track',
  payByAt: new Date('2026-11-05T08:00:00Z'),
  offerSessionCount: 40,
  weeklyTimes: 1,
  total_piasters: piasters(1_000_000),
  assessmentKind: 'paid',
  rates: { teacherSharePercent: 70, assessmentTeacherPercent: 70, halfReleasePercent: 25 },
};
/** 006:T016: month 2 of that offer by hand, 4 × 250 = 1,000 EGP. */
const RENEW: ProgrammeRenewTarget = {
  enrollmentId: ENROLLMENT,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
  track: 'ijazah_track',
  instalmentMonth: 2,
  offerSessionCount: 40,
  weeklyTimes: 1,
  total_piasters: piasters(1_000_000),
  assessmentKind: 'paid',
  rates: { teacherSharePercent: 70, assessmentTeacherPercent: 70, halfReleasePercent: 25 },
};
const ASSESSMENT_ORDER: AssessmentOrder = {
  gross_piasters: piasters(50_000),
  teacherShareRatePercent: 70,
  halfReleaseRatePercent: 25,
};

const settings: SettingsReader = {
  read: async (key, schema) =>
    schema.parse(
      {
        slot_hold_ttl_minutes: 10,
        // 002:T250 (SRS DEC-165): new bookings, on as seeded.
        new_bookings_enabled: 1,
        slot_hold_grace_minutes: 5,
        first_session_lead_hours: 24,
        slot_release_buffer_weeks: 0,
        teacher_share_percent: 70,
        // 006:T027 (SRS DEC-117; the owner's Q-4 (a), Q-m1 (a)): a paid assessment's own percent.
        assessment_teacher_share_percent: 70,
        // 003:T105: the ijazah half's percent, the seed's.
        ijazah_half_release_percent: 25,
        // 006:T005: the programme on, its assessment 30 minutes at 200 EGP.
        programme_enabled: 1,
        assessment_price_egypt_usd_cents: 400,
        assessment_price_usd_cents: 400,
        assessment_duration_minutes: 30,
        // 006:T016: the early-renewal days, the seed's.
        programme_renew_early_days: 3,
        // 006:T051: the Terms' version the second tick is checked against, and its notice days.
        terms_version: '2026-12',
        terms_notice_days: 14,
      }[key],
    ),
};

/** A key store with Postgres's visible behaviour: a repeat answers the first outcome. */
function fakeIdempotency(log: unknown[][]) {
  const stored = new Map<string, JsonValue>();
  /** 006:T039: the input each key was read with. */
  const keyed: unknown[] = [];
  let competitor: JsonValue | undefined;
  let runs = 0;
  return {
    runs: () => runs,
    stored,
    keyed,
    /** The next `run` meets a duplicate that committed this outcome first. */
    duplicateFirst(outcome: JsonValue) {
      competitor = outcome;
    },
    service: {
      completed: async <T extends JsonValue>(request: {
        key: string;
        scope: string;
        input?: unknown;
      }) => {
        log.push(['key read', request.scope]);
        keyed.push(request.input);
        return stored.get(`${request.scope}:${request.key}`) as T | undefined;
      },
      run: async <T extends JsonValue>(
        request: { key: string; scope: string },
        effect: (tx: Transaction) => Promise<T>,
      ) => {
        runs += 1;
        const name = `${request.scope}:${request.key}`;
        if (competitor !== undefined) {
          stored.set(name, competitor);
          competitor = undefined;
        }
        const first = stored.get(name);
        if (first !== undefined) return first as T;
        log.push(['transaction']);
        const outcome = await effect({} as Transaction);
        log.push(['commit']);
        stored.set(name, outcome);
        return outcome;
      },
    },
  };
}

const heldAnswer: CheckoutHold = {
  holdId: HOLD,
  expiresAt: HOLD_EXPIRES,
  summary: {
    teacher: { teacherId: TEACHER, displayName: 'الشيخ' },
    subject: { id: id(5), nameAr: 'تجويد', nameEn: 'Tajweed' },
    track: 'recitation',
    sessionCount: 4,
    sessionDurationMinutes: 60,
    price_piasters: 100_000,
  },
  firstSession: {
    requestedLocalDate: '2026-11-05',
    startsAt: '2026-11-05T07:00:00.000Z',
  } as unknown as CheckoutHold['firstSession'],
  lastSession: {
    requestedLocalDate: '2026-11-26',
    startsAt: '2026-11-26T07:00:00.000Z',
  } as unknown as CheckoutHold['lastSession'],
};

/** The first and last session `checkout.current` answers, as booking's `currentHoldOf` previews them (T085). */
const FIRST_SESSION = { localDate: '2026-11-05', startsAt: '2026-11-05T07:00:00.000Z' };
const LAST_SESSION = { localDate: '2026-11-26', startsAt: '2026-11-26T07:00:00.000Z' };

const enrollmentRow: CheckoutEnrollmentRow = {
  id: ENROLLMENT,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
  packageId: PACKAGE,
  slotId: SLOT,
  status: 'pending_payment',
  cancellationReason: null,
  snapshotPricePiasters: 100_000n,
  snapshotSessionCount: 4,
  snapshotDurationMinutes: 60,
  snapshotSubjectId: id(5),
  snapshotSlotTimezone: 'Africa/Cairo',
  snapshotTrack: 'recitation',
  quotedFirstSessionLocalDate: new Date('2026-11-05T00:00:00Z'),
};
const holdRow: HeldRow = {
  id: HOLD,
  slotId: SLOT,
  studentUserId: STUDENT,
  enrollmentId: ENROLLMENT,
  expiresAt: HOLD_EXPIRES,
};

/** 006:T051 (SRS DEC-145): both ticks, the first with the amount read: month 1's 950 EGP. */
const consentsOf = (amount_piasters = 95_000, termsVersion = '2026-12') => ({
  autoRenew: { textVersion: '2026-12-16', amount_piasters },
  terms: { termsVersion },
});

/** 006:T061: a frozen quote of `total`; an offer's over 40 sessions, with a month's instalment fee. */
function quoteOfTotal(stage: Quote['stage'], total: Money, instalmentFee_minor = 0): Quote {
  return {
    country: 'SA',
    currency: total.currency,
    rate: rateOfText('3.75'),
    egpRate: rateOfText('50'),
    discount: null,
    listUnit: total,
    unit: total,
    listTotal: total,
    total,
    enrollmentId: ENROLLMENT,
    stage,
    unit_usd_cents: usdCents(500),
    unitCount: stage === 'offer' ? 40 : 1,
    instalmentFeeMonth: money(total.currency, instalmentFee_minor),
    frozenAt: NOW,
  };
}
/** ADR 0031's Saudi numbers: $5 a session and a $3 assessment, 1.20 SAR the month's fee. */
const SAUDI = {
  offer: quoteOfTotal('offer', money('SAR', 75_000), 120),
  assessment: quoteOfTotal('assessment', money('SAR', 1_125)),
};

interface World {
  /** What each placement attempt does, in turn; the last repeats. */
  readonly placements?: readonly (CheckoutHold | Error)[];
  readonly cancel?: CancelOutcome;
  readonly hold?: HeldRow | null;
  readonly targetError?: Error;
  readonly lockError?: Error;
  /** The order's row a repeat reads its address again from. */
  readonly order?: { status: 'created' | 'paid' | 'failed' | 'expired'; expiresAt: Date } | null;
  readonly enrollment?: CheckoutEnrollmentRow | null;
  readonly current?: {
    holdId: string;
    expiresAt: Date;
    enrollmentId: string | null;
    summary: CheckoutHold['summary'];
    firstSession: typeof FIRST_SESSION;
    lastSession: typeof LAST_SESSION;
    /** 002:T236: booking's weekly times and assessment, when the case gives them. */
    weeklyTimes?: CheckoutWeeklyTime[];
    assessment?: typeof FIRST_SESSION;
  } | null;
  readonly now?: Date;
  readonly cancelFails?: boolean;
  readonly payTargetError?: Error;
  /** T104: the teacher's share setting, when not the seed's 70. */
  readonly sharePercent?: number;
  /** 002:T250 (DEC-165): `new_bookings_enabled` as it is now; mutable, on by default. */
  newBookings?: 0 | 1;
  /** 006:T027 (Q-m1 (a)): the assessment's percent setting, when not the seed's 70. */
  readonly assessmentPercent?: number;
  /** 006:T027: the assessment's fee setting, when not 200 EGP. */
  readonly assessmentFee?: number;
  /** 003:T105: the enrollment a retry reads, when not the recitation one. */
  readonly retryEnrollment?: CheckoutEnrollmentRow;
  /** 003:T105: the ijazah half's percent setting, when not the seed's 25. */
  readonly halfPercent?: number;
  /** T101: the teacher's verified payout recipient; none by default. */
  readonly recipient?: string | null;
  /** T175: the teacher's name a replay reads through visibility; null once not visible. */
  readonly visibleName?: string | null;
  /** 006:T005: the order's kind the retry's target and Pay's target answer; `package` by default. */
  readonly kind?: 'package' | 'assessment';
  /** 006:T005: the switch, when not on. */
  readonly programmeEnabled?: number;
  /** 006:T009: what booking's programme.pay check answers, when not the default offer. */
  readonly programme?: Partial<ProgrammePayTarget>;
  /** 006:T009: the check's refusal, before the gateway (`first`) or under the record's locks. */
  readonly programmeRefusal?: { readonly at: 'first' | 'record'; readonly error: Error };
  /** 006:T009: the programme's assessment order, when not the default's 500 EGP at 70 % and 25 %. */
  readonly assessmentOrder?: AssessmentOrder;
  /** 006:T027: no processed assessment order (a free or a `none` programme): the read throws. */
  readonly assessmentOrderMissing?: boolean;
  /** 006:T009 (Q-C2 (a)): the student's payable programme order; none by default. */
  readonly programmeOrder?: { readonly enrollmentId: string; readonly expiresAt: Date };
  /**
   * 006:T016: the payment mode T008's «unverified in live mode» is bound over (its real entry, the
   * recipient read as `recipient`); none bound by default.
   */
  readonly paymentMode?: PaymentMode;
  /** 006:T016: what booking's programme.renew check answers, when not month 2 of the default offer. */
  readonly renew?: Partial<ProgrammeRenewTarget>;
  /** 006:T016: the renewal check's refusal, before the gateway (`first`) or under the record's locks. */
  readonly renewRefusal?: { readonly at: 'first' | 'record'; readonly error: Error };
  /** 006:T051: `terms_version` as stored now, when not the default's; a case may raise it between calls. */
  termsVersion?: string;
  /** 006:T051: when `terms_version` last changed (002:T205's day is this plus the notice days). */
  readonly termsChangedAt?: Date;
  /** 006:T061: the quotes each transaction finds, in turn; the last repeats. */
  readonly quotes?: readonly { readonly offer?: Quote; readonly assessment?: Quote }[];
  /** 006:T061: the currencies the gateway holds no integration for. */
  readonly unchargeable?: readonly string[];
  /** 006:T061 (FR-815): the confirm step's refusal of an order of 0; `unbound` for no step at all. */
  readonly zero?: Error | 'unbound';
  /** 006:T060: the fee's total in the hold's country; none by default. */
  readonly feeIn?: Money;
}

function setUp(world: World = {}) {
  const log: unknown[][] = [];
  const inserted: Parameters<CheckoutSteps['insertOrder']>[1][] = [];
  /** T101: the payee each gateway order was asked with, and whose recipient was read. */
  const payees: (CheckoutPayee | undefined)[] = [];
  /** 006:T013: the `saveCard` each gateway order was asked with (R-510). */
  const saveCards: (boolean | undefined)[] = [];
  const recipientsAsked: string[] = [];
  const readers: unknown[] = [];
  const idempotency = fakeIdempotency(log);
  let placement = 0;
  let draws = 0;
  let orders = 0;
  let checks = 0;
  let renewChecks = 0;
  let transactions = 0;
  const zeroOrders: ZeroOrder[] = [];
  /** 006:T009: what each placement was handed as payments' read of the programme orders. */
  const handed: string[] = [];
  /** 006:T056: the country each programme check was handed. */
  const claims: unknown[] = [];
  /** 006:T039: the weekly times each placement was asked. */
  const asked: (readonly string[])[] = [];
  // 006:T040 (§H 52 (3)): the preferences handed to the placement.
  const preferred: unknown[] = [];
  const steps: CheckoutSteps = {
    transaction: async (work) => {
      transactions += 1;
      return work({} as Transaction);
    },
    // T175: booking's read through the visibility predicate, as `checkoutHoldStore` reads it.
    teacherName: async (_tx, requester, teacherUserId) => {
      log.push(['teacher name', requester, teacherUserId]);
      return world.visibleName === undefined ? 'الشيخ' : world.visibleName;
    },
    placeHold: async (_tx, who, request, dependencies) => {
      // 006:T039 (rule d): the weekly times asked, one by default.
      log.push([
        'place',
        who.userId,
        request.slotIds.join(','),
        dependencies.terms.now.toISOString(),
      ]);
      asked.push(request.slotIds);
      preferred.push(request.preferences);
      // 006:T009: payments' read of the student's payable programme orders, handed in.
      handed.push(typeof dependencies.programmeOrders);
      const outcomes = world.placements ?? [heldAnswer];
      const outcome = outcomes[Math.min(placement, outcomes.length - 1)];
      placement += 1;
      if (outcome instanceof Error) throw outcome;
      return outcome ?? heldAnswer;
    },
    retryTarget: async () => {
      log.push(['read target']);
      if (world.targetError !== undefined) throw world.targetError;
      return {
        enrollment: world.retryEnrollment ?? enrollmentRow,
        hold: world.hold === undefined ? holdRow : world.hold,
        // 006:T005 (rule d): the order's kind.
        kind: world.kind ?? 'package',
      };
    },
    lockOrderTarget: async (_tx, target, stillPayable) => {
      log.push(['lock target', target.holdId, stillPayable(HOLD_EXPIRES)]);
      if (world.lockError !== undefined) throw world.lockError;
    },
    quoteOf: async (_tx, _enrollmentId, stage) => {
      // The first transaction reads before the gateway, the next under the record's locks.
      const found = world.quotes ?? [];
      const [last] = found.slice(-1);
      const quotes = found[transactions <= 1 && idempotency.runs() === 0 ? 0 : 1] ?? last;
      const fee = world.feeIn;
      if (stage === 'assessment' && fee !== undefined) return quoteOfTotal(stage, fee);
      return quotes?.[stage] ?? null;
    },
    feeInCountry: async () => {
      if (world.feeIn === undefined) return undefined;
      const total = world.feeIn;
      return {
        country: 'SA',
        currency: total.currency,
        rate: rateOfText(total.currency === 'EGP' ? '50' : '3.75'),
        egpRate: rateOfText('50'),
        discount: null,
        listUnit: total,
        unit: total,
        listTotal: total,
        total,
      };
    },
    insertZeroOrder: async (_tx, order) => {
      zeroOrders.push(order);
      log.push(['insert zero order', order.id]);
    },
    insertOrder: async (_tx, order) => {
      inserted.push(order);
      log.push(['insert order', order.id, order.gatewayOrderId, [...order.checkoutUrlEncrypted]]);
    },
    recordCancelled: async (enrollmentId, paymentId) => {
      log.push(['record failed', enrollmentId, paymentId]);
    },
    studentEnrollment: async () =>
      world.enrollment === undefined ? enrollmentRow : world.enrollment,
    orderById: async (_tx, paymentId) => ({
      id: paymentId,
      enrollmentId: ENROLLMENT,
      gatewayOrderId: 'fake_ord_recorded',
      status: world.order?.status ?? 'created',
      expiresAt: world.order?.expiresAt ?? ORDER_EXPIRES,
      checkoutUrlEncrypted: Uint8Array.from([1, 2, 3]),
    }),
    lastOrderOf: async () =>
      world.order === null
        ? null
        : {
            id: PAYMENT,
            enrollmentId: ENROLLMENT,
            gatewayOrderId: 'fake_ord_last',
            status: world.order?.status ?? 'created',
            expiresAt: world.order?.expiresAt ?? ORDER_EXPIRES,
            checkoutUrlEncrypted:
              (world.order?.status ?? 'created') === 'created' ? Uint8Array.from([1, 2, 3]) : null,
          },
    currentHold: async (_tx, who, rule) => {
      log.push(['current hold', who.userId, rule.now.toISOString(), rule.leadHours]);
      return world.current === undefined
        ? {
            holdId: HOLD,
            expiresAt: HOLD_EXPIRES,
            enrollmentId: ENROLLMENT,
            summary: heldAnswer.summary,
            firstSession: FIRST_SESSION,
            lastSession: LAST_SESSION,
          }
        : world.current;
    },
    enrollmentStatus: async () => {
      if (world.enrollment === null) throw new DomainError('NOT_FOUND');
      return { enrollmentId: ENROLLMENT, status: 'pending_payment', summary: heldAnswer.summary };
    },
    drawRowId: async () => {
      draws += 1;
      log.push(['draw', draws]);
      return draws === 1 ? PAYMENT : id(100 + draws);
    },
    payTarget: async (_tx, request, quoted) => {
      log.push(['read pay target', request.holdId, quoted.price_piasters]);
      if (world.payTargetError !== undefined) throw world.payTargetError;
      const hold = {
        id: HOLD,
        slotId: SLOT,
        studentUserId: STUDENT,
        packageId: PACKAGE,
        sessionCount: 4,
        enrollmentId: null,
        expiresAt: world.hold?.expiresAt ?? HOLD_EXPIRES,
        releasedAt: null,
      };
      // 006:T005 (rule d): the order's kind, an assessment priced by the fee.
      return world.kind === 'assessment'
        ? {
            hold,
            packageId: PACKAGE,
            teacherUserId: TEACHER,
            kind: 'assessment',
            price_piasters: null,
          }
        : {
            hold,
            packageId: PACKAGE,
            teacherUserId: TEACHER,
            kind: 'package',
            price_piasters: piasters(100_000),
          };
    },
    payoutRecipient: async (teacherUserId) => {
      recipientsAsked.push(teacherUserId);
      return world.recipient ?? null;
    },
    enrollOnHold: async (_tx, target, enrolment) => {
      log.push(['enroll', target.hold.id, enrolment.enrollmentId, enrolment.leadHours]);
      // 006:T005: the programme's reader reaches the enrolment's check under the locks.
      readers.push(await enrolment.programme?.());
      if (world.lockError !== undefined) throw world.lockError;
    },
    // 006:T009: booking's check of programme.pay, before the gateway and under the record's locks.
    programmePayTarget: async (_tx, request, dependencies) => {
      checks += 1;
      log.push(['programme check', request.studentUserId, request.enrollmentId, checks]);
      expect(typeof dependencies.orders).toBe('function');
      claims.push(request.countryClaim);
      const refused = world.programmeRefusal;
      if (refused !== undefined && (refused.at === 'first') === (checks === 1)) {
        throw refused.error;
      }
      return { ...PROGRAMME, ...world.programme };
    },
    programmeOrderOf: async (_tx, studentUserId, at) => {
      log.push(['programme order', studentUserId, at.toISOString()]);
      return world.programmeOrder ?? null;
    },
    assessmentOrderOf: async (_tx, enrollmentId) => {
      log.push(['assessment order', enrollmentId]);
      if (world.assessmentOrderMissing === true) {
        throw new Error(
          `Enrollment ${enrollmentId} has no processed assessment order with its rate`,
        );
      }
      return world.assessmentOrder ?? ASSESSMENT_ORDER;
    },
    // 006:T016: booking's check of programme.renew, before the gateway and under the record's locks.
    programmeRenewTarget: async (_tx, request, dependencies) => {
      renewChecks += 1;
      log.push([
        'renew check',
        request.studentUserId,
        request.enrollmentId,
        dependencies.earlyDays,
        typeof dependencies.orders,
        typeof dependencies.monthOrders,
        renewChecks,
      ]);
      const refused = world.renewRefusal;
      if (refused !== undefined && (refused.at === 'first') === (renewChecks === 1)) {
        throw refused.error;
      }
      return { ...RENEW, ...world.renew };
    },
  };
  const payment = {
    createCheckout: async (
      enrollmentId: string,
      gross: number,
      currency: string,
      latestExpiry: Date,
      payee?: CheckoutPayee,
      saveCard?: boolean,
    ): Promise<Checkout> => {
      payees.push(payee);
      saveCards.push(saveCard);
      log.push(['gateway create', enrollmentId, gross, currency, latestExpiry.toISOString()]);
      orders += 1;
      return {
        gatewayOrderId: `fake_ord_${String(orders)}`,
        checkoutUrl: `https://pay.example/${String(orders)}`,
        expiresAt: latestExpiry,
      };
    },
    cancelCheckout: async (gatewayOrderId: string): Promise<CancelOutcome> => {
      log.push(['gateway cancel', gatewayOrderId]);
      if (world.cancelFails === true) throw new Error('the gateway is down');
      return world.cancel ?? 'cancelled';
    },
    canCharge: (currency: string) => !(world.unchargeable ?? []).includes(currency),
  };
  const zeroStep: ZeroOrders = {
    address: 'https://api.example',
    prepare: async () => ({
      lock: async (_tx, enrollmentId) => void log.push(['zero lock', enrollmentId]),
      settle: async (_tx, paymentId) => {
        log.push(['zero settle', paymentId]);
        if (world.zero instanceof Error) throw world.zero;
      },
    }),
  };
  const cipher = {
    encrypt: (plaintext: string, column: string, rowId: string) =>
      Buffer.from(`${column}|${rowId}|${plaintext}`),
    decrypt: (_stored: Uint8Array, column: string, rowId: string) => {
      log.push(['decrypt', rowId]);
      return `https://pay.example/again/${column}/${rowId}`;
    },
  };
  const reported: Error[] = [];
  const service = new CheckoutService({
    settings: {
      read: (key, schema) => {
        if (key === 'new_bookings_enabled' && world.newBookings !== undefined) {
          return Promise.resolve(schema.parse(world.newBookings));
        }
        if (key === 'teacher_share_percent' && world.sharePercent !== undefined) {
          return Promise.resolve(schema.parse(world.sharePercent));
        }
        if (key === 'ijazah_half_release_percent' && world.halfPercent !== undefined) {
          return Promise.resolve(schema.parse(world.halfPercent));
        }
        if (key === 'assessment_teacher_share_percent' && world.assessmentPercent !== undefined) {
          return Promise.resolve(schema.parse(world.assessmentPercent));
        }
        if (
          /^assessment_price_(egypt_)?usd_cents$/.test(key) &&
          world.assessmentFee !== undefined
        ) {
          return Promise.resolve(schema.parse(world.assessmentFee));
        }
        if (key === 'programme_enabled' && world.programmeEnabled !== undefined) {
          return Promise.resolve(schema.parse(world.programmeEnabled));
        }
        if (key === 'terms_version') log.push(['terms read']);
        if (key === 'terms_version' && world.termsVersion !== undefined) {
          return Promise.resolve(schema.parse(world.termsVersion));
        }
        return settings.read(key, schema);
      },
      changedAt: async () => world.termsChangedAt ?? new Date('2026-01-01T00:00:00Z'),
    },
    idempotency: idempotency.service,
    payment,
    cipher,
    gateway: 'fake',
    now: () => world.now ?? NOW,
    report: (error) => void reported.push(error),
    steps,
    ...(world.zero === 'unbound' ? {} : { zeroOrders: zeroStep }),
    ...(world.paymentMode === undefined
      ? {}
      : {
          payee: createProgrammePayee({
            paymentMode: world.paymentMode,
            cipher: { decrypt: () => 'never decrypted here' },
            recipientOf: async (_tx, teacherUserId) => {
              log.push(['payee read', teacherUserId]);
              return world.recipient ?? null;
            },
          }),
        }),
  });
  return {
    log,
    service,
    idempotency,
    reported,
    inserted,
    zeroOrders,
    payees,
    saveCards,
    recipientsAsked,
    readers,
    handed,
    claims,
    asked,
    preferred,
  };
}

describe('the teacher share kept on the order (T104; ADR 0025 D1, SRS DEC-80, FR-PAYG-7 as amended)', () => {
  it('records the rate the setting holds when a retry creates the order, and the share it gives, rounded up', async () => {
    const { service, inserted } = setUp();
    await service.retry(student, retryInput);

    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      teacherShareRatePercent: 70,
      teacherShare_piasters: 70_000,
    });
  });

  it('records the rate and the share when a payment creates the order', async () => {
    const { service, inserted } = setUp();
    await service.pay(student, payInput);

    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      teacherShareRatePercent: 70,
      teacherShare_piasters: 70_000,
    });
  });

  it('reads the rate when the order is created, so a changed setting reaches the next order', async () => {
    const { service, inserted } = setUp({ sharePercent: 33 });
    await service.retry(student, retryInput);

    expect(inserted[0]).toMatchObject({
      teacherShareRatePercent: 33,
      teacherShare_piasters: 33_000,
    });
  });

  it('refuses a setting outside 0 to 100 before the gateway, creating no order (fails closed)', async () => {
    const { service, log, inserted } = setUp({ sharePercent: 101 });
    await expect(service.retry(student, retryInput)).rejects.toThrow();

    expect(log.some(([kind]) => kind === 'gateway create')).toBe(false);
    expect(inserted).toEqual([]);
  });
});

describe('the ijazah half kept on the order (003:T105; ADR 0025 D2, D6, SRS DEC-81; Q-4 (a))', () => {
  const ijazahEnrollment: CheckoutEnrollmentRow = {
    ...enrollmentRow,
    snapshotTrack: 'ijazah_track',
  };

  it('records the setting’s percent on an ijazah_track order a retry creates', async () => {
    const { service, inserted } = setUp({ retryEnrollment: ijazahEnrollment });
    await service.retry(student, retryInput);

    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ halfReleaseRatePercent: 25 });
  });

  it('records the percent on an ijazah_track order a payment creates, as the setting holds it now', async () => {
    const { service, inserted } = setUp({ halfPercent: 40 });
    await service.pay(student, {
      ...payInput,
      quoted: { ...payInput.quoted, track: 'ijazah_track' as const },
    });

    expect(inserted[0]).toMatchObject({ halfReleaseRatePercent: 40 });
  });

  it('records no percent on a recitation order', async () => {
    const { service, inserted } = setUp();
    await service.pay(student, payInput);
    await service.retry(student, { ...retryInput, idempotencyKey: id(99) });

    expect(inserted).toHaveLength(2);
    expect(inserted.map((order) => order.halfReleaseRatePercent)).toEqual([null, null]);
  });

  it('refuses a setting outside 0 to 100 on an ijazah_track order before the gateway (fails closed)', async () => {
    const { service, log, inserted } = setUp({
      retryEnrollment: ijazahEnrollment,
      halfPercent: 101,
    });
    await expect(service.retry(student, retryInput)).rejects.toThrow();

    expect(log.some(([kind]) => kind === 'gateway create')).toBe(false);
    expect(inserted).toEqual([]);
  });
});

async function refusal(promise: Promise<unknown>): Promise<DomainError> {
  return promise.then(
    () => {
      throw new Error('expected a refusal');
    },
    (error: unknown) => {
      if (!(error instanceof DomainError)) throw error;
      return error;
    },
  );
}

const holdInput = { packageId: PACKAGE, slotId: SLOT, idempotencyKey: KEY };
const retryInput = { enrollmentId: ENROLLMENT, idempotencyKey: KEY };
const payable = () =>
  new PayableCheckout(id(61), {
    paymentId: id(72),
    gatewayOrderId: 'fake_ord_previous',
    expiresAt: ORDER_EXPIRES,
  });

describe("the teacher's share split to the payee (T101; ADR 0025 D2, SRS DEC-80, Q-B2 (a))", () => {
  it("asks a retry's order to split the share to the teacher's verified recipient", async () => {
    const { service, payees, recipientsAsked } = setUp({ recipient: 'rcp_teacher_verified' });
    await service.retry(student, retryInput);

    expect(recipientsAsked).toEqual([TEACHER]);
    expect(payees).toEqual([{ recipientRef: 'rcp_teacher_verified', share_minor: 70_000 }]);
  });

  it("asks a payment's order to split the share at the setting's rate", async () => {
    const { service, payees, recipientsAsked } = setUp({
      recipient: 'rcp_teacher_verified',
      sharePercent: 33,
    });
    await service.pay(student, payInput);

    expect(recipientsAsked).toEqual([TEACHER]);
    expect(payees).toEqual([{ recipientRef: 'rcp_teacher_verified', share_minor: 33_000 }]);
  });

  it('asks for no split when the teacher has no verified recipient (live mode refuses it at the gateway)', async () => {
    const { service, payees, inserted } = setUp({ recipient: null });
    await service.retry(student, retryInput);

    expect(payees).toEqual([undefined]);
    expect(inserted).toHaveLength(1);
  });
});

describe('checkout.hold (FR-BOOK-12, FR-357)', () => {
  it('answers the hold as the contract writes it', async () => {
    const { service } = setUp();
    await expect(service.hold(student, holdInput)).resolves.toEqual({
      holdId: HOLD,
      expiresAt: HOLD_EXPIRES.toISOString(),
      payBy: ORDER_EXPIRES.toISOString(),
      summary: heldAnswer.summary,
      firstSession: { localDate: '2026-11-05', startsAt: '2026-11-05T07:00:00.000Z' },
      lastSession: { localDate: '2026-11-26', startsAt: '2026-11-26T07:00:00.000Z' },
    });
  });

  it('answers a completed key’s outcome without placing anything again, the teacher’s name read again through visibility (T175)', async () => {
    const { service, log } = setUp();
    const first = await service.hold(student, holdInput);
    log.length = 0;
    await expect(service.hold(student, holdInput)).resolves.toEqual(first);
    expect(log).toEqual([
      ['key read', 'checkout.hold'],
      ['teacher name', 'female', TEACHER],
    ]);
  });

  // T175 (R1a; the note under T175, (1)): the key stores everything but the teacher's name.
  it('stores the hold without the teacher’s name (T175)', async () => {
    const { service, idempotency } = setUp();
    await service.hold(student, holdInput);
    const stored = idempotency.stored.get(`checkout.hold:${KEY}`);
    expect(stored).toEqual({
      holdId: HOLD,
      expiresAt: HOLD_EXPIRES.toISOString(),
      payBy: ORDER_EXPIRES.toISOString(),
      summary: { ...heldAnswer.summary, teacher: { teacherId: TEACHER } },
      firstSession: { localDate: '2026-11-05', startsAt: '2026-11-05T07:00:00.000Z' },
      lastSession: { localDate: '2026-11-26', startsAt: '2026-11-26T07:00:00.000Z' },
    });
    expect(JSON.stringify(stored)).not.toContain('الشيخ');
  });

  it('answers a replay NOT_FOUND once the teacher is no longer visible to the student (T175)', async () => {
    // The first call answers the name the placement read; the replay reads it again, and none is.
    const { service } = setUp({ visibleName: null });
    await service.hold(student, holdInput);
    const error = await refusal(service.hold(student, holdInput));
    expect(error.code).toBe('NOT_FOUND');
  });

  it('answers a duplicate that committed first with the name read again through visibility (T175)', async () => {
    const { service, idempotency, log } = setUp({ visibleName: 'الشيخ الآن' });
    const { idempotency: firstKeys, service: first } = setUp();
    await first.hold(student, holdInput);
    const competitor = firstKeys.stored.get(`checkout.hold:${KEY}`);
    if (competitor === undefined) throw new Error('no stored outcome');
    idempotency.duplicateFirst(competitor);
    const answer = await service.hold(student, holdInput);
    expect(answer.summary.teacher).toEqual({ teacherId: TEACHER, displayName: 'الشيخ الآن' });
    expect(log).toContainEqual(['teacher name', 'female', TEACHER]);
  });

  it('(b) cancels the previous payable order outside any transaction, records it failed, then holds again', async () => {
    const { service, log } = setUp({ placements: [payable(), heldAnswer] });
    await expect(service.hold(student, holdInput)).resolves.toMatchObject({ holdId: HOLD });
    expect(log.filter(([kind]) => kind !== 'place')).toEqual([
      ['key read', 'checkout.hold'],
      ['transaction'],
      ['gateway cancel', 'fake_ord_previous'],
      ['record failed', id(61), id(72)],
      ['transaction'],
      ['commit'],
    ]);
  });

  it.each(['paid', 'in_progress'] as const)(
    '(b) refuses PREVIOUS_CHECKOUT as processing when the gateway answers %s, writing nothing',
    async (outcome) => {
      const { service, log } = setUp({ placements: [payable()], cancel: outcome });
      const error = await refusal(service.hold(student, holdInput));
      expect(error.code).toBe('PREVIOUS_CHECKOUT');
      expect(error.details).toEqual([
        { path: 'enrollmentId', code: id(61) },
        { path: 'state', code: 'processing' },
      ]);
      expect(log.some(([kind]) => kind === 'record failed' || kind === 'commit')).toBe(false);
    },
  );

  it('(c) refuses PREVIOUS_CHECKOUT as payable, with the time left, when the gateway offers no cancellation', async () => {
    const { service, log } = setUp({ placements: [payable()], cancel: 'unsupported' });
    const error = await refusal(service.hold(student, holdInput));
    expect(error.details).toEqual([
      { path: 'enrollmentId', code: id(61) },
      { path: 'state', code: 'payable' },
      { path: 'expiresAt', code: ORDER_EXPIRES.toISOString() },
    ]);
    expect(log.some(([kind]) => kind === 'record failed' || kind === 'commit')).toBe(false);
  });

  it('stops when the order it recorded failed comes back payable, rather than loop', async () => {
    const { service } = setUp({ placements: [payable()] });
    await expect(service.hold(student, holdInput)).rejects.toThrow(/came back payable/);
  });
});

// 002:T250 (SRS §3.14, DEC-165): the switch of every new booking.
describe('checkout while new bookings are off (002:T250)', () => {
  const FEATURE_OFF = [
    { path: 'cause', code: 'feature_off' },
    { path: 'switch', code: 'new_bookings' },
  ];

  it('hold: refused before anything is placed or a previous order cancelled', async () => {
    const { service, log } = setUp({ newBookings: 0, placements: [payable(), heldAnswer] });
    const refused = await refusal(service.hold(student, holdInput));
    expect([refused.code, refused.details]).toEqual(['CONFLICT', FEATURE_OFF]);
    expect(log).toEqual([['key read', 'checkout.hold']]);
  });

  it('pay: refused before the gateway, nothing read of the hold and nothing written', async () => {
    const { service, log, inserted } = setUp({ newBookings: 0 });
    const refused = await refusal(service.pay(student, payInput));
    expect([refused.code, refused.details]).toEqual(['CONFLICT', FEATURE_OFF]);
    expect(log).toEqual([['key read', 'checkout.pay']]);
    expect(inserted).toEqual([]);
  });

  it('a hold and a payment already answered are answered again with the switch off since', async () => {
    const world: World = {};
    const { service } = setUp(world);
    const held = await service.hold(student, holdInput);
    const paid = await service.pay(student, payInput);
    world.newBookings = 0;
    await expect(service.hold(student, holdInput)).resolves.toEqual(held);
    await expect(service.pay(student, payInput)).resolves.toMatchObject({
      enrollmentId: paid.enrollmentId,
    });
  });

  it('a running subscription is untouched: the retry of an order, a programme’s payment and its next month each reach the gateway', async () => {
    const asked = { enrollmentId: ENROLLMENT, saveCard: false, idempotencyKey: KEY };
    const quiet = { info: () => undefined };
    const [retry, first, month] = [
      setUp({ newBookings: 0 }),
      setUp({ newBookings: 0 }),
      setUp({ newBookings: 0 }),
    ];
    await retry.service.retry(student, retryInput);
    await first.service.programmePay(student, { ...asked, plan: 'in_full' }, quiet);
    await month.service.programmeRenew(student, asked, quiet);
    for (const { log } of [retry, first, month]) {
      expect(log.filter(([kind]) => kind === 'gateway create')).toHaveLength(1);
    }
  });
});

describe('checkout.retry (FR-356, FR-357, ARCHITECTURE §8.1)', () => {
  it('creates the order outside any transaction, no later than the hold’s expiry minus the grace, then records it with its address encrypted to its row', async () => {
    const { service, log } = setUp();
    await expect(service.retry(student, retryInput)).resolves.toEqual({
      checkoutUrl: 'https://pay.example/1',
      orderExpiresAt: ORDER_EXPIRES.toISOString(),
    });
    const encrypted = [...Buffer.from(`${CHECKOUT_URL_COLUMN}|${PAYMENT}|https://pay.example/1`)];
    expect(log).toEqual([
      ['key read', 'checkout.retry'],
      ['read target'],
      ['draw', 1],
      ['gateway create', ENROLLMENT, piasters(100_000), 'EGP', ORDER_EXPIRES.toISOString()],
      ['transaction'],
      ['lock target', HOLD, true],
      ['insert order', PAYMENT, 'fake_ord_1', encrypted],
      ['commit'],
    ]);
  });

  it('answers a completed key by reading the address again under continue’s conditions, calling no gateway', async () => {
    const { service, log } = setUp();
    await service.retry(student, retryInput);
    log.length = 0;
    await expect(service.retry(student, retryInput)).resolves.toEqual({
      checkoutUrl: `https://pay.example/again/${CHECKOUT_URL_COLUMN}/${PAYMENT}`,
      orderExpiresAt: ORDER_EXPIRES.toISOString(),
    });
    expect(log).toEqual([
      ['key read', 'checkout.retry'],
      ['decrypt', PAYMENT],
    ]);
  });

  it('answers a completed key ORDER_NOT_PAYABLE once its order is no longer payable', async () => {
    for (const order of [
      { status: 'paid' as const, expiresAt: ORDER_EXPIRES },
      { status: 'created' as const, expiresAt: NOW },
    ]) {
      const { service } = setUp({ order });
      await service.retry(student, retryInput);
      const error = await refusal(service.retry(student, retryInput));
      expect(error.code).toBe('ORDER_NOT_PAYABLE');
    }
  });

  it('answers NOT_FOUND for another student’s enrollment, calling no gateway and writing nothing', async () => {
    const { service, log } = setUp({ targetError: new DomainError('NOT_FOUND') });
    const error = await refusal(service.retry(student, retryInput));
    expect(error.code).toBe('NOT_FOUND');
    expect(log.some(([kind]) => kind === 'gateway create' || kind === 'transaction')).toBe(false);
  });

  it.each([
    ['no active hold', { hold: null }],
    ['the hold’s expiry minus the grace already past', { now: new Date('2026-11-03T08:10:00Z') }],
  ])('refuses ORDER_NOT_PAYABLE with %s, calling no gateway', async (_name, world) => {
    const { service, log } = setUp(world);
    const error = await refusal(service.retry(student, retryInput));
    expect(error.code).toBe('ORDER_NOT_PAYABLE');
    expect(log.some(([kind]) => kind === 'gateway create')).toBe(false);
  });

  it('cancels the new order at the gateway when the transaction refuses it, and answers the refusal', async () => {
    const { service, log } = setUp({ lockError: new DomainError('ORDER_NOT_PAYABLE') });
    const error = await refusal(service.retry(student, retryInput));
    expect(error.code).toBe('ORDER_NOT_PAYABLE');
    expect(log.at(-1)).toEqual(['gateway cancel', 'fake_ord_1']);
    expect(log.some(([kind]) => kind === 'insert order')).toBe(false);
  });

  it('when a duplicate with the same key committed first, answers its outcome and cancels the extra order', async () => {
    const { service, log, idempotency } = setUp();
    idempotency.duplicateFirst({
      paymentId: OTHER_PAYMENT,
      orderExpiresAt: ORDER_EXPIRES.toISOString(),
    });
    await expect(service.retry(student, retryInput)).resolves.toEqual({
      checkoutUrl: `https://pay.example/again/${CHECKOUT_URL_COLUMN}/${OTHER_PAYMENT}`,
      orderExpiresAt: ORDER_EXPIRES.toISOString(),
    });
    expect(log.some(([kind]) => kind === 'insert order')).toBe(false);
    expect(log).toContainEqual(['gateway cancel', 'fake_ord_1']);
  });

  it('reports a cancellation the gateway failed, and still answers the refusal it had', async () => {
    const { service, reported } = setUp({
      lockError: new DomainError('ORDER_NOT_PAYABLE'),
      cancelFails: true,
    });
    const error = await refusal(service.retry(student, retryInput));
    expect(error.code).toBe('ORDER_NOT_PAYABLE');
    expect(reported.map(({ message }) => message)).toEqual(['the gateway is down']);
  });
});

const payInput = {
  holdId: HOLD,
  quoted: {
    price_piasters: 100_000,
    sessionCount: 4,
    sessionDurationMinutes: 60 as const,
    track: 'recitation' as const,
  },
  idempotencyKey: KEY,
};
const ENROLLMENT_DRAWN = PAYMENT;
const PAYMENT_DRAWN = id(102);

describe('checkout.pay (FR-354, FR-355, FR-357; the owner’s decisions of 2026-11-03)', () => {
  it('draws the enrollment’s id first, hands it to the gateway outside any transaction, then writes the enrollment and records the order in one', async () => {
    const { service, log } = setUp();
    await expect(service.pay(student, payInput)).resolves.toEqual({
      enrollmentId: ENROLLMENT_DRAWN,
      checkoutUrl: 'https://pay.example/1',
      orderExpiresAt: ORDER_EXPIRES.toISOString(),
    });
    const encrypted = [
      ...Buffer.from(`${CHECKOUT_URL_COLUMN}|${PAYMENT_DRAWN}|https://pay.example/1`),
    ];
    expect(log).toEqual([
      ['key read', 'checkout.pay'],
      ['read pay target', HOLD, 100_000],
      ['draw', 1],
      ['draw', 2],
      ['gateway create', ENROLLMENT_DRAWN, piasters(100_000), 'EGP', ORDER_EXPIRES.toISOString()],
      ['transaction'],
      ['enroll', HOLD, ENROLLMENT_DRAWN, 24],
      ['insert order', PAYMENT_DRAWN, 'fake_ord_1', encrypted],
      ['commit'],
    ]);
  });

  it.each([
    ['SUMMARY_CHANGED', new DomainError('SUMMARY_CHANGED')],
    ['NOT_FOUND', new DomainError('NOT_FOUND')],
    ['HOLD_EXPIRED', new DomainError('HOLD_EXPIRED')],
  ])('refuses %s before the gateway: no order created and nothing written', async (code, error) => {
    const { service, log } = setUp({ payTargetError: error });
    const refused = await refusal(service.pay(student, payInput));
    expect(refused.code).toBe(code);
    expect(log.some(([kind]) => kind === 'gateway create' || kind === 'transaction')).toBe(false);
  });

  it('refuses HOLD_EXPIRED past the hold’s expiry minus the grace, calling no gateway', async () => {
    const { service, log } = setUp({ now: new Date('2026-11-03T08:10:00Z') });
    const refused = await refusal(service.pay(student, payInput));
    expect(refused.code).toBe('HOLD_EXPIRED');
    expect(log.some(([kind]) => kind === 'gateway create')).toBe(false);
  });

  it('accepts Pay until payBy as checkout.hold answered it, and the order expires at that instant (FR-355, FR-358)', async () => {
    const { service: holding } = setUp();
    const { payBy } = await holding.hold(student, holdInput);
    const justBefore = new Date(addSeconds(new Date(payBy), -1));
    const { service, log } = setUp({ now: justBefore });
    const answer = await service.pay(student, payInput);
    expect(answer.orderExpiresAt).toBe(payBy);
    expect(log).toContainEqual([
      'gateway create',
      ENROLLMENT_DRAWN,
      piasters(100_000),
      'EGP',
      payBy,
    ]);
  });

  it.each([
    ['at payBy', 0],
    ['one second after payBy', 1],
  ])('refuses HOLD_EXPIRED %s, calling no gateway', async (_when, after) => {
    const { service: holding } = setUp();
    const { payBy } = await holding.hold(student, holdInput);
    const { service, log } = setUp({ now: new Date(addSeconds(new Date(payBy), after)) });
    const refused = await refusal(service.pay(student, payInput));
    expect(refused.code).toBe('HOLD_EXPIRED');
    expect(log.some(([kind]) => kind === 'gateway create' || kind === 'transaction')).toBe(false);
  });

  it('cancels the order at the gateway when the summary changed under the locks, and answers SUMMARY_CHANGED', async () => {
    const { service, log } = setUp({ lockError: new DomainError('SUMMARY_CHANGED') });
    const refused = await refusal(service.pay(student, payInput));
    expect(refused.code).toBe('SUMMARY_CHANGED');
    expect(log.some(([kind]) => kind === 'insert order')).toBe(false);
    expect(log.at(-1)).toEqual(['gateway cancel', 'fake_ord_1']);
  });

  it('two calls with one key at the same moment: one enrollment, one address, the extra order cancelled at the gateway', async () => {
    const { service, log, idempotency } = setUp();
    idempotency.duplicateFirst({
      enrollmentId: ENROLLMENT,
      paymentId: OTHER_PAYMENT,
      orderExpiresAt: ORDER_EXPIRES.toISOString(),
    });
    await expect(service.pay(student, payInput)).resolves.toEqual({
      enrollmentId: ENROLLMENT,
      checkoutUrl: `https://pay.example/again/${CHECKOUT_URL_COLUMN}/${OTHER_PAYMENT}`,
      orderExpiresAt: ORDER_EXPIRES.toISOString(),
    });
    expect(log.some(([kind]) => kind === 'enroll' || kind === 'insert order')).toBe(false);
    expect(log).toContainEqual(['gateway cancel', 'fake_ord_1']);
  });

  it('answers a completed key’s enrollment and the address read again, calling no gateway', async () => {
    const { service, log } = setUp();
    await service.pay(student, payInput);
    log.length = 0;
    await expect(service.pay(student, payInput)).resolves.toEqual({
      enrollmentId: ENROLLMENT_DRAWN,
      checkoutUrl: `https://pay.example/again/${CHECKOUT_URL_COLUMN}/${PAYMENT_DRAWN}`,
      orderExpiresAt: ORDER_EXPIRES.toISOString(),
    });
    expect(log).toEqual([
      ['key read', 'checkout.pay'],
      ['decrypt', PAYMENT_DRAWN],
    ]);
  });
});

describe('checkout.current: what CheckoutPrevious shows (FR-BOOK-12 (c), T037)', () => {
  it('answers no hold as an empty answer', async () => {
    const { service } = setUp({ current: null });
    await expect(service.current(student)).resolves.toEqual({});
  });

  it('answers a hold before Pay without an order', async () => {
    const { service } = setUp({
      current: {
        holdId: HOLD,
        expiresAt: HOLD_EXPIRES,
        enrollmentId: null,
        summary: heldAnswer.summary,
        firstSession: FIRST_SESSION,
        lastSession: LAST_SESSION,
      },
    });
    await expect(service.current(student)).resolves.toEqual({
      hold: {
        holdId: HOLD,
        expiresAt: HOLD_EXPIRES.toISOString(),
        payBy: ORDER_EXPIRES.toISOString(),
        summary: heldAnswer.summary,
        firstSession: FIRST_SESSION,
        lastSession: LAST_SESSION,
      },
    });
  });

  // 002:T236 (the owner's round 2, 1): booking's weekly times and assessment, passed on as read.
  it('answers the hold’s weekly times and its assessment as booking reads them', async () => {
    const weeklyTimes = [
      {
        slotId: HOLD,
        dayOfWeek: 6,
        startTimeLocal: '10:00',
        startsAt: FIRST_SESSION.startsAt,
      },
    ];
    const { service } = setUp({
      current: {
        holdId: HOLD,
        expiresAt: HOLD_EXPIRES,
        enrollmentId: null,
        summary: heldAnswer.summary,
        firstSession: FIRST_SESSION,
        lastSession: FIRST_SESSION,
        weeklyTimes,
        assessment: FIRST_SESSION,
      },
    });
    const answer = await service.current(student);
    expect(answer.hold?.weeklyTimes).toEqual(weeklyTimes);
    expect(answer.hold?.assessment).toEqual(FIRST_SESSION);
  });

  it('answers the first and last session booking previews from now with the lead setting (FR-386, T085)', async () => {
    const { service, log } = setUp();
    const answer = await service.current(student);
    expect(answer.hold?.firstSession).toEqual(FIRST_SESSION);
    expect(answer.hold?.lastSession).toEqual(LAST_SESSION);
    expect(log).toContainEqual(['current hold', STUDENT, NOW.toISOString(), 24]);
  });

  it.each([
    [
      'a created order before its expiry',
      { status: 'created' as const, expiresAt: ORDER_EXPIRES },
      true,
    ],
    ['a created order past its expiry', { status: 'created' as const, expiresAt: NOW }, false],
    ['a paid order', { status: 'paid' as const, expiresAt: ORDER_EXPIRES }, false],
    ['a failed order', { status: 'failed' as const, expiresAt: ORDER_EXPIRES }, false],
  ])('answers %s with canContinue %s, decrypting nothing', async (_name, order, canContinue) => {
    const { service, log } = setUp({ order });
    await expect(service.current(student)).resolves.toEqual({
      hold: {
        holdId: HOLD,
        expiresAt: HOLD_EXPIRES.toISOString(),
        payBy: ORDER_EXPIRES.toISOString(),
        enrollmentId: ENROLLMENT,
        summary: heldAnswer.summary,
        firstSession: FIRST_SESSION,
        lastSession: LAST_SESSION,
        lastOrder: { status: order.status, expiresAt: order.expiresAt.toISOString(), canContinue },
      },
    });
    expect(log.some(([kind]) => kind === 'decrypt')).toBe(false);
  });
});

describe('checkout.continue: the payable order’s page again (data-model §2.4.1, T037)', () => {
  it('decrypts the address of a created order before its expiry, for the student who owns it', async () => {
    const { service, log } = setUp();
    await expect(service.continue(student, { enrollmentId: ENROLLMENT })).resolves.toEqual({
      checkoutUrl: `https://pay.example/again/${CHECKOUT_URL_COLUMN}/${PAYMENT}`,
      orderExpiresAt: ORDER_EXPIRES.toISOString(),
    });
    expect(log).toContainEqual(['decrypt', PAYMENT]);
  });

  it('answers another student’s enrollment NOT_FOUND, decrypting nothing (M3)', async () => {
    const { service, log } = setUp({ enrollment: null });
    const error = await refusal(service.continue(student, { enrollmentId: ENROLLMENT }));
    expect(error.code).toBe('NOT_FOUND');
    expect(log.some(([kind]) => kind === 'decrypt')).toBe(false);
  });

  it.each([
    ['paid', { status: 'paid' as const, expiresAt: ORDER_EXPIRES }],
    ['failed', { status: 'failed' as const, expiresAt: ORDER_EXPIRES }],
    ['expired', { status: 'expired' as const, expiresAt: ORDER_EXPIRES }],
    ['created past its expires_at', { status: 'created' as const, expiresAt: NOW }],
    ['missing', null],
  ])('answers an order %s ORDER_NOT_PAYABLE, decrypting nothing', async (_name, order) => {
    const { service, log } = setUp({ order });
    const error = await refusal(service.continue(student, { enrollmentId: ENROLLMENT }));
    expect(error.code).toBe('ORDER_NOT_PAYABLE');
    expect(log.some(([kind]) => kind === 'decrypt')).toBe(false);
  });
});

describe('checkout.status: the enrollment as the server holds it (FR-380 to FR-386, T037)', () => {
  it('answers the status, the summary and the last order with its reference', async () => {
    const { service, log } = setUp({ order: { status: 'failed', expiresAt: ORDER_EXPIRES } });
    await expect(service.status(student, { enrollmentId: ENROLLMENT })).resolves.toEqual({
      status: 'pending_payment',
      summary: heldAnswer.summary,
      lastOrder: { status: 'failed', reference: 'fake_ord_last' },
    });
    expect(log.some(([kind]) => kind === 'decrypt')).toBe(false);
  });

  it('answers another student’s enrollment NOT_FOUND (M3)', async () => {
    const { service } = setUp({ enrollment: null });
    const error = await refusal(service.status(student, { enrollmentId: ENROLLMENT }));
    expect(error.code).toBe('NOT_FOUND');
  });
});

describe('the order’s kind (006:T005; FR-701, FR-702, R-504, R-511)', () => {
  const assessmentQuote = {
    ...payInput,
    quoted: {
      price_piasters: 20_000,
      sessionCount: 1,
      sessionDurationMinutes: 30 as const,
      track: 'ijazah_track' as const,
    },
  };

  it('records a package’s order as `package`, at its total, on Pay and on Retry', async () => {
    const { service, inserted } = setUp();
    await service.pay(student, payInput);
    await service.retry(student, { enrollmentId: ENROLLMENT, idempotencyKey: KEY });
    expect(inserted.map((order) => order.kind)).toEqual(['package', 'package']);
    expect(inserted.map((order) => order.gross_piasters)).toEqual([100_000, 100_000]);
  });

  it('records a programme package’s Pay as an `assessment` at the fee, with the rate and the 25 % read as today', async () => {
    const { service, inserted, log, readers } = setUp({ kind: 'assessment' });
    await service.pay(student, assessmentQuote);
    expect(inserted).toEqual([
      expect.objectContaining({
        kind: 'assessment',
        gross_piasters: 20_000,
        teacherShareRatePercent: 70,
        teacherShare_piasters: 14_000,
        halfReleaseRatePercent: 25,
      }),
    ]);
    expect(log).toContainEqual([
      'gateway create',
      ENROLLMENT_DRAWN,
      20_000,
      'EGP',
      ORDER_EXPIRES.toISOString(),
    ]);
    expect(readers).toEqual([
      {
        open: true,
        assessmentPrice_piasters: 20_000,
        assessmentFees: { egypt_usd_cents: 400, abroad_usd_cents: 400 },
        assessmentDurationMinutes: 30,
      },
    ]);
  });

  it('006:T060: an assessment held in Egypt is charged the fee as it is priced there', async () => {
    const { service, inserted } = setUp({
      kind: 'assessment',
      feeIn: money('EGP', 10_000),
    });
    const price = { currency: 'EGP' as const, amount_minor: 10_000 };
    const quoted = { ...assessmentQuote.quoted, price_piasters: 10_000, price };
    await service.pay(student, { ...assessmentQuote, quoted });
    expect(inserted.map((order) => order.gross_piasters)).toEqual([10_000]);
  });

  it('006:T061: an assessment is charged in the student’s currency, on Pay and on Retry, its split in it too', async () => {
    const price = { currency: 'SAR' as const, amount_minor: 1_125 };
    const recipient = 'rcp_teacher_verified';
    const pays = setUp({ kind: 'assessment', feeIn: money('SAR', 1_125), recipient });
    const quoted = { ...assessmentQuote.quoted, price_piasters: 15_000, price };
    await pays.service.pay(student, { ...assessmentQuote, quoted });
    const retries = setUp({ kind: 'assessment', quotes: [SAUDI], recipient });
    await retries.service.retry(student, { enrollmentId: ENROLLMENT, idempotencyKey: KEY });
    for (const { log, inserted, payees } of [pays, retries]) {
      const [created] = log.filter(([kind]) => kind === 'gateway create');
      expect(created?.slice(2, 4)).toEqual([1_125, 'SAR']);
      expect(payees).toEqual([{ recipientRef: recipient, share_minor: 788 }]);
      expect(inserted).toEqual([
        expect.objectContaining({
          kind: 'assessment',
          currency: 'SAR',
          charged_minor: 1_125,
          instalmentFee_minor: 0,
          teacherShare_minor: 788,
          gross_piasters: null,
          teacherShare_piasters: null,
        }),
      ]);
    }
  });

  it('006:T067: a currency the gateway holds no integration for, nor one for the pound, is refused before it', async () => {
    const asked = { enrollmentId: ENROLLMENT, saveCard: false, idempotencyKey: KEY };
    const quiet = { info: () => undefined };
    const world = { quotes: [SAUDI], unchargeable: ['SAR', 'EGP'] } as const;
    const retry = setUp({ ...world, kind: 'assessment' });
    const first = setUp(world);
    const month = setUp(world);
    for (const [{ log, inserted }, call] of [
      [retry, retry.service.retry(student, { enrollmentId: ENROLLMENT, idempotencyKey: KEY })],
      [first, first.service.programmePay(student, { ...asked, plan: 'in_full' }, quiet)],
      [month, month.service.programmeRenew(student, asked, quiet)],
    ] as const) {
      const refused = await refusal(call);
      expect([refused.code, refused.details]).toEqual([
        'CONFLICT',
        [{ path: 'cause', code: 'currency_not_chargeable' }],
      ]);
      expect(log.some(([kind]) => kind === 'gateway create')).toBe(false);
      expect(inserted).toEqual([]);
    }
  });

  it('006:T061: a quote written anew before the order’s record is refused with the new amount, the order cancelled', async () => {
    const repriced = { assessment: quoteOfTotal('assessment', money('EGP', 7_500)) };
    const { service, inserted, log } = setUp({ kind: 'assessment', quotes: [SAUDI, repriced] });
    const refused = await refusal(
      service.retry(student, { enrollmentId: ENROLLMENT, idempotencyKey: KEY }),
    );
    expect([refused.code, refused.details]).toEqual([
      'SUMMARY_CHANGED',
      [{ path: 'summary.price', code: 'EGP 7500' }],
    ]);
    expect(inserted).toEqual([]);
    expect(log.some(([kind]) => kind === 'gateway cancel')).toBe(true);
  });

  describe('006:T061 (FR-807, FR-811): a programme off its frozen quotes', () => {
    const quiet = { info: () => undefined };
    const asked = { enrollmentId: ENROLLMENT, saveCard: false, idempotencyKey: KEY };
    // 750.00 SAR less 2.00 as paid: 748.00 in full, ten months of 74.80 with 1.20 the fee in each.
    const quotes = [
      { offer: SAUDI.offer, assessment: quoteOfTotal('assessment', money('SAR', 200)) },
    ];

    it('in full the rest with no fee; by month the fee in it, the first payment and a later one alike', async () => {
      const full = setUp({ quotes });
      await full.service.programmePay(student, { ...asked, plan: 'in_full' }, quiet);
      expect(full.inserted[0]).toMatchObject({
        kind: 'rest_in_full',
        currency: 'SAR',
        charged_minor: 74_800,
        instalmentFee_minor: 0,
        teacherShare_minor: 52_360,
      });
      const first = setUp({ quotes });
      await first.service.programmePay(student, { ...asked, plan: 'monthly' }, quiet);
      const later = setUp({ quotes });
      await later.service.programmeRenew(student, asked, quiet);
      for (const { inserted } of [first, later]) {
        expect(inserted[0]).toMatchObject({
          kind: 'instalment',
          currency: 'SAR',
          charged_minor: 7_600,
          instalmentFee_minor: 120,
          teacherShare_minor: 5_236,
        });
      }
    });

    it('takes the assessment off only where it was paid', async () => {
      const { service, inserted } = setUp({ quotes, programme: { assessmentKind: 'free' } });
      await service.programmePay(student, { ...asked, plan: 'in_full' }, quiet);
      expect(inserted[0]).toMatchObject({ charged_minor: 75_000 });
    });

    it('the consent’s amount is the first charge, in its currency; the pounds of old are not it', async () => {
      const consents = (amount: MoneyAmount) => ({
        autoRenew: { textVersion: '2026-12-16', amount },
        terms: { termsVersion: '2026-12' },
      });
      const send = (sent: object) =>
        setUp({ quotes }).service.programmePay(
          student,
          { ...asked, plan: 'monthly', saveCard: true, consents: sent },
          quiet,
        );
      await send(consents({ currency: 'SAR', amount_minor: 7_600 }));
      for (const [sent, code] of [
        [consents({ currency: 'SAR', amount_minor: 7_480 }), 'consent_outdated'],
        [consents({ currency: 'EGP', amount_minor: 7_600 }), 'consent_outdated'],
        [consentsOf(7_600), 'consent_outdated'],
        [
          { autoRenew: { textVersion: '2026-12-16' }, terms: { termsVersion: '2026-12' } },
          'consent_required',
        ],
        [
          {
            autoRenew: {
              textVersion: '2026-12-13',
              amount: { currency: 'SAR', amount_minor: 7_600 },
            },
            terms: { termsVersion: '2026-12' },
          },
          'consent_outdated',
        ],
      ] as const) {
        expect((await refusal(send(sent))).details).toEqual([{ path: 'cause', code }]);
      }
    });

    // 006:T067 (SRS DEC-154, FR-PRICE-13; ADR 0032 D4): 76.00 SAR asked for as its 1,013.33 EGP.
    it('with the pound’s integration alone: the consent is to the amount shown, the gateway asked in pounds', async () => {
      const consents = (amount: MoneyAmount) => ({
        autoRenew: { textVersion: '2026-12-16', amount },
        terms: { termsVersion: '2026-12' },
      });
      const monthly = (sent: object) => {
        const made = setUp({ quotes, unchargeable: ['SAR'], recipient: 'rcp' });
        return {
          ...made,
          call: made.service.programmePay(
            student,
            { ...asked, plan: 'monthly', saveCard: true, consents: sent },
            quiet,
          ),
        };
      };
      const { call, log, inserted, payees } = monthly(
        consents({ currency: 'SAR', amount_minor: 7_600 }),
      );
      await call;
      const [created] = log.filter(([kind]) => kind === 'gateway create');
      expect(created?.slice(2, 4)).toEqual([101_333, 'EGP']);
      expect(payees).toEqual([{ recipientRef: 'rcp', share_minor: 69_814 }]);
      expect(inserted).toEqual([
        expect.objectContaining({
          currency: 'EGP',
          charged_minor: 101_333,
          instalmentFee_minor: 1_600,
          gross_piasters: 101_333,
          teacherShare_piasters: 69_814,
          shown: money('SAR', 7_600),
        }),
      ]);
      const inPounds = monthly(consents({ currency: 'EGP', amount_minor: 101_333 }));
      expect((await refusal(inPounds.call)).details).toEqual([
        { path: 'cause', code: 'consent_outdated' },
      ]);
    });

    it('the pound’s rate moved before the order’s record, the amount shown the same: refused, the order cancelled', async () => {
      const [price] = quotes;
      const moved = { ...price, offer: { ...SAUDI.offer, egpRate: rateOfText('51') } };
      const pay = (unchargeable: readonly string[]) => {
        const made = setUp({ quotes: [price!, moved], unchargeable });
        const call = made.service.programmePay(student, { ...asked, plan: 'in_full' }, quiet);
        return { ...made, call };
      };
      const { call, inserted, log } = pay(['SAR']);
      const refused = await refusal(call);
      expect([refused.code, refused.details]).toEqual([
        'SUMMARY_CHANGED',
        [{ path: 'summary.price', code: 'SAR 74800' }],
      ]);
      expect(inserted).toEqual([]);
      expect(log.some(([kind]) => kind === 'gateway cancel')).toBe(true);
      // Charged in its own currency, the pounds are the gateway's to say: as before.
      const own = pay([]);
      await own.call;
      expect(own.inserted).toHaveLength(1);
    });

    it('a rest that does not split is refused by month', async () => {
      const small = [{ offer: quoteOfTotal('offer', money('SAR', 0)) }];
      const pay = setUp({ quotes: small }).service.programmePay(
        student,
        { ...asked, plan: 'monthly' },
        quiet,
      );
      expect((await refusal(pay)).details).toEqual([{ path: 'cause', code: 'in_full_only' }]);
      const renew = setUp({ quotes: small }).service.programmeRenew(student, asked, quiet);
      expect((await refusal(renew)).details).toEqual([{ path: 'cause', code: 'nothing_due' }]);
    });
  });

  describe('006:T061 (FR-815; ADR 0031 D7): an order of 0', () => {
    const quiet = { info: () => undefined };
    const quotes = [{ offer: quoteOfTotal('offer', money('SAR', 0)) }];
    const rest = {
      enrollmentId: ENROLLMENT,
      plan: 'in_full' as const,
      saveCard: false,
      idempotencyKey: KEY,
    };

    it('the rest: no gateway, one paid order settled after the confirm step’s locks, and one answer to two taps', async () => {
      const { service, zeroOrders, inserted, log } = setUp({ quotes });
      const answer = { checkoutUrl: 'https://api.example', paid: true };
      await expect(service.programmePay(student, rest, quiet)).resolves.toEqual(answer);
      await expect(service.programmePay(student, rest, quiet)).resolves.toEqual(answer);
      expect(zeroOrders).toEqual([
        expect.objectContaining({
          kind: 'rest_in_full',
          currency: 'SAR',
          halfReleaseRatePercent: 25,
        }),
      ]);
      expect(inserted).toEqual([]);
      const steps = log.map(([kind]) => kind);
      expect(steps.filter((kind) => String(kind).startsWith('gateway'))).toEqual([]);
      const recorded = steps.slice(steps.indexOf('transaction'));
      expect(
        recorded.filter((kind) => kind !== 'key read' && kind !== 'terms read').slice(0, 6),
      ).toEqual([
        'transaction',
        'zero lock',
        'programme check',
        'insert zero order',
        'zero settle',
        'commit',
      ]);
    });

    it('the assessment on Pay: the same, and its enrollment named', async () => {
      const { service, zeroOrders, log } = setUp({ kind: 'assessment', feeIn: money('SAR', 0) });
      const price = { currency: 'SAR' as const, amount_minor: 0 };
      const quoted = { ...assessmentQuote.quoted, price_piasters: 0, price };
      await expect(service.pay(student, { ...assessmentQuote, quoted })).resolves.toMatchObject({
        paid: true,
        enrollmentId: ENROLLMENT_DRAWN,
      });
      expect(zeroOrders).toHaveLength(1);
      expect(log.some(([kind]) => kind === 'gateway create' || kind === 'zero lock')).toBe(false);
    });

    it('006:T067: with the pound’s integration alone it is of 0 in pounds, shown in the student’s currency', async () => {
      const { service, zeroOrders } = setUp({ quotes, unchargeable: ['SAR'] });
      await service.programmePay(student, rest, quiet);
      expect(zeroOrders).toEqual([
        expect.objectContaining({ currency: 'EGP', shown: money('SAR', 0) }),
      ]);
    });

    it('where the confirm step refuses, nothing is stored', async () => {
      const refused = new DomainError('SLOT_TAKEN');
      const { service, idempotency, log } = setUp({ quotes, zero: refused });
      await expect(service.programmePay(student, rest, quiet)).rejects.toBe(refused);
      expect(idempotency.stored.size).toBe(0);
      expect(log.some(([kind]) => kind === 'commit')).toBe(false);
    });

    it('no amount a client sends makes an order 0, and a step left unbound is loud', async () => {
      const paid = setUp({ kind: 'assessment' });
      const quoted = { ...assessmentQuote.quoted, price_piasters: 0 };
      await paid.service.pay(student, { ...assessmentQuote, quoted }).catch(() => undefined);
      expect(paid.zeroOrders).toEqual([]);
      const unbound = setUp({ quotes, zero: 'unbound' });
      await expect(unbound.service.programmePay(student, rest, quiet)).rejects.toThrow(
        'no confirm step',
      );
    });
  });

  it('006:T027 red first: creates the assessment’s order at assessment_teacher_share_percent (60), the share staying 70: 500 EGP splits 300 (Q-m1 (a), FR-751)', async () => {
    const { service, inserted, payees } = setUp({
      kind: 'assessment',
      sharePercent: 70,
      assessmentPercent: 60,
      assessmentFee: 1_000,
      recipient: 'rcp_teacher_verified',
    });
    await service.pay(student, {
      ...assessmentQuote,
      quoted: { ...assessmentQuote.quoted, price_piasters: 50_000 },
    });
    expect(inserted).toEqual([
      expect.objectContaining({
        kind: 'assessment',
        gross_piasters: 50_000,
        teacherShareRatePercent: 60,
        teacherShare_piasters: 30_000,
        halfReleaseRatePercent: 25,
      }),
    ]);
    expect(payees).toEqual([{ recipientRef: 'rcp_teacher_verified', share_minor: 30_000 }]);
  });

  it('006:T027 red first: an assessment’s Retry takes the assessment’s percent too; a package’s order keeps the share', async () => {
    const assessment = {
      ...enrollmentRow,
      snapshotPricePiasters: 20_000n,
      snapshotSessionCount: 1,
      snapshotDurationMinutes: 30,
      snapshotTrack: 'ijazah_track' as const,
    };
    const retried = setUp({
      kind: 'assessment',
      retryEnrollment: assessment,
      sharePercent: 70,
      assessmentPercent: 60,
    });
    await retried.service.retry(student, { enrollmentId: ENROLLMENT, idempotencyKey: KEY });
    expect(retried.inserted).toEqual([
      expect.objectContaining({ kind: 'assessment', teacherShareRatePercent: 60 }),
    ]);
    const packaged = setUp({ sharePercent: 70, assessmentPercent: 60 });
    await packaged.service.pay(student, payInput);
    expect(packaged.inserted).toEqual([
      expect.objectContaining({ kind: 'package', teacherShareRatePercent: 70 }),
    ]);
  });

  it('records an assessment’s Retry as an `assessment` at the snapshot’s price', async () => {
    const assessment = {
      ...enrollmentRow,
      snapshotPricePiasters: 20_000n,
      snapshotSessionCount: 1,
      snapshotDurationMinutes: 30,
      snapshotTrack: 'ijazah_track' as const,
    };
    const { service, inserted } = setUp({ kind: 'assessment', retryEnrollment: assessment });
    await service.retry(student, { enrollmentId: ENROLLMENT, idempotencyKey: KEY });
    expect(inserted).toEqual([
      expect.objectContaining({
        kind: 'assessment',
        gross_piasters: 20_000,
        halfReleaseRatePercent: 25,
      }),
    ]);
  });

  // 006:T034 (B-FA lane k, rule d; FR-764; the owner's «ايوة صح»): the switch is «creating new
  // packages»; off, an existing programme package is still booked and paid, so Pay reaches the gateway.
  it('lets a programme package’s Pay reach the gateway while the creation switch is off (006:T034)', async () => {
    const { service, log } = setUp({ kind: 'assessment', programmeEnabled: 0 });
    await service.pay(student, assessmentQuote).catch(() => undefined);
    expect(log.some(([kind]) => kind === 'gateway create')).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T009 (FR-710 to FR-713; R-507, R-509, R-511; contracts/app-surface.md `programme.pay`).

describe('programme.pay: the first payment of the rest, in full or a month (006:T009)', () => {
  const payRest = (plan: 'in_full' | 'monthly', saveCard = false) => ({
    enrollmentId: ENROLLMENT,
    plan,
    saveCard,
    // 006:T051 (rule d): the card is saved with both ticks.
    ...(saveCard ? { consents: consentsOf() } : {}),
    idempotencyKey: KEY,
  });
  const lines: [object, string][] = [];
  const log = { info: (fields: object, message: string) => void lines.push([fields, message]) };

  it('pays the rest in full as the total less the assessment’s 500: 9,500 EGP, a rest_in_full order', async () => {
    const { service, inserted, log: steps } = setUp();
    await expect(service.programmePay(student, payRest('in_full'), log)).resolves.toEqual({
      checkoutUrl: 'https://pay.example/1',
    });
    expect(inserted).toEqual([
      expect.objectContaining({
        enrollmentId: ENROLLMENT,
        kind: 'rest_in_full',
        gross_piasters: 950_000,
        teacherShareRatePercent: 70,
        teacherShare_piasters: 665_000,
        halfReleaseRatePercent: 25,
      }),
    ]);
    expect(inserted[0]).not.toHaveProperty('instalmentMonth');
    expect(inserted[0]).not.toHaveProperty('cardConsentAt');
    expect(steps).toContainEqual([
      'gateway create',
      ENROLLMENT,
      950_000,
      'EGP',
      ORDER_EXPIRES.toISOString(),
    ]);
  });

  it('checks the programme with the country the request claims, before the gateway and on the record (006:T056)', async () => {
    const { service, claims } = setUp();
    const countryClaim = { code: 'SA', source: 'play' } as const;
    await service.programmePay({ ...student, countryClaim }, payRest('in_full'), log);
    expect(claims).toEqual([countryClaim, countryClaim]);
  });

  it('006:T027 red first: pays month 1 after the fee (DEC-117): (10,000 − 500) ÷ 40 × 4 = 950 EGP, an instalment of month 1', async () => {
    const { service, inserted } = setUp();
    await service.programmePay(student, payRest('monthly'), log);
    expect(inserted).toEqual([
      expect.objectContaining({
        kind: 'instalment',
        instalmentMonth: 1,
        gross_piasters: 95_000,
        teacherShare_piasters: 66_500,
      }),
    ]);
  });

  it('006:T027 red first: pays month 1 of 42 sessions (10,500 − 500) as 4 × 238.10 = 952.40 EGP (Q-5 (a))', async () => {
    const { service, inserted } = setUp({
      programme: { offerSessionCount: 42, total_piasters: piasters(1_050_000) },
    });
    await service.programmePay(student, payRest('monthly'), log);
    expect(inserted.map(({ gross_piasters }) => gross_piasters)).toEqual([95_240]);
  });

  it('006:T040 red first (§H 52 (1)): pays month 1 over 2 weekly times as 8 × 237.50 = 1,900 EGP of the 9,500 rest', async () => {
    const { service, inserted } = setUp({ programme: { weeklyTimes: 2 } });
    await service.programmePay(student, payRest('monthly'), log);
    expect(inserted.map(({ gross_piasters }) => gross_piasters)).toEqual([190_000]);
  });

  it('006:T040 red first (§H 52 (1)): pays month 1 over 3 weekly times as 12 × 237.50 = 2,850 EGP', async () => {
    const { service, inserted } = setUp({ programme: { weeklyTimes: 3 } });
    await service.programmePay(student, payRest('monthly'), log);
    expect(inserted.map(({ gross_piasters }) => gross_piasters)).toEqual([285_000]);
  });

  it('006:T027 red first: pays month 1 of an offer of 3 sessions as the whole rest: 750 − 500 = 250 EGP (the remainder rule)', async () => {
    const { service, inserted } = setUp({
      programme: { offerSessionCount: 3, total_piasters: piasters(75_000) },
    });
    await service.programmePay(student, payRest('monthly'), log);
    expect(inserted.map(({ gross_piasters }) => gross_piasters)).toEqual([25_000]);
  });

  it('pays the rest of an offer of 3 sessions in full: 750 − 500 = 250 EGP', async () => {
    const { service, inserted } = setUp({
      programme: { offerSessionCount: 3, total_piasters: piasters(75_000) },
    });
    await service.programmePay(student, payRest('in_full'), log);
    expect(inserted.map(({ gross_piasters }) => gross_piasters)).toEqual([25_000]);
  });

  it('refuses rest_not_positive in full when the total is not above the fee (2 × 250 − 500 = 0), before the gateway, with one line', async () => {
    lines.length = 0;
    const {
      service,
      log: steps,
      inserted,
    } = setUp({
      programme: { offerSessionCount: 2, total_piasters: piasters(50_000) },
    });
    const refused = await refusal(service.programmePay(student, payRest('in_full'), log));
    expect(refused).toEqual(
      new DomainError('CONFLICT', undefined, {
        details: [{ path: 'cause', code: 'rest_not_positive' }],
      }),
    );
    expect(steps.some(([kind]) => kind === 'gateway create')).toBe(false);
    expect(inserted).toEqual([]);
    expect(lines).toEqual([
      [
        { studentUserId: STUDENT, enrollmentId: ENROLLMENT, reason: 'rest_not_positive' },
        'A programme payment was refused',
      ],
    ]);
  });

  it('006:T027 red first: refuses rest_not_positive by months too when the total is not above the fee (2 × 250 − 500 = 0), before the gateway, with one line', async () => {
    lines.length = 0;
    const {
      service,
      log: steps,
      inserted,
    } = setUp({
      programme: { offerSessionCount: 2, total_piasters: piasters(50_000) },
    });
    const refused = await refusal(service.programmePay(student, payRest('monthly'), log));
    expect(refused).toEqual(
      new DomainError('CONFLICT', undefined, {
        details: [{ path: 'cause', code: 'rest_not_positive' }],
      }),
    );
    expect(steps.some(([kind]) => kind === 'gateway create')).toBe(false);
    expect(inserted).toEqual([]);
    expect(lines).toEqual([
      [
        { studentUserId: STUDENT, enrollmentId: ENROLLMENT, reason: 'rest_not_positive' },
        'A programme payment was refused',
      ],
    ]);
  });

  it('006:T027 red first: copies the rate and the 25 % from the programme, never the assessment order nor the settings now (FR-746, R-511)', async () => {
    const { service, inserted } = setUp({
      sharePercent: 50,
      halfPercent: 10,
      programme: {
        rates: { teacherSharePercent: 72, assessmentTeacherPercent: 65, halfReleasePercent: 22 },
      },
      assessmentOrder: {
        gross_piasters: piasters(50_000),
        teacherShareRatePercent: 65,
        halfReleaseRatePercent: 20,
      },
    });
    await service.programmePay(student, payRest('monthly'), log);
    expect(inserted).toEqual([
      expect.objectContaining({
        teacherShareRatePercent: 72,
        teacherShare_piasters: 68_400,
        halfReleaseRatePercent: 22,
      }),
    ]);
  });

  it('006:T027 red first: the assessment at 60 % and the share 70 %: the rest of 9,500 splits 6,650 (Q-m1 (a))', async () => {
    const { service, inserted } = setUp({
      programme: {
        rates: { teacherSharePercent: 70, assessmentTeacherPercent: 60, halfReleasePercent: 25 },
      },
      assessmentOrder: {
        gross_piasters: piasters(50_000),
        teacherShareRatePercent: 60,
        halfReleaseRatePercent: 25,
      },
    });
    await service.programmePay(student, payRest('in_full'), log);
    expect(inserted).toEqual([
      expect.objectContaining({
        kind: 'rest_in_full',
        gross_piasters: 950_000,
        teacherShareRatePercent: 70,
        teacherShare_piasters: 665_000,
      }),
    ]);
  });

  it('006:T027 red first: a free or no assessment has no fee and reads no assessment order: 9,500 in full, 950 a month (FR-748, FR-750)', async () => {
    for (const assessmentKind of ['free', 'none'] as const) {
      for (const [plan, gross] of [
        ['in_full', 950_000],
        ['monthly', 95_000],
      ] as const) {
        const {
          service,
          inserted,
          log: steps,
        } = setUp({
          programme: { assessmentKind, total_piasters: piasters(950_000) },
          assessmentOrderMissing: true,
        });
        await service.programmePay(student, payRest(plan), log);
        expect(inserted.map(({ gross_piasters }) => gross_piasters)).toEqual([gross]);
        expect(steps.some(([kind]) => kind === 'assessment order')).toBe(false);
      }
    }
  });

  it('holds no hold: the order expires at now + slot_hold_ttl_minutes when pay_by_at is later', async () => {
    const { service, log: steps } = setUp();
    await service.programmePay(student, payRest('monthly'), log);
    expect(steps).toContainEqual([
      'gateway create',
      ENROLLMENT,
      95_000,
      'EGP',
      ORDER_EXPIRES.toISOString(),
    ]);
  });

  it('expires the order at pay_by_at when the 48 hours end within the checkout’s 10 minutes', async () => {
    const payBy = new Date('2026-11-03T08:04:00Z');
    const { service, log: steps } = setUp({ programme: { payByAt: payBy } });
    await service.programmePay(student, payRest('monthly'), log);
    expect(steps).toContainEqual([
      'gateway create',
      ENROLLMENT,
      95_000,
      'EGP',
      payBy.toISOString(),
    ]);
  });

  it('records the consent to save the card at the request’s instant when ticked (Q-4 (a))', async () => {
    const { service, inserted } = setUp();
    await service.programmePay(student, payRest('monthly', true), log);
    expect(inserted[0]).toMatchObject({ cardConsentAt: NOW });
  });

  it('asks the gateway to save the card only when the consent is ticked (006:T013, R-510, FR-713)', async () => {
    const ticked = setUp();
    await ticked.service.programmePay(student, payRest('monthly', true), log);
    expect(ticked.saveCards).toEqual([true]);
    const unticked = setUp();
    await unticked.service.programmePay(student, payRest('monthly'), log);
    expect(unticked.saveCards).toEqual([undefined]);
  });

  it('checks the programme before the gateway and again under the record’s locks, the gateway between', async () => {
    const { service, log: steps } = setUp();
    await service.programmePay(student, payRest('in_full'), log);
    expect(
      steps
        .map(([kind]) => kind)
        .filter((kind) =>
          ['programme check', 'gateway create', 'transaction', 'insert order', 'commit'].includes(
            kind as string,
          ),
        ),
    ).toEqual([
      'programme check',
      'gateway create',
      'transaction',
      'programme check',
      'insert order',
      'commit',
    ]);
  });

  it('answers the check’s refusal before the gateway, calling none and writing nothing', async () => {
    const error = new DomainError('CONFLICT', undefined, {
      details: [{ path: 'cause', code: 'pay_by_passed' }],
    });
    const {
      service,
      log: steps,
      inserted,
    } = setUp({
      programmeRefusal: { at: 'first', error },
    });
    await expect(service.programmePay(student, payRest('in_full'), log)).rejects.toBe(error);
    expect(steps.some(([kind]) => kind === 'gateway create')).toBe(false);
    expect(inserted).toEqual([]);
  });

  it('cancels the order at the gateway when the check refuses under the record’s locks', async () => {
    const error = new DomainError('PREVIOUS_CHECKOUT');
    const {
      service,
      log: steps,
      inserted,
    } = setUp({
      programmeRefusal: { at: 'record', error },
    });
    await expect(service.programmePay(student, payRest('monthly'), log)).rejects.toBe(error);
    expect(steps).toContainEqual(['gateway cancel', 'fake_ord_1']);
    expect(inserted).toEqual([]);
  });

  it('is keyed on programme.pay: a completed key answers the address read again, calling no gateway', async () => {
    const { service, log: steps } = setUp();
    await service.programmePay(student, payRest('monthly'), log);
    const created = steps.filter(([kind]) => kind === 'gateway create').length;
    await expect(service.programmePay(student, payRest('monthly'), log)).resolves.toEqual({
      checkoutUrl: `https://pay.example/again/${CHECKOUT_URL_COLUMN}/${PAYMENT}`,
    });
    expect(steps.filter(([kind]) => kind === 'gateway create').length).toBe(created);
    expect(steps).toContainEqual(['key read', 'programme.pay']);
  });
});

describe('programme.pay refuses payee_unverified before the gateway (006:T016; FR-716, FR-720)', () => {
  const payRest = (plan: 'in_full' | 'monthly') => ({
    enrollmentId: ENROLLMENT,
    plan,
    saveCard: false,
    idempotencyKey: KEY,
  });
  const lines: [object, string][] = [];
  const log = { info: (fields: object, message: string) => void lines.push([fields, message]) };

  it('red first: live mode, the teacher’s payout account unverified: CONFLICT payee_unverified, no gateway, nothing written, one line', async () => {
    lines.length = 0;
    const { service, log: steps, inserted } = setUp({ paymentMode: 'live', recipient: null });
    const refused = await refusal(service.programmePay(student, payRest('monthly'), log));
    expect(refused).toEqual(
      new DomainError('CONFLICT', undefined, {
        details: [{ path: 'cause', code: 'payee_unverified' }],
      }),
    );
    expect(steps).toContainEqual(['payee read', TEACHER]);
    expect(steps.some(([kind]) => kind === 'gateway create')).toBe(false);
    expect(inserted).toEqual([]);
    expect(lines).toEqual([
      [
        { studentUserId: STUDENT, enrollmentId: ENROLLMENT, reason: 'payee_unverified' },
        'A programme payment was refused',
      ],
    ]);
  });

  it('live mode with the account verified: the order is created with its payee', async () => {
    const { service, payees } = setUp({ paymentMode: 'live', recipient: 'rcp_verified' });
    await service.programmePay(student, payRest('monthly'), log);
    expect(payees).toEqual([{ recipientRef: 'rcp_verified', share_minor: 66_500 }]);
  });

  it('test mode refuses nothing: the stand-in charges with no payee', async () => {
    const { service, payees, log: steps } = setUp({ paymentMode: 'test', recipient: null });
    await expect(service.programmePay(student, payRest('in_full'), log)).resolves.toEqual({
      checkoutUrl: 'https://pay.example/1',
    });
    expect(payees).toEqual([undefined]);
    expect(steps.some(([kind]) => kind === 'payee read')).toBe(false);
  });
});

describe('programme.renew: the next month by hand (006:T016; FR-713a, FR-715, FR-716, FR-720)', () => {
  const renew = (saveCard = false) => ({
    enrollmentId: ENROLLMENT,
    saveCard,
    // 006:T051 (rule d): the card is saved with both ticks.
    ...(saveCard ? { consents: consentsOf() } : {}),
    idempotencyKey: KEY,
  });
  const lines: [object, string][] = [];
  const log = { info: (fields: object, message: string) => void lines.push([fields, message]) };

  it('006:T027 red first: renews month 2 after the fee (DEC-117): (10,000 − 500) ÷ 40 × 4 = 950 EGP, an instalment of month 2, at the programme’s rates, not the assessment order’s', async () => {
    const { service, inserted, saveCards } = setUp({
      sharePercent: 50,
      renew: {
        rates: { teacherSharePercent: 72, assessmentTeacherPercent: 65, halfReleasePercent: 22 },
      },
      assessmentOrder: {
        gross_piasters: piasters(50_000),
        teacherShareRatePercent: 65,
        halfReleaseRatePercent: 20,
      },
    });
    await expect(service.programmeRenew(student, renew(), log)).resolves.toEqual({
      checkoutUrl: 'https://pay.example/1',
    });
    expect(inserted).toEqual([
      expect.objectContaining({
        enrollmentId: ENROLLMENT,
        kind: 'instalment',
        instalmentMonth: 2,
        gross_piasters: 95_000,
        teacherShareRatePercent: 72,
        teacherShare_piasters: 68_400,
        halfReleaseRatePercent: 22,
      }),
    ]);
    expect(inserted[0]).not.toHaveProperty('cardConsentAt');
    expect(saveCards).toEqual([undefined]);
  });

  it('006:T027 red first: renews a free or no-assessment programme with no fee and no assessment order read: 950 a month of 9,500', async () => {
    for (const assessmentKind of ['free', 'none'] as const) {
      const {
        service,
        inserted,
        log: steps,
      } = setUp({
        renew: { assessmentKind, total_piasters: piasters(950_000) },
        assessmentOrderMissing: true,
      });
      await service.programmeRenew(student, renew(), log);
      expect(inserted.map(({ gross_piasters }) => gross_piasters)).toEqual([95_000]);
      expect(steps.some(([kind]) => kind === 'assessment order')).toBe(false);
    }
  });

  it('006:T027 red first: the last month takes the exact remainder: month 11 of 42 sessions is 10,000 − 10 × 952.40 = 476.00 EGP', async () => {
    const { service, inserted } = setUp({
      renew: { instalmentMonth: 11, offerSessionCount: 42, total_piasters: piasters(1_050_000) },
    });
    await service.programmeRenew(student, renew(), log);
    expect(inserted.map(({ gross_piasters }) => gross_piasters)).toEqual([47_600]);
  });

  it('006:T040 red first (§H 52 (1)): over 2 weekly times the 9,500 rest is 5 months of 1,900: month 5 is 1,900 and month 6 is refused', async () => {
    const { service, inserted } = setUp({ renew: { instalmentMonth: 5, weeklyTimes: 2 } });
    await service.programmeRenew(student, renew(), log);
    expect(inserted.map(({ gross_piasters }) => gross_piasters)).toEqual([190_000]);
    const past = setUp({ renew: { instalmentMonth: 6, weeklyTimes: 2 } });
    await expect(past.service.programmeRenew(student, renew(), log)).rejects.toThrow(RangeError);
    expect(past.inserted).toEqual([]);
  });

  it('006:T040 red first (§H 52 (1)): over 3 weekly times months 2 and 3 are 2,850 and month 4 the remainder 950', async () => {
    const months: number[] = [];
    for (const instalmentMonth of [2, 3, 4]) {
      const { service, inserted } = setUp({ renew: { instalmentMonth, weeklyTimes: 3 } });
      await service.programmeRenew(student, renew(), log);
      months.push(...inserted.map(({ gross_piasters }) => Number(gross_piasters)));
    }
    expect(months).toEqual([285_000, 285_000, 95_000]);
  });

  it('red first: «change card»: a ticked consent is kept on the order and the gateway asked to save the card', async () => {
    const { service, inserted, saveCards } = setUp();
    await service.programmeRenew(student, renew(true), log);
    expect(inserted[0]).toMatchObject({ cardConsentAt: NOW });
    expect(saveCards).toEqual([true]);
  });

  it('red first: the order expires at now + slot_hold_ttl_minutes (no hold), with the check’s early days', async () => {
    const { service, log: steps } = setUp();
    await service.programmeRenew(student, renew(), log);
    expect(steps).toContainEqual([
      'gateway create',
      ENROLLMENT,
      95_000,
      'EGP',
      ORDER_EXPIRES.toISOString(),
    ]);
    expect(steps).toContainEqual([
      'renew check',
      STUDENT,
      ENROLLMENT,
      3,
      'function',
      'function',
      1,
    ]);
  });

  it('red first: checks before the gateway and again under the record’s locks, the gateway between', async () => {
    const { service, log: steps } = setUp();
    await service.programmeRenew(student, renew(), log);
    expect(
      steps
        .map(([kind]) => kind)
        .filter((kind) =>
          ['renew check', 'gateway create', 'transaction', 'insert order', 'commit'].includes(
            kind as string,
          ),
        ),
    ).toEqual([
      'renew check',
      'gateway create',
      'transaction',
      'renew check',
      'insert order',
      'commit',
    ]);
  });

  it('red first: answers the check’s refusal before the gateway, calling none and writing nothing', async () => {
    const error = new DomainError('CONFLICT', undefined, {
      details: [{ path: 'cause', code: 'charge_pending' }],
    });
    const { service, log: steps, inserted } = setUp({ renewRefusal: { at: 'first', error } });
    await expect(service.programmeRenew(student, renew(), log)).rejects.toBe(error);
    expect(steps.some(([kind]) => kind === 'gateway create')).toBe(false);
    expect(inserted).toEqual([]);
  });

  it('red first: cancels the order at the gateway when the check refuses under the record’s locks (an automatic charge recorded meanwhile)', async () => {
    const error = new DomainError('CONFLICT', undefined, {
      details: [{ path: 'cause', code: 'charge_pending' }],
    });
    const { service, log: steps, inserted } = setUp({ renewRefusal: { at: 'record', error } });
    await expect(service.programmeRenew(student, renew(), log)).rejects.toBe(error);
    expect(steps).toContainEqual(['gateway cancel', 'fake_ord_1']);
    expect(inserted).toEqual([]);
  });

  it('red first: live mode, the payout account unverified: CONFLICT payee_unverified before the gateway, one line', async () => {
    lines.length = 0;
    const { service, log: steps, inserted } = setUp({ paymentMode: 'live', recipient: null });
    const refused = await refusal(service.programmeRenew(student, renew(), log));
    expect(refused).toEqual(
      new DomainError('CONFLICT', undefined, {
        details: [{ path: 'cause', code: 'payee_unverified' }],
      }),
    );
    expect(steps.some(([kind]) => kind === 'gateway create')).toBe(false);
    expect(inserted).toEqual([]);
    expect(lines).toEqual([
      [
        { studentUserId: STUDENT, enrollmentId: ENROLLMENT, reason: 'payee_unverified' },
        'A programme renewal was refused',
      ],
    ]);
  });

  it('after a no_payee refusal, once the payout account is verified, takes the month by hand with its payee (PR #153 r4 Minor 1)', async () => {
    const { service, payees } = setUp({ paymentMode: 'live', recipient: 'rcp_verified' });
    await service.programmeRenew(student, renew(), log);
    expect(payees).toEqual([{ recipientRef: 'rcp_verified', share_minor: 66_500 }]);
  });

  it('test mode refuses nothing: the stand-in charges with no payee', async () => {
    const { service, payees } = setUp({ paymentMode: 'test', recipient: null });
    await service.programmeRenew(student, renew(), log);
    expect(payees).toEqual([undefined]);
  });

  it('red first: is keyed on programme.renew: a completed key answers the address read again, calling no gateway', async () => {
    const { service, log: steps } = setUp();
    await service.programmeRenew(student, renew(), log);
    const created = steps.filter(([kind]) => kind === 'gateway create').length;
    await expect(service.programmeRenew(student, renew(), log)).resolves.toEqual({
      checkoutUrl: `https://pay.example/again/${CHECKOUT_URL_COLUMN}/${PAYMENT}`,
    });
    expect(steps.filter(([kind]) => kind === 'gateway create').length).toBe(created);
    expect(steps).toContainEqual(['key read', 'programme.renew']);
  });
});

// 006:T051 (Batch R4; SRS DEC-145; FR-713 as amended): the card is saved only with both ticks, each
// kept on the order with its text's version and its instant. A refusal comes before any order row and
// before the gateway, one line of ids and the cause; for a missing or outdated tick, also before any
// transaction, so before any lock. The amount of the first tick is compared with what the order
// charges, which booking's check must read first: after that read's transaction, before the gateway.
describe('the automatic renewal’s consent in two ticks (006:T051; SRS DEC-145, FR-713)', () => {
  const lines: [object, string][] = [];
  const log = { info: (fields: object, message: string) => void lines.push([fields, message]) };
  type Consents = Partial<ReturnType<typeof consentsOf>>;
  type Sent = {
    plan?: 'in_full' | 'monthly';
    saveCard?: boolean;
    consents?: Consents;
    key?: string;
  };
  const both = consentsOf();

  /** The two payments a card may be saved with, sent the same way. */
  const PAYMENTS = [
    {
      name: 'programme.pay',
      message: 'A programme payment was refused',
      check: 'programme check',
      send: (
        service: CheckoutService,
        { plan = 'monthly', saveCard = true, consents, key = KEY }: Sent,
      ) =>
        service.programmePay(
          student,
          {
            enrollmentId: ENROLLMENT,
            plan,
            saveCard,
            ...(consents === undefined ? {} : { consents }),
            idempotencyKey: key,
          },
          log,
        ),
    },
    {
      name: 'programme.renew',
      message: 'A programme renewal was refused',
      check: 'renew check',
      send: (service: CheckoutService, { saveCard = true, consents, key = KEY }: Sent) =>
        service.programmeRenew(
          student,
          {
            enrollmentId: ENROLLMENT,
            saveCard,
            ...(consents === undefined ? {} : { consents }),
            idempotencyKey: key,
          },
          log,
        ),
    },
  ] as const;

  describe.each(PAYMENTS)('$name', ({ send, message, check }) => {
    /** Refused `cause`, nothing written, no gateway call, one line of ids and the cause. */
    async function expectRefused(
      world: ReturnType<typeof setUp>,
      sent: Sent,
      cause: string,
    ): Promise<void> {
      lines.length = 0;
      expect(await refusal(send(world.service, sent))).toEqual(
        new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: cause }] }),
      );
      expect(world.log.some(([kind]) => kind === 'gateway create')).toBe(false);
      expect(world.inserted).toEqual([]);
      expect(lines).toEqual([
        [{ studentUserId: STUDENT, enrollmentId: ENROLLMENT, reason: cause }, message],
      ]);
    }

    it('keeps both ticks on the order, each with its text’s version and the request’s instant, and asks the gateway to save the card', async () => {
      const { service, inserted, saveCards } = setUp();
      await send(service, { consents: both });
      expect(inserted).toEqual([
        expect.objectContaining({
          kind: 'instalment',
          gross_piasters: 95_000,
          cardConsentAt: NOW,
          cardConsentVersion: '2026-12-16',
          termsConsentAt: NOW,
          termsConsentVersion: '2026-12',
        }),
      ]);
      expect(saveCards).toEqual([true]);
    });

    it.each<[string, Consents | undefined]>([
      ['no tick: an older build that sends only saveCard', undefined],
      ['an empty consent', {}],
      ['the first tick alone', { autoRenew: both.autoRenew }],
      ['the second tick alone', { terms: both.terms }],
    ])('saving the card with %s is refused, before any transaction', async (_words, consents) => {
      const world = setUp();
      await expectRefused(world, consents === undefined ? {} : { consents }, 'consent_required');
      expect(world.log.some(([kind]) => kind === check)).toBe(false);
    });

    it('one tick with saveCard: false is refused too', async () => {
      await expectRefused(
        setUp(),
        { saveCard: false, consents: { terms: both.terms } },
        'consent_required',
      );
    });

    it('both ticks with saveCard: false are refused: a consent is never kept, nor dropped in silence', async () => {
      const world = setUp();
      await expectRefused(world, { saveCard: false, consents: both }, 'consent_not_asked');
      expect(world.log.some(([kind]) => kind === check)).toBe(false);
    });

    it('no tick and saveCard: false pays the month by hand: no consent, no card asked for (FR-713)', async () => {
      const { service, inserted, saveCards, log: steps } = setUp();
      await send(service, { saveCard: false });
      expect(inserted).toHaveLength(1);
      for (const column of [
        'cardConsentAt',
        'cardConsentVersion',
        'termsConsentAt',
        'termsConsentVersion',
      ]) {
        expect(inserted[0]).not.toHaveProperty(column);
      }
      expect(saveCards).toEqual([undefined]);
      expect(steps.some(([kind]) => kind === 'terms read')).toBe(false);
    });

    it('a text whose version was never published is refused', async () => {
      const world = setUp();
      await expectRefused(
        world,
        { consents: { ...both, autoRenew: { ...both.autoRenew, textVersion: '2026-01-01' } } },
        'consent_outdated',
      );
      expect(world.log.some(([kind]) => kind === check)).toBe(false);
    });

    // 002:T205: the version a person accepts is `terms_version` from its raise on (the page serves
    // that text), and its effective day, the change plus 14 days, changes nothing here. NOW is
    // 2026-11-03: raised on 10-27 it takes effect on 11-10; raised on 10-15, it did on 10-29.
    it.each([
      ['before', new Date('2026-10-27T08:00:00Z')],
      ['after', new Date('2026-10-15T08:00:00Z')],
    ])(
      '%s the raised Terms take effect, the raised version is the one kept and the one before it is refused',
      async (_side, termsChangedAt) => {
        const raised = { termsVersion: '2027-01', termsChangedAt };
        await expectRefused(setUp(raised), { consents: both }, 'consent_outdated');
        const world = setUp(raised);
        await send(world.service, { consents: consentsOf(95_000, '2027-01') });
        expect(world.inserted[0]).toMatchObject({ termsConsentVersion: '2027-01' });
      },
    );

    it.each([
      ['one piaster less', 94_999],
      ['one piaster more', 95_001],
    ])(
      'an amount read that is %s than the order charges is refused, before the gateway',
      async (_words, amount) => {
        await expectRefused(setUp(), { consents: consentsOf(amount) }, 'consent_outdated');
      },
    );

    it('the same key answers the first call’s order again, though the Terms were raised in between', async () => {
      const world: World = {};
      const { service, inserted, log: steps } = setUp(world);
      await send(service, { consents: both });
      world.termsVersion = '2027-01';
      await expect(send(service, { consents: both })).resolves.toEqual({
        checkoutUrl: `https://pay.example/again/${CHECKOUT_URL_COLUMN}/${PAYMENT}`,
      });
      expect(inserted).toHaveLength(1);
      expect(steps.filter(([kind]) => kind === 'gateway create')).toHaveLength(1);
      await expect(send(service, { consents: both, key: 'a-new-key' })).rejects.toMatchObject({
        details: [{ path: 'cause', code: 'consent_outdated' }],
      });
    });

    it('keys the ticks with the payment, and a payment by hand as before', async () => {
      const ticked = setUp();
      await send(ticked.service, { consents: both });
      expect(ticked.idempotency.keyed[0]).toMatchObject({
        saveCard: 1,
        consentText: '2026-12-16',
        consentAmount_piasters: 95_000,
        consentTerms: '2026-12',
      });
      const byHand = setUp();
      await send(byHand.service, { saveCard: false });
      expect(byHand.idempotency.keyed[0]).toMatchObject({ saveCard: 0 });
      expect(Object.keys(byHand.idempotency.keyed[0] as object)).not.toContain('consentText');
    });

    it('a refusal’s line and an order’s log hold no card number or token', async () => {
      lines.length = 0;
      const world = setUp();
      const pan = { pan: '4111111111111111', token: 'tok_secret' };
      const sent = { autoRenew: { ...both.autoRenew, ...pan } } as Consents;
      await refusal(send(world.service, { consents: sent }));
      await send(world.service, { consents: { ...both, ...sent } });
      const said = JSON.stringify([lines, world.inserted, world.idempotency.keyed]);
      expect(lines).toHaveLength(1);
      expect(said).not.toContain(pan.pan);
      expect(said).not.toContain(pan.token);
    });
  });

  it('in full there is no later month to charge: saving the card is refused, with both ticks or none', async () => {
    const [pay] = PAYMENTS;
    for (const consents of [consentsOf(950_000), undefined]) {
      lines.length = 0;
      const world = setUp();
      const sent: Sent = { plan: 'in_full', ...(consents === undefined ? {} : { consents }) };
      await expect(pay.send(world.service, sent)).rejects.toMatchObject({
        code: 'CONFLICT',
        details: [{ path: 'cause', code: 'consent_not_asked' }],
      });
      expect(world.inserted).toEqual([]);
      expect(world.log.some(([kind]) => kind === 'gateway create')).toBe(false);
      expect(lines.map(([fields]) => fields)).toEqual([
        { studentUserId: STUDENT, enrollmentId: ENROLLMENT, reason: 'consent_not_asked' },
      ]);
    }
  });

  // The worked case, 9,500 EGP over 40 sessions: one weekly time, ten months of 950; three, 2,850 and
  // a last month of 950. The amount agreed to is month 1's; every later month but the last repeats it.
  it('the amount agreed to is what each later month charges, the last month its remainder (10,000 − 500 over 40 sessions)', async () => {
    const [pay, renew] = PAYMENTS;
    for (const [weeklyTimes, month1, later] of [
      [1, 95_000, Array<number>(9).fill(95_000)],
      [3, 285_000, [285_000, 285_000, 95_000]],
    ] as const) {
      const first = setUp({ programme: { weeklyTimes } });
      await pay.send(first.service, { consents: consentsOf(month1) });
      expect(first.inserted[0]).toMatchObject({ gross_piasters: month1 });
      const charged: number[] = [];
      for (let instalmentMonth = 2; charged.length < later.length; instalmentMonth += 1) {
        const month = setUp({ renew: { weeklyTimes, instalmentMonth } });
        await renew.send(month.service, { saveCard: false });
        charged.push(Number(month.inserted[0]?.gross_piasters));
      }
      expect(charged).toEqual(later);
      expect(month1 + charged.reduce((sum, amount) => sum + amount, 0)).toBe(950_000);
    }
  });

  // The owner's «موافق على الكل» of 2026-12-15: a card is saved for later months, so where none
  // follows it is not asked: the last month, and a programme of a single month.
  describe('no later month, no saved card', () => {
    const [pay, renew] = PAYMENTS;
    const lastOf = (instalmentMonth: number) => ({
      renew: { instalmentMonth, offerSessionCount: 42, total_piasters: piasters(1_050_000) },
    });
    const single = { programme: { offerSessionCount: 4, total_piasters: piasters(150_000) } };

    it.each([
      ['the last month, its own amount read', renew, lastOf(11), 47_600],
      ['an offer of one month', pay, single, 100_000],
    ] as const)(
      'refuses to save the card on %s, before any order',
      async (_words, { send, message }, world, amount) => {
        lines.length = 0;
        const { service, inserted, log: steps } = setUp(world);
        await expect(send(service, { consents: consentsOf(amount) })).rejects.toMatchObject({
          code: 'CONFLICT',
          details: [{ path: 'cause', code: 'consent_not_asked' }],
        });
        expect(inserted).toEqual([]);
        expect(steps.some(([kind]) => kind === 'gateway create')).toBe(false);
        expect(lines).toEqual([
          [
            { studentUserId: STUDENT, enrollmentId: ENROLLMENT, reason: 'consent_not_asked' },
            message,
          ],
        ]);
      },
    );

    it('takes both by hand, with no consent and no card asked for', async () => {
      for (const [{ send }, world, amount] of [
        [renew, lastOf(11), 47_600],
        [pay, single, 100_000],
      ] as const) {
        const { service, inserted, saveCards } = setUp(world);
        await send(service, { saveCard: false });
        expect(inserted).toEqual([expect.objectContaining({ gross_piasters: amount })]);
        expect(inserted[0]).not.toHaveProperty('cardConsentAt');
        expect(saveCards).toEqual([undefined]);
      }
    });

    it('still saves the card on the month before the last, and on the first of two', async () => {
      const before = setUp(lastOf(10));
      await renew.send(before.service, { consents: consentsOf(95_240) });
      expect(before.inserted[0]).toMatchObject({ gross_piasters: 95_240, cardConsentAt: NOW });
      const two = setUp({
        programme: { offerSessionCount: 5, total_piasters: piasters(150_000) },
      });
      await pay.send(two.service, { consents: consentsOf(80_000) });
      expect(two.inserted[0]).toMatchObject({ gross_piasters: 80_000, cardConsentAt: NOW });
    });
  });
});

// 006:T051 (2026-12-15): a rest whose last month would be nothing or less is paid in full only. The
// rest decides, never the session's price: a large fee leaves a small rest on an ordinary price. The
// fee here is 500.
describe('a rest too small to split by months (006:T051)', () => {
  const lines: [object, string][] = [];
  const log = { info: (fields: object, message: string) => void lines.push([fields, message]) };
  const payOf = (plan: 'in_full' | 'monthly') => ({
    enrollmentId: ENROLLMENT,
    plan,
    saveCard: false,
    idempotencyKey: KEY,
  });
  const restOf = (rest: number, offerSessionCount: number) => ({
    offerSessionCount,
    total_piasters: piasters(50_000 + rest),
  });
  const SMALL = [
    ['384.16 over 197 sessions', 38_416, 197],
    ['1 pound over 42 sessions', 100, 42],
    ['21 sessions at 24, the fee of 500 leaving 4', 400, 21],
  ] as const;

  it.each(SMALL)(
    'refuses «monthly» in_full_only, as an older build sends it, and writes no order: %s',
    async (_words, rest, count) => {
      lines.length = 0;
      const world = setUp({ programme: restOf(rest, count) });
      expect(await refusal(world.service.programmePay(student, payOf('monthly'), log))).toEqual(
        new DomainError('CONFLICT', undefined, {
          details: [{ path: 'cause', code: 'in_full_only' }],
        }),
      );
      expect(world.inserted).toEqual([]);
      expect(world.log.some(([kind]) => kind === 'gateway create')).toBe(false);
      expect(lines).toEqual([
        [
          { studentUserId: STUDENT, enrollmentId: ENROLLMENT, reason: 'in_full_only' },
          'A programme payment was refused',
        ],
      ]);
    },
  );

  it.each(SMALL)('takes it in full: %s', async (_words, rest, count) => {
    const { service, inserted } = setUp({ programme: restOf(rest, count) });
    await service.programmePay(student, payOf('in_full'), log);
    expect(inserted.map(({ gross_piasters }) => gross_piasters)).toEqual([rest]);
  });

  it('takes by months the first rest above the limit: 384.17 over 197 sessions, month 1 is 7.84', async () => {
    const { service, inserted } = setUp({ programme: restOf(38_417, 197) });
    await service.programmePay(student, payOf('monthly'), log);
    expect(inserted.map(({ gross_piasters }) => gross_piasters)).toEqual([784]);
  });

  it('a running programme that meets it is refused nothing_due, the real reason in its one line', async () => {
    lines.length = 0;
    const world = setUp({ renew: { instalmentMonth: 2, ...restOf(400, 21) } });
    const sent = { enrollmentId: ENROLLMENT, saveCard: false, idempotencyKey: KEY };
    expect(await refusal(world.service.programmeRenew(student, sent, log))).toEqual(
      new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: 'nothing_due' }] }),
    );
    expect(world.inserted).toEqual([]);
    expect(lines).toEqual([
      [
        {
          studentUserId: STUDENT,
          enrollmentId: ENROLLMENT,
          reason: 'rest_does_not_split_by_month',
        },
        'A programme renewal was refused',
      ],
    ]);
  });
});

describe('a new hold while a programme order is payable (006:T009, FR-BOOK-12)', () => {
  it('hands the placement payments’ read of the student’s payable programme orders', async () => {
    const { service, handed } = setUp();
    await service.hold(student, { packageId: PACKAGE, slotId: SLOT, idempotencyKey: KEY });
    expect(handed).toEqual(['function']);
  });
});

// 006:T009 (the owner's Q-C2 (a)): checkout.current shows the student's payable programme order,
// which has no hold, beside the hold if there is one; continue hands its page back.
describe('checkout.current shows a payable programme order (006:T009, Q-C2 (a), R-509)', () => {
  const PROGRAMME_ENROLLMENT = id(61);
  const PROGRAMME_ORDER_EXPIRES = new Date('2026-11-03T08:07:00Z');
  const programmeOrder = { enrollmentId: PROGRAMME_ENROLLMENT, expiresAt: PROGRAMME_ORDER_EXPIRES };

  it('answers the programme order alone while it is payable and the student holds nothing', async () => {
    const { service, log } = setUp({ current: null, programmeOrder });
    await expect(service.current(student)).resolves.toEqual({
      programmeOrder: {
        enrollmentId: PROGRAMME_ENROLLMENT,
        expiresAt: PROGRAMME_ORDER_EXPIRES.toISOString(),
        canContinue: true,
      },
    });
    expect(log).toContainEqual(['programme order', STUDENT, NOW.toISOString()]);
  });

  it('answers it beside an own hold with no order yet', async () => {
    const { service } = setUp({ programmeOrder, order: null });
    const answer = await service.current(student);
    expect(answer.hold?.holdId).toBe(HOLD);
    expect(answer.programmeOrder?.enrollmentId).toBe(PROGRAMME_ENROLLMENT);
  });

  it('answers no programme order when none is payable', async () => {
    const { service } = setUp({ current: null });
    await expect(service.current(student)).resolves.toEqual({});
  });
});

// 006:T039 (B-MW lane c1; FR-766; ADR 0028 D2): `checkout.hold` asks the placement for every weekly
// time named, the old `slotId` read as one; one time is keyed as the old request was, so a retry
// across the change answers the first outcome.
describe('checkout.hold: the weekly times (006:T039)', () => {
  const SECOND = id(41);

  it('asks the placement for every time named, keyed on them', async () => {
    const { service, asked, idempotency } = setUp();
    await service.hold(student, {
      packageId: PACKAGE,
      slotIds: [SLOT, SECOND],
      idempotencyKey: KEY,
    });
    expect(asked).toEqual([[SLOT, SECOND]]);
    expect(idempotency.keyed).toEqual([{ packageId: PACKAGE, slotIds: [SLOT, SECOND] }]);
  });

  it('reads the old slotId as one time, and keys one time as the old request', async () => {
    const { service, asked, idempotency } = setUp();
    await service.hold(student, holdInput);
    await service.hold(student, {
      packageId: PACKAGE,
      slotIds: [SLOT],
      idempotencyKey: 'another-key',
    });
    expect(asked).toEqual([[SLOT], [SLOT]]);
    expect(idempotency.keyed).toEqual([
      { packageId: PACKAGE, slotId: SLOT },
      { packageId: PACKAGE, slotId: SLOT },
    ]);
  });
});

// 006:T040 (B-MW lane d; owner-decisions §H 52 (3), Q-d2 (a)): `checkout.hold` hands the student's
// optional preferences to the placement, which writes them on the lead hold; they are keyed with the
// times, and a request without them is keyed as before.
describe('checkout.hold: the student’s preferences (006:T040, §H 52 (3))', () => {
  const SECOND = id(41);

  // 006:T042 (rule d; §H 58): the count preference is dropped.
  it('red first: hands the preferences to the placement and keys them with the times', async () => {
    const { service, preferred, idempotency } = setUp();
    await service.hold(student, {
      packageId: PACKAGE,
      slotIds: [SLOT, SECOND],
      preferences: { durationMinutes: 45 },
      idempotencyKey: KEY,
    });
    expect(preferred).toEqual([{ durationMinutes: 45 }]);
    expect(idempotency.keyed).toEqual([
      {
        packageId: PACKAGE,
        slotIds: [SLOT, SECOND],
        preferences: { durationMinutes: 45 },
      },
    ]);
  });

  it('hands none and keys as before when none is stated', async () => {
    const { service, preferred, idempotency } = setUp();
    await service.hold(student, holdInput);
    expect(preferred).toEqual([undefined]);
    expect(idempotency.keyed).toEqual([{ packageId: PACKAGE, slotId: SLOT }]);
  });
});
