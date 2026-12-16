// 006:T007 (FR-705; R-506, R-507; K-5): payments' entry answers `packages/money`'s amounts of an
// offer, unchanged. The DEC-94 example: 40 sessions at 250 EGP a session, 10,000 EGP in 10 months.
import {
  type Currency,
  money,
  piasters,
  programmeOfferAmounts,
  rateOfText,
  toPlainNumber,
  usdCents,
} from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Quote } from '../pricing/index.js';
import { programmeOfferAmountsOf } from './index.js';
import {
  orderAmountsOf,
  poundsOrder,
  type QuotedOffer,
  quotedMonth,
  quotedRest,
  sameOrderAmount,
} from './programme-amounts.js';

describe('programmeOfferAmountsOf (006:T007, K-5)', () => {
  it('answers the count × the price for the length, the price, and the months (DEC-94)', () => {
    const amounts = programmeOfferAmountsOf(piasters(25_000), 40);
    expect(toPlainNumber(amounts.total_piasters)).toBe(1_000_000);
    expect(toPlainNumber(amounts.sessionPrice_piasters)).toBe(25_000);
    expect(amounts.monthCount).toBe(10);
  });

  it('answers exactly what packages/money answers, the remainder month included', () => {
    for (const count of [1, 3, 4, 5, 42, 200]) {
      expect(programmeOfferAmountsOf(piasters(30_001), count)).toEqual(
        programmeOfferAmounts(piasters(30_001), count),
      );
    }
  });
});

// 006:T061 (FR-807, FR-811, FR-812; ADR 0031's worked numbers): what each order charges off the quotes.
describe('an order off the frozen quotes (006:T061)', () => {
  const quote = (total: ReturnType<typeof money>, unitCount: number, monthFee: number): Quote => ({
    country: 'SA',
    currency: total.currency,
    rate: rateOfText('1'),
    egpRate: rateOfText('50'),
    discount: null,
    listUnit: total,
    unit: total,
    listTotal: total,
    total,
    enrollmentId: 'e',
    stage: unitCount === 1 ? 'assessment' : 'offer',
    unit_usd_cents: usdCents(500),
    unitCount,
    instalmentFeeMonth: money(total.currency, monthFee),
    frozenAt: new Date('2026-12-16T10:00:00Z'),
  });
  const quoted = (currency: Currency, total: number, paid: number, fee: number): QuotedOffer => ({
    offer: quote(money(currency, total), 40, fee),
    paid: paid === 0 ? null : quote(money(currency, paid), 1, 0),
  });
  const monthsOf = (price: QuotedOffer) =>
    Array.from({ length: 10 }, (_, index) => quotedMonth(price, index + 1, 1));

  it.each([
    // 5,000 less 75, and 9 in each month: 5,090 less the 75 in all.
    ['Egypt', quoted('EGP', 500_000, 7_500, 900), 50_152, 50_132],
    ['Saudi Arabia', quoted('SAR', 75_000, 200, 120), 7_600, 7_600],
    ['Kuwait', quoted('KWD', 64_000, 1_000, 100), 6_420, 6_220],
  ])('%s: nine months alike, and the last its remainder', (_country, price, month, last) => {
    const months = monthsOf(price);
    expect(months.map((order) => order?.charged.amount_minor)).toEqual([
      ...Array<number>(9).fill(month),
      last,
    ]);
    const { instalmentFeeMonth } = price.offer;
    expect(months.every((order) => order?.instalmentFee === instalmentFeeMonth)).toBe(true);
  });

  it('in full charges the rest, and no instalment fee', () => {
    const price = quoted('SAR', 75_000, 200, 120);
    expect(quotedRest(price)).toEqual({
      charged: money('SAR', 74_800),
      instalmentFee: money('SAR', 0),
    });
  });

  it('a rest of 0 is an order in full of 0, and has no months', () => {
    const price = quoted('SAR', 0, 0, 0);
    expect(quotedRest(price).charged).toEqual(money('SAR', 0));
    expect(quotedMonth(price, 1, 1)).toBeNull();
  });

  it('the split leaves the instalment fee out, and pounds are not guessed in another currency', () => {
    const [first] = monthsOf(quoted('SAR', 75_000, 200, 120));
    if (first == null) throw new Error('no month');
    expect(orderAmountsOf(first, 70)).toEqual({
      currency: 'SAR',
      charged_minor: 7_600,
      instalmentFee_minor: 120,
      teacherShare_minor: 5_236,
      gross_piasters: null,
      teacherShare_piasters: null,
      teacherTopup_piasters: 0,
    });
    expect(orderAmountsOf(poundsOrder(piasters(95_000)), 70)).toEqual({
      currency: 'EGP',
      charged_minor: 95_000,
      instalmentFee_minor: 0,
      teacherShare_minor: 66_500,
      gross_piasters: 95_000,
      teacherShare_piasters: 66_500,
      teacherTopup_piasters: 0,
    });
  });

  // 006:T062 (FR-814): at 50 % the platform bears alone, the student pays 4,925 and the same is added.
  it('carries the platform’s addition on the rest, and only where it bears the discount alone', () => {
    const halved = (
      listTotal: number,
      total: number,
      unitCount: number,
      bearer: 'platform' | 'teacher_and_platform',
    ): Quote => ({
      ...quote(money('EGP', total), unitCount, 0),
      rate: rateOfText('50'),
      listTotal: money('EGP', listTotal),
      discount: { discountId: 'd', percent: 50, bearer },
    });
    const addedOn = (bearer: 'platform' | 'teacher_and_platform') =>
      orderAmountsOf(
        quotedRest({
          offer: halved(1_000_000, 500_000, 40, bearer),
          paid: halved(15_000, 7_500, 1, bearer),
        }),
        70,
      );
    expect(addedOn('platform')).toMatchObject({
      teacherShare_piasters: 344_750,
      teacherTopup_piasters: 344_750,
    });
    expect(addedOn('teacher_and_platform').teacherTopup_piasters).toBe(0);
  });

  it('two orders are one amount only where the currency, the charge and the fee in it agree', () => {
    const order = { charged: money('SAR', 7_600), instalmentFee: money('SAR', 120) };
    expect(sameOrderAmount(order, { ...order })).toBe(true);
    for (const other of [
      { ...order, charged: money('SAR', 7_601) },
      { ...order, charged: money('EGP', 7_600) },
      { ...order, instalmentFee: money('SAR', 0) },
    ]) {
      expect(sameOrderAmount(order, other)).toBe(false);
    }
  });
});
