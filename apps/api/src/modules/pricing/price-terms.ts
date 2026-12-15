// 006:T059 and T060 (SRS DEC-148, DEC-149; FR-807; ADR 0031 D2, D7): what one student pays now, computed
// in one place, so the price a screen shows is the price «ادفع» freezes.
//
// THE TERMS (`createPriceTerms`) are the day's: the country's currency, its rate and the pound's, and the
// country's discount. A limited discount whose last use is taken is none. Nothing is taken or frozen here:
// where a quote is frozen, `takeDiscountUse` has the last word, and the price is computed again on its
// answer.
//
// THE PRICE (`priceOf`), in ADR 0031's order: the dollars at the rate, up to the price step; less the
// discount, up again; times the sessions. Under a discount the platform bears alone, the total falls by no
// more than the ceiling lets the platform add.
import {
  cappedTotal,
  type Currency,
  discounted,
  listPrice,
  type Money,
  moneyTimes,
  type Piasters,
  piasters,
  type RateE8,
  type UsdCents,
} from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { countLiveUses } from './discounts.repository.js';
import type {
  CountryDiscountInForce,
  CountryDiscountsPort,
  RatesInForcePort,
} from './pricing.ports.js';

/** What prices a student's amounts at one instant. */
export interface PriceTerms {
  readonly country: string;
  readonly currency: Currency;
  readonly rate: RateE8;
  readonly egpRate: RateE8;
  /** Null with none in force, or none left. */
  readonly discount: CountryDiscountInForce | null;
}

export interface PriceTermsPort {
  /** The day's terms of a country; null while its currency or the pound has no rate. */
  termsOf(
    tx: Transaction,
    country: { readonly country: string; readonly currency: Currency },
  ): Promise<PriceTerms | null>;
}

export function createPriceTerms({
  rates,
  discounts,
  usesTaken = countLiveUses,
}: {
  readonly rates: RatesInForcePort;
  readonly discounts: Pick<CountryDiscountsPort, 'discountOf'>;
  /** The live uses of a discount; pricing's rows unless a spec stands in. */
  readonly usesTaken?: (tx: Transaction, discountId: string) => Promise<number>;
}): PriceTermsPort {
  return {
    termsOf: async (tx, { country, currency }) => {
      const inForce = await rates.ratesInForce(tx, [...new Set<Currency>([currency, 'EGP'])]);
      const rate = inForce.get(currency);
      const egpRate = inForce.get('EGP');
      if (rate === undefined || egpRate === undefined) return null;
      const found = await discounts.discountOf(tx, country);
      const limit = found?.maxSubscriptions ?? null;
      const gone =
        found !== null && limit !== null && (await usesTaken(tx, found.discountId)) >= limit;
      return { country, currency, rate, egpRate, discount: gone ? null : found };
    },
  };
}

/** What a price is of: a session's dollars and how many, or a fee and 1. */
export interface PricedUnits {
  readonly unit_usd_cents: UsdCents;
  readonly count: number;
  /** The teacher's share, by which a platform-borne discount's addition is measured. */
  readonly ratePercent: number;
  /** What the platform has already added for this subscription (its assessment); none unless given. */
  readonly added_piasters?: Piasters;
}

/** Before the discount and after it, one session and all of them. */
export interface PriceNow {
  readonly listUnit: Money;
  readonly unit: Money;
  readonly listTotal: Money;
  /** `unit` × the count, or more where the ceiling stops the discount short. */
  readonly total: Money;
}

export function priceOf(
  { currency, rate, egpRate, discount }: PriceTerms,
  { unit_usd_cents, count, ratePercent, added_piasters = piasters(0) }: PricedUnits,
): PriceNow {
  const listUnit = listPrice(unit_usd_cents, currency, rate);
  const unit = discounted(listUnit, discount?.percent ?? 0);
  const listTotal = moneyTimes(listUnit, count);
  const reduced = moneyTimes(unit, count);
  const ceiling = discount?.bearer === 'platform' ? discount.maxTopupPiasters : null;
  if (ceiling === null) return { listUnit, unit, listTotal, total: reduced };
  const left = ceiling - BigInt(added_piasters);
  return {
    listUnit,
    unit,
    listTotal,
    total: cappedTotal(
      listTotal,
      reduced,
      piasters(Number(left > 0n ? left : 0n)),
      ratePercent,
      rate,
      egpRate,
    ),
  };
}
