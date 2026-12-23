// T058 of specs/004-sessions — the `users` schemas of contracts/admin-surface.md, "`users`" (FR-481,
// FR-459, FR-451; SRS FR-ADMIN-4). Written before the schemas, and run red first.
//
// `users.list` takes the start of a name and a cursor, and answers each user's id, name (null for a
// deleted one, FR-426), deleted flag, role and account status. `users.get` names the person as
// `targetUserId` (a `userId` key is refused in any input, R-GENDER-4, as `users.requireIdentity`'s
// `targetUserId`) and answers FR-ADMIN-4's fields exactly: no date of birth, which is read only to
// derive `isMinor` and never crosses (PDPL: a minor's data is sensitive; the reviewer's requirement).
import { describe, expect, it } from 'vitest';

import { makeupFallbackLookbackDays } from '../makeup-times.js';
import {
  usersGetInput,
  usersGetOutput,
  usersListInput,
  usersListOutput,
  usersPhotoLinkInput,
  usersRemovePhotoInput,
  usersRemoveSignInIdentityInput,
  usersSignOutEverywhereInput,
} from './users.js';

const USER = '0199d0a0-0000-7000-8000-0000000000c1';
const STUDENT = '0199d0a0-0000-7000-8000-0000000000c2';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';

const TEACHER_RECORD = {
  userId: USER,
  profile: {
    displayName: 'سارة',
    email: 'sara@example.test',
    joinedAt: '2026-09-01T08:00:00.000Z',
    deleted: false,
    teacher: { bio: 'معلمة قرآن', qualification: 'إجازة برواية حفص' },
  },
  role: 'teacher',
  gender: 'female',
  isMinor: false,
  verificationStatus: 'approved',
  accountStatus: 'active',
  cancellationRequests: { total: 3, recent: 1 },
  repeatedAbsences: [
    {
      enrollmentId: ENROLLMENT,
      student: { userId: STUDENT, displayName: null, deleted: true },
      status: 'confirmed',
      teacherNoShows: 5,
    },
  ],
  // T072 of specs/004-sessions (rule d): the hold's end, none held.
  enrollmentsSlotHeldUntil: null,
  // B42b, T075 of specs/004-sessions (rule d): the ban restore window's days (Q-O2 (a)).
  banRestoreWindowDays: 14,
};

// 002:T248: a teacher's stated years, optional and additive.
describe('users.get: the years of teaching (T248)', () => {
  it('answers them beside the bio when stated, and none otherwise', () => {
    const teacher = { ...TEACHER_RECORD.profile.teacher, yearsTeaching: 12 };
    const stated = { ...TEACHER_RECORD, profile: { ...TEACHER_RECORD.profile, teacher } };
    expect(usersGetOutput.parse(stated).profile.teacher).toEqual(teacher);
    expect(usersGetOutput.parse(TEACHER_RECORD).profile.teacher).not.toHaveProperty(
      'yearsTeaching',
    );
  });
});

describe('users.list', () => {
  it('takes an optional name, trimmed, and an optional cursor', () => {
    expect(usersListInput.parse({ name: '  سا  ', cursor: USER })).toEqual({
      name: 'سا',
      cursor: USER,
    });
    expect(usersListInput.parse({})).toEqual({});
  });

  it.each([
    ['a blank name', { name: '   ' }],
    ['a name over 100 characters', { name: 'ا'.repeat(101) }],
    ['a cursor that is no id', { cursor: 'x' }],
  ])('refuses %s', (_name, input) => {
    expect(usersListInput.safeParse(input).success).toBe(false);
  });

  it('answers each user with the name, null for a deleted one, the role and the account status', () => {
    const page = {
      items: [
        {
          userId: USER,
          displayName: 'سارة',
          deleted: false,
          role: 'teacher',
          accountStatus: 'active',
        },
        {
          userId: STUDENT,
          displayName: null,
          deleted: true,
          role: 'student',
          accountStatus: 'banned',
        },
      ],
      nextCursor: STUDENT,
    };
    expect(usersListOutput.parse(page)).toEqual(page);
  });
});

