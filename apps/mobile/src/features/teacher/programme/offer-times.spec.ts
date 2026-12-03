// 006:T044 (B-MW lane f; FR-771, FR-772; owner-decisions §B 7, §H 45, §H 54 to §H 56): the offer
// form's weekly-time rules: the kept times, the swap's choices (no day of another kept time, the
// replaced time's own day free), the recitation count 4 × N, and how a count splits into months.
import { describe, expect, it } from '@jest/globals';

import {
  keptTimesOf,
  monthsSplitOf,
  type ProgrammeWeeklyTime,
  recitationCountOf,
  swapChoicesOf,
} from './offer-times';

const time = (id: string, dayOfWeek: number, startTimeLocal = '20:00'): ProgrammeWeeklyTime => ({
  slotId: `0193a6f0-0000-7000-8000-00000000000${id}`,
  dayOfWeek,
  startTimeLocal,
  durationMinutes: 60,
});

const sunday = time('1', 0);
const tuesday = time('2', 2);
const thursday = time('3', 4);
const mondayFree = time('4', 1);
const tuesdayFree = time('5', 2, '18:00');
const sundayFree = time('6', 0, '09:00');
const fridayFree = time('7', 5);

const times = [sunday, tuesday, thursday];
const freeTimes = [mondayFree, tuesdayFree, sundayFree, fridayFree];
const none = { removed: [], swaps: [] };

describe('keptTimesOf', () => {
  it('keeps every time with nothing chosen, in the student’s order', () => {
    expect(keptTimesOf(times, freeTimes, none)).toEqual(times);
  });

  it('leaves a removed time out and puts a swapped one in its new place', () => {
    expect(
      keptTimesOf(times, freeTimes, {
        removed: [tuesday.slotId],
        swaps: [{ fromSlotId: sunday.slotId, toSlotId: mondayFree.slotId }],
      }),
    ).toEqual([mondayFree, thursday]);
  });
});

describe('swapChoicesOf (§H 45)', () => {
  it('offers no time on a day another kept time has; the replaced time’s own day is free', () => {
    const choices = swapChoicesOf(times, freeTimes, none, sunday.slotId);
    expect(choices).toEqual([mondayFree, sundayFree, fridayFree]);
    expect(choices).not.toContainEqual(tuesdayFree);
  });

  it('frees a removed time’s day, and never offers a time already another swap’s target', () => {
    const choices = swapChoicesOf(
      times,
      freeTimes,
      {
        removed: [tuesday.slotId],
        swaps: [{ fromSlotId: thursday.slotId, toSlotId: fridayFree.slotId }],
      },
      sunday.slotId,
    );
    expect(choices).toEqual([mondayFree, tuesdayFree, sundayFree]);
  });

  it('a kept swap’s new day is taken for the others', () => {
    const choices = swapChoicesOf(
      times,
      freeTimes,
      { removed: [], swaps: [{ fromSlotId: thursday.slotId, toSlotId: mondayFree.slotId }] },
      sunday.slotId,
    );
    expect(choices).toEqual([sundayFree, fridayFree]);
  });
});

describe('recitationCountOf (§H 54)', () => {
  it('is exactly 4 per weekly time: 1 → 4, 2 → 8, 3 → 12', () => {
    expect([1, 2, 3].map(recitationCountOf)).toEqual([4, 8, 12]);
  });
});

describe('monthsSplitOf (§B 7, §H 56)', () => {
  it('40 sessions on 3 times: 3 months of 12, then a last month of 4', () => {
    expect(monthsSplitOf(40, 3)).toEqual({ fullMonths: 3, perMonth: 12, last: 4 });
  });

  it('40 on 2 times: 5 months of 8, no shorter last month', () => {
    expect(monthsSplitOf(40, 2)).toEqual({ fullMonths: 5, perMonth: 8, last: null });
  });

  it('42 on 1 time: 10 months of 4, then 2; fewer than a month: one short month', () => {
    expect(monthsSplitOf(42, 1)).toEqual({ fullMonths: 10, perMonth: 4, last: 2 });
    expect(monthsSplitOf(5, 2)).toEqual({ fullMonths: 0, perMonth: 8, last: 5 });
  });
});
