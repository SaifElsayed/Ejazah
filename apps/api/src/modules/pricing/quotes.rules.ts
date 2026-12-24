// 006:T060 (SRS DEC-149; FR-807, FR-808, FR-811, FR-814; ADR 0031 D4 to D7): what is read off a frozen
// quote, `packages/money`'s arithmetic alone. Nothing here reads a rate, a setting or a discount: a
// later change of any of them reaches no amount below.
import {
  addMoney,
  cappedTotal,
  type Currency,
  exchanged,
  money,
  type Money,
  moneyMonthAmount,
  piasters,
  type Piasters,
  piastersOfMoney,
  platformAddition,
  platformAdditionOfMonth,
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

/**
 * 006:T080 (SRS DEC-186): the assessment's fee as part of an offer. One carried from an earlier
 * enrollment may have been paid in another currency: then its worth in the offer's, at the two frozen
 * rates. In the same currency it is what was paid, whatever the rates since.
 */
export function feeToward(
  offer: Pick<PricedAmounts, 'currency' | 'rate' | 'egpRate'>,
  paid: PricedAmounts | null,
): PricedAmounts | null {
  if (paid === null || paid.currency === offer.currency) return paid;
  const { currency, rate, egpRate } = offer;
  const worth = (amount: Money) => exchanged(amount, paid.rate, offer);
  return {
    ...paid,
    ...{ currency, rate, egpRate },
    listUnit: worth(paid.listUnit),
    unit: worth(paid.unit),
    listTotal: worth(paid.listTotal),
    total: worth(paid.total),
  };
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
 * What is left of an offer after its assessment, before the discount and after it. The assessment's own
 * price before its discount can pass the offer's only where nothing is left.
 */
function leftOf<T extends PricedAmounts>(offer: T, paid: PricedAmounts | null): T {
  const rest = restOf(offer, paid);
  const listRest = paid === null ? offer.listTotal : less(offer.listTotal, paid.listTotal);
  return {
    ...offer,
    listTotal: listRest.amount_minor < rest.amount_minor ? rest : listRest,
    total: rest,
  };
}

/** 006:T062 (FR-814): what the platform adds on the rest of an offer, its assessment aside. */
export function restAdditionOf(
  offer: PricedAmounts,
  paid: PricedAmounts | null,
  ratePercent: number,
): Piasters {
  return additionOf(leftOf(offer, paid), ratePercent);
}

/** 006:T062 (FR-814): a month's part of `restAdditionOf`; the months add up to exactly it. */
export function monthAdditionOf(
  offer: Quote,
  paid: PricedAmounts | null,
  { month, weeklyTimes }: { readonly month: number; readonly weeklyTimes: number },
  ratePercent: number,
): Piasters {
  if (offer.discount?.bearer !== 'platform') return piasters(0);
  const { listTotal, total, rate, egpRate } = leftOf(offer, paid);
  return platformAdditionOfMonth({
    listRest: listTotal,
    rest: total,
    sessionCount: offer.unitCount,
    month,
    weeklyTimes,
    ratePercent,
    rate,
    egpRate,
  });
}

/**
 * 006:T062 (ADR 0031 D7): an offer's total under a ceiling part of which its assessment took. The
 * ceiling is over both, so what is left of it holds the rest's own addition: 7,000 with 52.50 added on
 * the assessment leaves the rest 6,947.50. `offer` is priced with no ceiling.
 */
export function totalWithin(
  left_piasters: Piasters,
  offer: PricedAmounts,
  paid: PricedAmounts,
  ratePercent: number,
): Money {
  const rest = leftOf(offer, paid);
  if (rest.total.amount_minor === 0) return offer.total;
  return addMoney(
    paid.total,
    cappedTotal(rest.listTotal, rest.total, left_piasters, ratePercent, offer.rate, offer.egpRate),
  );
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
  const ofPayment_piasters = shareOfReceived(
    piastersOfMoney(rest, offer.rate, offer.egpRate),
    rest,
    money(rest.currency, 0),
    ratePercent,
  );
  const added_piasters = restAdditionOf(offer, paid, ratePercent);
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
