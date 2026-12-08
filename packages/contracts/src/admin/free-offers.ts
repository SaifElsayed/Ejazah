// 006:T025 of specs/006-programme (B-FA; SRS DEC-115; FR-735 to FR-737, FR-759; the conflict
// check's §2.5 and §2.7; the owner's Q-1 (a), Q-2 (c), Q-12 (a), Q-14 (a) of 2026-12-01): the
// administrator surface's `freeOffers` namespace, a track's free assessment offer.
//
// `freeOffers.list`: every offer, newest first, with its period, its end and the numbers it started
// with. `freeOffers.start`: a new offer of a track (the typed word, either language's, checked
// here; the period mode and days and the optional end date stored on the row), refused
// `free_offer_open` while the track has an open one and `assessment_fee_unset` while the track's
// fee is 0. `freeOffers.end`: the track's open offer ended by hand (the typed word), refused
// `free_offer_not_open`. Both keyed, each with its audit entry (`free_offer.started`,
// `free_offer.ended`) carrying the numbers. `.returnAllowance` and `.countAgain`: an
// administrator's correction of one student's free assessment, with a reason, audited on the
// enrollment. Every refusal answers `CONFLICT` with its cause as `details.cause`. Additive only once
// merged (R-API-9).
import { z } from 'zod';

import { idempotencyKey } from '../idempotency-key.js';
import { calendarDate } from '../onboarding.js';
import { packageTrack } from '../packages.js';
import { adminReason } from './admins.js';

/** ERD `free_offer_period_mode` (the owner's Q-2 (c)): the offer's period, chosen at its turn-on. */
export const freeOfferPeriodMode = z.enum(['same_day_for_all', 'days_from_signup', 'none']);

/** ERD `free_offer_end_reason`: ended by an administrator, or by its end date. */
export const freeOfferEndReason = z.enum(['admin', 'end_date']);

/** The period's days, 1 to 365 (ERD §15 rule 88). */
export const FREE_OFFER_PERIOD_DAYS_MAX = 365;

/**
 * The period chosen in the turn-on dialog: `none`, or a mode with its days (rule 88: the days are
 * set exactly when the mode is not `none`).
 */
export const freeOfferPeriod = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('none') }),
  z.strictObject({
    mode: z.enum(['same_day_for_all', 'days_from_signup']),
    days: z.int().min(1).max(FREE_OFFER_PERIOD_DAYS_MAX),
  }),
]);

/** The count, the days between two free assessments and the daily cap in force at the turn-on. */
export const freeOfferNumbers = z.object({
  count: z.int().min(1),
  everyDays: z.int().min(0),
  dailyCap: z.int().min(0),
});

/** One offer, as the list and the switch answer it. */
export const freeOfferItem = z.object({
  offerId: z.uuid(),
  track: packageTrack,
  startedAt: z.iso.datetime(),
  startedBy: z.uuid(),
  /** The end date typed in the turn-on dialog, if any. */
  endsAt: z.iso.datetime().nullable(),
  endedAt: z.iso.datetime().nullable(),
  /** The administrator who ended it; null while open and for an end at the end date. */
  endedBy: z.uuid().nullable(),
  endReason: freeOfferEndReason.nullable(),
  periodMode: freeOfferPeriodMode,
  /** Null exactly for `none`. */
  periodDays: z.int().min(1).max(FREE_OFFER_PERIOD_DAYS_MAX).nullable(),
  startedWith: freeOfferNumbers,
  /**
   * B-FA lane x (T031; Q-a2, the owner's «موافق», 2026-12-01): the display names of `startedBy` and
   * `endedBy` (null where `endedBy` is), so the row reads «انتهى في تاريخ النهاية الذي حدده <name>».
   * Additive (R-API-9).
   */
  startedByName: z.string().optional(),
  endedByName: z.string().nullable().optional(),
});

