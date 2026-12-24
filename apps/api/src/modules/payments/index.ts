// PUBLIC ENTRY of the payments module (ADR 0007 D4). Other modules import this file and nothing below it (R-API-3).
// Owns payments and payment_events; hosts the raw-body webhook endpoint outside tRPC. The jobs
// confirm-enrollment and expire-pending-payments (`apps/api/src/jobs/`) read and move its orders through this
// entry, and the confirm job confirms the enrollment through booking's entry; payments never writes enrollments.
//
// Phase 1 (T077): the webhook route alone, which records a signed payout-recipient event and hands
// its verdict to the identity module's entries (payments imports identity, never the reverse; R-121).
// Phase 2 (T038): the route's order branch, which records an order event, moves the order, appends a
// failed order's outcome through booking's entry, and enqueues `confirm-enrollment` on a paid one.
// Phase 2 (T036): the student's `checkout` procedures, the gateway's orders created outside any
// transaction and recorded through booking's holds and enrollments (R-208).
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
  ProgrammePayInput,
  ProgrammeRenewInput,
  TeacherDuesGetOutput,
  TeacherDuesPaidInput,
  TeacherDuesPaidOutput,
} from '@ijazah/contracts';
// 003:T110: the case's amount, the monitor's third read.
import type { PaymentsCaseAmountOutput } from '@ijazah/contracts/admin';
import type { Piasters } from '@ijazah/money';

import type { ColumnCipher, EncryptedColumn } from '../../platform/crypto/encryption.js';
import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
// 003:T105: the teacher's read runs on a transaction of its own.
import { transactionsOver } from '../../platform/db/transaction.repository.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { PaymentPort } from '../../platform/ports/payment/payment.port.js';
import type { NodeHandler } from '../../platform/web/route.js';
import {
  type CheckoutPrices,
  newBookingsOn,
  type PaymentOutcomeNotices,
  type ProgrammeLog,
  recordOrderFailed,
} from '../booking/index.js';
import {
  lockPayoutHolder,
  markPayoutRejected,
  markPayoutVerified,
  payoutRefHash,
} from '../identity/index.js';
import { type PayableCountries, quoteOf, type Quotes, worthOf } from '../pricing/index.js';
import { assessmentOrdersOf, type PaymentGateway } from './checkout.repository.js';
import {
  type CheckoutStudent,
  CheckoutService,
  checkoutStepsOver,
  type ZeroOrders,
} from './checkout.service.js';
import { type ConfirmationQueue, OrderEventsService } from './order-events.service.js';
import { caseAmount } from './case-amount.service.js';
import { checkoutAddresses } from './payments.repository.js';
import { PaymentsMonitorService } from './payments-monitor.service.js';
// 006:T013: the saved card's writer on the webhook, and its encrypted column.
import { createProgrammeCardWriter, type ProgrammeCardWriter } from './programme-cards.js';
import { programmeCardTokens } from './programme-cards.repository.js';
// 006:T014: the automatic charge.
import { type AutomaticCharges, createAutomaticCharges } from './automatic-charge.js';
import { createProgrammePayee, type PaymentMode } from './programme-payee.js';
// 003:T105: the payouts' reads and mark.
import { createPayouts, type Payouts, payoutsStoreOver } from './payouts.service.js';
import { RecipientEventsService } from './recipient-events.service.js';
import { PAYMENT_WEBHOOK_PATH, paymentWebhookRoute } from './webhook.controller.js';

export { PAYMENT_WEBHOOK_PATH };
export type { ConfirmationQueue };

/**
 * `POST /webhooks/payment` (T077, T038), over the payment port, the identity module's two entries,
 * booking's `recordOrderFailed`, and the queue `confirm-enrollment` is enqueued on. 005:T016:
 * `notices`, the payment pushes' port (`NotificationWriter`, bound by `main.ts`), through which a
 * failed order's outcome records its `payment_failed` push. 006:T013 (R-510): `cipher`, the column
 * cipher a saved card's token is encrypted with on the event's transaction; without it a
 * `card_saved` event is refused loudly (a 500, so the gateway retries it), never dropped.
 */
