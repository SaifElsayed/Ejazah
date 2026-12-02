// 006:T040 of specs/006-programme (B-MW lane d; SRS DEC-121, DEC-122; FR-BOOK-14's note of
// 2026-12-02; spec FR-771, FR-772, US10 scenario 6; the owner's §A 2): the offer's contract over the
// enrollment's weekly times, each addition additive (R-API-9). Written before them and run red first,
// each case on its own assertion:
//   - `programme.offer`'s `removedSlotIds`: the times the teacher removes, absent to confirm them all;
//   - its refusals of a removal: a time the enrollment does not hold, every time removed, and the
//     booking's first time (`enrollments.slot_id`, the open question of lane d's report);
//   - `programme.get`'s `offerTerms.times` (the times the offer confirms or removes) and
//     `offerTerms.preferences` (the student's preferred length and count, information only).
import { describe, expect, it } from 'vitest';

import {
  programmeOffer,
  programmeOfferInput,
  programmeOfferRefusal,
  programmeOfferTerms,
} from './programme.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000d0401';
const KEY = '0199d0a0-0000-7000-8000-0000000d0402';
const TIMES = [
  '0199d0a0-0000-7000-8000-0000000d0411',
  '0199d0a0-0000-7000-8000-0000000d0412',
  '0199d0a0-0000-7000-8000-0000000d0413',
  '0199d0a0-0000-7000-8000-0000000d0414',
  '0199d0a0-0000-7000-8000-0000000d0415',
  '0199d0a0-0000-7000-8000-0000000d0416',
  '0199d0a0-0000-7000-8000-0000000d0417',
];

const OFFER = {
  enrollmentId: ENROLLMENT,
  level: 'يحفظ جزء عم',
  readiness: 'جاهز',
  expectedLength: 'عشرة أشهر',
  durationMinutes: 45,
  sessionCount: 40,
  idempotencyKey: KEY,
};

describe('programme.offer’s removed times (006:T040, FR-771)', () => {
  it('carries the times the teacher removes', () => {
    expect(
      programmeOfferInput.parse({ ...OFFER, removedSlotIds: [TIMES[1]] }).removedSlotIds,
    ).toEqual([TIMES[1]]);
  });

  it('still parses an offer that removes nothing (an app built before T040)', () => {
    expect(programmeOfferInput.parse(OFFER).removedSlotIds).toBeUndefined();
  });

  it('refuses a time named twice, and more than six (an enrollment keeps at least one of seven)', () => {
    expect(
      programmeOfferInput.safeParse({ ...OFFER, removedSlotIds: [TIMES[1], TIMES[1]] }).success,
    ).toBe(false);
    expect(programmeOfferInput.safeParse({ ...OFFER, removedSlotIds: TIMES }).success).toBe(false);
    expect(
      programmeOfferInput.safeParse({ ...OFFER, removedSlotIds: TIMES.slice(0, 6) }).success,
    ).toBe(true);
  });

  it('names the removal’s refusals', () => {
    for (const cause of ['time_not_held', 'times_all_removed']) {
      expect(programmeOfferRefusal.options).toContain(cause);
    }
  });

  it('006:T040 red first (§H 52 (2), Q-d1 (a)): drops the interim first_time_kept, never released', () => {
    expect(programmeOfferRefusal.options).not.toContain('first_time_kept');
  });
});

describe('programme.get’s offer terms: the times and the preferences (006:T040, FR-771)', () => {
  const TERMS = {
    slotMinutes: 45,
    prices: { m30_piasters: 20_000, m45_piasters: 28_000, m60_piasters: 35_000 },
    maxSessionCount: 12,
  };
  const time = (slotId: string, dayOfWeek: number) => ({
    slotId,
    dayOfWeek,
    startTimeLocal: '18:00',
    durationMinutes: 45,
  });

  it('carries the enrollment’s current times, in the student’s order', () => {
    const times = [time(TIMES[0] ?? '', 0), time(TIMES[1] ?? '', 2), time(TIMES[2] ?? '', 4)];
    expect(programmeOfferTerms.parse({ ...TERMS, times }).times).toEqual(times);
  });

  it('carries the student’s preferences, each null when not stated', () => {
    expect(
      programmeOfferTerms.parse({
        ...TERMS,
        preferences: { durationMinutes: 60, sessionCount: 40 },
      }).preferences,
    ).toEqual({ durationMinutes: 60, sessionCount: 40 });
    expect(
      programmeOfferTerms.parse({
        ...TERMS,
        preferences: { durationMinutes: null, sessionCount: null },
      }).preferences,
    ).toEqual({ durationMinutes: null, sessionCount: null });
  });

  it('refuses a preferred length outside 30, 45 and 60, and a count below one', () => {
    expect(
      programmeOfferTerms.safeParse({
        ...TERMS,
        preferences: { durationMinutes: 50, sessionCount: 40 },
      }).success,
    ).toBe(false);
    expect(
      programmeOfferTerms.safeParse({
        ...TERMS,
        preferences: { durationMinutes: 30, sessionCount: 0 },
      }).success,
    ).toBe(false);
  });

  it('still parses the terms of a server before T040 (no times, no preferences)', () => {
    const parsed = programmeOfferTerms.parse(TERMS);
    expect([parsed.times, parsed.preferences]).toEqual([undefined, undefined]);
  });
});

