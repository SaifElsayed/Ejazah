// T058 of specs/004-sessions (FR-481, FR-459, FR-451, FR-426; SRS FR-ADMIN-4; research R-301, R-318,
// R-203; contracts/admin-surface.md, "`users`"; the notes under T058, Q7, Q8 and Q9): the user
// directory, `users.list` and `users.get`, two reads on the administrator call's transaction. Nothing
// here writes or locks; the audit entries are the router's. Verification reads identity's entry and
// sessions' entry only (R-301, R-API-6).
//
// THE LIST. Every user, deleted ones included (identity's `userDirectoryPage`, through
// `includeDeleted`, outside the transaction, the owner's decision Q8), newest first by the
// time-ordered id, in pages of `admin_list_page_size`. A name is searched by its folded prefix
// through the kernel's `idsWithFoldedNamePrefix` (R-203), matched over each batch's own ids, the
// batches each twice the one before, from the page size and one more, until the page holds one more
// match than it shows or the users end, as T024's monitor reads (`sessions-monitor.service.ts`; Q9),
// so no short page is answered while a cursor exists. The same text is also matched as the start of the
// e-mail address (identity's `idsWithEmailPrefix`; the owner's choice of 2026-12-23, recorded under
// T058's search), over the same batches. A deleted user has no name and no address, so a search never
// finds one (FR-426). The list never answers the address, and the text reaches no log line.
//
// THE RECORD. FR-ADMIN-4's fields exactly: identity's `userRecordOf` (the name, email, sign-up
// instant, gender, role, account status, a teacher's bio, qualification and verification status),
// the minor flag derived from the date of birth with `@ijazah/time`'s `isMinorOn` on the day of the
// database's clock (R-DB-4), FR-459's counts (T025's `cancellationRequestCountsOf`), and for a
// teacher the enrollments FR-451 marks (sessions' `markedEnrollmentsWithStudentsOf`, Q7), each
// student named as this phase names a party (FR-426: a deleted one unnamed).
//
// T072 of specs/004-sessions (FR-502, FR-503; the note under T072, Q9 (a)): the record also
// answers `enrollmentsSlotHeldUntil`, the latest hold end among the account's enrollments its ban
// or revocation closed whose slot is still held, sessions' read through its entry (`slotHeldUntilOf`,
// T070's one closing rule and window), null for none.
//
// B42b, T075 of specs/004-sessions (the note under T075, Q-O2 (a)): the record also answers
// `banRestoreWindowDays`, the `ban_restore_window_days` setting read through sessions' `windowDaysOf`
// (R-MONEY-12: a number from `settings`), the panel's `{days}` in the student's ban and the lifts.
//
// 003:T134 of specs/003-booking (SRS DEC-111, Q-9 (a); the owner's Q-p-3 (a) and Q-p-4 (a) of
// 2026-11-29): a teacher's record answers `makeupTimes`: how many make-up times he keeps (catalog's
// `keptMakeupTimesOf`, verification → catalog), `makeup_times_minimum`, and his sessions' remedies
// that fell back from them to the proposal, offered since the database's clock less
// `makeup_fallback_lookback_days` (30), newest first, at most `admin_list_page_size` (sessions'
// `makeupFallbacksOf`). Nothing of a student's other bookings.
//
// T077 of specs/004-sessions (FR-509; SRS FR-ADMIN-21; the note under T077, N3): for a deleted
// teacher, `keptData` (the kept documents by metadata, whether the payout reference is kept, the
// erasure date and the erasure), never the payout reference's value and never a link (PDPL
// minimisation); for a live teacher, `payoutKeptOnDeletedTeacher`; a student neither. Both through
// the kept-data reads (`kept-data.service.ts`), on the call's transaction, with no lock.
//
// R1 T205 (SRS DEC-135, DEC-143; the owner's «موافق» on T205 Q2 (a)): the record also answers
// `termsAcceptances`, each Terms acceptance identity's record holds, its version and its instant,
// newest first as identity orders them.
//
// R1 T206 (SRS DEC-136; the administrator sees the pending deletion and its date): `pendingDeletion`,
// the instant the person confirmed a deletion and the one the sweep may erase the account from,
// `account_deletion_grace_days` later (read only when one is pending); null otherwise.
//
// R1 T205 as amended (the reviewer's refinements (2) of 2026-12-13): `termsNotice`, the Terms notice
// last mailed to the person, its version and its instant, as identity's record holds it; null for none.
//
// R1 T207 (SRS DEC-138; the owner's Q4 of 2026-12-13): `signInIdentities`, each linked sign-in, its
// id, its provider and the instant it was linked, in identity's order (oldest first).
//
// R3 integration, the owner's «Approve all six» item 4 (002:T209, 003:T135; FR-ADMIN-19 as amended):
// a teacher's record answers `tracks`, the tracks the teacher is shown on by discovery's one rule
// (catalog's `teacherTracksOf`), and `ijazahs`, each credential oldest first with its riwaya of the
// list (none on an old row not linked) and its status (catalog's `teacherIjazahsOf`, one query), both
// through catalog's entry on the call's transaction (ARCHITECTURE §4: verification imports catalog);
// a student's record neither, reading neither. The read is `users.get`'s, audited `user.viewed` as
// before.
//
// 004:T100: `runningEnrollments`, how many confirmed enrollments the person has now, as student or
// teacher (booking's `confirmedEnrollmentsOf`, verification → booking), for the dialogs that end them.
//
// 005:T042 (V8; FR-602): a student's record answers `certificateName`, the name on the ijazah, null
// while none is held; nobody else's has the field.
//
// THE DATE OF BIRTH (the reviewer's requirement; PDPL, a minor's data is sensitive): read only to
// derive `isMinor`. It never leaves this file: not in the answer, a log line or an audit entry.
//
// THE LOG (the owner's rule). A user no read returns is refused NOT_FOUND through this file's one
// `refusal`, one info line of ids and a reason code; a read writes no line.
import type { PackageTrack, RiwayaSummary } from '@ijazah/contracts';
import type {
  MonitorParty,
  UserIjazah,
  UsersGetInput,
  UsersGetOutput,
  UsersListInput,
  UsersListOutput,
  UserRepeatedAbsence,
} from '@ijazah/contracts/admin';
import { calendarDateOf, isMinorOn } from '@ijazah/time';
import { z } from 'zod';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError, type ErrorCode } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import { makeupFallbackLookbackDays, makeupTimesMinimum } from '@ijazah/contracts';
import { addDays } from '@ijazah/time';

