// T031: the `booking` namespace of the user surface (specs/003-booking/contracts/app-surface.md
// "`booking` — the booking sheet"; FR-350, FR-386, R-205).
//
// `booking.slots` answers the slots of a package's teacher the student may book: active, of exactly
// the package's length, neither held nor occupied, and not overlapping the student's own sessions
// (FR-350, R-205). The input names the package and never who asks (R-GENDER-4). A slot is
// wall-clock time in the teacher's zone (R-TIME-3); each carries the first and last session the
// student would get if confirmed now, by FR-368's rule (FR-386), as a local date with the UTC
// instant it starts at, so the phone shows both zones (R-TIME-6). The checkout reuses the preview.
import { z } from 'zod';

import { calendarDate, timeZone } from './onboarding.js';
import { sessionLengthMinutes } from './packages.js';
import { slotDayOfWeek, slotStartTimeLocal } from './slots.js';

/** A session the student would get: its local date in the slot's zone, and the instant it starts. */
export const sessionPreview = z.object({
  localDate: calendarDate,
  startsAt: z.iso.datetime(),
});

export const bookingSlotsInput = z.object({ packageId: z.uuid() });

/**
 * One offerable slot of the booking sheet, with its two previews (FR-386). 006:T003
 * (app-surface.md, `booking.slots` changed; FR-701, R-504, U-1): for a programme package, every
 * active weekly time at least as long as the assessment (`assessment_duration_minutes`), each with
 * its own length, its one session as both previews, and none overlapping the student's own active
 * programme's weekly time. No field changes.
 */
export const bookingSlot = z.object({
  slotId: z.uuid(),
  dayOfWeek: slotDayOfWeek,
  startTimeLocal: slotStartTimeLocal,
  /** The slot's length; for a programme package, at least the assessment's (006:T003). */
  durationMinutes: sessionLengthMinutes,
  firstSession: sessionPreview,
  lastSession: sessionPreview,
});

// 006:T039 (B-MW lane c1; SRS DEC-121; FR-766 to FR-768; ADR 0028 D2, D5): one to seven weekly times.

/** The most weekly times an enrollment takes: the caps' ceiling, SRS §3.14's «1 to 7» (DEC-121). */
export const MAX_WEEKLY_TIMES = 7;

/** The weekly times a booking takes: one to seven slots, each once, in the order the student chose. */
export const weeklySlotIds = z
  .array(z.uuid())
  .min(1)
  .max(MAX_WEEKLY_TIMES)
  .refine((ids) => new Set(ids).size === ids.length, { message: 'A slot is named twice' });

/**
 * 006:T040 (§H 52 (3), Q-d2 (a); the owner's Q-9; SRS DEC-121): the student's preferences at the
 * hold, information only for the teacher's offer and never binding: a length the offer may take,
 * optional. 006:T042 (owner-decisions §H 58, the owner's «Approve all» of 2026-12-03): the count
 * preference is removed on both tracks; a recitation offer is 4 × N, an ijazah one the teacher's.
 */
export const holdPreferences = z.object({
  durationMinutes: sessionLengthMinutes.optional(),
});

/**
 * A booking's `CONFLICT` causes for its weekly times (`details.cause`): two on one day in the
 * teacher's zone; more than the track's cap or the teacher's free days; more than one while the
 * switch «تعدد المواعيد» is off; times of two zones. A taken time stays `SLOT_TAKEN`, its id in
 * `details.slotId`.
 */
export const weeklyTimesRefusal = z.enum([
  'weekly_times_same_day',
  'weekly_times_above_cap',
  'weekly_times_disabled',
  'weekly_times_mixed_zones',
  // 006:T040's `preferred_count_above_month` removed by 006:T042 with the count preference (§H 58,
  // the owner's «Approve all» of 2026-12-03).
]);

/**
 * `booking.slots`' answer: the teacher's zone, and the offerable slots, empty when none is.
 * 006:T039: `maxWeeklyTimes`, the most times the sheet lets the student pick: the track's cap (one
 * while the switch is off), and at most the distinct days among the offered slots; 0 with none.
 * Optional, so an answer of a server before it still parses: absent reads as one time (R-API-9).
 * 002:T235 (st43; the owner, 2026-12-19): `offerHours`, on a programme package, the hours the
 * teacher has to send the offer after the assessment, which the sheet says. Additive (R-API-9).
 * 006:T079 (SRS DEC-183): `programme_offer_limit_hours`; absent while the offer's time is open.
 */
export const bookingSlotsOutput = z.object({
  teacherTimezone: timeZone,
  slots: z.array(bookingSlot),
  maxWeeklyTimes: z.int().min(0).max(MAX_WEEKLY_TIMES).optional(),
  offerHours: z.int().positive().optional(),
});

export type SessionPreview = z.infer<typeof sessionPreview>;
export type BookingSlotsInput = z.infer<typeof bookingSlotsInput>;
export type BookingSlot = z.infer<typeof bookingSlot>;
export type BookingSlotsOutput = z.infer<typeof bookingSlotsOutput>;
export type WeeklyTimesRefusal = z.infer<typeof weeklyTimesRefusal>;
