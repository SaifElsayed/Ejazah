// 006:T046 (B-MW; SRS DEC-127; FR-791, FR-793; the owner's A1 and A3; the reviewer's ruling of
// 2026-12-03 on FR-791) — `bookAgain`'s three per-track rules, with no database:
//
//   - THE SWITCH: each track reads its own key, `book_again_enabled` for recitation and
//     `ijazah_book_again_enabled` for the ijazah track; neither reads the other;
//   - THE PAIR CHECK'S TRACK: the ijazah track asks the pair's ijazah-track programmes only (a
//     recitation-only assessment answers `assessment_needed`); recitation keeps FR-761's rule, any
//     track's programme;
//   - THE RATES: those in force at the booking, `ijazah_half_release_percent` included on the ijazah
//     track (a new ijazah programme, as the free ijazah booking reads them), the half null on
//     recitation.
// The booking itself, its locks and its refusals over the real tables: tests/db-integrity/
// book-again.spec.ts.
import { addMinutes } from '@ijazah/time';
import { rateOfText } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { AssessmentOutcome } from '../sessions/index.js';
import {
  BOOK_AGAIN_SETTING,
  bookAgainSwitchOn,
  type BookAgainOpenReads,
  bookAgainOpenAmong,
  heldAnAssessment,
  heldOnTrackOf,
  IJAZAH_BOOK_AGAIN_SETTING,
  ratesInForce,
} from './book-again.service.js';
import { bindEgpView } from '../catalog/index.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindEgpView({
  database: {} as Transaction,
  rates: { ratesInForce: async () => new Map([['EGP', rateOfText('50')]]) },
  discounts: { discountOf: async () => null },
});

/** A settings reader over `values`, recording every key read. */
function settingsOf(values: Readonly<Record<string, unknown>>) {
  const read: string[] = [];
  const settings = {
    read: async (key: string) => {
      read.push(key);
      if (!(key in values)) throw new Error(`unplanted setting ${key}`);
      return values[key];
    },
  } as unknown as SettingsReader;
  return { settings, read };
}

const RATES = {
  teacher_share_percent: 70,
  assessment_teacher_share_percent: 60,
  ijazah_half_release_percent: 25,
};

describe('bookAgainSwitchOn: each track its own switch (006:T046, FR-793)', () => {
  it('names the two keys', () => {
    expect(BOOK_AGAIN_SETTING).toBe('book_again_enabled');
    expect(IJAZAH_BOOK_AGAIN_SETTING).toBe('ijazah_book_again_enabled');
  });

  it.each([
    [1, 0, true, false],
    [0, 1, false, true],
    [1, 1, true, true],
    [0, 0, false, false],
  ])(
    'book_again_enabled %i, ijazah_book_again_enabled %i: recitation %s, ijazah %s',
    async (recitation, ijazah, recitationOn, ijazahOn) => {
      const { settings, read } = settingsOf({
        book_again_enabled: recitation,
        ijazah_book_again_enabled: ijazah,
      });
      expect(await bookAgainSwitchOn(settings, 'recitation')).toBe(recitationOn);
      expect(read).toEqual(['book_again_enabled']);
      expect(await bookAgainSwitchOn(settings, 'ijazah_track')).toBe(ijazahOn);
      expect(read).toEqual(['book_again_enabled', 'ijazah_book_again_enabled']);
    },
  );
});

describe('the pair check’s track (006:T046, FR-791, A1)', () => {
  const tx = {} as Transaction;
  const PAIR = { studentUserId: 'student', teacherUserId: 'teacher' };
  const DELIVERED: AssessmentOutcome = {
    kind: 'delivered',
    endsAt: new Date('2026-12-01T18:00:00Z'),
  };

  it('asks the ijazah track’s programmes only, and any track’s for recitation', () => {
    expect(heldOnTrackOf('ijazah_track')).toBe('ijazah_track');
    expect(heldOnTrackOf('recitation')).toBeUndefined();
  });

  it('is false for the ijazah track when the pair’s only delivered assessment is a recitation one', async () => {
    // The pair: one recitation programme, its assessment delivered; no ijazah-track programme.
    const programmes: Readonly<Record<string, readonly string[]>> = {
      any: ['recitation-programme'],
      ijazah_track: [],
    };
    const reads = {
      programmesOf: async (_tx: unknown, _s: string, _t: string, track?: string) => [
        ...(programmes[track ?? 'any'] ?? []),
      ],
      outcome: async () => DELIVERED,
      wishedCloses: async () => new Map(),
    };
    const held = (track: 'recitation' | 'ijazah_track') =>
      heldAnAssessment(tx, { ...PAIR, track: heldOnTrackOf(track) }, reads as never);
    expect(await held('ijazah_track')).toBe(false);
    expect(await held('recitation')).toBe(true);
  });
});

