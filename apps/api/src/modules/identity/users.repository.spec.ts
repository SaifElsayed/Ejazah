// T024 (PR #80 review, 4) — `replacePhotoKey` is a conditional write, not a read-then-write: the
// row is updated only where it still holds the key that was read, and read again when another
// upload got there first, so the key a caller is told it replaced is the one it actually replaced
// and no object is orphaned in storage. Over a scripted client: what the repository asks of the
// table, not Postgres.
import { describe, expect, it, vi } from 'vitest';
import type { Database } from '../../platform/db/prisma.repository.js';
import {
  accountCreatedAt,
  displayNamesOf,
  userDirectoryPage,
  userRecordOf,
  UsersRepository,
} from './users.repository.js';

const USER = '0199d0a0-0000-7000-8000-00000000000a';
/** R1 T207: a linked sign-in. */
const IDENTITY = '0199d0a0-0000-7000-8000-0000000207a1';

function clientOf(reads: readonly (string | null)[], counts: readonly number[]) {
  const findUnique = vi.fn(async () => ({
    photoKey: reads[findUnique.mock.calls.length - 1] ?? null,
  }));
  const updateMany = vi.fn(async () => ({ count: counts[updateMany.mock.calls.length - 1] ?? 0 }));
  return {
    database: { user: { findUnique, updateMany } } as unknown as Pick<Database, 'user'>,
    findUnique,
    updateMany,
  };
}

