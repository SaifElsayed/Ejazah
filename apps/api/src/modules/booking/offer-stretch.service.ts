// 006:T048 (R4; SRS DEC-139, FR-BOOK-14's note; FR-799, FR-800): whether a held weekly time can stretch
// to a longer lesson: the minutes after it, on the same weekday, free in every week of the lessons.
// Read by the offer under its locks, by the offer form with none, by the time requests (the proposal
// and its acceptance) and by the reopen.
//
// WHAT BLOCKS. Three weekly things of the teacher's: another time of this same enrollment, a weekly
// time another enrollment, hold or open request uses (booking's occupancy, its stretch and its
// release included) and a kept make-up time. And, checked by each caller's own busy read over
// `addedMinutesOf`, either party's sessions and reserved times. A weekly time nobody uses does not
// block: the stretch covers it, and the occupancy hides it from then on
// (`slot-occupancy.repository.ts`' head).
//
// HOW. As the weekly overlap reads two times (`overlapsWeekly`, the week a circle), and as instants
// in each week of the lessons, each resolved on its own date in its own zone: a week in which the
// clocks change can bring two times together that are an hour apart on every other.
//
// THE RACE. Every path that places or holds a weekly time or a make-up takes the teacher's `users`
// row first (T005's rule 2, kernel.md), so what is read here under that lock stands until the commit.
import { type ProgrammeStretch, SESSION_LENGTHS_MINUTES } from '@ijazah/contracts';
import { programmeMonthSessions } from '@ijazah/money';
import {
  addMinutes,
  type DayOfWeek,
  firstOccurrenceAfter,
  localDateIn,
  type Occurrence,
  resolveOccurrences,
} from '@ijazah/time';
import { calendarDaysBefore } from '@ijazah/time/calendar';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { programmeEnabled } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  keptMakeupTimesOf,
  type MakeupTimeRow,
  overlapsWeekly,
  type SlotRow,
  teacherSlotsOf,
  type WeeklyTime,
} from '../catalog/index.js';
import { displayNamesOf } from '../identity/index.js';
import { studentsOnTimes } from './programmes.repository.js';
import { overlapsAny, type SessionsBetween, windowOfRuns } from './session-overlap.service.js';
import type { ExceptEnrollments } from './slot-occupancy.repository.js';
import {
  occupancyOf,
  type OccupancyReads,
  type SlotOccupancy,
  standsAt,
} from './slot-occupancy.service.js';

/** The top switch (SRS §3.14): off, no time stretches any more; what was stretched stays. */
export const OFFER_STRETCH_SETTING = 'offer_stretch_enabled';

/** Whether a time may be stretched now. */
export async function stretchOn(settings: SettingsReader): Promise<boolean> {
  return (await settings.read(OFFER_STRETCH_SETTING, programmeEnabled)) === 1;
}

/** What the check reads, each on the caller's transaction with no lock of its own. */
export interface StretchStore {
  teacherSlotsOf(tx: Transaction, teacherUserId: string): Promise<readonly SlotRow[]>;
  keptMakeupTimesOf(tx: Transaction, teacherUserId: string): Promise<readonly MakeupTimeRow[]>;
  occupancyOf: typeof occupancyOf;
}

export const stretchStore: StretchStore = { teacherSlotsOf, keptMakeupTimesOf, occupancyOf };

/** The teacher's week as one enrollment finds it, its own uses left out of the occupancy. */
export interface TeacherWeek {
  readonly slots: readonly SlotRow[];
  readonly occupancy: ReadonlyMap<string, SlotOccupancy>;
  readonly makeupTimes: readonly MakeupTimeRow[];
}

/** The teacher's week, its few statements read once for every time asked of it. */
export async function teacherWeekOf(
  tx: Transaction,
  teacherUserId: string,
  enrollmentId: ExceptEnrollments,
  reads: OccupancyReads,
  store: StretchStore = stretchStore,
): Promise<TeacherWeek> {
  const slots = await store.teacherSlotsOf(tx, teacherUserId);
  return {
    slots,
    occupancy: await store.occupancyOf(
      tx,
      slots.map(({ id }) => id),
      reads,
      enrollmentId,
    ),
    makeupTimes: await store.keptMakeupTimesOf(tx, teacherUserId),
  };
}

/** A weekly time as a block names it. */
type NamedTime = WeeklyTime & { readonly id: string };

/** What stands in the added minutes: this student's own other time, another's, or a make-up time. */
export interface StretchBlock {
  readonly kind: 'own' | 'weekly' | 'makeup';
  readonly time: NamedTime;
}

