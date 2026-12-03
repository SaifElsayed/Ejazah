// 006:T039 of specs/006-programme (ADR 0028 D1; SRS DEC-121; owner-decisions §F): an enrollment's
// weekly times as sessions' remedy paths read them. A make-up stays per session, and «the enrollment's
// slot in another week» is now any of its current times (`EnrollmentTerms.slotIds`); a proposal's
// local date names its time by its weekday, since two current times never share a day (ERD §15 rule
// 95, read in the teacher's zone, the zone the dates are written in).
import { dateColumnOf, type LocalDate } from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { SlotRow } from '../catalog/index.js';
import { type EnrollmentTerms, weeklySlotIdsOf } from './enrollment-side.port.js';

/** What a weekly time is matched to a date by: its weekday (catalog's `SlotRow` has it). */
export interface WeeklyTime {
  readonly dayOfWeek: number;
}

/**
 * The enrollment's current weekly times, in the student's order, each read through catalog's entry
 * one at a time on the caller's transaction (under the caller's locks, when it holds them).
 */
export async function weeklyTimesOf<Slot extends WeeklyTime = SlotRow>(
  tx: Transaction,
  terms: Pick<EnrollmentTerms, 'slotId' | 'slotIds'>,
  slotOf: (tx: Transaction, slotId: string) => Promise<Slot | null>,
): Promise<Slot[]> {
  const slots: Slot[] = [];
  for (const slotId of weeklySlotIdsOf(terms)) {
    const slot = await slotOf(tx, slotId);
    // `enrollments.slot_id` and `enrollment_slots.slot_id` are foreign keys to the slot (ERD).
    if (slot === null) throw new Error('sessions: an enrollment without its slot');
    slots.push(slot);
  }
  return slots;
}

/**
 * 006:T041 (Q-e1-2; owner-decisions §H 59 group 3, §H 61): the enrollment's replaced weekly times that
 * stay held (`EnrollmentTerms.heldSlotIds`), each read through catalog's entry as `weeklyTimesOf`
 * reads the current ones. Never offered: only a date already on one reads it.
 */
export async function heldTimesOf<Slot extends WeeklyTime = SlotRow>(
  tx: Transaction,
  terms: Pick<EnrollmentTerms, 'heldSlotIds'>,
  slotOf: (tx: Transaction, slotId: string) => Promise<Slot | null>,
): Promise<Slot[]> {
  const slots: Slot[] = [];
  for (const slotId of terms.heldSlotIds ?? []) {
    const slot = await slotOf(tx, slotId);
    if (slot === null) throw new Error('sessions: an enrollment without its slot');
    slots.push(slot);
  }
  return slots;
}

/**
 * The weekly time `localDate` falls on: a current time on its weekday; else (006:T041, Q-e1-2) a
 * replaced time still held on it, where a session left on the old time stands after a swap; else the
 * one current time of a one-time enrollment.
 */
export function weeklyTimeOn<Slot extends WeeklyTime>(
  slots: readonly Slot[],
  localDate: LocalDate,
  held: readonly Slot[] = [],
): Slot {
  const weekday = dateColumnOf(localDate).getUTCDay();
  const slot =
    slots.find(({ dayOfWeek }) => dayOfWeek === weekday) ??
    held.find(({ dayOfWeek }) => dayOfWeek === weekday);
  if (slot !== undefined) return slot;
  const [only] = slots;
  if (slots.length === 1 && only !== undefined) return only;
  throw new Error('sessions: a date on no weekly time of its enrollment');
}
