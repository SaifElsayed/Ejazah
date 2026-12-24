// 003:T132 (SRS DEC-111, FR-PROFILE-4 as amended; B-MK's conflict check §2.5, Q-7 (a), Q-11 (a)):
// the rules the make-up times' section draws from, each read from the server's answer. The times in
// the week's order, Saturday first, each day's by its start; how many are missing before the minimum
// (none once it is met, never below none); and each refusal in its own words: `SLOT_OVERLAP` on a
// create, `NOT_FOUND` and the two `CONFLICT` causes on a delete, and `teacher.slots.create`'s
// `CONFLICT` `makeup_times_required`. Every other failure is the generic one (T065).
import type { MakeupTime } from '@ijazah/contracts';
import { describe, expect, it } from '@jest/globals';

import { apiError } from '../../shared/__tests__/api-double';
import {
  makeupCreateRefusal,
  makeupDeleteRefusal,
  makeupTimesInWeek,
  makeupTimesMissing,
  makeupTimesRequired,
  slotRefusal,
  weeklyLengthShort,
} from './makeup-times';

function time(id: string, dayOfWeek: number, startTimeLocal: string): MakeupTime {
  return {
    id: `0193a6f0-0000-7000-8000-0000000001${id}`,
    dayOfWeek,
    startTimeLocal,
    durationMinutes: 45,
    timezone: 'Africa/Cairo',
    nextBooked: null,
  };
}

const conflict = (cause: string) => apiError('CONFLICT', [{ path: 'cause', code: cause }]);

describe('makeupTimesInWeek', () => {
  it('orders the times Saturday first, each day by its start', () => {
    const wed20 = time('01', 3, '20:00');
    const sat16 = time('02', 6, '16:00');
    const sat09 = time('03', 6, '09:30');
    const sun18 = time('04', 0, '18:00');
    const fri07 = time('05', 5, '07:00');
    expect(makeupTimesInWeek([wed20, fri07, sat16, sun18, sat09])).toEqual([
      sat09,
      sat16,
      sun18,
      wed20,
      fri07,
    ]);
  });
});

describe('makeupTimesMissing', () => {
  it('counts the times missing before the minimum, none once it is met or passed', () => {
    const one = [time('01', 3, '20:00')];
    const two = [...one, time('02', 6, '16:00')];
    const three = [...two, time('03', 0, '18:00')];
    expect(makeupTimesMissing({ times: [], minimum: 2 })).toBe(2);
    expect(makeupTimesMissing({ times: one, minimum: 2 })).toBe(1);
    expect(makeupTimesMissing({ times: two, minimum: 2 })).toBe(0);
    expect(makeupTimesMissing({ times: three, minimum: 2 })).toBe(0);
    expect(makeupTimesMissing({ times: one, minimum: 7 })).toBe(6);
  });
});

describe('makeupTimesRequired', () => {
  it('is CONFLICT with the cause makeup_times_required, and nothing else', () => {
    expect(makeupTimesRequired(conflict('makeup_times_required'))).toBe(true);
    expect(makeupTimesRequired(conflict('makeup_times_minimum'))).toBe(false);
    expect(
      makeupTimesRequired(
        apiError('SLOT_OVERLAP', [{ path: 'cause', code: 'makeup_times_required' }]),
      ),
    ).toBe(false);
    expect(makeupTimesRequired(new Error('offline'))).toBe(false);
  });
});

// 003:T156 (SRS DEC-195).
describe('slotRefusal over the make-up times', () => {
  it('names the length a new time was asked with, and none on an edit', () => {
    expect(slotRefusal(conflict('makeup_times_required'), 60)).toEqual({
      key: 'teacher.makeupTimes.required.length',
      values: { minutes: 60 },
    });
    expect(slotRefusal(conflict('makeup_times_required'))).toEqual({
      key: 'teacher.makeupTimes.required.text',
    });
  });
});

describe('weeklyLengthShort', () => {
  const of = (id: string, durationMinutes: 30 | 45 | 60) => ({
    ...time(id, 3, '20:00'),
    durationMinutes,
  });
  const open = (durationMinutes: 30 | 45 | 60, isActive = true) => ({ durationMinutes, isActive });

  it('is the longest open weekly time with too few make-up times as long as itself', () => {
    const kept = { times: [of('01', 60), of('02', 45), of('03', 30)], minimum: 2 };
    expect(weeklyLengthShort([open(30), open(45)], kept)).toBeUndefined();
    expect(weeklyLengthShort([open(45), open(60)], kept)).toBe(60);
    expect(weeklyLengthShort([open(60, false)], kept)).toBeUndefined();
    expect(weeklyLengthShort([open(45), open(60)], { ...kept, times: [of('03', 30)] })).toBe(60);
  });
});

describe('makeupCreateRefusal', () => {
  it('says SLOT_OVERLAP in its words and any other failure as the generic one', () => {
    expect(makeupCreateRefusal(apiError('SLOT_OVERLAP'))).toEqual({
      key: 'teacher.makeupTimes.editor.error.overlap',
    });
    // 006:T077 (T048 (3)): a time closed but still held for a student, in its own words.
    expect(
      makeupCreateRefusal(
        apiError('SLOT_OVERLAP', [{ path: 'cause', code: 'overlaps_time_in_use' }]),
      ),
    ).toEqual({ key: 'teacher.makeupTimes.editor.error.timeInUse' });
    expect(makeupCreateRefusal(apiError('INTERNAL'))).toEqual({ key: 'common.state.actionError' });
    expect(makeupCreateRefusal(apiError('RATE_LIMITED'))).toEqual({
      key: 'common.state.rateLimited',
    });
  });
});

describe('makeupDeleteRefusal', () => {
  it('says each refusal of a delete in its words, the minimum with its count', () => {
    expect(makeupDeleteRefusal(conflict('makeup_time_booked'), 2)).toEqual({
      key: 'teacher.makeupTimes.refused.booked',
    });
    expect(makeupDeleteRefusal(conflict('makeup_times_minimum'), 3)).toEqual({
      key: 'teacher.makeupTimes.refused.minimum',
      values: { count: 3 },
    });
    expect(makeupDeleteRefusal(apiError('NOT_FOUND'), 2)).toEqual({
      key: 'teacher.makeupTimes.refused.notFound',
    });
  });

  // 003:T156.
  it('says the weekly time that needs it', () => {
    expect(makeupDeleteRefusal(conflict('makeup_times_for_weekly'), 2)).toEqual({
      key: 'teacher.makeupTimes.refused.forWeekly',
    });
  });

  it('says a CONFLICT of another cause, or any other failure, as the generic one', () => {
    expect(makeupDeleteRefusal(conflict('makeup_times_required'), 2)).toEqual({
      key: 'common.state.actionError',
    });
    expect(makeupDeleteRefusal(apiError('CONFLICT'), 2)).toEqual({
      key: 'common.state.actionError',
    });
    expect(makeupDeleteRefusal(new Error('offline'), 2)).toEqual({
      key: 'common.state.actionError',
    });
  });
});
