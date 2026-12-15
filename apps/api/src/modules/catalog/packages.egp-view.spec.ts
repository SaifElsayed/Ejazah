// 006:T058 (FR-804): a dollar price read in EGP by what 006:T059 to T061 have not moved yet. ADR
// 0031's worked numbers: $5 at 50 is 250 EGP, 125 after Egypt's 50 %; a $3 fee is 150 and 75.
import { money, piasters, rateOfText, usdCents } from '@ijazah/money';
import { afterEach, describe, expect, it } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { bindEgpView, egpFeeOf, egpPackageOf, egpTermsOver } from './packages.egp-view.js';
import { bindStandInEgpView, discountStandIn, pricingStandIn } from './pricing.fixtures.js';

const TEACHER = '0199d0a0-0000-7000-8000-0000000000d1';
const PACKAGE = '0199d0a0-0000-7000-8000-0000000000a1';
const NO_USD = { price30UsdCents: null, price45UsdCents: null, price60UsdCents: null };
const NO_EGP = { price30Piasters: null, price45Piasters: null, price60Piasters: null };
const COLUMNS = {
  track: 'recitation',
  isProgramme: true,
  sessionCount: null,
  sessionDurationMinutes: null,
  pricePiasters: null,
  ...NO_EGP,
  price30UsdCents: 400n,
  price45UsdCents: 500n,
  price60UsdCents: 600n,
} as const;
const OLD = {
  ...COLUMNS,
  ...NO_USD,
  price30Piasters: 15_000n,
  price45Piasters: 20_000n,
  price60Piasters: 25_000n,
} as const;
const egp = (m30: number, m45: number, m60: number) => ({
  m30_piasters: piasters(m30),
  m45_piasters: piasters(m45),
  m60_piasters: piasters(m60),
});

function txOf(columns: typeof COLUMNS | typeof OLD): Transaction {
  const row = { id: PACKAGE, subject: {}, isActive: true, credential: null, ...columns };
  return { package: { findMany: async () => [row] } } as unknown as Transaction;
}
async function causeOf(call: Promise<unknown>): Promise<unknown> {
  const thrown: unknown = await call.then(
    (value) => value,
    (error: unknown) => error,
  );
  return thrown instanceof DomainError ? [thrown.code, thrown.details?.[0]?.code] : thrown;
}

afterEach(() => bindEgpView(undefined));

describe('a dollar price as a Student in Egypt pays it', () => {
  it('is the dollars at the pound’s rate, up to the whole pound', async () => {
    bindStandInEgpView(pricingStandIn({ rates: new Map([['EGP', rateOfText('49.3')]]) }));
    // 197.20, 246.50 and 295.80.
    const read = await egpPackageOf(txOf(COLUMNS), TEACHER, PACKAGE);
    expect(read).toMatchObject({ isProgramme: true, prices: egp(19_800, 24_700, 29_600) });
    // 006:T060 (rule d): the dollars stay beside their pounds: an offer's quote is priced from them.
    expect(read).toHaveProperty('usdPrices');
  });

  it.each(['teacher_and_platform', 'platform'] as const)(
    'is less Egypt’s discount, borne by %s, and no other country’s',
    async (bearer) => {
      bindStandInEgpView(
        pricingStandIn({
          discounts: [discountStandIn('SA', 80), discountStandIn('EG', 50, bearer)],
        }),
      );
      await expect(egpPackageOf(txOf(COLUMNS), TEACHER, PACKAGE)).resolves.toMatchObject({
        prices: egp(10_000, 12_500, 15_000),
      });
      await expect(egpFeeOf(usdCents(300))).resolves.toBe(money('EGP', 7_500).amount_minor);
    },
  );

  it('is read for many rows at once, one of before as it was typed', async () => {
    bindStandInEgpView();
    const termsOf = await egpTermsOver({} as Transaction, [COLUMNS, OLD]);
    expect(termsOf(COLUMNS)).toEqual({
      track: 'recitation',
      isProgramme: true,
      prices: egp(20_000, 25_000, 30_000),
    });
    expect(termsOf(OLD)).toMatchObject({ prices: egp(15_000, 20_000, 25_000) });
  });

  it('is never guessed: refused with no rate bound, with none in force, and where nothing is left', async () => {
    const reads = () => [
      egpPackageOf(txOf(COLUMNS), TEACHER, PACKAGE),
      egpTermsOver({} as Transaction, [COLUMNS]).then((termsOf) => termsOf(COLUMNS)),
      egpFeeOf(usdCents(300)),
    ];
    const missing = ['CONFLICT', 'rate_missing'];
    expect(await Promise.all(reads().map(causeOf))).toEqual([missing, missing, missing]);
    bindStandInEgpView(pricingStandIn({ rates: new Map() }));
    expect(await Promise.all(reads().map(causeOf))).toEqual([missing, missing, missing]);
    bindStandInEgpView(pricingStandIn({ discounts: [discountStandIn('EG', 100)] }));
    const nothing = ['CONFLICT', 'price_unavailable'];
    expect(await Promise.all(reads().map(causeOf))).toEqual([nothing, nothing, nothing]);
  });

  it('asks no rate for a package of before', async () => {
    await expect(egpPackageOf(txOf(OLD), TEACHER, PACKAGE)).resolves.toMatchObject({
      prices: egp(15_000, 20_000, 25_000),
    });
  });
});
