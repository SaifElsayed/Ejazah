// PUBLIC ENTRY of the sessions module (T017, ADR 0005 D2). Other modules import this file and nothing below it (R-API-3).
// booking requests session generation through this entry; it never writes the sessions table itself.
import type { Transactions } from '../../platform/db/transaction.repository.js';
// T065: the webhook's live bus.
import type { LiveBus } from '../../platform/live/live-bus.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { VideoPort } from '../../platform/ports/video/video.port.js';
import type { NodeHandler } from '../../platform/web/route.js';
import { ParticipantEventsService, videoWebhookRoute } from './video-webhook.controller.js';
// 005:T011: the `Pairings` port's session read (at the end of this file).
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { PairingParty } from '../moderation/index.js';
import { sessionOfParty } from './sessions.repository.js';

/** Each enrollment's final session's local date, for a slot's release (T026, R-205, FR-394). */
export { lastSessionDateOf } from './sessions.repository.js';

/**
 * The times of a student's and a teacher's sessions in a window, for the one overlap check of the
 * booking sheet and the hold (T032, T033, R-205, FR-351, FR-BOOK-5).
 */
export { partiesSessionsBetween, type SessionTime } from './sessions.repository.js';

/** An enrollment's sessions by sequence number, for `checkout.status` (T037, FR-386, FR-393). */
export { type EnrollmentSessionRow, enrollmentSessionsOf } from './sessions.repository.js';

/**
 * 006:T008 of specs/006-programme (FR-706a; R-505; Q-3 (a) amended, Q-8 (a)): where a programme's
 * session 1, the assessment, stands through its make-ups, read with no lock; booking derives the
 * offer's deadline from it on every read while the programme awaits its offer.
 */
export {
  type AssessmentOutcome,
  type AssessmentOutcomeContext,
  assessmentOutcomeOf,
  type ChainSession,
} from './assessment-outcome.js';
export { assessmentOutcome } from './assessment-outcome.repository.js';
// 006:T029 (B-FA; SRS DEC-118's note; FR-757, FR-758; lane s's Q-s4 (a)): session 1's chain as
// booking's assessment ends decide on it: a new time booked after the teacher's postponement, the
// teacher absent twice.
export { newTimeBookedAfterPostponement, teacherAbsentTwice } from './assessment-outcome.js';
export { assessmentChainRowsOf } from './assessment-not-held.repository.js';
// PR #188's third review, finding 2: the statuses that wait in the review queue, for booking's reads.
export { REVIEW_STATUSES } from './review.repository.js';
// 006:T079: the chain in order, whose last session says whether the student missed the assessment.
export { assessmentChainOf } from './assessment-outcome.js';
// 006:T029 (B-FA lane k; Q-p9 (a)): the agreed claim's label data, `sessions.get`'s own rule, for
// booking's lists' `notHeldAgreed`.
export { notHeldAgreedOf } from './assessment-not-held.service.js';
// 004:T106 (decision 7): a claim still waiting, by the answer's own window and setting, for the
// student's home's `assessmentClaimWaiting`.
export { waitingClaimOf } from './assessment-not-held.service.js';
// 002:T247: the claim's close and its new time, for booking's outcome and its programme's columns.
export {
  answerClosesAtOf,
  NOT_HELD_ANSWER_LEAD_SETTING,
  NOT_HELD_ANSWER_SETTING,
  type NotHeldAnswerHours,
  readAnswerHours,
  type RedoTime,
} from './not-held-deadline.js';
export type { AssessmentParty, HeldRedoTime } from './assessment-not-held.port.js';

/**
 * T034 (R-209, FR-368, FR-369): an enrollment's sessions, written on the confirmation's
 * transaction by the confirm job (T039), which holds the locks `generation.service.ts` names.
 */
export {
  type EnrollmentToSchedule,
  generateForEnrollment,
  type ScheduledSession,
} from './generation.service.js';

/**
 * T048 (R-210, FR-370, ERD §15 rule 19): the re-resolution job's recomputation of every scheduled
 * session's cached instants, on the job's one transaction with the overlap constraints deferred,
 * and its store over the `sessions` table.
 */
export {
  type Reresolution,
  reresolveScheduledSessions,
  type SessionLengths,
} from './reresolution.service.js';
export { reresolutionStore } from './reresolution.repository.js';

/**
 * T049 (FR-390 to FR-393): the lists' reads, each on the caller's transaction with no lock, and an
 * enrollment's progress derived from its sessions (FR-392, R-DB-4): the sessions of some
 * enrollments, the sessions of a teacher's day, and the next, last, upcoming, completed and
 * remaining of one enrollment.
 */
