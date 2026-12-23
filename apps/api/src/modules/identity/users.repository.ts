// T024: the identity module's `users` rows as the photo route writes them (R-API-6). Queries only.
//
// `replacePhotoKey` is a conditional write (PR #80 review, finding 4): the row is updated only
// where it still holds the key that was read, and read again when another upload got there first,
// so the key the caller is told it replaced is the one it did replace and no object is orphaned in
// storage. The database decides the race, not the order of two statements.
//
// T049 adds the account's own reads and writes (`account.*`): the row `me` answers, with the role,
// how the account signs in and a teacher's profile standing, and the four settings a person changes.
// The device's time zone is written only where `timezone_overridden_at` is null, in the same
// statement, so a zone chosen by hand at the same moment is never overwritten (FR-AUTH-10).
//
// R1 T205 (SRS DEC-135, DEC-143; FR-AUTH-11 as amended): `readOwn` says, in the same statement,
// whether the person accepted the Terms' version in force, and `recordTermsAcceptance` writes an
// acceptance as onboarding does (`identity.repository.ts`): the version and the instant.
import { likeLiteral } from '../../platform/db/like-literal.js';
import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';

type Client = Pick<Database, 'user'>;

/** What `account.me` reads of the caller's own account. */
export interface OwnAccountRow {
  readonly id: string;
  readonly email: string | null;
  readonly passwordHash: string | null;
  readonly gender: 'male' | 'female';
  readonly dateOfBirth: Date | null;
  readonly displayName: string | null;
  readonly photoKey: string | null;
  readonly preferredLanguage: 'ar' | 'en';
  readonly timezone: string;
  readonly accountStatus: 'active' | 'suspended' | 'verification_required' | 'banned';
  readonly createdAt: Date;
  readonly role: 'student' | 'teacher' | undefined;
  readonly providers: readonly ('google' | 'apple')[];
  /** R1 T205: whether an acceptance of the version `readOwn` was asked about exists. */
  readonly acceptedTerms: boolean;
  /** R1 T206: the pending deletion's instant; null when none is pending. */
  readonly deletionRequestedAt: Date | null;
  /** The teacher's profile standing; null before the application exists. */
  readonly profile: {
    readonly verificationStatus:
      'pending' | 'approved' | 'rejected' | 'suspended' | 'banned' | 'revoked';
    readonly applicationStatus:
      'in_review' | 'needs_document' | 'rejected' | 'banned' | 'approved' | null;
    readonly payoutConfiguredAt: Date | null;
    readonly payoutVerifiedAt: Date | null;
    readonly payoutRejectedReason: string | null;
  } | null;
}

export class UsersRepository {
  readonly #database: Client;

  constructor(database: Client) {
    this.#database = database;
  }

  /** Sets `photo_key`; answers the key it replaced, or null when the person had no photo. */
  async replacePhotoKey(userId: string, key: string | null): Promise<string | null> {
    for (;;) {
      const before = await this.#database.user.findUnique({
        where: { id: userId },
        select: { photoKey: true },
      });
      if (before === null) throw new DomainError('NOT_FOUND');
      const { count } = await this.#database.user.updateMany({
        where: { id: userId, photoKey: before.photoKey },
        data: { photoKey: key },
      });
      if (count === 1) return before.photoKey;
    }
  }

  /**
   * The caller's own account as `me` answers it, or null when it no longer exists; with whether
   * the person accepted `termsVersion` (R1 T205), one row read by its foreign key's index.
   */
  async readOwn(userId: string, termsVersion: string): Promise<OwnAccountRow | null> {
    const user = await this.#database.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        gender: true,
        dateOfBirth: true,
        displayName: true,
        photoKey: true,
        preferredLanguage: true,
        timezone: true,
        accountStatus: true,
        createdAt: true,
        deletionRequestedAt: true,
        roles: { select: { role: true } },
        // R2 T210: in link order, as `signInMethods` names them (by `auth_identities`' `user_id`
        // index; the id, time-ordered, breaks a tie).
        authIdentities: {
          select: { provider: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
        termsAcceptances: { where: { termsVersion }, select: { id: true }, take: 1 },
        teacherProfile: {
          select: {
            verificationStatus: true,
            applicationStatus: true,
            payoutConfiguredAt: true,
            payoutVerifiedAt: true,
            payoutRejectedReason: true,
          },
        },
      },
    });
    if (user === null) return null;
    const { roles, authIdentities, termsAcceptances, teacherProfile, ...account } = user;
    return {
      ...account,
      role: roles[0]?.role,
      providers: authIdentities.map(({ provider }) => provider),
      acceptedTerms: termsAcceptances.length > 0,
      profile: teacherProfile,
    };
  }

  async setDisplayName(userId: string, displayName: string): Promise<void> {
    await this.#database.user.update({
      where: { id: userId },
      data: { displayName },
      select: { id: true },
    });
  }

  async setLanguage(userId: string, preferredLanguage: 'ar' | 'en'): Promise<void> {
    await this.#database.user.update({
      where: { id: userId },
      data: { preferredLanguage },
      select: { id: true },
    });
  }

  /** The zone chosen by hand, and when: the device's report leaves it from now on. */
  async overrideTimezone(userId: string, timezone: string, at: Date): Promise<void> {
    await this.#database.user.update({
      where: { id: userId },
      data: { timezone, timezoneOverriddenAt: at },
      select: { id: true },
    });
  }

  /** The device's zone, written only while no zone was chosen by hand. */
  async reportDeviceTimezone(userId: string, timezone: string): Promise<void> {
    await this.#database.user.updateMany({
      where: { id: userId, timezoneOverriddenAt: null },
      data: { timezone },
    });
  }
}

