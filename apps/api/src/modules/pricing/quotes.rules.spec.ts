// 006:T060 (FR-807, FR-808, FR-811, FR-814; ADR 0031 D2, D5, D7): what is read off a frozen quote, on
// ADR 0031's worked numbers: $5 a session, a $3 fee, 40 sessions, 4 a month, at 50 EGP, 3.75 SAR and
// 0.307 KWD to the dollar.
import {
  type Currency,
  instalmentFeeOf,
  money,
  piasters,
  rateOfText,
  sumOf,
  usdCents,
} from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import { priceOf, type PriceTerms } from './price-terms.js';
import {
  additionOf,
  expectedShareOf,
  feeToward,
  isAsQuoted,
  monthAdditionOf,
  monthChargeOf,
  type Quote,
  restAdditionOf,
  restOf,
  totalWithin,
  worthOf,
} from './quotes.rules.js';

const EGP_RATE = rateOfText('50');
const RATES: Partial<Record<Currency, string>> = { EGP: '50', SAR: '3.75', KWD: '0.307' };

function quote(
  currency: Currency,
  stage: 'assessment' | 'offer',
  discounted: { percent: number; bearer: 'teacher_and_platform' | 'platform' } | null = null,
): Quote {
  const rate = rateOfText(RATES[currency] ?? '1');
  const terms: PriceTerms = {
    country: 'EG',
    currency,
    rate,
    egpRate: EGP_RATE,
    discount:
      discounted === null
        ? null
        : {
            discountId: 'd',
            countryCode: 'EG',
            explanation: null,
            maxSubscriptions: null,
            maxTopupPiasters: null,
            ...discounted,
          },
  };
  const unit_usd_cents = usdCents(stage === 'offer' ? 500 : 300);
  const count = stage === 'offer' ? 40 : 1;
  return {
    ...terms,
    ...priceOf(terms, { unit_usd_cents, count, ratePercent: 70 }),
    discount: discounted === null ? null : { discountId: 'd', ...discounted },
    enrollmentId: 'e',
    stage,
    unit_usd_cents,
    unitCount: count,
    instalmentFeeMonth:
      stage === 'assessment'
        ? money(currency, 0)
        : instalmentFeeOf({
            base_piasters: piasters(300),
            months: 10,
            factor: currency === 'EGP' ? 3 : 5,
            currency,
            rate,
            egpRate: EGP_RATE,
          }).month,
    frozenAt: new Date('2026-12-15T10:00:00Z'),
  };
}
const SHARED = { percent: 50, bearer: 'teacher_and_platform' } as const;
const PLATFORM = { percent: 50, bearer: 'platform' } as const;

describe('the months of a frozen offer', () => {
  it.each([
    ['EGP', SHARED, 492_500, 50_152, 50_132],
    ['SAR', null, 74_800, 7_600, 7_600],
    ['KWD', null, 63_000, 6_420, 6_220],
  ] as const)('%s: the rest, a month and the last', (currency, discount, rest, month, last) => {
    const offer = quote(currency, 'offer', discount);
    const fee = quote(currency, 'assessment', discount);
    expect(restOf(offer, fee)).toEqual(money(currency, rest));
    expect(monthChargeOf(offer, fee, 1, 1)).toEqual(money(currency, month));
    expect(monthChargeOf(offer, fee, 9, 1)).toEqual(money(currency, month));
    expect(monthChargeOf(offer, fee, 10, 1)).toEqual(money(currency, last));
  });

  it('a fee past the total leaves nothing, never less', () => {
    const fee = { ...quote('SAR', 'assessment'), total: money('SAR', 90_000) };
    expect(restOf(quote('SAR', 'offer'), fee)).toEqual(money('SAR', 0));
  });
});

