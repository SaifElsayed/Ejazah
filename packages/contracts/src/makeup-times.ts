// 003:T129 (SRS DEC-111, FR-PROFILE-4 and FR-PROFILE-9 as amended; B-MK's conflict check §2.2,
// Q-1 (a), Q-7 (a), Q-11 (a)): the `teacher.makeupTimes` namespace of the user surface, a teacher's
// weekly make-up-only times.
//
// A make-up time is a weekly slot's shape (`slots.ts`): a day of the week (0–6, 0 = Sunday), a local
// start `HH:MM` and a length of 30, 45 or 60 minutes, in the teacher's zone at creation, so the zone
// is on every output and on no input (R-TIME-3, R-TIME-6). Package booking never reads one. `list`
// names, beside each time, the local date of its next booked make-up (none: null), and the minimum
// the teacher keeps (`makeup_times_minimum`) before a new weekly slot is saved. `create` is keyed.
// Every refusal is an existing code (Q-11 (a)): an overlap `SLOT_OVERLAP`; a delete `CONFLICT` with
// a cause below.
import { z } from 'zod';

import { idempotencyKey } from './idempotency-key.js';
import { calendarDate, timeZone } from './onboarding.js';
import { sessionLengthMinutes } from './packages.js';
import { slotDayOfWeek, slotStartTimeLocal } from './slots.js';

/** One of the teacher's kept make-up times: `list`'s item and `create`'s answer. */
export const makeupTime = z.object({
  id: z.uuid(),
  dayOfWeek: slotDayOfWeek,
  startTimeLocal: slotStartTimeLocal,
  durationMinutes: sessionLengthMinutes,
  timezone: timeZone,
  /** The local date, in `timezone`, of the earliest `scheduled` make-up booked on it; null for none. */
  nextBooked: calendarDate.nullable(),
});

/**
 * `teacher.makeupTimes.list`'s answer: the kept times, the minimum before a new weekly slot is saved
 * (`makeup_times_minimum`), and whether students see the teacher (the visibility predicate's answer,
 * as `teacher.slots.list`'s `published`; FR-315).
 */
export const makeupTimesListOutput = z.object({
  times: z.array(makeupTime),
  minimum: z.int().min(1),
  published: z.boolean(),
});

export const makeupTimesCreateInput = z.object({
  dayOfWeek: slotDayOfWeek,
  startTimeLocal: slotStartTimeLocal,
  durationMinutes: sessionLengthMinutes,
  idempotencyKey,
});

export const makeupTimesDeleteInput = z.object({ id: z.uuid() });

export const makeupTimesDeleteOutput = z.object({});

/**
 * Why a delete was refused, as `CONFLICT`'s `details.cause`: a `scheduled` make-up is booked on the
 * time, fewer than `makeup_times_minimum` would stay, or (T156, SRS DEC-195) an open weekly time
 * would keep fewer than that as long as itself. An app of before T156 says its generic failure.
 */
export const makeupTimesDeleteRefusalCause = z.enum([
  'makeup_time_booked',
  'makeup_times_minimum',
  'makeup_times_for_weekly',
]);

/**
 * Why `teacher.slots.create` was refused, as `CONFLICT`'s `details.cause`: the teacher keeps fewer
 * than `makeup_times_minimum` make-up times (Q-7 (a)), each at least as long as the new time (T156);
 * `teacher.slots.update` the same, of a time opened again or made longer.
 */
export const slotsCreateRefusalCause = z.enum(['makeup_times_required']);

export type MakeupTime = z.infer<typeof makeupTime>;
export type MakeupTimesListOutput = z.infer<typeof makeupTimesListOutput>;
export type MakeupTimesCreateInput = z.infer<typeof makeupTimesCreateInput>;
export type MakeupTimesDeleteInput = z.infer<typeof makeupTimesDeleteInput>;
export type MakeupTimesDeleteOutput = z.infer<typeof makeupTimesDeleteOutput>;
export type MakeupTimesDeleteRefusalCause = z.infer<typeof makeupTimesDeleteRefusalCause>;
export type SlotsCreateRefusalCause = z.infer<typeof slotsCreateRefusalCause>;

/** `makeup_times_minimum`'s most (SRS §3.14, DEC-111: «count, 1 to 7»). */
const MAKEUP_TIMES_MINIMUM_MAX = 7;

/** `makeup_time_horizon_days`' most (SRS §3.14, DEC-111: «days, 1 to 28»). */
const MAKEUP_TIME_HORIZON_DAYS_MAX = 28;

/**
 * The setting `makeup_times_minimum` (SRS §3.14, DEC-111; seed 2): the fewest make-up times a teacher
 * keeps before a new weekly slot is saved, and below which none is deleted, a whole count from 1 to
 * 7. The read site's schema: catalog reads it, and the settings registry imports it from here.
 */
export const makeupTimesMinimum = z.int().min(1).max(MAKEUP_TIMES_MINIMUM_MAX);

/**
 * The setting `makeup_time_horizon_days` (SRS §3.14, DEC-111; seed 14): the days of occurrences a
 * student is shown from the first-session lead on, a whole number from 1 to 28. Read by the
 * remedy's offer and options (T130); the settings registry imports it from here.
 */
export const makeupTimeHorizonDays = z.int().min(1).max(MAKEUP_TIME_HORIZON_DAYS_MAX);

/** `makeup_fallback_lookback_days`' most (SRS §3.14, DEC-111: «days, 1 to 365»). */
const MAKEUP_FALLBACK_LOOKBACK_DAYS_MAX = 365;

/**
 * 003:T134 (the owner's Q-p-4 (a) of 2026-11-29; SRS §3.14; seed 30): the days back the teacher's
 * record on the panel counts the remedies that fell back from his make-up times to the proposal
 * (`users.get`'s `makeupTimes.fallbacks`), a whole number from 1 to 365. Read by verification's
 * user directory; the settings registry imports it from here.
 */
export const makeupFallbackLookbackDays = z.int().min(1).max(MAKEUP_FALLBACK_LOOKBACK_DAYS_MAX);