describe('ratesInForce: the rates at the booking (006:T046, FR-791, FR-746)', () => {
  it('reads the half on the ijazah track, as the free ijazah booking does', async () => {
    const { settings, read } = settingsOf(RATES);
    expect(await ratesInForce(settings, 'ijazah_track')).toEqual({
      teacherSharePercent: 70,
      assessmentTeacherPercent: 60,
      halfReleasePercent: 25,
    });
    expect([...read].sort()).toEqual([
      'assessment_teacher_share_percent',
      'ijazah_half_release_percent',
      'teacher_share_percent',
    ]);
  });

  it('leaves the half null on recitation, never reading it', async () => {
    const { settings, read } = settingsOf(RATES);
    expect(await ratesInForce(settings, 'recitation')).toEqual({
      teacherSharePercent: 70,
      assessmentTeacherPercent: 60,
      halfReleasePercent: null,
    });
    expect(read).not.toContain('ijazah_half_release_percent');
  });
});

// 006:T052 (SRS DEC-146; FR-803): the one rule «احجز مجددًا مع الشيخ» is drawn by, for every pair of a
// page at once.
describe('bookAgainOpenAmong: which teachers the student may book again (006:T052, FR-803)', () => {
  const tx = {} as Transaction;
  const A = 'teacher-a';
  const B = 'teacher-b';
  const HELD_AT = new Date('2026-12-01T18:00:00Z');
  const STUDENT = { userId: 'student', gender: 'female' as RequesterGender };
  const ON = {
    book_again_enabled: 1,
    ijazah_book_again_enabled: 1,
    recitation_assessment_price_egypt_usd_cents: 400,
    recitation_assessment_price_usd_cents: 400,
    assessment_price_egypt_usd_cents: 600,
    assessment_price_usd_cents: 600,
    recitation_assessment_duration_minutes: 30,
    assessment_duration_minutes: 45,
  };

  /** Two teachers, each with a programme package on both tracks and both assessments held. */
  function worldOf(over: Partial<Record<keyof typeof ON, number>> = {}) {
    const { settings, read } = settingsOf({ ...ON, ...over });
    const asked: string[] = [];
    const both = (teacherUserId: string) =>
      (['recitation', 'ijazah_track'] as const).map((track) => ({
        teacherUserId,
        track,
        isProgramme: true,
        enrollmentId: `${teacherUserId}-${track}`,
      }));
    const all = [...both(A), ...both(B)];
    const reads: BookAgainOpenReads = {
      visibleTeachers: async (_tx, gender, { purpose, teacherIds }) => {
        asked.push(`visible ${gender} ${purpose} ${teacherIds.join(',')}`);
        return teacherIds.map((id) => ({ id }));
      },
      packagesOf: async (_tx, teacherIds) => {
        asked.push(`packages ${teacherIds.join(',')}`);
        return all.filter(({ teacherUserId }) => teacherIds.includes(teacherUserId));
      },
      programmesAmong: async (_tx, studentUserId, teacherIds) => {
        asked.push(`programmes ${studentUserId} ${teacherIds.join(',')}`);
        return all.filter(({ teacherUserId }) => teacherIds.includes(teacherUserId));
      },
      heldAmong: async (_tx, enrollmentIds) => {
        asked.push(`held ${enrollmentIds.join(',')}`);
        return new Map(enrollmentIds.map((id) => [id, HELD_AT] as const));
      },
      wishedClosesAmong: async (_tx, studentUserId, teacherIds) => {
        asked.push(`closes ${studentUserId} ${teacherIds.join(',')}`);
        return new Map();
      },
    };
    const open = async (
      pairs: readonly (readonly [string, 'recitation' | 'ijazah_track'])[],
      changed: Partial<BookAgainOpenReads> = {},
    ) => {
      const asPairs = pairs.map(([teacherUserId, track]) => ({ teacherUserId, track }));
      const answer = await bookAgainOpenAmong(tx, STUDENT, asPairs, settings, {
        ...reads,
        ...changed,
      });
      return asPairs.map((pair) => answer.has(pair));
    };
    return { open, asked, read };
  }

  it('is open with the switch on, the teacher visible, a programme package and an assessment held', async () => {
    expect(
      await worldOf().open([
        [A, 'recitation'],
        [B, 'ijazah_track'],
      ]),
    ).toEqual([true, true]);
  });

  it('answers a whole page with one read of each kind, every teacher asked once', async () => {
    const { open, asked } = worldOf();
    await open([
      [A, 'recitation'],
      [B, 'recitation'],
      [A, 'ijazah_track'],
      [A, 'recitation'],
    ]);
    expect(asked).toEqual([
      `visible female book ${A},${B}`,
      `packages ${A},${B}`,
      `programmes student ${A},${B}`,
      `held ${A}-recitation,${A}-ijazah_track,${B}-recitation,${B}-ijazah_track`,
      `closes student ${A},${B}`,
    ]);
  });

  it('is closed on the track whose switch is off, and reads nothing when every track asked is off', async () => {
    const off = worldOf({ book_again_enabled: 0 });
    expect(
      await off.open([
        [A, 'recitation'],
        [A, 'ijazah_track'],
      ]),
    ).toEqual([false, true]);
    const none = worldOf({ book_again_enabled: 0 });
    expect(await none.open([[A, 'recitation']])).toEqual([false]);
    expect(none.asked).toEqual([]);
  });

  it('is closed on a track whose assessment fee is unset (the package is not shown)', async () => {
    expect(
      await worldOf({ recitation_assessment_price_usd_cents: 0 }).open([
        [A, 'recitation'],
        [A, 'ijazah_track'],
      ]),
    ).toEqual([false, true]);
  });

  it('is closed for a teacher no longer visible to the student, whose packages and past are not read', async () => {
    const { open, asked } = worldOf();
    expect(
      await open(
        [
          [A, 'recitation'],
          [B, 'recitation'],
        ],
        { visibleTeachers: async () => [{ id: B }] },
      ),
    ).toEqual([false, true]);
    expect(asked.join(' ')).not.toContain(A);
  });

  it('is closed with no active programme package on that track', async () => {
    const packagesOf = async () => [
      { teacherUserId: A, track: 'ijazah_track' as const, isProgramme: true },
      { teacherUserId: A, track: 'recitation' as const, isProgramme: false },
    ];
    expect(
      await worldOf().open(
        [
          [A, 'recitation'],
          [A, 'ijazah_track'],
        ],
        { packagesOf },
      ),
    ).toEqual([false, true]);
  });

  it('needs an assessment held: any track’s for recitation, its own for the ijazah track (FR-761, FR-791)', async () => {
    const onlyHeld = (enrollmentId: string) => ({
      heldAmong: async () => new Map([[enrollmentId, HELD_AT]]),
    });
    const pairs = [
      [A, 'recitation'],
      [A, 'ijazah_track'],
      [B, 'recitation'],
    ] as const;
    expect(await worldOf().open(pairs, onlyHeld(`${A}-ijazah_track`))).toEqual([true, true, false]);
    expect(await worldOf().open(pairs, onlyHeld(`${A}-recitation`))).toEqual([true, false, false]);
    expect(await worldOf().open(pairs, { heldAmong: async () => new Map() })).toEqual([
      false,
      false,
      false,
    ]);
  });

  // 006:T070 (SRS DEC-161): the close counts on both tracks, and only until a newer assessment.
  it('is closed with the teacher whose wish closed a programme, until an assessment held after it', async () => {
    const pairs = [
      [A, 'recitation'],
      [A, 'ijazah_track'],
      [B, 'recitation'],
    ] as const;
    const closedAt = (at: Date) => ({ wishedClosesAmong: async () => new Map([[A, at]]) });
    const later = new Date(addMinutes(HELD_AT, 1));
    const before = new Date(addMinutes(HELD_AT, -1));
    expect(await worldOf().open(pairs, closedAt(later))).toEqual([false, false, true]);
    expect(await worldOf().open(pairs, closedAt(before))).toEqual([true, true, true]);
  });

  it('reads nothing for no pair', async () => {
    const { open, asked, read } = worldOf();
    expect(await open([])).toEqual([]);
    expect(asked).toEqual([]);
    expect(read).toEqual([]);
  });
});
