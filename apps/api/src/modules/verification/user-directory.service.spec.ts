// T058 of specs/004-sessions (FR-481, FR-459, FR-451, FR-426; SRS FR-ADMIN-4; the notes under T058,
// Q7, Q8, Q9) — the user directory over recorded stand-ins for identity's readers, the kernel's
// folded prefix and sessions' reads. What the procedures audit is `documents.router.spec.ts`'; over
// the real tables, `tests/db-integrity/user-directory.spec.ts`.
//
// THE REVIEWER'S REQUIREMENT (PDPL, a minor's data is sensitive): the date of birth is read only to
// derive `isMinor`; it never appears in `users.get`'s answer, nor in a log line.
import { isMinorOn } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { DirectoryUser, UserRecordRow } from '../identity/index.js';
import type { MarkedEnrollment } from '../sessions/index.js';
import { createUserDirectoryService, type UserDirectoryStore } from './user-directory.service.js';

const tx = {} as Transaction;
const ADMIN = '0199d0a0-0000-7000-8000-0000000000a1';
const TEACHER = '0199d0a0-0000-7000-8000-0000000000c1';
const STUDENT = '0199d0a0-0000-7000-8000-0000000000c2';
const DELETED_STUDENT = '0199d0a0-0000-7000-8000-0000000000c3';
const ENROLLMENT_A = '0199d0a0-0000-7000-8000-0000000000e1';
const ENROLLMENT_B = '0199d0a0-0000-7000-8000-0000000000e2';
const NOW = new Date('2026-11-12T10:00:00Z');
const JOINED = new Date('2026-09-01T08:00:00Z');
const MINOR_BIRTH = new Date('2012-03-04T00:00:00Z');
const ADULT_BIRTH = new Date('1990-01-01T00:00:00Z');
const PAGE_SIZE = 2;
/** B42b, T075 (Q-O2 (a)): `ban_restore_window_days`, unlike the seed's 14 so its read shows. */
const BAN_WINDOW_DAYS = 21;
/** R1 T206: `account_deletion_grace_days`, unlike the seed's 30 so its read shows. */
const GRACE_DAYS = 10;

/** Ten users, newest first, `u9` … `u0`; the even ones named «سارة …», the odd ones «أحمد …». */
const USERS: DirectoryUser[] = Array.from({ length: 10 }, (_unused, index) => {
  const at = 9 - index;
  return {
    id: `0199d0a0-0000-7000-8000-00000000010${String(at)}`,
    displayName: at % 2 === 0 ? `سارة ${String(at)}` : `أحمد ${String(at)}`,
    deleted: false,
    role: 'student' as const,
    accountStatus: 'active' as const,
  };
});

/** The user the start of `ADDRESS` finds. */
const ADDRESSED = '0199d0a0-0000-7000-8000-000000000107';
const ADDRESS = 'found@example.test';

const TEACHER_ROW: UserRecordRow = {
  // 005:T042: the name on the certificate.
  certificateName: null,
  id: TEACHER,
  displayName: 'سارة',
  email: 'sara@example.test',
  createdAt: JOINED,
  deleted: false,
  gender: 'female',
  dateOfBirth: ADULT_BIRTH,
  accountStatus: 'active',
  role: 'teacher',
  teacherProfile: {
    bio: 'معلمة قرآن',
    qualification: 'إجازة',
    yearsTeaching: null,
    verificationStatus: 'approved',
  },
  // R1 T205 (rule d): the record's Terms acceptances, newest first.
  termsAcceptances: [{ termsVersion: '2026-10', acceptedAt: JOINED }],
  // R1 T206 (rule d): no deletion pending.
  deletionRequestedAt: null,
  // R1 T205 as amended (rule d): no notice mailed.
  termsNotice: null,
  // R1 T207 (rule d): no linked sign-in.
  signInIdentities: [],
  // L3-2: a photo, answered as whether there is one.
  hasPhoto: true,
};

