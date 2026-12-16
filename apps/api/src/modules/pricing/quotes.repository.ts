// 006:T060 (ERD §7.1 `price_quotes`, §15 rule 118; FR-808; ADR 0031 D4): pricing's queries over its
// quotes, each on the caller's transaction. One row per enrollment and stage, written once; a renewal's
// alone is rewritten, for another country, under its enrollment's lock. Queries only: what is priced and
// what is taken are `quotes.service.ts`'.
import { type Currency, isCurrency, money, rateE8, type RateE8, usdCents } from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { QuoteStage } from './discounts.repository.js';
import type { Quote } from './quotes.rules.js';

type Client = Pick<Transaction, 'priceQuote' | 'exchangeRate'>;
type QuoteRow = NonNullable<Awaited<ReturnType<Client['priceQuote']['findUnique']>>>;

function currencyOf(value: string): Currency {
  if (!isCurrency(value)) throw new Error(`price_quotes holds an unsupported currency: ${value}`);
  return value;
}

/** The enrollment's quote of a stage; null for one priced before the country batch. */
export async function quoteOf(
  tx: Client,
  enrollmentId: string,
  stage: QuoteStage,
): Promise<Quote | null> {
  const row = await tx.priceQuote.findUnique({
    where: { enrollmentId_stage: { enrollmentId, stage } },
  });
  return row === null ? null : quoteOfRow(row);
}

/** 006:T062: of `enrollmentIds`, each one's offer as frozen; those without one absent. One query. */
export async function offerQuotesOf(
  tx: Client,
  enrollmentIds: readonly string[],
): Promise<ReadonlyMap<string, Quote>> {
  if (enrollmentIds.length === 0) return new Map();
  const rows = await tx.priceQuote.findMany({
    where: { enrollmentId: { in: [...enrollmentIds] }, stage: 'offer' },
  });
  return new Map(rows.map((row) => [row.enrollmentId, quoteOfRow(row)]));
}

function quoteOfRow(row: QuoteRow): Quote {
  const currency = currencyOf(row.currency);
  const { discountId, discountPercent: percent, discountBearer: bearer } = row;
  return {
    enrollmentId: row.enrollmentId,
    stage: row.stage,
    country: row.countryCode,
    currency,
    rate: rateE8(Number(row.rateE8)),
    egpRate: rateE8(Number(row.egpRateE8)),
    unit_usd_cents: usdCents(Number(row.unitUsdCents)),
    unitCount: row.unitCount,
    listUnit: money(currency, Number(row.listUnitMinor)),
    unit: money(currency, Number(row.unitMinor)),
    listTotal: money(currency, Number(row.listTotalMinor)),
    total: money(currency, Number(row.totalMinor)),
    // Set together or not at all (rule 118).
    discount:
      discountId === null || percent === null || bearer === null
        ? null
        : { discountId, percent, bearer },
    instalmentFeeMonth: money(currency, Number(row.instalmentFeeMonthMinor)),
    frozenAt: row.frozenAt,
  };
}

function columnsOf(quote: Quote) {
  return {
    countryCode: quote.country,
    currency: quote.currency,
    rateE8: BigInt(quote.rate),
    egpRateE8: BigInt(quote.egpRate),
    unitUsdCents: BigInt(quote.unit_usd_cents),
    unitCount: quote.unitCount,
    listUnitMinor: BigInt(quote.listUnit.amount_minor),
    unitMinor: BigInt(quote.unit.amount_minor),
    listTotalMinor: BigInt(quote.listTotal.amount_minor),
    totalMinor: BigInt(quote.total.amount_minor),
    discountId: quote.discount?.discountId ?? null,
    discountPercent: quote.discount?.percent ?? null,
    discountBearer: quote.discount?.bearer ?? null,
    instalmentFeeMonthMinor: BigInt(quote.instalmentFeeMonth.amount_minor),
    frozenAt: quote.frozenAt,
  };
}

/** Writes the stage's quote; a second one for the enrollment is refused by the unique key. */
export async function insertQuote(tx: Client, quote: Quote): Promise<void> {
  const { enrollmentId, stage } = quote;
  await tx.priceQuote.create({ data: { enrollmentId, stage, ...columnsOf(quote) } });
}

/** Rewrites a renewal's quote for another country. The caller holds its enrollment. */
export async function rewriteQuote(tx: Client, quote: Quote): Promise<void> {
  const { enrollmentId, stage } = quote;
  await tx.priceQuote.update({
    where: { enrollmentId_stage: { enrollmentId, stage } },
    data: columnsOf(quote),
    select: { id: true },
  });
}

/**
 * The rate a currency had at `at`: its last applied row fetched by then, and decided by then where an
 * administrator decided it; null with none.
 */
export async function rateAt(tx: Client, currency: Currency, at: Date): Promise<RateE8 | null> {
  const row = await tx.exchangeRate.findFirst({
    where: {
      currency,
      state: 'applied',
      fetchedAt: { lte: at },
      OR: [{ decidedAt: null }, { decidedAt: { lte: at } }],
    },
    orderBy: [{ fetchedAt: 'desc' }, { id: 'desc' }],
    select: { rateE8: true },
  });
  return row === null ? null : rateE8(Number(row.rateE8));
}
