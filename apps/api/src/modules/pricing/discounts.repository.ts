// 006:T057 of specs/006-programme (SRS DEC-150, DEC-153; FR-810, FR-814; ERD §7.1, §15 rules 115 to
// 118): pricing's queries over its `country_discounts` and `discount_uses`, and the counts of its
// `price_quotes` by discount, each on the caller's transaction. Queries only: the rules, the locks and
// what is logged are `discounts.service.ts`' and `discounts-admin.service.ts`'.
import type { DiscountBearer } from '@ijazah/contracts/admin';

import type { Transaction } from '../../platform/db/prisma.repository.js';

type Client = Pick<
  Transaction,
  'countryDiscount' | 'discountUse' | 'priceQuote' | 'pricingCountry'
>;

/** A discount's row, as its rules read it. */
export interface DiscountRow {
  readonly id: string;
  readonly countryCode: string;
  readonly percent: number;
  readonly bearer: DiscountBearer;
  readonly startsAt: Date;
  readonly endsAt: Date | null;
  readonly enabled: boolean;
  readonly explained: boolean;
  readonly explanationAr: string | null;
  readonly explanationEn: string | null;
  readonly maxSubscriptions: number | null;
  readonly maxTopupPiasters: bigint | null;
  readonly closedAt: Date | null;
}

/** Current, on, and inside its dates at `at`: the end's own instant is outside. */
const inForceAt = (at: Date) => ({
  closedAt: null,
  enabled: true,
  startsAt: { lte: at },
  OR: [{ endsAt: null }, { endsAt: { gt: at } }],
});

/** The country's discount in force at `at`: at most one is current (rule 116). */
export async function discountInForce(
  tx: Client,
  countryCode: string,
  at: Date,
): Promise<DiscountRow | null> {
  return tx.countryDiscount.findFirst({
    where: { countryCode, ...inForceAt(at) },
  });
}

/** Every discount in force at `at` that the teacher shares, of the countries on: one a country. */
export async function sharedInForce(tx: Client, at: Date): Promise<readonly DiscountRow[]> {
  return tx.countryDiscount.findMany({
    where: { bearer: 'teacher_and_platform', country: { enabled: true }, ...inForceAt(at) },
    orderBy: { countryCode: 'asc' },
  });
}

export async function discountById(tx: Client, id: string): Promise<DiscountRow | null> {
  return tx.countryDiscount.findUnique({ where: { id } });
}

/** A use not given back. */
export interface LiveUse {
  readonly id: string;
  readonly discountId: string;
  readonly enrollmentId: string;
}

/** The live uses of the enrollments, at most one each (rule 117). */
export async function liveUsesOf(
  tx: Client,
  enrollmentIds: readonly string[],
): Promise<readonly LiveUse[]> {
  return tx.discountUse.findMany({
    where: { enrollmentId: { in: [...enrollmentIds] }, givenBackAt: null },
    orderBy: { id: 'asc' },
    select: { id: true, discountId: true, enrollmentId: true },
  });
}

/** How many uses of the discount stand: decided on only with its row locked. */
export async function countLiveUses(tx: Client, discountId: string): Promise<number> {
  return tx.discountUse.count({ where: { discountId, givenBackAt: null } });
}

export async function insertUse(
  tx: Client,
  use: { readonly discountId: string; readonly enrollmentId: string; readonly takenAt: Date },
): Promise<void> {
  await tx.discountUse.create({ data: use });
}

/** Gives the uses back at `at`, each once: one given back already keeps its instant. */
export async function giveUsesBack(tx: Client, ids: readonly string[], at: Date): Promise<void> {
  await tx.discountUse.updateMany({
    where: { id: { in: [...ids] }, givenBackAt: null },
    data: { givenBackAt: at },
  });
}

export async function countryIsSupported(tx: Client, code: string): Promise<boolean> {
  const row = await tx.pricingCountry.findUnique({ where: { code }, select: { code: true } });
  return row !== null;
}

/** What opens a discount. */
export interface NewDiscount {
  readonly countryCode: string;
  readonly percent: number;
  readonly bearer: DiscountBearer;
  readonly startsAt: Date;
  readonly endsAt: Date | null;
  readonly enabled: boolean;
  readonly explained: boolean;
  readonly explanationAr: string | null;
  readonly explanationEn: string | null;
  readonly maxSubscriptions: number | null;
  readonly maxTopupPiasters: bigint | null;
  readonly createdByAdminId: string;
  readonly createdAt: Date;
}