/**
 * R1 T205: records that `userId` accepted `termsVersion` at `acceptedAt`, unless an acceptance of
 * that version is already there; whether it wrote one. A row is never updated (ERD §2). Two
 * acceptances sent at the same moment may both find none and both write: each is then a true
 * record of an acceptance, and nothing counts them, so no lock is taken.
 */
export async function recordTermsAcceptance(
  client: Pick<Database, 'termsAcceptance'>,
  acceptance: { readonly userId: string; readonly termsVersion: string; readonly acceptedAt: Date },
): Promise<boolean> {
  const { userId, termsVersion, acceptedAt } = acceptance;
  const held = await client.termsAcceptance.findFirst({
    where: { userId, termsVersion },
    select: { id: true },
  });
  if (held !== null) return false;
  await client.termsAcceptance.create({
    data: { userId, termsVersion, acceptedAt },
    select: { id: true },
  });
  return true;
}

/**
 * The display names of `userIds`, in one statement on the caller's transaction (003:T049: the other
 * party of an enrollment on booking's lists, FR-390, FR-391). The name and nothing else (FR-395,
 * R-HONEST-4). A deleted account is left out by the client's extension, its name erased (FR-141),
 * so it is absent. Read-only, no lock.
 */
export async function displayNamesOf(
  tx: Pick<Transaction, 'user'>,
  userIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (userIds.length === 0) return new Map();
  const rows = await tx.user.findMany({
    where: { id: { in: [...userIds] } },
    select: { id: true, displayName: true },
  });
  return new Map(
    rows.flatMap(({ id, displayName }) =>
      displayName === null ? [] : [[id, displayName] as const],
    ),
  );
}

/**
 * The live account's IANA zone, on the caller's transaction; null for a person not there or
 * deleted. The catalog module stores it on a teacher's new slot, read under the account's lock
 * (T019, FR-313: the teacher's zone at creation).
 */
export async function accountTimezone(
  tx: Pick<Transaction, 'user'>,
  userId: string,
): Promise<string | null> {
  const user = await tx.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: { timezone: true },
  });
  return user?.timezone ?? null;
}

/**
 * 006:T026 of specs/006-programme (B-FA; SRS DEC-115; the owner's Q-3 (a) of 2026-12-01, and his
 * approval of this read for lane f, 2026-12-01): when the live account was created
 * (`users.created_at`; sign-up signs the student in at once), on the caller's transaction; null
 * for a person not there or deleted. Booking's free booking counts the period
 * «days_from_signup» from it. Read-only.
 */
export async function accountCreatedAt(
  tx: Pick<Transaction, 'user'>,
  userId: string,
): Promise<Date | null> {
  const user = await tx.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: { createdAt: true },
  });
  return user?.createdAt ?? null;
}

/**
 * The live account's `photo_key`, null when it has no photo; undefined for an unknown or deleted account,
 * which the client's extension leaves out (FR-141). L3-2: an administrator's link to the photo.
 */
export async function photoKeyOf(
  tx: Pick<Transaction, 'user'>,
  userId: string,
): Promise<string | null | undefined> {
  const user = await tx.user.findFirst({ where: { id: userId }, select: { photoKey: true } });
  return user?.photoKey;
}

