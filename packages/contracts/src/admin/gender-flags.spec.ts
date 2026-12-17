// T013 of specs/005-certification — the administrator's `genderFlags` schemas of
// contracts/admin-surface.md (FR-614, FR-615; research R-409; the note under T013, Q-G1 (a)).
// Written before the schemas, and run red first.
//
// `list` takes an optional status (the queue's `open` unless said) and a flag id as its cursor;
// `get` adds the raiser's reason, the resolution and the preview of what a correction would end;
// `raise` names the person as `targetUserId` (never `userId`), an optional report, a reason and a
// key; `dismiss` a flag, a reason and a key. 005:T041: `get` answers the flagged person with their
// gender, and `correct` and `fraudBan` may carry the gender seen.
import { describe, expect, it } from 'vitest';

import { isIdempotentProcedure } from '../idempotent-procedures.js';
import {
  adminGenderFlagsCorrectInput,
  adminGenderFlagsCorrectOutput,
  adminGenderFlagsDismissInput,
  adminGenderFlagsFraudBanInput,
  adminGenderFlagsGetInput,
  adminGenderFlagsGetOutput,
  adminGenderFlagsListInput,
  adminGenderFlagsListOutput,
  adminGenderFlagsRaiseInput,
  adminGenderFlagsRaiseOutput,
  genderFlagDecisionRefusal,
  genderFlagOutcome,
  genderFlagStatus,
} from './gender-flags.js';

const FLAG = '0199d0a0-0000-7000-8000-0000000000f1';
const FLAGGED = '0199d0a0-0000-7000-8000-0000000000a2';
const RAISER = '0199d0a0-0000-7000-8000-0000000000a1';
const REPORT = '0199d0a0-0000-7000-8000-0000000000c1';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';
const ADMIN = '0199d0a0-0000-7000-8000-0000000000b9';
const KEY = 'flag-decision-key-for-the-spec-0001';
const REASON = 'المستندات تثبت خطأ في التسجيل';

const ITEM = {
  flagId: FLAG,
  flaggedUserId: FLAGGED,
  raisedByUserId: RAISER,
  reportId: null,
  status: 'open',
  createdAt: '2026-11-18T09:00:00.000Z',
};

describe('the statuses', () => {
  it('a flag is open, corrected, fraud_ban or dismissed; it closes to one of the last three', () => {
    expect(genderFlagStatus.options).toEqual(['open', 'corrected', 'fraud_ban', 'dismissed']);
    expect(genderFlagOutcome.options).toEqual(['corrected', 'fraud_ban', 'dismissed']);
    expect(genderFlagDecisionRefusal.options).toEqual([
      'already_resolved',
      'open_exists',
      'report_target_mismatch',
      // 005:T015 (Q-G5 (b)): an applicant's fraud ban without the note the applicant sees.
      'applicant_note_required',
      // 005:T041 (V2): the declared gender is no longer the one the administrator saw.
      'gender_changed',
    ]);
  });
});

// 005:T041 (V2): the person named on `get` alone, and the gender seen, compared and never written.
describe('the flagged person and the gender seen (005:T041)', () => {
  const FLAGGED_PERSON = { displayName: 'مريم علي', role: 'student', declaredGender: 'female' };
  const DETAIL = {
    ...ITEM,
    reason: REASON,
    resolution: null,
    correctionWouldEnd: { count: 0, enrollmentIds: [], lines: [] },
  };

  it('get answers the name, the role and the declared gender; an older answer without them still reads', () => {
    expect(adminGenderFlagsGetOutput.parse({ ...DETAIL, flagged: FLAGGED_PERSON })).toEqual({
      ...DETAIL,
      flagged: FLAGGED_PERSON,
    });
    expect(adminGenderFlagsGetOutput.parse(DETAIL)).toEqual(DETAIL);
    const deleted = { displayName: null, role: null, declaredGender: 'male' };
    expect(adminGenderFlagsGetOutput.parse({ ...DETAIL, flagged: deleted }).flagged).toEqual(
      deleted,
    );
  });

  it.each([
    ['correct', adminGenderFlagsCorrectInput],
    ['fraudBan', adminGenderFlagsFraudBanInput],
  ] as const)('%s takes the gender seen, or none, and no other word', (_name, input) => {
    const call = { flagId: FLAG, reason: REASON, idempotencyKey: KEY };
    expect(input.parse({ ...call, seenDeclared: 'female' })).toEqual({
      ...call,
      seenDeclared: 'female',
    });
    expect(input.parse(call)).toEqual(call);
    expect(input.safeParse({ ...call, seenDeclared: 'other' }).success).toBe(false);
  });
});

