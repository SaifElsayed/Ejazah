// 006:T043/T044 of specs/006-programme (B-MW lane h; owner-decisions §H 63, the owner's «موافق»
// typed 2026-12-03 in B-MW's implementing session): the reads the phone builds the weekly times on,
// each additive (R-API-9). Written before the schemas and run red first.
//   - Q-f5: `platform.publicConfig`'s four switches (`multiple_weekly_times_enabled`,
//     `time_change_add_enabled`, `time_change_swap_enabled`, `time_change_remove_enabled`), so the
//     phone hides what the server refuses («off = hide in the app + the server refuses»).
//   - Q-f1: `programme.timeRequests.get`'s enrollment times (current, and replaced but still held,
//     with their slot ids) and the last accepted swap with the instant it applies from.
//   - Finding 3 (a1): `programme.timeRequests.nextMonth`'s undone next-month changes, with the cause.
//   - Q-h1 (owner-decisions §H 66 (1)): `teacherSlot`'s `requestHold`, a time request awaiting its
//     answer that proposes the slot, with the end of its window (null: open until the renewal opens).
import { describe, expect, it } from 'vitest';

import { publicConfigOutput } from './platform.js';
import { programmeGetOutput } from './programme.js';
import { teacherSlot } from './slots.js';
import { timeRequestGetOutput, timeRequestNextMonthOutput } from './time-requests.js';

const SLOT = '0199d0a0-0000-7000-8000-00000000c101';
const OTHER = '0199d0a0-0000-7000-8000-00000000c102';
const REQUEST = '0199d0a0-0000-7000-8000-00000000c103';

const CONFIG = {
  supportEmail: 'support@ijazah.invalid',
  termsVersion: '2026-10',
  checkout: {
    confirmationTimeoutSeconds: 20,
    processingPollSeconds: 3,
    confirmingPollSeconds: 45,
    confirmingPollWindowMinutes: 12,
  },
  teacherSharePercent: 70,
  paymentMode: 'test',
  programmeEnabled: true,
};

describe('platform.publicConfig’s weeklyTimes switches (Q-f5)', () => {
  const weeklyTimes = { multiple: true, add: false, swap: true, remove: false };

  it('carries the four switches, each a boolean', () => {
    expect(publicConfigOutput.parse({ ...CONFIG, weeklyTimes }).weeklyTimes).toStrictEqual(
      weeklyTimes,
    );
    expect(
      publicConfigOutput.safeParse({ ...CONFIG, weeklyTimes: { ...weeklyTimes, add: 1 } }).success,
    ).toBe(false);
    const { remove: _gone, ...three } = weeklyTimes;
    expect(publicConfigOutput.safeParse({ ...CONFIG, weeklyTimes: three }).success).toBe(false);
  });

  it('is optional, so an older answer still parses (R-API-9)', () => {
    expect(publicConfigOutput.safeParse(CONFIG).success).toBe(true);
  });
});

describe('programme.timeRequests.get’s times and last swap (Q-f1)', () => {
  const base = { open: null, nextAllowedAt: null };
  const times = [
    { slotId: SLOT, dayOfWeek: 2, startTimeLocal: '18:00', position: 1, heldUntil: null },
    {
      slotId: OTHER,
      dayOfWeek: 6,
      startTimeLocal: '20:00',
      position: 2,
      heldUntil: '2026-08-25T16:00:00.000Z',
    },
  ];
  const lastSwap = {
    requestId: REQUEST,
    from: { slotId: OTHER, dayOfWeek: 6, startTimeLocal: '20:00' },
    to: { slotId: SLOT, dayOfWeek: 2, startTimeLocal: '18:00' },
    acceptedAt: '2026-08-10T10:00:00.000Z',
    appliesFrom: '2026-08-11T10:00:00.000Z',
  };

  it('carries each time with its slot, its position and, on a replaced one still held, its end', () => {
    expect(timeRequestGetOutput.parse({ ...base, times, lastSwap }).times).toStrictEqual(times);
    expect(
      timeRequestGetOutput.safeParse({ ...base, times: [{ ...times[0], position: 8 }] }).success,
    ).toBe(false);
    expect(
      timeRequestGetOutput.safeParse({ ...base, times: [{ ...times[0], slotId: 'x' }] }).success,
    ).toBe(false);
  });

  it('carries the last accepted swap with the instant it applies from, or null', () => {
    expect(timeRequestGetOutput.parse({ ...base, times, lastSwap }).lastSwap).toStrictEqual(
      lastSwap,
    );
    expect(timeRequestGetOutput.parse({ ...base, times, lastSwap: null }).lastSwap).toBeNull();
    expect(
      timeRequestGetOutput.safeParse({
        ...base,
        times,
        lastSwap: { ...lastSwap, appliesFrom: 'x' },
      }).success,
    ).toBe(false);
  });

  it('is optional, so an older answer still parses (R-API-9)', () => {
    expect(timeRequestGetOutput.safeParse(base).success).toBe(true);
  });

  // Round 3 (the reviewer's ruling on Q-h3 (b)): the first session at the new time, or null with none.
  it('carries a last swap with no session at its new time yet: appliesFrom null', () => {
    expect(
      timeRequestGetOutput.parse({ ...base, times, lastSwap: { ...lastSwap, appliesFrom: null } })
        .lastSwap,
    ).toStrictEqual({ ...lastSwap, appliesFrom: null });
  });
});

