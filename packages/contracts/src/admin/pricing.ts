// The administrator surface's pricing contracts (SRS §3.6.4; ADR 0031; FR-809, FR-805, FR-806, FR-810,
// FR-817): the exchange rates, the countries and the discounts, each in its own block below. Every act
// takes a reason, at most `PRICING_REASON_MAX_LENGTH` characters as the database holds it, and a key.
// Additive only once merged (R-API-9).
import { z } from 'zod';

import { idempotencyKey } from '../idempotency-key.js';
import { paymentCurrency, pricingCountryCode, pricingCountryRefusal } from '../pricing.js';

/** The longest reason of a pricing act (ERD §15 rules 113 and 114). */
export const PRICING_REASON_MAX_LENGTH = 500;

/** Why an administrator acts on a rate, a country or a user's country. */
export const pricingReason = z.string().trim().min(1).max(PRICING_REASON_MAX_LENGTH);

// ---------------------------------------------------------------------------------------------
// rates (006:T055; FR-809; DEC-149; ADR 0031 D8)
// ---------------------------------------------------------------------------------------------

/** A currency's units for one dollar as text, at most eight decimals: «50», «0.307». */
export const exchangeRateText = z.string().regex(/^\d{1,8}(\.\d{1,8})?$/);

export const exchangeRateSource = z.enum(['provider', 'admin']);

/** One rate: what it is, where it came from, and who decided it, when and why (null: nobody). */
export const exchangeRateRecord = z.object({
  rateId: z.uuid(),
  rate: exchangeRateText,
  source: exchangeRateSource,
  /** The day the source gives it for; null for one typed by hand. */
  sourceDate: z.iso.date().nullable(),
  fetchedAt: z.iso.datetime(),
  decision: z
    .object({
      adminId: z.uuid(),
      adminName: z.string(),
      decidedAt: z.iso.datetime(),
      reason: z.string(),
    })
    .nullable(),
});

/** A currency's rates as the panel reads them. */
export const exchangeRateItem = z.object({
  currency: paymentCurrency,
  /** The rate prices use; null while the currency has none and cannot be paid in. */
  inForce: exchangeRateRecord.nullable(),
  /** The last rate the source gave, whatever became of it; null when it never gave one. */
  fromSource: exchangeRateRecord.nullable(),
  /** The source's rate that waits for an administrator, with its move from the one in force. */
  waiting: exchangeRateRecord
    .extend({
      /** To one decimal, signed: 22 for 50 → 61, -10.4 for a fall. */
      movedPercent: z.number(),
    })
    .nullable(),
  /** Whole hours since the source last gave a rate; null when it never did. */
  hoursSinceFetched: z.int().min(0).nullable(),
  /** Older than `exchange_rate_stale_hours`; never on a rate set by hand. */
  stale: z.boolean(),
});

export const exchangeRatesListInput = z.strictObject({});
export const exchangeRatesListOutput = z.object({ items: z.array(exchangeRateItem) });

/** `accept` and `refuse`: the rate that waits, by its id. */
export const exchangeRatesDecideInput = z.strictObject({
  rateId: z.uuid(),
  reason: pricingReason,
  idempotencyKey,
});

/** `setByHand`: a rate that stands until the currency is returned to the source. */
export const exchangeRatesSetInput = z.strictObject({
  currency: paymentCurrency,
  rate: exchangeRateText,
  reason: pricingReason,
  idempotencyKey,
});

/** `returnToSource`: the source's last rate takes the place of the one set by hand. */
export const exchangeRatesReturnInput = z.strictObject({
  currency: paymentCurrency,
  reason: pricingReason,
  idempotencyKey,
});

/** Every act answers the currency as it now is. */
export const exchangeRatesActOutput = exchangeRateItem;

/** The acts' refusals, as `details.cause` of a `CONFLICT`. */
export const exchangeRatesRefusal = z.enum([
  'rate_not_waiting',
  'rate_not_set_by_hand',
  'no_source_rate',
]);

