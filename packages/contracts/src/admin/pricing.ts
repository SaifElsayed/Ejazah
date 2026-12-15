import { z } from 'zod';

import { timeZone } from '../onboarding.js';
import { adminReason } from './admins.js';
import { outageWallClock } from './sessions.js';

// ---------------------------------------------------------------------------------------------
// discounts (006:T057 of specs/006-programme; SRS DEC-150, DEC-153; FR-810, FR-814; ADR 0031 D7)
//
// A country's discount as an administrator makes it: created where the country has no current one,
// replaced by a new row, ended, turned on and off, each with a reason. Its percent, its bearer and its
// limits are never edited: another discount is another row. One the platform bears alone carries the
// most subscriptions it covers and the most the platform adds for one, and is on only once the caller
// sends back their product as the server computed it, so the figure was shown first. Additive only once
// merged (R-API-9).

/** A supported country, ISO 3166-1 alpha-2. */
export const discountCountryCode = z.string().regex(/^[A-Z]{2}$/);

/** ERD `discount_bearer`. */
export const discountBearer = z.enum(['teacher_and_platform', 'platform']);

/** The most subscriptions a limit may name: with the next, their product stays a whole exact amount. */
export const DISCOUNT_SUBSCRIPTIONS_MAX = 100_000;

/** The most the platform may be asked to add for one subscription: 10,000,000 EGP. */
export const DISCOUNT_ADDITION_MAX_PIASTERS = 1_000_000_000;

const explanationText = z.string().trim().min(1).max(300);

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
// end of discounts (006:T057)
