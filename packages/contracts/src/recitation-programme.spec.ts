// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-752 to FR-754, FR-761; the conflict check's
// §2.2a, §2.5): the contracts of recitation as a programme. Additive (R-API-9); written before the
// schemas and run red first against stubs.
//   - `teacher.packages`: a recitation programme package takes the three prices (both tracks), its
//     answer carries the track. (Its renewal switch and `teacher.packages.setRenewal` moved to each
//     enrollment: B-FA lane r2, 2026-12-01; `programme-renewal-switch.spec.ts`.)
//   - `discovery.teacher`: a programme package on either track.
//   - `booking.programme.bookAgain` (keyed): the student's own hold of a recitation programme package
//     with the teacher who already held an assessment with them; its refusal `assessment_needed`.
//   - `programme.pay`: `in_full_only`, a recitation offer paid by months.
import { describe, expect, it } from 'vitest';

import { discoveryProgrammePackage } from './discovery.js';
import { idempotentProcedures } from './idempotent-procedures.js';
import { teacherSlot } from './slots.js';
import { packagesCreateInput, teacherPackage } from './packages.js';
import {
  bookAgainInput,
  bookAgainOutput,
  bookAgainRefusal,
  programmePayRefusal,
} from './programme.js';

const SUBJECT = '0199d0a0-0000-7000-8000-000000002851';
const PACKAGE = '0199d0a0-0000-7000-8000-0000000028a1';
const HOLD = '0199d0a0-0000-7000-8000-0000000028b1';
const PRICES = { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 };

describe('a recitation programme package (FR-752)', () => {
  it('is created with the three prices on the recitation track, as on the ijazah track', () => {
    for (const track of ['recitation', 'ijazah_track'] as const) {
      expect(
        packagesCreateInput.safeParse({
          subjectId: SUBJECT,
          track,
          prices: PRICES,
          isActive: false,
          idempotencyKey: 'package-0199d0a0-2800',
        }).success,
      ).toBe(true);
    }
  });

  it('answers its track', () => {
    const answer = {
      id: PACKAGE,
      subject: { id: SUBJECT, nameAr: 'تسميع', nameEn: 'Recitation' },
      track: 'recitation',
      isProgramme: true,
      prices: PRICES,
      isActive: true,
      activeEnrollmentCount: 0,
      frozen: false,
    };
    expect(teacherPackage.parse(answer)).toStrictEqual(answer);
  });

  it('is shown on the profile with the recitation track', () => {
    const shown = {
      packageId: PACKAGE,
      subject: { id: SUBJECT, nameAr: 'تسميع', nameEn: 'Recitation' },
      track: 'recitation',
      isProgramme: true,
      prices: PRICES,
      priceRange: { lowest_piasters: 15_000, highest_piasters: 25_000 },
      assessmentPrice_piasters: 30_000,
    };
    expect(discoveryProgrammePackage.parse(shown)).toStrictEqual(shown);
  });
});

describe('booking.programme.bookAgain (FR-761)', () => {
  const input = {
    holdId: HOLD,
    quoted: {
      price_piasters: 30_000,
      sessionCount: 1,
      sessionDurationMinutes: 30,
      track: 'recitation',
    },
    idempotencyKey: 'book-again-0199d0a0-2800',
  };

  it('names the student’s own hold and what the checkout showed, keyed', () => {
    expect(bookAgainInput.parse(input)).toStrictEqual(input);
    expect(bookAgainInput.safeParse({ ...input, holdId: 'not-a-uuid' }).success).toBe(false);
    const { idempotencyKey: _dropped, ...unkeyed } = input;
    expect(bookAgainInput.safeParse(unkeyed).success).toBe(false);
    expect(idempotentProcedures).toContain('booking.programme.bookAgain');
  });

  it('answers the confirmed enrollment, and refuses `assessment_needed` or `feature_off`', () => {
    expect(bookAgainOutput.parse({ enrollmentId: HOLD })).toStrictEqual({ enrollmentId: HOLD });
    // 006:T033 (B-FA lane k, rule d): the switch's own cause, `feature_off` (FR-763).
    expect(bookAgainRefusal.options).toStrictEqual([
      'assessment_needed',
      // 006:T034 (B-FA lane k, rule d; FR-764): `programme_disabled` removed.
      'feature_off',
    ]);
  });
});

describe('programme.pay on recitation (FR-753)', () => {
  it('refuses a recitation offer by months with `in_full_only`', () => {
    expect(programmePayRefusal.options).toContain('in_full_only');
  });
});

// 006:T028, second part (B-FA; the owner's Q-r1 (a), additions 1 and 2 and «موافق عالكل» of
// 2026-12-01): the slot's renewal hold. Additive. (The package's lock and late lists went with its
// switch: B-FA lane r2, 2026-12-01.)
describe('the renewal at the end and its guard (FR-754)', () => {
  it('answers a slot held for a renewal with the student’s name and the window’s end, optionally', () => {
    const slot = {
      id: HOLD,
      dayOfWeek: 4,
      startTimeLocal: '09:00',
      durationMinutes: 60,
      timezone: 'Africa/Cairo',
      isActive: true,
      state: 'booked',
      renewalHold: { studentName: 'مريم', until: '2026-12-10T08:00:00.000Z' },
    };
    expect(teacherSlot.parse(slot)).toStrictEqual(slot);
  });
});