describe('users.get', () => {
  it('names the person as targetUserId, never userId', () => {
    expect(usersGetInput.parse({ targetUserId: USER })).toEqual({ targetUserId: USER });
    expect(Object.keys(usersGetInput.shape)).toEqual(['targetUserId']);
  });

  it("answers a teacher's record with FR-ADMIN-4's fields, the counts and the marked enrollments", () => {
    expect(usersGetOutput.parse(TEACHER_RECORD)).toEqual(TEACHER_RECORD);
  });

  it("answers a student's record without a teacher's profile or repeatedAbsences", () => {
    const student = {
      ...TEACHER_RECORD,
      profile: { ...TEACHER_RECORD.profile, teacher: undefined },
      role: 'student',
      isMinor: true,
      verificationStatus: null,
      repeatedAbsences: undefined,
    };
    const { repeatedAbsences: _absent, ...withoutAbsences } = student;
    const { teacher: _none, ...profile } = student.profile;
    expect(usersGetOutput.parse({ ...withoutAbsences, profile })).toEqual({
      ...withoutAbsences,
      profile,
    });
  });

  it('has no date-of-birth field, and drops one a service would answer (PDPL)', () => {
    const keysOf = (shape: Record<string, unknown>): string[] => Object.keys(shape);
    const all = [...keysOf(usersGetOutput.shape), ...keysOf(usersGetOutput.shape.profile.shape)];
    expect(all.filter((key) => /birth|dob/i.test(key))).toEqual([]);
    const leaked = usersGetOutput.parse({
      ...TEACHER_RECORD,
      dateOfBirth: '2012-03-04',
      profile: { ...TEACHER_RECORD.profile, dateOfBirth: '2012-03-04' },
    });
    expect(JSON.stringify(leaked)).not.toContain('2012-03-04');
  });

  it.each([
    ['a negative count', { cancellationRequests: { total: -1, recent: 0 } }],
    [
      'a joinedAt that is no instant',
      { profile: { ...TEACHER_RECORD.profile, joinedAt: 'yesterday' } },
    ],
    ['an unknown verification status', { verificationStatus: 'maybe' }],
  ])('refuses %s', (_name, change) => {
    expect(usersGetOutput.safeParse({ ...TEACHER_RECORD, ...change }).success).toBe(false);
  });
});

// T077 of specs/004-sessions (FR-509; SRS FR-ADMIN-21; the note under T077, N3): `users.get` answers,
// for a deleted teacher, what is kept (the kept documents' metadata, whether the payout reference is
// kept, the erasure date and the erasure), never the payout reference's value and never a link
// (PDPL minimisation); for a live teacher, whether a deleted teacher's kept profile holds the same
// payout account. Both optional, so every record above still parses (additive, R-API-9).
describe('users.get: the kept data (T077)', () => {
  const DOCUMENT = '0199d0a0-0000-7000-8000-0000000000d1';
  const KEPT = {
    documents: [{ id: DOCUMENT, kind: 'national_id', uploadedAt: '2026-10-01T08:00:00.000Z' }],
    payoutKept: true,
    eraseAt: '2026-12-01T08:00:00.000Z',
    erasedAt: null,
    // 005:T031 (rule d): the kept signature's field, required beside the two dates.
    signature: null,
  };
  const DELETED = {
    ...TEACHER_RECORD,
    profile: { ...TEACHER_RECORD.profile, displayName: null, email: null, deleted: true },
    keptData: KEPT,
  };

  it("answers a deleted teacher's kept data: each document's id, kind and upload, the payout kept, the two dates", () => {
    expect(usersGetOutput.parse(DELETED)).toEqual(DELETED);
    const erased = {
      ...KEPT,
      documents: [],
      payoutKept: false,
      erasedAt: '2026-12-01T08:00:00.000Z',
    };
    expect(usersGetOutput.parse({ ...DELETED, keptData: erased }).keptData).toEqual(erased);
  });

  it("answers a live teacher's payoutKeptOnDeletedTeacher", () => {
    expect(
      usersGetOutput.parse({ ...TEACHER_RECORD, payoutKeptOnDeletedTeacher: true })
        .payoutKeptOnDeletedTeacher,
    ).toBe(true);
  });

  it('never answers the payout reference, a key or a link: an extra field a service would add is dropped', () => {
    const leaked = usersGetOutput.parse({
      ...DELETED,
      keptData: {
        ...KEPT,
        payoutAccountRef: 'spec_rcp_secret',
        documents: [{ ...KEPT.documents[0], url: 'https://storage.invalid/x', storageKey: 'k' }],
      },
    });
    const text = JSON.stringify(leaked);
    expect(text).not.toContain('spec_rcp_secret');
    expect(text).not.toContain('storage.invalid');
    expect(Object.keys(usersGetOutput.shape.keptData.unwrap().shape)).toEqual([
      'documents',
      'payoutKept',
      'eraseAt',
      'erasedAt',
      'signature',
    ]);
  });

  it.each([
    ['a kept document of another kind', { documents: [{ ...KEPT.documents[0], kind: 'other' }] }],
    ['an erasure date that is no instant', { eraseAt: 'soon' }],
  ])('refuses %s', (_name, change) => {
    expect(usersGetOutput.safeParse({ ...DELETED, keptData: { ...KEPT, ...change } }).success).toBe(
      false,
    );
  });
});