describe('genderFlags.list', () => {
  it('takes an optional status and cursor, the queue being the open flags', () => {
    expect(adminGenderFlagsListInput.parse({})).toEqual({ status: 'open' });
    expect(adminGenderFlagsListInput.parse({ status: 'dismissed', cursor: FLAG })).toEqual({
      status: 'dismissed',
      cursor: FLAG,
    });
    expect(adminGenderFlagsListInput.safeParse({ status: 'closed' }).success).toBe(false);
  });

  it('answers each flag by ids, with no reason and no gender', () => {
    const page = { items: [{ ...ITEM, reason: REASON, gender: 'male' }], nextCursor: FLAG };
    expect(adminGenderFlagsListOutput.parse(page)).toEqual({ items: [ITEM], nextCursor: FLAG });
    expect(
      adminGenderFlagsListOutput.parse({
        items: [{ ...ITEM, raisedByUserId: null, reportId: REPORT }],
      }),
    ).toEqual({ items: [{ ...ITEM, raisedByUserId: null, reportId: REPORT }] });
  });
});

// 005:T023 (B49, Q-G1 (b); admin-surface.md:22 as amended): the preview is a count and one line per
// enrollment a correction would end: the enrollment, its subject, its sessions and the other party
// (an id, and a name null once that account is deleted). `enrollmentIds` stays beside the lines,
// one per line in the lines' order: an output field is never removed (R-API-9; B49's quickstart run).
const SUBJECT = {
  id: '0199d0a0-0000-7000-8000-0000000000d1',
  nameAr: 'التجويد',
  nameEn: 'Tajweed',
};
const COUNTERPART = '0199d0a0-0000-7000-8000-0000000000a3';
const LINE = {
  enrollmentId: ENROLLMENT,
  subject: SUBJECT,
  sessions: 8,
  counterpart: { userId: COUNTERPART, displayName: 'فاطمة' },
};

/** A preview of `lines`: the count, the lines' ids in their order (R-API-9) and the lines. */
const previewOf = <Line extends { readonly enrollmentId: string }>(lines: readonly Line[]) => ({
  count: lines.length,
  enrollmentIds: lines.map(({ enrollmentId }) => enrollmentId),
  lines,
});

/** A flag's detail with `correctionWouldEnd` as given. */
const detailWith = (correctionWouldEnd: unknown) => ({
  ...ITEM,
  reason: REASON,
  resolution: null,
  correctionWouldEnd,
});

