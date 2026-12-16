// T038 (R-214, FR-360, FR-365, FR-367; contracts/gateway.md "The webhook's order branch";
// ARCHITECTURE §8.1 steps 2 to 4): what the payment webhook does with an order event the port
// verified on its raw body (R-MONEY-9).
//
// ONE TRANSACTION, in T005's lock order: the order's enrollment, then the order (the note under
// T038), each FOR UPDATE; then the event is recorded in `payment_events` under its unique
// `provider_event_id` (R-MONEY-8), with the hash of the body and never the body (R-SEC-2); then the
// order's status, read again under the lock (T005's rule 1), moves if the event may move it:
//
//   created            → paid, failed or expired
//   failed or expired  → paid (the gateway's signed paid event is its word that the student paid)
//   paid               → refunded, and nothing else (a late failure or expiry undoes no payment)
//
// Any other event is recorded and changes nothing (data-model §3, FR-373). A move to `paid` records
// the transaction id, the fee and the net as the event reported them (FR-367, R-MONEY-5); every move
// clears the hosted page's address, kept only while the order is `created` (data-model §2.4); a move
// to `failed` appends the `order_failed` outcome through booking's entry (R-216, R-API-6), the hold
// left in place for a Retry (FR-365).
//
// A PAID EVENT THAT DOES NOT MATCH ITS ORDER (T056, the owner's decision of 2026-11-04): before
// anything is recorded, the order's amount and currency, read under its lock (T005's rule 1), are
// compared with the event's. On a difference the transaction writes nothing, the difference is
// reported (the gateway's order and transaction ids, the two amounts and currencies, no personal
// data) so the payment can be refunded from the gateway's dashboard, and the event is refused with
// `VALIDATION_FAILED`. Nothing confirms an order that was paid for another amount.
//
// A REPLAY (the provider event id already recorded) writes nothing. AFTER COMMIT, every paid event of
// a known order, a replay included, enqueues `confirm-enrollment({ paymentId })` under the job id
// `paymentId`, so an enqueue lost after a commit is recovered by the gateway's retry (PR #109's
// review, M2): a failed enqueue fails the request, and the gateway retries. The job decides what
// the payment means; this branch confirms nothing (R-HONEST-1).
//
// AN UNKNOWN ORDER (no `payments` row holds the gateway's order id) cannot be recorded, since an
// order event names its payment (ERD §15 rule 20): it is answered, written nowhere, and reported.
// The log line and the report name the provider event id and the type, never the order id or the
// body (R-SEC-2).
//
// A REFUND (003:T102; ADR 0025 D3, SRS DEC-82; the owner's decisions of 2026-11-18, Q-2 (a) with its
// safety net). A refund child reports its signed amount, a void the whole order. Under the order's
// lock, while the order is `paid`, `packages/money`'s `refundedTotal` adds it to the order's
// `refunded_piasters`; the order becomes `refunded` when the total reaches its gross, and a partial
// refund leaves it `paid`. A total past the gross is refused as T056's mismatch is: logged with
// ids and a reason, reported (the gateway's order id, the provider event id and the amounts), the
// event refused with `VALIDATION_FAILED`, nothing recorded. A replay adds nothing (the event is
// recorded first, under its unique provider event id). `refund_reported`, a refund flagged on the
// original payment with no signed amount, is recorded, adds no money and moves nothing; it sets
// `refund_reported_at` the first time (`WHERE refund_reported_at IS NULL`), with one log line of ids
// and a reason, so the monitor shows an administrator a refund whose child event never came.
//
// A SAVED CARD (006:T013; R-510, FR-713, SC-707). A `card_saved` event moves no status
// (`MOVES_FROM.card_saved` is empty). Once recorded, its card is handed to payments' card writer on
// this same transaction, under the locks above (`programme-cards.ts`: the order's consent and the
// programme not closed, the token encrypted by the column cipher); a replay writes nothing. Nothing
// is enqueued for it: the token travels in no job payload, and the one payload this branch enqueues
// is a paid order's id.
//
// AN AUTOMATIC CHARGE'S INQUIRY (006:T014; SRS DEC-110, DEC-113; Q-10 (a) adjusted). The automatic
// charge's inquiry (`automatic-charge.ts`) records the gateway's authenticated answer through this
// branch, under the provider event id the signed callback carries, so whichever arrives second is a
// replay. Its failed answer carries the decline kind, which no signed callback does; the kind is
// written on the failed automatic order under the locks above, also when the callback recorded the
// failure first (the replay) and once only.
import { createHash } from 'node:crypto';