export {
  sessionsOfEnrollments,
  type DaySession,
  teacherSessionsBetween,
} from './sessions.repository.js';
// 003:T105 (Q-B1-4 (a)): each make-up's original, beside `sessionsOfEnrollments`, for payments'
// valuing of a delivered make-up as the session it makes up.
export { makeupOriginsAmong } from './sessions.repository.js';
// 003:T140 B5: the one rule a session counts by, for booking's lists' `counts`.
export {
  recordedOutcomeOf,
  sessionConsumed,
  type SessionProgress,
  sessionProgress,
} from './progress.js';

/**
 * T004 of specs/004-sessions (`003:T059`, FR-AUTH-14's confirmed part; R-313): an enrollment's
 * end, on the caller's transaction after the enrollments' lock it holds: its remaining sessions
 * `cancelled_by_admin`, its open remedies handed to the case the caller opens or lapsed where it
 * opens none, one `session_events` row each. The one hand-off every enrollment's end uses. A
 * student's suspension (T005) runs it with `remedies: 'lockOnly'` and then `freezeOpenRemedies`:
 * the enrollments stay `confirmed`, their open remedies `frozen` (R-311, "Frozen"; C3).
 */
export {
  type CaseOf,
  cancelRemainingSessions,
  type EnrollmentsEnded,
  freezeOpenRemedies,
  type RemainingSessionsOptions,
  type RemediesFrozen,
  type RemedyHandling,
} from './remaining-sessions.service.js';
/** Sessions' one writer of `session_events` rows (T004, FR-495, R-315), for every later task. */
export {
  recordSessionEvents,
  type SessionEventKind,
  type SessionEventRecord,
} from './session-events.repository.js';
/**
 * T015 (FR-447, FR-451, SC-404; R-322; ADR 0023): an enrollment's Teacher-No-Show count, read when
 * shown and never stored, and the repeated-absence mark at `repeated_absence_flag_count`, for
 * administrators only (T024, T034, T035, T058). No lock, no write; nothing follows from either.
 */
export {
  createRepeatedAbsence,
  REPEATED_ABSENCE_FLAG_SETTING,
  type RepeatedAbsence,
  repeatedAbsenceFlagCount,
} from './repeated-absence.service.js';
export type { EnrollmentNoShowCount } from './repeated-absence.repository.js';
/**
 * T058 (FR-451, FR-481; the owner's decision Q7 (a) of 2026-11-12): a teacher's marked enrollments,
 * each with its student (sessions' own `student_user_id`) and its status (through `EnrollmentSide`),
 * for the user directory's `users.get`. No lock, no write.
 */
export {
  createMarkedEnrollments,
  type MarkedEnrollment,
  type MarkedEnrollments,
  type MarkedEnrollmentsStore,
} from './marked-enrollments.service.js';
/**
 * T025 (FR-459; SRS FR-CANCEL-5): the cancellation requests a user made, in total and within
 * `cancellation_requests_recent_days`, counted from sessions' own table when read and never stored
 * (R-DB-4), for the user directory's `users.get` (T058). No lock, no write.
 */
export {
  CANCELLATION_REQUESTS_RECENT_DAYS_SETTING,
  type CancellationRequestCounts,
  type CancellationRequestCountsReader,
  createCancellationRequestCounts,
} from './cancellation-request-counts.service.js';
/**
 * T015 (FR-449, R-309): an enrollment's completion, checked on the settling transaction by every
 * path that settles (T014, T016, T033, T034) and again by `advance-remedies` (T028), after the
 * enrollment's lock the caller holds; bound by the composition root over `EnrollmentSide`.
 */
export {
  type Completion,
  createCompletion,
  DISPUTE_WINDOW_SETTING,
  disputeWindowHours,
} from './completion.service.js';
/**
 * T039 of specs/004-sessions (Q-B1 (b), the owner's decision of 2026-11-11; FR-473): the two
 * cancellations, never disputed, which chat's purge leaves out of an enrollment's last end, as
 * completion does.
 */
export { UNDISPUTABLE } from './completion.service.js';
/**
 * T016 (FR-445, R-307): the provider outage windows, `sessions.outages.record` and `.list`, behind
 * the administrator surface's `sessions` namespace, and the record's store over sessions' tables,
 * which the race probe narrows as it narrows `evaluationStore`.
 */