export function createPaymentWebhookRoute({
  database,
  payment,
  log,
  maxBodyBytes,
  confirmations,
  notices,
  report,
  cipher,
}: {
  readonly database: Database;
  readonly payment: Pick<PaymentPort, 'verifyAndParseEvent'>;
  readonly log: Logger;
  /** `MAX_REQUEST_BODY_BYTES`. */
  readonly maxBodyBytes: number;
  /** Enqueues `confirm-enrollment({ paymentId })` under the job id `paymentId` (R-214). */
  readonly confirmations: ConfirmationQueue;
  /** 005:T016: the payment pushes' port. */
  readonly notices: PaymentOutcomeNotices;
  /** The process's error reporting by default (T111); a recorder in the specs. */
  readonly report?: (error: Error) => void;
  /** 006:T013: the column cipher, bound by `main.ts`. */
  readonly cipher?: Pick<ColumnCipher, 'encrypt'>;
}): NodeHandler {
  const reporting = report === undefined ? {} : { report };
  const cards = cipher === undefined ? {} : { cards: createProgrammeCardWriter({ cipher, log }) };
  return paymentWebhookRoute({
    verify: (rawBody, headers, query) => payment.verifyAndParseEvent(rawBody, headers, query),
    events: {
      recipients: new RecipientEventsService({
        database,
        identity: { markPayoutVerified, markPayoutRejected, lockPayoutHolder, payoutRefHash },
        log,
        ...reporting,
      }),
      orders: orderEventsOf({ database, confirmations, notices, log, ...reporting, ...cards }),
    },
    log,
    maxBodyBytes,
  });
}

/** The webhook's order branch, as the webhook and the automatic charge's inquiry (006:T014) use it. */
export function orderEventsOf({
  database,
  confirmations,
  notices,
  log,
  report,
  cards,
}: {
  readonly database: Database;
  readonly confirmations: ConfirmationQueue;
  readonly notices: PaymentOutcomeNotices;
  readonly log: Logger;
  readonly report?: (error: Error) => void;
  readonly cards?: ProgrammeCardWriter;
}): OrderEventsService {
  return new OrderEventsService({
    database,
    booking: {
      recordOrderFailed: (tx, enrollmentId, paymentId, occurredAt) =>
        recordOrderFailed(tx, enrollmentId, paymentId, occurredAt, notices),
    },
    confirmations,
    log,
    ...(report === undefined ? {} : { report }),
    ...(cards === undefined ? {} : { cards }),
  });
}

/**
 * 006:T014 (R-509; SRS DEC-110, DEC-113): the automatic charge of a programme's saved card, the
 * entry the sweep (T015) calls (`automatic-charge.ts`). Its inquiry's answers are recorded through
 * the webhook's own order branch, with the webhook's confirmations and payment pushes.
 */
export function createProgrammeCharges({
  database,
  payment,
  cipher,
  gateway,
  paymentMode,
  settings,
  log,
  confirmations,
  notices,
  report,
  now,
}: {
  readonly database: Database;
  readonly payment: Pick<PaymentPort, 'chargeSavedCard' | 'inquireOrder'>;
  readonly cipher: Pick<ColumnCipher, 'decrypt'>;
  readonly gateway: 'fake' | 'paymob';
  readonly paymentMode: PaymentMode;
  readonly settings: SettingsReader;
  readonly log: Logger;
  readonly confirmations: ConfirmationQueue;
  readonly notices: PaymentOutcomeNotices;
  readonly report?: (error: Error) => void;
  /** The entry's clock, the real one unless a spec moves it. */
  readonly now?: () => Date;
}): AutomaticCharges {
  return createAutomaticCharges({
    database,
    payment,
    cipher,
    gateway,
    paymentMode,
    settings,
    log,
    ...(now === undefined ? {} : { now }),
    orderEvents: orderEventsOf({
      database,
      confirmations,
      notices,
      log,
      ...(report === undefined ? {} : { report }),
    }),
  });
}

