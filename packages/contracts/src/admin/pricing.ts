// The administrator surface's pricing contracts (SRS §3.6.4; ADR 0031; FR-809, FR-805, FR-806, FR-810,
// FR-817): the exchange rates, the countries and the discounts, each in its own block below. Every act
// takes a reason, at most `PRICING_REASON_MAX_LENGTH` characters as the database holds it, and a key.
// Additive only once merged (R-API-9).
import { z } from 'zod';

import { idempotencyKey } from '../idempotency-key.js';
import { timeZone } from '../onboarding.js';
import { paymentCurrency, pricingCountryCode, pricingCountryRefusal } from '../pricing.js';
import { adminReason } from './admins.js';
import { discountBearer } from './discount-bearer.js';
import { outageWallClock } from './sessions.js';
import { typedText } from '../text.js';

/** The longest reason of a pricing act (ERD §15 rules 113 and 114). */
export const PRICING_REASON_MAX_LENGTH = 500;

/** Why an administrator acts on a rate, a country or a user's country. */
export const pricingReason = typedText({ min: 1, max: PRICING_REASON_MAX_LENGTH });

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
  /** The rate a return to the source would apply, its last one not refused; null with none. */
  returnRate: exchangeRateText.nullable(),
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

/**
 * `setByHand`: a rate that stands until the currency is returned to the source. `farConfirmed` is the
 * administrator's second confirmation of one that moves the rate in force by more than
 * `exchange_rate_jump_percent` (FR-809; the owner, 2026-12-16): without it the act is refused `rate_far`.
 */
