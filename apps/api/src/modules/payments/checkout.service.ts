// T036 (ARCHITECTURE §8.1 step for step; FR-BOOK-12, FR-351 to FR-357, R-208, M3) and T037 (FR-380 to
// FR-386, FR-BOOK-12 (c), data-model §2.4.1): the student's checkout, orchestrated by `payments`,
// which owns the orders and calls the gateway; every write to `slot_holds` and `enrollments` is a
// function of booking's entry on this module's transaction (R-208).
//
// KEYED IN TWO STEPS (the owner's decision of 2026-11-03). `IdempotencyService.run` claims the key,
// runs the effect and stores the outcome in one transaction, while the gateway is called outside any
// transaction. So `hold`, `pay` and `retry` first read the key (`completed`): a completed key answers
// its stored outcome and calls no gateway. Otherwise the gateway is called, then `run` records the
// order; when a duplicate with the same key committed first, `run` answers its outcome without
// running the effect here, and the order this call created is cancelled at the gateway. The stored
// outcome holds no address: a repeat reads it again from `payments.checkout_url_encrypted`, under
// `checkout.continue`'s conditions (the order `created` and before its `expires_at`), which settles
// R-DB-8 for the stored answer (the note under T036 of B28's T031). T175 (R1a): `hold`'s stored
// outcome holds no teacher's name either; either replay (the key read first, or `run`'s duplicate)
// reads it again through booking's `checkoutTeacherName`, the visibility predicate, and a teacher the
// student may no longer see answers `NOT_FOUND`.
//
// A NEW CHECKOUT (`hold`, FR-BOOK-12). Booking's `placeCheckoutHold` releases the student's own
// unexpired hold and places the new one in one transaction, or throws `PayableCheckout` when an
// order on the own hold is still payable: the transaction kept nothing, and the gateway is asked
// here, outside any transaction, to cancel that order. `cancelled` (also an order the gateway
// already ended) records the order failed, with its `order_failed` outcome, and the checkout starts
// again; `paid` and `in_progress` write nothing and refuse `PREVIOUS_CHECKOUT` as processing;
// `unsupported` refuses it as payable with the order's expiry (FR-BOOK-12 (b), (c)).
//
// A NEW ORDER (`retry`, FR-356). The enrollment and its hold are read before the gateway: another
// student's enrollment answers `NOT_FOUND` and an order that can no longer be created
// `ORDER_NOT_PAYABLE`, neither calling the gateway. The order is created no later than the hold's
// expiry minus the grace (FR-355), then recorded only in a transaction that locks the hold and the
// enrollment and finds them still as they were (booking's `lockOrderTarget`); otherwise the order is
// cancelled at the gateway where it allows, and the refusal answered. The address is encrypted to
// the order's row (R-DB-8), so the order's id is drawn before the row is written, and handed to the
// student only after the commit.
//
// WHAT THE STUDENT READS (T037; FR-BOOK-12 (c), FR-380 to FR-386, data-model §2.4.1). `current` is
// the student's own unexpired hold with its package's summary now, the first and last session it
// would get if confirmed now (booking's previews with `first_session_lead_hours`, FR-386, T085) and,
// after Pay, its last order and whether it can still be continued (`created`, before its
// `expires_at`); it decrypts nothing.
// `continue` answers `NOT_FOUND` unless the enrollment is the student's, and decrypts the last
// order's address only while that order is `created` and before its `expires_at`
// (`ORDER_NOT_PAYABLE` otherwise, nothing decrypted). `status` answers `NOT_FOUND` unless the
// enrollment is the student's, and its last order with the gateway's reference; `confirmed` comes
// only from the row (R-HONEST-1). The address is never logged: the logger's list redacts
// `checkoutUrl` (T037). 006:T009 (the owner's Q-C2 (a), R-509): `current` also answers the
// student's programme order still payable (`programmeOrder`), which has no hold; `continue` with its
// enrollment hands its page back as for any order.
//
// THE FIRST PAYMENT (`programme.pay`, 006:T009; FR-710 to FR-713, R-507, R-509, R-511). Keyed as Pay
// is, with no hold. Booking's `checkedProgrammePay` runs before the gateway and again in the
// recording transaction (the student's account, the own hold, the programme, the enrollments, then
// their orders): NOT_FOUND for another student, `not_offered`, `pay_by_passed`, `party_suspended`,
// and FR-BOOK-12's `PREVIOUS_CHECKOUT` while another checkout of the student, or an order of the
// programme itself, is still payable. The amount is `packages/money`'s (`firstPaymentOf`), from the
// rest, the offer's total less the assessment's fee as paid (`rest_not_positive` when nothing is
// left): in full the rest, by months month 1 of it (006:T027, DEC-117: the rest ÷ N a session, 4 a
// month, the last month the exact remainder). The fee is the assessment order's gross only where the
// assessment was `paid`, nothing where `free` or `none` (no order read). The rate and the 25 % are
// copied from the programme's row (R-511; 006:T027, FR-746); the order expires at the checkout's
// TTL or at `pay_by_at`, whichever is first; a ticked «save my card» is kept as `card_consent_at`
// (Q-4 (a)).
// 006:T051 (SRS DEC-145; FR-713 as amended), here and on the renewal: the card is saved with two
// ticks, the charge every 4 weeks and the Terms, each kept on the order with its text's version and
// the request's instant (`OrderConsents`). `ticksOf` runs after the key is read (a repeat answers its
// first outcome, whatever the Terms are now) and before any transaction: `consent_required`,
// `consent_not_asked`, `consent_outdated`. The Terms' version is `terms_version`, as 002:T205's
// `acceptTerms` and the sign-up read it: the raised version from its raise on, the text the page
// serves; its effective day blocks nothing and is not read. The first tick's amount is compared with
// the order's gross once booking's check has answered, before the gateway. With neither tick and
// `saveCard: false` the month is paid by hand (FR-713). Where no later month follows
// (`laterMonthFollows`: the last month, a programme of one month) `saveCard` is refused
// `consent_not_asked`, before the gateway. A rest too small to split by months
// (`programmeSplitsByMonth`) is refused by months `in_full_only`.
// 006:T016 (FR-716, FR-720): `payee_unverified` before the gateway while, in live mode, the
// teacher's payout account is not verified (T008's `createProgrammePayee`, the `payee` dependency).
//
// THE RENEWAL (`programme.renew`, 006:T016; FR-713a, FR-715, FR-716, FR-722, R-509, R-511). Keyed as
// `programme.pay` is, with no hold: the next month by hand («renew now», «pay now», «change card»).
// Booking's `checkedProgrammeRenew` runs before the gateway and again in the recording transaction
// (the accounts, the own hold, the programme, the enrollments, the month's orders, then FR-BOOK-12's),
// so an automatic order the sweep recorded meanwhile refuses `charge_pending` there and this order is
// cancelled at the gateway. The amount is `packages/money`'s month of the rest (`monthPaymentOf`,
// the fee deducted as `programme.pay` deducts it, 006:T027); the rate and
// the 25 % are copied from the programme's row; the order expires at the checkout's TTL; a ticked
// consent is kept as `card_consent_at` and its saved card replaces the row («change card», R-510);
// `payee_unverified` as above. The paid month resumes a paused programme in the confirm step.
//
// A CANCELLATION THE GATEWAY FAILS is reported (T111) and never hides the answer it followed: the
// order it left is the one FR-375's `duplicate_payment` case covers if it is ever paid.
//
// THE PUSHES (005:T016 of specs/005-certification; the note under T016, Q-N1 (a), Q-N3 (a)). One
// transaction here records a payment outcome that is pushed: `hold`'s, whose placement releases the
// expired holds on the slot and of the student (FR-351) and so can cancel an enrollment for an
// expired payment. It runs with an after-commit list of its own (booking's `withOutcomeNotices`),
// and booking's writer records the push with the outcome through the notice port `main.ts` binds
// (`notices`). The gateway's cancellation of an earlier order, recorded as a failed order
// (`recordCancelled`), pushes nothing (#148 Saif r1, Major 2): the platform cancelled it, and the
// placement then releases its hold as `checkout_abandoned`, so nothing is left to Retry. It records
// `order_failed` with `'without_push'`, so it binds no list and takes no lock on the student: no
// write of its transaction references the account.
import type {
  CheckoutHandover,
  CheckoutHoldInput,
  CheckoutHoldOutput,
  CheckoutContinueInput,
  CheckoutCurrentOutput,
  CheckoutPayInput,
  CheckoutPayOutput,
  CheckoutRetryInput,
  CheckoutStatusInput,
  CheckoutStatusOutput,
  ProgrammeCheckoutOutput,
  ProgrammeConsents,
  ProgrammePayInput,
  ProgrammeRenewInput,
} from '@ijazah/contracts';
import {
  AUTO_RENEW_CONSENT_VERSIONS,
  holdSlotIdsOf,
  laterMonthFollows,
  type MoneyAmount,
  teacherSharePercent,
  termsVersion,
} from '@ijazah/contracts';
import {
  money,
  type Money,
  type Piasters,
  piasters,
  programmeMonthAmount,
  programmeMonthCount,
  programmeSplitsByMonth,
  shareLeft,
  toPlainNumber,
  type UsdCents,
} from '@ijazah/money';
import { addMinutes } from '@ijazah/time';

