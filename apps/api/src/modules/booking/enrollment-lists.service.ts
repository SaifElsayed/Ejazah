// T049 (FR-390 to FR-393, FR-395; app-surface.md "`enrollments` and the teacher's lists"): the
// student's «اشتراكاتي» and the teacher's «طلابي» and «اليوم», each on one read transaction. Read-only,
// no lock: nothing is decided on what they read, and each answers what a person is shown (T005's
// rule 1 binds the paths that decide).
//
// OWNERSHIP (FR-395, M3). Every row is read by the caller's own id: the student's enrollments by
// `student_user_id`, the teacher's by `teacher_user_id`, a detail by its id and that party together,
// so another student's or another teacher's enrollment answers NOT_FOUND as one that never existed.
// The other party is a party of the enrollment, named whatever their state now, as `checkout.status`
// names the teacher (T037); no visibility predicate is asked, since nothing here is discovered.
// FR-GENDER-7's consequences for an enrollment are Phase 3's.
//
// THE ORDER (FR-390, the owner's decision of 2026-10-31). The active tab by next session, those with
// none (awaiting payment, or all sessions over) after them, newest first, in one page; the ended tab
// newest first, paged by enrollment id after the cursor, one row more read than the page so a cursor
// is written only while more remain.
//
// DERIVED, NEVER STORED (FR-392, R-DB-4). Upcoming, completed and remaining are the sessions
// module's `sessionProgress` over the enrollment's sessions and its snapshot's count, at the read's
// instant.
//
// THE SEARCH (FR-391, ADR 0021 D6, R-203). The teacher's typed name is matched through the kernel's
// `idsWithFoldedNamePrefix` over the tab's own students only, so a search never widens what the
// teacher sees: the active tab's students, or the students of the teacher's ended enrollments.
//
// TIMES (FR-393, ADR 0009 D5). Every session carries its local date, local start and zone beside its
// instants, so the phone shows it in the teacher's zone and the viewer's. «اليوم» is the teacher's
// local day in the teacher's current zone, its bounds from `packages/time` (R-TIME-1).
//
// FIELDS (FR-395, R-HONEST-4). The student is named by display name alone; nothing of a date of
// birth, a minor flag, a document or a dispute is read. The output schemas strip any other field.
//
// A PENDING CANCELLATION (004:T021; FR-456, FR-495). Each session carries `pendingCancellation`,
// sessions' `pendingCancellationsAmong` over the sessions the list answers at the read's instant (the
// database's clock on the read's transaction, the follow-up under 004:T021),
// through sessions' entry (R-API-6): sessions decides what is pending. `disputed` (004:T026): the
// session's status is `disputed`, as sessions' `isDisputed` answers it. `remedyStatus` (004:T028): the
// session's remedy by its status, sessions' `remedyStatusesAmong` through its entry, absent while it
// has none. `complaintOpen` (004:T060, FR-452): whether the student's complaint of the teacher's
// absence is open, moderation's `openComplaintOf` through its entry, on the detail only.
//
// A DELETED PARTY (T007, `003:T090`; FR-426). Identity's names leave out a deleted account (the
// client's extension, its name erased, FR-141), and a live account always has its name (ERD §15
// rule 32), while the enrollment's foreign key keeps the row: a party absent from the names is a
// deleted one, answered `displayNameOrNull: null`, `deleted: true` and the deprecated `displayName`
// `''` (the note under T007), so the phone draws its stand-in.
//
// A PARTY OF THE OTHER GENDER (005:T044; N5; R-GENDER-1). After an administrator's correction of one
// gender (005:T014) neither side reads the other's name: `displayNameOrNull: null` and `''` with
// `deleted: false`, the stand-in again; the id, the dates and the amounts kept. The teacher's search
// by name never finds that student.
//
// PAUSED (004:T074; FR-506; DEC-69, Q11 (a); the note under T074, Q-O1 (a), Q-R7 (a), N3, N4). An
// item answers `paused: true` when its enrollment is paused by a teacher's suspension (`confirmed`,
// its `teacher_suspended` case open, T071) or closed by a ban or a revocation while its slot is held:
// the one closing rule's (`closingOf`, sessions' `restore-window.ts`) `student_banned` or
// `teacher_ended` closing, its case open, `slot_released_at` NULL and the read's instant before
// `restorableUntil` (the window of the closing's kind, read through `windowDaysOf(settings)`). A
// paused item carries no reason and no session: no `next`, no `last`, the detail's `sessions` empty;
// its three counts kept, its status and its tab unchanged; «اليوم» leaves its sessions out. Every
// other is `paused: false`, a complaint's or a fault's held closing and T082's `admin_ended` (N4)
// included. The cases are read through moderation's `compensationCasesAmong` once per read, only for
// the enrollments that could be paused. Only the other party ever reads one (FR-506): a suspended or
// banned account is refused before any list, and a revoked teacher the teacher's lists.
//
// A DIRECT END (004:T082; FR-513; SRS FR-CANCEL-10, DEC-68). An enrollment an administrator ended
// directly answers `endedByAdmin: { reason }`, its `admin_end_reason`, to both parties, in the lists
// and the details; the internal note is in the audit entry only and never read here. It is never
// paused (`BAN_CLOSINGS` leaves `admin_ended` out, N4); a restore clears the reason.
//
// THE IJAZAH REQUEST (005:T006; FR-608; contracts/app-surface.md, «Enrollment reads gain»; the note
// under T006, Q4 (a), Q-A3 (a)). Each detail answers `ijazahRequest`, the enrollment's latest
// request (its status, the ijazah once approved, the rejection's reason to the teacher only), or
// null without one. Certification imports booking, so booking declares the port
// `EnrollmentIjazahRequests` (`of(tx, enrollmentIds)`), which `main.ts` binds to certification's
// entry (`docs/ARCHITECTURE.md:195`'s pattern); booking reads no `ijazah_requests` row and imports
// no certification. One call per read, with every enrollment it answers.
//
// THE ATTENDED TIME (003:T140; SRS DEC-134; FR-390, FR-391 as amended; the notes item 50أ2 ب6). Each
// session answers `attendedSeconds`, the time both parties were connected together
// (`sessions.simultaneous_connected_seconds`, FR-SESS-18) as sessions' `sessionsOfEnrollments` reads
// it once the session is evaluated, on the same party-scoped reads, so nothing new is read for another
// party; none before the evaluation, and none on a disputed session (R-308).
//
// WHAT COUNTS (003:T140 B5; the owner's (ب) of 2026-12-13). Each session answers `counts`, sessions'
// one rule (`sessionConsumed`: `done`, `student_no_show`, a disputed session by its frozen outcome),
// the rule `completed` and `remaining` already count by, so the details' bar counts as they do. A
// disputed session's flag says no more than those totals already tell both parties.
//
// THE PROGRAMME (006:T019, T020; B-P4's conflict check, Q-3 (a), Q-5 (b), the owner, 2026-11-25;
// SRS DEC-114). An enrollment that is a programme answers `programme: { state, payBy,
// payReminderFrom }` on the four reads (not on «اليوم»), so the card and the detail know it and show
// «pay before» from `payReminderFrom`; one that is none answers no marker (a pre-switch ijazah-track
// enrollment included: the track alone does not say). Booking's own `programmes` rows, one statement
// per read for every enrollment it answers; the reminder's instant is `programme.get`'s rule
// (`payReminderFromOf`), `programme_pay_reminder_hours` read only when an `offered` one is answered.
//
// BOOKING AGAIN (006:T052; SRS DEC-146; FR-803). Each item of the student's ended tab answers
// `bookAgainOpen`, by the one rule `book-again.service.ts` exports (`bookAgainOpenAmong`), asked once
// for the page's pairs of a teacher and a track. It is the one answer here the visibility predicate
// decides, so it needs the session's gender, which only the router hands in; without it the items
// answer no flag.
import type {
  EnrollmentIjazahRequest,
  EnrollmentProgramme,
  EnrollmentsGetInput,
  EnrollmentsGetOutput,
  EnrollmentsHomeOutput,
  EnrollmentsListInput,
  EnrollmentsListOutput,
  EnrollmentTerms,
  HomePlacedSession,
  ListedPartyName,
  ListedSession,
  RiwayaSummary,
  StudentEnrollmentItem,
  StudentHomeRow,
  StudentHomeSession,
  SubjectSummary,
  TeacherStudentItem,
  TeacherStudentsGetInput,
  TeacherStudentsGetOutput,
  TeacherStudentsListInput,
  TeacherStudentsListOutput,
  TeacherHomeRow,
  TeacherTodayOutput,
  TeacherTodaySession,
} from '@ijazah/contracts';
import { HOME_NEXT_SESSIONS, TODAY_NEXT_SESSIONS } from '@ijazah/contracts';
import {
  addMinutes,
  endOfLocalDay,
  localDateIn,
  resolveLocalDateTime,
  startOfLocalDay,
} from '@ijazah/time';
import { z } from 'zod';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import { idsWithFoldedNamePrefix } from '../../platform/db/folded-name.js';
import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import { transactionsOver } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import { programmePayReminderHours } from '../../platform/settings/registry.js';
import { prefetchedSettings } from '../../platform/settings/prefetched-settings.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { packageRiwayasOf, subjectSummariesOf } from '../catalog/index.js';
import { accountTimezone, displayNamesOf, sessionPartiesOf } from '../identity/index.js';
import {
  compensationCasesAmong,
  type EnrollmentCase,
  openComplaintOf,
} from '../moderation/index.js';
import {
  type AssessmentParty,
  BAN_RESTORE_WINDOW_SETTING,
  cancellationStore,
  type ClosingKind,
  closingOf,
  type DaySession,
  ENROLLMENT_RESTORE_WINDOW_SETTING,
  type EnrollmentSessionRow,
  isDisputed,
  latestEndCaseOf,
  moveRequestLapsesAt,
  NOT_HELD_ANSWER_LEAD_SETTING,
  NOT_HELD_ANSWER_SETTING,
  type NotHeldAnswerHours,
  notHeldAgreedOf,
  pendingCancellationsAmong,
  postponementsAmong,
  readAnswerHours,
  remedyStatusesAmong,
  remedyViewRowOf,
  restorableUntil,
  sessionConsumed,
  sessionProgress,
  sessionsOfEnrollments,
  teacherSessionsBetween,
  waitingClaimOf,
  type WindowDays,
  windowDaysOf,
} from '../sessions/index.js';
import {
  agreedClaimsAmong,
  type AssessmentRow,
  claimsWaitingAmong,
} from './assessment-claims.repository.js';
import {
  activeEnrollmentsOfStudent,
  activeEnrollmentsOfTeacher,
  endedEnrollmentPage,
  endedStudentIdsOf,
  type HomeProgrammeRow,
  homeProgrammesAmong,
  type ListedEnrollmentRow,
  listedEnrollmentOf,
  type ListedProgrammeRow,
  type ListParty,
  openTimeRequestsAmong,
  type OpenTimeRequestRow,
  programmesAmong,
  teacherEnrollmentsAmong,
} from './enrollment-lists.repository.js';
import {
  type BookAgainOpen,
  bookAgainOpenAmong,
  type BookAgainPair,
} from './book-again.service.js';
import { monthEndsAmong } from './renewals.service.js';
import {
  monthPaymentDueOf,
  PROGRAMME_PAY_REMINDER_HOURS_SETTING,
  PROGRAMME_RENEW_EARLY_DAYS_SETTING,
  type ProgrammeReadPayments,
  type ProgrammeReadStore,
  payReminderFromOf,
} from './programmes.service.js';

