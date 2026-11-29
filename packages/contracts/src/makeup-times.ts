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
 * time, or fewer than `makeup_times_minimum` would stay.
 */
export const makeupTimesDeleteRefusalCause = z.enum(['makeup_time_booked', 'makeup_times_minimum']);

/**
 * Why `teacher.slots.create` was refused, as `CONFLICT`'s `details.cause`: the teacher keeps fewer
 * than `makeup_times_minimum` make-up times (Q-7 (a)).
 */
export const slotsCreateRefusalCause = z.enum(['makeup_times_required']);

export type MakeupTime = z.infer<typeof makeupTime>;
export type MakeupTimesListOutput = z.infer<typeof makeupTimesListOutput>;
export type MakeupTimesCreateInput = z.infer<typeof makeupTimesCreateInput>;
export type MakeupTimesDeleteInput = z.infer<typeof makeupTimesDeleteInput>;
export type MakeupTimesDeleteOutput = z.infer<typeof makeupTimesDeleteOutput>;
export type MakeupTimesDeleteRefusalCause = z.infer<typeof makeupTimesDeleteRefusalCause>;
export type SlotsCreateRefusalCause = z.infer<typeof slotsCreateRefusalCause>;