/**
 * The ids among `candidateIds` whose e-mail address begins with `typed`, whatever its letters' case
 * (`users.email` is `citext`; the owner's choice of 2026-12-23: the user directory finds a person by
 * the address too). What was typed is text, never a pattern (`like-literal.ts`). The ids are the page's
 * already read, so the match goes by the primary key. A deleted account keeps no address.
 */
export async function idsWithEmailPrefix(
  tx: Pick<Transaction, 'user'>,
  candidateIds: readonly string[],
  typed: string,
): Promise<string[]> {
  if (candidateIds.length === 0) return [];
  const rows = await tx.user.findMany({
    where: {
      id: { in: [...candidateIds] },
      email: { startsWith: likeLiteral(typed), mode: 'insensitive' },
    },
    select: { id: true },
  });
  return rows.map(({ id }) => id);
}

/** What a session's party is, by identity's records (T011 of specs/004-sessions, FR-432). */
export interface SessionPartyRecord {
  readonly gender: 'male' | 'female';
  readonly accountStatus: 'active' | 'suspended' | 'verification_required' | 'banned';
  /** Whether the account's teacher approval stands: its profile's `verification_status` is `approved`. */
  readonly teacherApproved: boolean;
  readonly displayName: string;
}

/**
 * The live accounts of `userIds` as the sessions module's read and join decide on them (T011 of
 * specs/004-sessions; FR-432, R-GENDER-7, R-SESS-5), in one statement on the caller's transaction:
 * the gender, the standing, whether a teacher approval stands, and the display name, nothing else
 * (R-HONEST-4). A deleted account is left out by the client's extension (FR-141), so it is absent.
 * Takes no lock: the join locks both accounts first and reads them here under the locks.
 */
export async function sessionPartiesOf(
  tx: Pick<Transaction, 'user'>,
  userIds: readonly string[],
): Promise<ReadonlyMap<string, SessionPartyRecord>> {
  if (userIds.length === 0) return new Map();
  const rows = await tx.user.findMany({
    where: { id: { in: [...userIds] } },
    select: {
      id: true,
      gender: true,
      accountStatus: true,
      displayName: true,
      teacherProfile: { select: { verificationStatus: true } },
    },
  });
  return new Map(
    rows.flatMap(({ id, gender, accountStatus, displayName, teacherProfile }) =>
      displayName === null
        ? []
        : [
            [
              id,
              {
                gender,
                accountStatus,
                teacherApproved: teacherProfile?.verificationStatus === 'approved',
                displayName,
              },
            ] as const,
          ],
    ),
  );
}

type AccountStatusValue = 'active' | 'suspended' | 'verification_required' | 'banned';

/**
 * A user as the user directory's list shows one (T058 of specs/004-sessions, FR-481): deleted ones
 * included, without their name (FR-426); the role null only for an account without its role row.
 */
export interface DirectoryUser {
  readonly id: string;
  readonly displayName: string | null;
  readonly deleted: boolean;
  readonly role: 'student' | 'teacher' | null;
  readonly accountStatus: AccountStatusValue;
}

/**
 * A page of every user, deleted ones included, newest first by the time-ordered id, after `after`
 * (the last id of the page before), at most `limit` rows (T058 of specs/004-sessions; the owner's
 * decision Q8 of 2026-11-12). Past the soft-delete filter through `includeDeleted`, so outside any
 * transaction, as `DeletedPhotosRepository` reads (soft-delete.repository.ts, «The opt-in»). Over
 * the primary key; no lock, no write.
 */
export async function userDirectoryPage(
  database: Pick<Database, 'includeDeleted'>,
  after: string | undefined,
  limit: number,
): Promise<readonly DirectoryUser[]> {
  const rows = await database.includeDeleted.user.findMany({
    where: after === undefined ? {} : { id: { lt: after } },
    orderBy: { id: 'desc' },
    take: limit,
    select: {
      id: true,
      displayName: true,
      deletedAt: true,
      accountStatus: true,
      roles: { select: { role: true } },
    },
  });
  return rows.map(({ id, displayName, deletedAt, accountStatus, roles }) => ({
    id,
    displayName: deletedAt === null ? displayName : null,
    deleted: deletedAt !== null,
    role: roles[0]?.role ?? null,
    accountStatus,
  }));
}

/**
 * A user's record as the user directory reads it (T058 of specs/004-sessions, SRS FR-ADMIN-4): the
 * name (null once deleted), email, sign-up instant, gender, date of birth, role, account status, and
 * a teacher profile's bio, qualification summary, years of teaching and verification status. The date of birth is for
 * the minor flag the caller derives alone, never answered further (PDPL; R-DB-4). R1 T205 (the
 * owner's «موافق» on T205 Q2 (a)): each Terms acceptance, its version and its instant, newest first;
 * one row per version accepted (`recordTermsAcceptance` writes a version once), so the list stays
 * as short as the versions ever published. R1 T206 (SRS DEC-136): the pending deletion's instant,
 * for the administrator's view of it; an erased row's is not pending, so it reads null.
 */