describe('genderFlags.get', () => {
  it('adds the reason, the resolution and the preview of a correction', () => {
    const open = detailWith(previewOf([LINE]));
    expect(adminGenderFlagsGetInput.parse({ flagId: FLAG })).toEqual({ flagId: FLAG });
    expect(adminGenderFlagsGetOutput.parse({ ...open, gender: 'female' })).toEqual(open);
    const dismissed = {
      ...open,
      status: 'dismissed',
      resolution: {
        outcome: 'dismissed',
        note: REASON,
        resolvedAt: '2026-11-18T10:00:00.000Z',
        resolvedByAdminId: ADMIN,
      },
      correctionWouldEnd: previewOf([]),
    };
    expect(adminGenderFlagsGetOutput.parse(dismissed)).toEqual(dismissed);
    expect(
      adminGenderFlagsGetOutput.safeParse(detailWith({ ...previewOf([]), count: -1 })).success,
    ).toBe(false);
  });

  it('draws each line: the enrollment, its subject, its sessions and the other party', () => {
    const gone = { ...LINE, counterpart: { userId: COUNTERPART, displayName: null } };
    const preview = previewOf([LINE, gone]);
    const parsed = adminGenderFlagsGetOutput.parse(detailWith(preview));
    expect(parsed.correctionWouldEnd).toEqual(preview);
    expect(parsed.correctionWouldEnd.lines[1]?.counterpart.displayName).toBeNull();
  });

  it('keeps enrollmentIds beside the lines, one per line in their order (R-API-9)', () => {
    const other = { ...LINE, enrollmentId: '0199d0a0-0000-7000-8000-0000000000e2' };
    const parsed = adminGenderFlagsGetOutput.parse(detailWith(previewOf([LINE, other])));
    expect(parsed.correctionWouldEnd.enrollmentIds).toEqual([ENROLLMENT, other.enrollmentId]);
    const { enrollmentIds: _dropped, ...withoutIds } = previewOf([LINE]);
    for (const preview of [
      withoutIds,
      { ...previewOf([LINE, other]), enrollmentIds: [other.enrollmentId, ENROLLMENT] },
      { ...previewOf([LINE]), enrollmentIds: [] },
    ]) {
      expect(adminGenderFlagsGetOutput.safeParse(detailWith(preview)).success).toBe(false);
    }
  });

  it('refuses a line without its enrollment, subject, sessions or other party', () => {
    expect(adminGenderFlagsGetOutput.safeParse(detailWith(previewOf([LINE]))).success).toBe(true);
    for (const line of [
      { ...LINE, enrollmentId: 'enrollment' },
      { ...LINE, subject: { id: SUBJECT.id, nameAr: 'التجويد' } },
      { ...LINE, sessions: 0 },
      { ...LINE, sessions: 1.5 },
      { ...LINE, counterpart: { displayName: 'فاطمة' } },
      { ...LINE, counterpart: { userId: COUNTERPART } },
    ]) {
      expect(
        adminGenderFlagsGetOutput.safeParse(detailWith({ ...previewOf([LINE]), lines: [line] }))
          .success,
      ).toBe(false);
    }
  });

  it('refuses a count that is not the number of lines', () => {
    expect(adminGenderFlagsGetOutput.safeParse(detailWith(previewOf([LINE, LINE]))).success).toBe(
      true,
    );
    for (const preview of [
      { ...previewOf([LINE]), count: 2 },
      { ...previewOf([LINE]), count: 0 },
      { ...previewOf([]), count: 1 },
    ]) {
      expect(adminGenderFlagsGetOutput.safeParse(detailWith(preview)).success).toBe(false);
    }
  });
});

describe('genderFlags.raise', () => {
  it('names the person as targetUserId, with an optional report, a reason and a key', () => {
    const alone = { targetUserId: FLAGGED, reason: REASON, idempotencyKey: KEY };
    expect(adminGenderFlagsRaiseInput.parse(alone)).toEqual(alone);
    expect(adminGenderFlagsRaiseInput.parse({ ...alone, reportId: REPORT })).toEqual({
      ...alone,
      reportId: REPORT,
    });
    // 002:T154: a gender is refused, where it was dropped.
    expect(adminGenderFlagsRaiseInput.safeParse({ ...alone, gender: 'male' }).success).toBe(false);
    expect(adminGenderFlagsRaiseOutput.parse({ flagId: FLAG })).toEqual({ flagId: FLAG });
    expect(isIdempotentProcedure('genderFlags.raise')).toBe(true);
  });

  it('refuses no person, no reason, no key and a report that is not an id', () => {
    for (const input of [
      { reason: REASON, idempotencyKey: KEY },
      { targetUserId: FLAGGED, reason: ' ', idempotencyKey: KEY },
      { targetUserId: FLAGGED, reason: REASON },
      { targetUserId: FLAGGED, reason: REASON, idempotencyKey: KEY, reportId: 'report' },
    ]) {
      expect(adminGenderFlagsRaiseInput.safeParse(input).success).toBe(false);
    }
  });
});

describe('genderFlags.dismiss', () => {
  it('takes the flag, a reason and a key, and is keyed by the kernel', () => {
    const input = { flagId: FLAG, reason: REASON, idempotencyKey: KEY };
    expect(adminGenderFlagsDismissInput.parse(input)).toEqual(input);
    expect(
      adminGenderFlagsDismissInput.safeParse({ flagId: FLAG, idempotencyKey: KEY }).success,
    ).toBe(false);
    expect(isIdempotentProcedure('genderFlags.dismiss')).toBe(true);
  });
});

