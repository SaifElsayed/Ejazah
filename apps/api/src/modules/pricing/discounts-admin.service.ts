// 006:T057 of specs/006-programme (SRS DEC-150, DEC-153; FR-810, FR-814, FR-817; ADR 0031 D7): the
// administrators' discounts, each call on the administrator kind's transaction.
//
// A discount is never edited but for its switch: another percent, bearer, limit, date or text is a new
// row, the old one closed in the same transaction and kept for the quotes that name it. Two
// administrators at once leave one current row: a creation beside a current discount is decided by rule
// 116's partial unique, and a replacement or an end closes the row by one conditional update, so the
// second finds it closed. The update takes the row's lock itself and waits for a use being taken; no
// other lock is taken here.
//
// «أقصى ما ستدفعه الإدارة» is the most subscriptions times the most the platform adds for one (20 ×
// 7,000 = 140,000 EGP), computed here and answered by `preview` and with every discount. A
// platform-borne discount is on only where the caller sends that product back (`most_not_shown`).
//
// The cost so far is the sum of the additions on the paid orders of the enrollments priced with the
// discount, an assessment's under the discount of its own quote; payments' entry, handed in. Only a
// platform-borne discount has any, so the others read no order.
import type {
  DiscountItem,
  DiscountRefusal,
  DiscountsCreateInput,
  DiscountsEndInput,
  DiscountsListInput,
  DiscountsListOutput,
  DiscountsPreviewInput,
  DiscountsPreviewOutput,
  DiscountsReplaceInput,
  DiscountsSwitchInput,
  DiscountTerms,
} from '@ijazah/contracts/admin';
import { money, moneyTimes, type Piasters, piasters, sumOf, toPlainNumber } from '@ijazah/money';
import { resolveLocalDateTime, TimeError } from '@ijazah/time';
import { z } from 'zod';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  closeDiscount,
  countryIsSupported,
  discountById,
  type DiscountedQuote,
  discountedQuotes,
  type DiscountRow,
  discountsPage,
  insertDiscount,
  type ListedDiscount,
  liveUsesByDiscount,
  type NewDiscount,
  quotesByDiscount,
  switchDiscount,
} from './discounts.repository.js';
import { isInForce, type PaidAdditions } from './discounts.service.js';
import type { DiscountActReason, PricingReasonsPort } from './reasons.port.js';

const LIST_PAGE_SIZE_SETTING = 'admin_list_page_size';
const positiveWhole = z.int().positive();

const nothing_piasters = piasters(0);

/** What the discounts read and write; pricing's rows unless a spec stands in. */
export interface DiscountAdminStore {
  clock(tx: Transaction): Promise<Date>;
  countryIsSupported(tx: Transaction, code: string): Promise<boolean>;
  discountById(tx: Transaction, id: string): Promise<DiscountRow | null>;
  insertDiscount(tx: Transaction, discount: NewDiscount): Promise<string | null>;
  closeDiscount(
    tx: Transaction,
    id: string,
    by: { readonly adminId: string; readonly at: Date },
  ): Promise<boolean>;
  switchDiscount(tx: Transaction, id: string, enabled: boolean): Promise<boolean>;
  discountsPage: typeof discountsPage;
  liveUsesByDiscount: typeof liveUsesByDiscount;
  quotesByDiscount: typeof quotesByDiscount;
  discountedQuotes: typeof discountedQuotes;
}

export const discountAdminStore: DiscountAdminStore = {
  clock: clockTimestamp,
  countryIsSupported,
  discountById,
  insertDiscount,
  closeDiscount,
  switchDiscount,
  discountsPage,
  liveUsesByDiscount,
  quotesByDiscount,
  discountedQuotes,
};