import type { ColumnCipher } from '../../platform/crypto/encryption.js';
import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import { drawRowId } from '../../platform/db/row-id.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import { reportError } from '../../platform/errors/reporting.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type {
  IdempotencyService,
  JsonValue,
} from '../../platform/idempotency/idempotency.service.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { PaymentPort } from '../../platform/ports/payment/payment.port.js';
import {
  assessmentTeacherSharePercent,
  ijazahHalfReleasePercent,
  wholeNonNegative,
} from '../../platform/settings/registry.js';
import { TERMS_VERSION_SETTING } from '../../platform/settings/keys.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  type CheckoutEnrollmentRow,
  type CheckoutHold,
  type CheckoutPrices,
  type CheckoutOrdersAmong,
  activeProgrammeEnrollmentsOf,
  checkedProgrammePay,
  checkedProgrammeRenew,
  type MonthOrdersOf,
  PROGRAMME_RENEW_EARLY_DAYS_SETTING,
  type ProgrammeRenewTarget,
  type ProgrammeLog,
  type ProgrammePayTarget,
  checkoutTeacherName,
  closedProgramme,
  type CurrentHold,
  currentHoldOf,
  type EnrollmentStatusAnswer,
  enrollmentStatusOf,
  type Enrolment,
  enrollOnHold,
  type PayTarget,
  payStoreOver,
  payTargetOf,
  type QuotedSummary,
  quotedOf,
  feeEnrollmentOf,
  feeInCountry,
  type HeldOrdersOf,
  type HoldTerms,
  lockOrderTarget,
  newBookingsOff,
  newBookingsOn,
  type OrderStandings,
  PayableCheckout,
  type PayableProgrammeOrderOf,
  payByOf,
  placeCheckoutHold,
  previousCheckout,
  type PaymentOutcomeNotices,
  payTermsOf,
  readHoldTerms,
  recordOrderFailed,
  type RetryTarget,
  retryTargetOf,
  studentCheckoutEnrollment,
  withOutcomeNotices,
} from '../booking/index.js';
import { payoutRecipientOf } from '../identity/index.js';
import {
  type CountryClaim,
  feeToward,
  type PayableCountries,
  type PricedAmounts,
  quoteOf,
  type Quotes,
} from '../pricing/index.js';
import {
  type AddressedOrder,
  type AssessmentOrder,
  assessmentOrderOf,
  checkoutOrdersAmong,
  heldOrdersOf,
  insertOrder,
  insertZeroOrder,
  lastOrderOf,
  type NewOrder,
  type OrderConsents,
  orderById,
  payableProgrammeOrderAmong,
  type PaymentGateway,
  type ZeroOrder,
} from './checkout.repository.js';
import { canChargeOf, requireChargeable } from './chargeable-currency.js';
import { orderStandingsOf } from './order-standing.repository.js';
import { lockOrder, PaymentsRepository, programmeMonthOrdersOf } from './payments.repository.js';
import {
  chargeOf,
  type OrderAmount,
  orderAmountsOf,
  poundsOrder,
  pricedOrder,
  quotedMonth,
  type QuotedOffer,
  quotedRest,
  sameOrderAmount,
} from './programme-amounts.js';
import type { ProgrammePayee } from './programme-payee.js';

/**
 * 006:T009 (FR-711; K-5), 006:T027 (SRS DEC-117, FR-748; Q-5 (a)): the first payment's amount,
 * `packages/money`'s, from the rest, the offer's total less the assessment's fee as paid; refused when
 * nothing is left (`rest_not_positive`, U-6), in either plan, and by months when the rest does not
 * split (`in_full_only`, 006:T051). In full: the rest. By months: month 1
 * of the rest over the offer's sessions (`programmeMonthAmount`), the whole rest when it has 4
 * sessions or fewer. 10,000 EGP over 40 sessions with a 500 fee: 9,500, or 950. 006:T040 (owner-decisions
 * §H 52 (1); SRS DEC-122): a month is 4 sessions of each of the enrollment's N weekly times: 1,900 at
 * N = 2 (5 months), 2,850 at N = 3.
 */
function firstPaymentOf(
  plan: ProgrammePayInput['plan'],
  target: Pick<ProgrammePayTarget, 'offerSessionCount' | 'weeklyTimes' | 'total_piasters'>,
  price: ProgrammePrice,
  refuse: Refuse,
): OrderAmount {
  const { offerSessionCount, weeklyTimes } = target;
  if ('offer' in price) {
    // 006:T061: a rest of 0 is confirmed with no gateway, in full only (FR-815).
    const amount = plan === 'in_full' ? quotedRest(price) : quotedMonth(price, 1, weeklyTimes);
    if (amount === null) throw refuse('in_full_only');
    return amount;
  }
  const { fee_piasters } = price;
  const rest_piasters = shareLeft(target.total_piasters, [], fee_piasters);
  if (toPlainNumber(rest_piasters) === 0) throw refuse('rest_not_positive');
  if (plan === 'in_full') return poundsOrder(rest_piasters);
  if (!programmeSplitsByMonth(rest_piasters, offerSessionCount, weeklyTimes)) {
    throw refuse('in_full_only');
  }
  return poundsOrder(programmeMonthAmount(rest_piasters, offerSessionCount, 1, weeklyTimes));
}

/**
 * 006:T061 (FR-807, FR-811): what a programme's orders are priced from: its frozen quotes, or, on one
 * from before the country batch, the assessment's fee as paid, in pounds.
 */
type ProgrammePrice = QuotedOffer | { readonly fee_piasters: Piasters };

/** A refusal's code, and the reason its line logs where the code alone does not say it. */
type Refuse = (code: string, reason?: string) => DomainError;

/**
 * 006:T051 (2026-12-15): a card is saved for later months only, so `saveCard` on a month none follows
 * is refused; the month itself is paid by hand.
 */
function requireLaterMonth(
  month: number,
  { offerSessionCount, weeklyTimes }: Pick<ProgrammePayTarget, 'offerSessionCount' | 'weeklyTimes'>,
  saveCard: boolean,
  refuse: Refuse,
): void {
  if (saveCard && !laterMonthFollows(month, programmeMonthCount(offerSessionCount, weeklyTimes))) {
    throw refuse('consent_not_asked');
  }
}

/**
 * 006:T016 (FR-733): a programme payment's refusal before the gateway, `CONFLICT` with its cause,
 * its one line of ids and the reason logged.
 */
function programmeRefusal(
  log: ProgrammeLog,
  ids: { readonly studentUserId: string; readonly enrollmentId: string },
  code: string,
  message: string,
  reason = code,
): DomainError {
  log.info({ ...ids, reason }, message);
  return markRefusalLogged(
    new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code }] }),
  );
}

/** 006:T051: the two ticks as the key hashes them; a payment by hand is keyed as before. */
function keyedConsents(
  consents: ProgrammeConsents | undefined,
): Readonly<Record<string, string | number>> {
  return {
    ...(consents?.autoRenew === undefined
      ? {}
      : {
          consentText: consents.autoRenew.textVersion,
          ...(consents.autoRenew.amount === undefined
            ? {}
            : {
                consentCurrency: consents.autoRenew.amount.currency,
                consentAmount_minor: consents.autoRenew.amount.amount_minor,
              }),
          ...(consents.autoRenew.amount_piasters === undefined
            ? {}
            : { consentAmount_piasters: consents.autoRenew.amount_piasters }),
        }),
    ...(consents?.terms === undefined ? {} : { consentTerms: consents.terms.termsVersion }),
  };
}

/**
 * 006:T051, 006:T061 (FR-811): the amount read in the first tick is the one the order charges, in its
 * currency and to its smallest unit, the instalment fee in it.
 */
function requireAmountRead(
  ticks: CheckedTicks | null,
  { charged }: OrderAmount,
  refuse: Refuse,
): void {
  if (ticks === null) return;
  const { currency, amount_minor } = ticks.read;
  if (currency !== charged.currency || amount_minor !== charged.amount_minor) {
    throw refuse('consent_outdated');
  }
}

/** 006:T061: the amount the first tick named; none where the request gave neither field. */
function amountRead({
  amount,
  amount_piasters,
}: NonNullable<ProgrammeConsents['autoRenew']>): Money | undefined {
  if (amount !== undefined) return money(amount.currency, amount.amount_minor);
  return amount_piasters === undefined ? undefined : money(ORDER_CURRENCY, amount_piasters);
}

/** 006:T051: both ticks of a payment that saves the card, as checked; the evidence its order keeps. */
interface CheckedTicks {
  readonly evidence: OrderConsents;
  /** The amount the student read in the first tick. */
  readonly read: Money;
}

