// 006:T054 (SRS DEC-147, DEC-148; ADR 0031 D1; FR-807): an amount of a named currency as it crosses the
// API, `packages/money`'s `Money`. A `_piasters` field stays Egyptian pounds alone (R-MONEY-1).
import { z } from 'zod';

/** The currencies a student may pay in: `packages/money`'s list, held equal to it by a spec. */
export const PAYMENT_CURRENCIES = [
  'EGP',
  'SAR',
  'AED',
  'QAR',
  'TRY',
  'MAD',
  'DZD',
  'SDG',
  'ILS',
  'KWD',
  'BHD',
  'OMR',
  'JOD',
  'LYD',
  'TND',
  'IQD',
  'LBP',
  'SYP',
  'YER',
  'IRR',
] as const;

export const paymentCurrency = z.enum(PAYMENT_CURRENCIES);

/** Whole smallest units of the currency beside it: 6.400 KWD is 6,400 and 95.00 EGP is 9,500. */
export const moneyAmount = z.object({
  currency: paymentCurrency,
  amount_minor: z.int().nonnegative(),
});
export type MoneyAmount = z.infer<typeof moneyAmount>;

/**
 * 006:T056 (FR-805; ADR 0031 D3): the header the phone sends the Play country in, with its source:
 * `SA;play`. `test` is a country chosen by hand in a test build, read as none in `live` payment mode.
 * Anything else in it is read as none. Never logged, and kept on no row of the user.
 */
export const PRICING_COUNTRY_HEADER = 'x-pricing-country';

/** Why nothing can be paid in a country (FR-805): `details.cause` of the `CONFLICT` a payment gets. */
export const PRICING_COUNTRY_REFUSALS = [
  'country_unsupported',
  'country_unknown',
  'country_off',
  'rate_missing',
  'currency_not_chargeable',
] as const;

export const pricingCountryRefusal = z.enum(PRICING_COUNTRY_REFUSALS);
export type PricingCountryRefusal = z.infer<typeof pricingCountryRefusal>;

/** A country as ISO 3166-1 alpha-2 writes it. */
export const pricingCountryCode = z.string().regex(/^[A-Z]{2}$/);