describe('replacePhotoKey (T024)', () => {
  it('updates only where the row still holds the key it read, and answers that key', async () => {
    const { database, updateMany } = clientOf(['photos/u/old.jpg'], [1]);
    await expect(
      new UsersRepository(database).replacePhotoKey(USER, 'photos/u/new.jpg'),
    ).resolves.toBe('photos/u/old.jpg');
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: USER, photoKey: 'photos/u/old.jpg' },
      data: { photoKey: 'photos/u/new.jpg' },
    });
  });

  it('reads again when another upload changed the key first, and answers the key it did replace', async () => {
    const { database, findUnique, updateMany } = clientOf(
      ['photos/u/old.jpg', 'photos/u/other.jpg'],
      [0, 1],
    );
    await expect(
      new UsersRepository(database).replacePhotoKey(USER, 'photos/u/new.jpg'),
    ).resolves.toBe('photos/u/other.jpg');
    expect(findUnique).toHaveBeenCalledTimes(2);
    expect(updateMany).toHaveBeenLastCalledWith({
      where: { id: USER, photoKey: 'photos/u/other.jpg' },
      data: { photoKey: 'photos/u/new.jpg' },
    });
  });

  it('answers null for a person who had no photo, matching the null in the condition', async () => {
    const { database, updateMany } = clientOf([null], [1]);
    await expect(
      new UsersRepository(database).replacePhotoKey(USER, 'photos/u/new.jpg'),
    ).resolves.toBeNull();
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: USER, photoKey: null },
      data: { photoKey: 'photos/u/new.jpg' },
    });
  });

  it('takes the photo off the account, and answers the key it held (T263)', async () => {
    const { database, updateMany } = clientOf(['photos/u/old.jpg'], [1]);
    await expect(new UsersRepository(database).replacePhotoKey(USER, null)).resolves.toBe(
      'photos/u/old.jpg',
    );
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: USER, photoKey: 'photos/u/old.jpg' },
      data: { photoKey: null },
    });
  });

  it('refuses a user that does not exist', async () => {
    const findUnique = vi.fn(async () => null);
    const database = { user: { findUnique, updateMany: vi.fn() } } as unknown as Pick<
      Database,
      'user'
    >;
    await expect(
      new UsersRepository(database).replacePhotoKey(USER, 'photos/u/new.jpg'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

// 003:T049 (FR-391, FR-395, R-HONEST-4): the names booking's lists show of an enrollment's other party,
// read in one statement by id, the display name and nothing else; a deleted account, which the
// client's extension leaves out and whose name is erased, is absent.
describe('displayNamesOf (003:T049)', () => {
  const OTHER = '0199d0a0-0000-7000-8000-00000000000b';

  it('reads the display names of the ids in one statement, selecting nothing else', async () => {
    const findMany = vi.fn(async () => [{ id: USER, displayName: 'يوسف علي' }]);
    const tx = { user: { findMany } } as unknown as Parameters<typeof displayNamesOf>[0];
    const names = await displayNamesOf(tx, [USER, OTHER]);
    expect([...names]).toEqual([[USER, 'يوسف علي']]);
    expect(findMany).toHaveBeenCalledWith({
      where: { id: { in: [USER, OTHER] } },
      select: { id: true, displayName: true },
    });
  });

  it('asks nothing for no id', async () => {
    const findMany = vi.fn();
    const tx = { user: { findMany } } as unknown as Parameters<typeof displayNamesOf>[0];
    expect((await displayNamesOf(tx, [])).size).toBe(0);
    expect(findMany).not.toHaveBeenCalled();
  });
});

// T058 of specs/004-sessions (FR-481; SRS FR-ADMIN-4; the owner's decision Q8 of 2026-11-12): the user
// directory's two readers, past the soft-delete filter (`includeDeleted`, outside any transaction,
// as `DeletedPhotosRepository` reads), so a deleted user is listed and read, without its name.
describe('userDirectoryPage and userRecordOf (T058 of specs/004-sessions)', () => {
  const DELETED = '0199d0a0-0000-7000-8000-00000000000c';
  const JOINED = new Date('2026-09-01T08:00:00Z');
  const BORN = new Date('2012-03-04T00:00:00Z');

  function deletedClient(user: { findMany?: unknown; findUnique?: unknown }) {
    return { includeDeleted: { user } } as unknown as Pick<Database, 'includeDeleted'>;
  }

  it('reads a page newest first after the cursor, with the name, the deleted flag, the role and the status', async () => {
    const findMany = vi.fn(async () => [
      {
        id: USER,
        displayName: 'سارة',
        deletedAt: null,
        accountStatus: 'active',
        roles: [{ role: 'teacher' }],
      },
      {
        id: DELETED,
        displayName: 'الاسم القديم',
        deletedAt: new Date('2026-10-01T00:00:00Z'),
        accountStatus: 'banned',
        roles: [{ role: 'student' }],
      },
    ]);
    const page = await userDirectoryPage(deletedClient({ findMany }), DELETED, 26);
    expect(page).toEqual([
      { id: USER, displayName: 'سارة', deleted: false, role: 'teacher', accountStatus: 'active' },
      { id: DELETED, displayName: null, deleted: true, role: 'student', accountStatus: 'banned' },
    ]);
    expect(findMany).toHaveBeenCalledWith({
      where: { id: { lt: DELETED } },
      orderBy: { id: 'desc' },
      take: 26,
      select: {
        id: true,
        displayName: true,
        deletedAt: true,
        accountStatus: true,
        roles: { select: { role: true } },
      },
    });
  });

  it('reads the first page with no condition, and answers a role row missing as null', async () => {
    const findMany = vi.fn(async () => [
      { id: USER, displayName: 'سارة', deletedAt: null, accountStatus: 'active', roles: [] },
    ]);
    const page = await userDirectoryPage(deletedClient({ findMany }), undefined, 3);
    expect(page).toEqual([
      { id: USER, displayName: 'سارة', deleted: false, role: null, accountStatus: 'active' },
    ]);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {}, take: 3 }));
  });

  // L3-2 of the third review: the record says whether a live account has a photo, never its key.
  it.each([
    ['a live account with one', null, 'photos/u/one.jpg', true],
    ['a live account with none', null, null, false],
    [
      'a deleted account whose photo is still kept',
      new Date('2026-10-01'),
      'photos/u/one.jpg',
      false,
    ],
  ])('says of %s whether it has a photo (L3-2)', async (_case, deletedAt, photoKey, hasPhoto) => {
    const findUnique = vi.fn(async () => ({
      id: USER,
      deletedAt,
      photoKey,
      roles: [],
      teacherProfile: null,
      authIdentities: [],
      termsNoticeVersion: null,
      termsNoticeMailedAt: null,
    }));
    const record = await userRecordOf(deletedClient({ findUnique }), USER);
    expect(record?.hasPhoto).toBe(hasPhoto);
    expect(JSON.stringify(record)).not.toContain('photos/');
  });

  it("reads a user's record past the filter: name, email, sign-up instant, gender, date of birth, role, status, a teacher's profile", async () => {
    const findUnique = vi.fn(async () => ({
      id: USER,
      displayName: 'سارة',
      email: 'sara@example.test',
      createdAt: JOINED,
      deletedAt: null,
      gender: 'female',
      dateOfBirth: BORN,
      accountStatus: 'active',
      roles: [{ role: 'teacher' }],
      teacherProfile: {
        bio: 'معلمة',
        qualificationSummary: 'إجازة',
        yearsTeaching: 12,
        verificationStatus: 'approved',
      },
      // R1 T205 (rule d): the acceptances' field, none here.
      termsAcceptances: [],
      // R1 T206 (rule d): no deletion pending.
      deletionRequestedAt: null,
      // R1 T205 as amended (rule d): no notice mailed.
      termsNoticeVersion: null,
      termsNoticeMailedAt: null,
      // R1 T207 (rule d): no linked sign-in.
      authIdentities: [],
      // L3-2 (rule d): no photo.
      photoKey: null,
    }));
    expect(await userRecordOf(deletedClient({ findUnique }), USER)).toEqual({
      id: USER,
      displayName: 'سارة',
      email: 'sara@example.test',
      createdAt: JOINED,
      deleted: false,
      hasPhoto: false,
      gender: 'female',
      dateOfBirth: BORN,
      accountStatus: 'active',
      role: 'teacher',
      teacherProfile: {
        bio: 'معلمة',
        qualification: 'إجازة',
        yearsTeaching: 12,
        verificationStatus: 'approved',
      },
      termsAcceptances: [],
      deletionRequestedAt: null,
      // R1 T205 as amended (rule d): no notice mailed.
      termsNotice: null,
      // R1 T207 (rule d): no linked sign-in.
      signInIdentities: [],
    });
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: USER },
      select: {
        id: true,
        displayName: true,
        email: true,
        createdAt: true,
        deletedAt: true,
        gender: true,
        dateOfBirth: true,
        accountStatus: true,
        roles: { select: { role: true } },
        teacherProfile: {
          select: {
            bio: true,
            qualificationSummary: true,
            // 002:T248.
            yearsTeaching: true,
            verificationStatus: true,
          },
        },
        // R1 T205: each Terms acceptance, newest first.
        termsAcceptances: {
          select: { termsVersion: true, acceptedAt: true },
          orderBy: [{ acceptedAt: 'desc' }, { id: 'desc' }],
        },
        // R1 T206: the pending deletion's instant.
        deletionRequestedAt: true,
        // R1 T205 as amended: the Terms notice mailed, its version and its instant.
        termsNoticeVersion: true,
        termsNoticeMailedAt: true,
        // 005:T042 (rule d): the name on the ijazah.
        certificateName: true,
        // L3-2: only whether there is one is answered.
        photoKey: true,
        // R1 T207: each linked sign-in, oldest first.
        authIdentities: {
          select: { id: true, provider: true, createdAt: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    });
  });

  it("answers a deleted user's record without a name, and a student's without a teacher's profile", async () => {
    const findUnique = vi.fn(async () => ({
      id: DELETED,
      displayName: 'الاسم القديم',
      email: null,
      createdAt: JOINED,
      deletedAt: new Date('2026-10-01T00:00:00Z'),
      gender: 'male',
      dateOfBirth: null,
      accountStatus: 'active',
      roles: [{ role: 'student' }],
      teacherProfile: null,
      // R1 T205 (rule d): the acceptances' field, none here.
      termsAcceptances: [],
      // R1 T206 (rule d): an instant left on an erased row is not a pending deletion.
      deletionRequestedAt: new Date('2026-09-01T00:00:00Z'),
      // R1 T205 as amended (rule d): no notice mailed.
      termsNoticeVersion: null,
      termsNoticeMailedAt: null,
      // R1 T207 (rule d): no linked sign-in.
      authIdentities: [],
      // L3-2 (rule d): no photo.
      photoKey: null,
    }));
    expect(await userRecordOf(deletedClient({ findUnique }), DELETED)).toEqual({
      id: DELETED,
      displayName: null,
      email: null,
      createdAt: JOINED,
      deleted: true,
      hasPhoto: false,
      gender: 'male',
      dateOfBirth: null,
      accountStatus: 'active',
      role: 'student',
      teacherProfile: null,
      termsAcceptances: [],
      deletionRequestedAt: null,
      // R1 T205 as amended (rule d): no notice mailed.
      termsNotice: null,
      // R1 T207 (rule d): no linked sign-in.
      signInIdentities: [],
    });
  });

  // R1 T205 (SRS DEC-135, DEC-143; the owner's «موافق» on T205 Q2 (a)): the record carries each
  // Terms acceptance the person made, its version and its instant, in the order the query asks
  // (newest first), for the administrator's view of the person.
  it('reads each Terms acceptance, its version and its instant, as the query orders them (R1 T205)', async () => {
    const accepted = new Date('2026-12-14T09:30:00Z');
    const findUnique = vi.fn(async () => ({
      id: USER,
      displayName: 'سارة',
      email: null,
      createdAt: JOINED,
      deletedAt: null,
      gender: 'female',
      dateOfBirth: BORN,
      accountStatus: 'active',
      roles: [{ role: 'student' }],
      teacherProfile: null,
      termsAcceptances: [
        { termsVersion: '2026-12', acceptedAt: accepted },
        { termsVersion: '2026-10', acceptedAt: JOINED },
      ],
      // R1 T207 (rule d): no linked sign-in.
      authIdentities: [],
      // L3-2 (rule d): no photo.
      photoKey: null,
    }));
    expect((await userRecordOf(deletedClient({ findUnique }), USER))?.termsAcceptances).toEqual([
      { termsVersion: '2026-12', acceptedAt: accepted },
      { termsVersion: '2026-10', acceptedAt: JOINED },
    ]);
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          termsAcceptances: {
            select: { termsVersion: true, acceptedAt: true },
            orderBy: [{ acceptedAt: 'desc' }, { id: 'desc' }],
          },
        }),
      }),
    );
  });

  // R1 T206 (SRS DEC-136; the administrator sees the pending deletion and its date): a live
  // account's pending instant, as written by the closure.
  it("reads a live account's pending deletion instant (R1 T206)", async () => {
    const requested = new Date('2026-12-13T10:00:00Z');
    const findUnique = vi.fn(async () => ({
      id: USER,
      displayName: 'سارة',
      email: 'sara@example.test',
      createdAt: JOINED,
      deletedAt: null,
      gender: 'female',
      dateOfBirth: BORN,
      accountStatus: 'active',
      roles: [{ role: 'student' }],
      teacherProfile: null,
      termsAcceptances: [],
      deletionRequestedAt: requested,
      // R1 T207 (rule d): no linked sign-in.
      authIdentities: [],
      // L3-2 (rule d): no photo.
      photoKey: null,
    }));
    expect((await userRecordOf(deletedClient({ findUnique }), USER))?.deletionRequestedAt).toEqual(
      requested,
    );
  });

  // R1 T205 as amended (the reviewer's refinements (2) of 2026-12-13): the person's record shows when
  // the Terms notice was mailed, and for which version; none mailed, null.
  it('reads the Terms notice mailed: its version and its instant (R1 T205 as amended)', async () => {
    const mailed = new Date('2026-12-13T10:20:01.123Z');
    const row = {
      id: USER,
      displayName: 'سارة',
      email: 'sara@example.test',
      createdAt: JOINED,
      deletedAt: null,
      gender: 'female',
      dateOfBirth: BORN,
      accountStatus: 'active',
      roles: [{ role: 'student' }],
      teacherProfile: null,
      termsAcceptances: [],
      deletionRequestedAt: null,
      termsNoticeVersion: '2026-12',
      termsNoticeMailedAt: mailed,
      // R1 T207 (rule d): no linked sign-in.
      authIdentities: [],
    };
    const mailedRecord = await userRecordOf(
      deletedClient({ findUnique: vi.fn(async () => row) }),
      USER,
    );
    expect(mailedRecord?.termsNotice).toEqual({ version: '2026-12', mailedAt: mailed });
    expect(mailedRecord).not.toHaveProperty('termsNoticeVersion');
    expect(mailedRecord).not.toHaveProperty('termsNoticeMailedAt');
    const none = await userRecordOf(
      deletedClient({
        findUnique: vi.fn(async () => ({
          ...row,
          termsNoticeVersion: null,
          termsNoticeMailedAt: null,
        })),
      }),
      USER,
    );
    expect(none?.termsNotice).toBeNull();
  });

  // R1 T207 (SRS DEC-138; the owner's Q4 of 2026-12-13): the record lists each linked sign-in, its id,
  // its provider and the instant it was linked, as the query orders them (oldest first).
  it('reads each linked sign-in: its id, its provider and when it was linked (R1 T207)', async () => {
    const linked = new Date('2026-12-13T09:00:00Z');
    const findUnique = vi.fn(async () => ({
      id: USER,
      displayName: 'سارة',
      email: 'sara@example.test',
      createdAt: JOINED,
      deletedAt: null,
      gender: 'female',
      dateOfBirth: BORN,
      accountStatus: 'active',
      roles: [{ role: 'student' }],
      teacherProfile: null,
      termsAcceptances: [],
      deletionRequestedAt: null,
      termsNoticeVersion: null,
      termsNoticeMailedAt: null,
      authIdentities: [{ id: IDENTITY, provider: 'google', createdAt: linked }],
    }));
    const row = await userRecordOf(deletedClient({ findUnique }), USER);
    expect(row?.signInIdentities).toEqual([
      { identityId: IDENTITY, provider: 'google', linkedAt: linked },
    ]);
    expect(row).not.toHaveProperty('authIdentities');
  });

  it('answers null for no such user', async () => {
    const findUnique = vi.fn(async () => null);
    expect(await userRecordOf(deletedClient({ findUnique }), USER)).toBeNull();
  });
});

// 006:T026 of specs/006-programme (B-FA; SRS DEC-115; Q-3 (a)): the live account's creation, read
// by booking's «days_from_signup» period; a deleted or unknown person null. Over a scripted client.
describe('accountCreatedAt (006:T026)', () => {
  it('reads the live account’s created_at', async () => {
    const created = new Date('2026-11-28T09:30:00Z');
    const findFirst = vi.fn(async () => ({ createdAt: created }));
    const tx = { user: { findFirst } } as never;
    await expect(accountCreatedAt(tx, USER)).resolves.toEqual(created);
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: USER, deletedAt: null },
      select: { createdAt: true },
    });
  });

  it('answers null for a person not there or deleted', async () => {
    const tx = { user: { findFirst: vi.fn(async () => null) } } as never;
    await expect(accountCreatedAt(tx, USER)).resolves.toBeNull();
  });
});
