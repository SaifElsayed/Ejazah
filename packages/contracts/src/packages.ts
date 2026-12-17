// T016: the `teacher.packages` namespace of the user surface (specs/003-booking/contracts/
// app-surface.md "`teacher.packages` — catalog"; FR-311 to FR-315).
//
// A package is a subject among the teacher's approved ones, a track, a session count of one to 52
// (the owner's decision of 2026-11-02), a session length of 30, 45 or 60 minutes and a total price in whole piasters of more than
// zero (FR-PROFILE-2 as amended 2026-10-31; ERD §15 rule 36, which the database enforces too).
// Money crosses the wire as `_piasters` integers; formatting is the client's (R-MONEY-1, R-212).
// `create` is keyed, so it carries the kernel's idempotency key. The list answers whether the
// teacher's packages are `published` (the payout state, FR-315); each package answers whether it is
// `frozen`, its track and length fixed by an enrollment (FR-312).
import { z } from 'zod';

import { subjectSummary } from './catalog.js';
import { idempotencyKey } from './idempotency-key.js';
import { moneyAmount, paymentCurrency } from './pricing.js';

/** The lengths a session and a slot may have, in minutes (FR-PROFILE-2, FR-PROFILE-4 as amended). */
export const SESSION_LENGTHS_MINUTES = [30, 45, 60] as const;

export const sessionLengthMinutes = z.literal(SESSION_LENGTHS_MINUTES);

/** ERD `package_track` (ADR 0018 D1). */
export const packageTrack = z.enum(['recitation', 'ijazah_track']);

/** A package's total price as its teacher set it, whole piasters, more than zero (FR-311). */
const teacherPricePiasters = z.int().positive();

/** A price as a student reads it: 0 where it is wholly discounted (006:T061; FR-815). */
export const packagePricePiasters = z.int().nonnegative();

/**
 * The most sessions a package may have (the owner's decision of 2026-11-02): the confirmation
 * generates every session of the enrollment in one transaction (FR-BOOK-4), so the count is bounded.
 */
export const MAX_SESSION_COUNT = 52;

const sessionCount = z.int().min(1).max(MAX_SESSION_COUNT);

/**
 * 002:T209, 003:T135 (SRS DEC-131; ERD §4 `riwayat`): one riwaya of the seeded list, in both
 * languages; a name is data, never a catalogue key.
 */
export const riwayaSummary = z.object({
  id: z.uuid(),
  nameAr: z.string().min(1),
  nameEn: z.string().min(1),
});

/**
 * 003:T135 (SRS DEC-131; Q5 (a), F2): the approved ijazah an ijazah-track package names, and its
 * riwaya from the list when the ijazah has one (an older ijazah the administration has not linked
 * has none yet). Absent on a recitation package and on an older ijazah-track one. Additive.
 */
export const packageIjazah = z.object({
  credentialId: z.uuid(),
  riwaya: riwayaSummary.exactOptional(),
});

/**
 * One of the teacher's packages with a count, a length and a total: a recitation package, or an
 * ijazah-track one created while `programme_enabled` was off. 006:T003 (K-3): unchanged and
 * non-null; `isProgramme` is absent or false on it.
 */
export const teacherFixedPackage = z.object({
  id: z.uuid(),
  subject: subjectSummary,
  track: packageTrack,
  /** 006:T003 (Q-4 (a)): the union's discriminant; an answer may leave it out on this member. */
  isProgramme: z.literal(false).exactOptional(),
  sessionCount,
  sessionDurationMinutes: sessionLengthMinutes,
  price_piasters: teacherPricePiasters,
  /** `packages/money`'s `perSession` of the price over the count (R-212); rounding may give zero. */
  perSession_piasters: z.int().nonnegative(),
  isActive: z.boolean(),
  activeEnrollmentCount: z.int().nonnegative(),
  frozen: z.boolean(),
  /** 003:T135: the ijazah an ijazah-track package names. */
  ijazah: packageIjazah.exactOptional(),
});