export interface UserRecordRow {
  readonly id: string;
  readonly displayName: string | null;
  readonly email: string | null;
  readonly createdAt: Date;
  readonly deleted: boolean;
  readonly gender: 'male' | 'female';
  readonly dateOfBirth: Date | null;
  readonly accountStatus: AccountStatusValue;
  readonly role: 'student' | 'teacher' | null;
  readonly teacherProfile: {
    readonly bio: string;
    readonly qualification: string;
    /** 002:T248: null while not stated. */
    readonly yearsTeaching: number | null;
    readonly verificationStatus:
      'pending' | 'approved' | 'rejected' | 'suspended' | 'banned' | 'revoked';
  } | null;
  readonly termsAcceptances: readonly {
    readonly termsVersion: string;
    readonly acceptedAt: Date;
  }[];
  /** R1 T206: the instant a live account's owner confirmed its deletion; null for none, or erased. */
  readonly deletionRequestedAt: Date | null;
  /**
   * R1 T205 as amended (the reviewer's refinements (2) of 2026-12-13): the Terms notice last mailed,
   * its version and its instant (`terms_notice_version`, `terms_notice_mailed_at`); null for none.
   */
  readonly termsNotice: { readonly version: string; readonly mailedAt: Date } | null;
  /**
   * R1 T207 (SRS DEC-138; the owner's Q4 of 2026-12-13): each linked sign-in, its id, its provider
   * and the instant it was linked, oldest first (`auth_identities`, by its `user_id` index).
   */
  readonly signInIdentities: readonly {
    readonly identityId: string;
    readonly provider: 'google' | 'apple';
    readonly linkedAt: Date;
  }[];
  /** 005:T042: the name on the ijazah (`certificate_name`); null while none is held, or erased. */
  readonly certificateName: string | null;
  /** L3-2: whether a live account has a profile photo; never its key, and false once deleted. */
  readonly hasPhoto: boolean;
}

/**
 * The user's record, deleted or not, through `includeDeleted` (outside any transaction, as the page
 * above); null when no such user ever existed. One statement by the primary key; no lock, no write.
 */
export async function userRecordOf(
  database: Pick<Database, 'includeDeleted'>,
  userId: string,
): Promise<UserRecordRow | null> {
  const user = await database.includeDeleted.user.findUnique({
    where: { id: userId },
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
          yearsTeaching: true,
          verificationStatus: true,
        },
      },
      termsAcceptances: {
        select: { termsVersion: true, acceptedAt: true },
        orderBy: [{ acceptedAt: 'desc' }, { id: 'desc' }],
      },
      deletionRequestedAt: true,
      // R1 T205 as amended: the Terms notice mailed.
      termsNoticeVersion: true,
      termsNoticeMailedAt: true,
      // 005:T042.
      certificateName: true,
      // L3-2: only whether there is one leaves this function.
      photoKey: true,
      // R1 T207: each linked sign-in, oldest first.
      authIdentities: {
        select: { id: true, provider: true, createdAt: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
    },
  });
  if (user === null) return null;
  const {
    deletedAt,
    deletionRequestedAt,
    displayName,
    roles,
    teacherProfile,
    termsNoticeVersion,
    termsNoticeMailedAt,
    authIdentities,
    photoKey,
    ...account
  } = user;
  return {
    ...account,
    signInIdentities: authIdentities.map(({ id, provider, createdAt }) => ({
      identityId: id,
      provider,
      linkedAt: createdAt,
    })),
    termsNotice:
      termsNoticeVersion === null || termsNoticeMailedAt === null
        ? null
        : { version: termsNoticeVersion, mailedAt: termsNoticeMailedAt },
    displayName: deletedAt === null ? displayName : null,
    deletionRequestedAt: deletedAt === null ? deletionRequestedAt : null,
    deleted: deletedAt !== null,
    hasPhoto: deletedAt === null && photoKey !== null,
    role: roles[0]?.role ?? null,
    teacherProfile:
      teacherProfile === null
        ? null
        : {
            bio: teacherProfile.bio,
            qualification: teacherProfile.qualificationSummary,
            yearsTeaching: teacherProfile.yearsTeaching,
            verificationStatus: teacherProfile.verificationStatus,
          },
  };
}