export type {
  HomeProgrammeRow,
  ListedEnrollmentRow,
  OpenTimeRequestRow,
  ListedProgrammeRow,
  ListParty,
} from './enrollment-lists.repository.js';

/**
 * The ended tab's page size. The lists have no setting of their own (data-model §4); they read the
 * one size this phase's user lists are paged by, discovery's (FR-412).
 */
export const LIST_PAGE_SIZE_SETTING = 'discovery_page_size';

const positiveWhole = z.int().positive();

/**
 * 003:T137, T139: the minutes a session's join period opens before its start, the setting
 * `sessions.get`'s `join` reads (`sessions.service.ts`' `EARLY_JOIN_LEAD_SETTING`), so the homes
 * draw «دخول الحلقة» when the pre-session screen offers it.
 */
export const EARLY_JOIN_LEAD_SETTING = 'early_join_lead_minutes';

const wholeMinutes = z.int().nonnegative();

/**
 * R3 integration (004:T090; SRS DEC-132): the hours a pending move request lapses before the earlier of
 * its session's time and its new time, the setting sessions' lapse reads (`move-request.ts`'
 * `MOVE_REQUEST_NOTICE_SETTING`), so «مطلوب منك»'s move row ends when sessions refuses its answer.
 */
export const MOVE_REQUEST_NOTICE_SETTING = 'move_request_notice_hours';

const wholeHours = z.int().positive();

/** `programme_renew_early_days`, as `programme.get` reads it (whole days, none or more). */
const wholeDays = z.int().nonnegative();

/**
 * 005:T006 (the note under T006, Q4 (a)): each enrollment's latest ijazah request among
 * `enrollmentIds`, absent for one with none; certification's, bound by `main.ts`.
 */