import { type Money, money, refundedMoney, RefundPastChargeError } from '@ijazah/money';
import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { reportError } from '../../platform/errors/reporting.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { ChargedMinor, GatewayEvent } from '../../platform/ports/payment/payment.port.js';
import {
  lockOrder,
  type OrderEventType,
  type OrderRefunds,
  type OrderRef,
  type OrderStatus,
  orderNamed,
  PaymentsRepository,
  type ReportedPayment,
} from './payments.repository.js';
import { type ProgrammeCardWriter, unboundProgrammeCards } from './programme-cards.js';
import type { Receipt } from './recipient-events.service.js';
import { keyShareStudentsOfEnrollments, withOutcomeNotices } from '../booking/index.js';

/** A verified event of a gateway order. */
export type OrderEvent = Extract<GatewayEvent, { readonly type: OrderEventType }>;

/** Whether a verified event concerns a gateway order rather than a payout recipient. */
export function isOrderEvent(event: GatewayEvent): event is OrderEvent {
  return event.type !== 'recipient_verified' && event.type !== 'recipient_rejected';
}

/** Where `confirm-enrollment` is enqueued, by `main.ts` (job id `paymentId`; contracts/kernel.md). */
export interface ConfirmationQueue {
  enqueue(paymentId: string): Promise<void>;
}

/** Booking's entry the branch appends its outcome through (R-API-6). */
export interface OrderOutcomes {
  /** The caller holds the enrollment's row and then the payment's. */
  readonly recordOrderFailed: (
    tx: Transaction,
    enrollmentId: string,
    paymentId: string,
    occurredAt: Date,
  ) => Promise<void>;
}

export interface OrderEventsDependencies {
  readonly database: Pick<Database, '$transaction' | 'payment'>;
  readonly booking: OrderOutcomes;
  readonly confirmations: ConfirmationQueue;
  readonly log: Pick<Logger, 'warn'>;
  /** The process's error reporting (T111); replaced by a recorder in the specs. */
  readonly report?: (error: Error) => void;
  readonly now?: () => Date;
  /**
   * 006:T013 (R-510): where a recorded `card_saved` event's card is written, on the event's
   * transaction; none bound refuses a saved card loudly, so no token is ever dropped unnoticed.
   */
  readonly cards?: ProgrammeCardWriter;
}

/** What the branch did: moved the order, recorded it alone, found it recorded, or found no order. */
export type OrderOutcome = 'moved' | 'unchanged' | 'replayed' | 'unknown_order';

/** A signed order event whose gateway order no `payments` row holds. */
export class UnknownOrderEventError extends Error {
  constructor(providerEventId: string, eventType: string) {
    super(`No order holds the ${eventType} event ${providerEventId}; it was not recorded.`);
    this.name = 'UnknownOrderEventError';
  }
}

/** What a paid event reported beside what its order was created for: ids and amounts only. */
export interface PaidAmountMismatch {
  readonly gatewayOrderId: string;
  readonly gatewayTransactionId: string;
  readonly callback: { readonly amount: number; readonly currency: string };
  readonly order: { readonly amount: number; readonly currency: string };
}

/** A paid event whose amount or currency is not its order's; nothing of it was recorded. */
export class PaidAmountMismatchError extends Error {
  constructor(readonly details: PaidAmountMismatch) {
    const { gatewayOrderId, gatewayTransactionId, callback, order } = details;
    super(
      `The paid event of gateway order ${gatewayOrderId}, transaction ${gatewayTransactionId}, ` +
        `reports ${String(callback.amount)} ${callback.currency} for an order of ` +
        `${String(order.amount)} ${order.currency}; nothing was recorded.`,
    );
    this.name = 'PaidAmountMismatchError';
  }
}

const POUNDS = 'EGP';