export {
  type AdminNames,
  createOutageServices,
  type OutagePage,
  type OutageRecorded,
  type OutageRecordInput,
  type OutageServices,
  type OutageStore,
  outageStore,
} from './outages.service.js';
export { sessionsAdminRouter } from './sessions-admin.router.js';
/**
 * T023 (FR-460, FR-485; kernel.md, the row «an administrator's `sessions.cancel`»): an
 * administrator's cancellation of a `scheduled` session on the call's transaction, under the
 * enrollment's and the session's locks, its `admin_cancellation` case opened or joined and one
 * `cancelled_by_admin` event naming it; composed by the admin module for `sessions.cancel`.
 */
export {
  createSessionCancel,
  type SessionCancel,
  type SessionCancelInput,
  type SessionCancelled,
  type SessionCancelStore,
  sessionCancelStore,
} from './session-cancel.service.js';
/**
 * T024 (FR-479, FR-451, FR-439, FR-454; R-323 GAP-1, GAP-4): the enrollment and session monitor,
 * `sessions.monitor.list` and `.get`, read on the call's transaction, composed by the admin module;
 * and the derived values other tasks read through the same one function: a counter-proposal's
 * `answerClosesAt` (D1; T031, T032), a refused booking's `bookingRetriedUntil`, an outcome's
 * `correctable` (T059) and the restore window's end (T061).
 */
export {
  createSessionsMonitor,
  type SessionsMonitor,
  type SessionsMonitorStore,
  sessionsMonitorStore,
} from './sessions-monitor.service.js';
export { answerClosesAt, bookingRetriedUntil } from './remedy-deadlines.js';
export { isCorrectable } from './outcome-correction.js';
export { ENROLLMENT_RESTORE_WINDOW_SETTING, restorableUntil } from './restore-window.js';
/**
 * T070 (FR-503; SRS FR-CANCEL-9, DEC-69; the note under T070, Q4 (a)): the one closing rule beside
 * the window's end, which booking's slot hold and release, the monitor and T073's restore read: an
 * enrollment's closing (its status, its last cancellation's reason, its latest end case) to the
 * closing's kind and its case; the window's setting of each kind, read through `windowDaysOf`.
 */
export {
  BAN_RESTORE_WINDOW_SETTING,
  type Closing,
  type ClosingFacts,
  type ClosingKind,
  closingOf,
  endingOf,
  latestEndCaseOf,
  type RestoreWindowSetting,
  restoreWindowDays,
  type WindowDays,
  windowDaysOf,
  windowSettingOf,
} from './restore-window.js';
/**
 * T008 (R-301): the `EnrollmentSide` port, what sessions needs of an enrollment that only booking
 * answers, bound by the composition root to booking's `createEnrollmentSide()`.
 */
export type {
  EnrollmentCancellationReason,
  EnrollmentEventEntry,
  EnrollmentEventKind,
  EnrollmentPage,
  EnrollmentPageFilter,
  EnrollmentPageItem,
  EnrollmentSide,
  EnrollmentStatus,
  EnrollmentTerms,
  EnrollmentTrack,
  HeldTime,
} from './enrollment-side.port.js';

/**
 * T012 (FR-440; R-SESS-1, R-SESS-7; research R-303, R-304): `POST /webhooks/video`, the video
 * provider's signed webhook, a raw-body route the composition root mounts beside the payment
 * webhook. It verifies each event through the video port before anything runs and records an
 * attendance event once under its provider id in `session_participant_events`.
 */
export { VIDEO_WEBHOOK_PATH, type VideoEventOutcome } from './video-webhook.controller.js';

/** The route over the video port's verify operation, the process's transactions and its log. */
export function createVideoWebhookRoute({
  transactions,
  video,
  log,
  maxBodyBytes,
  report,
  live,
}: {
  readonly transactions: Transactions;
  readonly video: Pick<VideoPort, 'verifyAndParseParticipantEvent'>;
  readonly log: Logger;
  /** `MAX_REQUEST_BODY_BYTES`. */
  readonly maxBodyBytes: number;
  /** The process's error reporting by default (T111); a recorder in the specs. */
  readonly report?: (error: Error) => void;
  /**
   * T065: the process's live bus, through which a recorded event's `session` signal goes after its
   * commit; with none, nothing is signalled.
   */
  readonly live?: LiveBus;
}): NodeHandler {
  return videoWebhookRoute({
    verify: (rawBody, headers) => video.verifyAndParseParticipantEvent(rawBody, headers),
    events: new ParticipantEventsService({
      transactions,
      log,
      ...(report === undefined ? {} : { report }),
      ...(live === undefined ? {} : { live }),
    }),
    log,
    maxBodyBytes,
  });
}

