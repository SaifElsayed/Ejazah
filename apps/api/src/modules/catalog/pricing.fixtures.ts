// 006:T058: pricing's three ports standing in for the specs that price a package or a fee, at ADR
// 0031's worked rates: 50 EGP, 3.75 SAR and 0.307 KWD to the dollar, no discount unless one is given.
// A spec whose expectations are in EGP plants dollars worth them at 50: $4 for 200 EGP.
import type { Currency, RateE8 } from '@ijazah/money';
import { rateOfText } from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type {
  CountryClaim,
  CountryDiscountInForce,
  CountryDiscountsPort,
  PricingCountryAnswer,
  PricingCountryPort,
  RatesInForcePort,
} from '../pricing/index.js';
import { bindEgpView } from './packages.egp-view.js';

export const WORKED_RATES: ReadonlyMap<Currency, RateE8> = new Map<Currency, RateE8>([
  ['EGP', rateOfText('50')],
  ['SAR', rateOfText('3.75')],
  ['KWD', rateOfText('0.307')],
]);

/** A country's discount, the teacher sharing it unless `bearer` says otherwise. */
export function discountStandIn(
  countryCode: string,
  percent: number,
  bearer: CountryDiscountInForce['bearer'] = 'teacher_and_platform',
): CountryDiscountInForce {
  const limits =
    bearer === 'platform'
      ? { maxSubscriptions: 1, maxTopupPiasters: null }
      : { maxSubscriptions: null, maxTopupPiasters: null };
  return {
    discountId: `discount-${countryCode}`,
    countryCode,
    percent,
    bearer,
    explanation: null,
    ...limits,
  };
}

export interface PricingStandIn {
  readonly rates: RatesInForcePort;
  readonly countries: PricingCountryPort;
  readonly discounts: CountryDiscountsPort;
  /** Every `countryOf` asked. */
  readonly asked: { readonly userId: string | null; readonly claim: CountryClaim | null }[];
}

export function pricingStandIn({
  rates = WORKED_RATES,
  country = { payable: false, cause: 'country_unknown', country: null, currency: null },
  discounts = [],
}: {
  readonly rates?: ReadonlyMap<Currency, RateE8>;
  readonly country?: PricingCountryAnswer;
  readonly discounts?: readonly CountryDiscountInForce[];
} = {}): PricingStandIn {
  const asked: PricingStandIn['asked'] = [];
  return {
    asked,
    rates: {
      ratesInForce: async (_tx, currencies) =>
        new Map(
          currencies.flatMap((currency) => {
            const rate = rates.get(currency);
            return rate === undefined ? [] : [[currency, rate] as const];
          }),
        ),
    },
    countries: {
      countryOf: async (_tx, who) => {
        asked.push(who);
        return country;
      },
    },
    discounts: {
      discountOf: async (_tx, code) =>
        discounts.find(({ countryCode }) => countryCode === code) ?? null,
      sharedDiscounts: async () =>
        discounts.filter(({ bearer }) => bearer === 'teacher_and_platform'),
    },
  };
}

/**
 * Binds the EGP view (`packages.egp-view.ts`) to the stand-ins, as `main.ts` and `worker.ts` bind the
 * real ones; the stand-ins query nothing, so no client is named. Called at a spec's top level.
 */
export function bindStandInEgpView(standIn: PricingStandIn = pricingStandIn()): void {
  bindEgpView({ database: {} as Transaction, rates: standIn.rates, discounts: standIn.discounts });
}