/** The payments module's `_encrypted` column, for the `reencrypt-columns` job (T004, 002:T134, R-API-6). */
export function createEncryptedColumns(
  database: Pick<Database, 'payment' | 'programmeCard'>,
): readonly EncryptedColumn[] {
  // 006:T013 (R-510): a programme's saved card's token, keyed by its enrollment.
  return [checkoutAddresses(database), programmeCardTokens(database)];
}

/**
 * Each enrollment's order standing, payments' answer to booking's release of a hold (T033, FR-363):
 * the `orders` a caller of booking's hold functions hands in, on the caller's transaction, after the
 * enrollments' locks (T005).
 */
// 006:T057 (FR-814): and the platform's additions on an enrollment's paid orders, which decide whether
// its use of a limited discount is given back at its end.
export { orderStandingsOf, paidAdditionsOf } from './order-standing.repository.js';

/**
 * What the `confirm-enrollment` job reads of its paid order (T039, R-215): the order's enrollment,
 * with no lock, and, under the locks the job takes through booking's `lockForConfirmation` (whose
 * `orders` is `orderStandingsOf` above), the order's status and when its paid event was recorded.
 */
export { orderEnrollmentOf, type PaidOrder, paidOrderOf } from './confirmation-order.repository.js';
/**
 * 006:T005 (R-502, FR-701): the order's kind, its instalment's month and its per-order marker, read
 * by the confirm job under the same locks as the order's status.
 */
export { type OrderTerms, orderTermsOf } from './payments.repository.js';
/**
 * 006:T006 (R-502, FR-718; V-3): the months and the rest the confirm job already processed, and its
 * per-order marker `payments.confirmed_at`, written once, under the orders' locks.
 */
export {
  markOrderConfirmed,
  type ProcessedProgrammeOrder,
  processedProgrammeOrdersOf,
} from './payments.repository.js';

/**
 * What `expire-pending-payments` reads and writes of the orders (T040, FR-364; PR #109's review, M2
 * and round 2 N1), on the caller's transaction: a page of the `created` orders past their expiry,
 * their move to `expired` under the orders' locks, and a page of the `paid` orders whose paid event
 * was recorded before an instant and that the confirm job has not confirmed (T083, T146), each with
 * its enrollment, for the hand-off to `confirm-enrollment` through the
 * `ConfirmationQueue` above.
 */
export {
  expiredOrderIds,
  markOrdersExpired,
  type PaidOrderRef,
  paidOrdersRecordedBefore,
} from './order-expiry.repository.js';

/**
 * T073 of specs/004-sessions (FR-507; the note under T073, Q4 (a), Q6 (a), N3): payments' answer to
 * the restore's `EnrollmentPayments` port (sessions' `enrollment-payments.port.ts`), whether any order
 * of an enrollment is `refunded` or, since 003:T102 (Q-3 (a)), has any refund recorded
 * (`refunded_piasters > 0`), read with no lock on the restore's transaction, which holds the
 * enrollment's lock that every order move takes first. `main.ts` hands it to the admin module's
 * `createAdminServices` (`enrollmentPayments`), so sessions reads no payment table (R-301).
 */
export { refundedOf } from './enrollment-refund.repository.js';

/**
 * The `checkout` procedures' services (T036, R-208), bound once by `main.ts` and carried by the
 * request context; `checkoutRouter` is mounted under `checkout` by `app.router.ts`.
 */