/**
 * 006:T016 (K-5), 006:T027 (SRS DEC-117, FR-748; Q-5 (a)): month `month`'s amount by hand,
 * `packages/money`'s `programmeMonthAmount`: the offer's total less the assessment's fee as paid,
 * over the offer's sessions, 4 a month, the last month the exact remainder. 10,000 EGP over 40
 * sessions with a 500 fee: month 2 is 950; over 42 sessions (10,500), month 11 is 476.00. Booking's
 * check answers only a month still to pay (`months_paid` < `month_count`); a month past the offer's
 * is refused by `packages/money`. 006:T040 (§H 52 (1)): 4 × N sessions a month over the enrollment's N
 * weekly times: at N = 3, months 1 to 3 are 2,850 and month 4 the remainder 950.
 */
function monthPaymentOf(
  target: Pick<
    ProgrammeRenewTarget,
    'instalmentMonth' | 'offerSessionCount' | 'weeklyTimes' | 'total_piasters'
  >,
  price: ProgrammePrice,
  refuse: Refuse,
): OrderAmount {
  const { offerSessionCount, weeklyTimes } = target;
  if ('offer' in price) {
    const amount = quotedMonth(price, target.instalmentMonth, weeklyTimes);
    if (amount === null) throw refuse('nothing_due', 'rest_does_not_split_by_month');
    return amount;
  }
  const { fee_piasters } = price;
  const rest_piasters = shareLeft(target.total_piasters, [], fee_piasters);
  // 006:T051: no programme starts by months on such a rest; were one running, a typed refusal.
  if (!programmeSplitsByMonth(rest_piasters, offerSessionCount, weeklyTimes)) {
    throw refuse('nothing_due', 'rest_does_not_split_by_month');
  }
  return poundsOrder(
    programmeMonthAmount(rest_piasters, offerSessionCount, target.instalmentMonth, weeklyTimes),
  );
}

/**
 * 006:T027 (FR-746; ADR 0025 D6; the owner's W-1 (b)): a programme order's rate and 25 %, the
 * programme's own, copied at its start; never the assessment order's after it, nor the settings now.
 */
function orderRatesOf(
  rates: ProgrammePayTarget['rates'],
): Pick<AssessmentOrder, 'teacherShareRatePercent' | 'halfReleaseRatePercent'> {
  return {
    teacherShareRatePercent: rates.teacherSharePercent,
    halfReleaseRatePercent: rates.halfReleasePercent,
  };
}

/** A programme payment's answer: its page, and that nothing is left to pay for an order of 0. */
function addressOf({ checkoutUrl, paid }: CheckoutHandover): ProgrammeCheckoutOutput {
  return { checkoutUrl, ...(paid === undefined ? {} : { paid }) };
}

/** The column the hosted checkout's address is encrypted under, bound to the order's id (R-DB-8). */
export const CHECKOUT_URL_COLUMN = 'payments.checkout_url_encrypted';

/** The currency of an order priced with no quote: piasters are the pound's hundredths (R-MONEY-1). */
const ORDER_CURRENCY = 'EGP';

/**
 * T104 (ADR 0025 D1, SRS DEC-80, §3.14): the teacher's share of each gateway order, whole percent,
 * an administrator's setting (seed default 70). Read when an order is created and kept on it, so a
 * change reaches new orders only; a value outside 0 to 100 fails closed before the gateway.
 */
export const TEACHER_SHARE_SETTING = 'teacher_share_percent';

/**
 * 006:T027 (SRS §3.14, DEC-117; the owner's Q-4 (a), Q-m1 (a)): the teacher's share of a paid
 * assessment's fee, whole percent (seed default 70), read when the assessment's order is created and
 * kept on it as its rate; the confirm step copies it to the programme as its assessment percent.
 */
export const ASSESSMENT_TEACHER_SHARE_SETTING = 'assessment_teacher_share_percent';

/**
 * 003:T105 (ADR 0025 D2, D6, SRS DEC-81, §3.14; Q-4 (a)): the percent of the teacher's share released
 * at half the sessions on the ijazah track (seed default 25). Read when an `ijazah_track` order is
 * created and kept on it; a value outside 0 to 100 fails closed before the gateway.
 */
export const IJAZAH_HALF_RELEASE_SETTING = 'ijazah_half_release_percent';

/** The student asking, from the session, never from input (R-GENDER-4). */
export interface CheckoutStudent {
  readonly userId: string;
  readonly gender: RequesterGender;
  /** 006:T056 (FR-805): the country the request claims, read by a hold and a renewal's payment. */
  readonly countryClaim?: CountryClaim | null;
}

/** A keyed request of the checkout (`packages/contracts`' `idempotent-procedures.ts`). */
interface KeyedRequest {
  readonly scope:
    'checkout.hold' | 'checkout.pay' | 'checkout.retry' | 'programme.pay' | 'programme.renew';
  readonly key: string;
  readonly actorId: string;
  readonly input: { readonly [key: string]: JsonValue };
}

/** What `run` stores for an order: no address (the owner's decision of 2026-11-03). */
interface StoredOrder {
  readonly paymentId: string;
  /** 006:T061: `paid` is `yes` on an order of 0, settled where it was recorded. */
  readonly orderExpiresAt: string;
  /** Pay's also holds `enrollmentId`, the enrollment it wrote. */
  readonly [key: string]: string;
}

/** The enrollment a stored Pay outcome names. */
function enrollmentOf(stored: StoredOrder): string {
  const enrollmentId = stored['enrollmentId'];
  if (enrollmentId === undefined) {
    throw new Error('checkout: a stored Pay outcome without its enrollment');
  }
  return enrollmentId;
}

/** The steps the service takes on the database, each a function of an owner's entry; faked in a spec. */
export interface CheckoutSteps {
  transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T>;
  /** T175: the teacher's name if the student may see the teacher, else null (booking's `checkoutTeacherName`). */
  teacherName(
    tx: Transaction,
    requester: RequesterGender,
    teacherUserId: string,
  ): Promise<string | null>;
  placeHold(
    tx: Transaction,
    student: CheckoutStudent,
    request: {
      readonly packageId: string;
      readonly slotIds: readonly string[];
      /** 006:T040 (owner-decisions §H 52 (3)): the student's optional preferences. */
      readonly preferences?: {
        readonly durationMinutes?: number | undefined;
        readonly sessionCount?: number | undefined;
      };
    },
    dependencies: {
      readonly terms: HoldTerms;
      readonly orders: OrderStandings;
      readonly heldOrders: HeldOrdersOf;
      /** 006:T009: the student's payable programme order, which refuses a new hold (FR-BOOK-12). */
      readonly programmeOrders: PayableProgrammeOrderOf;
    },
  ): Promise<CheckoutHold>;
  retryTarget(tx: Transaction, studentUserId: string, enrollmentId: string): Promise<RetryTarget>;
  lockOrderTarget(
    tx: Transaction,
    target: {
      readonly holdId: string;
      readonly enrollmentId: string;
      readonly studentUserId: string;
    },
    stillPayable: (holdExpiresAt: Date) => boolean,
  ): Promise<void>;
  insertOrder(tx: Transaction, order: NewOrder): Promise<void>;
  /** 006:T061 (FR-815): an order of 0, written `paid`. */
  insertZeroOrder(tx: Transaction, order: ZeroOrder): Promise<void>;
  /** 006:T060: the fee in the hold's country now; undefined with none (booking's `feeInCountry`). */
  feeInCountry?(
    tx: Transaction,
    hold: PayTarget['hold'],
    fee_usd_cents: UsdCents | undefined,
  ): Promise<PricedAmounts | undefined>;
  /** 006:T061: the enrollment's frozen quotes; none where nothing was frozen (pounds, as before). */
  quoteOf?: typeof quoteOf;
  /** Records an order the gateway cancelled as failed, in a transaction of its own (FR-BOOK-12 (b)). */
  recordCancelled(enrollmentId: string, paymentId: string): Promise<void>;
  studentEnrollment(
    tx: Transaction,
    enrollmentId: string,
    studentUserId: string,
  ): Promise<CheckoutEnrollmentRow | null>;
  orderById(tx: Transaction, paymentId: string): Promise<AddressedOrder | null>;
  lastOrderOf(tx: Transaction, enrollmentId: string): Promise<AddressedOrder | null>;
  drawRowId(): Promise<string>;
  /** The student's current hold at `rule.now`, previewed with `rule.leadHours` (booking's `currentHoldOf`, T037, T085). */
  currentHold(
    tx: Transaction,
    student: CheckoutStudent,
    rule: Pick<HoldTerms, 'now' | 'leadHours'>,
  ): Promise<CurrentHold | null>;
  /** The student's own enrollment's status (booking's `enrollmentStatusOf`, T037). */
  enrollmentStatus(
    tx: Transaction,
    studentUserId: string,
    enrollmentId: string,
  ): Promise<EnrollmentStatusAnswer>;
  /** Pay's checks before the gateway (booking's `payTargetOf`). */
  payTarget(
    tx: Transaction,
    request: { readonly studentUserId: string; readonly holdId: string; readonly at: Date },
    quoted: QuotedSummary,
  ): Promise<PayTarget>;
  /** Pay's transaction on booking's side (booking's `enrollOnHold`). */
  enrollOnHold(tx: Transaction, target: PayTarget, enrolment: Enrolment): Promise<void>;
  /** 003:T101: the teacher's verified payout recipient; null when none (identity's `payoutRecipientOf`). */
  payoutRecipient(teacherUserId: string): Promise<string | null>;
  /** 006:T009: `programme.pay`'s check, before the gateway and under the record's locks (booking). */
  programmePayTarget(
    tx: Transaction,
    request: {
      readonly studentUserId: string;
      readonly enrollmentId: string;
      // 006:T028 (FR-753): the plan asked, refused `in_full_only` by months on recitation.
      readonly plan?: 'in_full' | 'monthly';
      /** 006:T056 (FR-805): read for a renewal alone. */
      readonly countryClaim?: CountryClaim | null;
      /** 006:T060: the total the student saw, compared with the quote's. */
      readonly quotedTotal?: MoneyAmount;
    },
    dependencies: { readonly orders: CheckoutOrdersAmong; readonly log: ProgrammeLog },
  ): Promise<ProgrammePayTarget>;
  /**
   * 006:T009 (Q-C2 (a)): the student's programme order still payable at `at`, or null: booking's
   * active programmes of the student, then payments' read among them; no lock.
   */
  programmeOrderOf(
    tx: Transaction,
    studentUserId: string,
    at: Date,
  ): Promise<{ readonly enrollmentId: string; readonly expiresAt: Date } | null>;
  /** 006:T009 (R-511): the programme's assessment order, its gross and rates (payments' own read). */
  assessmentOrderOf(tx: Transaction, enrollmentId: string): Promise<AssessmentOrder>;
  /** 006:T016: `programme.renew`'s check, before the gateway and under the record's locks (booking). */
  programmeRenewTarget(
    tx: Transaction,
    request: { readonly studentUserId: string; readonly enrollmentId: string },
    dependencies: {
      readonly orders: CheckoutOrdersAmong;
      readonly monthOrders: MonthOrdersOf;
      readonly earlyDays: number;
      readonly log: ProgrammeLog;
    },
  ): Promise<ProgrammeRenewTarget>;
}