const STUDENT_ROW: UserRecordRow = {
  // 005:T042: the name on the certificate.
  certificateName: 'مريم بنت أحمد',
  hasPhoto: false,
  id: STUDENT,
  displayName: 'مريم',
  email: null,
  createdAt: JOINED,
  deleted: false,
  gender: 'female',
  dateOfBirth: MINOR_BIRTH,
  accountStatus: 'suspended',
  role: 'student',
  teacherProfile: null,
  // R1 T205 (rule d): the record's Terms acceptances, newest first.
  termsAcceptances: [
    { termsVersion: '2026-12', acceptedAt: new Date('2026-12-14T09:30:00Z') },
    { termsVersion: '2026-10', acceptedAt: JOINED },
  ],
  // R1 T206 (rule d): no deletion pending.
  deletionRequestedAt: null,
  // R1 T205 as amended (rule d): no notice mailed.
  termsNotice: null,
  // R1 T207 (rule d): no linked sign-in.
  signInIdentities: [],
};

const MARKED: MarkedEnrollment[] = [
  { enrollmentId: ENROLLMENT_A, studentUserId: STUDENT, status: 'confirmed', teacherNoShows: 5 },
  {
    enrollmentId: ENROLLMENT_B,
    studentUserId: DELETED_STUDENT,
    status: 'terminated_no_show',
    teacherNoShows: 6,
  },
];

/** T077: a deleted teacher's kept data, as the kept-data reads answer it. */
const KEPT_DATA = {
  documents: [
    {
      id: '0199d0a0-0000-7000-8000-0000000000d1',
      kind: 'national_id' as const,
      uploadedAt: '2026-10-01T08:00:00.000Z',
    },
  ],
  payoutKept: true,
  eraseAt: null,
  erasedAt: null,
  // 005:T031 (rule d): the kept signature's field.
  signature: null,
};

/** R3, item 4: the teacher's ijazahs as catalog reads them, one listed and one old row not linked. */
const RIWAYA = {
  id: '0199d0a0-0000-7000-8000-0000000209a1',
  nameAr: 'حفص عن عاصم',
  nameEn: 'Hafs from Asim',
};
const IJAZAHS = [
  { id: '0199d0a0-0000-7000-8000-0000000209c1', status: 'rejected' as const, listedRiwaya: RIWAYA },
  { id: '0199d0a0-0000-7000-8000-0000000209c2', status: 'approved' as const, listedRiwaya: null },
];

