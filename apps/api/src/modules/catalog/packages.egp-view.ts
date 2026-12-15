// 006:T058 (FR-804, SRS DEC-148; the country batch): packages and fees are priced in US dollars, while
// discovery, the checkout, the offer, the renewal and the next month's estimate still read EGP until
// 006:T059 to T061 give them the student's currency and the frozen quotes. This file is the one bridge
// between the two, and goes with the last of them: what a Student in Egypt pays, the dollars at the
// pound's rate in force up to the price step, less Egypt's discount, up again (ADR 0031 D2).
//
// REFUSED, NEVER GUESSED. With no rate for the pound (or none bound), and where the discount leaves
// nothing, the read is refused `CONFLICT` `rate_missing` or `price_unavailable`.
//
// The readers are functions booking binds by name (`teacherPackageOf`,
// `programmeAvailabilityOf`), with no constructor to take a port by, so the two processes bind the
// ports once here. It holds the ports alone: every rate is read at the call, none is kept.
import { discounted, listPrice, piasters, type Piasters, type UsdCents } from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { CountryDiscountsPort, RatesInForcePort } from '../pricing/index.js';
import {
  type FixedTerms,
  packageOf,
  type PackageRow,
  packageTermsOf,
  type ProgrammePriceRow,
  type ProgrammeTerms,
  type ProgrammeUsdPriceRow,
  type TermsColumns,
  usdPricesOf,
} from './packages.repository.js';

/** What the view reads by, bound by `main.ts`, `worker.ts` and the specs that read EGP prices. */
export interface EgpViewSources {
  /** The process's client, for the fee, which is read outside its caller's transaction. */
  readonly database: Transaction;
  readonly rates: RatesInForcePort;
  readonly discounts: Pick<CountryDiscountsPort, 'discountOf'>;
}

const EGYPT = 'EG';

let bound: EgpViewSources | undefined;

/** Binds the process's ports; `undefined` leaves every dollar price refused. */
export function bindEgpView(sources: EgpViewSources | undefined): void {
  bound = sources;
}

function refused(code: 'rate_missing' | 'price_unavailable'): never {
  throw new DomainError('CONFLICT', undefined, { details: [{ path: 'price', code }] });
}

/** What a Student in Egypt pays for a price in US cents, now. */
async function egpPriceIn(tx: Transaction): Promise<(amount_usd_cents: UsdCents) => Piasters> {
  if (bound === undefined) return refused('rate_missing');
  const { rates, discounts } = bound;
  const rate = (await rates.ratesInForce(tx, ['EGP'])).get('EGP');
  if (rate === undefined) return refused('rate_missing');
  const percent = (await discounts.discountOf(tx, EGYPT))?.percent ?? 0;
  return (amount_usd_cents) => {
    const { amount_minor } = discounted(listPrice(amount_usd_cents, 'EGP', rate), percent);
    return amount_minor === 0 ? refused('price_unavailable') : piasters(amount_minor);
  };
}

function egpPricesOf(
  prices: ProgrammeUsdPriceRow,
  egpPrice: (amount_usd_cents: UsdCents) => Piasters,
): ProgrammePriceRow {
  return {
    m30_piasters: egpPrice(prices.m30_usd_cents),
    m45_piasters: egpPrice(prices.m45_usd_cents),
    m60_piasters: egpPrice(prices.m60_usd_cents),
  };
}

/** A track's assessment fee in EGP, as `programmeAvailabilityOf` answers it. */
export async function egpFeeOf(assessment_usd_cents: UsdCents): Promise<Piasters> {
  if (bound === undefined) return refused('rate_missing');
  return (await egpPriceIn(bound.database))(assessment_usd_cents);
}

/** `packageOf` in EGP: the teacher's package of that id, null for another teacher's. */
export async function egpPackageOf(
  tx: Transaction,
  teacherUserId: string,
  packageId: string,
): Promise<PackageRow | null> {
  const row = await packageOf(tx, teacherUserId, packageId);
  if (row === null || !row.isProgramme) return row;
  const { usdPrices, oldPrices, ...rest } = row;
  const prices = usdPrices === null ? oldPrices : egpPricesOf(usdPrices, await egpPriceIn(tx));
  // The row's shape check (rule 121): one of the two is there.
  if (prices === null) throw new Error('packages: a programme package with no price');
  return { ...rest, prices, usdPrices };
}

type PricedColumns = TermsColumns & Parameters<typeof usdPricesOf>[0];

/**
 * `packageTermsOf` in EGP, for the rows of one read (discovery's); the rate is read once, and only
 * where one of them is in dollars.
 */
export async function egpTermsOver(
  tx: Transaction,
  rows: readonly PricedColumns[],
): Promise<(columns: PricedColumns) => FixedTerms | ProgrammeTerms> {
  const inDollars = rows.some((row) => row.isProgramme && usdPricesOf(row) !== null);
  if (!inDollars) return packageTermsOf;
  const egpPrice = await egpPriceIn(tx);
  return (columns) => {
    const usdPrices = columns.isProgramme ? usdPricesOf(columns) : null;
    if (usdPrices === null) return packageTermsOf(columns);
    return {
      track: columns.track,
      isProgramme: true,
      prices: egpPricesOf(usdPrices, egpPrice),
    };
  };
}
