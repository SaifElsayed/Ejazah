// 003:T132 (SRS DEC-111, FR-PROFILE-4 as amended; B-MK's conflict check §2.5, Q-7 (a), Q-11 (a)):
// what the make-up times' section draws, read from `teacher.makeupTimes.list`'s answer and from the
// server's refusals (display only, R-MOBILE-12: the server keeps the minimum and refuses). The times
// in the week's order, Saturday first (`WEEK`), each day's by its start; how many are missing before
// the minimum, none once it is met; and each refusal in its words. A create refused `SLOT_OVERLAP`
// (006:T077: over a closed time still held, its own words);
// a delete `NOT_FOUND` or `CONFLICT` with a cause of `makeupTimesDeleteRefusalCause`;
// `teacher.slots.create` `CONFLICT` `makeup_times_required`, (003:T156, SRS DEC-195) naming the length the
// teacher picked, for only make-up times that long count; and the longest open weekly time that has
// too few of them, for the page's warning. Every other failure through
// `genericErrorKey` (T065). The causes are read from `details.cause` (contracts/README.md "Errors").
import type {
  MakeupTime,
  MakeupTimesDeleteRefusalCause,
  MakeupTimesListOutput,
  SlotsCreateRefusalCause,
  TeacherSlot,
} from '@ijazah/contracts';

import type { MessageKey } from '../../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../lib/error-message';
import { WEEK } from './week';

const place = (dayOfWeek: number): number => (WEEK as readonly number[]).indexOf(dayOfWeek);

/** The times Saturday first, each day's by its start (`HH:MM` on the 24-hour clock sorts as text). */
export function makeupTimesInWeek(times: readonly MakeupTime[]): readonly MakeupTime[] {
  return [...times].sort(
    (a, b) =>
      place(a.dayOfWeek) - place(b.dayOfWeek) ||
      (a.startTimeLocal < b.startTimeLocal ? -1 : a.startTimeLocal > b.startTimeLocal ? 1 : 0),
  );
}

/** How many times the teacher still adds before the minimum; none once it is met. */
export function makeupTimesMissing(list: Pick<MakeupTimesListOutput, 'times' | 'minimum'>): number {
  return Math.max(0, list.minimum - list.times.length);
}

/**
 * T156 (SRS DEC-195): the length of the longest open weekly time with fewer make-up times at least as
 * long as itself than the minimum; undefined for none.
 */
export function weeklyLengthShort(
  slots: readonly Pick<TeacherSlot, 'isActive' | 'durationMinutes'>[],
  { times, minimum }: Pick<MakeupTimesListOutput, 'times' | 'minimum'>,
): number | undefined {
  const short = slots
    .filter(({ isActive }) => isActive)
    .map(({ durationMinutes }) => durationMinutes)
    .filter(
      (minutes) =>
        times.filter(({ durationMinutes }) => durationMinutes >= minutes).length < minimum,
    );
  return short.length === 0 ? undefined : Math.max(...short);
}

const causeOf = (error: unknown): string | undefined =>
  errorDetailsOf(error).find(({ path }) => path === 'cause')?.code;

const REQUIRED: SlotsCreateRefusalCause = 'makeup_times_required';

/** Whether `teacher.slots.create` was refused while the teacher keeps fewer than the minimum. */
export function makeupTimesRequired(error: unknown): boolean {
  return errorCodeOf(error) === 'CONFLICT' && causeOf(error) === REQUIRED;
}

/**
 * 006:T077 (T048 (3)): `SLOT_OVERLAP` over a weekly time the teacher closed while a student still holds
 * it (its cause `overlaps_time_in_use`), which frees itself later; the weekly times' editor says it too.
 */
export function overlapsTimeInUse(error: unknown): boolean {
  return errorCodeOf(error) === 'SLOT_OVERLAP' && causeOf(error) === 'overlaps_time_in_use';
}

/** The weekly slot's refusals said in place; any other is the generic failure. */
const SLOT_WORDS: Readonly<Record<string, MessageKey>> = {
  SLOT_OVERLAP: 'teacher.availability.editor.error.overlap',
  SLOT_IN_USE: 'teacher.availability.editor.error.inUse',
};

/**
 * The words for a refused weekly slot, new or edited (T022; 003:T132; 006:T077); T156: `minutes`, the
 * length a new one was asked with.
 */
export function slotRefusal(error: unknown, minutes?: number): ErrorMessage {
  if (makeupTimesRequired(error)) {
    return minutes === undefined
      ? { key: 'teacher.makeupTimes.required.text' }
      : { key: 'teacher.makeupTimes.required.length', values: { minutes } };
  }
  if (overlapsTimeInUse(error)) return { key: 'teacher.availability.editor.error.timeInUse' };
  const said = SLOT_WORDS[errorCodeOf(error) ?? ''];
  return said === undefined ? genericErrorKey(error, 'common.state.actionError') : { key: said };
}

/** The words for a refused create. */
export function makeupCreateRefusal(error: unknown): ErrorMessage {
  if (overlapsTimeInUse(error)) return { key: 'teacher.makeupTimes.editor.error.timeInUse' };
  if (errorCodeOf(error) === 'SLOT_OVERLAP') {
    return { key: 'teacher.makeupTimes.editor.error.overlap' };
  }
  return genericErrorKey(error, 'common.state.actionError');
}

const DELETE_WORDS: Readonly<Record<MakeupTimesDeleteRefusalCause, MessageKey>> = {
  makeup_time_booked: 'teacher.makeupTimes.refused.booked',
  makeup_times_minimum: 'teacher.makeupTimes.refused.minimum',
  makeup_times_for_weekly: 'teacher.makeupTimes.refused.forWeekly',
};

function isDeleteCause(cause: string | undefined): cause is MakeupTimesDeleteRefusalCause {
  return cause !== undefined && Object.hasOwn(DELETE_WORDS, cause);
}

/** The words for a refused delete; the minimum's carry the count the list answered. */
export function makeupDeleteRefusal(error: unknown, minimum: number): ErrorMessage {
  const code = errorCodeOf(error);
  if (code === 'NOT_FOUND') return { key: 'teacher.makeupTimes.refused.notFound' };
  if (code === 'CONFLICT') {
    const cause = causeOf(error);
    if (cause === 'makeup_times_minimum') {
      return { key: DELETE_WORDS[cause], values: { count: minimum } };
    }
    if (isDeleteCause(cause)) return { key: DELETE_WORDS[cause] };
  }
  return genericErrorKey(error, 'common.state.actionError');
}