function world({
  records = [TEACHER_ROW, STUDENT_ROW],
  heldUntil = new Map<string, Date>(),
  payoutKept = new Set<string>(),
}: {
  records?: UserRecordRow[];
  /** T072: the hold's end of each account's ban or revocation closings, sessions' read. */
  heldUntil?: Map<string, Date>;
  /** T077: the live teachers whose payout account a deleted teacher's kept profile holds. */
  payoutKept?: Set<string>;
} = {}) {
  const keptAsked: string[] = [];
  const pages: [string | undefined, number][] = [];
  const matched: string[][] = [];
  const emailed: string[][] = [];
  const settingsRead: string[] = [];
  const marksAsked: string[] = [];
  const countsAsked: string[] = [];
  const lines: { fields: unknown; message: string }[] = [];
  // 003:T134 (Q-p-3 (a)): what the make-up times' reads were asked.
  const makeupAsked: unknown[] = [];
  // R3, item 4: what catalog's tracks and ijazahs reads were asked.
  const teachingAsked: unknown[] = [];
  const store: UserDirectoryStore = {
    usersPage: async (after, limit) => {
      pages.push([after, limit]);
      const start = after === undefined ? 0 : USERS.findIndex(({ id }) => id === after) + 1;
      return USERS.slice(start, start + limit);
    },
    userRecord: async (userId) => records.find(({ id }) => id === userId) ?? null,
    namePrefixMatches: async (_tx, ids, typed) => {
      matched.push([...ids]);
      return USERS.filter(
        ({ id, displayName }) => ids.includes(id) && (displayName?.startsWith(typed) ?? false),
      ).map(({ id }) => id);
    },
    // The owner's choice of 2026-12-23: the start of the e-mail address, u7's here.
    emailPrefixMatches: async (_tx, ids, typed) => {
      emailed.push([...ids]);
      return USERS.filter(
        ({ id }) => ids.includes(id) && id === ADDRESSED && ADDRESS.startsWith(typed),
      ).map(({ id }) => id);
    },
    namesOf: async (_tx, ids) =>
      new Map(ids.flatMap((id) => (id === STUDENT ? [[id, 'مريم'] as const] : []))),
    // 004:T100: booking's confirmed enrollments.
    confirmedEnrollmentsOf: async (_tx, userId) =>
      userId === TEACHER ? [ENROLLMENT_A, ENROLLMENT_B] : [],
  };
  const settings: SettingsReader = {
    read: async (key, schema) => {
      settingsRead.push(key);
      // B42b, T075 (Q-O2 (a)): `users.get` reads the ban restore window for the panel's words.
      if (key === 'ban_restore_window_days') return schema.parse(BAN_WINDOW_DAYS);
      // 003:T134 (rule d): the teacher record's make-up times.
      if (key === 'makeup_times_minimum') return schema.parse(2);
      if (key === 'makeup_fallback_lookback_days') return schema.parse(30);
      // R1 T206: a pending deletion's grace, unlike the seed's 30 so its read shows.
      if (key === 'account_deletion_grace_days') return schema.parse(GRACE_DAYS);
      if (key !== 'admin_list_page_size') throw new Error(`unexpected setting ${key}`);
      return schema.parse(PAGE_SIZE);
    },
  };
  const directory = createUserDirectoryService({
    store,
    settings,
    counts: {
      cancellationRequestCountsOf: async (_tx, userId) => {
        countsAsked.push(userId);
        return { total: 4, recent: 1 };
      },
    },
    marked: {
      markedEnrollmentsWithStudentsOf: async (_tx, teacherUserId) => {
        marksAsked.push(teacherUserId);
        return MARKED;
      },
    },
    log: {
      info: (fields: unknown, message: string) => {
        lines.push({ fields, message });
      },
    } as never,
    clock: async () => NOW,
    // T072 (Q9 (a)): sessions' `slotHeldUntilOf`.
    held: { slotHeldUntilOf: async (_tx, userId) => heldUntil.get(userId) ?? null },
    // 003:T134 (Q-p-3 (a)): catalog's kept times and sessions' fallbacks.
    makeup: {
      keptCountOf: async (_tx, teacherUserId) => {
        makeupAsked.push(['kept', teacherUserId]);
        return 1;
      },
      fallbacksOf: async (_tx, teacherUserId, since, limit) => {
        makeupAsked.push(['fallbacks', teacherUserId, since, limit]);
        return {
          // Round 2: the full count in the lookback, beyond the page shown.
          total: 7,
          items: [
            {
              remedyId: ENROLLMENT_A,
              sessionId: ENROLLMENT_B,
              enrollmentId: ENROLLMENT_A,
              reason: 'too_few_times',
              offeredAt: new Date('2026-11-10T08:00:00Z'),
            },
          ],
        };
      },
    },
    // R3, item 4 (002:T209, 003:T135): catalog's tracks shown and ijazahs by riwaya.
    teaching: {
      tracksOf: async (_tx, teacherUserId) => {
        teachingAsked.push(['tracks', teacherUserId]);
        return ['recitation'];
      },
      ijazahsOf: async (_tx, teacherUserId) => {
        teachingAsked.push(['ijazahs', teacherUserId]);
        return IJAZAHS;
      },
    },
    // T077 (N3): the kept-data reads.
    kept: {
      keptDataOf: async (_tx, userId) => {
        keptAsked.push(`kept ${userId}`);
        return KEPT_DATA;
      },
      payoutKeptOnDeletedTeacher: async (_tx, userId) => {
        keptAsked.push(`payout ${userId}`);
        return payoutKept.has(userId);
      },
    },
  });
  return {
    directory,
    pages,
    matched,
    emailed,
    settingsRead,
    marksAsked,
    countsAsked,
    lines,
    keptAsked,
    makeupAsked,
    teachingAsked,
  };
}

