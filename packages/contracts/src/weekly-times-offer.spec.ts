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

import { programmeOfferInput, programmeOfferRefusal, programmeOfferTerms } from './programme.js';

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
    for (const cause of ['time_not_held', 'times_all_removed', 'first_time_kept']) {
      expect(programmeOfferRefusal.options).toContain(cause);
    }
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
