// What the pricing module answers to the others (ADR 0031; 006:T055 to T058), named once so that the
// services written side by side meet. Each reads with the caller's transaction: what is frozen with a
// lock held is read under it.
import type { Currency, RateE8 } from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';

/** Egypt, whose instalment factor and assessment fees are its own (DEC-151, DEC-204). */
export const EGYPT = 'EG';

/** The country a request claims (D3): the Play country, or one chosen by hand in a test build. */
export interface CountryClaim {
  readonly code: string;
  readonly source: 'play' | 'test';
}

/** Why nothing can be paid (FR-805). */
export const COUNTRY_REFUSALS = [
  'country_unsupported',
  'country_unknown',
  'country_off',
  'rate_missing',
  'currency_not_chargeable',
] as const;
export type CountryRefusal = (typeof COUNTRY_REFUSALS)[number];

/** A request's pricing country: payable, or the cause that it is not, and the country where one is known. */
export type PricingCountryAnswer =
  | { readonly payable: true; readonly country: string; readonly currency: Currency }
  | {
      readonly payable: false;
      readonly cause: CountryRefusal;
      readonly country: string | null;
      /** The country's own currency, null where the country is unknown or not supported. */
      readonly currency: Currency | null;
    };

/** 006:T056. The administrator's country for the user wins over the claim. */
export interface PricingCountryPort {
  countryOf(
    tx: Transaction,
    who: { readonly userId: string | null; readonly claim: CountryClaim | null },
  ): Promise<PricingCountryAnswer>;
}

/** 006:T055. «The rate in force» (D8): a currency with none is absent from the map. */
export interface RatesInForcePort {
  ratesInForce(
    tx: Transaction,
    currencies: readonly Currency[],
  ): Promise<ReadonlyMap<Currency, RateE8>>;
}

/** A country's discount in force at an instant (FR-810). */
export interface CountryDiscountInForce {
  readonly discountId: string;
  readonly countryCode: string;
  readonly percent: number;
  readonly bearer: 'teacher_and_platform' | 'platform';
  /** The administrator's text, null where the app does not explain the discount. */
  readonly explanation: { readonly ar: string; readonly en: string } | null;
  /** Both null unless the platform bears it alone. */
  readonly maxSubscriptions: number | null;
  readonly maxTopupPiasters: bigint | null;
}

/** 006:T057. */
export interface CountryDiscountsPort {
  /** The one in force for a country now, by the database's clock; null with none. Takes no use. */
  discountOf(tx: Transaction, countryCode: string): Promise<CountryDiscountInForce | null>;
  /** Every one in force that the teacher shares, of the countries that are on (FR-804's lines). */
  sharedDiscounts(tx: Transaction): Promise<readonly CountryDiscountInForce[]>;
}