/** A time asked to hold a lesson longer than itself. */
export interface StretchAsk {
  readonly slot: SlotRow;
  /** The lesson's length. */
  readonly durationMinutes: number;
  /** The enrollment's times as they would be, `slot` among them or not. */
  readonly own: readonly SlotRow[];
  /** The lessons on it, each resolved on its own date. */
  readonly weeks: readonly Occurrence[];
  /** The instant the teacher's week is read at. */
  readonly at: Date;
}

/** The minutes each lesson takes beyond its weekly time. */
export function addedMinutesOf(
  weeks: readonly Occurrence[],
  slotMinutes: number,
): readonly Occurrence[] {
  return weeks.map((week) => ({
    ...week,
    startsAt: addMinutes(new Date(week.startsAt), slotMinutes),
  }));
}

/** The first `minutes` of each lesson. */
export function firstMinutesOf(
  weeks: readonly Occurrence[],
  minutes: number,
): readonly Occurrence[] {
  return weeks.map((week) => ({
    ...week,
    endsAt: addMinutes(new Date(week.startsAt), minutes),
  }));
}

/**
 * The lessons on `slot` at `durationMinutes`: `count` weeks from its first occurrence `leadHours`
 * after `from`, each resolved on its own date (R-TIME-2).
 */
export function lessonsFrom(
  slot: SlotRow,
  durationMinutes: number,
  from: Date,
  { leadHours, count }: { readonly leadHours: number; readonly count: number },
): readonly Occurrence[] {
  // `availability_slots.day_of_week` is 0 to 6 by its check (ERD §15 rule 37).
  const weekly = { ...slot, dayOfWeek: slot.dayOfWeek as DayOfWeek, durationMinutes };
  const { requestedLocalDate } = firstOccurrenceAfter(weekly, from, leadHours);
  return resolveOccurrences(weekly, { fromLocalDate: requestedLocalDate, count });
}

/**
 * How near a time must be for its weeks to be read one by one: a change of the clocks moves two times
 * of a week together by an hour at most, and the longest lesson is an hour.
 */
const CLOCK_CHANGE_MINUTES = Math.max(...SESSION_LENGTHS_MINUTES);

/**
 * What blocks the stretch (this file's head), the nearest to the time; null when the teacher's week
 * leaves it free.
 */
export function blockOf(week: TeacherWeek, ask: StretchAsk): StretchBlock | null {
  const { slot, durationMinutes, own, weeks, at } = ask;
  const ownIds = new Set(own.map(({ id }) => id));
  const blocks: readonly StretchBlock[] = [
    ...own.map((time) => ({ kind: 'own' as const, time })),
    ...week.slots
      .filter(({ id }) => !ownIds.has(id) && standsAt(week.occupancy.get(id), at))
      .map((time) => ({ kind: 'weekly' as const, time })),
    ...week.makeupTimes.map((time) => ({ kind: 'makeup' as const, time })),
  ].filter(({ time }) => time.id !== slot.id);
  const reaches = (minutes: number, { time }: StretchBlock) =>
    overlapsWeekly({ ...slot, durationMinutes: minutes }, [time], at) !== null;
  const added = addedMinutesOf(weeks, slot.durationMinutes);
  const hits = blocks.filter(
    (block) =>
      reaches(durationMinutes, block) ||
      // Near enough for a change of the clocks to bring it in: read on each week's own date.
      (reaches(durationMinutes + CLOCK_CHANGE_MINUTES, block) &&
        added.some((minutes) => standsIn(block.time, minutes))),
  );
  if (hits.length > 1) {
    for (let minutes = slot.durationMinutes + 1; minutes <= durationMinutes; minutes += 1) {
      const nearest = hits.find((block) => reaches(minutes, block));
      if (nearest !== undefined) return nearest;
    }
  }
  return hits[0] ?? null;
}

/** Whether `time`'s occurrence nearest `minutes` shares an instant with them. */
function standsIn(time: NamedTime, minutes: Occurrence): boolean {
  const dayBefore = calendarDaysBefore(localDateIn(new Date(minutes.startsAt), time.timezone), 1);
  const nearest = resolveOccurrences(
    { ...time, dayOfWeek: time.dayOfWeek as DayOfWeek },
    { fromLocalDate: dayBefore, count: 1 },
  );
  return overlapsAny(
    [minutes],
    nearest.map(({ startsAt, endsAt }) => ({
      startsAt: new Date(startsAt),
      endsAt: new Date(endsAt),
    })),
  );
}

// ---------------------------------------------------------------------------------------------
// THE OFFER FORM'S READ (`programme.get`'s `offerTerms.times` and `freeTimes`, the contract's
// `programmeStretch`). With no lock and over the coming month's weeks, one month of one weekly time:
// the form says what it can hold now, and the offer decides again over every week of its sessions.