/**
 * T014 (FR-441, FR-446, FR-482; R-SESS-2, R-SESS-3; research R-306, R-313): the evaluation the
 * `evaluate-sessions` sweep runs every minute: each session due settled on its own transaction under
 * the enrollment's and the session's locks, with T015's completion check, and the rooms of the
 * cancelled sessions in their join period ended.
 */
export {
  createEvaluation,
  type DueSession,
  type Evaluation,
  EVALUATION_DELAY_SETTING,
  type EvaluationRun,
  type EvaluationStore,
  evaluationStore,
  type SessionToSettle,
  type Settlement,
} from './evaluation.service.js';

/**
 * T013 (FR-442, FR-443, FR-444; research R-305): the attendance rules, pure, which the evaluation
 * (T014) runs over a session's recorded events, its window and the outages overlapping it.
 */
export {
  type Attendance,
  type AttendanceEvent,
  type AttendanceOutcome,
  type AttendanceSettings,
  type AttendanceWindow,
  evaluateAttendance,
} from './attendance.rules.js';

/**
 * T011 of specs/004-sessions (FR-431, FR-432, FR-434, FR-435; R-GENDER-7, R-SESS-5): `sessions.get`
 * and `sessions.join`, the router `app.router.ts` mounts under `sessions` and the services
 * `main.ts` binds over the process's client, the settings, the video port and booking's
 * `EnrollmentSide`, with the store over this module's reads and identity's accounts.
 */
export { sessionsRouter } from './sessions.router.js';
/**
 * T026 (FR-473, FR-474, FR-495; R-308): `sessions.dispute.raise` is `SessionsServices.raiseDispute`
 * (its store narrowable by the race probe); and the dispute fields of `sessions.get` and the lists,
 * which the integration joins after T021's: `createDisputeView({ settings }).ofSessions(tx, sessions,
 * viewerUserId)` for `dispute`, `canRaiseDispute` and `disputeClosesAt`, and `isDisputed(status)`
 * for the lists' `disputed`.
 */
export { type DisputeRaiseStore, disputeRaiseStore } from './dispute-raise.service.js';
export {
  createDisputeView,
  disputeFieldsOf,
  type DisputeView,
  isDisputed,
  type SessionDisputeFields,
} from './dispute-view.js';
export {
  createSessionsServices,
  type PartyStanding,
  type SessionsDependencies,
  type SessionsServices,
  type SessionsStore,
  sessionsStore,
} from './sessions.service.js';

/**
 * T021 of specs/004-sessions (FR-456 to FR-458; research R-310): cancellation requests.
 * `sessions.cancellation.request` and `.answer` reach the surface through `createSessionsServices`
 * (`services.sessions.cancellation`); `cancellationStore` is their store over sessions' tables, the
 * kernel's locks and identity's accounts, which a probe may narrow. `pendingCancellationsAmong` is
 * the lists' read (`pendingCancellation`): of some sessions, those with a request pending now.
 */
export {
  type CancellationServices,
  type CancellationStore,
  cancellationStore,
  requestedStartOf,
} from './cancellation.service.js';
export { pendingCancellationsAmong } from './cancellation.repository.js';
/**
 * 002:T248 (SRS DEC-163): what the notification centre's rows read of sessions, for booking's
 * `createNotificationDetails`: the viewer's own sessions, the move requests sent on them, and when an
 * enrollment's first session stands. No lock, no write.
 */
export {
  firstSessionStartsAmong,
  moveRequestsAmong,
  type NotifiedMoveRequestRow,
  notifiedSessionsOf,
  type NotifiedSessionRow,
  scheduledStartOf,
} from './notified-sessions.repository.js';
// 006:T082 (PR #188's second review, finding 2): booking asks which open cases hold a make-up.
export { casesHoldingRemedies } from './makeup-withdrawal.repository.js';

/**
 * T030 of specs/004-sessions (FR-463, FR-465, FR-467; SC-410; Q6 (a)): the one hand-off of a remedy
 * to its enrollment's compensation case, on the caller's transaction under contracts/kernel.md's
 * row, for T032's sweep (`makeup_refused`), T036 and T064; and the automatic hand-off's one line
 * (Q11 (a)), which the sweep writes after its commit. Since T111 of specs/003-booking (DEC-84) no
 * refund is chosen and an unanswered counter books its proposal: `refund_choice` and
 * `counter_unanswered` are kept for the cases already open, and nothing hands over with them.
 */
