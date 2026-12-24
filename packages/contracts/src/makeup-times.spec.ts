// 003:T129 — the `teacher.makeupTimes` schemas (SRS DEC-111; B-MK's conflict check §2.2, Q-11 (a)).
// Written before the schemas, and run red first against a stub.
//
// A make-up time is a weekly slot's shape (ERD §15 rule 85): a day 0–6, a local start `HH:MM`, a
// length of 30, 45 or 60 minutes; the zone on every output and on no input (R-TIME-3, R-TIME-6).
import { describe, expect, it } from 'vitest';

import {
  makeupTime,
  makeupTimesCreateInput,
  makeupTimesDeleteInput,
  makeupTimesDeleteOutput,
  makeupTimesDeleteRefusalCause,
  makeupTimeHorizonDays,
  makeupTimesListOutput,
  makeupTimesMinimum,
  slotsCreateRefusalCause,
} from './makeup-times.js';

const ID = '0199d0a0-0000-7000-8000-0000000000c1';

const create = {
  dayOfWeek: 3,
  startTimeLocal: '20:00',
  durationMinutes: 60,
  idempotencyKey: 'makeup-0199d0a0-0000-7000-8000',
} as const;

const time = {
  id: ID,
  dayOfWeek: 3,
  startTimeLocal: '20:00',
  durationMinutes: 60,
  timezone: 'Africa/Cairo',
  nextBooked: null,
} as const;

describe('teacher.makeupTimes.create', () => {
  it('takes a day 0–6, a start HH:MM and a length of 30, 45 or 60, with its key', () => {
    for (const dayOfWeek of [0, 6]) {
      expect(makeupTimesCreateInput.safeParse({ ...create, dayOfWeek }).success).toBe(true);
    }
    for (const durationMinutes of [30, 45, 60]) {
      expect(makeupTimesCreateInput.safeParse({ ...create, durationMinutes }).success).toBe(true);
    }
  });

  it('refuses a day outside 0–6, a length outside 30, 45 and 60, a start with seconds, and no key', () => {
    expect(makeupTimesCreateInput.safeParse({ ...create, dayOfWeek: 7 }).success).toBe(false);
    expect(makeupTimesCreateInput.safeParse({ ...create, durationMinutes: 90 }).success).toBe(
      false,
    );
    expect(
      makeupTimesCreateInput.safeParse({ ...create, startTimeLocal: '20:00:00' }).success,
    ).toBe(false);
    const { idempotencyKey: _key, ...unkeyed } = create;
    expect(makeupTimesCreateInput.safeParse(unkeyed).success).toBe(false);
  });

  it('takes no zone from the client', () => {
    expect(makeupTimesCreateInput.parse({ ...create, timezone: 'Asia/Riyadh' })).not.toHaveProperty(
      'timezone',
    );
  });
});

describe('a make-up time as the teacher reads it', () => {
  it('carries its zone and its next booked local date, or null', () => {
    expect(makeupTime.parse(time)).toEqual(time);
    expect(makeupTime.parse({ ...time, nextBooked: '2026-12-02' }).nextBooked).toBe('2026-12-02');
    expect(makeupTime.safeParse({ ...time, nextBooked: '2026-12-02T18:00:00Z' }).success).toBe(
      false,
    );
  });

  it('carries no busy reason and no student', () => {
    expect(Object.keys(makeupTime.shape).sort()).toEqual([
      'dayOfWeek',
      'durationMinutes',
      'id',
      'nextBooked',
      'startTimeLocal',
      'timezone',
    ]);
  });

  it('lists the times with the minimum and whether the teacher is published', () => {
    const listed = { times: [time], minimum: 2, published: true };
    expect(makeupTimesListOutput.parse(listed)).toEqual(listed);
    expect(makeupTimesListOutput.safeParse({ ...listed, minimum: 0 }).success).toBe(false);
  });
});

describe('teacher.makeupTimes.delete', () => {
  it('takes the time’s id and answers nothing', () => {
    expect(makeupTimesDeleteInput.parse({ id: ID })).toEqual({ id: ID });
    expect(makeupTimesDeleteInput.safeParse({ id: 'm1' }).success).toBe(false);
    expect(makeupTimesDeleteOutput.parse({})).toEqual({});
  });

  it('names its CONFLICT causes: a booked make-up, below the minimum, below it for a weekly time (T156)', () => {
    expect(makeupTimesDeleteRefusalCause.options).toEqual([
      'makeup_time_booked',
      'makeup_times_minimum',
      'makeup_times_for_weekly',
    ]);
  });
});

describe('teacher.slots.create’s new refusal (Q-7 (a))', () => {
  it('names its CONFLICT cause: the make-up times required first', () => {
    expect(slotsCreateRefusalCause.options).toEqual(['makeup_times_required']);
  });
});

describe('the two settings’ read schemas (SRS §3.14, DEC-111)', () => {
  it('makeup_times_minimum: a whole count from 1 to 7', () => {
    expect([1, 2, 7].map((value) => makeupTimesMinimum.safeParse(value).success)).toEqual([
      true,
      true,
      true,
    ]);
    expect([0, 8, 1.5].map((value) => makeupTimesMinimum.safeParse(value).success)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('makeup_time_horizon_days: whole days from 1 to 28', () => {
    expect([1, 14, 28].map((value) => makeupTimeHorizonDays.safeParse(value).success)).toEqual([
      true,
      true,
      true,
    ]);
    expect([0, 29, 2.5].map((value) => makeupTimeHorizonDays.safeParse(value).success)).toEqual([
      false,
      false,
      false,
    ]);
  });
});
