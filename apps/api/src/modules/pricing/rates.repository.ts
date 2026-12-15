// 006:T055 (ERD §7.1 `exchange_rates`; FR-809; ADR 0031 D8): the rates' rows. A row is never changed
// but for its state and its decision, the columns the application role may write.
//
// «THE RATE IN FORCE» of a currency is its latest `applied` row, by `fetched_at` then `id`.
// `fetched_at` is written from the database's clock at the millisecond a `Date` holds.
//
// A read finds each currency's latest instant, then the rows of those instants: two statements for any
// number of currencies, over one short row a currency a day.
import { type Currency, isCurrency, rateE8, type RateE8 } from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockSettings } from '../../platform/db/row-lock.js';

export type RateSource = 'provider' | 'admin';
export type RateState = 'applied' | 'waiting' | 'recorded' | 'refused';

export interface RateRow {
  readonly id: string;
  readonly currency: Currency;
  readonly rate: RateE8;
  readonly source: RateSource;
  readonly state: RateState;
  readonly sourceDate: Date | null;
  readonly fetchedAt: Date;
  readonly decision: {
    readonly adminId: string;
    readonly adminName: string;
    readonly at: Date;
    readonly reason: string;
  } | null;
}

/** Who decided a rate, when and why. */
export interface RateDecision {
  readonly adminId: string;
  readonly at: Date;
  readonly reason: string;
}

export interface NewRate {
  readonly currency: Currency;
  readonly rate: RateE8;
  readonly source: RateSource;
  readonly state: RateState;
  readonly sourceDate: Date | null;
  readonly fetchedAt: Date;
  readonly decision: RateDecision | null;
}

/** A currency's two rows that decide everything: the one in force, and the source's last. */
export interface CurrencyRates {
  readonly currency: Currency;
  readonly inForce: RateRow | null;
  readonly fromSource: RateRow | null;
}

function currencyOf(value: string): Currency {
  if (!isCurrency(value)) throw new Error(`exchange_rates holds an unsupported currency: ${value}`);
  return value;
}

function decisionColumns(decision: RateDecision | null) {
  return {
    decidedByAdminId: decision?.adminId ?? null,
    decidedAt: decision?.at ?? null,
    reason: decision?.reason ?? null,
  };
}

/** Which rows a «latest» is taken among. */
type Among = { readonly state: 'applied' } | { readonly source: 'provider' };

/** Each currency's latest row among those; a currency with none is absent. */
async function latestOf(
  tx: Transaction,
  currencies: readonly Currency[],
  among: Among,
): Promise<ReadonlyMap<Currency, RateRow>> {
  const latest = await tx.exchangeRate.groupBy({
    by: ['currency'],
    where: { ...among, currency: { in: [...currencies] } },
    _max: { fetchedAt: true },
  });
  const at = latest.flatMap(({ currency, _max: { fetchedAt } }) =>
    fetchedAt === null ? [] : [{ currency, fetchedAt }],
  );
  if (at.length === 0) return new Map();
  // Bounded by the supported currencies: one instant each.
  const rows = await tx.exchangeRate.findMany({
    where: { ...among, OR: at },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      currency: true,
      rateE8: true,
      source: true,
      state: true,
      sourceDate: true,
      fetchedAt: true,
      decidedByAdminId: true,
      decidedAt: true,
      reason: true,
      decidedByAdmin: { select: { displayName: true } },
    },
  });
  // Two rows of one instant: the later id is set last, and stands.
  return new Map(
    rows.map((row) => [
      currencyOf(row.currency),
      {
        id: row.id,
        currency: currencyOf(row.currency),
        rate: rateE8(Number(row.rateE8)),
        source: row.source,
        state: row.state,
        sourceDate: row.sourceDate,
        fetchedAt: row.fetchedAt,
        decision:
          row.decidedByAdminId === null || row.decidedAt === null || row.reason === null
            ? null
            : {
                adminId: row.decidedByAdminId,
                adminName: row.decidedByAdmin?.displayName ?? '',
                at: row.decidedAt,
                reason: row.reason,
              },
      },
    ]),
  );
}

/** Each of `currencies` with its rate in force and the source's last rate, in the order asked. */
export async function currencyRatesOf(
  tx: Transaction,
  currencies: readonly Currency[],
): Promise<readonly CurrencyRates[]> {
  const inForce = await latestOf(tx, currencies, { state: 'applied' });
  const fromSource = await latestOf(tx, currencies, { source: 'provider' });
  return currencies.map((currency) => ({
    currency,
    inForce: inForce.get(currency) ?? null,
    fromSource: fromSource.get(currency) ?? null,
  }));
}

/** The rates in force of `currencies`; one with none is absent. */
export async function ratesInForceOf(
  tx: Transaction,
  currencies: readonly Currency[],
): Promise<ReadonlyMap<Currency, RateE8>> {
  const rows = await latestOf(tx, currencies, { state: 'applied' });
  return new Map([...rows].map(([currency, { rate }]) => [currency, rate]));
}

/** The id of the source's newest rate of `currency` no administrator refused; null with none. */
export async function lastSourceRateNotRefused(
  tx: Transaction,
  currency: Currency,
): Promise<string | null> {
  const found = await tx.exchangeRate.findFirst({
    where: { currency, source: 'provider', state: { not: 'refused' } },
    orderBy: [{ fetchedAt: 'desc' }, { id: 'desc' }],
    select: { id: true },
  });
  return found?.id ?? null;
}

/** The currency of rate `id`; null when there is none. */
export async function currencyOfRate(tx: Transaction, id: string): Promise<Currency | null> {
  const row = await tx.exchangeRate.findUnique({ where: { id }, select: { currency: true } });
  return row === null ? null : currencyOf(row.currency);
}

export async function insertRates(tx: Transaction, rates: readonly NewRate[]): Promise<void> {
  if (rates.length === 0) return;
  await tx.exchangeRate.createMany({
    data: rates.map(({ currency, rate, source, state, sourceDate, fetchedAt, decision }) => ({
      currency,
      rateE8: BigInt(rate),
      source,
      state,
      sourceDate,
      fetchedAt,
      ...decisionColumns(decision),
    })),
  });
}

/** Decides rate `id`: its state, and who, when and why. */
export async function decideRate(
  tx: Transaction,
  id: string,
  state: RateState,
  decision: RateDecision,
): Promise<void> {
  await tx.exchangeRate.update({
    where: { id },
    data: { state, ...decisionColumns(decision) },
    select: { id: true },
  });
}

/** Takes every hand-set rate of `currency` out of force; each keeps who typed it, when and why. */
export async function retireHandSet(tx: Transaction, currency: Currency): Promise<void> {
  await tx.exchangeRate.updateMany({
    where: { currency, source: 'admin', state: 'applied' },
    data: { state: 'recorded' },
  });
}

/**
 * Takes the rates' turn until the transaction ends: every writer of `exchange_rates` holds the row of
 * the setting its decision reads, FOR UPDATE, so a fetch and an administrator's act never interleave.
 */
export function lockRates(tx: Transaction): Promise<void> {
  return lockSettings(tx, ['exchange_rate_jump_percent']);
}
