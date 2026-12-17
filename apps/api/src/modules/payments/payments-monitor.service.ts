// T052 (FR-400, FR-401, FR-PAYG-7, FR-PAYG-11, FR-ADMIN-18; research R-220): the admin's payments
// monitor, two reads on the administrator call's transaction and nothing else. Nothing here writes:
// no order, event, enrollment or case is created, moved, refunded or confirmed (FR-401, FR-PAYG-8).
//
// THE LIST. Newest first by the order's time-ordered id, keyset pages of `admin_list_page_size`, one
// row more read than the page so a cursor is written only while more orders follow. The status
// filter is the query's, and so is the enrollment's (B42, T047; the note under T047, Q6 (a)). A search matches an order reference exactly, or a student's name by its
// folded prefix (R-203) through the kernel's `idsWithFoldedNamePrefix` over the students of the
// orders read, so no name is matched outside them. The student is booking's (the order's enrollment)
// and the name identity's, each through its entry (R-API-6), so a name search cannot be one query
// over `payments`: it reads the orders newest first, in windows starting at the page's size and each
// twice the last, and keeps the matches until the page is full or the orders end. Each read is
// bounded by its window; a scan of n orders takes a number of reads logarithmic in n.
//
// THE DETAIL. The order's amounts and references as reported (R-MONEY-5), the enrollment's package,
// status and progress through booking's entry, the order's signed events, the enrollment's
// outcomes that concern this order (its own confirmation or failure, and any cancellation), and
// every paid order of the enrollment: a compensation case covers each of them and records none, so
// the monitor lists them all (the note under T052, the owner's decision of 2026-11-03). The
// enrollment's holds, oldest first, each with its release and its reason where recorded, through
// booking's `monitoredEnrollmentOf` (T024 of specs/004-sessions; research R-323 GAP-8).
//
// AMOUNTS. `gross_piasters` always; `gatewayFee_piasters` and `net_piasters` only once the gateway
// reported them (FR-PAYG-7): a gateway that reports neither on its paid event leaves both absent.
// Each leaves the database's integer as `Piasters` (R-MONEY-1) and is never computed from another
// (R-MONEY-5).
//
// 006:T018 (FR-727; admin-surface.md `payments.monitor`; the follow-up carried from T014, option (d),
// the owner's «موافق» of 2026-11-24). Every order carries its kind and whether it is automatic, an
// `instalment`'s month and a failed automatic order's decline where the row holds them. An order
// with no gateway id (an automatic one the gateway never answered, or refused before it was sent)
// stays in the list, the detail and the paid orders: the rows keep the NULL and only this edge maps
// it to `''`, the contract's string (no nullable field until a page needs one, R-API-9). A search
// compares the row's own value, so `''` never matches one (`adminSearch` is at least one character).
import type {
  PaymentEnrollmentHold,
  PaymentsGetOutput,
  PaymentsListInput,
  PaymentsListItem,
  PaymentsListOutput,
} from '@ijazah/contracts/admin';
import { paymentCurrency } from '@ijazah/contracts';
import { money, type Piasters, piasters, shownPart } from '@ijazah/money';
import { z } from 'zod';

import { idsWithFoldedNamePrefix } from '../../platform/db/folded-name.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { orderCurrencyOf, orderMoneyOf } from './order-refund.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  type MonitoredEnrollment,
  monitoredEnrollmentOf,
  type OrderEnrollmentParty,
  orderEnrollmentPartiesAmong,
} from '../booking/index.js';
import { displayNamesOf } from '../identity/index.js';
import { type EnrollmentPricing, enrollmentPricingOf } from '../pricing/index.js';
import {
  consentOrderOf,
  type MonitorConsentRow,
  type MonitorEventRow,
  type MonitorOrderRow,
  monitoredOrderOf,
  orderEventsOf,
  orderPage,
  type OrderPageQuery,
  paidOrdersOf,
} from './payments-monitor.repository.js';

export type { MonitorEventRow, MonitorOrderRow, OrderPageQuery };

/** The page size of every admin list (SRS §3.14, FR-412). */
export const LIST_PAGE_SIZE_SETTING = 'admin_list_page_size';