/** The administrators' `discounts` services. */
export interface DiscountAdministration {
  list(tx: Transaction, input: DiscountsListInput): Promise<DiscountsListOutput>;
  preview(input: DiscountsPreviewInput): DiscountsPreviewOutput;
  create(tx: Transaction, adminId: string, input: DiscountsCreateInput): Promise<DiscountItem>;
  replace(
    tx: Transaction,
    adminId: string,
    input: DiscountsReplaceInput,
  ): Promise<{ readonly replaced: DiscountItem; readonly opened: DiscountItem }>;
  end(tx: Transaction, adminId: string, input: DiscountsEndInput): Promise<DiscountItem>;
  switch(tx: Transaction, adminId: string, input: DiscountsSwitchInput): Promise<DiscountItem>;
}

export interface DiscountAdministrationDependencies {
  readonly settings: SettingsReader;
  readonly paidAdditions: PaidAdditions;
  readonly log: Pick<Logger, 'info'>;
  /** The audit's reasons, admin's, handed in by `main.ts`; without them the list answers none. */
  readonly reasons?: PricingReasonsPort;
  readonly store?: DiscountAdminStore;
}

/** The most the platform may pay over every subscription a discount covers. */
function mostOf(maxSubscriptions: number, maxAddition_piasters: Piasters): Piasters {
  const each = money('EGP', toPlainNumber(maxAddition_piasters));
  return piasters(moneyTimes(each, maxSubscriptions).amount_minor);
}

/** A stored discount's two limits, or null where the teacher shares it. */
function limitsOf(row: DiscountRow) {
  if (row.maxSubscriptions === null || row.maxTopupPiasters === null) return null;
  const maxAddition_piasters = piasters(Number(row.maxTopupPiasters));
  return {
    maxSubscriptions: row.maxSubscriptions,
    maxAddition_piasters,
    most_piasters: mostOf(row.maxSubscriptions, maxAddition_piasters),
  };
}

/** The discount with why it was made, last turned on or off, and closed (FR-817). */
function withReasons(item: DiscountItem, acts: readonly DiscountActReason[]): DiscountItem {
  const last = (act: DiscountActReason['act']) =>
    acts.find((one) => one.discountId === item.discountId && one.act === act);
  const made = last('made');
  const closed = last('closed');
  // The switch it stands on: the last of that way.
  const switched = last(item.enabled ? 'turned_on' : 'turned_off');
  return {
    ...item,
    ...(made === undefined ? {} : { createdReason: made.reason }),
    ...(switched === undefined
      ? {}
      : {
          lastSwitch: {
            adminId: switched.adminId,
            displayName: switched.adminName,
            enabled: item.enabled,
            switchedAt: switched.at.toISOString(),
            reason: switched.reason,
          },
        }),
    ...(closed === undefined ? {} : { closedReason: closed.reason }),
  };
}

function invalid(path: string, code: string): DomainError {
  return new DomainError('VALIDATION_FAILED', undefined, { details: [{ path, code }] });
}