// 005:T031 (FR-631; R-411; the note under T031, Q-D2 (a)): a deleted teacher ever approved keeps their
// signature image with the kept documents; `users.get` lists it by its upload instant only, never a
// key or a link (the link is `teachers.keptData.signatureLink`, one per press with a reason), and
// null when none is kept.
describe('users.get: the kept signature (005:T031)', () => {
  const KEPT = {
    documents: [],
    payoutKept: true,
    eraseAt: null,
    erasedAt: null,
    signature: { uploadedAt: '2026-10-03T08:00:00.000Z' },
  };
  const DELETED = {
    ...TEACHER_RECORD,
    profile: { ...TEACHER_RECORD.profile, displayName: null, email: null, deleted: true },
    keptData: KEPT,
  };

  it('answers the kept signature by its upload instant', () => {
    expect(usersGetOutput.parse(DELETED).keptData?.signature).toEqual({
      uploadedAt: '2026-10-03T08:00:00.000Z',
    });
  });

  it('answers null when no signature is kept', () => {
    const none = { ...DELETED, keptData: { ...KEPT, signature: null } };
    expect(usersGetOutput.parse(none).keptData?.signature).toBeNull();
  });

  it('never answers its key or a link: an extra field a service would add is dropped', () => {
    const signature = { ...KEPT.signature, storageKey: 'k.png', url: 'https://storage.invalid/s' };
    const leaked = usersGetOutput.parse({ ...DELETED, keptData: { ...KEPT, signature } });
    expect(leaked.keptData?.signature).toEqual({ uploadedAt: '2026-10-03T08:00:00.000Z' });
  });

  it.each([
    ['a signature whose instant is no instant', { signature: { uploadedAt: 'yesterday' } }],
    ['no signature field', { signature: undefined }],
  ])('refuses %s', (_name, change) => {
    expect(usersGetOutput.safeParse({ ...DELETED, keptData: { ...KEPT, ...change } }).success).toBe(
      false,
    );
  });
});

// 003:T134's teacher record read (the owner's Q-p-3 (a), Q-p-4 (a) of 2026-11-29; SRS DEC-111, Q-9
// (a)): a teacher's make-up times on `users.get`, teacher-only and optional (R-API-9): how many he
// keeps, the minimum, and the remedies that fell back from them to the proposal since the lookback's
// start, newest first, each by its ids, its reason and its offer.
describe('users.get: a teacher’s make-up times (003:T134, Q-p-3 (a))', () => {
  const makeupTimes = {
    kept: 1,
    minimum: 2,
    fallbacks: {
      since: '2026-10-30T10:00:00.000Z',
      // Round 2 (the coordinator's fix, 2026-11-29): every fallback in the lookback, never capped.
      total: 12,
      items: [
        {
          remedyId: USER,
          sessionId: STUDENT,
          enrollmentId: ENROLLMENT,
          reason: 'too_few_times',
          offeredAt: '2026-11-28T10:00:00.000Z',
        },
      ],
    },
  } as const;

  it('carries them on a teacher’s record, and parses without them', () => {
    expect(usersGetOutput.parse({ ...TEACHER_RECORD, makeupTimes })).toEqual({
      ...TEACHER_RECORD,
      makeupTimes,
    });
    expect(usersGetOutput.parse(TEACHER_RECORD)).not.toHaveProperty('makeupTimes');
  });

  it('refuses a reason the ERD does not hold, a negative count and a minimum of nothing', () => {
    const item = makeupTimes.fallbacks.items[0];
    for (const broken of [
      {
        ...makeupTimes,
        fallbacks: { ...makeupTimes.fallbacks, items: [{ ...item, reason: 'none' }] },
      },
      { ...makeupTimes, kept: -1 },
      { ...makeupTimes, minimum: 0 },
      { ...makeupTimes, fallbacks: { ...makeupTimes.fallbacks, total: -1 } },
      { ...makeupTimes, fallbacks: { since: makeupTimes.fallbacks.since, items: [] } },
    ]) {
      expect(usersGetOutput.safeParse({ ...TEACHER_RECORD, makeupTimes: broken }).success).toBe(
        false,
      );
    }
  });

  it('strips a field the record does not name, never a student’s other booking', () => {
    const leaked = usersGetOutput.parse({
      ...TEACHER_RECORD,
      makeupTimes: { ...makeupTimes, busy: [{ withOtherTeacher: true }] },
    });
    expect(leaked.makeupTimes).toEqual(makeupTimes);
  });
});

