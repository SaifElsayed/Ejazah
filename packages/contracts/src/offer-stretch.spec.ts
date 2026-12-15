// 006:T048 (R4; SRS DEC-139, FR-BOOK-14's note; FR-799, FR-800): the offer's stretched and swapped
// times on the contract: what each of the student's times and the teacher's free ones can hold
// (`offerTerms`), what the offer did to each time (`offer.times`), and the refusal
// `time_cannot_stretch` on the offer and the time requests. Every field is additive (R-API-9).
import { describe, expect, it } from 'vitest';

import {
  programmeOffer,
  programmeOfferRefusal,
  programmeOfferTerms,
  timeRequestRefusal,
} from './index.js';

const SLOT = '0199d0a0-0000-7000-8000-000000000001';
const OTHER = '0199d0a0-0000-7000-8000-000000000002';
const TUESDAY = { slotId: SLOT, dayOfWeek: 2, startTimeLocal: '17:00', durationMinutes: 30 };

const TERMS = {
  slotMinutes: 30,
  prices: { m30_piasters: 20_000, m45_piasters: 25_000, m60_piasters: 30_000 },
};
const OFFER = {
  assessmentNotes: 'يحفظ جزء عم',
  level: 'يحفظ جزء عم',
  readiness: 'يحفظ جزء عم',
  expectedLength: 'يحفظ جزء عم',
  durationMinutes: 60,
  sessionCount: 40,
  total_piasters: 1_200_000,
  sessionPrice_piasters: 30_000,
  offeredAt: '2026-12-15T10:00:00.000Z',
};

describe('programme.get’s offer terms (006:T048)', () => {
  const free = { durationMinutes: 45, addedMinutes: 15, free: true, blockedBy: null };
  const blocked = {
    durationMinutes: 60,
    addedMinutes: 30,
    free: false,
    blockedBy: { studentName: 'أحمد', dayOfWeek: 2, startTimeLocal: '17:45' },
  };

  it('say, for each longer length, whether the time holds it and what stands in the way', () => {
    const times = [{ ...TUESDAY, stretches: [free, blocked] }];
    const parsed = programmeOfferTerms.parse({ ...TERMS, times, freeTimes: times });
    expect(parsed.times).toEqual(times);
    expect(parsed.freeTimes).toEqual(times);
  });

  it('name no student for a make-up time or a hold, and nothing for a session elsewhere', () => {
    const times = [
      {
        ...TUESDAY,
        stretches: [
          { ...blocked, blockedBy: { ...blocked.blockedBy, studentName: null } },
          { ...blocked, blockedBy: null },
        ],
      },
    ];
    expect(programmeOfferTerms.parse({ ...TERMS, times }).times).toEqual(times);
  });

  it('keep reading without them: the switch off, or an older server', () => {
    expect(programmeOfferTerms.parse({ ...TERMS, times: [TUESDAY] }).times).toEqual([TUESDAY]);
  });

  it('refuse a length no lesson has, and a stretch of no minutes', () => {
    for (const wrong of [
      { ...free, durationMinutes: 50 },
      { ...free, addedMinutes: 0 },
    ]) {
      const times = [{ ...TUESDAY, stretches: [wrong] }];
      expect(programmeOfferTerms.safeParse({ ...TERMS, times }).success).toBe(false);
    }
  });
});

describe('the offer’s weekly times (006:T048)', () => {
  it('say by how much each stretched, and the time a swapped one replaced', () => {
    const times = [
      { ...TUESDAY, stretchedMinutes: 30, swappedFrom: null },
      {
        ...TUESDAY,
        slotId: OTHER,
        dayOfWeek: 4,
        durationMinutes: 60,
        stretchedMinutes: null,
        swappedFrom: { ...TUESDAY, dayOfWeek: 1 },
      },
    ];
    expect(programmeOffer.parse({ ...OFFER, times }).times).toEqual(times);
    expect(programmeOffer.parse(OFFER)).not.toHaveProperty('times');
  });
});

describe('time_cannot_stretch (006:T048)', () => {
  it('is a cause of the offer and of a time request', () => {
    expect(programmeOfferRefusal.options).toContain('time_cannot_stretch');
    expect(timeRequestRefusal.options).toContain('time_cannot_stretch');
  });
});