export function createDiscountAdministration({
  settings,
  paidAdditions,
  log,
  reasons,
  store = discountAdminStore,
}: DiscountAdministrationDependencies): DiscountAdministration {
  const refused = (ids: Readonly<Record<string, string>>, cause: DiscountRefusal): DomainError => {
    log.info({ ...ids, reason: cause }, 'A discount action was refused');
    return markRefusalLogged(
      new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: cause }] }),
    );
  };

  /** Each discount's additions on paid orders, its quotes read a list's page at a time. */
  const costsOf = async (
    tx: Transaction,
    rows: readonly DiscountRow[],
  ): Promise<ReadonlyMap<string, Piasters>> => {
    const costs = new Map<string, Piasters>();
    const ids = rows.filter((row) => limitsOf(row) !== null).map(({ id }) => id);
    if (ids.length === 0) return costs;
    const size = await settings.read(LIST_PAGE_SIZE_SETTING, positiveWhole);
    let after: string | undefined;
    let step: readonly DiscountedQuote[];
    do {
      step = await store.discountedQuotes(tx, ids, after, size);
      if (step.length === 0) break;
      const paid = await paidAdditions(tx, [
        ...new Set(step.map(({ enrollmentId }) => enrollmentId)),
      ]);
      for (const { discountId, enrollmentId, stage } of step) {
        const addition = paid.get(enrollmentId);
        if (addition === undefined) continue;
        const part_piasters =
          stage === 'assessment' ? addition.assessment_piasters : addition.package_piasters;
        costs.set(discountId, sumOf([costs.get(discountId) ?? nothing_piasters, part_piasters]));
      }
      after = step.at(-1)?.id;
    } while (step.length === size);
    return costs;
  };

  const itemsOf = async (
    tx: Transaction,
    rows: readonly ListedDiscount[],
  ): Promise<DiscountItem[]> => {
    if (rows.length === 0) return [];
    const ids = rows.map(({ id }) => id);
    // One at a time on the one transaction.
    const at = await store.clock(tx);
    const uses = await store.liveUsesByDiscount(tx, ids);
    const quotes = await store.quotesByDiscount(tx, ids);
    const costs = await costsOf(tx, rows);
    const pricedAt = (id: string, stage: DiscountedQuote['stage']) =>
      quotes.find((quote) => quote.discountId === id && quote.stage === stage)?.count ?? 0;
    return rows.map((row) => {
      const limits = limitsOf(row);
      return {
        discountId: row.id,
        countryCode: row.countryCode,
        percent: row.percent,
        bearer: row.bearer,
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt?.toISOString() ?? null,
        enabled: row.enabled,
        inForce: isInForce(row, at),
        explanation:
          row.explained && row.explanationAr !== null && row.explanationEn !== null
            ? { ar: row.explanationAr, en: row.explanationEn }
            : null,
        limits: limits === null ? null : { ...limits, usesTaken: uses.get(row.id) ?? 0 },
        priced: {
          assessments: pricedAt(row.id, 'assessment'),
          packages: pricedAt(row.id, 'offer'),
        },
        cost_piasters: costs.get(row.id) ?? nothing_piasters,
        createdBy: row.createdBy,
        createdAt: row.createdAt.toISOString(),
        closedBy: row.closedBy,
        closedAt: row.closedAt?.toISOString() ?? null,
      };
    });
  };

  const itemOf = async (tx: Transaction, id: string): Promise<DiscountItem> => {
    const [item] = await itemsOf(tx, await store.discountsPage(tx, { id }, 1));
    if (item === undefined) throw new Error(`Discount ${id} was written and is not read`);
    return item;
  };

  /** A wall clock's instant, or the refusal of a zone `packages/time` does not know. */
  const instantOf = (
    wallClock: { readonly localDate: string; readonly localTime: string },
    timezone: string,
  ): Date => {
    try {
      return new Date(
        resolveLocalDateTime({ ...wallClock, localTime: `${wallClock.localTime}:00`, timezone })
          .startsAt,
      );
    } catch (error: unknown) {
      if (!(error instanceof TimeError)) throw error;
      throw invalid('terms.timezone', 'unknown');
    }
  };

  /** The row the terms open in `countryCode` at `at`; refused where its product was not shown. */
  const rowFor = (
    terms: DiscountTerms,
    countryCode: string,
    adminId: string,
    at: Date,
  ): NewDiscount => {
    const startsAt = terms.start === undefined ? at : instantOf(terms.start, terms.timezone);
    const endsAt = terms.end === undefined ? null : instantOf(terms.end, terms.timezone);
    if (endsAt !== null && endsAt.getTime() <= startsAt.getTime()) {
      throw invalid('terms.end', 'not_after_start');
    }
    if (endsAt !== null && endsAt.getTime() <= at.getTime()) {
      throw invalid('terms.end', 'already_past');
    }
    const limits =
      terms.bearer === 'platform'
        ? {
            maxSubscriptions: terms.maxSubscriptions,
            maxTopupPiasters: BigInt(terms.maxAddition_piasters),
          }
        : { maxSubscriptions: null, maxTopupPiasters: null };
    if (
      terms.bearer === 'platform' &&
      terms.enabled &&
      terms.shownMost_piasters !==
        mostOf(terms.maxSubscriptions, piasters(terms.maxAddition_piasters))
    ) {
      throw refused({ adminId, countryCode }, 'most_not_shown');
    }
    return {
      countryCode,
      percent: terms.percent,
      bearer: terms.bearer,
      startsAt,
      endsAt,
      enabled: terms.enabled,
      explained: terms.explanation !== undefined,
      explanationAr: terms.explanation?.ar ?? null,
      explanationEn: terms.explanation?.en ?? null,
      ...limits,
      createdByAdminId: adminId,
      createdAt: at,
    };
  };

  const close = async (
    tx: Transaction,
    adminId: string,
    discountId: string,
    at: Date,
  ): Promise<DiscountRow> => {
    const row = await store.discountById(tx, discountId);
    if (row === null) throw new DomainError('NOT_FOUND');
    if (!(await store.closeDiscount(tx, discountId, { adminId, at }))) {
      throw refused({ adminId, discountId }, 'discount_closed');
    }
    return row;
  };

  return {
    list: async (tx, { countryCode, cursor }) => {
      const size = await settings.read(LIST_PAGE_SIZE_SETTING, positiveWhole);
      const rows = await store.discountsPage(
        tx,
        {
          ...(countryCode === undefined ? {} : { countryCode }),
          ...(cursor === undefined ? {} : { cursor }),
        },
        size + 1,
      );
      const page = rows.slice(0, size);
      const last = page.at(-1);
      const items = await itemsOf(tx, page);
      const acts =
        (await reasons?.ofDiscounts(
          tx,
          page.map(({ id }) => id),
        )) ?? [];
      return {
        items: items.map((item) => withReasons(item, acts)),
        ...(rows.length > size && last !== undefined ? { nextCursor: last.id } : {}),
      };
    },

    preview: ({ maxSubscriptions, maxAddition_piasters }) => ({
      most_piasters: mostOf(maxSubscriptions, piasters(maxAddition_piasters)),
    }),

    create: async (tx, adminId, { countryCode, terms }) => {
      if (!(await store.countryIsSupported(tx, countryCode))) {
        throw invalid('countryCode', 'unsupported');
      }
      const row = rowFor(terms, countryCode, adminId, await store.clock(tx));
      const discountId = await store.insertDiscount(tx, row);
      if (discountId === null) throw refused({ adminId, countryCode }, 'discount_exists');
      log.info({ adminId, countryCode, discountId }, 'A discount was created');
      return itemOf(tx, discountId);
    },

    replace: async (tx, adminId, { discountId, terms }) => {
      const at = await store.clock(tx);
      const old = await close(tx, adminId, discountId, at);
      const openedId = await store.insertDiscount(tx, rowFor(terms, old.countryCode, adminId, at));
      if (openedId === null) {
        throw new Error(
          `Discount ${discountId} was closed and its country still has a current one`,
        );
      }
      log.info({ adminId, discountId, openedId }, 'A discount was replaced');
      return { replaced: await itemOf(tx, discountId), opened: await itemOf(tx, openedId) };
    },

    end: async (tx, adminId, { discountId }) => {
      await close(tx, adminId, discountId, await store.clock(tx));
      log.info({ adminId, discountId }, 'A discount was ended');
      return itemOf(tx, discountId);
    },

    switch: async (tx, adminId, { discountId, enabled, shownMost_piasters }) => {
      const row = await store.discountById(tx, discountId);
      if (row === null) throw new DomainError('NOT_FOUND');
      const limits = limitsOf(row);
      if (enabled && limits !== null && shownMost_piasters !== limits.most_piasters) {
        throw refused({ adminId, discountId }, 'most_not_shown');
      }
      if (!(await store.switchDiscount(tx, discountId, enabled))) {
        const now = await store.discountById(tx, discountId);
        if (now === null || now.closedAt !== null) {
          throw refused({ adminId, discountId }, 'discount_closed');
        }
        throw refused({ adminId, discountId }, enabled ? 'already_on' : 'already_off');
      }
      log.info({ adminId, discountId, enabled }, 'A discount was turned on or off');
      return itemOf(tx, discountId);
    },
  };
}