export {
  type AutomaticRemedyCaseReason,
  createRemedyCase,
  logRemedyHandedOff,
  REMEDY_CASE_REASONS,
  type RemedyCase,
  type RemedyCaseInput,
  type RemedyCaseReason,
  type RemedyCaseStore,
  remedyCaseStore,
  type RemedyHandedOff,
} from './remedy-case.service.js';
/**
 * T029 of specs/004-sessions (FR-423, FR-468, FR-469; L5; Q4 (a)): the one booking of a remedy's
 * proposal or pending counter under contracts/kernel.md's row, on the caller's transaction
 * (`bookOn`) or in its own through `runRetryingDeadlockOnce` (`run`, `book`), for T031's `accept`,
 * T032's `answerCounter` and `advance-remedies`; `makeupRefusalOf` names what refused a
 * `MAKEUP_REFUSED` (an exclusion's constraint, a reservation, a second deadlock).
 */
export {
  createMakeupBooking,
  type MakeupBooked,
  type MakeupBooking,
  type MakeupBookingInput,
  type MakeupBookingKind,
  type MakeupBookingStore,
  makeupBookingStore,
  type MakeupOperation,
  type MakeupRefusal,
  makeupRefusalOf,
  type MakeupTimeBooked,
  type MakeupTimeBookingInput,
} from './makeup-booking.service.js';
/**
 * 003:T130 of specs/003-booking (SRS DEC-111): the occurrences of a teacher's make-up-only times a
 * remedy is placed on, offered and booked at once on (`makeup-options.ts`), on the caller's
 * transaction and locks.
 */
export {
  createMakeupOccurrences,
  type MakeupOccurrence,
  type MakeupOccurrences,
  type MakeupReading,
  type MoveOccurrences,
  placementOf,
} from './makeup-options.js';
/**
 * 003:T134 (the owner's Q-p-3 (a) of 2026-11-29): the remedies of a teacher's sessions that fell back
 * from his make-up times, for `users.get`'s record; on the caller's transaction, no lock.
 */
export { type MakeupFallback, makeupFallbacksOf } from './makeup-options.repository.js';
/**
 * T022 of specs/004-sessions (FR-458, SC-411): what the `expire-cancellation-requests` sweep runs,
 * each pending request whose session has started expired on its own transaction under
 * contracts/kernel.md's row, and its store over sessions' tables, which a spec narrows to its rows.
 */
export {
  type CancellationExpiry,
  type CancellationExpiryStore,
  cancellationExpiryStore,
  createCancellationExpiry,
  type DueRequest,
  type ExpiryRun,
} from './cancellation-expiry.service.js';
/**
 * T027 of specs/004-sessions (FR-466; research R-311, "Reservation"; H3; Q1 (a), Q7 (a)): the times
 * open remedies reserve for some people, each `{ remedyId, sessionId, startsAt, endsAt }`, read by
 * booking's one overlap check, the confirmation's new hold for a released one, the proposal, the
 * counter options and a make-up's booking. No lock, no write. (An open remedy's slot is kept by its
 * enrollment being confirmed, booking's occupancy; the follow-up under T027.)
 */
export {
  type ReservationReads,
  type ReservationStore,
  reservationStore,
  type ReservedTime,
  reservedTimesOf,
} from './reservations.service.js';
/** T027: the sessions a confirmation would generate, for the late payment's reservation read. */
export { sessionsFor } from './generation.service.js';
/**
 * T028 of specs/004-sessions (FR-462 to FR-464, FR-449; research R-311; decisions 5 and 9; Q3, Q8,
 * Q11): a remedy's offer and its proposal (H1), the function an accepted cancellation, the sweep
 * and a cleared suspension's case (T036) call, a re-offer of a frozen one (T061) among them; what
 * `advance-remedies` runs (the offers, the frozen remedies' new offers and T015's completion check);
 * a remedy as its parties read it (`RemedyView`, T031); and the lists' `remedyStatus`.
 */
/**
 * 004:T111 (SRS DEC-194): where a make-up and a changed time are told, bound by the composition roots
 * to the notifications' writer.
 */