/** The statuses each event moves an order from (the header's table). */
const MOVES_FROM: Readonly<Record<OrderEventType, readonly OrderStatus[]>> = {
  paid: ['created', 'failed', 'expired'],
  failed: ['created'],
  expired: ['created'],
  refunded: ['paid'],
  refund_reported: [],
  // 006:T001 (R-510): a programme's card saved moves no status, as `refund_reported` (T013).
  card_saved: [],
};

export class OrderEventsService {
  readonly #database: Pick<Database, '$transaction' | 'payment'>;
  readonly #booking: OrderOutcomes;
  readonly #confirmations: ConfirmationQueue;
  readonly #log: Pick<Logger, 'warn'>;
  readonly #report: (error: Error) => void;
  readonly #now: () => Date;
  readonly #cards: ProgrammeCardWriter;

  constructor({
    database,
    booking,
    confirmations,
    log,
    report = reportError,
    now = () => new Date(),
    cards = unboundProgrammeCards,
  }: OrderEventsDependencies) {
    this.#database = database;
    this.#booking = booking;
    this.#confirmations = confirmations;
    this.#log = log;
    this.#report = report;
    this.#now = now;
    this.#cards = cards;
  }

  get #context(): EventContext {
    return { log: this.#log, report: this.#report, now: this.#now };
  }

  /** Records `event` and applies it once; what happened, for the webhook to acknowledge. */
  async record(event: OrderEvent, receipt: Receipt): Promise<OrderOutcome> {
    const order = await orderNamed(this.#database, event.gatewayOrderId);
    if (order === null) {
      this.#log.warn(
        { providerEventId: event.providerEventId, eventType: event.type },
        'No order holds a signed order event; nothing was recorded',
      );
      this.#report(new UnknownOrderEventError(event.providerEventId, event.type));
      return 'unknown_order';
    }
    let outcome: OrderOutcome;
    try {
      // 005:T016 (the note under T016, Q-N3 (a)): a failed order's `payment_failed` push is recorded
      // with its `order_failed` outcome, so the transaction carries an after-commit list of its own.
      outcome = await withOutcomeNotices(
        (work) => this.#database.$transaction(work),
        async (tx) => {
          // 005:T016 (fixed in B48): a failed order's push key-shares its student; taken first, before
          // the enrollment and the order (kernel.md, «a push recorded by a producer»).
          if (event.type === 'failed')
            await keyShareStudentsOfEnrollments(tx, [order.enrollmentId]);
          return this.#apply(tx, order, event, receipt);
        },
      );
    } catch (error: unknown) {
      if (!(error instanceof PaidAmountMismatchError)) throw error;
      this.#report(error);
      throw new DomainError('VALIDATION_FAILED', 'The paid event does not match its order.');
    }
    if (event.type === 'paid') await this.#confirmations.enqueue(order.paymentId);
    return outcome;
  }

