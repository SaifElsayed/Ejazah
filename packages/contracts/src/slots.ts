// T016: the `teacher.slots` namespace of the user surface (specs/003-booking/contracts/
// app-surface.md "`teacher.slots` — catalog"; FR-313, FR-314, FR-317, FR-318).
//
// A weekly slot is a day of the week (0–6, 0 = Sunday, as Postgres `EXTRACT(DOW)`), a local start
// `HH:MM` and a length of 30, 45 or 60 minutes (FR-PROFILE-4 as amended 2026-10-31; ERD §15 rules 37
// and 38). It is wall-clock time read in the slot's zone, never an instant (R-TIME-3): the zone is
// the teacher's at creation, written by the service, so it is on every output and on no input
// (contracts/README.md "Time", R-TIME-6). `create` is keyed, so it carries the idempotency key.
import { z } from 'zod';

import { idempotencyKey } from './idempotency-key.js';
import { calendarDate, timeZone } from './onboarding.js';
import { sessionLengthMinutes } from './packages.js';

/** `availability_slots.day_of_week`: 0–6, 0 = Sunday. */
export const slotDayOfWeek = z.int().min(0).max(6);

/** A slot's local start on the 24-hour clock, `HH:MM`, with no zone and no seconds. */
export const slotStartTimeLocal = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** `booked` is in use (R-207) and `disabled` inactive; derived, never stored. */
export const slotState = z.enum(['free', 'booked', 'disabled']);

/** One of the teacher's slots, with its own zone: `list`'s item, and `create`'s and `update`'s answer. */
export const teacherSlot = z.object({
  id: z.uuid(),
  dayOfWeek: slotDayOfWeek,
  startTimeLocal: slotStartTimeLocal,
  durationMinutes: sessionLengthMinutes,
  timezone: timeZone,
  isActive: z.boolean(),
  state: slotState,
  /**
   * 006:T028 (B-FA; the owner's addition 2, «موافق عالكل»): while a recitation renewal holds the slot,
   * the student's name and the renewal's window's end; the slot cannot be moved or turned off
   * before it (`SLOT_IN_USE`, cause `renewal_open`). Absent otherwise. Additive.
   */
  renewalHold: z.object({ studentName: z.string(), until: z.iso.datetime() }).exactOptional(),
  /**
   * B-MW lane h, Q-h1 (owner-decisions §H 66 (1); lane f's Q-f2): while a time request awaiting its
   * answer proposes the slot, the end of its window (`answer_due_at`); null when it has none (a
   * next-month request, open until the renewal opens, or a window paused by a suspension). The
   * schedule's colour «محجوز مؤقتًا – طلب في انتظار الرد». Absent otherwise. Additive.
   */
  requestHold: z.object({ until: z.iso.datetime().nullable() }).exactOptional(),
  /**
   * 002:T245 (diff E G4; the owner's yes, round 2, 1): on a `booked` slot a confirmed enrollment
   * meets on, its student and the date of its last session, for «يكمل {الطالب} حلقاته عليه حتى …». A
   * deleted student has no name (`deleted`, FR-426). Absent on a free or a disabled slot, on one
   * held by an unpaid booking alone, and from an older server. Additive (R-API-9).
   */
  booking: z
    .object({
      student: z.object({ displayNameOrNull: z.string().nullable(), deleted: z.boolean() }),
      until: calendarDate,
    })
    .exactOptional(),
});

/**
 * `teacher.slots.list`'s answer: whether students see the teacher's slots (the visibility
 * predicate's answer, as `teacher.packages.list`'s `published`; T069, FR-315), the teacher's zone and
 * the slots.
 */
export const slotsListOutput = z.object({
  published: z.boolean(),
  timezone: timeZone,
  slots: z.array(teacherSlot),
});

export const slotsCreateInput = z.object({
  dayOfWeek: slotDayOfWeek,
  startTimeLocal: slotStartTimeLocal,
  durationMinutes: sessionLengthMinutes,
  idempotencyKey,
});

/** The service refuses the day, the start and the length while the slot is in use (FR-318). */
export const slotsUpdateInput = z.object({
  slotId: z.uuid(),
  dayOfWeek: slotDayOfWeek.optional(),
  startTimeLocal: slotStartTimeLocal.optional(),
  durationMinutes: sessionLengthMinutes.optional(),
  isActive: z.boolean().optional(),
});

export type SlotState = z.infer<typeof slotState>;
export type TeacherSlot = z.infer<typeof teacherSlot>;
export type SlotsListOutput = z.infer<typeof slotsListOutput>;
export type SlotsCreateInput = z.infer<typeof slotsCreateInput>;
export type SlotsUpdateInput = z.infer<typeof slotsUpdateInput>;