export type { MakeupNotices } from './makeup-notices.js';
export {
  createRemedyOffer,
  MAKEUP_CHOICE_WINDOW_SETTING,
  MAKEUP_COUNTER_ANSWER_SETTING,
  type Offered,
  offeredLine,
  type OfferOptions,
  type RemedyOffer,
  type RemedyOfferStore,
  remedyOfferStore,
} from './remedy-offer.service.js';
export {
  type AdvanceRun,
  createRemedyAdvance,
  type RemedyAdvance,
  type RemedyAdvanceStore,
  remedyAdvanceStore,
} from './remedy-offer.sweep.js';
export { remedyViewOf } from './remedy-offer.view.js';
export {
  type RemedyViewRow,
  remedyStatusesAmong,
  remedyViewRowOf,
} from './remedy-offer.repository.js';
/**
 * 003:T112 (FR-POSTPONE-5; the owner's Q-D (a)): the postponement that moved each session, which
 * booking's lists answer on each session (`enrollments.get`, `teacher.students.get`, the day).
 */
export { postponementsAmong } from './postponement.repository.js';
/**
 * T031 of specs/004-sessions (FR-463 to FR-466; research R-311, "The student"; Q5 (a), Q9 (a)): the
 * student's `sessions.remedy` procedures, composed into `SessionsServices.remedy`, and their store,
 * for a spec that narrows it.
 */
export {
  createRemedyServices,
  type RemedyServices,
  type RemedyStore,
  remedyStore,
} from './remedy.service.js';
/**
 * T032 of specs/004-sessions (FR-465 to FR-468; research R-311, "Windows ending"; D1; H5; A3;
 * Q4 (a), Q11 (a)): the windows' ends, one remedy at a time, which `advance-remedies`' run calls
 * (`createRemedyAdvance`'s `windows`).
 */
export {
  type ChoiceEndOutcome,
  createRemedyWindows,
  type RemedyWindows,
  type RemedyWindowsDependencies,
} from './remedy.service.js';
/**
 * T035 (FR-478, FR-422; research R-312): the compensation-case queue's reads (`cases.list`,
 * `cases.get` and its `covers`) and the closing of a case (`cases.resolve`, `cases.dismiss`), each
 * on the administrator call's transaction; the `cases` namespace of the administrator surface.
 */
export { type CaseQueue, createCaseQueue } from './case-queue.service.js';
export {
  type CaseClosingService,
  createCaseClosing,
  type UngeneratedMonths,
} from './case-closing.service.js';
export { casesAdminRouter } from './cases-admin.router.js';
/**
 * T036 (FR-486; research R-313): a suspended student's case closed, cleared (its sessions offered)
 * or the fault confirmed (an enrollment's end), which T035's `cases.resolve` and `cases.dismiss`
 * hand a `student_suspended` case to.
 */
export {
  createSuspensionCase,
  type SuspensionCase,
  type SuspensionCaseTarget,
} from './suspension-case.service.js';
/**
 * T064 (FR-493; research R-326): an administrator's manual compensation case (`cases.openManual`),
 * keyed on the administrator call's transaction, with an open remedy handed to the student's case.
 */
export {
  createManualCase,
  type ManualCaseAnswer,
  type ManualCaseDependencies,
  type ManualCaseService,
} from './manual-case.service.js';
/**
 * T033 of specs/004-sessions (FR-446, FR-450, FR-477; R-SESS-6; research R-323 GAP-2): the review
 * queue (`sessions.review.list/get/resolve`), composed into the administrator surface's services;
 * the telemetry reader `disputes.get` reads too (T034); and the one writer of an administrator's
 * outcome, which T034's resolution and T059's revision and correction write through.
 */
export {
  createSessionReview,
  type SessionReview,
  type SessionReviewStore,
  sessionReviewStore,
} from './review.service.js';
export { createTelemetryReader, type TelemetryReader, type TelemetryStore } from './telemetry.js';
export {
  type AdminOutcomeEvent,
  type AdminOutcomeStore,
  type AdminOutcomeWrite,
  writeAdminOutcome,
} from './admin-outcome.service.js';
/**
 * T034 of specs/004-sessions (FR-421, FR-474 to FR-476; research R-308): the administrator's
 * disputes queue (`disputes.list/get`) and its resolution (`disputes.resolve`), composed into the
 * administrator surface's services, with the standing moves a `party_*` ruling calls handed in
 * (`DisputeStanding`, identity's `StandingService`); and the router `admin.router.ts` mounts at
 * `disputes`.
 */
