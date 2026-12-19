// 003:T137 (FR-416, new): the schema of «معلمون متاحون هذا الأسبوع», a new block at the end of
// `discovery.ts`: at most 2 teachers (a code constant), each the teacher's id, name and nearest free
// time with its zone (R-TIME-6); nothing a card does not draw, a field it does not name stripped
// (R-HONEST-4). The input names nothing, so who asks is the session's (R-GENDER-4). Red first.
import { describe, expect, it } from 'vitest';

import {
  AVAILABLE_TEACHERS_SHOWN,
  discoveryAvailableOutput,
  discoveryAvailableTeacher,
} from './discovery.js';

const teacher = {
  teacherId: '0199d0a0-0000-7000-8000-0000000000c1',
  displayName: 'أحمد سالم',
  nearestSlot: { startsAt: '2026-12-15T08:00:00.000Z', timezone: 'Africa/Cairo' },
};

describe('003:T137: «معلمون متاحون هذا الأسبوع» (FR-416)', () => {
  it('answers at most two teachers, each with its nearest free time and zone', () => {
    expect(AVAILABLE_TEACHERS_SHOWN).toBe(2);
    expect(discoveryAvailableOutput.parse({ teachers: [teacher, teacher] }).teachers).toHaveLength(
      2,
    );
    expect(discoveryAvailableOutput.parse({ teachers: [] })).toEqual({ teachers: [] });
  });

  it('refuses a third teacher', () => {
    expect(
      discoveryAvailableOutput.safeParse({ teachers: [teacher, teacher, teacher] }).success,
    ).toBe(false);
  });

  it('refuses a teacher with no nearest free time', () => {
    const { nearestSlot: _none, ...withoutSlot } = teacher;
    expect(discoveryAvailableTeacher.safeParse(withoutSlot).success).toBe(false);
  });

  it('strips a field it does not name: no gender, no photo, no price in piasters', () => {
    const parsed = discoveryAvailableTeacher.parse({
      ...teacher,
      gender: 'female',
      photoUrl: 'https://example.invalid/p.jpg',
      pricePiasters: 10_000,
    });
    expect(parsed).toEqual(teacher);
  });

  // 002:T233 (diff A G7; the owner's yes, round 2, 1): «{tracks} · من {price} للحلقة», Explore's
  // card's tracks and lowest price per session as the student reads it; both optional (R-API-9).
  it('answers the teacher’s tracks and lowest price per session as the student reads it, both optional', () => {
    const priced = {
      ...teacher,
      tracks: ['ijazah_track', 'recitation'],
      lowestPerSession: { price: { currency: 'SAR', amount_minor: 4_500 } },
    };
    expect(discoveryAvailableTeacher.parse(priced)).toEqual(priced);
    const dollars = { ...teacher, lowestPerSession: { price_usd_cents: 1_200 } };
    expect(discoveryAvailableTeacher.parse(dollars)).toEqual(dollars);
    expect(discoveryAvailableTeacher.safeParse({ ...teacher, tracks: ['tajweed'] }).success).toBe(
      false,
    );
  });
});