const item = (user: DirectoryUser) => ({
  userId: user.id,
  displayName: user.displayName,
  deleted: user.deleted,
  role: user.role,
  accountStatus: user.accountStatus,
});

describe('users.list (T058, FR-481)', () => {
  it('reads one page of admin_list_page_size and one more, newest first, with the cursor of the last shown', async () => {
    const { directory, pages, settingsRead } = world();
    expect(await directory.list(tx, ADMIN, {})).toEqual({
      items: USERS.slice(0, PAGE_SIZE).map(item),
      nextCursor: USERS[PAGE_SIZE - 1]!.id,
    });
    expect(pages).toEqual([[undefined, PAGE_SIZE + 1]]);
    expect(settingsRead).toEqual(['admin_list_page_size']);
  });

  it('answers the last page without a cursor', async () => {
    const { directory } = world();
    expect(await directory.list(tx, ADMIN, { cursor: USERS[7]!.id })).toEqual({
      items: USERS.slice(8).map(item),
    });
  });

  it('searches the name in doubling batches, matching only the ids each batch read, until the page holds one more', async () => {
    const { directory, pages, matched } = world();
    // «سارة» is every other user: batches of 3 then 6 read six users and keep three.
    expect(await directory.list(tx, ADMIN, { name: 'سارة' })).toEqual({
      items: [USERS[1]!, USERS[3]!].map(item),
      nextCursor: USERS[3]!.id,
    });
    expect(pages).toEqual([
      [undefined, PAGE_SIZE + 1],
      [USERS[PAGE_SIZE]!.id, 2 * (PAGE_SIZE + 1)],
    ]);
    expect(matched).toEqual([
      USERS.slice(0, 3).map(({ id }) => id),
      USERS.slice(3, 9).map(({ id }) => id),
    ]);
  });

  // The owner's choice of 2026-12-23: the same text finds a person by the start of the address too.
  it('finds a user by the start of the e-mail address, over the same batches, and answers no address', async () => {
    const { directory, matched, emailed, lines } = world();
    const page = await directory.list(tx, ADMIN, { name: 'found@ex' });
    expect(page).toEqual({ items: [item(USERS.find(({ id }) => id === ADDRESSED)!)] });
    expect(emailed).toEqual(matched);
    expect(JSON.stringify(page)).not.toContain('@');
    expect(lines).toEqual([]);
  });

  it('stops at the end of the users with a short page and no cursor', async () => {
    const { directory, pages } = world();
    expect(await directory.list(tx, ADMIN, { name: 'لا أحد' })).toEqual({ items: [] });
    expect(pages.at(-1)).toEqual([USERS[8]!.id, 4 * (PAGE_SIZE + 1)]);
  });
});