// 005:T014 (FR-616; research R-409; admin-surface.md, `genderFlags.correct`): the correction takes the
// flag, a reason and a key, never a gender (the other declared gender is the server's, from the
// flag), and answers how many enrollments it ended.
describe('genderFlags.correct', () => {
  it('takes the flag, a reason and a key, refuses a gender (002:T154), and is keyed by the kernel', () => {
    const input = { flagId: FLAG, reason: REASON, idempotencyKey: KEY };
    expect(adminGenderFlagsCorrectInput.parse(input)).toEqual(input);
    for (const gender of [{ gender: 'female' }, { to: 'male' }]) {
      expect(adminGenderFlagsCorrectInput.safeParse({ ...input, ...gender }).success).toBe(false);
    }
    expect(
      adminGenderFlagsCorrectInput.safeParse({ flagId: FLAG, idempotencyKey: KEY }).success,
    ).toBe(false);
    expect(isIdempotentProcedure('genderFlags.correct')).toBe(true);
  });

  it('answers the number of enrollments it ended, a whole number, and nothing else', () => {
    expect(adminGenderFlagsCorrectOutput.parse({ endedEnrollments: 2, from: 'male' })).toEqual({
      endedEnrollments: 2,
    });
    expect(adminGenderFlagsCorrectOutput.safeParse({ endedEnrollments: -1 }).success).toBe(false);
  });
});

// 005:T015 (FR-617; SRS FR-GENDER-6; research R-409; the note under T015, Q-G5 (b)): the fraud ban
// takes the flag, a reason, an optional note the applicant sees (`applications.ban`'s `note`) and
// a key, never a gender; it answers nothing.
describe('genderFlags.fraudBan', () => {
  it('takes the flag, a reason, an optional applicant note and a key, refuses a gender (002:T154), keyed', () => {
    const input = { flagId: FLAG, reason: REASON, idempotencyKey: KEY };
    expect(adminGenderFlagsFraudBanInput.parse(input)).toEqual(input);
    expect(adminGenderFlagsFraudBanInput.safeParse({ ...input, gender: 'male' }).success).toBe(
      false,
    );
    expect(
      adminGenderFlagsFraudBanInput.parse({ ...input, applicantNote: ' تم رفض الطلب ' }),
    ).toEqual({ ...input, applicantNote: 'تم رفض الطلب' });
    expect(adminGenderFlagsFraudBanInput.safeParse({ ...input, applicantNote: ' ' }).success).toBe(
      false,
    );
    expect(
      adminGenderFlagsFraudBanInput.safeParse({ flagId: FLAG, idempotencyKey: KEY }).success,
    ).toBe(false);
    expect(isIdempotentProcedure('genderFlags.fraudBan')).toBe(true);
  });
});

// R3 integration, the owner's «Approve all six» item 5 (003:T135, FR-358 as amended): each line also
// carries the package's track and, when its package names an ijazah of the list, the riwaya, so the
// panel names it «إجازة برواية …» or by its track, never by its subject; both optional (R-API-9).
describe('genderFlags.get: a line by its track and riwaya (R3, item 5)', () => {
  const RIWAYA = {
    id: '0199d0a0-0000-7000-8000-0000000209a1',
    nameAr: 'ورش عن نافع',
    nameEn: 'Warsh from Nafi',
  };

  it('carries the track and the riwaya, and parses a line of before without them', () => {
    const named = { ...LINE, track: 'ijazah_track', riwaya: RIWAYA };
    const recitation = { ...LINE, track: 'recitation' };
    const preview = previewOf([named, recitation, LINE]);
    expect(adminGenderFlagsGetOutput.parse(detailWith(preview)).correctionWouldEnd).toEqual(
      preview,
    );
  });

  it('refuses a track that is not one or a riwaya without its names', () => {
    for (const line of [
      { ...LINE, track: 'tajweed' },
      { ...LINE, riwaya: { id: RIWAYA.id, nameAr: 'ورش' } },
    ]) {
      expect(
        adminGenderFlagsGetOutput.safeParse(detailWith({ ...previewOf([LINE]), lines: [line] }))
          .success,
      ).toBe(false);
    }
  });
});