export const exchangeRatesSetInput = z.strictObject({
  currency: paymentCurrency,
  rate: exchangeRateText,
  farConfirmed: z.literal(true).exactOptional(),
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
  'rate_far',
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
  /**
   * The last administrator who turned it on or off; null while none has. `reason` (006:T065, FR-817)
   * is the list's alone: an act's own answer has none.
   */
  lastChange: z
    .object({
      adminId: z.uuid(),
      adminName: z.string(),
      changedAt: z.iso.datetime(),
      reason: z.string().optional(),
    })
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

// ---------------------------------------------------------------------------------------------
// discounts (006:T057 of specs/006-programme; SRS DEC-150, DEC-153; FR-810, FR-814; ADR 0031 D7)
// ---------------------------------------------------------------------------------------------

// A country's discount as an administrator makes it: created where the country has no current one,
// replaced by a new row, ended, turned on and off, each with a reason. Its percent, its bearer and its
// limits are never edited: another discount is another row. One the platform bears alone carries the
// most subscriptions it covers and the most the platform adds for one, and is on only once the caller
// sends back their product as the server computed it, so the figure was shown first. Additive only once
// merged (R-API-9).

/** A supported country, ISO 3166-1 alpha-2. */
export const discountCountryCode = z.string().regex(/^[A-Z]{2}$/);

export { discountBearer };

/** The most subscriptions a limit may name: with the next, their product stays a whole exact amount. */
export const DISCOUNT_SUBSCRIPTIONS_MAX = 100_000;

/** The most the platform may be asked to add for one subscription: 10,000,000 EGP. */
export const DISCOUNT_ADDITION_MAX_PIASTERS = 1_000_000_000;

const explanationText = typedText({ min: 1, max: 300 });

const limits = {
  maxSubscriptions: z.int().min(1).max(DISCOUNT_SUBSCRIPTIONS_MAX),
  /** The most the platform adds for one subscription, its assessment's addition included. */
  maxAddition_piasters: z.int().min(1).max(DISCOUNT_ADDITION_MAX_PIASTERS),
};

const everyDiscount = {
  percent: z.int().min(1).max(100),
  /** A local wall clock in `timezone`, never an instant (R-TIME-6); absent, it starts now. */
  start: outageWallClock.optional(),
  /** Absent, the discount is permanent. */
  end: outageWallClock.optional(),
  timezone: timeZone,
  /** Absent, the app does not explain the discount. */
  explanation: z.strictObject({ ar: explanationText, en: explanationText }).optional(),
  /** Whether it is on at once. */
  enabled: z.boolean(),
};

/** The product an administrator was shown, sent back to turn a platform-borne discount on. */
const shownMost = z.int().nonnegative().optional();

/** The discount's terms: the two limits exactly where the platform bears it alone. */
export const discountTerms = z.discriminatedUnion('bearer', [
  z.strictObject({ bearer: z.literal('teacher_and_platform'), ...everyDiscount }),
  z.strictObject({
    bearer: z.literal('platform'),
    ...everyDiscount,
    ...limits,
    shownMost_piasters: shownMost,
  }),
]);

export const discountsCreateInput = z.strictObject({
  countryCode: discountCountryCode,
  terms: discountTerms,
  reason: adminReason,
});

/** The country's current discount, `discountId`, closed and the new one opened in its place. */
export const discountsReplaceInput = z.strictObject({
  discountId: z.uuid(),
  terms: discountTerms,
  reason: adminReason,
});

export const discountsEndInput = z.strictObject({ discountId: z.uuid(), reason: adminReason });

export const discountsSwitchInput = z.strictObject({
  discountId: z.uuid(),
  enabled: z.boolean(),
  /** Needed to turn a platform-borne discount on. */
  shownMost_piasters: shownMost,
  reason: adminReason,
});

/** «أقصى ما ستدفعه الإدارة», before the discount exists. */
export const discountsPreviewInput = z.strictObject(limits);

export const discountsPreviewOutput = z.object({ most_piasters: z.int().nonnegative() });

const namedAdmin = z.object({ adminId: z.uuid(), displayName: z.string() });

/** One discount as the panel reads it. */
export const discountItem = z.object({
  discountId: z.uuid(),
  countryCode: discountCountryCode,
  percent: z.int().min(1).max(100),
  bearer: discountBearer,
  startsAt: z.iso.datetime(),
  /** Null: permanent. */
  endsAt: z.iso.datetime().nullable(),
  enabled: z.boolean(),
  /** Whether a price asked for now takes it: current, on, and inside its dates. */
  inForce: z.boolean(),
  explanation: z.object({ ar: z.string(), en: z.string() }).nullable(),
  /** The limits and their product; null unless the platform bears it alone. */
  limits: z
    .object({
      maxSubscriptions: z.int().positive(),
      maxAddition_piasters: z.int().positive(),
      most_piasters: z.int().positive(),
      /** The subscriptions counted against the limit now. */
      usesTaken: z.int().nonnegative(),
    })
    .nullable(),
  /** How many assessments and how many packages were priced with it. */
  priced: z.object({ assessments: z.int().nonnegative(), packages: z.int().nonnegative() }),
  /** What it has cost the platform so far: the additions on its paid orders. */
  cost_piasters: z.int().nonnegative(),
  /** Null for the one the system began with. */
  createdBy: namedAdmin.nullable(),
  createdAt: z.iso.datetime(),
  /** Set once it was replaced or ended. */
  closedBy: namedAdmin.nullable(),
  closedAt: z.iso.datetime().nullable(),
  // 006:T065 (FR-817): why, from the audit entry of each act. The list's alone: an act's own answer
  // has none of the three.
  createdReason: z.string().optional(),
  /** The last turning on or off; absent while nobody has. */
  lastSwitch: namedAdmin
    .extend({ enabled: z.boolean(), switchedAt: z.iso.datetime(), reason: z.string() })
    .optional(),
  /** Of its end, or of the replacement that closed it. */
  closedReason: z.string().optional(),
});

export const discountsListInput = z.strictObject({
  countryCode: discountCountryCode.optional(),
  cursor: z.uuid().optional(),
});

/** Newest first; `nextCursor` while more follow. */
export const discountsListOutput = z.object({
  items: z.array(discountItem),
  nextCursor: z.uuid().optional(),
});

/** The refusals' causes, `details.cause` of a `CONFLICT`. */
export const discountRefusal = z.enum([
  // The country has a current discount already: it is replaced, not created beside.
  'discount_exists',
  // Replaced or ended meanwhile.
  'discount_closed',
  'already_on',
  'already_off',
  // A platform-borne discount is turned on only with the product the server computed.
  'most_not_shown',
]);

export type DiscountBearer = z.infer<typeof discountBearer>;
export type DiscountTerms = z.infer<typeof discountTerms>;
export type DiscountsCreateInput = z.infer<typeof discountsCreateInput>;
export type DiscountsReplaceInput = z.infer<typeof discountsReplaceInput>;
export type DiscountsEndInput = z.infer<typeof discountsEndInput>;
export type DiscountsSwitchInput = z.infer<typeof discountsSwitchInput>;
export type DiscountsPreviewInput = z.infer<typeof discountsPreviewInput>;
export type DiscountsPreviewOutput = z.infer<typeof discountsPreviewOutput>;
export type DiscountItem = z.infer<typeof discountItem>;
export type DiscountsListInput = z.infer<typeof discountsListInput>;
export type DiscountsListOutput = z.infer<typeof discountsListOutput>;
export type DiscountRefusal = z.infer<typeof discountRefusal>;
