// 006:T044 (B-MW lane f; SRS DEC-121, DEC-122; FR-771, FR-772; owner-decisions §A 2, §B 7, §H 45,
// §H 54 to §H 56): the offer form's weekly times as pure rules. The teacher keeps the student's times,
// removes some (at least one kept) or swaps one to a free regular time of his on a day no other kept
// time has (the teacher's zone, the slot's stored day; the swapped time's own day counts as free). The
// count of a recitation offer is fixed at 4 × N, N the kept times; an ijazah offer's months are
// ⌈count ÷ 4N⌉, each of 4N sessions, the last the remainder, as `packages/money` counts them.
import type { ProgrammeOfferTerms } from '@ijazah/contracts';
import { RECITATION_SESSIONS_PER_WEEKLY_TIME } from '@ijazah/contracts';
import { programmeMonthCount, programmeMonthSessions } from '@ijazah/money';

/** One swap of the offer: a time the student chose to one of the teacher's free times. */
/** One weekly time as the offer’s reads show it (`programme.get` `offerTerms.times`). */
export type ProgrammeWeeklyTime = NonNullable<ProgrammeOfferTerms['times']>[number];

export interface OfferSwap {
  readonly fromSlotId: string;
  readonly toSlotId: string;
}

/** The offer's choices on the student's times: those removed and those swapped. */
export interface OfferTimesChoice {
  readonly removed: readonly string[];
  readonly swaps: readonly OfferSwap[];
}

/** The times the offer keeps, a swapped time in its new place, in the student's order. */
export function keptTimesOf(
  times: readonly ProgrammeWeeklyTime[],
  freeTimes: readonly ProgrammeWeeklyTime[],
  choice: OfferTimesChoice,
): readonly ProgrammeWeeklyTime[] {
  return times.flatMap((time) => {
    if (choice.removed.includes(time.slotId)) return [];
    const swap = choice.swaps.find(({ fromSlotId }) => fromSlotId === time.slotId);
    if (swap === undefined) return [time];
    return freeTimes.filter(({ slotId }) => slotId === swap.toSlotId);
  });
}

/**
 * The free times `fromSlotId` may be swapped to: none already a swap's target, and none on a day of
 * another kept time; the replaced time's own day counts as free (§H 45).
 */
export function swapChoicesOf(
  times: readonly ProgrammeWeeklyTime[],
  freeTimes: readonly ProgrammeWeeklyTime[],
  choice: OfferTimesChoice,
  fromSlotId: string,
): readonly ProgrammeWeeklyTime[] {
  const others = keptTimesOf(times, freeTimes, {
    ...choice,
    removed: [...choice.removed, fromSlotId],
  });
  const targets = new Set(choice.swaps.map(({ toSlotId }) => toSlotId));
  return freeTimes.filter(
    ({ slotId, dayOfWeek }) =>
      !targets.has(slotId) && !others.some((kept) => kept.dayOfWeek === dayOfWeek),
  );
}

/** A recitation offer's count, not chosen: 4 sessions per kept weekly time (§H 54). */
export function recitationCountOf(weeklyTimes: number): number {
  return RECITATION_SESSIONS_PER_WEEKLY_TIME * weeklyTimes;
}

/** How an offer's count splits into months: the full months of 4N, then the last's remainder. */
export interface MonthsSplit {
  readonly fullMonths: number;
  readonly perMonth: number;
  /** The last month's sessions when fewer than a full month; null when the count divides. */
  readonly last: number | null;
}

/** 40 sessions on 3 times: 3 months of 12, then a last of 4; on 2 times: 5 of 8 (§B 7, §H 56). */
export function monthsSplitOf(sessionCount: number, weeklyTimes: number): MonthsSplit {
  const perMonth = programmeMonthSessions(weeklyTimes);
  const months = programmeMonthCount(sessionCount, weeklyTimes);
  const remainder = sessionCount - perMonth * (months - 1);
  return remainder === perMonth
    ? { fullMonths: months, perMonth, last: null }
    : { fullMonths: months - 1, perMonth, last: remainder };
}