/**
 * The steps over the process's client and the owners' entries; 005:T016: `notices`, the payment
 * pushes' port, handed to the placement (the failed order's record pushes nothing, Major 2).
 * 006:T039: `log`, where the placement logs a refusal of the weekly times. 006:T056: `countries`,
 * pricing's check of the country (FR-805), on the hold, Pay and a renewal's payment; none bound, none
 * is refused for its country. 006:T059: `prices`, the summary's in the hold's country. 002:T250:
 * `newBookings`, the switch Pay reads under its locks; none bound, Pay fails closed.
 */
export function checkoutStepsOver(
  database: Database,
  cipher: Pick<ColumnCipher, 'decrypt'>,
  notices: PaymentOutcomeNotices,
  now: () => Date = () => new Date(),
  log?: Pick<Logger, 'info'>,
  countries?: PayableCountries,
  prices?: CheckoutPrices,
  quotes?: Quotes,
  newBookings: () => Promise<boolean> = () =>
    Promise.reject(new Error('checkout: no reader of the new-bookings switch is bound')),
): CheckoutSteps {
  const pay = payStoreOver(payableProgrammeOrderAmong, newBookings, quotes);
  return {
    currentHold: (tx, student, rule) => currentHoldOf(tx, student, rule, undefined, prices),
    feeInCountry: (tx, hold, fee_usd_cents) => feeInCountry(tx, hold, fee_usd_cents, quotes),
    quoteOf,
    enrollmentStatus: (tx, studentUserId, enrollmentId) =>
      enrollmentStatusOf(tx, studentUserId, enrollmentId, undefined, prices?.countries),
    payTarget: (tx, request, quoted) => payTargetOf(tx, request, quoted, pay, countries),
    enrollOnHold: async (tx, target, enrolment) => {
      await enrollOnHold(tx, target, enrolment, pay);
    },
    transaction: (work) => database.$transaction(work),
    teacherName: checkoutTeacherName,
    placeHold: (tx, student, request, dependencies) =>
      placeCheckoutHold(tx, student, request, {
        ...dependencies,
        notices,
        ...(log === undefined ? {} : { log }),
        ...(countries === undefined ? {} : { countries }),
        ...(prices === undefined ? {} : { prices }),
      }),
    retryTarget: (tx, studentUserId, enrollmentId) =>
      retryTargetOf(tx, studentUserId, enrollmentId),
    lockOrderTarget: (tx, target, stillPayable) => lockOrderTarget(tx, target, stillPayable),
    insertOrder,
    insertZeroOrder,
    recordCancelled: (enrollmentId, paymentId) =>
      database.$transaction(async (tx) => {
        // The enrollment and the order (T005), as the order event branch locks them (T038); no
        // push, so nothing references the student (this file's head, #148 Saif r1, Major 2).
        await lockOrder(tx, { paymentId, enrollmentId });
        const orders = new PaymentsRepository(tx);
        if ((await orders.statusOf(paymentId)) !== 'created') return;
        await orders.moveOrder(paymentId, 'failed', undefined);
        await recordOrderFailed(tx, enrollmentId, paymentId, now(), 'without_push');
      }),
    studentEnrollment: studentCheckoutEnrollment,
    orderById,
    lastOrderOf,
    drawRowId: () => drawRowId(database),
    payoutRecipient: (teacherUserId) => payoutRecipientOf(database, cipher, teacherUserId),
    programmePayTarget: (tx, request, dependencies) =>
      checkedProgrammePay(tx, request, {
        ...dependencies,
        ...(countries === undefined ? {} : { countries }),
        ...(quotes === undefined ? {} : { quotes }),
      }),
    programmeOrderOf: async (tx, studentUserId, at) =>
      payableProgrammeOrderAmong(tx, await activeProgrammeEnrollmentsOf(tx, studentUserId), at),
    assessmentOrderOf,
    programmeRenewTarget: checkedProgrammeRenew,
  };
}

/**
 * 006:T061 (FR-815; ADR 0031 D7): how an order of 0 is settled in the transaction that records it, the
 * confirm job's own step handed in by the composition root (payments imports no job, and the job stays
 * the one path to a confirmed enrollment, R-HONEST-1).
 */
export interface ZeroOrders {
  /** What an app from before `paid` opens in the browser, where nothing is paid. */
  readonly address: string;
  /** Reads the settings the step needs, before the transaction. */
  prepare(): Promise<ZeroOrderSettlement>;
}

export interface ZeroOrderSettlement {
  /** The confirm step's locks, before any other of the transaction's. */
  lock(tx: Transaction, enrollmentId: string): Promise<void>;
  /** Settles the order; throws where the enrollment is not confirmed by it. */
  settle(tx: Transaction, paymentId: string): Promise<void>;
}

export interface CheckoutDependencies {
  readonly settings: SettingsReader;
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run' | 'completed'>;
  readonly payment: Pick<PaymentPort, 'createCheckout' | 'cancelCheckout'> &
    Partial<Pick<PaymentPort, 'canCharge'>>;
  /** 006:T061 (FR-815): the confirm step of an order of 0; none bound, such an order throws. */
  readonly zeroOrders?: ZeroOrders;
  readonly cipher: Pick<ColumnCipher, 'encrypt' | 'decrypt'>;
  /** The gateway the payment port is: `config.PAYMENT_GATEWAY` (ERD `payments.gateway`). */
  readonly gateway: PaymentGateway;
  readonly steps: CheckoutSteps;
  readonly now?: () => Date;
  /** The process's error reporting (T111); a recorder in the specs. */
  readonly report?: (error: Error) => void;
  /**
   * 006:T016 (FR-716, FR-720; PR #153 r3 Minor 1, r4 Minor 2): «unverified in live mode», T008's
   * payments entry (`createProgrammePayee`) over the payment mode the composition root hands in;
   * `programme.pay` and `programme.renew` refuse `payee_unverified` before the gateway while it
   * answers true. None bound: nothing is refused here, and a live gateway refuses an order with no
   * payee itself (`paymob.adapter.ts`).
   */
  readonly payee?: Pick<ProgrammePayee, 'unverifiedInLiveMode'>;
  /** 006:T060: where a price in a currency no order can be created in is logged (ids, the cause). */
  readonly log?: Pick<Logger, 'info'>;
}

/**
 * T175 (R1a; the note under T175, (1)): what `checkout.hold`'s key stores, its answer without the
 * teacher's name; a replay reads the name again through the visibility predicate.
 */
type StoredHold = Omit<CheckoutHoldOutput, 'summary'> & {
  readonly summary: Omit<CheckoutHoldOutput['summary'], 'teacher'> & {
    readonly teacher: { readonly teacherId: string };
  };
};

/** T175: the stored hold with the teacher's name, as `checkout.hold` answers it. */
function namedHold(stored: StoredHold, displayName: string): CheckoutHoldOutput {
  const { teacherId } = stored.summary.teacher;
  return { ...stored, summary: { ...stored.summary, teacher: { teacherId, displayName } } };
}

