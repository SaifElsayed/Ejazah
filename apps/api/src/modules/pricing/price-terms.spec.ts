// 006:T059 and T060 (FR-807; ADR 0031 D2, D7): ADR 0031's worked prices, at 50 EGP, 3.75 SAR and 0.307
// KWD to the dollar.
import { type Currency, money, piasters, type RateE8, rateOfText, usdCents } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import { createPriceTerms, priceOf, type PriceTerms } from './price-terms.js';
import type { CountryDiscountInForce } from './pricing.ports.js';

const RATES: ReadonlyMap<Currency, RateE8> = new Map<Currency, RateE8>([
  ['EGP', rateOfText('50')],
  ['SAR', rateOfText('3.75')],
  ['KWD', rateOfText('0.307')],
]);
const TX = {} as never;

function discount(over: Partial<CountryDiscountInForce> = {}): CountryDiscountInForce {
  return {
    discountId: 'd1',
    countryCode: 'EG',
    percent: 50,
    bearer: 'teacher_and_platform',
    explanation: null,
    maxSubscriptions: null,
    maxTopupPiasters: null,
    ...over,
  };
}
const byPlatform = (ceiling: bigint) =>
  discount({ bearer: 'platform', maxSubscriptions: 2, maxTopupPiasters: ceiling });

function terms(currency: Currency, inForce: CountryDiscountInForce | null = null): PriceTerms {
  const rate = RATES.get(currency);
  const egpRate = RATES.get('EGP');
  if (rate === undefined || egpRate === undefined) throw new Error('no rate');
  return { country: 'XX', currency, rate, egpRate, discount: inForce };
}

const FIVE = { unit_usd_cents: usdCents(500), count: 40, ratePercent: 70 };

describe('the price of forty sessions at $5 (FR-807)', () => {
  it.each([
    ['Egypt at 50 %', terms('EGP', discount()), 25_000, 12_500, 1_000_000, 500_000],
    ['Saudi Arabia', terms('SAR'), 1_900, 1_900, 76_000, 76_000],
    ['Kuwait', terms('KWD'), 1_600, 1_600, 64_000, 64_000],
  ] as const)('%s', (_, of, listUnit, unit, listTotal, total) => {
    const { currency } = of;
    expect(priceOf(of, FIVE)).toEqual({
      listUnit: money(currency, listUnit),
      unit: money(currency, unit),
      listTotal: money(currency, listTotal),
      total: money(currency, total),
    });
  });
});

describe('a discount the platform bears alone (DEC-153)', () => {
  // 50 % of 10,000 EGP is 5,000, and 70 % of it, 3,500 EGP, is what the platform adds.
  it('is whole while its addition is within the ceiling', () => {
    expect(priceOf(terms('EGP', byPlatform(350_000n)), FIVE).total).toEqual(money('EGP', 500_000));
  });

  it('stops at the ceiling, the assessment’s addition counted', () => {
    const capped = { ...FIVE, added_piasters: piasters(70_000) };
    // 2,800 EGP left to add is a discount of 4,000.
    expect(priceOf(terms('EGP', byPlatform(350_000n)), capped).total).toEqual(
      money('EGP', 600_000),
    );
  });

  it('is nothing once the ceiling is spent', () => {
    const spent = { ...FIVE, added_piasters: piasters(400_000) };
    const { total, listTotal } = priceOf(terms('EGP', byPlatform(350_000n)), spent);
    expect(total).toEqual(listTotal);
  });
});

describe('the day’s terms', () => {
  const world = (inForce: CountryDiscountInForce | null, taken = 0, rates = RATES) =>
    createPriceTerms({
      rates: {
        ratesInForce: async (_tx, asked) =>
          new Map([...rates].filter(([currency]) => asked.includes(currency))),
      },
      discounts: { discountOf: async () => inForce },
      usesTaken: async () => taken,
    });

  it('are the two rates and the country’s discount', async () => {
    const inForce = discount();
    await expect(world(inForce).termsOf(TX, { country: 'EG', currency: 'EGP' })).resolves.toEqual({
      ...terms('EGP', inForce),
      country: 'EG',
    });
  });

  it.each([
    [1, byPlatform(1n)],
    [2, null],
  ])('with %i of 2 uses taken', async (taken, expected) => {
    const found = await world(byPlatform(1n), taken).termsOf(TX, {
      country: 'EG',
      currency: 'EGP',
    });
    expect(found?.discount).toEqual(expected);
  });

  it.each(['SAR', 'EGP'] as const)('are none while %s has no rate', async (missing) => {
    const rates = new Map([...RATES].filter(([currency]) => currency !== missing));
    await expect(
      world(null, 0, rates).termsOf(TX, { country: 'SA', currency: 'SAR' }),
    ).resolves.toBeNull();
  });
});