const positiveWhole = z.int().positive();

/** What the monitor reads, each through its owner on the caller's transaction; faked in a spec. */
export interface PaymentsMonitorStore {
  orderPage(tx: Transaction, query: OrderPageQuery): Promise<readonly MonitorOrderRow[]>;
  orderOf(tx: Transaction, paymentId: string): Promise<MonitorOrderRow | null>;
  eventsOf(tx: Transaction, paymentId: string): Promise<readonly MonitorEventRow[]>;
  paidOrdersOf(tx: Transaction, enrollmentId: string): Promise<readonly MonitorOrderRow[]>;
  /** 006:T051: the order whose consent in two ticks this one runs on (`consentOrderOf`). */
  consentOrderOf(
    tx: Transaction,
    order: Pick<MonitorOrderRow, 'id' | 'enrollmentId' | 'automatic' | 'createdAt'>,
  ): Promise<MonitorConsentRow | null>;
  /** Booking's: each enrollment's student and status. */
  enrollmentPartiesAmong(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, OrderEnrollmentParty>>;
  /** Booking's: the enrollment's package, status, progress and outcomes at `now`. */
  enrollmentOf(
    tx: Transaction,
    enrollmentId: string,
    now: Date,
  ): Promise<MonitoredEnrollment | null>;
  /** Pricing's: the country each enrollment that has a quote was priced in (006:T065). */
  pricingOf(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, EnrollmentPricing>>;
  /** Identity's: display names by account. */
  namesOf(tx: Transaction, userIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
  /** The kernel's: of `candidateIds`, those whose name, folded, begins with `typed`, folded. */
  namePrefixMatches(
    tx: Transaction,
    candidateIds: readonly string[],
    typed: string,
  ): Promise<readonly string[]>;
}

/** The store over the module's queries and the owners' entries (R-API-6). */
export const paymentsMonitorStore: PaymentsMonitorStore = {
  orderPage,
  orderOf: monitoredOrderOf,
  eventsOf: orderEventsOf,
  paidOrdersOf,
  consentOrderOf,
  enrollmentPartiesAmong: (tx, enrollmentIds) => orderEnrollmentPartiesAmong(tx, enrollmentIds),
  enrollmentOf: (tx, enrollmentId, now) => monitoredEnrollmentOf(tx, enrollmentId, now),
  pricingOf: enrollmentPricingOf,
  namesOf: displayNamesOf,
  namePrefixMatches: idsWithFoldedNamePrefix,
};

export interface PaymentsMonitorDependencies {
  readonly settings: SettingsReader;
  readonly store?: PaymentsMonitorStore;
  readonly now?: () => Date;
}

/** An amount the gateway reported, or none. */
function reported(amount: bigint | null): Piasters | undefined {
  return amount === null ? undefined : piasters(Number(amount));
}

/** 006:T018 (option (d)): the contract's reference, `''` for an order with no gateway id. */
function referenceOf(row: MonitorOrderRow): string {
  return row.gatewayOrderId ?? '';
}

/** 006:T018: the order's programme terms, a month and a decline only where the row holds them. */
function termsOf(row: MonitorOrderRow) {
  return {
    kind: row.kind,
    ...(row.instalmentMonth === null ? {} : { instalmentMonth: row.instalmentMonth }),
    automatic: row.automatic,
    ...(row.declineKind === null ? {} : { declineKind: row.declineKind }),
  };
}

/**
 * 006:T051 (SRS DEC-145): the consent in two ticks, each with its text's version and instant, and the
 * order it was given on; an order paid with the one consent of before kept its instant alone.
 */
function consentOf(row: MonitorConsentRow | null): Pick<PaymentsGetOutput, 'consent'> {
  if (row === null || row.cardConsentAt === null) return {};
  return {
    consent: {
      paymentId: row.id,
      gatewayOrderId: row.gatewayOrderId ?? '',
      autoRenew: {
        ...(row.cardConsentVersion === null ? {} : { textVersion: row.cardConsentVersion }),
        at: row.cardConsentAt.toISOString(),
      },
      ...(row.termsConsentVersion === null || row.termsConsentAt === null
        ? {}
        : {
            terms: {
              textVersion: row.termsConsentVersion,
              at: row.termsConsentAt.toISOString(),
            },
          }),
    },
  };
}

/** 006:T065 (FR-PAYG-11 as amended): the country the order's enrollment was priced in. */
function countryIn(
  pricing: ReadonlyMap<string, EnrollmentPricing>,
  { enrollmentId }: MonitorOrderRow,
): Pick<PaymentsListItem, 'country'> {
  const priced = pricing.get(enrollmentId);
  return priced === undefined ? {} : { country: priced.country };
}

/** 006:T061 (FR-811): what the student was charged, and the instalment fee inside it. */
function chargeOf(row: MonitorOrderRow) {
  const { currency, chargedMinor, instalmentFeeMinor, teacherTopupPiasters } = row;
  const order = paymentCurrency.parse(currency);
  const { refunded } = orderMoneyOf(row);
  return {
    ...shownOf(row),
    // 006:T063 (DEC-151): the refunded total in the order's currency, where there is one.
    ...(refunded.amount_minor === 0 ? {} : { refunded }),
    ...grossOf(row),
    ...(teacherTopupPiasters === 0n
      ? {}
      : { teacherAddition_piasters: piasters(Number(teacherTopupPiasters)) }),
    charged: { currency: order, amount_minor: Number(chargedMinor) },
    instalmentFee: { currency: order, amount_minor: Number(instalmentFeeMinor) },
  };
}

/**
 * 006:T067 (FR-PRICE-13): what the student was shown, on an order charged in pounds instead of it, and
 * the same part of it as was refunded.
 */
function shownOf(row: MonitorOrderRow): Pick<PaymentsListItem, 'shown' | 'shownRefunded'> {
  const { shownCurrency, shownMinor } = row;
  if (shownCurrency === null || shownMinor === null) return {};
  const shown = money(orderCurrencyOf(shownCurrency), Number(shownMinor));
  const { charged, refunded } = orderMoneyOf(row);
  return {
    shown,
    ...(refunded.amount_minor === 0 ? {} : { shownRefunded: shownPart(shown, refunded, charged) }),
  };
}

/**
 * 006:T062 (FR-813): the pounds the order brought, or that they are not known: the published field is
 * required, so it carries 0 beside the mark that says never to show it.
 */
function grossOf({ grossPiasters }: MonitorOrderRow) {
  return grossPiasters === null
    ? { gross_piasters: piasters(0), egpAwaited: true as const }
    : { gross_piasters: piasters(Number(grossPiasters)) };
}

/** 006:T062: the administrator's record of those pounds, its three columns together. */
function receivedRecordOf(row: MonitorOrderRow): Pick<PaymentsGetOutput, 'receivedRecord'> {
  const { grossRecordedByAdminId: adminId, grossRecordedAt: at, grossRecordedReason: reason } = row;
  if (adminId === null || at === null || reason === null) return {};
  return { receivedRecord: { adminId, at: at.toISOString(), reason } };
}

/** 006:T062 (FR-813): the gateway's own figure, only while it is not the one that stands. */
function gatewayFigureOf({
  gatewayGrossPiasters,
  grossPiasters,
}: MonitorOrderRow): Pick<PaymentsGetOutput, 'gatewayGross_piasters'> {
  return gatewayGrossPiasters === null || gatewayGrossPiasters === grossPiasters
    ? {}
    : { gatewayGross_piasters: piasters(Number(gatewayGrossPiasters)) };
}

/** The fee and net as reported, each present only once reported (FR-PAYG-7). */
function settlementOf(row: MonitorOrderRow) {
  const fee_piasters = reported(row.gatewayFeePiasters);
  const net_piasters = reported(row.netPiasters);
  return {
    ...(fee_piasters === undefined ? {} : { gatewayFee_piasters: fee_piasters }),
    ...(net_piasters === undefined ? {} : { net_piasters }),
  };
}

/**
 * 003:T104 (ADR 0025 D1, FR-PAYG-7 and FR-PAYG-11 as amended): the rate and the teacher's share kept
 * on the order, both present or both absent (ERD §15 rule 52); absent on an order created before the
 * commission.
 */
function teacherShareOf(row: MonitorOrderRow) {
  return row.teacherShareRatePercent === null || row.teacherSharePiasters === null
    ? {}
    : {
        teacherShareRatePercent: row.teacherShareRatePercent,
        teacherShare_piasters: piasters(Number(row.teacherSharePiasters)),
      };
}

export class PaymentsMonitorService {
  readonly #settings: SettingsReader;
  readonly #store: PaymentsMonitorStore;
  readonly #now: () => Date;

  constructor({ settings, store = paymentsMonitorStore, now }: PaymentsMonitorDependencies) {
    this.#settings = settings;
    this.#store = store;
    this.#now = now ?? (() => new Date());
  }

  /** `payments.list`: a page of orders, newest first (this file's head). */
  async list(tx: Transaction, query: PaymentsListInput): Promise<PaymentsListOutput> {
    const pageSize = await this.#settings.read(LIST_PAGE_SIZE_SETTING, positiveWhole);
    const wanted = pageSize + 1;
    const kept: { readonly row: MonitorOrderRow; readonly party?: OrderEnrollmentParty }[] = [];
    let after = query.cursor;
    let window = wanted;
    // Without a search one read fills the page; with one, the reads go on until it is full, each
    // window twice the last, so a scan of n orders takes a number of reads logarithmic in n.
    for (;;) {
      const rows = await this.#store.orderPage(tx, {
        status: query.status,
        enrollmentId: query.enrollmentId,
        egpAwaited: query.egpAwaited,
        after,
        limit: window,
      });
      const parties = await this.#store.enrollmentPartiesAmong(tx, [
        ...new Set(rows.map(({ enrollmentId }) => enrollmentId)),
      ]);
      const matching = await this.#matching(tx, rows, parties, query.search);
      kept.push(...matching.map((row) => ({ row, ...partyOf(parties, row) })));
      const last = rows.at(-1);
      if (query.search === undefined || kept.length >= wanted || rows.length < window) break;
      if (last === undefined) break;
      after = last.id;
      window += window;
    }
    const page = kept.slice(0, pageSize);
    const [names, pricing] = await Promise.all([
      this.#store.namesOf(tx, [
        ...new Set(page.flatMap(({ party }) => (party === undefined ? [] : [party.studentUserId]))),
      ]),
      this.#store.pricingOf(tx, [...new Set(page.map(({ row }) => row.enrollmentId))]),
    ]);
    const items = page.map(({ row, party }) => ({
      ...itemOf(row, party, names),
      ...countryIn(pricing, row),
    }));
    const lastShown = page.at(-1);
    return kept.length > pageSize && lastShown !== undefined
      ? { items, nextCursor: lastShown.row.id }
      : { items };
  }

  /** The rows a search keeps: an order reference matched exactly, or a student's folded name. */
  async #matching(
    tx: Transaction,
    rows: readonly MonitorOrderRow[],
    parties: ReadonlyMap<string, OrderEnrollmentParty>,
    search: string | undefined,
  ): Promise<readonly MonitorOrderRow[]> {
    if (search === undefined) return rows;
    const students = [
      ...new Set(
        rows.flatMap((row) => {
          const party = parties.get(row.enrollmentId);
          return party === undefined ? [] : [party.studentUserId];
        }),
      ),
    ];
    const named = new Set(await this.#store.namePrefixMatches(tx, students, search));
    return rows.filter((row) => {
      const party = parties.get(row.enrollmentId);
      return (
        row.gatewayOrderId === search || (party !== undefined && named.has(party.studentUserId))
      );
    });
  }

  /** `payments.get`: one order with its enrollment and events (this file's head). */
  async get(tx: Transaction, paymentId: string): Promise<PaymentsGetOutput> {
    const order = await this.#store.orderOf(tx, paymentId);
    if (order === null) throw new DomainError('NOT_FOUND');
    const [events, enrollment, paid, consent, pricing] = await Promise.all([
      this.#store.eventsOf(tx, order.id),
      this.#store.enrollmentOf(tx, order.enrollmentId, this.#now()),
      this.#store.paidOrdersOf(tx, order.enrollmentId),
      this.#store.consentOrderOf(tx, order),
      this.#store.pricingOf(tx, [order.enrollmentId]),
    ]);
    const names =
      enrollment === null
        ? new Map<string, string>()
        : await this.#store.namesOf(tx, [enrollment.studentUserId, enrollment.teacherUserId]);
    const nameOf = (userId: string | undefined) =>
      userId === undefined ? '' : (names.get(userId) ?? '');
    return {
      paymentId: order.id,
      ...termsOf(order),
      gatewayOrderId: referenceOf(order),
      ...(order.gatewayTransactionId === null
        ? {}
        : { gatewayTransactionId: order.gatewayTransactionId }),
      status: order.status,
      createdAt: order.createdAt.toISOString(),
      ...countryIn(pricing, order),
      ...chargeOf(order),
      ...receivedRecordOf(order),
      ...gatewayFigureOf(order),
      ...settlementOf(order),
      ...teacherShareOf(order),
      refunded_piasters: piasters(Number(order.refundedPiasters)),
      ...(order.refundReportedAt === null
        ? {}
        : { refundReportedAt: order.refundReportedAt.toISOString() }),
      currency: order.currency,
      ...consentOf(consent),
      student: { displayName: nameOf(enrollment?.studentUserId) },
      ...(enrollment === null
        ? {}
        : {
            enrollment: {
              enrollmentId: enrollment.enrollmentId,
              summary: enrollment.summary,
              teacher: { displayName: nameOf(enrollment.teacherUserId) },
              status: enrollment.status,
              ...(enrollment.cancellationReason === undefined
                ? {}
                : { cancellationReason: enrollment.cancellationReason }),
              completed: enrollment.completed,
              total: enrollment.total,
              holds: enrollment.holds.map(holdOf),
            },
          }),
      events: events.map(({ eventType, receivedAt }) => ({
        eventType,
        receivedAt: receivedAt.toISOString(),
      })),
      outcomes: (enrollment?.outcomes ?? [])
        .filter(
          ({ paymentId: orderOfOutcome }) => orderOfOutcome === null || orderOfOutcome === order.id,
        )
        .map(({ kind, cancellationReason, occurredAt }) => ({
          kind,
          ...(cancellationReason === null ? {} : { cancellationReason }),
          occurredAt: occurredAt.toISOString(),
        })),
      paidOrders: paid.map((row) => ({
        paymentId: row.id,
        ...termsOf(row),
        gatewayOrderId: referenceOf(row),
        status: row.status,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }
}

/** A hold as the enrollment summary shows it: a release and its reason only where recorded. */
function holdOf(hold: MonitoredEnrollment['holds'][number]): PaymentEnrollmentHold {
  return {
    holdId: hold.id,
    placedAt: hold.placedAt.toISOString(),
    expiresAt: hold.expiresAt.toISOString(),
    ...(hold.releasedAt === null ? {} : { releasedAt: hold.releasedAt.toISOString() }),
    ...(hold.releaseReason === null ? {} : { releaseReason: hold.releaseReason }),
  };
}

function partyOf(
  parties: ReadonlyMap<string, OrderEnrollmentParty>,
  row: MonitorOrderRow,
): { readonly party?: OrderEnrollmentParty } {
  const party = parties.get(row.enrollmentId);
  return party === undefined ? {} : { party };
}

/** A row of the list; a paid order of a cancelled enrollment says so (FR-PAYG-19's refusal). */
function itemOf(
  row: MonitorOrderRow,
  party: OrderEnrollmentParty | undefined,
  names: ReadonlyMap<string, string>,
): PaymentsListItem {
  return {
    paymentId: row.id,
    ...termsOf(row),
    gatewayOrderId: referenceOf(row),
    createdAt: row.createdAt.toISOString(),
    student: {
      displayName: party === undefined ? '' : (names.get(party.studentUserId) ?? ''),
    },
    ...chargeOf(row),
    ...settlementOf(row),
    ...teacherShareOf(row),
    // 003:T102 (DEC-82): the refunded total, 0 until a refund is recorded.
    refunded_piasters: piasters(Number(row.refundedPiasters)),
    status: row.status,
    enrollmentCancelled: row.status === 'paid' && party?.status === 'cancelled',
  };
}