describe('makeup_fallback_lookback_days (003:T134, Q-p-4 (a))', () => {
  it('is a whole number of days from 1 to 365', () => {
    expect(makeupFallbackLookbackDays.parse(30)).toBe(30);
    for (const refused of [0, 366, 1.5]) {
      expect(makeupFallbackLookbackDays.safeParse(refused).success).toBe(false);
    }
  });
});

// R1 T205 as amended (the reviewer's refinements (2) of 2026-12-13): the record shows when the Terms
// notice was mailed and for which version; null for none, absent in a fixture of before (R-API-9).
describe('users.get: the Terms notice mailed (R1 T205 as amended)', () => {
  const termsNotice = { version: '2026-12', mailedAt: '2026-12-13T10:20:01.123Z' };

  it('carries it, or null, and parses without it', () => {
    expect(usersGetOutput.parse({ ...TEACHER_RECORD, termsNotice })).toEqual({
      ...TEACHER_RECORD,
      termsNotice,
    });
    expect(usersGetOutput.parse({ ...TEACHER_RECORD, termsNotice: null }).termsNotice).toBeNull();
    expect(usersGetOutput.parse(TEACHER_RECORD)).not.toHaveProperty('termsNotice');
  });

  it('refuses an instant that is not one, or an empty version', () => {
    for (const broken of [
      { ...termsNotice, mailedAt: 'yesterday' },
      { ...termsNotice, version: '' },
    ]) {
      expect(usersGetOutput.safeParse({ ...TEACHER_RECORD, termsNotice: broken }).success).toBe(
        false,
      );
    }
  });
});

// R1 T207 (SRS DEC-138; the owner's Q4 of 2026-12-13): the record lists each linked sign-in, its
// provider and the instant it was linked; absent in a fixture of before (R-API-9). The administrator
// removes one by its id, with a reason and the administrator's key.
describe('users.get and users.removeSignInIdentity: the linked sign-ins (R1 T207)', () => {
  const IDENTITY = '0199d0a0-0000-7000-8000-0000000207a1';
  const signInIdentities = [
    { identityId: IDENTITY, provider: 'google', linkedAt: '2026-12-13T09:00:00.000Z' },
  ];

  it('carries them on the record, and parses without them', () => {
    expect(usersGetOutput.parse({ ...TEACHER_RECORD, signInIdentities })).toEqual({
      ...TEACHER_RECORD,
      signInIdentities,
    });
    expect(usersGetOutput.parse(TEACHER_RECORD)).not.toHaveProperty('signInIdentities');
  });

  it('refuses a provider that is not one, an id that is not one or an instant that is not one', () => {
    const [one] = signInIdentities;
    for (const broken of [
      { ...one, provider: 'email' },
      { ...one, identityId: 'x' },
      { ...one, linkedAt: 'yesterday' },
    ]) {
      expect(
        usersGetOutput.safeParse({ ...TEACHER_RECORD, signInIdentities: [broken] }).success,
      ).toBe(false);
    }
  });

  it('takes the person, the identity, a reason and a key, and nothing else', () => {
    const input = {
      targetUserId: USER,
      identityId: IDENTITY,
      reason: 'طلب صاحب الحساب إزالة الدخول بجوجل',
      idempotencyKey: 'users-remove-identity-key-0001',
    };
    expect(usersRemoveSignInIdentityInput.parse(input)).toEqual(input);
    for (const broken of [
      { ...input, reason: '  ' },
      { ...input, identityId: 'x' },
      { targetUserId: USER, identityId: IDENTITY, reason: input.reason },
      { ...input, extra: true },
    ]) {
      expect(usersRemoveSignInIdentityInput.safeParse(broken).success).toBe(false);
    }
  });
});