export interface CheckoutServices {
  hold(student: CheckoutStudent, input: CheckoutHoldInput): Promise<CheckoutHoldOutput>;
  pay(student: CheckoutStudent, input: CheckoutPayInput): Promise<CheckoutPayOutput>;
  retry(student: CheckoutStudent, input: CheckoutRetryInput): Promise<CheckoutHandover>;
  current(student: CheckoutStudent): Promise<CheckoutCurrentOutput>;
  continue(student: CheckoutStudent, input: CheckoutContinueInput): Promise<CheckoutHandover>;
  status(student: CheckoutStudent, input: CheckoutStatusInput): Promise<CheckoutStatusOutput>;
  /**
   * 006:T009 (FR-710 to FR-713, R-509): `programme.pay`, the first payment of a programme's rest,
   * mounted by booking's `programmesRouter`; `log` takes its refusals' lines.
   */
  programmePay(
    student: CheckoutStudent,
    input: ProgrammePayInput,
    log: ProgrammeLog,
  ): Promise<ProgrammeCheckoutOutput>;
  /**
   * 006:T016 (FR-713a, FR-715, FR-716, R-509): `programme.renew`, the next month by hand, mounted by
   * booking's `programmesRouter`; `log` takes its refusals' lines.
   */
  programmeRenew(
    student: CheckoutStudent,
    input: ProgrammeRenewInput,
    log: ProgrammeLog,
  ): Promise<ProgrammeCheckoutOutput>;
}

export { checkoutRouter } from './checkout.router.js';
// 003:T104 (Q-A3 (a)): the teacher's share setting, which `platform.publicConfig` answers too.
export { TEACHER_SHARE_SETTING } from './checkout.service.js';
export type { ZeroOrders, ZeroOrderSettlement } from './checkout.service.js';
export type { CheckoutStudent };

/**
 * The checkout over the process's client, the kernel's idempotency, the payment port and the column
 * cipher (T036): the gateway's orders recorded with their address encrypted (R-DB-8). 005:T016:
 * `notices`, the payment pushes' port, for the placement's releases (a cancelled order pushes nothing).
 */
export function createCheckoutServices({
  database,
  settings,
  idempotency,
  payment,
  cipher,
  gateway,
  notices,
  paymentMode,
  now,
  log,
  countries,
  prices,
  quotes,
  zeroOrders,
}: {
  readonly database: Database;
  readonly settings: SettingsReader;
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run' | 'completed'>;
  readonly payment: Pick<PaymentPort, 'createCheckout' | 'cancelCheckout'> &
    Partial<Pick<PaymentPort, 'canCharge'>>;
  readonly cipher: Pick<ColumnCipher, 'encrypt' | 'decrypt'>;
  readonly gateway: PaymentGateway;
  /** 005:T016: the payment pushes' port. */
  readonly notices: PaymentOutcomeNotices;
  /**
   * 006:T016 (FR-716, FR-720): `config.PAYMENT_MODE`, over which T008's «unverified in live mode»
   * refuses `programme.pay` and `programme.renew` `payee_unverified` before the gateway.
   */
  readonly paymentMode: PaymentMode;
  readonly now?: () => Date;
  /** 006:T039: where `checkout.hold` logs a refusal of the weekly times (ids and the cause). */
  readonly log?: Pick<Logger, 'info'>;
  /** 006:T056 (FR-805): pricing's check of the country; none bound, none is refused for it. */
  readonly countries?: PayableCountries;
  /** 006:T059 (FR-807): the summary's price in the student's currency. */
  readonly prices?: CheckoutPrices;
  /** 006:T060 (FR-808): pricing's quotes; none bound, Pay freezes nothing and prices in pounds. */
  readonly quotes?: Quotes;
  /** 006:T061 (FR-815): the confirm step of an order of 0 (the job's `createZeroOrders`). */
  readonly zeroOrders?: ZeroOrders;
}): CheckoutServices {
  const service = new CheckoutService({
    settings,
    idempotency,
    payment,
    cipher,
    gateway,
    steps: checkoutStepsOver(database, cipher, notices, now, log, countries, prices, quotes, () =>
      newBookingsOn(settings),
    ),
    ...(now === undefined ? {} : { now }),
    ...(log === undefined ? {} : { log }),
    payee: createProgrammePayee({ paymentMode, cipher }),
    ...(zeroOrders === undefined ? {} : { zeroOrders }),
  });
  return {
    hold: (student, input) => service.hold(student, input),
    pay: (student, input) => service.pay(student, input),
    retry: (student, input) => service.retry(student, input),
    current: (student) => service.current(student),
    continue: (student, input) => service.continue(student, input),
    status: (student, input) => service.status(student, input),
    programmePay: (student, input, log) => service.programmePay(student, input, log),
    programmeRenew: (student, input, log) => service.programmeRenew(student, input, log),
  };
}

