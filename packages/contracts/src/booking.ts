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
 * 006:T040 (B-MW lane d; owner-decisions §H 52 (3), Q-d2 (a)): the most sessions a student may prefer,
 * the offer's most (`programme.ts`' `MAX_PROGRAMME_SESSION_COUNT`, equal by `checkout.spec.ts`;
 * `checkout.ts` cannot import `programme.ts`, which imports it).
 */
export const MAX_PREFERRED_SESSION_COUNT = 200;

/**
 * 006:T040 (§H 52 (3), Q-d2 (a); the owner's Q-9; SRS DEC-121): the student's preferences at the
 * hold, information only for the teacher's offer and never binding: a length the offer may take
 * and a count of 1 to the offer's most, each optional. A recitation count above 4 × the times chosen
 * is the server's refusal (`preferred_count_above_month`), which knows the track.
 */
export const holdPreferences = z.object({
  durationMinutes: sessionLengthMinutes.optional(),
  sessionCount: z.int().min(1).max(MAX_PREFERRED_SESSION_COUNT).optional(),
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
  // 006:T040 (§H 52 (3); Q-9): a recitation programme's preferred count above 4 × the times chosen.
  // Additive.
  'preferred_count_above_month',
]);

/**
 * `booking.slots`' answer: the teacher's zone, and the offerable slots, empty when none is.
 * 006:T039: `maxWeeklyTimes`, the most times the sheet lets the student pick: the track's cap (one
 * while the switch is off), and at most the distinct days among the offered slots; 0 with none.
 * Optional, so an answer of a server before it still parses: absent reads as one time (R-API-9).
 */
export const bookingSlotsOutput = z.object({
  teacherTimezone: timeZone,
  slots: z.array(bookingSlot),
  maxWeeklyTimes: z.int().min(0).max(MAX_WEEKLY_TIMES).optional(),
});

export type SessionPreview = z.infer<typeof sessionPreview>;
export type BookingSlotsInput = z.infer<typeof bookingSlotsInput>;
export type BookingSlot = z.infer<typeof bookingSlot>;
export type BookingSlotsOutput = z.infer<typeof bookingSlotsOutput>;
export type WeeklyTimesRefusal = z.infer<typeof weeklyTimesRefusal>;