describe('users.get (T058, SRS FR-ADMIN-4)', () => {
  it("answers a teacher's record: profile, role, gender, the minor flag, statuses, counts and the marked enrollments", async () => {
    const { directory, marksAsked, countsAsked, lines } = world();
    expect(await directory.get(tx, ADMIN, { targetUserId: TEACHER })).toEqual({
      userId: TEACHER,
      profile: {
        displayName: 'سارة',
        email: 'sara@example.test',
        joinedAt: JOINED.toISOString(),
        deleted: false,
        teacher: { bio: 'معلمة قرآن', qualification: 'إجازة' },
        // L3-2: whether there is a photo.
        hasPhoto: true,
      },
      role: 'teacher',
      gender: 'female',
      isMinor: false,
      verificationStatus: 'approved',
      accountStatus: 'active',
      cancellationRequests: { total: 4, recent: 1 },
      // 004:T100: the confirmed enrollments a ban or a revocation ends.
      runningEnrollments: 2,
      repeatedAbsences: [
        {
          enrollmentId: ENROLLMENT_A,
          student: { userId: STUDENT, displayName: 'مريم', deleted: false },
          status: 'confirmed',
          teacherNoShows: 5,
        },
        {
          enrollmentId: ENROLLMENT_B,
          student: { userId: DELETED_STUDENT, displayName: null, deleted: true },
          status: 'terminated_no_show',
          teacherNoShows: 6,
        },
      ],
      enrollmentsSlotHeldUntil: null,
      banRestoreWindowDays: BAN_WINDOW_DAYS,
      // T077 (rule d): a live teacher's payout match, additive.
      payoutKeptOnDeletedTeacher: false,
      // 003:T134 (rule d): the teacher's make-up times, additive.
      makeupTimes: expect.any(Object),
      // R1 T205 (rule d): the record's Terms acceptances, additive.
      termsAcceptances: [{ version: '2026-10', acceptedAt: JOINED.toISOString() }],
      // R1 T206 (rule d): no deletion pending, additive.
      pendingDeletion: null,
      // R1 T205 as amended (rule d): no notice mailed, additive.
      termsNotice: null,
      // R1 T207 (rule d): no linked sign-in, additive.
      signInIdentities: [],
      // R3, item 4 (rule d): the tracks and the ijazahs, additive.
      tracks: expect.any(Array),
      ijazahs: expect.any(Array),
    });
    expect(marksAsked).toEqual([TEACHER]);
    expect(countsAsked).toEqual([TEACHER]);
    expect(lines).toEqual([]);
  });

  it("answers a student's record with the minor flag at the database's clock, and no teacher's fields", async () => {
    const { directory, marksAsked } = world();
    const answer = await directory.get(tx, ADMIN, { targetUserId: STUDENT });
    expect(isMinorOn('2012-03-04', '2026-11-12')).toBe(true);
    expect(answer).toEqual({
      userId: STUDENT,
      profile: {
        displayName: 'مريم',
        email: null,
        joinedAt: JOINED.toISOString(),
        deleted: false,
        hasPhoto: false,
      },
      role: 'student',
      gender: 'female',
      isMinor: true,
      verificationStatus: null,
      accountStatus: 'suspended',
      cancellationRequests: { total: 4, recent: 1 },
      runningEnrollments: 0,
      // 005:T042: the name on the certificate.
      certificateName: 'مريم بنت أحمد',
      enrollmentsSlotHeldUntil: null,
      banRestoreWindowDays: BAN_WINDOW_DAYS,
      // R1 T205 (rule d): the record's Terms acceptances, additive.
      termsAcceptances: [
        { version: '2026-12', acceptedAt: '2026-12-14T09:30:00.000Z' },
        { version: '2026-10', acceptedAt: JOINED.toISOString() },
      ],
      // R1 T206 (rule d): no deletion pending, additive.
      pendingDeletion: null,
      // R1 T205 as amended (rule d): no notice mailed, additive.
      termsNotice: null,
      // R1 T207 (rule d): no linked sign-in, additive.
      signInIdentities: [],
    });
    expect(marksAsked).toEqual([]);
  });

  it('answers a student with no name on the certificate null, and a teacher without the field (005:T042)', async () => {
    const { directory } = world({
      records: [TEACHER_ROW, { ...STUDENT_ROW, certificateName: null }],
    });
    expect((await directory.get(tx, ADMIN, { targetUserId: STUDENT })).certificateName).toBeNull();
    expect(await directory.get(tx, ADMIN, { targetUserId: TEACHER })).not.toHaveProperty(
      'certificateName',
    );
  });

  // R1 T206 (SRS DEC-136; the administrator sees the pending deletion and its date): the instant the
  // person confirmed and the one the sweep may erase from, the grace's days later; the grace is read
  // only for an account that has a deletion pending.
  it('answers a pending deletion with the instant asked and the instant it may be erased (R1 T206)', async () => {
    const requested = new Date('2026-11-10T08:15:30Z');
    const { directory, settingsRead } = world({
      records: [TEACHER_ROW, { ...STUDENT_ROW, deletionRequestedAt: requested }],
    });
    expect((await directory.get(tx, ADMIN, { targetUserId: STUDENT })).pendingDeletion).toEqual({
      requestedAt: '2026-11-10T08:15:30.000Z',
      erasesAt: '2026-11-20T08:15:30Z',
    });
    expect(settingsRead).toContain('account_deletion_grace_days');
  });

  it('reads no grace for an account with no deletion pending (R1 T206)', async () => {
    const { directory, settingsRead } = world();
    expect((await directory.get(tx, ADMIN, { targetUserId: TEACHER })).pendingDeletion).toBeNull();
    expect(settingsRead).not.toContain('account_deletion_grace_days');
  });

  // R1 T205 (SRS DEC-135, DEC-143; the owner's «موافق» on T205 Q2 (a)): the record shows each Terms
  // acceptance, its version and its instant, in identity's order (newest first), for either role.
  it('answers each Terms acceptance with its version and its instant, newest first (R1 T205)', async () => {
    const { directory } = world();
    expect((await directory.get(tx, ADMIN, { targetUserId: STUDENT })).termsAcceptances).toEqual([
      { version: '2026-12', acceptedAt: '2026-12-14T09:30:00.000Z' },
      { version: '2026-10', acceptedAt: JOINED.toISOString() },
    ]);
    expect((await directory.get(tx, ADMIN, { targetUserId: TEACHER })).termsAcceptances).toEqual([
      { version: '2026-10', acceptedAt: JOINED.toISOString() },
    ]);
  });

  // R1 T205 as amended (the reviewer's refinements (2) of 2026-12-13): the record shows when the
  // Terms notice was mailed, and for which version.
  it('answers the Terms notice mailed: its version and its instant (R1 T205 as amended)', async () => {
    const mailedAt = new Date('2026-12-13T10:20:01.123Z');
    const { directory } = world({
      records: [TEACHER_ROW, { ...STUDENT_ROW, termsNotice: { version: '2026-12', mailedAt } }],
    });
    expect((await directory.get(tx, ADMIN, { targetUserId: STUDENT })).termsNotice).toEqual({
      version: '2026-12',
      mailedAt: '2026-12-13T10:20:01.123Z',
    });
    expect((await directory.get(tx, ADMIN, { targetUserId: TEACHER })).termsNotice).toBeNull();
  });

  // R1 T207 (SRS DEC-138; the owner's Q4 of 2026-12-13): the record lists each linked sign-in, its
  // id, its provider and the instant it was linked, in identity's order.
  it('answers each linked sign-in with its id, its provider and when it was linked (R1 T207)', async () => {
    const linkedAt = new Date('2026-12-13T09:00:00.000Z');
    const identityId = '0199d0a0-0000-7000-8000-0000000207a1';
    const { directory } = world({
      records: [
        TEACHER_ROW,
        { ...STUDENT_ROW, signInIdentities: [{ identityId, provider: 'google', linkedAt }] },
      ],
    });
    expect((await directory.get(tx, ADMIN, { targetUserId: STUDENT })).signInIdentities).toEqual([
      { identityId, provider: 'google', linkedAt: '2026-12-13T09:00:00.000Z' },
    ]);
  });

  // T072 of specs/004-sessions (FR-502, FR-503; the note under T072, Q9 (a)).
  it('answers enrollmentsSlotHeldUntil, the hold end sessions reads for the account’s ban or revocation closings', async () => {
    const until = new Date('2026-11-27T08:00:00Z');
    const { directory } = world({ heldUntil: new Map([[STUDENT, until]]) });
    expect(
      (await directory.get(tx, ADMIN, { targetUserId: STUDENT })).enrollmentsSlotHeldUntil,
    ).toBe(until.toISOString());
    expect(
      (await directory.get(tx, ADMIN, { targetUserId: TEACHER })).enrollmentsSlotHeldUntil,
    ).toBeNull();
  });

  // B42b, T075 of specs/004-sessions (Q-O2 (a)): the panel's `{days}` in the ban's and the lift's words.
  it('answers banRestoreWindowDays, the ban_restore_window_days setting, for a student and a teacher', async () => {
    const { directory, settingsRead } = world();
    for (const targetUserId of [STUDENT, TEACHER]) {
      expect((await directory.get(tx, ADMIN, { targetUserId })).banRestoreWindowDays).toBe(
        BAN_WINDOW_DAYS,
      );
    }
    // 003:T134 (rule d): the teacher's record reads the make-up times' three settings too.
    expect(settingsRead.filter((key) => key === 'ban_restore_window_days')).toHaveLength(2);
  });

  it('never answers or logs the date of birth (PDPL)', async () => {
    const { directory, lines } = world();
    for (const targetUserId of [TEACHER, STUDENT]) {
      const text = JSON.stringify(await directory.get(tx, ADMIN, { targetUserId }));
      expect(text).not.toMatch(/birth|dob/i);
      for (const date of [MINOR_BIRTH, ADULT_BIRTH]) {
        expect(text).not.toContain(date.toISOString().slice(0, 10));
      }
    }
    expect(JSON.stringify(lines)).not.toContain('2012-03-04');
  });

  it('refuses NOT_FOUND for no such user, one info line of ids and a reason, reading nothing else', async () => {
    const { directory, lines, countsAsked, marksAsked } = world({ records: [] });
    await expect(directory.get(tx, ADMIN, { targetUserId: TEACHER })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(lines).toEqual([
      {
        fields: { adminId: ADMIN, userId: TEACHER, errorCode: 'NOT_FOUND', reason: 'not_found' },
        message: 'A user directory read was refused',
      },
    ]);
    expect(countsAsked).toEqual([]);
    expect(marksAsked).toEqual([]);
  });
});

// T077 of specs/004-sessions (FR-509; SRS FR-ADMIN-21; the note under T077, N3): `users.get` answers a
// deleted teacher's kept data and a live teacher's payout match, both optional and additive; a
// student answers neither, and neither read is asked for one.
// 003:T134 (the owner's Q-p-3 (a) and Q-p-4 (a) of 2026-11-29; SRS DEC-111, Q-9 (a)): a teacher's
// make-up times on his record: the kept count (catalog's), `makeup_times_minimum`, and his sessions'
// remedies that fell back from them, offered since now − `makeup_fallback_lookback_days` (30), at most a
// list page (`admin_list_page_size`), sessions' read.
describe('users.get: a teacher’s make-up times (003:T134)', () => {
  it('answers the kept count, the minimum and the fallbacks of the lookback, newest first, bounded by a page', async () => {
    const { directory, makeupAsked } = world();
    const answer = await directory.get(tx, ADMIN, { targetUserId: TEACHER });
    expect(answer.makeupTimes).toEqual({
      kept: 1,
      minimum: 2,
      fallbacks: {
        since: '2026-10-13T10:00:00.000Z',
        total: 7,
        items: [
          {
            remedyId: ENROLLMENT_A,
            sessionId: ENROLLMENT_B,
            enrollmentId: ENROLLMENT_A,
            reason: 'too_few_times',
            offeredAt: '2026-11-10T08:00:00.000Z',
          },
        ],
      },
    });
    expect(makeupAsked).toEqual([
      ['kept', TEACHER],
      ['fallbacks', TEACHER, new Date('2026-10-13T10:00:00Z'), PAGE_SIZE],
    ]);
  });

  it('answers a student no make-up times, reading none', async () => {
    const { directory, makeupAsked } = world();
    const answer = await directory.get(tx, ADMIN, { targetUserId: STUDENT });
    expect(answer).not.toHaveProperty('makeupTimes');
    expect(makeupAsked).toEqual([]);
  });
});

describe('users.get: the kept data (T077)', () => {
  const DELETED_TEACHER: UserRecordRow = {
    ...TEACHER_ROW,
    displayName: null,
    email: null,
    deleted: true,
    dateOfBirth: null,
    teacherProfile: {
      bio: '',
      qualification: '',
      yearsTeaching: null,
      verificationStatus: 'approved',
    },
  };

  it("answers a deleted teacher's kept data, and no payout match", async () => {
    const { directory, keptAsked } = world({ records: [DELETED_TEACHER] });
    const record = await directory.get(tx, ADMIN, { targetUserId: TEACHER });
    expect(record.keptData).toEqual(KEPT_DATA);
    expect(record).not.toHaveProperty('payoutKeptOnDeletedTeacher');
    expect(keptAsked).toEqual([`kept ${TEACHER}`]);
  });

  // 002:T248.
  it("answers a teacher's stated years of teaching", async () => {
    const { teacherProfile } = TEACHER_ROW;
    if (teacherProfile === null) throw new Error('the row has a profile');
    const { directory } = world({
      records: [{ ...TEACHER_ROW, teacherProfile: { ...teacherProfile, yearsTeaching: 12 } }],
    });
    expect((await directory.get(tx, ADMIN, { targetUserId: TEACHER })).profile.teacher).toEqual({
      bio: 'معلمة قرآن',
      qualification: 'إجازة',
      yearsTeaching: 12,
    });
  });

  it("answers a live teacher's payout match, and no kept data", async () => {
    const { directory, keptAsked } = world({ payoutKept: new Set([TEACHER]) });
    const record = await directory.get(tx, ADMIN, { targetUserId: TEACHER });
    expect(record.payoutKeptOnDeletedTeacher).toBe(true);
    expect(record).not.toHaveProperty('keptData');
    expect(keptAsked).toEqual([`payout ${TEACHER}`]);
  });

  it('answers a student, live or deleted, neither', async () => {
    const deletedStudent = { ...STUDENT_ROW, deleted: true, displayName: null };
    for (const records of [[STUDENT_ROW], [deletedStudent]]) {
      const { directory, keptAsked } = world({ records });
      const record = await directory.get(tx, ADMIN, { targetUserId: STUDENT });
      expect(record).not.toHaveProperty('keptData');
      expect(record).not.toHaveProperty('payoutKeptOnDeletedTeacher');
      expect(keptAsked).toEqual([]);
    }
  });
});

// R3 integration, the owner's «Approve all six» item 4 (002:T209, 003:T135; FR-ADMIN-19 as
// amended): a teacher's record answers the tracks the teacher is shown on (catalog's
// `teacherTracksOf`, discovery's one rule) and each ijazah, oldest first, with its riwaya of the list
// (none on an old row not linked) and its status, each read once through catalog's entry; a
// student's record answers neither and reads neither.
describe('users.get: a teacher’s tracks and ijazahs (R3, item 4)', () => {
  it('answers the tracks shown and each ijazah by its riwaya and status, reading each once', async () => {
    const { directory, teachingAsked } = world();
    const record = await directory.get(tx, ADMIN, { targetUserId: TEACHER });
    expect(record.tracks).toEqual(['recitation']);
    expect(record.ijazahs).toEqual([
      { credentialId: IJAZAHS[0]!.id, riwaya: RIWAYA, status: 'rejected' },
      { credentialId: IJAZAHS[1]!.id, status: 'approved' },
    ]);
    expect(teachingAsked).toEqual([
      ['tracks', TEACHER],
      ['ijazahs', TEACHER],
    ]);
  });

  it('answers a student neither, reading neither', async () => {
    const { directory, teachingAsked } = world();
    const record = await directory.get(tx, ADMIN, { targetUserId: STUDENT });
    expect(record).not.toHaveProperty('tracks');
    expect(record).not.toHaveProperty('ijazahs');
    expect(teachingAsked).toEqual([]);
  });
});
