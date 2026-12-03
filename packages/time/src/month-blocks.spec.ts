// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-123; ADR 0028 D4; owner-decisions §C1 13):
// the month-block rule, pure and on the wall calendar. A month is the 28 days from its anchor (its
// first session as first generated), four blocks of seven days; a swapped session goes to the new
// weekday inside its own block; a date outside [anchor, anchor + 28 days) is refused. Dates only:
// the instants and the 24-hour start are the caller's (booking's `time-requests.rules.ts`).
import { describe, expect, it } from 'vitest';

import { dayOfWeekOfDate, latestOnOrBefore, moveInMonthBlock, TimeError } from './index.js';

describe('006:T041 dayOfWeekOfDate', () => {
  it('reads Sunday 0 … Saturday 6, as Postgres DOW and `availability_slots.day_of_week`', () => {
    expect(dayOfWeekOfDate('2026-08-01')).toBe(6);
    expect(dayOfWeekOfDate('2026-08-02')).toBe(0);
    expect(dayOfWeekOfDate('2026-08-25')).toBe(2);
  });

  it('refuses a date that is not a calendar date', () => {
    expect(() => dayOfWeekOfDate('2026-02-30')).toThrow(TimeError);
  });
});

describe('006:T041 latestOnOrBefore', () => {
  it('answers the date itself on its own weekday, else the last one before', () => {
    expect(latestOnOrBefore('2026-08-25', 2)).toBe('2026-08-25');
    expect(latestOnOrBefore('2026-08-27', 2)).toBe('2026-08-25');
    expect(latestOnOrBefore('2026-08-24', 2)).toBe('2026-08-18');
  });
});

describe('006:T041 moveInMonthBlock (the owner’s example: a month from the 1st to the 28th)', () => {
  // August 2026: Saturday the 1st is the anchor; the fourth block runs Saturday 22 to Friday 28.
  const anchor = '2026-08-01';

  it('moves Tuesday 25 to Thursday 27, inside the fourth block', () => {
    expect(moveInMonthBlock({ anchor, date: '2026-08-25', dayOfWeek: 4 })).toEqual({
      kind: 'moved',
      date: '2026-08-27',
    });
  });

  it('moves Tuesday 25 to Sunday 23, never Sunday 30 (the new day before the old)', () => {
    expect(moveInMonthBlock({ anchor, date: '2026-08-25', dayOfWeek: 0 })).toEqual({
      kind: 'moved',
      date: '2026-08-23',
    });
  });

  it('keeps day 28, the last block’s last day, inside the month', () => {
    // Friday 28 to Saturday: the block's own Saturday is the 22nd.
    expect(moveInMonthBlock({ anchor, date: '2026-08-28', dayOfWeek: 6 })).toEqual({
      kind: 'moved',
      date: '2026-08-22',
    });
    expect(moveInMonthBlock({ anchor, date: '2026-08-22', dayOfWeek: 5 })).toEqual({
      kind: 'moved',
      date: '2026-08-28',
    });
  });

  it('moves the anchor itself inside the first block, never before it', () => {
    expect(moveInMonthBlock({ anchor, date: '2026-08-01', dayOfWeek: 3 })).toEqual({
      kind: 'moved',
      date: '2026-08-05',
    });
  });

  it('starts a month mid-week: blocks follow the anchor, not the calendar week', () => {
    // Wednesday 2026-09-16 anchors a month to Tuesday 2026-10-13; its second block is 23 to 29.
    const midWeek = '2026-09-16';
    expect(moveInMonthBlock({ anchor: midWeek, date: '2026-09-23', dayOfWeek: 1 })).toEqual({
      kind: 'moved',
      date: '2026-09-28',
    });
    expect(moveInMonthBlock({ anchor: midWeek, date: '2026-10-13', dayOfWeek: 3 })).toEqual({
      kind: 'moved',
      date: '2026-10-07',
    });
  });

  it('refuses a date outside [anchor, anchor + 28 days): the hard guard', () => {
    expect(moveInMonthBlock({ anchor, date: '2026-07-31', dayOfWeek: 2 })).toEqual({
      kind: 'outside_month',
    });
    expect(moveInMonthBlock({ anchor, date: '2026-08-29', dayOfWeek: 2 })).toEqual({
      kind: 'outside_month',
    });
  });

  it('keeps every weekday once per block: seven targets, seven distinct dates in the block', () => {
    for (let block = 0; block < 4; block += 1) {
      const date = `2026-08-${String(1 + block * 7 + 3).padStart(2, '0')}`;
      const targets = [0, 1, 2, 3, 4, 5, 6].map((day) => {
        const move = moveInMonthBlock({ anchor, date, dayOfWeek: day as 0 });
        if (move.kind !== 'moved') throw new Error('outside');
        return move.date;
      });
      expect(new Set(targets).size).toBe(7);
      for (const target of targets) {
        expect(target >= `2026-08-${String(1 + block * 7).padStart(2, '0')}`).toBe(true);
        expect(target <= `2026-08-${String(7 + block * 7).padStart(2, '0')}`).toBe(true);
      }
    }
  });

  it('crosses a calendar month and Cairo’s April gap on the calendar alone', () => {
    // Anchor Friday 2026-04-10; the gap's Friday 24 is in the third block (24 to 30 April).
    expect(moveInMonthBlock({ anchor: '2026-04-10', date: '2026-04-24', dayOfWeek: 2 })).toEqual({
      kind: 'moved',
      date: '2026-04-28',
    });
    expect(moveInMonthBlock({ anchor: '2026-04-10', date: '2026-05-07', dayOfWeek: 5 })).toEqual({
      kind: 'moved',
      date: '2026-05-01',
    });
  });

  it('refuses a day of week outside 0 to 6', () => {
    expect(() => moveInMonthBlock({ anchor, date: '2026-08-05', dayOfWeek: 7 as 0 })).toThrow(
      TimeError,
    );
  });
});