describe('the teacher’s expected share', () => {
  it('is the rate of the price after a shared discount, less what the assessment paid', () => {
    const offer = quote('EGP', 'offer', SHARED);
    expect(expectedShareOf(offer, null, 70)).toBe(350_000);
    expect(expectedShareOf(offer, quote('EGP', 'assessment', SHARED), 70)).toBe(344_750);
  });

  it('is of the price before a discount the platform bears alone', () => {
    const fee = quote('EGP', 'assessment', PLATFORM);
    expect(expectedShareOf(quote('EGP', 'offer', PLATFORM), fee, 70)).toBe(689_500);
    expect(additionOf(fee, 70)).toBe(5_250);
    expect(additionOf(quote('EGP', 'assessment', SHARED), 70)).toBe(0);
  });

  it('is in pounds whatever the currency, 748.00 SAR being 9,973.33 EGP', () => {
    expect(expectedShareOf(quote('SAR', 'offer'), quote('SAR', 'assessment'), 70)).toBe(698_134);
  });
});

describe('the amount the student saw', () => {
  const now = quote('SAR', 'assessment');

  it('is compared in its currency when the app sent it', () => {
    const price_piasters = piasters(1);
    expect(isAsQuoted(now, { price: money('SAR', 1_200), price_piasters })).toBe(true);
    expect(isAsQuoted(now, { price: money('SAR', 1_100), price_piasters })).toBe(false);
    expect(isAsQuoted(now, { price: money('EGP', 1_200), price_piasters })).toBe(false);
  });

  it('is compared by its worth in pounds when it did not', () => {
    expect(worthOf(now)).toBe(16_000);
    expect(isAsQuoted(now, { price_piasters: piasters(16_000) })).toBe(true);
    expect(isAsQuoted(now, { price_piasters: piasters(16_001) })).toBe(false);
  });
});

// 006:T062 (FR-814; ADR 0031 D7): the ceiling is over the assessment and the rest, and the months'
// additions are parts of one figure.
describe('the platform’s addition on what is left of an offer (006:T062)', () => {
  const fee = quote('EGP', 'assessment', PLATFORM);
  /** 100 sessions, 25,000 EGP before the discount: more than the ceiling covers at 50 %. */
  const open: Quote = {
    ...quote('EGP', 'offer', PLATFORM),
    listTotal: money('EGP', 2_500_000),
    total: money('EGP', 1_250_000),
    unitCount: 100,
  };
  const added = (offer: Quote) =>
    Array.from({ length: Math.ceil(offer.unitCount / 4) }, (_, index) =>
      monthAdditionOf(offer, fee, { month: index + 1, weeklyTimes: 1 }, 70),
    );

  it('in full at 50 %: 52.50 on the assessment and 3,447.50 on the rest, the share’s own figures', () => {
    const offer = quote('EGP', 'offer', PLATFORM);
    expect(additionOf(fee, 70)).toBe(5_250);
    expect(restAdditionOf(offer, fee, 70)).toBe(344_750);
    expect(sumOf(added(offer))).toBe(344_750);
  });

  it('a ceiling of 7,000 with 52.50 added on the assessment lets the offer add 6,947.50, its months exactly that', () => {
    const left_piasters = piasters(694_750);
    const offer = { ...open, total: totalWithin(left_piasters, open, fee, 70) };
    expect(restAdditionOf(offer, fee, 70)).toBe(694_750);
    expect(sumOf(added(offer))).toBe(694_750);
  });

  it('adds nothing on a month of a discount both bear', () => {
    const shared = quote('EGP', 'offer', SHARED);
    expect(monthAdditionOf(shared, fee, { month: 1, weeklyTimes: 1 }, 70)).toBe(0);
  });
});

describe('the assessment’s fee as part of an offer (006:T080, SRS DEC-186)', () => {
  it('is what was paid, in the offer’s own currency, or nothing where none was', () => {
    const paid = quote('EGP', 'assessment');
    expect(feeToward(quote('EGP', 'offer'), paid)).toBe(paid);
    expect(feeToward(quote('EGP', 'offer'), null)).toBeNull();
  });

  it('paid in pounds, an offer in riyals takes its worth off: 150 EGP is 11.25, so 12 SAR', () => {
    const offer = quote('SAR', 'offer');
    const fee = feeToward(offer, quote('EGP', 'assessment'));
    expect(fee).toMatchObject({ currency: 'SAR', rate: offer.rate, total: money('SAR', 1_200) });
    // 760 less the 12, as one who paid the assessment in riyals.
    expect(restOf(offer, fee)).toEqual(money('SAR', 74_800));
  });
});