export interface EnrollmentIjazahRequests {
  of(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, EnrollmentIjazahRequest>>;
  /** 005:T047: the student's oldest request waiting for their name, for the home; null with none. */
  awaitingName(
    tx: Transaction,
    studentUserId: string,
  ): Promise<{ readonly enrollmentId: string; readonly teacherUserId: string } | null>;
}

/** What the lists read, each through its owner's entry, on the caller's transaction; faked in a spec. */
export interface EnrollmentListsStore {
  /** 003:T135: the riwaya of the approved ijazah each package names (catalog's), in one read. */
  packageRiwayasOf(
    tx: Transaction,
    packageIds: readonly string[],
  ): Promise<ReadonlyMap<string, RiwayaSummary>>;
  activeOfStudent(tx: Transaction, studentUserId: string): Promise<readonly ListedEnrollmentRow[]>;
  activeOfTeacher(tx: Transaction, teacherUserId: string): Promise<readonly ListedEnrollmentRow[]>;
  endedPage(
    tx: Transaction,
    party: ListParty,
    page: {
      readonly after?: string;
      readonly limit: number;
      readonly studentUserIds?: readonly string[];
    },
  ): Promise<readonly ListedEnrollmentRow[]>;
  endedStudentIdsOf(tx: Transaction, teacherUserId: string): Promise<readonly string[]>;
  listedOf(
    tx: Transaction,
    enrollmentId: string,
    party: ListParty,
  ): Promise<ListedEnrollmentRow | null>;
  teacherEnrollmentsAmong(
    tx: Transaction,
    teacherUserId: string,
    enrollmentIds: readonly string[],
  ): Promise<readonly ListedEnrollmentRow[]>;
  sessionsOf(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly EnrollmentSessionRow[]>>;
  teacherDay(
    tx: Transaction,
    teacherUserId: string,
    window: { readonly from: Date; readonly to: Date },
  ): Promise<readonly DaySession[]>;
  namesOf(tx: Transaction, userIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
  /** 005:T044: of `otherIds`, the live ones whose declared gender is not `userId`'s. */
  otherGenderAmong(
    tx: Transaction,
    userId: string,
    otherIds: readonly string[],
  ): Promise<ReadonlySet<string>>;
  subjectsOf(tx: Transaction, ids: readonly string[]): Promise<ReadonlyMap<string, SubjectSummary>>;
  /** Of `candidateIds`, those whose name, folded, begins with `typed`, folded (R-203). */
  namePrefixMatches(
    tx: Transaction,
    candidateIds: readonly string[],
    typed: string,
  ): Promise<readonly string[]>;
  timezoneOf(tx: Transaction, userId: string): Promise<string | null>;
  /** 004:T021: of `sessionIds`, those with a cancellation request pending at `at`. */
  pendingCancellationsOf(
    tx: Transaction,
    sessionIds: readonly string[],
    at: Date,
  ): Promise<ReadonlySet<string>>;
  /** 004:T028: of `sessionIds`, each one's remedy status, a lapsed one absent (sessions' entry). */
  remedyStatusesOf(
    tx: Transaction,
    sessionIds: readonly string[],
  ): Promise<ReadonlyMap<string, NonNullable<ListedSession['remedyStatus']>>>;
  /** 003:T112: of `sessionIds`, the postponement that moved each (sessions' entry). */
  postponementsOf(
    tx: Transaction,
    sessionIds: readonly string[],
  ): Promise<ReadonlyMap<string, NonNullable<ListedSession['postponement']>>>;
  /**
   * 006:T029 (B-FA lane k; Q-p9 (a)): of `enrollmentIds`' sessions, those whose «did not happen»
   * claim was agreed, by `sessions.get`'s own rule (`notHeldAgreedOf`); one read for them all.
   */
  notHeldAgreedAmong(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlySet<string>>;
  /** 004:T060: whether the enrollment's complaint of the teacher's absence is open (moderation's). */
  complaintOpenOf(tx: Transaction, enrollmentId: string): Promise<boolean>;
  /** 004:T074: of `enrollmentIds`, each one's compensation cases, newest first (moderation's). */
  casesAmong(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly EnrollmentCase[]>>;
  /** 005:T006: each enrollment's latest ijazah request, through `EnrollmentIjazahRequests`. */
  ijazahRequestsOf: EnrollmentIjazahRequests['of'];
  /** 005:T047: the request waiting for the student's name, through the same port. */
  awaitingNameOf: EnrollmentIjazahRequests['awaitingName'];
  /**
   * 006:T019, T020 (Q-3 (a)): of `enrollmentIds`, each programme's marker, absent for an enrollment
   * that is no programme; composed by `createEnrollmentListServices` (`programmeMarkersOver`).
   */
  programmesOf(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, EnrollmentProgramme>>;
  /** 003:T137, T139 (FR-415): of `enrollmentIds`, each programme's state, deadlines and assessment. */
  homeProgrammesOf(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, HomeProgrammeRow>>;
  /**
   * 003:T137, T139 (FR-415): the open weekly-time changes `sentBy` sent on `enrollmentIds`; one about
   * the next month is due at its month's end, when the renewal opens and closes it (review 3, L2-6).
   */
  openTimeRequestsOf(
    tx: Transaction,
    enrollmentIds: readonly string[],
    sentBy: 'student' | 'teacher',
  ): Promise<readonly OpenTimeRequestRow[]>;
  /**
   * 003:T137, T139 (FR-415): of `sessionIds` (each with a request pending), who asked to move it and,
   * once chosen, its new time (004:T090), through sessions' entry (`cancellationStore`).
   */
  pendingRequestsOf(
    tx: Transaction,
    sessionIds: readonly string[],
  ): Promise<ReadonlyMap<string, PendingMoveRequest>>;
  /**
   * 003:T137 (FR-415): of `sessionIds` (each with a remedy to pick), when the choice closes,
   * through sessions' entry (`remedyViewRowOf`).
   */
  remedyDeadlinesOf(
    tx: Transaction,
    sessionIds: readonly string[],
  ): Promise<ReadonlyMap<string, Date>>;
  /**
   * R3 integration (003:T137, Q-D1 (a)): of `enrollmentIds` (running programmes), each month the
   * student may pay by hand now, by its due point (programmes' `monthPaymentDueOf`); composed by
   * `createEnrollmentListServices` (`monthPaymentsOver`).
   */
  monthPaymentsOf(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, Date>>;
  /** 004:T106: of `enrollmentIds`, the claims `by` made, not answered (booking's own columns). */
  claimsWaitingOf(
    tx: Transaction,
    enrollmentIds: readonly string[],
    by: AssessmentParty,
  ): Promise<readonly WaitingClaim[]>;
}

/** 004:T106: a party's «did not happen» claim not answered, of a programme's enrollment. */
export interface WaitingClaim {
  readonly enrollmentId: string;
  readonly claim: NonNullable<AssessmentRow['claim']>;
}

/** A pending move request as the homes read it: who asked, and its new time once one is chosen. */
export interface PendingMoveRequest {
  readonly requestedByUserId: string;
  /** 004:T090: the new time's instant and zone; null on the teacher's request until accepted. */
  readonly requested: { readonly startsAt: Date; readonly timezone: string } | null;
}

/** The entries `createEnrollmentListServices` joins over its own bindings and settings. */
type JoinedEntries = 'ijazahRequestsOf' | 'awaitingNameOf' | 'programmesOf' | 'monthPaymentsOf';

/**
 * The store over booking's own queries and the owners' entries (R-API-6); the ijazah requests are
 * the port's, joined by `createEnrollmentListServices` (005:T006), and the programmes' markers are
 * composed there over the reminder's setting (006:T019).
 */
export const enrollmentListsStore: Omit<EnrollmentListsStore, JoinedEntries> = {
  activeOfStudent: activeEnrollmentsOfStudent,
  activeOfTeacher: activeEnrollmentsOfTeacher,
  endedPage: endedEnrollmentPage,
  endedStudentIdsOf,
  listedOf: listedEnrollmentOf,
  teacherEnrollmentsAmong,
  sessionsOf: sessionsOfEnrollments,
  teacherDay: teacherSessionsBetween,
  namesOf: displayNamesOf,
  otherGenderAmong: async (tx, userId, otherIds) => {
    const parties = await sessionPartiesOf(tx, [userId, ...otherIds]);
    const own = parties.get(userId)?.gender;
    return new Set(
      otherIds.filter((id) => own !== undefined && (parties.get(id)?.gender ?? own) !== own),
    );
  },
  subjectsOf: subjectSummariesOf,
  packageRiwayasOf,
  namePrefixMatches: idsWithFoldedNamePrefix,
  timezoneOf: accountTimezone,
  pendingCancellationsOf: pendingCancellationsAmong,
  remedyStatusesOf: remedyStatusesAmong,
  postponementsOf: postponementsAmong,
  // 006:T029 (B-FA lane k; Q-p9 (a)): booking's own claim columns, through sessions' rule.
  notHeldAgreedAmong: async (tx, enrollmentIds) =>
    new Set(
      (await agreedClaimsAmong(tx, enrollmentIds)).flatMap((claim) =>
        notHeldAgreedOf(claim, claim.sessionId) === null ? [] : [claim.sessionId],
      ),
    ),
  complaintOpenOf: async (tx, enrollmentId) => (await openComplaintOf(tx, enrollmentId)) !== null,
  casesAmong: compensationCasesAmong,
  // 003:T137, T139 (FR-415): booking's own rows.
  homeProgrammesOf: homeProgrammesAmong,
  openTimeRequestsOf: async (tx, enrollmentIds, sentBy) => {
    const open = await openTimeRequestsAmong(tx, enrollmentIds, sentBy);
    const ends = await monthEndsAmong(
      tx,
      open.flatMap((one) => (one.answerDueAt === null ? [one.enrollmentId] : [])),
    );
    return open.flatMap((one) => {
      const answerDueAt = one.answerDueAt ?? ends.get(one.enrollmentId);
      return answerDueAt === undefined ? [] : [{ ...one, answerDueAt }];
    });
  },
  // 004:T106: booking's own claim columns, as `notHeldAgreedAmong` reads them.
  claimsWaitingOf: claimsWaitingAmong,
  // 003:T137, T139: sessions' entry, once per session holding a pending request (a few at most:
  // one pending per session, rule 45, on the caller's own enrollments), read concurrently.
  pendingRequestsOf: async (tx, sessionIds) => {
    const found = await Promise.all(
      sessionIds.map(async (sessionId) => {
        const requestId = await cancellationStore.pendingRequestOf(tx, sessionId);
        const request =
          requestId === null ? null : await cancellationStore.requestById(tx, requestId);
        if (request === null) return [];
        const pending: PendingMoveRequest = {
          requestedByUserId: request.requestedByUserId,
          requested: requestedTimeOf(request.requested),
        };
        return [[sessionId, pending] as const];
      }),
    );
    return new Map(found.flat());
  },
  // 003:T137: sessions' entry, once per session whose remedy waits on the student's pick.
  remedyDeadlinesOf: async (tx, sessionIds) => {
    const found = await Promise.all(
      sessionIds.map(async (sessionId) => {
        const remedy = await remedyViewRowOf(tx, sessionId);
        return remedy === null ? [] : [[sessionId, remedy.choiceClosesAt] as const];
      }),
    );
    return new Map(found.flat());
  },
};

/** 004:T074: the case a teacher's suspension opens on each enrollment it pauses (T071, R-313). */
const SUSPENSION_CASE_REASON = 'teacher_suspended';

/** 004:T074: the closings a ban or a revocation makes, paused while their slot is held (N3). */
const BAN_CLOSINGS: ReadonlySet<ClosingKind> = new Set(['student_banned', 'teacher_ended']);

/** 004:T074: an enrollment that could be paused: confirmed, or cancelled with its slot not released. */
const mayBePaused = (row: ListedEnrollmentRow): boolean =>
  row.status === 'confirmed' || (row.status === 'cancelled' && row.slotReleasedAt === null);

/** 004:T074: whether the enrollment is paused, by its cases (this file's head, «PAUSED»). */
async function isPaused(
  row: ListedEnrollmentRow,
  cases: readonly EnrollmentCase[],
  now: Date,
  windowDays: WindowDays,
): Promise<boolean> {
  if (row.status === 'confirmed') {
    return cases.some(
      ({ reason, status }) => reason === SUSPENSION_CASE_REASON && status === 'open',
    );
  }
  const closing = closingOf({
    status: row.status,
    lastCancellationReason: row.cancellationReason,
    endCase: latestEndCaseOf(cases),
    // 004:T098 (DEC-155): an ended programme reads as ended, never paused.
    programme: row.programme !== null,
  });
  if (closing === undefined || !closing.restorable || !BAN_CLOSINGS.has(closing.kind)) return false;
  const until = await restorableUntil(closing.closingCase.createdAt, closing.kind, windowDays);
  return now.getTime() < until.getTime();
}

/** 004:T074: of `rows`, the paused ones; the cases read once, for those that could be paused. */
async function pausedAmong(
  tx: Transaction,
  store: EnrollmentListsStore,
  rows: readonly ListedEnrollmentRow[],
  now: Date,
  windowDays: WindowDays,
): Promise<ReadonlySet<string>> {
  const candidates = rows.filter(mayBePaused);
  if (candidates.length === 0) return new Set();
  const cases = await store.casesAmong(
    tx,
    candidates.map(({ id }) => id),
  );
  const paused = new Set<string>();
  for (const row of candidates) {
    if (await isPaused(row, cases.get(row.id) ?? [], now, windowDays)) paused.add(row.id);
  }
  return paused;
}

/** The read's instant, and the ended tab's page size read before the transaction. */
export interface ListClock {
  readonly now: Date;
  readonly pageSize: number;
}

/** The seconds a `time` column's local time carries, which the contract's `HH:MM` leaves out. */
const SECONDS = ':00';

/**
 * The session as the lists answer it, `pendingCancellation` from `pending` (004:T021) and `disputed`
 * from its status (004:T026); a disputed one's frozen outcome is left out (R-308).
 */
function listedSessionOf(
  session: EnrollmentSessionRow,
  pending: ReadonlySet<string>,
  remedies: ReadonlyMap<string, NonNullable<ListedSession['remedyStatus']>>,
  // 003:T112 (FR-POSTPONE-5): the postponement that moved each session.
  postponements: ReadonlyMap<string, NonNullable<ListedSession['postponement']>>,
  // 006:T029 (Q-p9 (a)): the sessions whose «did not happen» claim was agreed.
  agreed: ReadonlySet<string>,
): ListedSession {
  const remedyStatus = remedies.get(session.id);
  const postponement = postponements.get(session.id);
  return {
    sessionId: session.id,
    sequenceNumber: session.sequenceNumber,
    localDate: session.localDate,
    startTimeLocal: session.startTimeLocal.slice(0, -SECONDS.length),
    timezone: session.timezone,
    startsAt: session.startsAt.toISOString(),
    endsAt: session.endsAt.toISOString(),
    status: session.status,
    pendingCancellation: pending.has(session.id),
    disputed: isDisputed(session.status),
    ...(remedyStatus === undefined ? {} : { remedyStatus }),
    ...(postponement === undefined ? {} : { postponement }),
    ...(agreed.has(session.id) ? { notHeldAgreed: true } : {}),
    ...attendedOf(session),
    // 003:T140 B5: sessions' one rule (this file's head, «WHAT COUNTS»).
    counts: sessionConsumed(session),
  };
}

/**
 * 003:T140 (FR-390, FR-391 as amended): the session's evaluated attended time, none on a disputed
 * session, whose outcome stays unanswered (R-308; this file's head, «THE ATTENDED TIME»).
 */
function attendedOf(session: EnrollmentSessionRow): Pick<ListedSession, 'attendedSeconds'> {
  if (session.attendedSeconds === undefined || isDisputed(session.status)) return {};
  return { attendedSeconds: session.attendedSeconds };
}

function termsOf(
  row: ListedEnrollmentRow,
  subjects: ReadonlyMap<string, SubjectSummary>,
  riwayas: ReadonlyMap<string, RiwayaSummary>,
): EnrollmentTerms {
  // 003:T135 (FR-358 as amended): the riwaya of the approved ijazah the package names, when listed.
  const riwaya = riwayas.get(row.packageId);
  const subject = subjects.get(row.snapshotSubjectId);
  // `enrollments.snapshot_subject_id` is a foreign key to the subject (ERD `enrollments`).
  if (subject === undefined) throw new Error('enrollments: an enrollment without its subject');
  return {
    subject,
    track: row.snapshotTrack,
    sessionCount: row.snapshotSessionCount,
    sessionDurationMinutes:
      row.snapshotDurationMinutes as EnrollmentTerms['sessionDurationMinutes'],
    ...(riwaya === undefined ? {} : { riwaya }),
  };
}

/** The parties' names; null for one of the other gender (005:T044), absent for a deleted one. */
type PartyNames = ReadonlyMap<string, string | null>;

/** An enrollment's two parties, all their names' read takes. */
type Parties = Pick<ListedEnrollmentRow, 'studentUserId' | 'teacherUserId'>;

/** A party as the lists name them: one absent from identity's names was deleted (this file's head). */
export function partyNameOf(names: PartyNames, userId: string): ListedPartyName {
  const name = names.get(userId);
  if (name === null) return { displayName: '', displayNameOrNull: null, deleted: false };
  return name === undefined
    ? { displayName: '', displayNameOrNull: null, deleted: true }
    : { displayName: name, displayNameOrNull: name, deleted: false };
}

/** An enrollment's status and progress, the part both sides' items share. */
type ItemCore = Pick<
  StudentEnrollmentItem,
  | 'enrollmentId'
  | 'summary'
  | 'status'
  | 'next'
  | 'last'
  | 'upcoming'
  | 'completed'
  | 'remaining'
  | 'paused'
  | 'endedByAdmin'
  | 'programme'
>;

/** What every item of some rows needs: their sessions, the other party's names, their subjects. */
interface ItemContext {
  readonly sessions: ReadonlyMap<string, readonly EnrollmentSessionRow[]>;
  readonly names: PartyNames;
  readonly subjects: ReadonlyMap<string, SubjectSummary>;
  /** 004:T021: the sessions with a cancellation request pending at `now`. */
  readonly pending: ReadonlySet<string>;
  /** 004:T028: the sessions' remedy statuses. */
  readonly remedies: ReadonlyMap<string, NonNullable<ListedSession['remedyStatus']>>;
  /** 003:T112: the sessions' postponements. */
  readonly postponements: ReadonlyMap<string, NonNullable<ListedSession['postponement']>>;
  /** 006:T029 (Q-p9 (a)): the sessions whose «did not happen» claim was agreed. */
  readonly agreed: ReadonlySet<string>;
  readonly now: Date;
  /** 004:T074: the paused enrollments, answered with no session. */
  readonly paused: ReadonlySet<string>;
  /** 006:T019, T020: the programmes' markers, absent for an enrollment that is no programme. */
  readonly programmes: ReadonlyMap<string, EnrollmentProgramme>;
  /** 003:T135: the riwaya of the approved ijazah each package names, by package. */
  readonly riwayas: ReadonlyMap<string, RiwayaSummary>;
}

/**
 * 005:T044: the other parties' names over `rows`, one account's own: null for each of the other
 * gender. A deleted one stays absent.
 */
export async function partyNamesOf(
  tx: Transaction,
  store: Pick<EnrollmentListsStore, 'namesOf' | 'otherGenderAmong'>,
  rows: readonly Parties[],
  otherParty: (row: Parties) => string,
): Promise<PartyNames> {
  const [first] = rows;
  if (first === undefined) return new Map();
  const others = [...new Set(rows.map(otherParty))];
  const reader = otherParty === ofTeacher ? first.studentUserId : first.teacherUserId;
  const names = await store.namesOf(tx, others);
  const unnamed = await store.otherGenderAmong(tx, reader, others);
  return new Map([...names].map(([id, name]) => [id, unnamed.has(id) ? null : name]));
}

async function contextOf(
  tx: Transaction,
  store: EnrollmentListsStore,
  rows: readonly ListedEnrollmentRow[],
  otherParty: (row: Parties) => string,
  now: Date,
  windowDays: WindowDays,
): Promise<ItemContext> {
  const enrollmentIds = rows.map(({ id }) => id);
  const [sessions, names, subjects, paused, programmes, agreed, riwayas] = await Promise.all([
    store.sessionsOf(tx, enrollmentIds),
    partyNamesOf(tx, store, rows, otherParty),
    store.subjectsOf(tx, [...new Set(rows.map(({ snapshotSubjectId }) => snapshotSubjectId))]),
    pausedAmong(tx, store, rows, now, windowDays),
    // 006:T019, T020 (Q-3 (a)): one read for every enrollment answered.
    store.programmesOf(tx, enrollmentIds),
    // 006:T029 (Q-p9 (a)): one read for every enrollment answered.
    store.notHeldAgreedAmong(tx, enrollmentIds),
    // 003:T135: one read for every package answered.
    store.packageRiwayasOf(tx, [...new Set(rows.map(({ packageId }) => packageId))]),
  ]);
  const sessionIds = [...sessions.values()].flatMap((rows) => rows.map(({ id }) => id));
  const [pending, remedies, postponements] = await Promise.all([
    store.pendingCancellationsOf(tx, sessionIds, now),
    store.remedyStatusesOf(tx, sessionIds),
    store.postponementsOf(tx, sessionIds),
  ]);
  return {
    sessions,
    names,
    subjects,
    pending,
    remedies,
    postponements,
    agreed,
    now,
    paused,
    programmes,
    riwayas,
  };
}

function coreOf(row: ListedEnrollmentRow, context: ItemContext): ItemCore {
  const progress = sessionProgress(context.sessions.get(row.id) ?? [], {
    sessionCount: row.snapshotSessionCount,
    now: context.now,
  });
  // 004:T074: a paused enrollment shows no session (this file's head, «PAUSED»).
  const paused = context.paused.has(row.id);
  const programme = context.programmes.get(row.id);
  return {
    enrollmentId: row.id,
    summary: termsOf(row, context.subjects, context.riwayas),
    status: row.status,
    ...(paused || progress.next === undefined
      ? {}
      : {
          next: listedSessionOf(
            progress.next,
            context.pending,
            context.remedies,
            context.postponements,
            context.agreed,
          ),
        }),
    ...(paused || progress.last === undefined
      ? {}
      : {
          last: listedSessionOf(
            progress.last,
            context.pending,
            context.remedies,
            context.postponements,
            context.agreed,
          ),
        }),
    upcoming: progress.upcoming,
    completed: progress.completed,
    remaining: progress.remaining,
    paused,
    // 004:T082: a direct end's reason, never the internal note (this file's head, «A DIRECT END»).
    ...(row.adminEndReason === null ? {} : { endedByAdmin: { reason: row.adminEndReason } }),
    // 006:T019, T020 (Q-3 (a)): a programme's marker (this file's head, «THE PROGRAMME»).
    ...(programme === undefined ? {} : { programme }),
  };
}

/** The detail's sessions, none for a paused enrollment (004:T074). */
function detailSessionsOf(row: ListedEnrollmentRow, context: ItemContext): ListedSession[] {
  if (context.paused.has(row.id)) return [];
  return (context.sessions.get(row.id) ?? []).map((one) =>
    listedSessionOf(one, context.pending, context.remedies, context.postponements, context.agreed),
  );
}

function studentItemOf(row: ListedEnrollmentRow, context: ItemContext): StudentEnrollmentItem {
  return {
    ...coreOf(row, context),
    teacher: { teacherId: row.teacherUserId, ...partyNameOf(context.names, row.teacherUserId) },
  };
}

function teacherItemOf(row: ListedEnrollmentRow, context: ItemContext): TeacherStudentItem {
  return {
    ...coreOf(row, context),
    student: studentOf(context.names, row.studentUserId),
  };
}

/** The teacher's student: the name, and the user id the report sheet names (005:T021, Q-T4 (a)). */
function studentOf(names: PartyNames, studentUserId: string): TeacherStudentItem['student'] {
  return { studentId: studentUserId, ...partyNameOf(names, studentUserId) };
}

/** By next session, those with none after them, newest first (this file's head). */
function byNextSession(a: ItemCore, b: ItemCore): number {
  if (a.next !== undefined && b.next !== undefined) {
    return (
      a.next.startsAt.localeCompare(b.next.startsAt) || a.enrollmentId.localeCompare(b.enrollmentId)
    );
  }
  if (a.next !== undefined) return -1;
  if (b.next !== undefined) return 1;
  return b.enrollmentId.localeCompare(a.enrollmentId);
}

/** A page of the ended tab read one row longer than `pageSize`, cut, and its cursor. */
function cutPage<T extends { readonly enrollmentId: string }>(
  items: readonly T[],
  pageSize: number,
): { items: T[]; nextCursor?: string } {
  const page = items.slice(0, pageSize);
  const last = page.at(-1);
  return items.length > pageSize && last !== undefined
    ? { items: page, nextCursor: last.enrollmentId }
    : { items: page };
}

const ofTeacher = (row: Parties) => row.teacherUserId;
const ofStudent = (row: Parties) => row.studentUserId;

/**
 * 006:T052 (FR-803): the rule «احجز مجددًا مع الشيخ» is drawn by (`bookAgainOpenAmong`), over the
 * asking student, for every pair of a page in one call.
 */
export type BookAgainOpenOf = (
  tx: Transaction,
  pairs: readonly BookAgainPair[],
) => Promise<BookAgainOpen>;

/** `enrollments.list`: the student's own enrollments in the tab (FR-390). */
export async function studentEnrollmentsOf(
  tx: Transaction,
  store: EnrollmentListsStore,
  studentUserId: string,
  input: EnrollmentsListInput,
  clock: ListClock,
  windowDays: WindowDays,
  bookAgainOpenOf?: BookAgainOpenOf,
): Promise<EnrollmentsListOutput> {
  const party = { studentUserId };
  if (input.tab === 'active') {
    const rows = await store.activeOfStudent(tx, studentUserId);
    const context = await contextOf(tx, store, rows, ofTeacher, clock.now, windowDays);
    return { items: rows.map((row) => studentItemOf(row, context)).sort(byNextSession) };
  }
  const rows = await store.endedPage(tx, party, endedPageOf(input.cursor, clock));
  const context = await contextOf(tx, store, rows, ofTeacher, clock.now, windowDays);
  const page = cutPage(
    rows.map((row) => studentItemOf(row, context)),
    clock.pageSize,
  );
  if (bookAgainOpenOf === undefined) return page;
  const pairOf = ({ teacher, summary }: StudentEnrollmentItem): BookAgainPair => ({
    teacherUserId: teacher.teacherId,
    track: summary.track,
  });
  const open = await bookAgainOpenOf(tx, page.items.map(pairOf));
  return {
    ...page,
    items: page.items.map((item) => ({ ...item, bookAgainOpen: open.has(pairOf(item)) })),
  };
}

function endedPageOf(cursor: string | undefined, clock: ListClock) {
  return { ...(cursor === undefined ? {} : { after: cursor }), limit: clock.pageSize + 1 };
}

/** `enrollments.get`: the student's own enrollment with every session; NOT_FOUND otherwise. */
export async function studentEnrollmentOf(
  tx: Transaction,
  store: EnrollmentListsStore,
  studentUserId: string,
  { enrollmentId }: EnrollmentsGetInput,
  now: Date,
  windowDays: WindowDays,
): Promise<EnrollmentsGetOutput> {
  const row = await store.listedOf(tx, enrollmentId, { studentUserId });
  if (row === null) throw new DomainError('NOT_FOUND');
  const [context, complaintOpen, requests] = await Promise.all([
    contextOf(tx, store, [row], ofTeacher, now, windowDays),
    store.complaintOpenOf(tx, row.id),
    store.ijazahRequestsOf(tx, [row.id]),
  ]);
  return {
    ...studentItemOf(row, context),
    sessions: detailSessionsOf(row, context),
    complaintOpen,
    ijazahRequest: withoutReason(requests.get(row.id)),
  };
}

/** The tab's students whose name begins with `query`, folded; every one when there is none. */
async function matchingStudents(
  tx: Transaction,
  store: EnrollmentListsStore,
  teacherUserId: string,
  candidates: readonly string[],
  query: string | undefined,
): Promise<ReadonlySet<string> | null> {
  if (query === undefined) return null;
  const matches = await store.namePrefixMatches(tx, candidates, query);
  if (matches.length === 0) return new Set();
  // 005:T044: a search by name answers nobody whose name is not given.
  const unnamed = await store.otherGenderAmong(tx, teacherUserId, matches);
  return new Set(matches.filter((id) => !unnamed.has(id)));
}

/** `teacher.students.list`: the teacher's own students' enrollments in the tab (FR-391). */
export async function teacherStudentsOf(
  tx: Transaction,
  store: EnrollmentListsStore,
  teacherUserId: string,
  input: TeacherStudentsListInput,
  clock: ListClock,
  windowDays: WindowDays,
): Promise<TeacherStudentsListOutput> {
  return input.tab === 'active'
    ? teacherActiveTab(tx, store, teacherUserId, input.query, clock, windowDays)
    : teacherEndedTab(tx, store, teacherUserId, input, clock, windowDays);
}

async function teacherActiveTab(
  tx: Transaction,
  store: EnrollmentListsStore,
  teacherUserId: string,
  query: string | undefined,
  clock: ListClock,
  windowDays: WindowDays,
): Promise<TeacherStudentsListOutput> {
  const active = await store.activeOfTeacher(tx, teacherUserId);
  const matched = await matchingStudents(
    tx,
    store,
    teacherUserId,
    [...new Set(active.map(ofStudent))],
    query,
  );
  const rows = matched === null ? active : active.filter((row) => matched.has(row.studentUserId));
  const context = await contextOf(tx, store, rows, ofStudent, clock.now, windowDays);
  return { items: rows.map((row) => teacherItemOf(row, context)).sort(byNextSession) };
}

async function teacherEndedTab(
  tx: Transaction,
  store: EnrollmentListsStore,
  teacherUserId: string,
  input: TeacherStudentsListInput,
  clock: ListClock,
  windowDays: WindowDays,
): Promise<TeacherStudentsListOutput> {
  const matched =
    input.query === undefined
      ? null
      : await matchingStudents(
          tx,
          store,
          teacherUserId,
          await store.endedStudentIdsOf(tx, teacherUserId),
          input.query,
        );
  if (matched !== null && matched.size === 0) return { items: [] };
  const rows = await store.endedPage(
    tx,
    { teacherUserId },
    {
      ...endedPageOf(input.cursor, clock),
      ...(matched === null ? {} : { studentUserIds: [...matched] }),
    },
  );
  const context = await contextOf(tx, store, rows, ofStudent, clock.now, windowDays);
  return cutPage(
    rows.map((row) => teacherItemOf(row, context)),
    clock.pageSize,
  );
}

/** `teacher.students.get`: the teacher's own enrollment with every session; NOT_FOUND otherwise. */
export async function teacherStudentOf(
  tx: Transaction,
  store: EnrollmentListsStore,
  teacherUserId: string,
  { enrollmentId }: TeacherStudentsGetInput,
  now: Date,
  windowDays: WindowDays,
): Promise<TeacherStudentsGetOutput> {
  const row = await store.listedOf(tx, enrollmentId, { teacherUserId });
  if (row === null) throw new DomainError('NOT_FOUND');
  const [context, requests] = await Promise.all([
    contextOf(tx, store, [row], ofStudent, now, windowDays),
    store.ijazahRequestsOf(tx, [row.id]),
  ]);
  return {
    ...teacherItemOf(row, context),
    sessions: detailSessionsOf(row, context),
    ijazahRequest: requests.get(row.id) ?? null,
  };
}

/**
 * 005:T006 (FR-608): the student's read of the request, the rejection's reason being the teacher's.
 * A revoked ijazah keeps its `revoked: true` (005:T010, Q-E2 (a), R-HONEST-6; #146 Saif r1, Major 1):
 * the fields are named one by one, so the reason is never copied and the flag never dropped.
 */
function withoutReason(
  request: EnrollmentIjazahRequest | undefined,
): Omit<EnrollmentIjazahRequest, 'reason'> | null {
  if (request === undefined) return null;
  const { status, riwaya, ijazahId, revoked } = request;
  return {
    status,
    // 002:T240: the riwaya the details name the ijazah by.
    ...(riwaya === undefined ? {} : { riwaya }),
    ...(ijazahId === undefined ? {} : { ijazahId }),
    ...(revoked === undefined ? {} : { revoked }),
  };
}

/** `teacher.today`: the sessions of the teacher's local day, by start (FR-391, FR-393). */
export async function teacherTodayOf(
  tx: Transaction,
  store: EnrollmentListsStore,
  teacherUserId: string,
  now: Date,
  windowDays: WindowDays,
): Promise<TeacherTodayOutput> {
  const timezone = await store.timezoneOf(tx, teacherUserId);
  // A signed-in teacher's account is live (the caller kind read it on this request).
  if (timezone === null) throw new Error('teacher.today: a signed-in teacher without an account');
  const localDate = localDateIn(now, timezone);
  const window = {
    from: new Date(startOfLocalDay(localDate, timezone)),
    to: new Date(endOfLocalDay(localDate, timezone)),
  };
  const day = await store.teacherDay(tx, teacherUserId, window);
  const rows = await store.teacherEnrollmentsAmong(tx, teacherUserId, [
    ...new Set(day.map(({ enrollmentId }) => enrollmentId)),
  ]);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const [names, subjects, pending, remedies, paused, riwayas] = await Promise.all([
    // Review 3, L3-1: by the lists' one rule, no name of a student whose gender was corrected.
    partyNamesOf(tx, store, rows, ofStudent),
    store.subjectsOf(tx, [...new Set(rows.map(({ snapshotSubjectId }) => snapshotSubjectId))]),
    store.pendingCancellationsOf(
      tx,
      day.map(({ id }) => id),
      now,
    ),
    store.remedyStatusesOf(
      tx,
      day.map(({ id }) => id),
    ),
    pausedAmong(tx, store, rows, now, windowDays),
    // 003:T135: one read for the day's packages.
    store.packageRiwayasOf(tx, [...new Set(rows.map(({ packageId }) => packageId))]),
  ]);
  // 003:T112: each day's session's postponement.
  const postponements = await store.postponementsOf(
    tx,
    day.map(({ id }) => id),
  );
  // 006:T029 (Q-p9 (a)): one read for the day's enrollments.
  const agreed = await store.notHeldAgreedAmong(
    tx,
    rows.map(({ id }) => id),
  );
  return {
    localDate,
    timezone,
    sessions: day.flatMap((session) => {
      const row = byId.get(session.enrollmentId);
      // 004:T074: a paused enrollment's sessions are left out of the day (this file's head).
      if (row === undefined || paused.has(row.id)) return [];
      return [
        {
          ...listedSessionOf(session, pending, remedies, postponements, agreed),
          enrollmentId: row.id,
          student: studentOf(names, row.studentUserId),
          summary: termsOf(row, subjects, riwayas),
        },
      ];
    }),
  };
}

/**
 * 006:T019, T020 (Q-3 (a), Q-5 (b), SRS DEC-114): the programmes' markers over booking's rows
 * (`rowsAmong`, one statement for the read's enrollments): the state, `payBy`, and the reminder's
 * instant by `programme.get`'s own rule (`payReminderFromOf`). `programme_pay_reminder_hours` is read
 * only when an `offered` programme with a deadline is answered (R-MONEY-12's «when needed»).
 */
export function programmeMarkersOver(
  rowsAmong: (
    tx: Transaction,
    enrollmentIds: readonly string[],
  ) => Promise<ReadonlyMap<string, ListedProgrammeRow>>,
  settings: SettingsReader,
): EnrollmentListsStore['programmesOf'] {
  return async (tx, enrollmentIds) => {
    const rows = await rowsAmong(tx, enrollmentIds);
    const reminded = [...rows.values()].some((row) => payReminderFromOf(row, 0) !== null);
    const hours = reminded
      ? await settings.read(PROGRAMME_PAY_REMINDER_HOURS_SETTING, programmePayReminderHours)
      : 0;
    return new Map(
      [...rows].map(([enrollmentId, row]): [string, EnrollmentProgramme] => {
        const reminder = reminded ? payReminderFromOf(row, hours) : null;
        return [
          enrollmentId,
          {
            state: row.state,
            payBy: row.payByAt === null ? null : row.payByAt.toISOString(),
            payReminderFrom: reminder === null ? null : reminder.toISOString(),
          },
        ];
      }),
    );
  };
}

// ---------------------------------------------------------------------------------------------
// 003:T137 (SRS DEC-134; FR-390, FR-415, FR-416): the student's home, over the same reads as the
// active tab (`contextOf`), so the hero, the next sessions and the rows agree with the lists.

/**
 * R3 integration (003:T137, Q-D1 (a), the owner's word): the home's months to pay by hand, programmes'
 * own rule (`monthPaymentDueOf`, `programme.get`'s `renewOpen`) over the programmes' payments reads
 * `main.ts` hands booking (`programmeReads`), `programme_renew_early_days` read once when one is
 * asked; none read, and none answered, where those reads are unbound or no programme runs. One
 * enrollment at a time on the caller's transaction: a student runs a few programmes at most.
 */
export function monthPaymentsOver(
  payments: ProgrammeReadPayments | undefined,
  settings: SettingsReader,
  store?: ProgrammeReadStore,
): EnrollmentListsStore['monthPaymentsOf'] {
  return async (tx, enrollmentIds) => {
    if (payments === undefined || enrollmentIds.length === 0) return new Map();
    const earlyDays = await settings.read(PROGRAMME_RENEW_EARLY_DAYS_SETTING, wholeDays);
    const due = new Map<string, Date>();
    for (const enrollmentId of enrollmentIds) {
      const at = await monthPaymentDueOf(tx, enrollmentId, {
        payments,
        earlyDays,
        ...(store === undefined ? {} : { store }),
      });
      if (at !== null) due.set(enrollmentId, at);
    }
    return due;
  };
}

/**
 * The home's instant, `early_join_lead_minutes` and `move_request_notice_hours`, read before the
 * transaction.
 */
export interface HomeClock {
  readonly now: Date;
  readonly joinLeadMinutes: number;
  /** R3 integration (004:T090): the move request's lapse before the earlier of its two times. */
  readonly moveNoticeHours: number;
  /** 004:T106: `assessment_not_held_answer_hours`, the answer's window after a claim. */
  readonly notHeldAnswerHours: NotHeldAnswerHours;
}

/**
 * A requested time's instant and zone, resolved by `packages/time` (R-TIME-2) as sessions' own
 * `requestedStartOf` resolves it; null for none.
 */
function requestedTimeOf(
  requested: {
    readonly localDate: string;
    readonly startTimeLocal: string;
    readonly timezone: string;
  } | null,
): PendingMoveRequest['requested'] {
  if (requested === null) return null;
  const { localDate, startTimeLocal, timezone } = requested;
  return {
    startsAt: new Date(
      resolveLocalDateTime({ localDate, localTime: startTimeLocal, timezone }).startsAt,
    ),
    timezone,
  };
}

/**
 * When the other party's move request stops waiting on an answer: sessions' own lapse (004:T090,
 * `moveRequestLapsesAt`), `move_request_notice_hours` before the earlier of the session's time and
 * the new time, the instant sessions refuses its answer `CANCELLATION_EXPIRED`.
 */
function moveAnswerBy(
  session: EnrollmentSessionRow,
  request: PendingMoveRequest,
  clock: HomeClock,
): Date {
  return moveRequestLapsesAt(
    session.startsAt,
    request.requested?.startsAt ?? null,
    clock.moveNoticeHours,
  );
}

/** A session still ahead: scheduled and not yet ended, `sessionProgress`'s own rule. */
const isAhead = (session: EnrollmentSessionRow, now: Date): boolean =>
  session.status === 'scheduled' && session.endsAt.getTime() > now.getTime();

/** The remedy statuses that wait on the student's pick (FR-MAKEUP: awaiting a choice or a proposal). */
const PICKED_BY_STUDENT: ReadonlySet<string> = new Set(['awaiting_choice', 'proposed']);

/** The rows that are a payment, shown first (FR-415). */
const PAYMENTS: ReadonlySet<StudentHomeRow['kind']> = new Set([
  'pay_month',
  'pay_offer',
  'pay_renewal',
]);

/** The programme states a month is paid in (R-507): running, or paused. */
const RUNNING: ReadonlySet<string> = new Set(['active', 'paused']);

/** A payment first, then the nearest deadline; ties by enrollment and kind, so the order is stable. */
function byPaymentThenDeadline(a: StudentHomeRow, b: StudentHomeRow): number {
  const paymentFirst = Number(PAYMENTS.has(b.kind)) - Number(PAYMENTS.has(a.kind));
  return (
    paymentFirst ||
    a.dueAt.localeCompare(b.dueAt) ||
    a.enrollmentId.localeCompare(b.enrollmentId) ||
    a.kind.localeCompare(b.kind)
  );
}

/**
 * The programme's payment row, if one waits: `offered` with its window open. A renewal by renewals'
 * own rule (`renewals.repository.ts`' `openProgramme`: no assessment, recitation); the rest after
 * the assessment otherwise.
 */
function paymentKindOf(
  programme: HomeProgrammeRow | undefined,
  row: ListedEnrollmentRow,
  now: Date,
): { kind: StudentHomeRow['kind']; dueAt: Date } | undefined {
  if (programme?.state !== 'offered' || programme.payByAt === null) return undefined;
  if (programme.payByAt.getTime() <= now.getTime()) return undefined;
  const renewal = programme.assessmentKind === 'none' && row.snapshotTrack === 'recitation';
  return { kind: renewal ? 'pay_renewal' : 'pay_offer', dueAt: programme.payByAt };
}

/** «مطلوب منك»: every row waiting on the student among `rows` (none paused), in FR-415's order. */
async function studentRequiredOf(
  tx: Transaction,
  store: EnrollmentListsStore,
  rows: readonly ListedEnrollmentRow[],
  context: ItemContext,
  clock: HomeClock,
  programmes: ReadonlyMap<string, HomeProgrammeRow>,
): Promise<StudentHomeRow[]> {
  const { now } = context;
  const enrollmentIds = rows.map(({ id }) => id);
  const sessionsOf = (row: ListedEnrollmentRow) => context.sessions.get(row.id) ?? [];
  const moved = rows.flatMap((row) => sessionsOf(row).filter(({ id }) => context.pending.has(id)));
  const owed = rows.flatMap((row) =>
    sessionsOf(row).filter(({ id }) => PICKED_BY_STUDENT.has(context.remedies.get(id) ?? '')),
  );
  const [timeRequests, requesters, choices] = await Promise.all([
    store.openTimeRequestsOf(tx, enrollmentIds, 'teacher'),
    store.pendingRequestsOf(
      tx,
      moved.map(({ id }) => id),
    ),
    store.remedyDeadlinesOf(
      tx,
      owed.map(({ id }) => id),
    ),
  ]);
  // R3 integration (Q-D1 (a)): the month to pay by hand, of the programmes that run, in this read.
  const months = await store.monthPaymentsOf(
    tx,
    enrollmentIds.filter((id) => RUNNING.has(programmes.get(id)?.state ?? '')),
  );
  const listed = (session: EnrollmentSessionRow) =>
    listedSessionOf(
      session,
      context.pending,
      context.remedies,
      context.postponements,
      context.agreed,
    );
  const rowOf = (
    row: ListedEnrollmentRow,
    kind: StudentHomeRow['kind'],
    dueAt: Date,
    session?: EnrollmentSessionRow,
  ): StudentHomeRow[] =>
    dueAt.getTime() <= now.getTime()
      ? []
      : [
          {
            kind,
            enrollmentId: row.id,
            teacher: {
              teacherId: row.teacherUserId,
              ...partyNameOf(context.names, row.teacherUserId),
            },
            summary: termsOf(row, context.subjects, context.riwayas),
            ...(session === undefined ? {} : { session: listed(session) }),
            dueAt: dueAt.toISOString(),
          },
        ];
  const byId = new Map(rows.map((row) => [row.id, row]));
  return rows
    .flatMap((row) => {
      const payment = paymentKindOf(programmes.get(row.id), row, now);
      const month = months.get(row.id);
      return [
        ...(month === undefined ? [] : rowOf(row, 'pay_month', month)),
        ...(payment === undefined ? [] : rowOf(row, payment.kind, payment.dueAt)),
        // The teacher's move request, until it lapses (004:T090); the student's own waits on the
        // teacher, not on them.
        ...sessionsOf(row).flatMap((session) => {
          const request = requesters.get(session.id);
          return request?.requestedByUserId === row.teacherUserId
            ? rowOf(row, 'answer_move', moveAnswerBy(session, request, clock), session)
            : [];
        }),
        ...sessionsOf(row).flatMap((session) => {
          const closes = choices.get(session.id);
          return closes === undefined ? [] : rowOf(row, 'pick_makeup', closes, session);
        }),
      ];
    })
    .concat(
      timeRequests.flatMap(({ enrollmentId, answerDueAt }) => {
        const row = byId.get(enrollmentId);
        return row === undefined ? [] : rowOf(row, 'answer_time_change', answerDueAt);
      }),
    )
    .sort(byPaymentThenDeadline);
}

/** 005:T047 (decision 11): the ijazah waiting for the student's name, whatever became of its enrollment. */
async function certificateNameWantedOf(
  tx: Transaction,
  store: EnrollmentListsStore,
  studentUserId: string,
): Promise<Pick<EnrollmentsHomeOutput, 'certificateNameWanted'>> {
  const waiting = await store.awaitingNameOf(tx, studentUserId);
  if (waiting === null) return {};
  const { enrollmentId, teacherUserId: teacherId } = waiting;
  const named = await store.namesOf(tx, [teacherId]);
  const unnamed = await store.otherGenderAmong(tx, studentUserId, [teacherId]);
  const names = new Map([...named].map(([id, name]) => [id, unnamed.has(id) ? null : name]));
  return {
    certificateNameWanted: {
      enrollmentId,
      teacher: { teacherId, ...partyNameOf(names, teacherId) },
    },
  };
}

/** A «did not happen» claim the other party may still agree to, until `answerBy`. */
interface AnswerableClaim {
  readonly row: ListedEnrollmentRow;
  readonly session: EnrollmentSessionRow;
  readonly answerBy: string;
}

/**
 * 004:T106 (decision 7; M7; review 3, L2-1 and L2-3): of `rows` (none paused), the claims `by` made
 * that the other party may still agree to at `clock.now`, by sessions' own rule (`waitingClaimOf`),
 * the one whose answer closes first at the head. The offer's window is the sweep's `offer_closes_at`
 * (006:T079), none while its time is open; a
 * claim on a `student_no_show` holds the outcome, so no window runs beside it. One whose session
 * moved since (disputed, corrected) is none: its agreement is refused.
 */
async function claimsAnswerableOf(
  tx: Transaction,
  store: EnrollmentListsStore,
  rows: readonly ListedEnrollmentRow[],
  context: ItemContext,
  clock: HomeClock,
  programmes: ReadonlyMap<string, HomeProgrammeRow>,
  by: AssessmentParty,
): Promise<AnswerableClaim[]> {
  const claims = await store.claimsWaitingOf(
    tx,
    rows.map(({ id }) => id),
    by,
  );
  return claims
    .flatMap(({ enrollmentId, claim }) => {
      const row = rows.find(({ id }) => id === enrollmentId);
      const programme = programmes.get(enrollmentId);
      const session = (context.sessions.get(enrollmentId) ?? []).find(
        ({ id }) => id === claim.sessionId,
      );
      if (row === undefined || programme === undefined || session === undefined) return [];
      if (session.status !== 'done' && session.status !== 'student_no_show') return [];
      const waiting = waitingClaimOf(claim, claim.sessionId, clock.now, clock.notHeldAnswerHours, {
        state: programme.state,
        offerWindowClosesAt: session.status === 'done' ? programme.offerClosesAt : null,
      });
      return waiting?.by === by ? [{ row, session, answerBy: waiting.answerBy }] : [];
    })
    .sort(
      (a, b) => a.answerBy.localeCompare(b.answerBy) || a.session.id.localeCompare(b.session.id),
    );
}

/**
 * 004:T106: the teacher's claim waiting on the student, the one whose answer closes first. A field
 * of its own, as T047's: an installed app stops at a row kind it does not know.
 */
function assessmentClaimWaitingOf(
  first: AnswerableClaim | undefined,
  context: ItemContext,
): Pick<EnrollmentsHomeOutput, 'assessmentClaimWaiting'> {
  if (first === undefined) return {};
  const { row, session, answerBy } = first;
  return {
    assessmentClaimWaiting: {
      enrollmentId: row.id,
      sessionId: session.id,
      startsAt: session.startsAt.toISOString(),
      teacher: { teacherId: row.teacherUserId, ...partyNameOf(context.names, row.teacherUserId) },
      answerBy,
    },
  };
}

/**
 * 002:T233 (diff A G10; the owner's yes, round 2, 1): of `rows` (none paused), the programme waiting
 * on the teacher's offer, by the teacher's home's own rule (`awaitedOfferOf`); the one due first,
 * ties by enrollment. A field of its own, as T047's.
 */
function awaitingOfferOf(
  rows: readonly ListedEnrollmentRow[],
  programmes: ReadonlyMap<string, HomeProgrammeRow>,
  context: ItemContext,
  now: Date,
): Pick<EnrollmentsHomeOutput, 'awaitingOffer'> {
  const [first] = rows
    .flatMap((row) => {
      const offer = awaitedOfferOf(programmes.get(row.id), context.sessions.get(row.id) ?? [], now);
      return offer === undefined ? [] : [{ row, ...offer }];
    })
    .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime() || a.row.id.localeCompare(b.row.id));
  if (first === undefined) return {};
  const { row, dueAt, closesAt, reportedAt } = first;
  return {
    awaitingOffer: {
      enrollmentId: row.id,
      teacher: { teacherId: row.teacherUserId, ...partyNameOf(context.names, row.teacherUserId) },
      offerDueAt: dueAt.toISOString(),
      // 006:T079 (SRS DEC-183): the offer's limit where one is set, and the student's own report.
      ...(closesAt === null ? {} : { offerClosesAt: closesAt.toISOString() }),
      ...(reportedAt === null ? {} : { reportedAt: reportedAt.toISOString() }),
    },
  };
}

/** `enrollments.home`: the student's home over their own active enrollments (FR-390, FR-415, FR-416). */
export async function studentHomeOf(
  tx: Transaction,
  store: EnrollmentListsStore,
  studentUserId: string,
  clock: HomeClock,
  windowDays: WindowDays,
): Promise<EnrollmentsHomeOutput> {
  const rows = await store.activeOfStudent(tx, studentUserId);
  const wanted = await certificateNameWantedOf(tx, store, studentUserId);
  if (rows.length === 0) return { enrolled: false, ...wanted, required: [], upcoming: [] };
  const context = await contextOf(tx, store, rows, ofTeacher, clock.now, windowDays);
  // 004:T074: a paused enrollment shows nothing (this file's head, «PAUSED»).
  const live = rows.filter(({ id }) => !context.paused.has(id));
  const sessionOf = (
    row: ListedEnrollmentRow,
    session: EnrollmentSessionRow,
  ): StudentHomeSession => ({
    ...listedSessionOf(
      session,
      context.pending,
      context.remedies,
      context.postponements,
      context.agreed,
    ),
    enrollmentId: row.id,
    teacher: { teacherId: row.teacherUserId, ...partyNameOf(context.names, row.teacherUserId) },
    summary: termsOf(row, context.subjects, context.riwayas),
  });
  const ahead = live
    .flatMap((row) =>
      (context.sessions.get(row.id) ?? [])
        .filter((session) => isAhead(session, clock.now))
        .map((session) => ({ row, session })),
    )
    .sort(
      (a, b) =>
        a.session.startsAt.getTime() - b.session.startsAt.getTime() ||
        a.session.id.localeCompare(b.session.id),
    );
  const [first, ...rest] = ahead;
  // 002:T233: the programmes read once, for «مطلوب منك»'s payments and the offer awaited.
  const programmes = await store.homeProgrammesOf(
    tx,
    live.map(({ id }) => id),
  );
  const required = await studentRequiredOf(tx, store, live, context, clock, programmes);
  const [claim] = await claimsAnswerableOf(tx, store, live, context, clock, programmes, 'teacher');
  return {
    enrolled: true,
    ...wanted,
    ...assessmentClaimWaitingOf(claim, context),
    ...awaitingOfferOf(live, programmes, context, clock.now),
    required,
    ...(first === undefined
      ? {}
      : {
          hero: {
            ...sessionOf(first.row, first.session),
            placed: placedOf(context, first.row.id),
            join: {
              opensAt: new Date(
                addMinutes(first.session.startsAt, -clock.joinLeadMinutes),
              ).toISOString(),
              closesAt: first.session.endsAt.toISOString(),
            },
          },
        }),
    upcoming: rest.slice(0, HOME_NEXT_SESSIONS).map(({ row, session }) => sessionOf(row, session)),
  };
}

// ---------------------------------------------------------------------------------------------
// 003:T139 (SRS DEC-134; FR-391, FR-415 as amended and new; the notes items 16, 17, 50ح, 55): the
// teacher's «اليوم», the day (`teacherTodayOf`) beside the students' tab's reads (`contextOf` over
// `activeOfTeacher`), so the rows and the next sessions agree with the lists. Nothing of a paused
// enrollment (004:T074's rule, this file's head).

/** 006:T079 (SRS DEC-183): an offer that waits and may still be sent. */
interface AwaitedOffer {
  /** After it the offer is late. */
  readonly dueAt: Date;
  /** After it none is accepted; null while its time is open. */
  readonly closesAt: Date | null;
  readonly reportedAt: Date | null;
}

/**
 * The offer to write, if one waits: the assessment held (its session, or a make-up of it, consumed, or
 * both parties absent from the two, as sessions' `assessmentOutcomeOf` counts it; none asked of a
 * programme with no assessment) and the offer's time not closed. 006:T079: late, it
 * waits still; an assessment that ended with nothing to offer on is the administration's, not here.
 */
function awaitedOfferOf(
  programme: HomeProgrammeRow | undefined,
  sessions: readonly EnrollmentSessionRow[],
  now: Date,
): AwaitedOffer | undefined {
  if (programme?.state !== 'awaiting_offer' || programme.offerDueAt === null) return undefined;
  // While the offer is awaited the sessions are the assessment and its make-ups alone.
  const held =
    programme.assessmentKind === 'none' ||
    sessions.some(({ status }) => status === 'done' || status === 'student_no_show') ||
    sessions.filter(({ status }) => status === 'both_no_show').length > 1;
  const { offerDueAt: dueAt, offerClosesAt: closesAt, offerReportedAt: reportedAt } = programme;
  if (!held || (closesAt !== null && closesAt.getTime() <= now.getTime())) return undefined;
  return { dueAt, closesAt, reportedAt };
}

/** The nearest deadline first; ties by enrollment and kind, so the order is stable. */
function byDeadline(a: TeacherHomeRow, b: TeacherHomeRow): number {
  return (
    a.dueAt.localeCompare(b.dueAt) ||
    a.enrollmentId.localeCompare(b.enrollmentId) ||
    a.kind.localeCompare(b.kind)
  );
}

/** A session as every list answers it, from `context`'s reads. */
function listedIn(context: ItemContext): (session: EnrollmentSessionRow) => ListedSession {
  return (session) =>
    listedSessionOf(
      session,
      context.pending,
      context.remedies,
      context.postponements,
      context.agreed,
    );
}

/** A session of `row` as the teacher's day answers it: with the enrollment, the student, the package. */
function teacherSessionOf(
  row: ListedEnrollmentRow,
  session: EnrollmentSessionRow,
  context: ItemContext,
): TeacherTodaySession {
  return {
    ...listedIn(context)(session),
    enrollmentId: row.id,
    student: studentOf(context.names, row.studentUserId),
    summary: termsOf(row, context.subjects, context.riwayas),
  };
}

/**
 * What a session's place of its enrollment is counted from (003:T140; 002:T243): each session's
 * start, its status, and whether it counts (`sessionConsumed`), from `context`'s one read.
 */
function placedOf(context: ItemContext, enrollmentId: string): HomePlacedSession[] {
  return (context.sessions.get(enrollmentId) ?? []).map((one) => ({
    startsAt: one.startsAt.toISOString(),
    status: one.status,
    counts: sessionConsumed(one),
  }));
}

/** `session` with its `placed`; as it is when its enrollment is not of the active ones read. */
function withPlaced(context: ItemContext, session: TeacherTodaySession): TeacherTodaySession {
  return context.sessions.has(session.enrollmentId)
    ? { ...session, placed: placedOf(context, session.enrollmentId) }
    : session;
}

/** «مطلوب منك»: every row waiting on the teacher among `rows` (none paused), the nearest deadline first. */
async function teacherRequiredOf(
  tx: Transaction,
  store: EnrollmentListsStore,
  rows: readonly ListedEnrollmentRow[],
  context: ItemContext,
  clock: HomeClock,
  programmes: ReadonlyMap<string, HomeProgrammeRow>,
): Promise<TeacherHomeRow[]> {
  const { now } = context;
  const enrollmentIds = rows.map(({ id }) => id);
  const sessionsOf = (row: ListedEnrollmentRow) => context.sessions.get(row.id) ?? [];
  const listedOf = listedIn(context);
  const moved = rows.flatMap((row) => sessionsOf(row).filter(({ id }) => context.pending.has(id)));
  const [timeRequests, requesters] = await Promise.all([
    store.openTimeRequestsOf(tx, enrollmentIds, 'student'),
    store.pendingRequestsOf(
      tx,
      moved.map(({ id }) => id),
    ),
  ]);
  const rowOf = (
    row: ListedEnrollmentRow,
    kind: TeacherHomeRow['kind'],
    dueAt: Date,
    session?: EnrollmentSessionRow,
    requested?: PendingMoveRequest['requested'],
  ): TeacherHomeRow[] => {
    if (dueAt.getTime() <= now.getTime()) return [];
    return [
      {
        kind,
        enrollmentId: row.id,
        student: studentOf(context.names, row.studentUserId),
        summary: termsOf(row, context.subjects, context.riwayas),
        ...(session === undefined ? {} : { session: listedOf(session) }),
        // 004:T090: the move request's new time, once the student chose one.
        ...(requested === undefined || requested === null
          ? {}
          : {
              requested: {
                startsAt: requested.startsAt.toISOString(),
                timezone: requested.timezone,
              },
            }),
        dueAt: dueAt.toISOString(),
      },
    ];
  };
  // 006:T079 (SRS DEC-183): by the offer's limit where one is set; else it stays, late or not.
  const offerRowOf = (
    row: ListedEnrollmentRow,
    { dueAt, closesAt }: AwaitedOffer,
  ): TeacherHomeRow => ({
    kind: 'write_offer',
    enrollmentId: row.id,
    student: studentOf(context.names, row.studentUserId),
    summary: termsOf(row, context.subjects, context.riwayas),
    dueAt: (closesAt ?? dueAt).toISOString(),
    ...(closesAt === null ? { openEnded: true as const } : {}),
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return rows
    .flatMap((row) => {
      const offer = awaitedOfferOf(programmes.get(row.id), sessionsOf(row), now);
      return [
        ...(offer === undefined ? [] : [offerRowOf(row, offer)]),
        // The student's move request with its new time, until it lapses (004:T090); the teacher's
        // own waits on the student, not on them.
        ...sessionsOf(row).flatMap((session) => {
          const request = requesters.get(session.id);
          return request?.requestedByUserId === row.studentUserId
            ? rowOf(
                row,
                'answer_move',
                moveAnswerBy(session, request, clock),
                session,
                request.requested,
              )
            : [];
        }),
      ];
    })
    .concat(
      timeRequests.flatMap(({ enrollmentId, answerDueAt }) => {
        const row = byId.get(enrollmentId);
        return row === undefined ? [] : rowOf(row, 'answer_time_change', answerDueAt);
      }),
    )
    .sort(byDeadline);
}

/**
 * `teacher.today`: the day, «مطلوب منك», the hero (the session of the day under way or the nearest,
 * with its join period from `early_join_lead_minutes`), or with none left today the next session of
 * all the teacher's enrollments; then exactly the `TODAY_NEXT_SESSIONS` after it, today's or later
 * days', on every day (FR-391, FR-415; SRS DEC-185, 002:T282).
 */
export async function teacherHomeOf(
  tx: Transaction,
  store: EnrollmentListsStore,
  teacherUserId: string,
  clock: HomeClock,
  windowDays: WindowDays,
): Promise<TeacherTodayOutput> {
  const { now } = clock;
  const [day, rows] = await Promise.all([
    teacherTodayOf(tx, store, teacherUserId, now, windowDays),
    store.activeOfTeacher(tx, teacherUserId),
  ]);
  const context = await contextOf(tx, store, rows, ofStudent, now, windowDays);
  const live = rows.filter(({ id }) => !context.paused.has(id));
  const programmes = await store.homeProgrammesOf(
    tx,
    live.map(({ id }) => id),
  );
  const required = await teacherRequiredOf(tx, store, live, context, clock, programmes);
  // Review 3, L2-1: a field of its own, as the student's `assessmentClaimWaiting`.
  const claims = await claimsAnswerableOf(tx, store, live, context, clock, programmes, 'student');
  const waiting: Pick<TeacherTodayOutput, 'assessmentClaimsWaiting'> =
    claims.length === 0
      ? {}
      : {
          assessmentClaimsWaiting: claims.map(({ row, session, answerBy }) => ({
            enrollmentId: row.id,
            sessionId: session.id,
            startsAt: session.startsAt.toISOString(),
            student: studentOf(context.names, row.studentUserId),
            answerBy,
          })),
        };
  const sessions = day.sessions.map((session) => withPlaced(context, session));
  const ahead = live
    .flatMap((row) =>
      (context.sessions.get(row.id) ?? [])
        .filter((session) => isAhead(session, now))
        .map((session) => ({ row, session })),
    )
    .sort(
      (a, b) =>
        a.session.startsAt.getTime() - b.session.startsAt.getTime() ||
        a.session.id.localeCompare(b.session.id),
    )
    .map(({ row, session }) => teacherSessionOf(row, session, context));
  const opensAtOf = ({ startsAt }: { readonly startsAt: string }) =>
    new Date(addMinutes(new Date(startsAt), -clock.joinLeadMinutes));
  // PR #186's third review, m1: one whose room is open now comes first whatever its day, so a lesson
  // that runs over midnight, or opens just before it, keeps its way in.
  const open = ahead.find((session) => opensAtOf(session).getTime() <= now.getTime());
  const hero =
    open === undefined
      ? sessions.find(
          ({ status, endsAt }) => status === 'scheduled' && Date.parse(endsAt) > now.getTime(),
        )
      : withPlaced(context, open);
  if (hero !== undefined) {
    const opensAt = opensAtOf(hero);
    return {
      ...day,
      sessions,
      required,
      ...waiting,
      hero: { ...hero, join: { opensAt: opensAt.toISOString(), closesAt: hero.endsAt } },
      upcoming: ahead
        .filter(({ sessionId }) => sessionId !== hero.sessionId)
        .slice(0, TODAY_NEXT_SESSIONS),
    };
  }
  const [next, ...rest] = ahead;
  return {
    ...day,
    sessions,
    required,
    ...waiting,
    ...(next === undefined ? {} : { next: withPlaced(context, next) }),
    upcoming: rest.slice(0, TODAY_NEXT_SESSIONS),
  };
}

/**
 * 002:T217: every setting a home may read, read before its transaction (`prefetchedSettings`), so a
 * home never waits for a second connection while it holds one. A function, the modules' entries
 * importing in a ring.
 */
const homeSettingKeys = (): readonly string[] => [
  EARLY_JOIN_LEAD_SETTING,
  MOVE_REQUEST_NOTICE_SETTING,
  PROGRAMME_RENEW_EARLY_DAYS_SETTING,
  PROGRAMME_PAY_REMINDER_HOURS_SETTING,
  ENROLLMENT_RESTORE_WINDOW_SETTING,
  BAN_RESTORE_WINDOW_SETTING,
  // 004:T106: the answer's window of a claim waiting on the student.
  NOT_HELD_ANSWER_SETTING,
  // 002:T247: and the hours before the new time it asks for.
  NOT_HELD_ANSWER_LEAD_SETTING,
];

/** The lists' services over the process's client: each call one read transaction (this file's head). */
export interface EnrollmentListServices {
  /** 003:T137: `enrollments.home`, the student's home (FR-390, FR-415, FR-416). */
  home(studentUserId: string): Promise<EnrollmentsHomeOutput>;
  /**
   * 006:T052: `gender` is the session's, the router's to give; with none, no item answers
   * `bookAgainOpen` (this file's head, «BOOKING AGAIN»).
   */
  enrollments(
    studentUserId: string,
    input: EnrollmentsListInput,
    gender?: RequesterGender,
  ): Promise<EnrollmentsListOutput>;
  enrollment(studentUserId: string, input: EnrollmentsGetInput): Promise<EnrollmentsGetOutput>;
  students(
    teacherUserId: string,
    input: TeacherStudentsListInput,
  ): Promise<TeacherStudentsListOutput>;
  student(teacherUserId: string, input: TeacherStudentsGetInput): Promise<TeacherStudentsGetOutput>;
  today(teacherUserId: string): Promise<TeacherTodayOutput>;
}

/**
 * The lists' services; the page size is read before the transaction, the read's instant on it: the
 * database's clock (`clockTimestamp`), as `sessions.get` and every decision path read it, so around
 * a session's start no list shows a request pending that every path refuses `CANCELLATION_EXPIRED`
 * (the follow-up under 004:T021, PR #131's review, round 2). The same instant feeds
 * `sessionProgress`.
 */
export function createEnrollmentListServices({
  database,
  settings,
  ijazahRequests,
  programmeReads,
  clock = clockTimestamp,
  store: entries = enrollmentListsStore,
}: {
  readonly database: Database;
  readonly settings: SettingsReader;
  /** 005:T006: certification's latest requests, bound by `main.ts` (the note under T006, Q4 (a)). */
  readonly ijazahRequests: EnrollmentIjazahRequests;
  /** The read's instant on its transaction; the database's clock unless a spec sets one. */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  /** 006:T019: a spec may stand in the programmes' markers; booking's rows otherwise. */
  readonly store?: Omit<EnrollmentListsStore, JoinedEntries> &
    Partial<Pick<EnrollmentListsStore, 'programmesOf' | 'monthPaymentsOf'>>;
  /**
   * R3 integration (003:T137, Q-D1 (a)): `programme.get`'s payments reads, which `main.ts` hands
   * booking, for the home's month to pay; none read where unbound.
   */
  readonly programmeReads?: ProgrammeReadPayments;
}): EnrollmentListServices {
  const transactions = transactionsOver(database);
  const storeOver = (reader: SettingsReader): EnrollmentListsStore => ({
    ...entries,
    ijazahRequestsOf: (tx, enrollmentIds) => ijazahRequests.of(tx, enrollmentIds),
    awaitingNameOf: (tx, studentUserId) => ijazahRequests.awaitingName(tx, studentUserId),
    programmesOf: entries.programmesOf ?? programmeMarkersOver(programmesAmong, reader),
    monthPaymentsOf: entries.monthPaymentsOf ?? monthPaymentsOver(programmeReads, reader),
  });
  const store = storeOver(settings);
  const pageSize = () => settings.read(LIST_PAGE_SIZE_SETTING, positiveWhole);
  // 002:T217: a home's settings, all read before its transaction; its store and its windows read them
  // from memory. 003:T137, T139: the join period's lead, `sessions.get`'s setting; R3 integration
  // (004:T090): the move request's lapse, sessions' setting.
  const homeSettings = async () => {
    const reader = await prefetchedSettings(settings, homeSettingKeys());
    return {
      store: storeOver(reader),
      windowDays: windowDaysOf(reader),
      joinLeadMinutes: await reader.read(EARLY_JOIN_LEAD_SETTING, wholeMinutes),
      moveNoticeHours: await reader.read(MOVE_REQUEST_NOTICE_SETTING, wholeHours),
      notHeldAnswerHours: await readAnswerHours(reader),
    };
  };
  // 004:T074: the two restore windows, each read when a held closing needs it (R-MONEY-12).
  const windowDays = windowDaysOf(settings);
  return {
    home: async (studentUserId) => {
      const { joinLeadMinutes, moveNoticeHours, notHeldAnswerHours, ...read } =
        await homeSettings();
      return transactions.run(async (tx) =>
        studentHomeOf(
          tx,
          read.store,
          studentUserId,
          { now: await clock(tx), joinLeadMinutes, moveNoticeHours, notHeldAnswerHours },
          read.windowDays,
        ),
      );
    },
    enrollments: async (studentUserId, input, gender) => {
      const size = await pageSize();
      const bookAgainOpenOf: BookAgainOpenOf | undefined =
        gender === undefined
          ? undefined
          : (tx, pairs) =>
              bookAgainOpenAmong(tx, { userId: studentUserId, gender }, pairs, settings);
      return transactions.run(async (tx) =>
        studentEnrollmentsOf(
          tx,
          store,
          studentUserId,
          input,
          { now: await clock(tx), pageSize: size },
          windowDays,
          bookAgainOpenOf,
        ),
      );
    },
    enrollment: (studentUserId, input) =>
      transactions.run(async (tx) =>
        studentEnrollmentOf(tx, store, studentUserId, input, await clock(tx), windowDays),
      ),
    students: async (teacherUserId, input) => {
      const size = await pageSize();
      return transactions.run(async (tx) =>
        teacherStudentsOf(
          tx,
          store,
          teacherUserId,
          input,
          { now: await clock(tx), pageSize: size },
          windowDays,
        ),
      );
    },
    student: (teacherUserId, input) =>
      transactions.run(async (tx) =>
        teacherStudentOf(tx, store, teacherUserId, input, await clock(tx), windowDays),
      ),
    // 003:T139: the day with «مطلوب منك», the hero and the next sessions; the lead read first.
    today: async (teacherUserId) => {
      const { joinLeadMinutes, moveNoticeHours, notHeldAnswerHours, ...read } =
        await homeSettings();
      return transactions.run(async (tx) =>
        teacherHomeOf(
          tx,
          read.store,
          teacherUserId,
          { now: await clock(tx), joinLeadMinutes, moveNoticeHours, notHeldAnswerHours },
          read.windowDays,
        ),
      );
    },
  };
}