// 006:T040 (B-MW lane d; owner-decisions §H 45, the owner's «تمام موافق» of 2026-12-03): the offer
// may swap a time for one of the teacher's own free regular times, never adding one; the student sees
// each swap in the offer; the offer form lists the teacher's free times to swap to.
describe('programme.offer’s swapped times (006:T040, §H 45)', () => {
  const swap = (fromSlotId: string, toSlotId: string) => ({ fromSlotId, toSlotId });
  const FREE = '0199d0a0-0000-7000-8000-0000000d0421';
  const OTHER_FREE = '0199d0a0-0000-7000-8000-0000000d0422';

  it('carries the times the teacher swaps, each from a held time to a free one', () => {
    expect(
      programmeOfferInput.parse({ ...OFFER, swappedTimes: [swap(TIMES[1] ?? '', FREE)] })
        .swappedTimes,
    ).toEqual([swap(TIMES[1] ?? '', FREE)]);
  });

  it('still parses an offer that swaps nothing (an app built before the swap)', () => {
    expect(programmeOfferInput.parse(OFFER).swappedTimes).toBeUndefined();
  });

  it('refuses a time swapped twice, two swaps to one time, a swap to itself and a swapped time also removed', () => {
    const refused = (input: Record<string, unknown>) =>
      programmeOfferInput.safeParse({ ...OFFER, ...input }).success;
    expect(
      refused({ swappedTimes: [swap(TIMES[1] ?? '', FREE), swap(TIMES[1] ?? '', OTHER_FREE)] }),
    ).toBe(false);
    expect(
      refused({ swappedTimes: [swap(TIMES[1] ?? '', FREE), swap(TIMES[2] ?? '', FREE)] }),
    ).toBe(false);
    expect(refused({ swappedTimes: [swap(TIMES[1] ?? '', TIMES[1] ?? '')] })).toBe(false);
    expect(
      refused({ removedSlotIds: [TIMES[1]], swappedTimes: [swap(TIMES[1] ?? '', FREE)] }),
    ).toBe(false);
    expect(
      refused({ removedSlotIds: [TIMES[2]], swappedTimes: [swap(TIMES[1] ?? '', FREE)] }),
    ).toBe(true);
  });

  it('names the swap’s refusals', () => {
    for (const cause of [
      'swap_time_not_offered',
      'weekly_times_same_day',
      'weekly_times_mixed_zones',
    ]) {
      expect(programmeOfferRefusal.options).toContain(cause);
    }
  });

  it('shows the student each swap in the offer, from the old time to the new', () => {
    const time = (slotId: string, dayOfWeek: number) => ({
      slotId,
      dayOfWeek,
      startTimeLocal: '18:00',
      durationMinutes: 45,
    });
    const offer = {
      level: 'يحفظ جزء عم',
      readiness: 'جاهز',
      expectedLength: 'عشرة أشهر',
      durationMinutes: 45,
      sessionCount: 40,
      total_piasters: 1_000_000,
      sessionPrice_piasters: 25_000,
      offeredAt: '2026-12-03T10:00:00.000Z',
    };
    const swaps = [{ from: time(TIMES[0] ?? '', 0), to: time(FREE, 1) }];
    expect(programmeOffer.parse({ ...offer, swaps }).swaps).toEqual(swaps);
    expect(programmeOffer.parse(offer).swaps).toBeUndefined();
  });

  it('lists the teacher’s free regular times the offer may swap to', () => {
    const freeTimes = [
      { slotId: FREE, dayOfWeek: 1, startTimeLocal: '18:00', durationMinutes: 60 },
    ];
    expect(
      programmeOfferTerms.parse({
        slotMinutes: 45,
        prices: { m30_piasters: 20_000, m45_piasters: 28_000, m60_piasters: 35_000 },
        freeTimes,
      }).freeTimes,
    ).toEqual(freeTimes);
  });
});
