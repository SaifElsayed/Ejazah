// 006:T057 of specs/006-programme (SRS DEC-150, DEC-153; FR-804, FR-810, FR-814; ADR 0031 D4, D7): a
// country's discount in force, and a use of a limited one taken and given back.
//
// TAKING A USE (`takeDiscountUse`), where an enrollment's quote is frozen. Only a discount with a limit
// has uses: one that the teacher shares is read and nothing is locked or written, so Egypt's students
// never wait on one row. Otherwise the discount's row is locked, read again (closed, turned off or ended
// meanwhile, it does not apply), and its live uses counted under the lock: below the limit the
// enrollment gets one, at the limit it is told `none_left`. Neither is an error: the caller prices
// without the discount, and one line of ids and the cause is logged. An enrollment counts once, so a
// use it holds already (its assessment's) serves its package too.
//
// A LATE PAYMENT'S USE (`recordLateUse`, 006:T061). An enrollment ended before its payment came gave
// its use back, and another may have taken the last. The student paid the discounted amount, so the
// payment is never refused and its use is recorded whatever the limit, or the discount's state, is by
// then: the panel reads 2 of 1 with its cost, and one line says so. `LATE_PAYMENT_USE` is the rule's one
// place. Only the confirm step calls it, so no purchase ever passes the limit.
//
// ANOTHER DISCOUNT'S USE. An enrollment holds one live use at most (rule 117). One priced again under
// another discount (a renewal for another country) gives the old back in the same transaction, whether
// or not it gets the new one, but for one a paid order has spent, which only the new one replaces.
//
// GIVING BACK (`giveBackDiscountUses`), at the enrollment's end: each live use once, unless a paid
// order of the enrollment carries the platform's addition (`PaidAdditions`, payments', handed in as
// booking's other payments entries are, since payments imports booking and booking this). Where none is
// handed in the use is kept and a warning logged: kept, it covers one student less, never one more.
//
// THE LOCKS (003:T005's rules; `row-lock.ts`; kernel.md, the discount use's row). The caller holds the
// enrollment, or inserted it in this transaction, and every lock earlier in the order it will take.
// `country_discounts` comes after the enrollment and its orders, two rows in id order in one statement,
// and this takes no lock after it. GIVING BACK LOCKS NO DISCOUNT: it only updates the enrollment's own
// use, which no path reaches without the enrollment, so a transaction that gives uses back and then
// takes one locks one discount, not two in an order of its own. A use given back and not yet committed
// still counts for a taking beside it, which errs to the discount's limit, never past it.
import type { Piasters } from '@ijazah/money';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockRows } from '../../platform/db/row-lock.js';
import type { Logger } from '../../platform/logging/logger.js';
import {
  countLiveUses,
  discountById,
  discountInForce,
  type DiscountRow,
  giveUsesBack,
  insertUse,
  type LiveUse,
  liveUsesOf,
  sharedInForce,
} from './discounts.repository.js';
import type { CountryDiscountInForce, CountryDiscountsPort } from './pricing.ports.js';

/** What the platform added for one enrollment on its paid orders. */
export interface PaidAddition {
  readonly assessment_piasters: Piasters;
  /** On every other paid order: in full, or the months. */
  readonly package_piasters: Piasters;
}

/** Payments' answer for the enrollments, on the caller's transaction; one with no addition is absent. */
export type PaidAdditions = (
  tx: Transaction,
  enrollmentIds: readonly string[],
) => Promise<ReadonlyMap<string, PaidAddition>>;

/** For the enrollments a caller knows to have no paid order. */
export const nothingPaid: PaidAdditions = () => Promise.resolve(new Map());

/** What the two moves read and write; pricing's rows unless a spec stands in. */
export interface DiscountUseStore {
  clock(tx: Transaction): Promise<Date>;
  lockDiscounts(tx: Transaction, ids: readonly string[]): Promise<void>;
  discountById(tx: Transaction, id: string): Promise<DiscountRow | null>;
  liveUsesOf(tx: Transaction, enrollmentIds: readonly string[]): Promise<readonly LiveUse[]>;
  countLiveUses(tx: Transaction, discountId: string): Promise<number>;
  insertUse(
    tx: Transaction,
    use: { readonly discountId: string; readonly enrollmentId: string; readonly takenAt: Date },
  ): Promise<void>;
  giveUsesBack(tx: Transaction, ids: readonly string[], at: Date): Promise<void>;
}

