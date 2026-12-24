// PUBLIC ENTRY of the moderation module (T017). Other modules import this file and nothing below it (R-API-3).
// 005:T011: the reports services' type, for `ModerationServices` and `AdminReports` (at the end).
import type { UserReports } from './user-report.service.js';
// 005:T013: the gender flags' services' type, for `ModerationServices.genderFlags` (at the end).
import type { GenderFlags } from './gender-flag.service.js';
// 005:T034: the report chat's read, for `AdminReports` (at the end).
import type { ReportChatReads } from './report-chat.service.js';

/**
 * The system's compensation case on an enrollment (T035, FR-362, FR-375, FR-DISPUTE-5): opened, or
 * joined while one of the same reason is open, on the caller's transaction, after the enrollment's
 * row lock (T005). The reason is one of `COMPENSATION_REASONS`.
 */
export {
  COMPENSATION_REASONS,
  COVERING_REASONS,
  type CompensationCase,
  type CompensationReason,
  openCompensationCase,
} from './compensation-case.service.js';

/**
 * An enrollment's compensation cases as the covering rule reads them (T082, `jobs/case-cover.ts`):
 * whether one is open, the latest opening and the latest closing, the database's instants.
 * `caseInstantsOf` for one enrollment, read by the confirm job under the enrollment's lock (T039);
 * `caseInstantsAmong` for some, read with no lock by the `expire-pending-payments` sweep (T040).
 */
export {
  type CaseInstants,
  caseInstantsAmong,
  caseInstantsOf,
} from './compensation-case.repository.js';

/**
 * T004 of specs/004-sessions (FR-487, R-327): of some enrollments, those with an open `disputes`
 * row of any kind, for booking's `heldFileOwnersAmong`; no lock.
 */
export { enrollmentsWithOpenMatterAmong } from './open-matters.repository.js';

/**
 * T015 of specs/004-sessions (FR-449, FR-486; the owner's decision of 2026-11-08 on lane D's
 * questions, Q1): the enrollment's open compensation case of a reason, or null, with no lock;
 * sessions' completion asks whether a `student_suspended` case is open, under the enrollment's lock.
 */
export { openCaseOf } from './compensation-case.repository.js';

/**
 * T026 of specs/004-sessions (FR-473, FR-474, R-308): a participant's dispute of a session, opened on
 * the caller's transaction after the raiser's, the enrollment's and the session's locks, at most one
 * open per session by rule 46 (null when one is); and each session's latest session dispute, for
 * the parties' screens (`sessions.get`'s `dispute`), with no lock.
 */
export { openSessionDispute } from './session-dispute.service.js';
export {
  latestSessionDisputesOf,
  type NewSessionDispute,
  type SessionDisputeState,
} from './session-dispute.repository.js';

/**
 * T024 of specs/004-sessions (FR-479, FR-439, FR-454): the sessions monitor's two reads of
 * `disputes`, with no lock: an enrollment's compensation cases, newest first, with their openings
 * (the restore window counts from one), and of some sessions those ever disputed.
 */
export {
  compensationCasesOf,
  type EnrollmentCase,
  sessionsEverDisputedAmong,
} from './compensation-case.repository.js';

/**
 * T035 of specs/004-sessions (FR-422, FR-478; research R-312): an administrator's closing of a case
 * (`closeCase`: the enrollment's lock, then one conditional update writing the closing and
 * `resolved_at` by the database's clock), and the queue's reads of `disputes` for sessions'
 * `cases.*`, with no lock.
 */
export { type CaseClosing, closeCase } from './compensation-case.service.js';
export {
  type CaseQueuePage,
  caseQueuePage,
  type CaseQueuePosition,
  type CaseQueueQuery,
  type CaseQueueRow,
  type CaseRecord,
  caseRecordOf,
  latestCaseOf,
  type SuspensionCase,
  suspensionCasesCoveredBy,
} from './compensation-case.repository.js';
/**
 * T034 of specs/004-sessions (FR-474 to FR-476, FR-422; research R-308): the administrator's
 * disputes queue's reads of session disputes, with no lock; the dispute's row lock, last in the one
 * order; and the ruling, moderation's row only (`resolveSessionDispute`, one conditional update
 * `WHERE status = 'open'`), which sessions' resolution calls on its transaction.
 */
export { resolveSessionDispute } from './session-dispute.service.js';
export {
  lockDispute,
  type SessionDisputeResolution,
  type SessionDisputeRow,
  type SessionDisputeRuling,
  sessionDisputeOf,
  sessionDisputesPage,
} from './session-dispute.repository.js';
/**
 * T059 of specs/004-sessions (FR-472, FR-439): a session's session disputes, oldest first, with no
 * lock, which a ruling's revision and an outcome's correction read under the session's lock.
 */
export { sessionDisputesOfSession } from './session-dispute.repository.js';
/**
 * T060 of specs/004-sessions (FR-452; research R-322, «The complaint»): a student's complaint of the
 * teacher's absence, opened on the caller's transaction after the student's and the enrollment's
 * locks, at most one open per enrollment by rule 46 (null when one is); and the enrollment's open
 * complaint, with no lock, for `enrollments.get`'s `complaintOpen` and the raising's refusal.
 */
export { openAbsenceComplaint } from './absence-complaint.service.js';
export { openComplaintOf } from './absence-complaint.repository.js';
/**
 * R3 004:T095 (SRS DEC-146; the owner's Q-E1 (a)): each enrollment's latest decided complaint, with
 * the administrator's note, for the two parties' screens; batched, no lock.
 */