/**
 * The admin's payments monitor (T052, FR-400 to FR-402, R-220): `paymentsAdminRouter` is mounted
 * under `payments` by `admin.router.ts`, and its two reads are composed into the admin module's
 * services, which `main.ts` binds to the administrator surface. Nothing in it writes (FR-401).
 */
export { paymentsAdminRouter } from './payments-admin.router.js';
export { type PaymentsMonitorStore, paymentsMonitorStore } from './payments-monitor.service.js';
// 006:T065 (FR-813): the home's count of the orders whose pounds wait, handed to it by `main.ts`.
export { ordersAwaitingEgp } from './payments-monitor.repository.js';

/**
 * The monitor over the module's queries and the owners' entries, its page size from settings; and
 * 003:T110's third read, `caseAmount` (ADR 0025 D4, SRS DEC-85, DEC-86): what a compensation case
 * that closes an enrollment shows, so `admin/index.ts`'s composition carries it unchanged.
 */
export function createPaymentsMonitorService(dependencies: {
  readonly settings: SettingsReader;
  readonly now?: () => Date;
}): Pick<PaymentsMonitorService, 'list' | 'get'> & {
  caseAmount(tx: Transaction, caseId: string): Promise<PaymentsCaseAmountOutput>;
} {
  const monitor = new PaymentsMonitorService(dependencies);
  return {
    list: (tx, query) => monitor.list(tx, query),
    get: (tx, paymentId) => monitor.get(tx, paymentId),
    caseAmount: (tx, caseId) => caseAmount(tx, caseId),
  };
}

// ---------------------------------------------------------------------------------------------
// 003:T105 (ADR 0025 D2, SRS DEC-81, DEC-89; the notes under T105): the releases of a teacher's
// share at milestones. `createShareReleaseSweep`, built and scheduled by
// `jobs/release-teacher-shares.ts`, writes each release once when it falls due; `payoutsAdminRouter`
// («تحويلات المعلمين», mounted under `payouts` by `admin.router.ts`) lists, shows and marks them, and
// `teacherDuesRouter` («مستحقاتي», mounted under `teacher.dues` by `app.router.ts`) answers the
// teacher his own. The platform's code makes no release call (N1).
export { payoutsAdminRouter } from './payouts-admin.router.js';
export { teacherDuesRouter } from './teacher-dues.router.js';
// 006:T080: `releasesAmong` for the shares over two enrollments (`tests/db-integrity/carried-fee.spec.ts`).
export {
  createShareReleaseSweep,
  releasesAmong,
  type ReleaseReads,
  type ShareReleaseRun,
  type ShareReleaseSweep,
  type ShareReleaseSweepDependencies,
} from './share-release.service.js';
export { IJAZAH_HALF_RELEASE_SETTING } from './checkout.service.js';
/**
 * The written releases of some enrollments, each with `markedAt` once an administrator marked it
 * executed in the gateway's dashboard; with no lock, on the caller's transaction. T110's case amount
 * reads an ijazah dropout's «released» part from the marked ones (the note under T110).
 */
export { type ReleaseRow, releasesOf } from './share-release.repository.js';

/**
 * The administrator's procedures on the kind's transaction (`AdminSurfaceServices.payouts`);
 * 006:T032 (SRS DEC-120): the excused release's add and cancel among them.
 */
export type AdminPayouts = Pick<
  Payouts,
  | 'list'
  | 'get'
  | 'mark'
  | 'unmark'
  | 'addExcused'
  | 'cancelExcused'
  // 006:T062 (FR-813): what an order in another currency brought, recorded and corrected.
  | 'recordReceived'
  | 'correctReceived'
>;

// 006:T032 (B-FA; SRS DEC-120; rule d, exports only): the payouts' service and its store over the real
// queries, for the excused release's races over the real tables with the releases' facts handed in
// (`tests/db-integrity/excused-release.spec.ts`, as `share-release-race.spec.ts` does the sweep's).
export {
  createPayouts,
  type ExcusedOutcome,
  type PayoutsStore,
  payoutsStoreOver,
} from './payouts.service.js';

