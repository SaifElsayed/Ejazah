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
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { AssessmentOutcome } from '../sessions/index.js';
import {
  BOOK_AGAIN_SETTING,
  bookAgainSwitchOn,
  heldAnAssessment,
  heldOnTrackOf,
  IJAZAH_BOOK_AGAIN_SETTING,
  ratesInForce,
} from './book-again.service.js';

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
      programmesOf: async (_tx: unknown, _s: string, _t: string, track?: string) =>
        [...(programmes[track ?? 'any'] ?? [])],
      outcome: async () => DELIVERED,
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
