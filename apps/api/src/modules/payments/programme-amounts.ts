// 006:T007 (FR-705; R-506, R-507; analyze K-5): an offer's amounts, as payments' entry hands them to
// booking. The arithmetic is `packages/money`'s (R-MONEY-5); booking computes no amount and imports
// nothing of payments (ARCHITECTURE §4's arrows, R-208), so `main.ts` hands this function to
// booking's programme services, as `CatalogUse` is handed to catalog.
//
// 006:T061 (FR-807, FR-811, FR-812, FR-815; ADR 0031 D5, D6): and what an order charges, in the student's
// currency: the frozen quote's total or month, the month's instalment fee inside it and beside it. No
// amount here is read from a request, nor from a rate, a setting or a discount of now.
//
// 006:T067 (SRS DEC-154, FR-PRICE-13; ADR 0032): where the gateway holds no integration for that currency
// and holds the pound's, the order is in pounds (`chargeOf`), the same amount's worth at the quote's own
// frozen rates, and keeps the amount shown. The student's consent is compared before it, on that amount.
import {
  type Currency,
  money,
  type Money,
  moneySplitsByMonth,
  type Piasters,
  piasters,
  type ProgrammeOfferAmounts,
  piastersOfMoney,
  programmeOfferAmounts,
  splitOf,
  subtractMoney,
  WHOLE_PERCENT,
} from '@ijazah/money';

import {
  additionOf,
  monthAdditionOf,
  monthChargeOf,
  type PricedAmounts,
  type Quote,
  restAdditionOf,
  restOf,
} from '../pricing/index.js';

export type { ProgrammeOfferAmounts };

/**
 * The offer's total (the count × the package's price for the offer's length), that price, and its
 * months at one weekly time (⌈the count ÷ 4⌉), `packages/money`'s `programmeOfferAmounts`. 006:T040
 * (owner-decisions §H 52 (1); SRS DEC-122): the offer counts its months over the enrollment's N kept
 * times itself (⌈the count ÷ 4N⌉, `programmes.service.ts`), and every month's amount is 4N sessions.
 */
export function programmeOfferAmountsOf(
  sessionPrice_piasters: Piasters,
  sessionCount: number,
): ProgrammeOfferAmounts {
  return programmeOfferAmounts(sessionPrice_piasters, sessionCount);
}

const POUNDS = 'EGP';

/** What an order charges, and the part of it that is the instalment fee, 0 for none. */
export interface OrderAmount {
  readonly charged: Money;
  readonly instalmentFee: Money;
  /** 006:T067: the quote's frozen rates, which value it in pounds; absent on one priced in pounds. */
  readonly rates?: Pick<PricedAmounts, 'rate' | 'egpRate'>;
  /** 006:T067: the amount the student was shown, on one charged in pounds instead (`chargeOf`). */
  readonly shown?: Money;
  /**
   * 006:T062 (FR-814): what the platform adds to the teacher's share at his rate, under a discount it
   * bears alone; absent under any other.
   */
  readonly additionAt?: (ratePercent: number) => Piasters;
}

/** 006:T067: the rates an order is valued in pounds by, its own price's. */
function ratesOf({ rate, egpRate }: PricedAmounts): Pick<OrderAmount, 'rates'> {
  return { rates: { rate, egpRate } };
}

/** The order's addition, of a price whose discount the platform may bear. */
function addedBy(
  { discount }: PricedAmounts,
  additionAt: (ratePercent: number) => Piasters,
): Pick<OrderAmount, 'additionAt'> {
  return discount?.bearer === 'platform' ? { additionAt } : {};
}

/** An assessment's order: its fee as priced. */
export function pricedOrder(priced: PricedAmounts): OrderAmount {
  return {
    ...wholeOrder(priced.total),
    ...ratesOf(priced),
    ...addedBy(priced, (rate) => additionOf(priced, rate)),
  };
}

/** An order with no instalment fee: a package's, an assessment's, the rest in full. */
export function wholeOrder(charged: Money): OrderAmount {
  return { charged, instalmentFee: money(charged.currency, 0) };
}

/** An order priced with no quote, in pounds as before the country batch. */
export function poundsOrder(amount_piasters: Piasters): OrderAmount {
  return wholeOrder(money(POUNDS, amount_piasters));
}

/** Whether the gateway holds an integration for a currency (the payment port's `canCharge`). */
export type CanCharge = (currency: Currency) => boolean;