/** The teacher's read, on a transaction of its own (`AppServices.teacherDues`). */
export interface TeacherDues {
  get(teacherUserId: string): Promise<TeacherDuesGetOutput>;
  /** 003:T142: «وصلك», the teacher's paid releases newest first, a page after `input.cursor`. */
  paid(teacherUserId: string, input: TeacherDuesPaidInput): Promise<TeacherDuesPaidOutput>;
}

/** Both surfaces' payouts over the process's client, settings, idempotency, cipher and log. */
export function createPayoutServices({
  database,
  settings,
  idempotency,
  cipher,
  log,
}: {
  readonly database: Database;
  readonly settings: SettingsReader;
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'runOn'>;
  readonly cipher: Pick<ColumnCipher, 'decrypt'>;
  readonly log: Pick<Logger, 'info'>;
}): { readonly admin: AdminPayouts; readonly teacher: TeacherDues } {
  const payouts = createPayouts({ settings, idempotency, store: payoutsStoreOver(cipher), log });
  const transactions = transactionsOver(database);
  return {
    admin: {
      list: (tx, adminId, input) => payouts.list(tx, adminId, input),
      get: (tx, adminId, teacherUserId) => payouts.get(tx, adminId, teacherUserId),
      mark: (tx, adminId, input) => payouts.mark(tx, adminId, input),
      // The undo of a mark made in error (the owner, 2026-11-18).
      unmark: (tx, adminId, input) => payouts.unmark(tx, adminId, input),
      // 006:T032 (SRS DEC-120): an excused release on a recitation teacher's dropout, and its cancel.
      addExcused: (tx, adminId, input) => payouts.addExcused(tx, adminId, input),
      cancelExcused: (tx, adminId, input) => payouts.cancelExcused(tx, adminId, input),
      recordReceived: (tx, adminId, input) => payouts.recordReceived(tx, adminId, input),
      correctReceived: (tx, adminId, input) => payouts.correctReceived(tx, adminId, input),
    },
    teacher: {
      get: (teacherUserId) => transactions.run((tx) => payouts.teacherDues(tx, teacherUserId)),
      paid: (teacherUserId, input) =>
        transactions.run((tx) => payouts.teacherDuesPaid(tx, teacherUserId, input)),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 003:T110 (ADR 0025 D4): the orders a compensation case's amount is computed from, the enrollment's
// paid orders with a share, with no lock; `payments.caseAmount` reads it on the call's transaction
// (`createPaymentsMonitorService` above), and the database spec reads it here.
export { caseOrdersOf } from './case-amount.repository.js';

// 005:T016 (the follow-up under T016 on the push's key share, fixed in B48): the checkout's steps over
// the process's client, which `createCheckoutServices` composes; exported so the gateway-cancelled
// order's transaction (`recordCancelled`) is reached alone by
// `tests/db-integrity/payment-notices-race.spec.ts` (R-API-3).
export { checkoutStepsOver } from './checkout.service.js';

// ---------------------------------------------------------------------------------------------
// 006:T007 (FR-705; R-506, R-507; analyze K-5): an offer's amounts from `packages/money`, which
// `main.ts` hands to booking's programme services (booking imports nothing of payments, R-208).
export { type ProgrammeOfferAmounts, programmeOfferAmountsOf } from './programme-amounts.js';

// ---------------------------------------------------------------------------------------------
// 006:T008 (FR-706b, FR-716; SRS DEC-101; R-510; B-P2's conflict check, Q-2 (a)): «unverified in
// live mode», the one entry T008's `pay_blocked` window, T016 and T018 read, over the payment mode the
// composition root hands in; and `deleteProgrammeCard`, which booking's close hook calls on every
// close, the card row deleted since T013 (booking imports nothing of payments, R-208: the root
// hands both in).
export { createProgrammePayee, type PaymentMode, type ProgrammePayee } from './programme-payee.js';
// 006:T014: what the sweep (T015) reads of the automatic charge.
export type {
  AutomaticChargeRequest,
  AutomaticCharges,
  ChargeResult,
  InquiryOutcome,
  RecordedCharge,
} from './automatic-charge.js';
export { deleteProgrammeCard } from './programme-cards.js';
// 006:T073: whether a currency can be charged, in it or in pounds, for `programme.get`'s paused student.
export { chargeableCurrencyOf } from './chargeable-currency.js';
// 006:T018 (FR-726, FR-727; the owner's approval of lane f's stop, 2026-11-24): the student's saved
// card for `programme.get` (its last four digits and brand, never its token, SC-707), and every
// order of an enrollment for the administrator's programme page.
export { programmeCardOf } from './programme-cards.repository.js';
export { enrollmentOrdersOf } from './payments-monitor.repository.js';
// 006:T015 (R-508; SRS DEC-110, DEC-113; lane c's stop, approved 2026-11-24): a programme month's
// orders and whether a card is saved (a boolean, never a card detail), with no lock, for the sweep's
// steps, which read it under the enrollment's lock that every order's move takes first.
export {
  type MonthAutomaticOrder,
  type ProgrammeMonthOrders,
  programmeMonthOrdersOf,
} from './payments.repository.js';
// 006:T021 (B-P4's conflict check, Q-1 (a) amended, the owner, 2026-11-25; SRS DEC-113; kernel.md,
// 006:T021's row): an administrator's `charge_unknown` decision locks the month's automatic order
// and reads its status under the lock; approving it writes a still-`created` order `expired` (a soft
// decline, no gateway call). Bound by `main.ts` into booking's decisions (booking imports no payments).
export { expireAutomaticOrder, lockedAutomaticOrderStatus } from './payments.repository.js';

// 006:T009 (FR-BOOK-12, R-509): the orders a first payment's check and a new hold read, exported so
// `tests/db-integrity/programme-months.spec.ts`' races reach them through the entry (R-API-3), as
// `checkoutStepsOver` is above.
export {
  checkoutOrdersAmong,
  heldOrdersOf,
  payableProgrammeOrderAmong,
} from './checkout.repository.js';

/**
 * B-MW lane h (Q-h2 / Q-h4 (a); owner-decisions §H 68): what the student paid for the assessment, its
 * processed order's gross, that `programme.get` answers; bound by `main.ts` into booking's reads
 * (booking imports no payments). Asked only of a paid assessment. Round 7 (the reviewer's ruling):
 * with no processed order yet (a late webhook), the ids of its unprocessed orders instead, none thrown.
 */
export async function assessmentPaidOf(
  tx: Transaction,
  enrollmentId: string,
): Promise<Piasters | { readonly unprocessed: readonly string[] }> {
  const orders = await assessmentOrdersOf(tx, enrollmentId);
  const processed = orders.find(({ processed: done }) => done);
  if (processed === undefined) return { unprocessed: orders.map(({ id }) => id) };
  if (processed.gross_piasters !== null) return processed.gross_piasters;
  // 006:T061: paid in another currency: what it was worth in pounds at its frozen rates.
  const quote = await quoteOf(tx, enrollmentId, 'assessment');
  if (quote === null)
    throw new Error(`Assessment order ${processed.id} has no pounds and no quote`);
  return worthOf(quote);
}

/**
 * 006:T080 (SRS DEC-186; FR-748): whether an assessment's fee was paid and none of it refunded, so a
 * later package of the pair may have it taken off; bound by `main.ts` into booking's services.
 */
export { assessmentFeeKeptOf, assessmentFeeStandsOf } from './checkout.repository.js';

// 004:T102: the admin home's counts of this module's queues, read on the home's transaction.
// 006:T082: the student's page of an enrollment the teacher ended (`programme.get`).
export {
  assessmentFeeReviewOf,
  feeLeftByDropoutOf,
  readPayableReleaseQueue,
} from './share-release.service.js';
// 006:T084: what a ruling added to an end whose case was closed; bound by `main.ts` into booking's side.
export { refundLeftByEndOf } from './case-amount.service.js';