import type { Logger } from '../../platform/logging/logger.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  DELETION_GRACE_SETTING,
  type DirectoryUser,
  erasesAtOf,
  type UserRecordRow,
} from '../identity/index.js';
import type {
  CancellationRequestCountsReader,
  MakeupFallback,
  MarkedEnrollments,
} from '../sessions/index.js';
import { BAN_RESTORE_WINDOW_SETTING, windowDaysOf } from '../sessions/index.js';
import type { KeptDataReads } from './kept-data.service.js';

/** The page size of every admin list (SRS §3.14, FR-412). */
const LIST_PAGE_SIZE_SETTING = 'admin_list_page_size';
/** 003:T134: the minimum of make-up times and the days back a teacher's fallbacks are counted. */
const MAKEUP_TIMES_MINIMUM_SETTING = 'makeup_times_minimum';
const MAKEUP_FALLBACK_LOOKBACK_SETTING = 'makeup_fallback_lookback_days';

const positiveWhole = z.int().positive();

/** What the directory reads through the owners' entries; faked in a spec. */
export interface UserDirectoryStore {
  /** Identity's: a page of every user, deleted ones included, newest first, after `after`. */
  usersPage(after: string | undefined, limit: number): Promise<readonly DirectoryUser[]>;
  /** Identity's: the user's record, deleted or not; null when no such user exists. */
  userRecord(userId: string): Promise<UserRecordRow | null>;
  /** The kernel's: of `candidateIds`, those whose name, folded, begins with `typed`, folded. */
  namePrefixMatches(
    tx: Transaction,
    candidateIds: readonly string[],
    typed: string,
  ): Promise<readonly string[]>;
  /** Identity's: of `candidateIds`, those whose e-mail address begins with `typed`. */
  emailPrefixMatches(
    tx: Transaction,
    candidateIds: readonly string[],
    typed: string,
  ): Promise<readonly string[]>;
  /** Identity's: display names by account, a deleted account absent. */
  namesOf(tx: Transaction, userIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
  /** 004:T100: booking's: the user's confirmed enrollments, as student or teacher. */
  confirmedEnrollmentsOf(tx: Transaction, userId: string): Promise<readonly unknown[]>;
}

/** T072: sessions' read of the hold's end of an account's ban or revocation closings. */
export interface SlotHolds {
  slotHeldUntilOf(tx: Transaction, userId: string): Promise<Date | null>;
}

/** 003:T134: catalog's count of a teacher's kept make-up times and sessions' fallbacks of his. */
export interface MakeupRecordReads {
  keptCountOf(tx: Transaction, teacherUserId: string): Promise<number>;
  fallbacksOf(
    tx: Transaction,
    teacherUserId: string,
    since: Date,
    limit: number,
  ): Promise<{ readonly items: readonly MakeupFallback[]; readonly total: number }>;
}

/** R3, item 4: catalog's tracks shown and ijazahs of one teacher, each on the call's transaction. */
export interface TeachingReads {
  tracksOf(tx: Transaction, teacherUserId: string): Promise<readonly PackageTrack[]>;
  ijazahsOf(
    tx: Transaction,
    teacherUserId: string,
  ): Promise<
    readonly {
      readonly id: string;
      readonly status: UserIjazah['status'];
      readonly listedRiwaya: RiwayaSummary | null;
    }[]
  >;
}

export interface UserDirectory {
  /** `users.list` (this file's head). */
  list(tx: Transaction, adminId: string, input: UsersListInput): Promise<UsersListOutput>;
  /** `users.get` (this file's head). */
  get(tx: Transaction, adminId: string, input: UsersGetInput): Promise<UsersGetOutput>;
}

/** Why a directory read was refused, as its one log line names it. */
type RefusalReason = 'not_found';

/**
 * Logs the refusal with ids and its reason only, and answers the error to throw, marked «logged»
 * so `onError` writes no second line.
 */
function refusal(
  log: Pick<Logger, 'info'>,
  ids: { readonly adminId: string; readonly userId: string },
  errorCode: ErrorCode,
  reason: RefusalReason,
): DomainError {
  log.info({ ...ids, errorCode, reason }, 'A user directory read was refused');
  return markRefusalLogged(new DomainError(errorCode));
}

/** A party as this phase names one: a deleted account (no name answered) unnamed (FR-426). */
function partyOf(userId: string, names: ReadonlyMap<string, string>): MonitorParty {
  const displayName = names.get(userId);
  return displayName === undefined
    ? { userId, displayName: null, deleted: true }
    : { userId, displayName, deleted: false };
}

const itemOf = ({ id, displayName, deleted, role, accountStatus }: DirectoryUser) => ({
  userId: id,
  displayName,
  deleted,
  role,
  accountStatus,
});

export function createUserDirectoryService({
  store,
  settings,
  counts,
  marked,
  log,
  clock = clockTimestamp,
  held,
  kept,
  makeup,
  teaching,
}: {
  readonly store: UserDirectoryStore;
  readonly settings: SettingsReader;
  readonly counts: CancellationRequestCountsReader;
  readonly marked: MarkedEnrollments;
  readonly log: Pick<Logger, 'info'>;
  /** The database's clock on the call's transaction. */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  /** T072 (Q9 (a)): the hold's end of the account's ban or revocation closings. */
  readonly held: SlotHolds;
  /** T077 (N3): a deleted teacher's kept data and a live teacher's payout match. */
  readonly kept: KeptDataReads;
  /** 003:T134: a teacher's make-up times, catalog's and sessions' reads. */
  readonly makeup: MakeupRecordReads;
  /** R3, item 4: a teacher's tracks shown and ijazahs, catalog's reads. */
  readonly teaching: TeachingReads;
}): UserDirectory {
  /** Of a batch, the users whose name, folded, or e-mail address begins with `typed`, in its order. */
  const matching = async (
    tx: Transaction,
    batch: readonly DirectoryUser[],
    typed: string,
  ): Promise<DirectoryUser[]> => {
    const ids = batch.map(({ id }) => id);
    const found = new Set([
      ...(await store.namePrefixMatches(tx, ids, typed)),
      ...(await store.emailPrefixMatches(tx, ids, typed)),
    ]);
    return batch.filter(({ id }) => found.has(id));
  };

  /** T077: a teacher's kept data (deleted) or payout match (live); nothing for anyone else. */
  const keptOf = async (
    tx: Transaction,
    record: UserRecordRow,
  ): Promise<Pick<UsersGetOutput, 'keptData' | 'payoutKeptOnDeletedTeacher'>> => {
    if (record.role !== 'teacher') return {};
    return record.deleted
      ? { keptData: await kept.keptDataOf(tx, record.id) }
      : { payoutKeptOnDeletedTeacher: await kept.payoutKeptOnDeletedTeacher(tx, record.id) };
  };

  /** R1 T206 (this file's head): the pending deletion's two instants, or null with no read. */
  const pendingDeletionOf = async (
    requestedAt: Date | null,
  ): Promise<NonNullable<UsersGetOutput['pendingDeletion']> | null> => {
    if (requestedAt === null) return null;
    const graceDays = await settings.read(DELETION_GRACE_SETTING, positiveWhole);
    return { requestedAt: requestedAt.toISOString(), erasesAt: erasesAtOf(requestedAt, graceDays) };
  };

  /** 003:T134 (this file's head): a teacher's make-up times, at the database's clock `now`. */
  const makeupTimesOf = async (
    tx: Transaction,
    teacherUserId: string,
    now: Date,
  ): Promise<NonNullable<UsersGetOutput['makeupTimes']>> => {
    const [kept, minimum, lookbackDays, limit] = await Promise.all([
      makeup.keptCountOf(tx, teacherUserId),
      settings.read(MAKEUP_TIMES_MINIMUM_SETTING, makeupTimesMinimum),
      settings.read(MAKEUP_FALLBACK_LOOKBACK_SETTING, makeupFallbackLookbackDays),
      settings.read(LIST_PAGE_SIZE_SETTING, positiveWhole),
    ]);
    const since = new Date(addDays(now, -lookbackDays));
    const fallbacks = await makeup.fallbacksOf(tx, teacherUserId, since, limit);
    return {
      kept,
      minimum,
      fallbacks: {
        since: since.toISOString(),
        // Round 2: every fallback since the lookback's start, beyond the page listed.
        total: fallbacks.total,
        items: fallbacks.items.map(({ remedyId, sessionId, enrollmentId, reason, offeredAt }) => ({
          remedyId,
          sessionId,
          enrollmentId,
          reason,
          offeredAt: offeredAt.toISOString(),
        })),
      },
    };
  };

  /** R3, item 4 (this file's head): a teacher's tracks shown and ijazahs by riwaya and status. */
  const teachingOf = async (
    tx: Transaction,
    teacherUserId: string,
  ): Promise<Required<Pick<UsersGetOutput, 'tracks' | 'ijazahs'>>> => {
    const tracks = await teaching.tracksOf(tx, teacherUserId);
    const ijazahs = await teaching.ijazahsOf(tx, teacherUserId);
    return {
      tracks: [...tracks],
      ijazahs: ijazahs.map(({ id, status, listedRiwaya }) => ({
        credentialId: id,
        ...(listedRiwaya === null ? {} : { riwaya: { ...listedRiwaya } }),
        status,
      })),
    };
  };

  const repeatedAbsencesOf = async (
    tx: Transaction,
    teacherUserId: string,
  ): Promise<UserRepeatedAbsence[]> => {
    const enrollments = await marked.markedEnrollmentsWithStudentsOf(tx, teacherUserId);
    const names = await store.namesOf(tx, [
      ...new Set(enrollments.map(({ studentUserId }) => studentUserId)),
    ]);
    return enrollments.map(({ enrollmentId, studentUserId, status, teacherNoShows }) => ({
      enrollmentId,
      student: partyOf(studentUserId, names),
      status,
      teacherNoShows,
    }));
  };

  return {
    list: async (tx, _adminId, { name, cursor }) => {
      const pageSize = await settings.read(LIST_PAGE_SIZE_SETTING, positiveWhole);
      const wanted = pageSize + 1;
      const kept: DirectoryUser[] = [];
      let after = cursor;
      let window = wanted;
      for (;;) {
        const batch = await store.usersPage(after, window);
        kept.push(...(name === undefined ? batch : await matching(tx, batch, name)));
        const last = batch.at(-1);
        if (kept.length >= wanted || batch.length < window || last === undefined) break;
        after = last.id;
        window += window;
      }
      const shown = kept.slice(0, pageSize);
      const lastShown = shown.at(-1);
      const items = shown.map(itemOf);
      return kept.length > pageSize && lastShown !== undefined
        ? { items, nextCursor: lastShown.id }
        : { items };
    },

    get: async (tx, adminId, { targetUserId }) => {
      const record = await store.userRecord(targetUserId);
      if (record === null) {
        throw refusal(log, { adminId, userId: targetUserId }, 'NOT_FOUND', 'not_found');
      }
      const [
        now,
        cancellationRequests,
        repeatedAbsences,
        heldUntil,
        banRestoreWindowDays,
        keptData,
        pendingDeletion,
        running,
      ] = await Promise.all([
        clock(tx),
        counts.cancellationRequestCountsOf(tx, targetUserId),
        record.role === 'teacher' ? repeatedAbsencesOf(tx, targetUserId) : undefined,
        held.slotHeldUntilOf(tx, targetUserId),
        // B42b, T075 (Q-O2 (a)).
        windowDaysOf(settings)(BAN_RESTORE_WINDOW_SETTING),
        // T077 (N3).
        keptOf(tx, record),
        // R1 T206.
        pendingDeletionOf(record.deletionRequestedAt),
        // 004:T100.
        store.confirmedEnrollmentsOf(tx, targetUserId),
      ]);
      // 003:T134 (Q-p-3 (a)): on the database's clock read above.
      const makeupTimes =
        record.role === 'teacher' ? await makeupTimesOf(tx, targetUserId, now) : undefined;
      // R3, item 4: a teacher's tracks and ijazahs; nothing read for anyone else.
      const taught = record.role === 'teacher' ? await teachingOf(tx, targetUserId) : {};
      // A live person's date of birth is set (ERD §15 rule 32); a deleted one's may be erased.
      const isMinor =
        record.dateOfBirth !== null &&
        isMinorOn(calendarDateOf(record.dateOfBirth), calendarDateOf(now));
      const { teacherProfile } = record;
      return {
        userId: record.id,
        profile: {
          displayName: record.displayName,
          email: record.email,
          joinedAt: record.createdAt.toISOString(),
          deleted: record.deleted,
          ...(teacherProfile === null
            ? {}
            : {
                teacher: {
                  bio: teacherProfile.bio,
                  qualification: teacherProfile.qualification,
                  // 002:T248.
                  ...(teacherProfile.yearsTeaching === null
                    ? {}
                    : { yearsTeaching: teacherProfile.yearsTeaching }),
                },
              }),
          // L3-2: whether there is a photo, never its key or a link (`users.photoLink` opens it).
          hasPhoto: record.hasPhoto,
        },
        role: record.role,
        gender: record.gender,
        isMinor,
        verificationStatus: teacherProfile?.verificationStatus ?? null,
        accountStatus: record.accountStatus,
        cancellationRequests: {
          total: cancellationRequests.total,
          recent: cancellationRequests.recent,
        },
        runningEnrollments: running.length,
        // 005:T042.
        ...(record.role === 'student' ? { certificateName: record.certificateName } : {}),
        ...(repeatedAbsences === undefined ? {} : { repeatedAbsences }),
        // T072 (Q9 (a)).
        enrollmentsSlotHeldUntil: heldUntil === null ? null : heldUntil.toISOString(),
        banRestoreWindowDays,
        ...keptData,
        ...(makeupTimes === undefined ? {} : { makeupTimes }),
        // R1 T205 (Q2 (a)).
        termsAcceptances: record.termsAcceptances.map(({ termsVersion, acceptedAt }) => ({
          version: termsVersion,
          acceptedAt: acceptedAt.toISOString(),
        })),
        // R1 T206.
        pendingDeletion,
        // R1 T205 as amended (the reviewer's refinements (2)): the Terms notice mailed.
        termsNotice:
          record.termsNotice === null
            ? null
            : {
                version: record.termsNotice.version,
                mailedAt: record.termsNotice.mailedAt.toISOString(),
              },
        // R1 T207: each linked sign-in.
        signInIdentities: record.signInIdentities.map(({ identityId, provider, linkedAt }) => ({
          identityId,
          provider,
          linkedAt: linkedAt.toISOString(),
        })),
        ...taught,
      };
    },
  };
}