  async #apply(
    tx: Transaction,
    order: OrderRef,
    event: OrderEvent,
    receipt: Receipt,
  ): Promise<OrderOutcome> {
    await lockOrder(tx, order);
    const payments = new PaymentsRepository(tx);
    if (event.type === 'paid') await refuseAnotherCharge(payments, order, event);
    const recorded = await payments.recordOrderEvent({
      paymentId: order.paymentId,
      providerEventId: event.providerEventId,
      eventType: event.type,
      signatureVerifiedAt: receipt.signatureVerifiedAt,
      payloadHash: createHash('sha256').update(receipt.rawBody).digest('hex'),
      receivedAt: receipt.receivedAt,
    });
    if (!recorded) {
      // 006:T014: the inquiry's answer after the signed callback recorded the same failure.
      await recordDeclineKind(payments, order, event);
      return 'replayed';
    }
    if (event.type === 'paid') await recordReceived(payments, order, event, this.#context);
    // 006:T013 (R-510): the card written beside its event, under the locks above; no status moves.
    if (event.type === 'card_saved') {
      await this.#cards.save(tx, order, event);
      return 'unchanged';
    }
    if (event.type === 'refunded' || event.type === 'refund_reported') {
      return applyRefund(payments, order, event, this.#context);
    }
    const status = await payments.statusOf(order.paymentId);
    if (!MOVES_FROM[event.type].includes(status)) {
      await recordDeclineKind(payments, order, event);
      return 'unchanged';
    }
    await payments.moveOrder(order.paymentId, event.type, reportedBy(event));
    if (event.type === 'failed') {
      await this.#booking.recordOrderFailed(tx, order.enrollmentId, order.paymentId, this.#now());
    }
    await recordDeclineKind(payments, order, event);
    return 'moved';
  }
}

/**
 * 006:T014 (SRS DEC-113, Q-10 (a) adjusted): a failed event's decline kind, which only the
 * inquiry's authenticated answer carries, written on the failed automatic order under `lockOrder`
 * (once; `recordDeclineKind`'s filter); nothing for any other event or a callback with no kind.
 */
async function recordDeclineKind(
  payments: PaymentsRepository,
  order: OrderRef,
  event: OrderEvent,
): Promise<void> {
  if (event.type !== 'failed' || event.declineKind === undefined) return;
  await payments.recordDeclineKind(order.paymentId, event.declineKind);
}

/**
 * Throws `PaidAmountMismatchError` when the paid event's amount or currency is not the order's. The
 * caller holds the order's enrollment and payment rows (`lockOrder`), so the charge is read under
 * its lock (T005's rule 1).
 */
async function refuseAnotherCharge(
  payments: PaymentsRepository,
  order: OrderRef,
  event: Extract<OrderEvent, { readonly type: 'paid' }>,
): Promise<void> {
  const charge = await payments.chargeOf(order.paymentId);
  if (event.charged_minor === charge.charged_minor && event.currency === charge.currency) return;
  throw new PaidAmountMismatchError({
    gatewayOrderId: event.gatewayOrderId,
    gatewayTransactionId: event.gatewayTransactionId,
    callback: { amount: Number(event.charged_minor), currency: event.currency },
    order: { amount: Number(charge.charged_minor), currency: charge.currency },
  });
}

/** What a paid event reported, as it reported it; nothing for any other event. */
function reportedBy(event: OrderEvent): ReportedPayment | undefined {
  if (event.type !== 'paid') return undefined;
  return {
    gatewayTransactionId: event.gatewayTransactionId,
    gateway_fee_piasters: event.gateway_fee_piasters,
    net_piasters: event.net_piasters,
  };
}

/** 006:T062: an event names other pounds than the ones recorded; ids only (FR-813). */
export class ReceivedAmountDiffersError extends Error {
  constructor(paymentId: string, providerEventId: string) {
    super(
      `The paid event ${providerEventId} says order ${paymentId} brought another amount in pounds ` +
        'than the one recorded; the record stands.',
    );
    this.name = 'ReceivedAmountDiffersError';
  }
}

/**
 * 006:T062 (FR-812, FR-813): the pounds a paid event says an order in another currency brought, and the
 * teacher's share of them, where they are not known yet. A figure already recorded is never
 * overwritten: another one is kept beside it and reported, for an administrator to correct the record. The caller holds
 * the order's lock.
 */
async function recordReceived(
  payments: PaymentsRepository,
  { paymentId }: OrderRef,
  event: Extract<OrderEvent, { readonly type: 'paid' }>,
  { log, report }: EventContext,
): Promise<void> {
  const { received_piasters, providerEventId } = event;
  if (received_piasters === undefined) return;
  const order = await payments.receivedOf(paymentId);
  if (order.received_piasters === null) {
    await payments.writeReceived(paymentId, order, received_piasters);
    return;
  }
  if (order.charged.currency === POUNDS || order.received_piasters === received_piasters) return;
  await payments.keepGatewayFigure(paymentId, received_piasters);
  log.warn(
    { paymentId, providerEventId, reason: 'received_differs' },
    'A paid event names another amount in pounds than the one recorded; the record stands',
  );
  report(new ReceivedAmountDiffersError(paymentId, providerEventId));
}

/** 003:T102: what the event functions use of the service: its log, its reporting and its clock. */
interface EventContext {
  readonly log: Pick<Logger, 'warn'>;
  readonly report: (error: Error) => void;
  readonly now: () => Date;
}

/** 006:T063: a refund event of another currency than its order's; ids only. */
export class RefundCurrencyError extends Error {
  constructor(gatewayOrderId: string, providerEventId: string) {
    super(`The refund event ${providerEventId} is not in the currency of order ${gatewayOrderId}.`);
    this.name = 'RefundCurrencyError';
  }
}

/** 003:T102: a refund that would take its order's refunded total past the gross; ids and amounts. */
export interface RefundPastOrder {
  readonly gatewayOrderId: string;
  readonly providerEventId: string;
  readonly refund: number;
  readonly refunded: number;
  readonly order: number;
}

/** A refund past its order's gross; nothing of it was recorded (T056's precedent). */
export class RefundPastOrderError extends Error {
  constructor(readonly details: RefundPastOrder) {
    const { gatewayOrderId, providerEventId, refund, refunded, order } = details;
    super(
      `The refund event ${providerEventId} of gateway order ${gatewayOrderId} reports ` +
        `${String(refund)} on a refunded total of ${String(refunded)} for an order of ` +
        `${String(order)}; nothing was recorded.`,
    );
    this.name = 'RefundPastOrderError';
  }
}

/**
 * 003:T102: applies a recorded refund event under the order's lock (`lockOrder`, held by the caller,
 * T005's rule 1). A refund adds its amount only while the order is `paid`, and moves the order to
 * `refunded` when the total reaches the gross; a reported flag adds and moves nothing.
 */
async function applyRefund(
  payments: PaymentsRepository,
  order: OrderRef,
  event: Extract<OrderEvent, { readonly type: 'refunded' | 'refund_reported' }>,
  context: EventContext,
): Promise<OrderOutcome> {
  if (event.type === 'refund_reported') return reportRefund(payments, order, event, context);
  const refunds = await payments.refundsOf(order.paymentId);
  if (refunds.status !== 'paid') return 'unchanged';
  const { charged } = refunds;
  const total =
    event.refunded_minor === 'whole_order'
      ? charged
      : totalAfter(refunds, order, event, event.refunded_minor, context);
  await payments.recordRefundedTotal(order.paymentId, refunds, total);
  // 006:T063 (FR-816): by the order's own currency, whether or not its pounds are known.
  if (total.amount_minor !== charged.amount_minor) return 'unchanged';
  await payments.moveOrder(order.paymentId, 'refunded', undefined);
  return 'moved';
}

/** The refunded total after a refund; refused, logged and reported past what was charged. */
function totalAfter(
  refunds: OrderRefunds,
  order: OrderRef,
  event: Extract<OrderEvent, { readonly type: 'refunded' }>,
  refund_minor: ChargedMinor,
  { log, report }: EventContext,
): Money {
  const { charged, refunded } = refunds;
  if (event.currency !== charged.currency) {
    log.warn(
      {
        paymentId: order.paymentId,
        providerEventId: event.providerEventId,
        reason: 'refund_of_another_currency',
      },
      'A refund event is in another currency than its order; nothing was recorded',
    );
    report(new RefundCurrencyError(event.gatewayOrderId, event.providerEventId));
    throw new DomainError('VALIDATION_FAILED', 'The refund event is in another currency.');
  }
  try {
    return refundedMoney(refunded, money(charged.currency, refund_minor), charged);
  } catch (error: unknown) {
    if (!(error instanceof RefundPastChargeError)) throw error;
    log.warn(
      {
        paymentId: order.paymentId,
        providerEventId: event.providerEventId,
        reason: 'refund_past_gross',
      },
      'A refund event passes its order’s gross; nothing was recorded',
    );
    report(
      new RefundPastOrderError({
        gatewayOrderId: event.gatewayOrderId,
        providerEventId: event.providerEventId,
        refund: Number(refund_minor),
        refunded: Number(refunded.amount_minor),
        order: Number(charged.amount_minor),
      }),
    );
    throw new DomainError('VALIDATION_FAILED', 'The refund event passes its order’s amount.');
  }
}

/** A refund flagged with no amount: its instant set once, one log line, no money, no move. */
async function reportRefund(
  payments: PaymentsRepository,
  order: OrderRef,
  event: OrderEvent,
  { log, now }: EventContext,
): Promise<OrderOutcome> {
  if (await payments.markRefundReported(order.paymentId, now())) {
    log.warn(
      {
        paymentId: order.paymentId,
        providerEventId: event.providerEventId,
        reason: 'refund_flag_without_amount',
      },
      'The gateway flagged a refund with no amount; no money was recorded',
    );
  }
  return 'unchanged';
}