function storedHoldOf(held: CheckoutHold, terms: Pick<HoldTerms, 'graceMinutes'>): StoredHold {
  return {
    holdId: held.holdId,
    expiresAt: held.expiresAt.toISOString(),
    payBy: payByOf(held.expiresAt, terms).toISOString(),
    summary: { ...held.summary, teacher: { teacherId: held.summary.teacher.teacherId } },
    firstSession: {
      localDate: held.firstSession.requestedLocalDate,
      startsAt: held.firstSession.startsAt,
    },
    lastSession: {
      localDate: held.lastSession.requestedLocalDate,
      startsAt: held.lastSession.startsAt,
    },
  };
}

/** What an order's creation and record need. */
interface OrderToCreate {
  readonly enrollmentId: string;
  /** 003:T101: whose payout recipient the share is split to. */
  readonly teacherUserId: string;
  /** 006:T061: what it charges, computed here before the gateway. */
  readonly amount: OrderAmount;
  /**
   * 006:T061: the same computed again under the record's locks, once `lockTarget` wrote or repriced
   * the quote; another amount than the gateway's order refuses `SUMMARY_CHANGED`.
   */
  readonly amountNow: (tx: Transaction) => Promise<OrderAmount>;
  /** 003:T105: the package's track, which decides whether the ijazah half's percent is kept. */
  readonly track: 'recitation' | 'ijazah_track';
  /**
   * 006:T005 (R-502, R-511, FR-701): `assessment` for a programme package's assessment, its gross
   * the fee and its rate and 25 % read as a package's; `package` otherwise. 006:T009:
   * `rest_in_full` or `instalment` for `programme.pay`.
   */
  readonly kind: 'package' | 'assessment' | 'rest_in_full' | 'instalment';
  /** 006:T009: the instalment's month (month 1 for `programme.pay`). */
  readonly instalmentMonth?: number;
  /** 006:T009 (Q-4 (a)), 006:T051: both ticks' evidence, when the card is to be saved. */
  readonly consents?: OrderConsents;
  /**
   * 006:T009 (R-511, ADR 0025 D6): the rate and the 25 % copied from the programme, in place of
   * the settings' values read now; 006:T027: the programme's row's (`orderRatesOf`).
   */
  readonly rates?: Pick<AssessmentOrder, 'teacherShareRatePercent' | 'halfReleaseRatePercent'>;
  readonly latestExpiry: Date;
  /** Locks and checks what the order is recorded on, in the recording transaction. */
  readonly lockTarget: (tx: Transaction) => Promise<void>;
}

export class CheckoutService {
  readonly #settings: SettingsReader;
  readonly #idempotency: CheckoutDependencies['idempotency'];
  readonly #payment: CheckoutDependencies['payment'];
  readonly #cipher: CheckoutDependencies['cipher'];
  readonly #gateway: PaymentGateway;
  readonly #steps: CheckoutSteps;
  readonly #now: () => Date;
  readonly #report: (error: Error) => void;
  readonly #payee: CheckoutDependencies['payee'];
  readonly #log: CheckoutDependencies['log'];
  readonly #zeroOrders: ZeroOrders | undefined;

  constructor(dependencies: CheckoutDependencies) {
    this.#settings = dependencies.settings;
    this.#idempotency = dependencies.idempotency;
    this.#payment = dependencies.payment;
    this.#cipher = dependencies.cipher;
    this.#gateway = dependencies.gateway;
    this.#steps = dependencies.steps;
    this.#now = dependencies.now ?? (() => new Date());
    this.#report = dependencies.report ?? reportError;
    this.#payee = dependencies.payee;
    this.#log = dependencies.log;
    this.#zeroOrders = dependencies.zeroOrders;
  }

