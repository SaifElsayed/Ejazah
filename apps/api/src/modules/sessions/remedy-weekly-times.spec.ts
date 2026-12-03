// 006:T041 of specs/006-programme (B-MW lane e1; Q-e1-2, the owner's «Approve all», owner-decisions §H 59
// group 3, and §H 61): the weekly time a remedy's or a make-up's date falls on. A swap replaces a time
// but keeps it held while a session still stands on it; a date on that time reads the held time
// instead of throwing. A current time on the date's weekday comes first; with neither, it throws.
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { heldTimesOf, type WeeklyTime, weeklyTimeOn } from './remedy-weekly-times.js';

interface Slot extends WeeklyTime {
  readonly id: string;
}

const SAT: Slot = { id: 'sat', dayOfWeek: 6 };
const THU: Slot = { id: 'thu', dayOfWeek: 4 };
const TUE_HELD: Slot = { id: 'tue-held', dayOfWeek: 2 };
const TUE_LATER: Slot = { id: 'tue-later', dayOfWeek: 2 };

// Tuesday 16 February 2027, Thursday 18 February 2027, Friday 19 February 2027.
const TUESDAY = '2027-02-16';
const THURSDAY = '2027-02-18';
const FRIDAY = '2027-02-19';

describe('weeklyTimeOn after a swap (006:T041, Q-e1-2)', () => {
  it('reads a held replaced time when no current time is on the date’s weekday', () => {
    expect(weeklyTimeOn([SAT, THU], TUESDAY, [TUE_HELD])).toBe(TUE_HELD);
  });

  it('reads the held time over the one current time of a one-time enrollment on its weekday', () => {
    expect(weeklyTimeOn([THU], TUESDAY, [TUE_HELD])).toBe(TUE_HELD);
  });

  it('reads a current time first when a held one shares its weekday', () => {
    expect(weeklyTimeOn([SAT, TUE_LATER], TUESDAY, [TUE_HELD])).toBe(TUE_LATER);
    expect(weeklyTimeOn([SAT, THU], THURSDAY, [TUE_HELD])).toBe(THU);
  });

  it('keeps a one-time enrollment’s one time for any other date', () => {
    expect(weeklyTimeOn([THU], FRIDAY, [TUE_HELD])).toBe(THU);
    expect(weeklyTimeOn([THU], FRIDAY)).toBe(THU);
  });

  it('throws when neither a current nor a held time is on the date’s weekday', () => {
    expect(() => weeklyTimeOn([SAT, THU], FRIDAY, [TUE_HELD])).toThrow(
      'sessions: a date on no weekly time of its enrollment',
    );
    expect(() => weeklyTimeOn([SAT, THU], TUESDAY)).toThrow(
      'sessions: a date on no weekly time of its enrollment',
    );
  });
});

describe('heldTimesOf (006:T041, Q-e1-2)', () => {
  const tx = {} as Transaction;
  const slots = new Map<string, Slot>([[TUE_HELD.id, TUE_HELD]]);
  const slotOf = async (_tx: Transaction, slotId: string) => slots.get(slotId) ?? null;

  it('reads each held time through the slot reader, in the terms’ order', async () => {
    expect(await heldTimesOf(tx, { heldSlotIds: [TUE_HELD.id] }, slotOf)).toEqual([TUE_HELD]);
  });

  it('answers none when the terms name none', async () => {
    expect(await heldTimesOf(tx, {}, slotOf)).toEqual([]);
    expect(await heldTimesOf(tx, { heldSlotIds: [] }, slotOf)).toEqual([]);
  });

  it('throws on a held time whose slot is gone (a foreign key, never)', async () => {
    await expect(heldTimesOf(tx, { heldSlotIds: ['gone'] }, slotOf)).rejects.toThrow(
      'sessions: an enrollment without its slot',
    );
  });
});