export {
  createDisputeQueue,
  type DisputeQueue,
  type DisputeQueueStore,
  disputeQueueStore,
} from './dispute-queue.service.js';
export {
  createDisputeResolution,
  type DisputeResolution,
  type DisputeResolutionStore,
  disputeResolutionStore,
  type DisputeStanding,
  type LockActiveHolds,
  type LockedHolds,
} from './dispute-resolution.service.js';
export { disputesAdminRouter } from './disputes-admin.router.js';
/**
 * T059 of specs/004-sessions (SRS FR-DISPUTE-7; FR-439, FR-472; research R-308, R-323 GAP-3): a
 * ruling's revision (`disputes.revise`) and the correction of an outcome nobody disputed
 * (`sessions.review.revise`), each keyed through the kernel's `IdempotencyService.runOn` on the
 * administrator call's transaction, composed into the administrator surface's services; and
 * `disputes.get`'s `revisable` and `revisions` (`revisionView`).
 */
export {
  createRevisions,
  type Keyed,
  type Revisions,
  type RevisionStore,
  revisionStore,
} from './revision.service.js';
/**
 * T040 of specs/004-sessions (spec FR-487; research R-327, «The administrator's read»): the reads
 * inside an open matter (`disputes.heldFiles`, `disputes.heldFileLink`), composed into the
 * administrator surface's services; and the `DisputeHeldFiles` port `main.ts` binds to
 * verification's `createDisputeHeldFiles()`, so sessions imports no verification (R-301).
 * The `DisputeChat` port (FR-475, R-314) `main.ts` binds to chat's `createDisputeChat()` for
 * `disputes.chat` and T088's `disputes.chatFileLink`, so sessions imports no chat (R-301, C5).
 */
export {
  createDisputeMatterReads,
  type DisputeMatterDependencies,
  type DisputeMatterReads,
  type DisputeMatterStore,
  disputeMatterStore,
} from './dispute-matter.service.js';
export type {
  DisputeHeldFiles,
  HeldFile,
  HeldFileKind,
  HeldFileLink,
} from './dispute-held-files.port.js';
export type {
  DisputeChat,
  DisputeChatFileLink,
  DisputeChatMessage,
  DisputeChatPage,
} from './dispute-chat.port.js';
/**
 * T060 of specs/004-sessions (FR-452, FR-453; research R-322, «The complaint» and «The decision»):
 * `sessions.complaint.raise` reaches the surface through `createSessionsServices`
 * (`services.sessions.complaint`), its store narrowable by the race probe; `cases.decideComplaint`
 * is composed into the administrator surface's `cases`; `lockForStanding` is the one lock sequence
 * of a standing move, a `party_*` ruling's and a complaint's decision (b) (Q4 (a)).
 */
export {
  type AbsenceComplaint,
  type AbsenceComplaintStore,
  absenceComplaintStore,
  createAbsenceComplaint,
} from './absence-complaint.service.js';
export {
  type ComplaintDecision,
  type ComplaintDecisionStore,
  complaintDecisionStore,
  createComplaintDecision,
} from './complaint-decision.service.js';
export { lockForStanding, type StandingLockStore } from './standing-locks.js';
/**
 * T061 of specs/004-sessions (FR-454, FR-455; research R-322, «The restore»): an administrator's
 * restore, keyed on the call's transaction, composed into the administrator surface's `restore`.
 */
export { createRestore, type Restore, type RestoreStore, restoreStore } from './restore.service.js';
/**
 * T073 of specs/004-sessions (FR-454 as amended, FR-507; research R-322; the note under T073, Q6 (a),
 * Q8 (a)): the restore's core, `restoreClosed(tx, adminId, enrollmentId, now)`, a member of what
 * `createRestore` builds (`Restore`), answering `RestoredClosing` or throwing the refusal, which
 * T072's lift calls with its locks held; and the `EnrollmentPayments` port it reads a refund through,
 * implemented by payments (`refundedOf`) and handed in by the admin module (R-301).
 */
export type { RestoredClosing } from './restore.service.js';
export type { EnrollmentPayments } from './enrollment-payments.port.js';
/**
 * T071 of specs/004-sessions (FR-504; research R-313; the notes under T071, Q5 (a) widened and
 * Q6 (a)): a teacher's suspension that pauses. `closePausedCaseOnEnd` closes a paused enrollment's
 * open `teacher_suspended` case on its end's transaction (booking's subscriber, a complaint decided
 * (a), a fault confirmed), with the store over moderation's entry; `createTeacherReinstatement`
 * resumes the paused enrollments at the teacher's reinstatement, handed to identity's
 * `StandingService` by the admin module.
 */