/**
 * 006:T003 (ADR 0024, R-503, FR-704): a programme package's session price for each length, whole
 * piasters above zero (ERD section 15 rules 73 and 74). Its count, length and total come at the
 * offer (R-506).
 */
export const programmePrices = z.object({
  m30_piasters: packagePricePiasters,
  m45_piasters: packagePricePiasters,
  m60_piasters: packagePricePiasters,
});

/** The most a teacher may ask for a session, 100 dollars (the owner, 2026-12-16; PR #176 r1 Minor 6). */
export const MAX_PACKAGE_PRICE_USD_CENTS = 10_000;

/** 006:T058 (FR-804, SRS DEC-148): a price as its teacher types it, whole US cents above zero. */
export const packagePriceUsdCents = z.int().positive().max(MAX_PACKAGE_PRICE_USD_CENTS);

/** 006:T073: a price as it is stored and answered; the cap is on what is typed, never on an answer. */
const storedPriceUsdCents = z.int().positive();

/**
 * 006:T058 (FR-804): a programme package's three session prices in US cents (ERD section 15 rule
 * 121). `programmePrices` stays for an app of before: read, it is these at the day's rate; sent, it is
 * refused by name.
 */
export const programmeUsdPrices = z.object({
  m30_usd_cents: packagePriceUsdCents,
  m45_usd_cents: packagePriceUsdCents,
  m60_usd_cents: packagePriceUsdCents,
});

/** 006:T073: the same three as an answer carries them, with no cap. */
export const programmeUsdPricesAnswer = z.object({
  m30_usd_cents: storedPriceUsdCents,
  m45_usd_cents: storedPriceUsdCents,
  m60_usd_cents: storedPriceUsdCents,
});

/** 006:T058 (FR-804): the three in the currency of the teacher's own country, approximate. */
export const programmeEquivalents = z.object({
  m30: moneyAmount,
  m45: moneyAmount,
  m60: moneyAmount,
});

/**
 * 006:T003 (R-503, K-3): a programme package, an `ijazah_track` one created while
 * `programme_enabled` is on: its three prices, and no count, length or total. 006:T028 (B-FA; SRS
 * DEC-116, FR-752, FR-754): or a recitation one created while `recitation_programme_enabled` is on.
 * B-FA lane r2 (2026-12-01, the owner's «لا انا عايز زر التجديد يكون لكل اشتراك»): no renewal switch
 * here any more; it is each enrollment's (`programme.get`, `programme.setRenewal`).
 */
export const teacherProgrammePackage = z.object({
  id: z.uuid(),
  subject: subjectSummary,
  track: packageTrack,
  isProgramme: z.literal(true),
  /** EGP: 006:T058: the dollar prices at the day's rate; on a package of before, as it was typed. */
  prices: programmePrices,
  /** 006:T058: absent on a package of before, inactive until its teacher types them. */
  usdPrices: programmeUsdPricesAnswer.exactOptional(),
  /** 006:T058: answered by `list` alone, beside `usdPrices`. */
  equivalents: programmeEquivalents.exactOptional(),
  isActive: z.boolean(),
  activeEnrollmentCount: z.int().nonnegative(),
  frozen: z.boolean(),
  /** 003:T135: the ijazah an ijazah-track package names. */
  ijazah: packageIjazah.exactOptional(),
});

/**
 * One of the teacher's packages: `list`'s item, and `create`'s and `update`'s answer. 006:T003
 * (R-503, K-3, Q-4 (a)): a union on `isProgramme`, today's package unchanged beside the programme's.
 */
export const teacherPackage = z.discriminatedUnion('isProgramme', [
  teacherFixedPackage,
  teacherProgrammePackage,
]);

/** 006:T058: a currency's units for one dollar × 10^8, `packages/money`'s `RateE8`. */
const rateE8 = z.int().positive();

/**
 * 006:T058 (FR-804): what the editor computes with, through `packages/money`, while a price is typed:
 * the pound's rate for the share, the rate of the currency of the teacher's own country (the pound
 * when it is unknown) for the equivalent, and each discount the teacher shares.
 */