export { type DecidedComplaint, decidedComplaintsOf } from './absence-complaint.repository.js';
/**
 * T070 A1 of specs/004-sessions (the owner's approval of 2026-11-13; the first follow-up under T070,
 * the speed): many enrollments' compensation cases in one statement, each as `compensationCasesOf`
 * answers it, with no lock, for booking's slot hold (`slotUses`).
 */
export { compensationCasesAmong } from './compensation-case.repository.js';
/** 006:T081 (SRS DEC-198): the times an enrollment's suspension cases stood open, for its time to pay. */
export { type SuspensionSpan, suspensionSpansOf } from './compensation-case.repository.js';

// ---------------------------------------------------------------------------------------------
// 005:T011 (FR-611, FR-612; research R-408; the note under T011): the `Pairings` port moderation
// reads sessions' and booking's parties through, bound by `main.ts` (moderation imports neither).
export type { Pairings, PairingParty } from './pairings.port.js';
// The report service and its store (`user-report.service.ts`, `user-report.repository.ts`).
export {
  createUserReports,
  type ReportAsked,
  type ReportCaller,
  type ReportDetail,
  type ReportItem,
  type ReportsLog,
  type ReportsPage,
  type UserReports,
  type UserReportsDependencies,
  type UserReportStore,
  userReportStore,
} from './user-report.service.js';
/**
 * What the surfaces call (the integration binds them): `AppServices.moderation.reports` for the user
 * surface's `reports.create`, `AdminSurfaceServices.reports` for the administrator's queue; both are
 * one `createUserReports` built by `main.ts` over the `Pairings` it binds.
 */
export interface ModerationServices {
  readonly reports: Pick<UserReports, 'create'>;
  // 005:T013: the user's `genderFlags.raise`, one `createGenderFlags` built by `main.ts` (below).
  readonly genderFlags: Pick<GenderFlags, 'raise'>;
}
/** 005:T034: and `reports.chat`, `createReportChat` built by `main.ts` over the `ReportChat` it binds. */
export type AdminReports = Pick<UserReports, 'list' | 'get' | 'resolve'> & ReportChatReads;
export { reportsRouter, USER_REPORT_RATE_LIMIT } from './reports.router.js';
export { reportsAdminRouter } from './reports-admin.router.js';

// 005:T031 of specs/005-certification (FR-630; R-414; the note under T031, Q-D1 (a)): the open
// compensation cases among some enrollments, which `main.ts` composes with booking's teacher
// enrollment ids into identity's `OpenCases` port (an administrator's deletion of a teacher).
export { openCompensationCasesAmong } from './compensation-case.repository.js';

// ---------------------------------------------------------------------------------------------
// 005:T012 (FR-492, SRS FR-SESS-13; the note under T012, Q-R1 (a)): of some enrollments, those with
// an open `user_reports` row, read through its `enrollment_id`, with no lock; the chat purge reads it
// beside `enrollmentsWithOpenMatterAmong`, booking's held files do not (FR-AUTH-14).
export { enrollmentsWithOpenReportAmong } from './open-matters.repository.js';

// ---------------------------------------------------------------------------------------------
// 005:T013 (FR-613, FR-614, FR-615; SRS FR-GENDER-3, FR-GENDER-4; research R-409; the note under
// T013, Q-G1 (a)): gender flags. Moderation holds the `gender_flags` rows; the user's
// `genderFlags.raise` is this module's router, and the administrator's six procedures are the admin
// module's router, over `AdminGenderFlags` and the decisions it composes (R-409). One
// `createGenderFlags` is built by `main.ts` over the `Pairings` it binds (`paired`) and handed to
// both surfaces, as the reports' service is.
export {
  type AdministratorFlagAsked,
  createGenderFlags,
  type FlagAsked,
  type FlagCaller,
  type GenderFlagDetail,
  type GenderFlagItem,
  type GenderFlags,
  type GenderFlagsDependencies,
  type GenderFlagsLog,
  type GenderFlagsPage,
  type GenderFlagStore,
  genderFlagRefusal,
  genderFlagStore,
} from './gender-flag.service.js';
export type {
  GenderFlagOutcome,
  GenderFlagResolution,
  GenderFlagRow,
  GenderFlagStatus,
} from './gender-flag.repository.js';
/** The administrator's half of the flags' service, which the admin module composes (Q-G1 (a)). */
export type AdminGenderFlags = Pick<
  GenderFlags,
  'raiseByAdministrator' | 'list' | 'detail' | 'dismiss'
>;
export { GENDER_FLAG_RATE_LIMIT, genderFlagsRouter } from './gender-flags.router.js';

// ---------------------------------------------------------------------------------------------
// 005:T034 (R1a; SRS FR-SESS-13 as amended, DEC-100; the note under T034): an administrator reads an
// enrollment's chat under an open session or chat report (`reports.chat`), through the `ReportChat`
// port `main.ts` binds to chat's `createDisputeChat()`, so moderation imports no chat.
// 004:T088: and opens one message's file (`reports.chatFileLink`), through the same port.
export type {
  ReportChat,
  ReportChatFileLink,
  ReportChatMessage,
  ReportChatPage,
} from './report-chat.port.js';
export {
  type ReportChatAsked,
  type ReportChatDependencies,
  type ReportChatReads,
  type ReportChatStore,
  createReportChat,
  reportChatStore,
} from './report-chat.service.js';

// 004:T102: the admin home's counts of this module's queues, read on the home's transaction.
export { readCaseQueue } from './compensation-case.repository.js';
export { readGenderFlagQueue } from './gender-flag.repository.js';
export { readSessionDisputeQueue } from './session-dispute.repository.js';
export { readUserReportQueue } from './user-report.repository.js';