/**
 * Opens a discount and answers its id, or null where the country has a current one: rule 116's partial
 * unique decides it (`ON CONFLICT DO NOTHING`, which waits for an insert beside it), so of two
 * administrators at once one is answered null and the transaction stays usable.
 */
export async function insertDiscount(tx: Client, discount: NewDiscount): Promise<string | null> {
  const rows = await tx.countryDiscount.createManyAndReturn({
    data: [discount],
    skipDuplicates: true,
    select: { id: true },
  });
  return rows[0]?.id ?? null;
}

/** Closes the discount while it is current; whether it closed. */
export async function closeDiscount(
  tx: Client,
  id: string,
  by: { readonly adminId: string; readonly at: Date },
): Promise<boolean> {
  const { count } = await tx.countryDiscount.updateMany({
    where: { id, closedAt: null },
    data: { closedAt: by.at, closedByAdminId: by.adminId },
  });
  return count === 1;
}

/** Turns the current discount on or off; whether it moved. */
export async function switchDiscount(tx: Client, id: string, enabled: boolean): Promise<boolean> {
  const { count } = await tx.countryDiscount.updateMany({
    where: { id, closedAt: null, enabled: !enabled },
    data: { enabled },
  });
  return count === 1;
}

/** A discount with who made and who closed it. */
export interface ListedDiscount extends DiscountRow {
  readonly createdAt: Date;
  readonly createdBy: { readonly adminId: string; readonly displayName: string } | null;
  readonly closedBy: { readonly adminId: string; readonly displayName: string } | null;
}

/** Newest first by the time-ordered id, after `cursor`; `take` rows at most. */
export async function discountsPage(
  tx: Client,
  where: { readonly id?: string; readonly countryCode?: string; readonly cursor?: string },
  take: number,
): Promise<readonly ListedDiscount[]> {
  const rows = await tx.countryDiscount.findMany({
    where: {
      ...(where.countryCode === undefined ? {} : { countryCode: where.countryCode }),
      id: {
        ...(where.id === undefined ? {} : { equals: where.id }),
        ...(where.cursor === undefined ? {} : { lt: where.cursor }),
      },
    },
    orderBy: { id: 'desc' },
    take,
    include: {
      createdByAdmin: { select: { id: true, displayName: true } },
      closedByAdmin: { select: { id: true, displayName: true } },
    },
  });
  const named = (person: { readonly id: string; readonly displayName: string } | null) =>
    person === null ? null : { adminId: person.id, displayName: person.displayName };
  return rows.map(({ createdByAdmin, closedByAdmin, ...row }) => ({
    ...row,
    createdBy: named(createdByAdmin),
    closedBy: named(closedByAdmin),
  }));
}

/** The live uses of each discount; one with none is absent. */
export async function liveUsesByDiscount(
  tx: Client,
  discountIds: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  const rows = await tx.discountUse.groupBy({
    by: ['discountId'],
    where: { discountId: { in: [...discountIds] }, givenBackAt: null },
    _count: { _all: true },
  });
  return new Map(rows.map((row) => [row.discountId, row._count._all]));
}

/** ERD `price_quote_stage`. */
export type QuoteStage = 'assessment' | 'offer';

/** How many quotes of each stage name each discount. */
export async function quotesByDiscount(
  tx: Client,
  discountIds: readonly string[],
): Promise<
  readonly { readonly discountId: string; readonly stage: QuoteStage; readonly count: number }[]
> {
  const rows = await tx.priceQuote.groupBy({
    by: ['discountId', 'stage'],
    where: { discountId: { in: [...discountIds] } },
    _count: { _all: true },
  });
  return rows.flatMap(({ discountId, stage, _count }) =>
    discountId === null ? [] : [{ discountId, stage, count: _count._all }],
  );
}

/** A quote naming a discount: which enrollment, at which stage. */
export interface DiscountedQuote {
  readonly id: string;
  readonly discountId: string;
  readonly enrollmentId: string;
  readonly stage: QuoteStage;
}

/** A part of the quotes naming the discounts, in id order after `after`; `take` rows at most. */
export async function discountedQuotes(
  tx: Client,
  discountIds: readonly string[],
  after: string | undefined,
  take: number,
): Promise<readonly DiscountedQuote[]> {
  const rows = await tx.priceQuote.findMany({
    where: {
      discountId: { in: [...discountIds] },
      ...(after === undefined ? {} : { id: { gt: after } }),
    },
    orderBy: { id: 'asc' },
    take,
    select: { id: true, discountId: true, enrollmentId: true, stage: true },
  });
  return rows.flatMap(({ discountId, ...row }) =>
    discountId === null ? [] : [{ ...row, discountId }],
  );
}
