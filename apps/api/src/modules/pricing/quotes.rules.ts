// 006:T060 (SRS DEC-149; FR-807, FR-808, FR-811, FR-814; ADR 0031 D4 to D7): what is read off a frozen
// quote, `packages/money`'s arithmetic alone. Nothing here reads a rate, a setting or a discount: a
// later change of any of them reaches no amount below.
import {
  addMoney,
  type Currency,
  money,
  type Money,
  moneyMonthAmount,
  piasters,
  type Piasters,
  piastersOfMoney,
  platformAddition,
  type RateE8,
  shareOfReceived,
  subtractMoney,
  type UsdCents,
} from '@ijazah/money';

import type { QuoteStage } from './discounts.repository.js';
import type { PriceNow } from './price-terms.js';

/** The amounts a price is made of, with the rates that value them in pounds. */
export interface PricedAmounts extends PriceNow {
  readonly country: string;
  readonly currency: Currency;
  readonly rate: RateE8;
  readonly egpRate: RateE8;
  readonly discount: {
    readonly discountId: string;
    readonly percent: number;
    readonly bearer: 'teacher_and_platform' | 'platform';
  } | null;
}

/** A `price_quotes` row. */
export interface Quote extends PricedAmounts {
  readonly enrollmentId: string;
  readonly stage: QuoteStage;
  readonly unit_usd_cents: UsdCents;
  readonly unitCount: number;
  /** One month's part of the instalment fee; 0 on recitation, in full, or a total of 0. */
  readonly instalmentFeeMonth: Money;
  readonly frozenAt: Date;
}

/** The total's worth in pounds at its own rates, as the `_piasters` fields carry it. */
export function worthOf({ total, rate, egpRate }: PricedAmounts): Piasters {
  return piastersOfMoney(total, rate, egpRate);
}

function less(from: Money, part: Money): Money {
  return part.amount_minor >= from.amount_minor
    ? money(from.currency, 0)
    : subtractMoney(from, part);
}

/** The offer's total less the assessment's fee as paid, where one was paid; never below nothing. */
export function restOf(offer: PricedAmounts, paid: PricedAmounts | null): Money {
  return paid === null ? offer.total : less(offer.total, paid.total);
}

/** A month's charge (FR-807, FR-811): its part of the rest, and the instalment fee's frozen part. */
export function monthChargeOf(
  offer: Quote,
  paid: PricedAmounts | null,
  month: number,
  weeklyTimes: number,
): Money {
  return addMoney(
    moneyMonthAmount(restOf(offer, paid), offer.unitCount, month, weeklyTimes),
    offer.instalmentFeeMonth,
  );
}

/** What the platform adds of its own under a discount it bears alone (FR-814); nothing otherwise. */
export function additionOf(priced: PricedAmounts, ratePercent: number): Piasters {
  if (priced.discount?.bearer !== 'platform') return piasters(0);
  return platformAddition(priced.listTotal, priced.total, ratePercent, priced.rate, priced.egpRate);
}

/**
 * The teacher's expected share in pounds (FR-808): the rate of the price valued at the quote's rates,
 * less what the assessment paid, with the platform's addition. An estimate: the share itself is of what
 * the payment brings (FR-812).
 */
export function expectedShareOf(
  offer: PricedAmounts,
  paid: PricedAmounts | null,
  ratePercent: number,
): Piasters {
  const rest = restOf(offer, paid);
  const listTotal = paid === null ? offer.listTotal : less(offer.listTotal, paid.listTotal);
  const ofPayment_piasters = shareOfReceived(
    piastersOfMoney(rest, offer.rate, offer.egpRate),
    rest,
    money(rest.currency, 0),
    ratePercent,
  );
  const added_piasters = additionOf(
    // The assessment's own price before its discount can pass the rest's only where nothing is left.
    {
      ...offer,
      listTotal: listTotal.amount_minor < rest.amount_minor ? rest : listTotal,
      total: rest,
    },
    ratePercent,
  );
  return piasters(Number(BigInt(ofPayment_piasters) + BigInt(added_piasters)));
}

/** Whether an amount is the one the student saw: in their currency, or in pounds from an older app. */
export function isAsQuoted(
  priced: PricedAmounts,
  seen: { readonly price?: Money | undefined; readonly price_piasters: Piasters },
): boolean {
  if (seen.price === undefined) return worthOf(priced) === seen.price_piasters;
  return (
    seen.price.currency === priced.currency && seen.price.amount_minor === priced.total.amount_minor
  );
}