/**
 * 006:T067 (ADR 0032 D1, D2): the order as the gateway is asked for it. In its own currency where the
 * gateway charges that; else in pounds, its worth at its frozen rates, the fee's part being that worth
 * less the worth of the rest, so the two always add up to the charge; with neither, as it is, and
 * refused after (`chargeable-currency.ts`). A composition root with no `canCharge` converts nothing.
 */
export function chargeOf(amount: OrderAmount, canCharge: CanCharge | undefined): OrderAmount {
  const { charged, instalmentFee, rates, ...rest } = amount;
  if (canCharge === undefined || rates === undefined) return amount;
  if (canCharge(charged.currency) || !canCharge(POUNDS)) return amount;
  const worthOf = (part: Money) => money(POUNDS, piastersOfMoney(part, rates.rate, rates.egpRate));
  const inPounds = worthOf(charged);
  return {
    ...rest,
    charged: inPounds,
    instalmentFee: subtractMoney(inPounds, worthOf(subtractMoney(charged, instalmentFee))),
    shown: charged,
  };
}

const additionOfAll = ({ additionAt }: OrderAmount): Piasters =>
  additionAt?.(WHOLE_PERCENT) ?? piasters(0);

/** Whether two orders would charge the same, the instalment fee and the addition on them included. */
export function sameOrderAmount(one: OrderAmount, other: OrderAmount): boolean {
  return (
    one.charged.currency === other.charged.currency &&
    one.charged.amount_minor === other.charged.amount_minor &&
    one.instalmentFee.amount_minor === other.instalmentFee.amount_minor &&
    additionOfAll(one) === additionOfAll(other)
  );
}

/** An enrollment's frozen offer, and the paid assessment's taken off it (`feeToward`), or none. */
export interface QuotedOffer {
  readonly offer: Quote;
  readonly paid: PricedAmounts | null;
}

/** The rest in full: the offer's total less the assessment's fee as paid, no instalment fee. */
export function quotedRest({ offer, paid }: QuotedOffer): OrderAmount {
  return {
    ...wholeOrder(restOf(offer, paid)),
    ...ratesOf(offer),
    ...addedBy(offer, (rate) => restAdditionOf(offer, paid, rate)),
  };
}

/** A month's order, or null where the rest does not split by months (a rest of 0 never does). */
export function quotedMonth(
  { offer, paid }: QuotedOffer,
  month: number,
  weeklyTimes: number,
): OrderAmount | null {
  if (!moneySplitsByMonth(restOf(offer, paid), offer.unitCount, weeklyTimes)) return null;
  return {
    charged: monthChargeOf(offer, paid, month, weeklyTimes),
    instalmentFee: offer.instalmentFeeMonth,
    ...ratesOf(offer),
    ...addedBy(offer, (rate) => monthAdditionOf(offer, paid, { month, weeklyTimes }, rate)),
  };
}

/** An order's amounts as its row keeps them, and the split asked of the gateway. */
export interface OrderAmounts {
  readonly currency: Money['currency'];
  readonly charged_minor: Money['amount_minor'];
  readonly instalmentFee_minor: Money['amount_minor'];
  readonly teacherShare_minor: Money['amount_minor'];
  /** The pounds it brings and the teacher's share of them: not known yet in another currency. */
  readonly gross_piasters: Piasters | null;
  readonly teacherShare_piasters: Piasters | null;
  /** 006:T062 (FR-814): the platform's addition, paid to the teacher outside the gateway. */
  readonly teacherTopup_piasters: Piasters;
  /** 006:T067 (ERD §15 rule 124): the amount shown, on an order charged in pounds instead of it. */
  readonly shown: Money | null;
}

/** The order's amounts at the teacher's rate, none of the instalment fee the teacher's (FR-812). */
export function orderAmountsOf(
  { charged, instalmentFee, shown, additionAt }: OrderAmount,
  teacherShareRatePercent: number,
): OrderAmounts {
  const share = splitOf(charged, instalmentFee, teacherShareRatePercent);
  const inPounds = charged.currency === POUNDS;
  return {
    currency: charged.currency,
    charged_minor: charged.amount_minor,
    instalmentFee_minor: instalmentFee.amount_minor,
    teacherShare_minor: share.amount_minor,
    gross_piasters: inPounds ? piasters(charged.amount_minor) : null,
    teacherShare_piasters: inPounds ? piasters(share.amount_minor) : null,
    teacherTopup_piasters: additionAt?.(teacherShareRatePercent) ?? piasters(0),
    shown: shown ?? null,
  };
}