/** A page starts after this offer, in the list's order (newest first). */
export const freeOffersListCursor = z.uuid();

export const freeOffersListInput = z.strictObject({ cursor: freeOffersListCursor.optional() });

export const freeOffersListOutput = z.object({
  items: z.array(freeOfferItem),
  /** Present while more offers follow the page. */
  nextCursor: freeOffersListCursor.optional(),
});

/**
 * The typed word of the turn-on (FR-736), in the panel's language (Q-f6, the owner's follow-up of
 * 2026-12-01): either language's word for this action, nothing else.
 */
export const freeOfferStartWord = z.enum(['تشغيل', 'turn on']);

/** The typed word of the turn-off (FR-736), in either language (Q-f6). */
export const freeOfferEndWord = z.enum(['إيقاف', 'turn off']);

export const freeOffersStartInput = z.strictObject({
  track: packageTrack,
  confirmation: freeOfferStartWord,
  period: freeOfferPeriod,
  /**
   * The optional end date (the owner's Q-1 (a)): the last Cairo day the offer is open, a calendar
   * date as the dialog shows it (R-TIME-6: the server's clock decides the instant); the offer ends at
   * that day's end, which must lie after the turn-on.
   */
  endsOn: calendarDate.optional(),
  idempotencyKey,
});

export const freeOffersEndInput = z.strictObject({
  track: packageTrack,
  confirmation: freeOfferEndWord,
  idempotencyKey,
});

/** `freeOffers.start`'s and `.end`'s answer: the offer as it now is. */
export const freeOffersSwitchOutput = freeOfferItem;

/** `freeOffers.start`'s refusals (FR-735, FR-736). */
export const freeOffersStartRefusal = z.enum(['free_offer_open', 'assessment_fee_unset']);

/** `freeOffers.end`'s refusal. */
export const freeOffersEndRefusal = z.enum(['free_offer_not_open']);

/** `freeOffers.returnAllowance` and `.countAgain`: one student's free assessment, by its enrollment. */
export const freeOffersAllowanceInput = z.strictObject({
  enrollmentId: z.uuid(),
  reason: adminReason,
  idempotencyKey,
});

/** The free assessment's return as it now is: null when it is counted. */
export const freeOffersAllowanceOutput = z.object({
  returnedAt: z.iso.datetime().nullable(),
});

/**
 * `.returnAllowance` refused on a free assessment already returned, `.countAgain` on one that is
 * counted; a programme that is not a free assessment answers NOT_FOUND.
 */
export const freeOffersAllowanceRefusal = z.enum(['already_returned', 'not_returned']);

export type FreeOfferPeriodMode = z.infer<typeof freeOfferPeriodMode>;
export type FreeOfferEndReason = z.infer<typeof freeOfferEndReason>;
export type FreeOfferPeriod = z.infer<typeof freeOfferPeriod>;
export type FreeOfferNumbers = z.infer<typeof freeOfferNumbers>;
export type FreeOfferItem = z.infer<typeof freeOfferItem>;
export type FreeOffersListInput = z.infer<typeof freeOffersListInput>;
export type FreeOffersListOutput = z.infer<typeof freeOffersListOutput>;
export type FreeOffersStartInput = z.infer<typeof freeOffersStartInput>;
export type FreeOffersEndInput = z.infer<typeof freeOffersEndInput>;
export type FreeOffersSwitchOutput = z.infer<typeof freeOffersSwitchOutput>;
export type FreeOffersStartRefusal = z.infer<typeof freeOffersStartRefusal>;
export type FreeOffersEndRefusal = z.infer<typeof freeOffersEndRefusal>;
export type FreeOffersAllowanceInput = z.infer<typeof freeOffersAllowanceInput>;
export type FreeOffersAllowanceOutput = z.infer<typeof freeOffersAllowanceOutput>;
export type FreeOffersAllowanceRefusal = z.infer<typeof freeOffersAllowanceRefusal>;