/** What the read takes beside the week: the names and who is on a time. */
export interface StretchReadStore extends StretchStore {
  studentsOnTimes: typeof studentsOnTimes;
  namesOf(tx: Transaction, userIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
  /** Both parties' busy times, the enrollment's own left out (the offer's read). */
  busyTimesOf(
    tx: Transaction,
    parties: { readonly studentUserId: string; readonly teacherUserId: string },
    window: { readonly from: Date; readonly to: Date },
    exceptEnrollmentId: string,
  ): ReturnType<SessionsBetween>;
}

export const stretchReadStoreOver = (
  busyTimesOf: StretchReadStore['busyTimesOf'],
): StretchReadStore => ({
  ...stretchStore,
  studentsOnTimes,
  namesOf: displayNamesOf,
  busyTimesOf,
});

/** The times the offer form shows, and the enrollment they are shown for. */
export interface StretchesAsked {
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  /** The enrollment's current times. */
  readonly ownSlotIds: readonly string[];
  /** The teacher's free times a swap may take: which own time one replaces is not known yet. */
  readonly freeSlotIds: readonly string[];
}

const HOURS_MINUTES = 'HH:MM';

/** For each time asked, what each longer length finds; a time of the longest length has none. */
export async function offerStretchesOf(
  tx: Transaction,
  asked: StretchesAsked,
  reads: { readonly occupancy: OccupancyReads; readonly at: Date; readonly leadHours: number },
  store: StretchReadStore,
): Promise<ReadonlyMap<string, ProgrammeStretch[]>> {
  const { enrollmentId, studentUserId, teacherUserId } = asked;
  const { at, leadHours } = reads;
  const week = await teacherWeekOf(tx, teacherUserId, enrollmentId, reads.occupancy, store);
  const slotsOf = (ids: readonly string[]) => week.slots.filter(({ id }) => ids.includes(id));
  const own = slotsOf(asked.ownSlotIds);
  const longest = Math.max(...SESSION_LENGTHS_MINUTES);
  const asks = [
    ...own.map((slot) => ({ slot, own })),
    ...slotsOf(asked.freeSlotIds).map((slot) => ({ slot, own: [] })),
  ].flatMap((time) => {
    const longer = SESSION_LENGTHS_MINUTES.filter((minutes) => minutes > time.slot.durationMinutes);
    if (longer.length === 0) return [];
    // One resolution a time, read at each length.
    const weeks = lessonsFrom(time.slot, longest, at, {
      leadHours,
      count: programmeMonthSessions(1),
    });
    return longer.map((durationMinutes) => ({
      ...time,
      durationMinutes,
      at,
      weeks: firstMinutesOf(weeks, durationMinutes),
    }));
  });
  if (asks.length === 0) return new Map();
  const added = asks.map(({ weeks, slot }) => addedMinutesOf(weeks, slot.durationMinutes));
  const busy = await store.busyTimesOf(
    tx,
    { studentUserId, teacherUserId },
    windowOfRuns(added),
    enrollmentId,
  );
  const blocks = asks.map((ask) => blockOf(week, ask));
  const students = await store.studentsOnTimes(tx, [
    ...new Set(
      blocks.flatMap((block) => (block !== null && block.kind === 'weekly' ? [block.time.id] : [])),
    ),
  ]);
  const studentOf = ({ kind, time }: StretchBlock) =>
    kind === 'own' ? studentUserId : kind === 'weekly' ? students.get(time.id) : undefined;
  const named = [
    ...new Set(blocks.flatMap((block) => (block === null ? [] : [studentOf(block) ?? []].flat()))),
  ];
  const names = named.length === 0 ? new Map<string, string>() : await store.namesOf(tx, named);
  const stretches = new Map<string, ProgrammeStretch[]>();
  for (const [index, { slot, durationMinutes }] of asks.entries()) {
    const block = blocks[index] ?? null;
    const one: ProgrammeStretch = {
      durationMinutes,
      addedMinutes: durationMinutes - slot.durationMinutes,
      free: block === null && !overlapsAny(added[index] ?? [], busy),
      blockedBy:
        block === null
          ? null
          : {
              studentName: names.get(studentOf(block) ?? '') ?? null,
              dayOfWeek: block.time.dayOfWeek,
              startTimeLocal: block.time.startTimeLocal.slice(0, HOURS_MINUTES.length),
            },
    };
    stretches.set(slot.id, [...(stretches.get(slot.id) ?? []), one]);
  }
  return stretches;
}