describe('programme.timeRequests.nextMonth’s undone changes (finding 3 (a1))', () => {
  const section = {
    shown: true,
    sendable: true,
    opensAt: '2026-08-18T16:00:00.000Z',
    cutoffAt: '2026-08-23T15:00:00.000Z',
    times: [{ slotId: SLOT, dayOfWeek: 2, startTimeLocal: '18:00' }],
    cap: 7,
    cut: [],
    leaving: [],
    current: null,
    next: null,
  };
  const undone = [
    {
      requestId: REQUEST,
      kind: 'next_add',
      replaced: null,
      proposed: { slotId: OTHER, dayOfWeek: 4, startTimeLocal: '18:00' },
      undoneAt: '2026-08-21T10:00:00.000Z',
      cause: 'removed_by_student',
    },
  ];

  it('carries each undone change with its time, its instant and its cause', () => {
    expect(timeRequestNextMonthOutput.parse({ ...section, undone }).undone).toStrictEqual(undone);
    expect(
      timeRequestNextMonthOutput.safeParse({
        ...section,
        undone: [{ ...undone[0], cause: 'another' }],
      }).success,
    ).toBe(false);
  });

  it('is optional, so an older answer still parses (R-API-9)', () => {
    expect(timeRequestNextMonthOutput.safeParse(section).success).toBe(true);
  });
});

describe('teacher.slots.list’s requestHold (Q-h1)', () => {
  const slot = {
    id: SLOT,
    dayOfWeek: 4,
    startTimeLocal: '18:00',
    durationMinutes: 60,
    timezone: 'Africa/Cairo',
    isActive: true,
    state: 'free',
  };

  it('carries a request awaiting its answer with the end of its window, or null', () => {
    const until = '2026-08-05T10:00:00.000Z';
    expect(teacherSlot.parse({ ...slot, requestHold: { until } }).requestHold).toStrictEqual({
      until,
    });
    expect(teacherSlot.parse({ ...slot, requestHold: { until: null } }).requestHold).toStrictEqual({
      until: null,
    });
    expect(teacherSlot.safeParse({ ...slot, requestHold: { until: 'x' } }).success).toBe(false);
  });

  it('is optional, so an older answer still parses (R-API-9)', () => {
    expect(teacherSlot.parse(slot)).not.toHaveProperty('requestHold');
  });
});

// B-MW lane h, Q-h2 (owner-decisions §H 68 (4); lane f's Q-f3): the assessment's fee as paid, which the
// offer and the months split deduct; 0 where it was free or there was none. Additive (R-API-9).
describe('programme.get’s assessmentPaid_piasters (Q-h2)', () => {
  const fee = () => programmeGetOutput.shape.assessmentPaid_piasters;

  it('carries a whole number of piasters, 0 included, never negative or a fraction', () => {
    expect(fee().safeParse(50_000).success).toBe(true);
    expect(fee().safeParse(0).success).toBe(true);
    expect(fee().safeParse(-1).success).toBe(false);
    expect(fee().safeParse(0.5).success).toBe(false);
  });

  it('is optional, so an older answer still parses (R-API-9)', () => {
    expect(fee().safeParse(undefined).success).toBe(true);
  });

  // B-MW lane h, round 7 (the reviewer's ruling): null where the paid order is not processed yet.
  it('is null where the paid amount is not known yet', () => {
    expect(fee().safeParse(null).success).toBe(true);
  });
});