export const packagePricing = z.object({
  egp_rate_e8: rateE8,
  own: z.object({ currency: paymentCurrency, rate_e8: rateE8 }),
  sharedDiscounts: z.array(
    z.object({
      countryCode: z.string().length(2),
      percent: z.int().min(1).max(100),
    }),
  ),
});

/** `teacher.packages.list`'s answer. */
export const packagesListOutput = z.object({
  published: z.boolean(),
  packages: z.array(teacherPackage),
  /** 006:T058: absent while the pound has no rate. */
  pricing: packagePricing.exactOptional(),
});

const packageCreateTerms = z.object({
  /** Deprecated (003:T135, SRS DEC-131): a package carries no subject; unread by the server. */
  subjectId: z.uuid().optional(),
  track: packageTrack,
  /**
   * 003:T135 (Q5 (a), F2): one of the teacher's approved ijazahs, named on an ijazah-track package
   * and on no recitation one; the service refuses another (`CONFLICT`).
   */
  credentialId: z.uuid().optional(),
  /** Set on today's package; absent on a programme package (006:T003). */
  sessionCount: sessionCount.optional(),
  sessionDurationMinutes: sessionLengthMinutes.optional(),
  price_piasters: teacherPricePiasters.optional(),
  /** Deprecated (006:T058, FR-804): EGP prices, refused by name (`dollar_prices_required`). */
  prices: programmePrices.optional(),
  /** 006:T058: a programme package's three prices in US cents, on either track. */
  usdPrices: programmeUsdPrices.optional(),
  isActive: z.boolean(),
  idempotencyKey,
});

/**
 * 006:T003 (R-503, FR-704): a package has its count, length and price, or a programme package's
 * three prices and none of the three; 006:T028 (FR-752): on either track. Which one the track's
 * switch allows is the service's (`programme_enabled`, `recitation_programme_enabled`); a mixed
 * shape is refused here. 006:T058: the three prices are in dollars; EGP ones pass here, so that the
 * service refuses them by name.
 */
function hasOneShape(terms: z.infer<typeof packageCreateTerms>): boolean {
  const fixed = [terms.sessionCount, terms.sessionDurationMinutes, terms.price_piasters];
  if (terms.prices === undefined && terms.usdPrices === undefined)
    return fixed.every((value) => value !== undefined);
  return fixed.every((value) => value === undefined);
}

export const packagesCreateInput = packageCreateTerms.refine(hasOneShape, {
  message: 'A package has its count, length and price, or a programme package its three prices.',
});

/**
 * 006:T034 (B-FA; FR-764; SRS DEC-94's second note; the owner's «ايوة صح», 2026-12-01): every new
 * package is a programme package (its three prices; the old shape refused `VALIDATION_FAILED` on
 * `prices`), and `teacher.packages.create` is refused `CONFLICT` with this code on `track` while the
 * track's creation switch is off (`programme_enabled`, `recitation_programme_enabled`). Additive.
 */
// 003:T135 (ERD §4 row 106): `ijazah_not_approved` on `credentialId`, a credential that is not one of the
// teacher's approved ijazahs. Additive.
// 006:T058 (FR-804): `dollar_prices_required` on `prices` (`VALIDATION_FAILED`), prices typed in EGP;
// `rate_missing` on `usdPrices` (`CONFLICT`), the pound has no exchange rate yet. Additive.
export const packageCreateRefusal = z.enum([
  'package_creation_off',
  'ijazah_not_approved',
  'dollar_prices_required',
  'rate_missing',
]);

/**
 * 006:T003 (FR-701, SRS DEC-110, the owner's Q-3 (a)(a); lane b's T002): `teacher.packages.update`
 * refuses reactivating an old-style ijazah-track package while `programme_enabled` is on, a
 * `CONFLICT` with this code on `isActive`; turning the switch off reactivates none. 006:T034 (B-FA;
 * FR-764; the owner's «لا مينفعش يفتحها», 2026-12-01): and any inactive package's reactivation while
 * its track's creation switch is off, `package_creation_off` on `isActive`. Additive. 006:T058
 * (FR-804): and one whose three prices are still in EGP, `dollar_prices_required` on `isActive`, unless
 * the same edit types them in dollars. Additive.
 */
