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
//
// 006:T049 (R4; SRS DEC-140; FR-794 to FR-796 as amended, FR-801): the notes the pair keeps on a
// track: `programme.get`'s `notes` (the text, its track, its last edit and whether the caller may
// edit it), `programme.notes.update` (keyed, strict, the same 1 to 1,000 characters) and its one
// cause, and the administrator's `notes` with every edit's old and new text; the administrator's hide
// and its undo (the owner's «أ» of 2026-12-15).
import { describe, expect, it } from 'vitest';

import {
  programmesGetOutput,
  programmesHideNotesInput,
  programmesNotesHiddenOutput,
  programmesNotesHideRefusal,
  programmesShowNotesInput,
} from './admin/programme.js';
import { idempotentProcedures } from './idempotent-procedures.js';
import {
  PROGRAMME_NOTES_MAX_LENGTH,
  programmeNotes,
  programmeNotesUpdateInput,
  programmeNotesUpdateOutput,
  programmeNotesUpdateRefusal,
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
    const carried = {
      ...OFFER,
      assessmentNotes: long,
      level: long,
      readiness: long,
      expectedLength: long,
    };
    expect(programmeOffer.safeParse(carried).success).toBe(true);
    expect(programmeOffer.safeParse({ ...carried, assessmentNotes: `${long}ا` }).success).toBe(
      false,
    );
  });
});

describe('the offer form’s terms: the pair’s last notes (006:T046, FR-796, §I 51)', () => {
  it('answers the last notes, null, or nothing', () => {
    expect(programmeOfferTerms.parse({ ...TERMS, lastNotes: NOTES }).lastNotes).toBe(NOTES);
    expect(programmeOfferTerms.parse({ ...TERMS, lastNotes: null }).lastNotes).toBeNull();
    expect(programmeOfferTerms.parse(TERMS)).not.toHaveProperty('lastNotes');
  });

  it('refuses last notes above 1,000 characters', () => {
    expect(programmeOfferTerms.safeParse({ ...TERMS, lastNotes: 'ا'.repeat(1001) }).success).toBe(
      false,
    );
  });
});

const PAIR_NOTES = {
  text: NOTES,
  track: 'recitation',
  editedAt: '2026-12-09T10:00:00.000Z',
  canEdit: true,
  hidden: false,
} as const;

describe('the pair’s notes as `programme.get` answers them (006:T049, FR-801)', () => {
  it('answers the text, its track, its last edit and whether the caller may edit it', () => {
    expect(programmeNotes.parse({ ...PAIR_NOTES, studentUserId: 'never' })).toEqual(PAIR_NOTES);
    expect(programmeNotes.parse({ ...PAIR_NOTES, canEdit: false }).canEdit).toBe(false);
  });

  it('says whether the administration hid the text, with no reason', () => {
    expect(programmeNotes.parse({ ...PAIR_NOTES, hidden: true, hideReason: 'never' })).toEqual({
      ...PAIR_NOTES,
      hidden: true,
    });
    const { hidden: _hidden, ...silent } = PAIR_NOTES;
    expect(programmeNotes.safeParse(silent).success).toBe(false);
  });

  it('says on an offer that its notes are withheld, or nothing', () => {
    expect(programmeOffer.parse({ ...OFFER, notesWithheld: true }).notesWithheld).toBe(true);
    expect(programmeOffer.safeParse({ ...OFFER, notesWithheld: false }).success).toBe(false);
    expect(programmeOffer.parse(OFFER)).not.toHaveProperty('notesWithheld');
  });

  it('refuses a text above 1,000 characters and an unknown track', () => {
    expect(programmeNotes.safeParse({ ...PAIR_NOTES, text: 'ا'.repeat(1001) }).success).toBe(false);
    expect(programmeNotes.safeParse({ ...PAIR_NOTES, track: 'reading' }).success).toBe(false);
  });
});