export const discountUseStore: DiscountUseStore = {
  clock: clockTimestamp,
  lockDiscounts: (tx, ids) => lockRows(tx, 'country_discounts', ids),
  discountById,
  liveUsesOf,
  countLiveUses,
  insertUse,
  giveUsesBack,
};

/** Current, on, and inside its dates at `at`, as the repository's reads have it. */
export function isInForce(discount: DiscountRow, at: Date): boolean {
  return (
    discount.closedAt === null &&
    discount.enabled &&
    discount.startsAt.getTime() <= at.getTime() &&
    (discount.endsAt === null || discount.endsAt.getTime() > at.getTime())
  );
}

function answerOf(row: DiscountRow): CountryDiscountInForce {
  const { explained, explanationAr, explanationEn } = row;
  return {
    discountId: row.id,
    countryCode: row.countryCode,
    percent: row.percent,
    bearer: row.bearer,
    explanation:
      explained && explanationAr !== null && explanationEn !== null
        ? { ar: explanationAr, en: explanationEn }
        : null,
    maxSubscriptions: row.maxSubscriptions,
    maxTopupPiasters: row.maxTopupPiasters,
  };
}

/** The discounts' reads for the other modules, by the database's clock. */
export function createCountryDiscounts(
  clock: (tx: Transaction) => Promise<Date> = clockTimestamp,
): CountryDiscountsPort {
  return {
    discountOf: async (tx, countryCode) => {
      const row = await discountInForce(tx, countryCode, await clock(tx));
      return row === null ? null : answerOf(row);
    },
    sharedDiscounts: async (tx) => (await sharedInForce(tx, await clock(tx))).map(answerOf),
  };
}

/** Why a discount does not apply: its last use is gone, or it stopped since the caller read it. */
export type DiscountUseRefusal = 'none_left' | 'not_in_force';

export type DiscountUseAnswer =
  { readonly applies: true } | { readonly applies: false; readonly cause: DiscountUseRefusal };

export interface DiscountUseDependencies {
  readonly paidAdditions: PaidAdditions;
  readonly log: Pick<Logger, 'info'>;
  readonly store?: DiscountUseStore;
}

/**
 * Whether the enrollment is priced with the discount, its use taken where the discount is limited
 * (this file's head). The caller holds the enrollment, and prices without the discount on a refusal.
 */
export async function takeDiscountUse(
  tx: Transaction,
  { enrollmentId, discountId }: { readonly enrollmentId: string; readonly discountId: string },
  { paidAdditions, log, store = discountUseStore }: DiscountUseDependencies,
): Promise<DiscountUseAnswer> {
  const [held] = await store.liveUsesOf(tx, [enrollmentId]);
  const other = held !== undefined && held.discountId !== discountId ? held : undefined;
  const seen = await store.discountById(tx, discountId);
  if (seen === null) throw new Error(`Discount ${discountId} does not exist`);
  const limited = seen.maxSubscriptions !== null;
  if (limited) {
    await store.lockDiscounts(
      tx,
      [discountId, ...(other === undefined ? [] : [other.discountId])].sort(),
    );
  }
  const discount = limited ? await store.discountById(tx, discountId) : seen;
  const at = await store.clock(tx);

  const refuse = async (cause: DiscountUseRefusal): Promise<DiscountUseAnswer> => {
    log.info({ enrollmentId, discountId, reason: cause }, 'A discount was not applied');
    if (other !== undefined) {
      await giveBackDiscountUses(tx, [enrollmentId], 'repriced', { paidAdditions, log, store });
    }
    return { applies: false, cause };
  };

  if (discount === null || !isInForce(discount, at)) return refuse('not_in_force');
  if (held !== undefined && other === undefined) return { applies: true };
  if (
    discount.maxSubscriptions !== null &&
    (await store.countLiveUses(tx, discountId)) >= discount.maxSubscriptions
  ) {
    return refuse('none_left');
  }
  if (other !== undefined) {
    await store.giveUsesBack(tx, [other.id], at);
    log.info(
      { enrollmentId, discountId: other.discountId, reason: 'repriced' },
      'A discount use was given back',
    );
  }
  if (limited) await store.insertUse(tx, { discountId, enrollmentId, takenAt: at });
  return { applies: true };
}

