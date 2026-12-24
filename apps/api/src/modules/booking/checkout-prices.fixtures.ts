// 006:T059: pricing's ports standing in for the checkout's specs, at ADR 0031's worked rates: 50 EGP,
// 3.75 SAR and 0.307 KWD to the dollar, no discount, and the country each asks for recorded.
import { type Currency, type RateE8, rateOfText } from '@ijazah/money';

import type { CountryClaim, PricingCountryAnswer } from '../pricing/index.js';
import { createPriceTerms } from '../pricing/index.js';
import type { CheckoutPrices } from './checkout-holds.service.js';

const RATES: ReadonlyMap<Currency, RateE8> = new Map<Currency, RateE8>([
  ['EGP', rateOfText('50')],
  ['SAR', rateOfText('3.75')],
  ['KWD', rateOfText('0.307')],
]);

export interface AskedCountry {
  readonly userId: string | null;
  readonly claim: CountryClaim | null;
}

/** `fees` in US cents, each track's, and Egypt's where it differs; every country asked answers `country`. */
export function checkoutPricesStandIn(
  fees: { readonly ijazah_track: number; readonly recitation: number },
  country: PricingCountryAnswer,
  egypt = fees,
): CheckoutPrices & { readonly asked: AskedCountry[] } {
  const asked: AskedCountry[] = [];
  const values: Readonly<Record<string, number>> = {
    assessment_price_egypt_usd_cents: egypt.ijazah_track,
    assessment_price_usd_cents: fees.ijazah_track,
    recitation_assessment_price_egypt_usd_cents: egypt.recitation,
    recitation_assessment_price_usd_cents: fees.recitation,
    assessment_teacher_share_percent: 0,
  };
  return {
    asked,
    settings: { read: async (key, schema) => schema.parse(values[key]) },
    countries: {
      countryOf: async (_tx, who) => {
        asked.push(who);
        return country;
      },
    },
    terms: createPriceTerms({
      rates: { ratesInForce: async () => RATES },
      discounts: { discountOf: async () => null },
    }),
  };
}