describe('programme.notes.update (006:T049, FR-801)', () => {
  const UPDATE = {
    enrollmentId: OFFER_INPUT.enrollmentId,
    text: NOTES,
    idempotencyKey: 'notes-update-key-0001',
  } as const;

  it('is keyed', () => {
    expect(idempotentProcedures).toContain('programme.notes.update');
  });

  it('takes the text trimmed, 1 to 1,000 characters, and refuses blank and 1,001', () => {
    expect(programmeNotesUpdateInput.parse({ ...UPDATE, text: `  ${NOTES}  ` }).text).toBe(NOTES);
    const takes = (text: string) =>
      programmeNotesUpdateInput.safeParse({ ...UPDATE, text }).success;
    expect(takes('ا')).toBe(true);
    expect(takes('ا'.repeat(1000))).toBe(true);
    expect(takes('')).toBe(false);
    expect(takes(' \n ')).toBe(false);
    expect(takes('ا'.repeat(1001))).toBe(false);
  });

  it('refuses an input naming a party, a track or no key', () => {
    const { idempotencyKey: _key, ...unkeyed } = UPDATE;
    for (const input of [
      unkeyed,
      { ...UPDATE, studentUserId: UPDATE.enrollmentId },
      { ...UPDATE, track: 'recitation' },
    ]) {
      expect(programmeNotesUpdateInput.safeParse(input).success).toBe(false);
    }
  });

  it('answers the notes as `programme.get` does, and names its causes', () => {
    expect(programmeNotesUpdateOutput.parse(PAIR_NOTES)).toEqual(PAIR_NOTES);
    expect(programmeNotesUpdateRefusal.options).toEqual([
      'notes_not_written',
      'gender_mismatch',
      'chat_blocked',
    ]);
  });
});

describe('the administrator’s notes (006:T049, FR-801)', () => {
  const PROGRAMME = {
    enrollmentId: OFFER_INPUT.enrollmentId,
    teacher: { displayName: 'المعلم أحمد' },
    student: { displayName: 'عمر' },
    state: 'active',
    offerDueAt: null,
    payBy: null,
    offer: null,
    plan: null,
    monthsPaid: 0,
    monthCount: null,
    nextDueAt: null,
    pausedAt: null,
    closedAt: null,
    orders: [],
    requests: [],
    cardSaved: false,
  } as const;

  it('carries the text and every edit with its old and new text and its time', () => {
    const notes = {
      text: NOTES,
      editedAt: '2026-12-09T10:00:00.000Z',
      hidden: null,
      edits: [
        {
          oldText: 'يحفظ جزء عم',
          oldHidden: true,
          newText: NOTES,
          editedAt: '2026-12-09T10:00:00.000Z',
        },
        {
          oldText: null,
          oldHidden: false,
          newText: 'يحفظ جزء عم',
          editedAt: '2026-12-01T10:00:00.000Z',
        },
      ],
    };
    expect(programmesGetOutput.parse({ ...PROGRAMME, notes }).notes).toEqual(notes);
    const hidden = { hiddenAt: '2026-12-10T10:00:00.000Z', reason: 'ألفاظ مسيئة' };
    expect(
      programmesGetOutput.parse({ ...PROGRAMME, notes: { ...notes, hidden } }).notes?.hidden,
    ).toEqual(hidden);
    expect(programmesGetOutput.parse({ ...PROGRAMME, notes: null }).notes).toBeNull();
    expect(programmesGetOutput.parse(PROGRAMME)).not.toHaveProperty('notes');
  });
});

describe('programmes.hideNotes and programmes.showNotes (006:T049, the owner’s «أ» of 2026-12-15)', () => {
  const HIDE = {
    enrollmentId: OFFER_INPUT.enrollmentId,
    textRead: NOTES,
    reason: 'ألفاظ مسيئة',
    idempotencyKey: 'notes-hide-key-000001',
  } as const;

  it.each([
    ['programmes.hideNotes', programmesHideNotesInput],
    ['programmes.showNotes', programmesShowNotesInput],
  ] as const)('%s is keyed and names the text seen, with a reason', (name, input) => {
    expect(idempotentProcedures).toContain(name);
    expect(input.parse(HIDE)).toEqual(HIDE);
    for (const field of ['enrollmentId', 'textRead', 'reason', 'idempotencyKey'] as const) {
      const { [field]: _dropped, ...rest } = HIDE;
      expect(input.safeParse(rest).success, field).toBe(false);
    }
    expect(input.safeParse({ ...HIDE, reason: '   ' }).success).toBe(false);
    expect(input.safeParse({ ...HIDE, textRead: '' }).success).toBe(false);
    expect(input.safeParse({ ...HIDE, text: NOTES }).success).toBe(false);
  });

  it('answer whether the text is hidden now, and name their causes', () => {
    expect(programmesNotesHiddenOutput.parse({ hidden: true, text: NOTES })).toEqual({
      hidden: true,
    });
    expect(programmesNotesHideRefusal.options).toEqual([
      'notes_changed',
      'already_hidden',
      'not_hidden',
    ]);
  });
});