/** The home's items: how many currencies wait for a decision, and how many have a stale rate. */
export const homeExchangeRates = z.object({
  waiting: z.int().min(0),
  stale: z.int().min(0),
  /** The longest time without a new rate among the stale ones, in whole hours. */
  oldestStaleHours: z.int().min(0).optional(),
});

export type ExchangeRateRecord = z.infer<typeof exchangeRateRecord>;
export type ExchangeRateItem = z.infer<typeof exchangeRateItem>;
export type ExchangeRatesListOutput = z.infer<typeof exchangeRatesListOutput>;
export type ExchangeRatesDecideInput = z.infer<typeof exchangeRatesDecideInput>;
export type ExchangeRatesSetInput = z.infer<typeof exchangeRatesSetInput>;
export type ExchangeRatesReturnInput = z.infer<typeof exchangeRatesReturnInput>;
export type HomeExchangeRates = z.infer<typeof homeExchangeRates>;

// ---------------------------------------------------------------------------------------------
// countries (006:T056; FR-805, FR-806, FR-817; DEC-147; ADR 0031 D3)
// ---------------------------------------------------------------------------------------------

/** One supported country as the panel reads it. */
export const pricingCountryItem = z.object({
  code: pricingCountryCode,
  currency: paymentCurrency,
  enabled: z.boolean(),
  /** Why nothing can be paid there now; null where it can. */
  refusal: pricingCountryRefusal.nullable(),
  /** The last administrator who turned it on or off; null while none has. The audit entry has why. */
  lastChange: z
    .object({ adminId: z.uuid(), adminName: z.string(), changedAt: z.iso.datetime() })
    .nullable(),
});

export const pricingCountriesListInput = z.strictObject({});
export const pricingCountriesListOutput = z.object({ items: z.array(pricingCountryItem) });

/** `setEnabled`: off, nothing new is priced there; what runs goes on (FR-806). */
export const pricingCountriesSetEnabledInput = z.strictObject({
  code: pricingCountryCode,
  enabled: z.boolean(),
  reason: pricingReason,
  idempotencyKey,
});

/** The country an administrator set for a user, in force before any other; null while none is. */
export const userPricingCountry = z.object({
  userId: z.uuid(),
  country: z
    .object({
      code: pricingCountryCode,
      adminId: z.uuid(),
      adminName: z.string(),
      setAt: z.iso.datetime(),
      reason: z.string(),
    })
    .nullable(),
});

export const pricingCountriesOfUserInput = z.strictObject({ targetUserId: z.uuid() });

/** `setForUser`: for what is priced afterwards; one set before is lifted with the same reason. */
export const pricingCountriesSetForUserInput = z.strictObject({
  targetUserId: z.uuid(),
  code: pricingCountryCode,
  reason: pricingReason,
  idempotencyKey,
});

export const pricingCountriesLiftForUserInput = z.strictObject({
  targetUserId: z.uuid(),
  reason: pricingReason,
  idempotencyKey,
});

/** The acts' refusals, as `details.cause` of a `CONFLICT`. */
export const pricingCountriesRefusal = z.enum([
  'country_unsupported',
  'country_unchanged',
  'user_country_not_set',
]);

export type PricingCountryItem = z.infer<typeof pricingCountryItem>;
export type PricingCountriesListOutput = z.infer<typeof pricingCountriesListOutput>;
export type PricingCountriesSetEnabledInput = z.infer<typeof pricingCountriesSetEnabledInput>;
export type UserPricingCountry = z.infer<typeof userPricingCountry>;
export type PricingCountriesSetForUserInput = z.infer<typeof pricingCountriesSetForUserInput>;
export type PricingCountriesLiftForUserInput = z.infer<typeof pricingCountriesLiftForUserInput>;
export type PricingCountriesRefusal = z.infer<typeof pricingCountriesRefusal>;