export {
  closePausedCaseOnEnd,
  createTeacherReinstatement,
  type PausedCaseStore,
  pausedCaseStore,
  type PausedEnd,
  type TeacherReinstatement,
} from './teacher-suspension.service.js';
/**
 * T072 of specs/004-sessions (FR-502, FR-503; the note under T072, Q6 (a), Q7 (a), Q9 (a), Q10 (a)):
 * what a ban's or a revocation's lift owes the enrollments it closed (`createBanLift`), handed to
 * identity's `StandingService` as its `lift` by the admin module, and the hold's end `users.get`
 * answers (`slotHeldUntilOf`); `isRefusedAfterWrite`, the restore's mark on a refusal thrown after
 * its first write, which the lift turns into its whole refusal `restore_failed`.
 */
export {
  type BanLift,
  type BanLiftResult,
  type BanLiftSide,
  type BanLiftStore,
  banLiftStore,
  createBanLift,
} from './ban-lift.service.js';
export { isRefusedAfterWrite } from './restore.service.js';
/**
 * T082 of specs/004-sessions (FR-513; SRS FR-CANCEL-10, DEC-68; the note under T082, N7, Q-R15 (a)):
 * an administrator's direct end of an enrollment, keyed on the call's transaction, composed into the
 * administrator surface's `enrollmentEnd`; booking's half through the `EnrollmentSide` port.
 */
export {
  createEnrollmentEnd,
  type EnrollmentEnd,
  type EnrollmentEndStore,
  enrollmentEndStore,
} from './enrollment-end.service.js';
/**
 * 004:T090 of specs/004-sessions (R3; the owner's B1 (a1) of 2026-12-14): an administrator's withdrawal
 * and return of a move request, keyed on the call's transaction, composed into the administrator
 * surface's `moveRequestsAdmin`.
 */
export {
  createMoveRequestsAdmin,
  type MoveRequestsAdmin,
  type MoveRequestsAdminStore,
  moveRequestsAdminStore,
} from './move-requests-admin.service.js';

// ---------------------------------------------------------------------------------------------
// 005:T011 (FR-611; research R-408; the note under T011): moderation's `Pairings.partyOfSession`,
// bound by `main.ts`: the session's enrollment and the other party when `userId` is one of its two,
// over `sessionOfParty` (a stranger, an unknown id and a soft-deleted session all null). No lock:
// a session's parties never change. The parties are compared, never their genders (Q-R5 (a)).
export async function partyOfSession(
  tx: Transaction,
  sessionId: string,
  userId: string,
): Promise<PairingParty | null> {
  const session = await sessionOfParty(tx, sessionId, userId);
  if (session === null) return null;
  return {
    enrollmentId: session.enrollmentId,
    counterpartUserId:
      session.studentUserId === userId ? session.teacherUserId : session.studentUserId,
  };
}

// ---------------------------------------------------------------------------------------------
// 005:T017 (FR-619, FR-622, FR-BOOK-8; research R-407): the `send-reminder` sweep's read, a page of
// the scheduled sessions ending in a window, through ERD §14's partial index on scheduled sessions;
// no lock (the sweep reads the committed instants, so a recomputed start is honoured).
export { scheduledEndingWithin, type SessionToRemind } from './sessions.repository.js';
// 005:T052 (SRS DEC-192): and whom a session that began still waits for, from the recorded events.
export { awaitedPartiesOf } from './participant-events.repository.js';

// 003:T129 (SRS DEC-111; the owner's «موافق (أ)» of 2026-11-29): catalog's `MakeupTimeBookings`
// port's answer, the earliest scheduled make-up booked on each make-up time, bound by `main.ts`.
export { makeupTimeBookingsOf } from './makeup-time-bookings.repository.js';

// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-123; FR-775, FR-776): the mid-subscription
// swap's read of the enrollment's sessions, the lock on the sessions it moves and the move itself,
// for booking's time requests (`swap-move.repository.ts`' head).
export {
  lockSwapSessions,
  moveSwapSessions,
  type SwapSession,
  type SwapSessionMove,
  swapSessionsOf,
} from './swap-move.repository.js';

// 004:T090 (R3; SRS DEC-132): the move request's switch (`platform.publicConfig`) and its lapse, the
// one instant a pending move request ends unanswered (the homes' «مطلوب منك» rows).
export { moveRequestLapsesAt } from './move-request-deadline.js';
export { moveRequestOn } from './move-request.js';
export { postponementOn } from './postponement.service.js';

// 002:T285 (SRS DEC-190): whether a person is in a lesson's room now, bound by `main.ts` to identity's
// question to the open device.
export { createLessonPresence, type LessonPresence } from './lesson-presence.js';

// 004:T102: the admin home's counts of this module's queues, read on the home's transaction.
export { readReviewQueue } from './review.repository.js';
