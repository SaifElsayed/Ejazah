// T024 of specs/005-certification: the administrator surface's `settings` namespace
// (contracts/admin-surface.md, `settings.list` and `settings.update`; FR-624; SRS FR-ADMIN-9,
// §3.14; research R-410; the note under T024, Q-X1 (a), Q-S1 (a)).
//
// `list` answers every key of the API's settings registry (`platform/settings/registry.ts`) with
// the value stored, its default (the registry's, which is the seed's value; B49's Q-A1 (a)), its
// bounds, its unit, its group on the panel's page and the SRS §3.14 row it governs; the units,
// groups and bound shapes below are the registry's own words. `update` takes a
// key, a value in one of the registry's shapes, the administrator's reason and a key of
// idempotency; it is refused VALIDATION_FAILED with one of the registry's three reasons
// (`settingRefusal`) as the detail's code: `unknown` (path `key`), `invalid` or `out_of_bounds`
// (path `value`). It answers the key and the value stored. Additive only once merged (R-API-9).
import { z } from 'zod';

import { idempotencyKey } from '../idempotency-key.js';
import { adminReason } from './admins.js';
import { freeOfferEndWord, freeOfferStartWord } from './free-offers.js';

/** A settings key as the seed writes it: lower-case words joined by `_`. */
export const settingKey = z
  .string()
  .max(100)
  .regex(/^[a-z][a-z0-9_]*$/);

/** What a setting's number counts (the registry's `SettingUnit`). */
export const settingUnit = z.enum([
  'percent',
  'seconds',
  'minutes',
  'hours',
  'days',
  'weeks',
  'count',
  'bytes',
  // 006:T002 (R-515, Q-6): an amount in whole piasters, shown and typed in pounds on the panel.
  'piasters',
  // 006:T054 (DEC-148): an amount in whole US cents, shown and typed in dollars on the panel.
  'usd_cents',
  'rate_limit',
  'version',
]);

/** The panel's section a setting is listed under (the registry's `SettingGroup`). */
export const settingGroup = z.enum([
  'booking',
  'sessions',
  'notifications',
  'general',
  'accounts',
  'admin',
  'rateLimits',
]);

/** One number's range; `max` null where no document names one (the registry's `SettingBound`). */
export const settingBound = z.object({
  min: z.number(),
  minExclusive: z.boolean(),
  max: z.number().nullable(),
});

/** Where a value's numbers sit (the registry's `SettingBounds`). */
export const settingBounds = z.discriminatedUnion('shape', [
  z.object({ shape: z.literal('number'), value: settingBound }),
  z.object({ shape: z.literal('list'), each: settingBound }),
  z.object({ shape: z.literal('rate_limit'), limit: settingBound, windowSeconds: settingBound }),
  z.object({ shape: z.literal('text') }),
]);

/** A value in one of the registry's shapes: a number, a list, a rate limit or a text. */
const settingValue = z.json();

/** A default: one of the value's JSON shapes, never null (every registry key has one). */
const settingDefault = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.array(z.json()),
  z.record(z.string(), z.json()),
]);

export const adminSetting = z.object({
  key: settingKey,
  /** The stored JSON value; null when no row holds the key. */
  value: settingValue,
  /** The registry's default, which is the value the seed plants (FR-624; B49's Q-A1 (a)). */
  default: settingDefault,
  bounds: settingBounds,
  unit: settingUnit,
  group: settingGroup,
  /** The SRS §3.14 row's setting cell, or «§3.14, operational settings». */
  srsRow: z.string(),
});

/**
 * 006:T033 (B-FA; FR-763; the owner's top switches, 2026-12-01): the keys the panel draws above the
 * divider, in order, each turned on and off with its typed word. Additive (R-API-9).
 */
/**
 * R1 T205 as amended (SRS FR-AUTH-11, DEC-143; the reviewer's refinements (2) and «the cap's reach»):
 * the Terms notice by `terms_version`: when it takes effect, the accounts mailed for it, those still
 * to mail, the daily cap, the whole days left, the sweep's next run (null while the mail is switched
 * off), and whether the count still to mail is above the cap × the days left.
 */
export const adminTermsNotice = z.object({
  version: z.string().min(1),
  effectiveOn: z.iso.datetime(),
  mailed: z.int().nonnegative(),
  toMail: z.int().nonnegative(),
  dailyCap: z.int().positive(),
  daysLeft: z.int().nonnegative(),
  nextRunAt: z.iso.datetime().nullable(),
  capWarning: z.boolean(),
});

export const adminSettingsListOutput = z.object({
  items: z.array(adminSetting),
  topSwitches: z.array(settingKey).optional(),
  /** R1 T205 as amended: null when its settings cannot be read. Additive (R-API-9). */
  termsNotice: adminTermsNotice.nullable().optional(),
});

/**
 * 006:T038 (SRS DEC-126; FR-788; the review of d458a816): the typed word of a change of any key that
 * is not a top switch, either language's, the panel's own «تغيير» / `Change`.
 */
export const settingChangeWord = z.enum(['تغيير', 'Change']);

/**
 * 006:T033 (FR-763, FR-736's words, Q-f6): a top switch's typed word, either language's, the free
 * offer's own words reused: «تشغيل» / `turn on` to set 1, «إيقاف» / `turn off` to set 0. 006:T038
 * (DEC-126): with the change's word (`settingChangeWord`) for every other key. Additive.
 */
export const settingSwitchWord = z.union([freeOfferStartWord, freeOfferEndWord, settingChangeWord]);

export const adminSettingsUpdateInput = z.strictObject({
  key: settingKey,
  value: settingValue,
  reason: adminReason,
  idempotencyKey,
  /**
   * 006:T033 (FR-763): the typed word. 006:T038 (DEC-126): required by the server on every key, a top
   * switch its action's word, any other key the change's; optional here so that the server's refusal
   * (`confirmation_word`) names it. Additive.
   */
  confirmation: settingSwitchWord.optional(),
});

export const adminSettingsUpdateOutput = z.object({ key: settingKey, value: settingValue });

/** Why a change was refused: the registry's `SettingRefusal`, a VALIDATION_FAILED detail's code. */
export const settingUpdateRefusal = z.enum(['unknown', 'invalid', 'out_of_bounds']);

/**
 * 006:T033 (FR-763): a top switch's change with no word, or with the other action's word: a
 * VALIDATION_FAILED detail on the path `confirmation`, nothing written and no audit entry. 006:T038
 * (DEC-126): any other key's change with no word, or with a switch's word, the same.
 */
export const settingWordRefusal = z.enum(['confirmation_word']);

export type SettingSwitchWord = z.infer<typeof settingSwitchWord>;

export type AdminSetting = z.infer<typeof adminSetting>;
export type AdminSettingsUpdateInput = z.infer<typeof adminSettingsUpdateInput>;
export type AdminSettingsUpdateOutput = z.infer<typeof adminSettingsUpdateOutput>;
