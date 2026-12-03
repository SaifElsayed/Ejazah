// 006:T046 (B-MW; SRS DEC-128; FR-794 to FR-797; the owner's §I 47 and §I 51; the reviewer's ruling
// of 2026-12-03 on FR-797) — the assessment's notes in the contracts, written before the fields:
//
//   - `programme.offer`'s input: `assessmentNotes`, trimmed, 1 to 1,000 characters, not blank, and
//     required (VALIDATION_FAILED when absent); the old `level`, `readiness` and `expectedLength`
//     accepted and ignored, no longer required (R-API-9: kept, deprecated);
//   - the offer as both reads show it (and the administrator's, which reuses it): `assessmentNotes`
//     required, the old three still required (`contract:snapshot --check` refuses an output field
//     that stops being required) and each able to carry the notes' text, up to 1,000;
//   - the teacher's offer form's terms: `lastNotes`, the pair's last notes on the same track,
//     nullable and optional (additive).
import { describe, expect, it } from 'vitest';

import {
  PROGRAMME_NOTES_MAX_LENGTH,
  programmeOffer,
  programmeOfferInput,
  programmeOfferTerms,
} from './programme.js';

const NOTES = 'يحفظ جزء عم بثبات، ويخلط بين المتشابهات أحيانًا.';

const OFFER_INPUT = {
  enrollmentId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
  assessmentNotes: NOTES,
  durationMinutes: 45,
  sessionCount: 40,
  idempotencyKey: 'offer-notes-key-0001',
} as const;

const OFFER = {
  assessmentNotes: NOTES,
  level: NOTES,
  readiness: NOTES,
  expectedLength: NOTES,
  durationMinutes: 45,
  sessionCount: 40,
  total_piasters: 1_000_000,
  sessionPrice_piasters: 25_000,
  offeredAt: '2026-12-03T16:00:00.000Z',
} as const;

const TERMS = {
  slotMinutes: 60,
  prices: { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 },
} as const;

describe('programme.offer’s input: the notes (006:T046, FR-794, FR-797)', () => {
  it('takes the notes alone, trimmed, with none of the old three', () => {
    const parsed = programmeOfferInput.parse({ ...OFFER_INPUT, assessmentNotes: `  ${NOTES}  ` });
    expect(parsed.assessmentNotes).toBe(NOTES);
  });

  it('takes 1 and 1,000 characters, and refuses empty, blank and 1,001', () => {
    expect(PROGRAMME_NOTES_MAX_LENGTH).toBe(1000);
    const notes = (assessmentNotes: string) =>
      programmeOfferInput.safeParse({ ...OFFER_INPUT, assessmentNotes }).success;
    expect(notes('ا')).toBe(true);
    expect(notes('ا'.repeat(1000))).toBe(true);
    expect(notes('')).toBe(false);
    expect(notes('   ')).toBe(false);
    expect(notes('ا'.repeat(1001))).toBe(false);
  });

  it('refuses an offer with no notes, even one carrying the old three (an old build)', () => {
    const { assessmentNotes: _notes, ...none } = OFFER_INPUT;
    expect(programmeOfferInput.safeParse(none).success).toBe(false);
    const old = { ...none, level: 'جزء عم', readiness: 'جاهز', expectedLength: 'سنة' };
    const result = programmeOfferInput.safeParse(old);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map(({ path }) => path.join('.'))).toContain('assessmentNotes');
  });

  it('accepts the old three beside the notes, and keeps the notes as sent', () => {
    const parsed = programmeOfferInput.parse({
      ...OFFER_INPUT,
      level: 'جزء عم',
      readiness: 'جاهز',
      expectedLength: 'سنة',
    });
    expect(parsed.assessmentNotes).toBe(NOTES);
  });
});

describe('the offer as the reads show it: the notes, and the old three carrying them (FR-797)', () => {
  it('answers the notes, each old field carrying them', () => {
    expect(programmeOffer.parse(OFFER)).toEqual(OFFER);
  });

  it('requires the notes and still requires the old three', () => {
    for (const field of ['assessmentNotes', 'level', 'readiness', 'expectedLength'] as const) {
      const { [field]: _dropped, ...rest } = OFFER;
      expect(programmeOffer.safeParse(rest).success).toBe(false);
    }
  });

  it('carries 1,000 characters in the notes and in each old field, never 1,001', () => {
    const long = 'ا'.repeat(1000);
    const carried = { ...OFFER, assessmentNotes: long, level: long, readiness: long, expectedLength: long };
    expect(programmeOffer.safeParse(carried).success).toBe(true);
    expect(programmeOffer.safeParse({ ...carried, assessmentNotes: `${long}ا` }).success).toBe(false);
  });
});

describe('the offer form’s terms: the pair’s last notes (006:T046, FR-796, §I 51)', () => {
  it('answers the last notes, null, or nothing', () => {
    expect(programmeOfferTerms.parse({ ...TERMS, lastNotes: NOTES }).lastNotes).toBe(NOTES);
    expect(programmeOfferTerms.parse({ ...TERMS, lastNotes: null }).lastNotes).toBeNull();
    expect(programmeOfferTerms.parse(TERMS)).not.toHaveProperty('lastNotes');
  });

  it('refuses last notes above 1,000 characters', () => {
    expect(
      programmeOfferTerms.safeParse({ ...TERMS, lastNotes: 'ا'.repeat(1001) }).success,
    ).toBe(false);
  });
});