export const packageReactivationRefusal = z.enum([
  'programme_switch_on',
  'package_creation_off',
  'dollar_prices_required',
]);

/** The subject never changes; the service refuses track and length on a frozen package. */
export const packagesUpdateInput = z.object({
  packageId: z.uuid(),
  sessionCount: sessionCount.optional(),
  track: packageTrack.optional(),
  sessionDurationMinutes: sessionLengthMinutes.optional(),
  price_piasters: teacherPricePiasters.optional(),
  /** Deprecated (006:T058, FR-804): EGP prices, refused by name (`dollar_prices_required`). */
  prices: programmePrices.optional(),
  /** 006:T058: a programme package's three prices in US cents; the service refuses them on any other. */
  usdPrices: programmeUsdPrices.optional(),
  isActive: z.boolean().optional(),
});

export type SessionLengthMinutes = z.infer<typeof sessionLengthMinutes>;
export type PackageTrack = z.infer<typeof packageTrack>;
export type TeacherPackage = z.infer<typeof teacherPackage>;
export type TeacherFixedPackage = z.infer<typeof teacherFixedPackage>;
export type TeacherProgrammePackage = z.infer<typeof teacherProgrammePackage>;
export type ProgrammePrices = z.infer<typeof programmePrices>;
export type ProgrammeUsdPrices = z.infer<typeof programmeUsdPrices>;
export type ProgrammeEquivalents = z.infer<typeof programmeEquivalents>;
export type PackagePricing = z.infer<typeof packagePricing>;
export type PackageReactivationRefusal = z.infer<typeof packageReactivationRefusal>;
export type PackagesListOutput = z.infer<typeof packagesListOutput>;
export type PackagesCreateInput = z.infer<typeof packagesCreateInput>;
export type PackagesUpdateInput = z.infer<typeof packagesUpdateInput>;

// 003:T113 (SRS DEC-88, FR-PROFILE-2 as amended): the package editor's average-price hint.

/**
 * `teacher.packages.averagePrice`'s input: the track and the session length the editor has chosen.
 * Strict: an input that also names a gender or a teacher is refused, never quietly read (Q-T113-adv).
 */
export const packagesAveragePriceInput = z
  .object({
    track: packageTrack,
    sessionDurationMinutes: sessionLengthMinutes,
  })
  .strict();

/**
 * Its answer: the average price per session of the other teachers' published packages on that
 * track and length, absent when fewer than three such teachers have one. It names no teacher.
 * 006:T058 (FR-804, DEC-88 as amended): in dollars, with its equivalent in the currency of the
 * teacher's own country, absent while the pound has no rate, as the EGP amount is.
 */
export const packagesAveragePriceOutput = z.object({
  averagePerSession_usd_cents: z.int().positive().optional(),
  averageEquivalent: moneyAmount.optional(),
  averagePerSession_piasters: z.int().nonnegative().optional(),
  /** 002:T220: `price_average_min_teachers` as it is now, for the app's words; always answered. */
  minTeachers: z.int().min(2).max(100).optional(),
});

/**
 * The setting `price_average_min_teachers` (SRS §3.14, DEC-88; Q-T113-k): the fewest other teachers
 * the average is shown over, a whole number from 2 to 100 (seed 3): at least 2, so no single teacher's
 * price is shown (the reviewer's bound, DEC-88).
 */
export const priceAverageMinTeachers = z.int().min(2).max(100);

export type PackagesAveragePriceInput = z.infer<typeof packagesAveragePriceInput>;
export type PackagesAveragePriceOutput = z.infer<typeof packagesAveragePriceOutput>;
export type PackageCreateRefusal = z.infer<typeof packageCreateRefusal>;
export type RiwayaSummary = z.infer<typeof riwayaSummary>;
export type PackageIjazah = z.infer<typeof packageIjazah>;