// L3-2 of the third review: the record says whether there is a profile photo, absent in a fixture of
// before (R-API-9); its link and its removal each take a written reason, the removal a key too.
describe('users.photoLink and users.removePhoto: the profile photo (L3-2)', () => {
  const input = { targetUserId: USER, reason: 'بلاغ عن الصورة' };

  it('carries whether there is one, and never its key', () => {
    const { profile } = TEACHER_RECORD;
    const parsed = usersGetOutput.parse({
      ...TEACHER_RECORD,
      profile: { ...profile, hasPhoto: true, photoKey: 'photos/x.jpg' },
    });
    expect(parsed.profile.hasPhoto).toBe(true);
    expect(parsed.profile).not.toHaveProperty('photoKey');
    expect(usersGetOutput.parse(TEACHER_RECORD).profile).not.toHaveProperty('hasPhoto');
  });

  it('takes the person and a reason, with a key for the removal, and nothing else', () => {
    const keyed = { ...input, idempotencyKey: 'users-remove-photo-key-0001' };
    expect(usersPhotoLinkInput.parse(input)).toEqual(input);
    expect(usersRemovePhotoInput.parse(keyed)).toEqual(keyed);
    expect(usersRemovePhotoInput.safeParse(input).success).toBe(false);
    for (const broken of [{ reason: '  ' }, { targetUserId: 'x' }, { extra: true }]) {
      expect(usersPhotoLinkInput.safeParse({ ...input, ...broken }).success).toBe(false);
      expect(usersRemovePhotoInput.safeParse({ ...keyed, ...broken }).success).toBe(false);
    }
  });
});

// 002:T285 (SRS FR-ADMIN-23, DEC-190): a person signed out of every device, with a written reason and a key.
describe('users.signOutEverywhere (002:T285)', () => {
  it('takes the person, a reason and a key, and nothing else', () => {
    const input = {
      targetUserId: USER,
      reason: 'رفض جهاز آخر دخول صاحب الحساب',
      idempotencyKey: 'users-sign-out-everywhere-key-0001',
    };
    expect(usersSignOutEverywhereInput.parse(input)).toEqual(input);
    for (const broken of [
      { reason: '  ' },
      { targetUserId: 'x' },
      { idempotencyKey: undefined },
      { extra: true },
    ]) {
      expect(usersSignOutEverywhereInput.safeParse({ ...input, ...broken }).success).toBe(false);
    }
  });
});

// R3 integration, the owner's «Approve all six» item 4 (002:T209, 003:T135; FR-ADMIN-19 as amended):
// a teacher's record carries the tracks the teacher is shown on and each ijazah with its riwaya of
// the list (absent on an old row not linked) and its status; both absent on a student's record and
// in a fixture of before (R-API-9).
describe('users.get: a teacher’s tracks and ijazahs (R3, item 4)', () => {
  const RIWAYA = {
    id: '0199d0a0-0000-7000-8000-0000000209a1',
    nameAr: 'حفص عن عاصم',
    nameEn: 'Hafs from Asim',
  };
  const ijazahs = [
    { credentialId: '0199d0a0-0000-7000-8000-0000000209c1', riwaya: RIWAYA, status: 'approved' },
    { credentialId: '0199d0a0-0000-7000-8000-0000000209c2', status: 'rejected' },
  ];

  it('carries the tracks and the ijazahs, and parses without them', () => {
    const record = { ...TEACHER_RECORD, tracks: ['ijazah_track', 'recitation'], ijazahs };
    expect(usersGetOutput.parse(record)).toEqual(record);
    expect(usersGetOutput.parse(TEACHER_RECORD)).not.toHaveProperty('tracks');
    expect(usersGetOutput.parse(TEACHER_RECORD)).not.toHaveProperty('ijazahs');
  });

  it('refuses a track that is not one, a status that is not one or an ijazah with no id', () => {
    const [one] = ijazahs;
    for (const broken of [
      { tracks: ['tajweed'] },
      { ijazahs: [{ ...one, status: 'revoked' }] },
      { ijazahs: [{ ...one, credentialId: 'x' }] },
      { ijazahs: [{ ...one, riwaya: { id: RIWAYA.id, nameAr: 'حفص' } }] },
    ]) {
      expect(usersGetOutput.safeParse({ ...TEACHER_RECORD, ...broken }).success).toBe(false);
    }
  });
});