  /** `checkout.hold` (FR-351 to FR-353, FR-BOOK-12, FR-357). */
  async hold(student: CheckoutStudent, input: CheckoutHoldInput): Promise<CheckoutHoldOutput> {
    const { packageId, preferences } = input;
    // 006:T039 (FR-766): the weekly times, the old `slotId` read as one; one time is keyed as the
    // old request was, so a key kept across the change answers its first outcome.
    const slotIds = holdSlotIdsOf(input);
    const [only] = slotIds;
    const request = {
      scope: 'checkout.hold' as const,
      key: input.idempotencyKey,
      actorId: student.userId,
      // 006:T040 (owner-decisions §H 52 (3)): the preferences keyed with the times when stated.
      input: {
        ...(slotIds.length === 1 && only !== undefined
          ? { packageId, slotId: only }
          : { packageId, slotIds: [...slotIds] }),
        ...(preferences === undefined ? {} : { preferences }),
      },
    };
    const stored = await this.#idempotency.completed<StoredHold>(request);
    if (stored !== undefined) return this.#namedAgain(student, stored);
    // 002:T250 (DEC-165): before anything is placed, or a previous order is cancelled.
    if (!(await newBookingsOn(this.#settings))) throw newBookingsOff();
    const recordedFailed = new Set<string>();
    for (;;) {
      const terms = await readHoldTerms(this.#settings, this.#now());
      // T175: the name the placement read, kept in this call only; unset when `run` replayed a key.
      const placed: { name?: string } = {};
      try {
        // 005:T016: the placement's releases can push `payment_expired` (this file's head).
        const outcome = await withOutcomeNotices<StoredHold>(
          (work) => this.#idempotency.run(request, work),
          async (tx) => {
            const held = await this.#steps.placeHold(
              tx,
              student,
              { packageId, slotIds, ...(preferences === undefined ? {} : { preferences }) },
              {
                terms,
                orders: orderStandingsOf,
                heldOrders: heldOrdersOf,
                programmeOrders: payableProgrammeOrderAmong,
              },
            );
            placed.name = held.summary.teacher.displayName;
            return storedHoldOf(held, terms);
          },
        );
        return placed.name === undefined
          ? await this.#namedAgain(student, outcome)
          : namedHold(outcome, placed.name);
      } catch (error) {
        if (!(error instanceof PayableCheckout)) throw error;
        if (recordedFailed.has(error.order.paymentId)) {
          throw new Error('checkout: an order recorded failed came back payable', { cause: error });
        }
        await this.#cancelPrevious(error);
        recordedFailed.add(error.order.paymentId);
      }
    }
  }

  /**
   * T175: a replayed hold with the teacher's name read again through the visibility predicate,
   * `NOT_FOUND` once the student may no longer see the teacher (R-GENDER-2).
   */
  async #namedAgain(student: CheckoutStudent, stored: StoredHold): Promise<CheckoutHoldOutput> {
    const name = await this.#steps.transaction((tx) =>
      this.#steps.teacherName(tx, student.gender, stored.summary.teacher.teacherId),
    );
    if (name === null) throw new DomainError('NOT_FOUND');
    return namedHold(stored, name);
  }

  /** `checkout.retry` (FR-356, FR-357): a new order on the same hold. */
  async retry(student: CheckoutStudent, input: CheckoutRetryInput): Promise<CheckoutHandover> {
    const { enrollmentId } = input;
    const request = {
      scope: 'checkout.retry' as const,
      key: input.idempotencyKey,
      actorId: student.userId,
      input: { enrollmentId },
    };
    const stored = await this.#idempotency.completed<StoredOrder>(request);
    if (stored !== undefined) return this.#handoverAgain(stored.paymentId);
    const now = this.#now();
    const terms = await readHoldTerms(this.#settings, now);
    const lastMoment = (holdExpiresAt: Date) => payByOf(holdExpiresAt, terms);
    const stillPayable = (holdExpiresAt: Date) =>
      lastMoment(holdExpiresAt).getTime() > now.getTime();
    const { enrollment, hold, kind, amount } = await this.#steps.transaction(async (tx) => {
      const found = await this.#steps.retryTarget(tx, student.userId, enrollmentId);
      const price_piasters = piasters(Number(found.enrollment.snapshotPricePiasters));
      return {
        ...found,
        amount: await this.#firstOrder(tx, enrollmentId, found.kind, price_piasters),
      };
    });
    if (hold === null || enrollment.status !== 'pending_payment' || !stillPayable(hold.expiresAt)) {
      throw new DomainError('ORDER_NOT_PAYABLE');
    }
    const snapshotPrice_piasters = piasters(Number(enrollment.snapshotPricePiasters));
    const { checkoutUrl, orderExpiresAt } = await this.#createAndRecord(request, {
      enrollmentId,
      teacherUserId: enrollment.teacherUserId,
      amount,
      amountNow: (tx) => this.#firstOrder(tx, enrollmentId, kind, snapshotPrice_piasters),
      track: enrollment.snapshotTrack,
      kind,
      latestExpiry: lastMoment(hold.expiresAt),
      lockTarget: (tx) =>
        this.#steps.lockOrderTarget(
          tx,
          { holdId: hold.id, enrollmentId, studentUserId: student.userId },
          stillPayable,
        ),
    });
    return { checkoutUrl, orderExpiresAt };
  }

  /**
   * `checkout.pay` (FR-354, FR-355, FR-357, FR-358; the owner's decisions of 2026-11-03): the
   * enrollment's id drawn first and handed to the gateway, the order created outside any
   * transaction, then the enrollment written, the hold linked and the order recorded in one
   * transaction under booking's locks; the address handed over only after its commit. A package no
   * longer as the student saw it refuses `SUMMARY_CHANGED` before the gateway, and again under the
   * locks, where the order just created is then cancelled.
   */
  async pay(student: CheckoutStudent, input: CheckoutPayInput): Promise<CheckoutPayOutput> {
    const { holdId } = input;
    const quoted = quotedOf(input.quoted);
    const request = {
      scope: 'checkout.pay' as const,
      key: input.idempotencyKey,
      actorId: student.userId,
      input: { holdId, ...input.quoted },
    };
    const stored = await this.#idempotency.completed<StoredOrder>(request);
    if (stored !== undefined) {
      return { enrollmentId: enrollmentOf(stored), ...(await this.#answerAgain(stored)) };
    }
    // 002:T250 (DEC-165): before the gateway; `enrollOnHold` reads it again under the locks.
    if (!(await newBookingsOn(this.#settings))) throw newBookingsOff();
    const now = this.#now();
    const terms = await readHoldTerms(this.#settings, now);
    const { leadHours } = terms;
    const target = await this.#steps.transaction((tx) =>
      this.#steps.payTarget(tx, { studentUserId: student.userId, holdId, at: now }, quoted),
    );
    const latestExpiry = payByOf(target.hold.expiresAt, terms);
    if (latestExpiry.getTime() <= now.getTime()) throw new DomainError('HOLD_EXPIRED');
    // 006:T005: the order's kind and gross, an assessment's fee checked before the gateway.
    const payOrder = await payTermsOf(
      target,
      quoted,
      terms.programme ?? closedProgramme,
      (fee_usd_cents) =>
        this.#steps.transaction(async (tx) =>
          this.#steps.feeInCountry?.(tx, target.hold, fee_usd_cents),
        ),
    );
    const enrollmentId = await this.#steps.drawRowId();
    const recorded = await this.#createAndRecord(
      request,
      {
        enrollmentId,
        teacherUserId: target.teacherUserId,
        amount:
          payOrder.priced === undefined
            ? poundsOrder(payOrder.price_piasters)
            : pricedOrder(payOrder.priced),
        amountNow: (tx) =>
          this.#firstOrder(tx, enrollmentId, payOrder.kind, payOrder.price_piasters),
        // The quoted track: booking checks it against the package under the locks (SUMMARY_CHANGED).
        track: quoted.track,
        kind: payOrder.kind,
        latestExpiry,
        lockTarget: (tx) =>
          this.#steps.enrollOnHold(tx, target, {
            student,
            enrollmentId,
            at: now,
            leadHours,
            quoted,
            ...(terms.programme === undefined ? {} : { programme: terms.programme }),
          }),
      },
      { enrollmentId },
    );
    return {
      enrollmentId: enrollmentOf(recorded.stored),
      checkoutUrl: recorded.checkoutUrl,
      orderExpiresAt: recorded.orderExpiresAt,
      ...(recorded.paid === undefined ? {} : { paid: recorded.paid }),
    };
  }

  /**
   * 006:T061 (FR-807, FR-808): an enrollment's first order: the assessment's frozen fee in the
   * student's currency; a package's price, or a fee with no quote, in pounds.
   */
  async #firstOrder(
    tx: Transaction,
    enrollmentId: string,
    kind: OrderToCreate['kind'],
    price_piasters: Piasters,
  ): Promise<OrderAmount> {
    const quote =
      kind === 'assessment' ? await this.#steps.quoteOf?.(tx, enrollmentId, 'assessment') : null;
    return quote == null ? poundsOrder(price_piasters) : pricedOrder(quote);
  }

  /**
   * The gateway's order created outside any transaction, then recorded by `run` under the key; a
   * refusal or a duplicate that committed first cancels this order at the gateway.
   */
  async #createAndRecord(
    request: KeyedRequest,
    order: OrderToCreate,
    alsoStored: Readonly<Record<string, string>> = {},
  ): Promise<CheckoutHandover & { readonly stored: StoredOrder }> {
    // T104: the rate read now, before the gateway, so a setting outside 0 to 100 creates no order;
    // the share is the gross at that rate, rounded up (`packages/money`), and both stay on the order.
    // 006:T009 (R-511): a programme's later order copies both from its assessment order instead.
    const { teacherShareRatePercent, halfReleaseRatePercent } =
      order.rates ?? (await this.#ratesNow(order.track, order.kind));
    // 006:T061 (FR-812): in the order's own currency, none of the instalment fee the teacher's.
    // 006:T067 (ADR 0032): in pounds where the gateway charges nothing else, the amount shown kept.
    const amounts = orderAmountsOf(this.#chargeOf(order.amount), teacherShareRatePercent);
    if (order.amount.charged.amount_minor === 0) {
      return this.#recordZero(request, order, {
        rates: { teacherShareRatePercent, halfReleaseRatePercent },
        alsoStored,
      });
    }
    requireChargeable(this.#payment, amounts.currency, order.enrollmentId, this.#log);
    // T101 (Q-B2 (a)): the share split to the teacher's verified recipient, read before the gateway.
    // With none, no split is asked for: test mode creates the order, live mode's gateway refuses it.
    const recipientRef = await this.#steps.payoutRecipient(order.teacherUserId);
    const payee =
      recipientRef === null ? undefined : { recipientRef, share_minor: amounts.teacherShare_minor };
    const paymentId = await this.#steps.drawRowId();
    const checkout = await this.#payment.createCheckout(
      order.enrollmentId,
      amounts.charged_minor,
      amounts.currency,
      order.latestExpiry,
      payee,
      // 006:T013 (R-510, FR-713): the card is asked to be saved only with the student's consent.
      order.consents === undefined ? undefined : true,
    );
    let recordedHere = false;
    let stored: StoredOrder;
    try {
      stored = await this.#idempotency.run(request, async (tx) => {
        recordedHere = true;
        await order.lockTarget(tx);
        await this.#requireSameAmount(tx, order);
        await this.#steps.insertOrder(tx, {
          id: paymentId,
          enrollmentId: order.enrollmentId,
          gateway: this.#gateway,
          gatewayOrderId: checkout.gatewayOrderId,
          ...amounts,
          expiresAt: checkout.expiresAt,
          checkoutUrlEncrypted: this.#cipher.encrypt(
            checkout.checkoutUrl,
            CHECKOUT_URL_COLUMN,
            paymentId,
          ),
          teacherShareRatePercent,
          halfReleaseRatePercent,
          kind: order.kind,
          ...(order.instalmentMonth === undefined
            ? {}
            : { instalmentMonth: order.instalmentMonth }),
          ...order.consents,
        });
        const outcome: StoredOrder = {
          ...alsoStored,
          paymentId,
          orderExpiresAt: checkout.expiresAt.toISOString(),
        };
        return outcome;
      });
    } catch (error) {
      await this.#cancelQuietly(checkout.gatewayOrderId);
      throw error;
    }
    if (!recordedHere) {
      await this.#cancelQuietly(checkout.gatewayOrderId);
      return { ...(await this.#answerAgain(stored)), stored };
    }
    return { checkoutUrl: checkout.checkoutUrl, orderExpiresAt: stored.orderExpiresAt, stored };
  }

  /** 006:T067: the order as the gateway is asked for it, in pounds where it charges nothing else. */
  #chargeOf(amount: OrderAmount): OrderAmount {
    return chargeOf(amount, canChargeOf(this.#payment));
  }

  /** 006:T061: the order charges what the quote under the locks says, or `SUMMARY_CHANGED`. */
  async #requireSameAmount(tx: Transaction, order: OrderToCreate): Promise<void> {
    const now = await order.amountNow(tx);
    // 006:T067: the pounds asked for too, whose rate may have moved since where the shown amount did not.
    if (
      sameOrderAmount(order.amount, now) &&
      sameOrderAmount(this.#chargeOf(order.amount), this.#chargeOf(now))
    ) {
      return;
    }
    const { currency, amount_minor } = now.charged;
    throw new DomainError('SUMMARY_CHANGED', undefined, {
      details: [{ path: 'summary.price', code: `${currency} ${String(amount_minor)}` }],
    });
  }

  /**
   * 006:T061 (FR-815; ADR 0031 D7): an order of 0: no gateway, no card; written `paid` and settled by
   * the confirm step in one transaction, so a refusal there leaves neither the order nor the
   * enrollment. A second tap with the key answers the first; with another, its hold or its offer is
   * taken already. The amount is the server's alone, computed again under the locks.
   */
  async #recordZero(
    request: KeyedRequest,
    order: OrderToCreate,
    {
      rates,
      alsoStored,
    }: {
      readonly rates: Pick<AssessmentOrder, 'teacherShareRatePercent' | 'halfReleaseRatePercent'>;
      readonly alsoStored: Readonly<Record<string, string>>;
    },
  ): Promise<CheckoutHandover & { readonly stored: StoredOrder }> {
    const { enrollmentId, kind, amount } = order;
    const { currency, shown, teacherTopup_piasters } = orderAmountsOf(
      this.#chargeOf(amount),
      rates.teacherShareRatePercent,
    );
    const zeroOrders = this.#zeroOrders;
    if (zeroOrders === undefined) throw new Error('checkout: no confirm step for an order of 0');
    if (kind !== 'assessment' && kind !== 'rest_in_full') {
      throw new Error(`checkout: an order of 0 of the kind ${kind}`);
    }
    const [paymentId, settlement] = await Promise.all([
      this.#steps.drawRowId(),
      zeroOrders.prepare(),
    ]);
    const stored = await withOutcomeNotices<StoredOrder>(
      (work) => this.#idempotency.run(request, work),
      async (tx) => {
        // The rest's enrollment stands already, so its locks come first, in the confirm step's order;
        // an assessment's is written by `lockTarget`, under the hold's.
        if (kind === 'rest_in_full') await settlement.lock(tx, enrollmentId);
        await order.lockTarget(tx);
        await this.#requireSameAmount(tx, order);
        await this.#steps.insertZeroOrder(tx, {
          id: paymentId,
          enrollmentId,
          gateway: this.#gateway,
          currency,
          shown,
          teacherTopup_piasters,
          expiresAt: order.latestExpiry,
          ...rates,
          kind,
        });
        await settlement.settle(tx, paymentId);
        return {
          ...alsoStored,
          paymentId,
          orderExpiresAt: order.latestExpiry.toISOString(),
          paid: 'yes',
        };
      },
    );
    return { ...(await this.#answerAgain(stored)), stored };
  }

  /** A stored outcome answered: the order's page again, or `paid` for an order of 0. */
  async #answerAgain(stored: StoredOrder): Promise<CheckoutHandover> {
    if (stored['paid'] !== 'yes') return this.#handoverAgain(stored.paymentId);
    if (this.#zeroOrders === undefined) throw new Error('checkout: no address for an order of 0');
    return {
      checkoutUrl: this.#zeroOrders.address,
      orderExpiresAt: stored.orderExpiresAt,
      paid: true,
    };
  }

  /** `checkout.current` (FR-BOOK-12 (c), T037): what `CheckoutPrevious` shows. */
  async current(student: CheckoutStudent): Promise<CheckoutCurrentOutput> {
    const now = this.#now();
    const terms = await readHoldTerms(this.#settings, now);
    return this.#steps.transaction(async (tx) => {
      // 006:T009 (Q-C2 (a), R-509): the student's payable programme order, which has no hold.
      const programme = await this.#steps.programmeOrderOf(tx, student.userId, now);
      const programmeOrder =
        programme === null
          ? {}
          : {
              programmeOrder: {
                enrollmentId: programme.enrollmentId,
                expiresAt: programme.expiresAt.toISOString(),
                canContinue: programme.expiresAt.getTime() > now.getTime(),
              },
            };
      const hold = await this.#steps.currentHold(tx, student, terms);
      if (hold === null) return programmeOrder;
      const order =
        hold.enrollmentId === null ? null : await this.#steps.lastOrderOf(tx, hold.enrollmentId);
      return {
        ...programmeOrder,
        hold: {
          holdId: hold.holdId,
          expiresAt: hold.expiresAt.toISOString(),
          payBy: payByOf(hold.expiresAt, terms).toISOString(),
          ...(hold.enrollmentId === null ? {} : { enrollmentId: hold.enrollmentId }),
          summary: hold.summary,
          firstSession: hold.firstSession,
          lastSession: hold.lastSession,
          // 002:T236 (the owner's round 2, 1): the group's weekly times and the assessment, additive.
          ...(hold.weeklyTimes === undefined ? {} : { weeklyTimes: [...hold.weeklyTimes] }),
          ...(hold.assessment === undefined ? {} : { assessment: hold.assessment }),
          ...(order === null
            ? {}
            : {
                lastOrder: {
                  status: order.status,
                  expiresAt: order.expiresAt.toISOString(),
                  canContinue: this.#payable(order, now),
                },
              }),
        },
      };
    });
  }

  /** `checkout.continue` (FR-BOOK-12 (c), data-model §2.4.1, T037): the payable order's page again. */
  async continue(
    student: CheckoutStudent,
    { enrollmentId }: CheckoutContinueInput,
  ): Promise<CheckoutHandover> {
    const order = await this.#steps.transaction(async (tx) => {
      const enrollment = await this.#steps.studentEnrollment(tx, enrollmentId, student.userId);
      if (enrollment === null) throw new DomainError('NOT_FOUND');
      return this.#steps.lastOrderOf(tx, enrollmentId);
    });
    return this.#handoverOf(order);
  }

  /** `checkout.status` (FR-380 to FR-386, T037): the enrollment as the server holds it. */
  async status(
    student: CheckoutStudent,
    { enrollmentId }: CheckoutStatusInput,
  ): Promise<CheckoutStatusOutput> {
    return this.#steps.transaction(async (tx) => {
      const { enrollmentId: _id, ...answer } = await this.#steps.enrollmentStatus(
        tx,
        student.userId,
        enrollmentId,
      );
      const order = await this.#steps.lastOrderOf(tx, enrollmentId);
      // Pay writes the enrollment and its first order in one transaction (FR-354).
      if (order === null) throw new Error('checkout: an enrollment without an order');
      return { ...answer, lastOrder: { status: order.status, reference: order.gatewayOrderId } };
    });
  }

  /** Whether an order can still be paid: `created` and before its `expires_at`. */
  #payable(order: AddressedOrder, at: Date): boolean {
    return order.status === 'created' && order.expiresAt.getTime() > at.getTime();
  }

  /**
   * The address of an order this student's key recorded, decrypted only while the order is
   * `created` and before its `expires_at`; `ORDER_NOT_PAYABLE` otherwise, nothing decrypted.
   */
  async #handoverAgain(paymentId: string): Promise<CheckoutHandover> {
    const order = await this.#steps.transaction((tx) => this.#steps.orderById(tx, paymentId));
    return this.#handoverOf(order);
  }

  #handoverOf(order: AddressedOrder | null): CheckoutHandover {
    if (
      order === null ||
      !this.#payable(order, this.#now()) ||
      order.checkoutUrlEncrypted === null
    ) {
      throw new DomainError('ORDER_NOT_PAYABLE');
    }
    return {
      checkoutUrl: this.#cipher.decrypt(order.checkoutUrlEncrypted, CHECKOUT_URL_COLUMN, order.id),
      orderExpiresAt: order.expiresAt.toISOString(),
    };
  }

  /** FR-BOOK-12 (b) and (c): the previous payable order cancelled at the gateway, or the refusal. */
  async #cancelPrevious(payable: PayableCheckout): Promise<void> {
    const outcome = await this.#payment.cancelCheckout(payable.order.gatewayOrderId);
    if (outcome === 'paid' || outcome === 'in_progress') {
      throw previousCheckout(payable.enrollmentId, 'processing');
    }
    if (outcome === 'unsupported') {
      throw previousCheckout(payable.enrollmentId, 'payable', payable.order.expiresAt);
    }
    await this.#steps.recordCancelled(payable.enrollmentId, payable.order.paymentId);
  }

  /**
   * The rate and the ijazah half's percent the settings hold now (T104, 003:T105). 006:T027 (SRS
   * DEC-117, FR-751; the owner's Q-m1 (a)): an `assessment` order's rate is
   * `assessment_teacher_share_percent`, so the gateway's split and the release when the student does
   * not continue follow it; every other order's is `teacher_share_percent`.
   */
  async #ratesNow(
    track: OrderToCreate['track'],
    kind: OrderToCreate['kind'],
  ): Promise<Pick<AssessmentOrder, 'teacherShareRatePercent' | 'halfReleaseRatePercent'>> {
    const teacherShareRatePercent =
      kind === 'assessment'
        ? await this.#settings.read(ASSESSMENT_TEACHER_SHARE_SETTING, assessmentTeacherSharePercent)
        : await this.#settings.read(TEACHER_SHARE_SETTING, teacherSharePercent);
    // 003:T105 (Q-4 (a)): the ijazah half's percent, read now on an `ijazah_track` order only and
    // kept on it, so a running package keeps the percent it started with (ADR 0025 D6).
    const halfReleaseRatePercent =
      track === 'ijazah_track'
        ? await this.#settings.read(IJAZAH_HALF_RELEASE_SETTING, ijazahHalfReleasePercent)
        : null;
    return { teacherShareRatePercent, halfReleaseRatePercent };
  }

  /**
   * `programme.pay` (006:T009; FR-710 to FR-713, R-509, R-511; this file's head, THE FIRST
   * PAYMENT): the rest in full or month 1, keyed as `checkout.pay` is, with no hold.
   */
  async programmePay(
    student: CheckoutStudent,
    input: ProgrammePayInput,
    log: ProgrammeLog,
  ): Promise<ProgrammeCheckoutOutput> {
    const { enrollmentId, plan, saveCard, consents, quotedTotal } = input;
    const request = {
      scope: 'programme.pay' as const,
      key: input.idempotencyKey,
      actorId: student.userId,
      input: {
        enrollmentId,
        plan,
        saveCard: saveCard ? 1 : 0,
        ...keyedConsents(consents),
        ...(quotedTotal === undefined ? {} : { quotedTotal }),
      },
    };
    const stored = await this.#idempotency.completed<StoredOrder>(request);
    if (stored !== undefined) return addressOf(await this.#answerAgain(stored));
    const now = this.#now();
    const refuse: Refuse = (code, reason) =>
      programmeRefusal(
        log,
        { studentUserId: student.userId, enrollmentId },
        code,
        'A programme payment was refused',
        reason,
      );
    // 006:T051: no later month follows a payment in full, so it saves no card.
    if (plan === 'in_full' && saveCard) throw refuse('consent_not_asked');
    const ticks = await this.#ticksOf({ saveCard, consents }, now, refuse);
    const { ttlMinutes } = await readHoldTerms(this.#settings, now);
    const check = (tx: Transaction) =>
      this.#steps.programmePayTarget(
        tx,
        // 006:T028 (B-FA; SRS DEC-116, FR-753): the plan, a recitation offer in full only.
        {
          studentUserId: student.userId,
          enrollmentId,
          plan,
          countryClaim: student.countryClaim ?? null,
          ...(quotedTotal === undefined ? {} : { quotedTotal }),
        },
        { orders: checkoutOrdersAmong, log },
      );
    const { target, price, payeeUnverified } = await this.#steps.transaction(async (tx) => {
      const checked = await check(tx);
      return {
        target: checked,
        price: await this.#priceOf(tx, checked),
        payeeUnverified: await this.#payeeUnverified(tx, checked.teacherUserId),
      };
    });
    // 006:T016 (FR-716, FR-720): before the gateway, in live mode only.
    if (payeeUnverified) throw refuse('payee_unverified');
    const amount = firstPaymentOf(plan, target, price, refuse);
    requireLaterMonth(1, target, saveCard, refuse);
    requireAmountRead(ticks, amount, refuse);
    // No hold (R-509): the checkout's TTL, cut at the 48 hours' end.
    const ttlEnd = new Date(addMinutes(now, ttlMinutes));
    const handover = await this.#createAndRecord(request, {
      enrollmentId,
      teacherUserId: target.teacherUserId,
      amount,
      amountNow: async (tx) =>
        firstPaymentOf(plan, target, await this.#priceOf(tx, target), refuse),
      track: target.track,
      kind: plan === 'in_full' ? 'rest_in_full' : 'instalment',
      ...(plan === 'in_full' ? {} : { instalmentMonth: 1 }),
      ...(ticks === null ? {} : { consents: ticks.evidence }),
      rates: orderRatesOf(target.rates),
      latestExpiry: ttlEnd.getTime() < target.payByAt.getTime() ? ttlEnd : target.payByAt,
      lockTarget: async (tx) => {
        await check(tx);
      },
    });
    return addressOf(handover);
  }

  /**
   * `programme.renew` (006:T016; FR-713a, FR-715, FR-716, FR-720, FR-722, R-509, R-511; this file's
   * head, THE RENEWAL): the next month by hand, keyed as `programme.pay` is, with no hold.
   */
  async programmeRenew(
    student: CheckoutStudent,
    input: ProgrammeRenewInput,
    log: ProgrammeLog,
  ): Promise<ProgrammeCheckoutOutput> {
    const { enrollmentId, saveCard, consents } = input;
    const request = {
      scope: 'programme.renew' as const,
      key: input.idempotencyKey,
      actorId: student.userId,
      input: { enrollmentId, saveCard: saveCard ? 1 : 0, ...keyedConsents(consents) },
    };
    const stored = await this.#idempotency.completed<StoredOrder>(request);
    if (stored !== undefined) return addressOf(await this.#answerAgain(stored));
    const now = this.#now();
    const refuse: Refuse = (code, reason) =>
      programmeRefusal(
        log,
        { studentUserId: student.userId, enrollmentId },
        code,
        'A programme renewal was refused',
        reason,
      );
    const ticks = await this.#ticksOf({ saveCard, consents }, now, refuse);
    const [{ ttlMinutes }, earlyDays] = await Promise.all([
      readHoldTerms(this.#settings, now),
      this.#settings.read(PROGRAMME_RENEW_EARLY_DAYS_SETTING, wholeNonNegative),
    ]);
    const check = (tx: Transaction) =>
      this.#steps.programmeRenewTarget(
        tx,
        { studentUserId: student.userId, enrollmentId },
        { orders: checkoutOrdersAmong, monthOrders: programmeMonthOrdersOf, earlyDays, log },
      );
    const { target, price, payeeUnverified } = await this.#steps.transaction(async (tx) => {
      const checked = await check(tx);
      return {
        target: checked,
        price: await this.#priceOf(tx, checked),
        payeeUnverified: await this.#payeeUnverified(tx, checked.teacherUserId),
      };
    });
    // FR-716, FR-720: before the gateway, in live mode only.
    if (payeeUnverified) throw refuse('payee_unverified');
    const amount = monthPaymentOf(target, price, refuse);
    requireLaterMonth(target.instalmentMonth, target, saveCard, refuse);
    requireAmountRead(ticks, amount, refuse);
    const handover = await this.#createAndRecord(request, {
      enrollmentId,
      teacherUserId: target.teacherUserId,
      amount,
      amountNow: async (tx) => monthPaymentOf(target, await this.#priceOf(tx, target), refuse),
      track: target.track,
      kind: 'instalment',
      instalmentMonth: target.instalmentMonth,
      ...(ticks === null ? {} : { consents: ticks.evidence }),
      rates: orderRatesOf(target.rates),
      // No hold (R-509): the checkout's TTL.
      latestExpiry: new Date(addMinutes(now, ttlMinutes)),
      lockTarget: async (tx) => {
        await check(tx);
      },
    });
    return addressOf(handover);
  }

  /**
   * 006:T051 (SRS DEC-145; FR-713 as amended): the two ticks of a payment, checked before any
   * transaction (this file's head): both with `saveCard`, or neither without it (null, by hand).
   */
  async #ticksOf(
    sent: { readonly saveCard: boolean; readonly consents: ProgrammeConsents | undefined },
    now: Date,
    refuse: Refuse,
  ): Promise<CheckedTicks | null> {
    const { autoRenew, terms } = sent.consents ?? {};
    if (autoRenew === undefined && terms === undefined && !sent.saveCard) return null;
    if (autoRenew === undefined || terms === undefined) throw refuse('consent_required');
    if (!sent.saveCard) throw refuse('consent_not_asked');
    const read = amountRead(autoRenew);
    // The contract refuses a tick with neither amount.
    if (read === undefined) throw refuse('consent_required');
    if (
      !AUTO_RENEW_CONSENT_VERSIONS.includes(autoRenew.textVersion) ||
      terms.termsVersion !== (await this.#settings.read(TERMS_VERSION_SETTING, termsVersion))
    ) {
      throw refuse('consent_outdated');
    }
    return {
      evidence: {
        cardConsentAt: now,
        cardConsentVersion: autoRenew.textVersion,
        termsConsentAt: now,
        termsConsentVersion: terms.termsVersion,
      },
      read,
    };
  }

  /**
   * 006:T061 (FR-807, FR-811): the programme's frozen quotes, the assessment's only where it was paid,
   * 006:T080 (SRS DEC-186) by this enrollment or by the earlier one whose fee it carries; with none, the fee as paid, in pounds as before the country batch.
   */
  async #priceOf(
    tx: Transaction,
    target: Pick<ProgrammePayTarget, 'enrollmentId' | 'assessmentKind' | 'feeFrom'>,
  ): Promise<ProgrammePrice> {
    const offer = (await this.#steps.quoteOf?.(tx, target.enrollmentId, 'offer')) ?? null;
    if (offer === null) return { fee_piasters: await this.#feeOf(tx, target) };
    const feeOf = feeEnrollmentOf(target);
    const paid =
      feeOf === null ? null : ((await this.#steps.quoteOf?.(tx, feeOf, 'assessment')) ?? null);
    return { offer, paid: feeToward(offer, paid) };
  }

  /**
   * 006:T027 (SRS DEC-117, FR-748; the owner's W-1 (b)): the assessment's fee as paid, deducted from
   * the offer's total: the processed assessment order's gross where the programme's assessment was
   * `paid`, nothing where it was `free` or there was `none`, whose programmes have no such order
   * and never read one.
   */
  async #feeOf(
    tx: Transaction,
    target: Pick<ProgrammePayTarget, 'enrollmentId' | 'assessmentKind' | 'feeFrom'>,
  ): Promise<Piasters> {
    const feeOf = feeEnrollmentOf(target);
    if (feeOf === null) return piasters(0);
    return (await this.#steps.assessmentOrderOf(tx, feeOf)).gross_piasters;
  }

  /** 006:T016: T008's «unverified in live mode» for the teacher, false where none is bound. */
  async #payeeUnverified(tx: Transaction, teacherUserId: string): Promise<boolean> {
    return (await this.#payee?.unverifiedInLiveMode(tx, teacherUserId)) ?? false;
  }

  async #cancelQuietly(gatewayOrderId: string): Promise<void> {
    try {
      await this.#payment.cancelCheckout(gatewayOrderId);
    } catch (error) {
      this.#report(error instanceof Error ? error : new Error(String(error)));
    }
  }
}