/** FR-814, the owner's to switch: whether a late payment's use is recorded past the discount's limit. */
export type LatePaymentUse = 'past_limit' | 'within_limit';
export const LATE_PAYMENT_USE: LatePaymentUse = 'past_limit';

/**
 * The use of an enrollment paid late at the discounted amount, after its own was given back (this
 * file's head). The caller holds the enrollment, which holds no live use.
 */
export async function recordLateUse(
  tx: Transaction,
  asked: { readonly enrollmentId: string; readonly discountId: string },
  dependencies: DiscountUseDependencies,
  rule: LatePaymentUse = LATE_PAYMENT_USE,
): Promise<void> {
  if (rule === 'within_limit') {
    await takeDiscountUse(tx, asked, dependencies);
    return;
  }
  const { log, store = discountUseStore } = dependencies;
  const { enrollmentId, discountId } = asked;
  if ((await store.discountById(tx, discountId))?.maxSubscriptions === null) return;
  await store.lockDiscounts(tx, [discountId]);
  const discount = await store.discountById(tx, discountId);
  if (discount?.maxSubscriptions == null) throw new Error(`Discount ${discountId} has no limit`);
  const at = await store.clock(tx);
  const taken = await store.countLiveUses(tx, discountId);
  await store.insertUse(tx, { discountId, enrollmentId, takenAt: at });
  const reason =
    taken >= discount.maxSubscriptions
      ? 'late_payment_past_limit'
      : isInForce(discount, at)
        ? null
        : 'late_payment_discount_stopped';
  if (reason !== null) {
    log.info({ enrollmentId, discountId, reason }, 'A late payment took a discount use');
  }
}

export interface GiveBackDependencies {
  /** Payments' entry; without one a use is kept (this file's head). */
  readonly paidAdditions?: PaidAdditions | undefined;
  readonly log?: { info: Log; warn?: Log };
  readonly store?: DiscountUseStore;
}

type Log = (fields: Readonly<Record<string, unknown>>, message: string) => void;

/**
 * Gives back the live uses of the ended enrollments, but for those a paid order has spent (this file's
 * head); the enrollments whose use was given back. The caller holds the enrollments.
 */
export async function giveBackDiscountUses(
  tx: Transaction,
  enrollmentIds: readonly string[],
  cause: string,
  { paidAdditions, log, store = discountUseStore }: GiveBackDependencies,
): Promise<readonly string[]> {
  if (enrollmentIds.length === 0) return [];
  const uses = await store.liveUsesOf(tx, enrollmentIds);
  if (uses.length === 0) return [];
  if (paidAdditions === undefined) {
    const fields = {
      enrollmentIds: uses.map((use) => use.enrollmentId),
      reason: 'payments_unread',
    };
    (log?.warn ?? log?.info)?.(fields, 'A discount use was kept: payments are not bound');
    return [];
  }
  const paid = await paidAdditions(
    tx,
    uses.map((use) => use.enrollmentId),
  );
  const unspent = uses.filter(({ enrollmentId }) => {
    const addition = paid.get(enrollmentId);
    return (
      addition === undefined ||
      (addition.assessment_piasters === 0 && addition.package_piasters === 0)
    );
  });
  if (unspent.length === 0) return [];
  await store.giveUsesBack(
    tx,
    unspent.map(({ id }) => id),
    await store.clock(tx),
  );
  for (const { enrollmentId, discountId } of unspent) {
    log?.info({ enrollmentId, discountId, reason: cause }, 'A discount use was given back');
  }
  return unspent.map(({ enrollmentId }) => enrollmentId);
}
