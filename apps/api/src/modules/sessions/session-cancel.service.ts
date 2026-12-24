// T023 of specs/004-sessions/tasks.md (FR-460, FR-480, FR-485, FR-495; SC-413; research R-312;
// contracts/admin-surface.md, `sessions.cancel`): an administrator's cancellation of a session not
// yet settled, on the administrator call's transaction. The session becomes `cancelled_by_admin`
// with no penalty (no no-show is counted against either party, and the database's overlap
// exclusions free both parties' time at once, ERD §15 rule 19); its enrollment's
// `admin_cancellation` compensation case is opened, or the open one joined, through moderation's
// `openCompensationCase`; one `session_events` row `cancelled_by_admin` names that case in
// `case_id` (C4; the second analysis, U2). The case decides what is owed (FR-478); nothing here
// computes or moves an amount (R-MONEY-6) or confirms an enrollment (SC-413). The audit entry, with
// the mandatory reason, is the router's.
//
// «NOT YET SETTLED» is `scheduled` (data-model.md §3: only `scheduled` → `cancelled_by_admin`). A
// `scheduled` session past its end and not yet evaluated is still cancellable; every other status
// is refused `SESSION_NOT_SCHEDULED`, a `disputed` one included, since its outcome is the
// dispute's ruling's to settle (FR-476; the owner's decision of 2026-11-10 on lane B's Q1). A
// pending cancellation request of the session is left as it is (T021's line): it reads as over
// once its session is no longer `scheduled`.
//
// THE LOCKS (contracts/kernel.md, the row «an administrator's `sessions.cancel`»; T005's rules).
// The session is read with no lock only to learn its enrollment and its parties; then (004:T111) both
// accounts, in id order, which the notices' rows below reference; then the enrollment
// (`EnrollmentSide.lockEnrollments`), then the session, each `FOR UPDATE`, and the session read again
// under them (rule 1), so the decision is never made on the first read. The case is opened after
// the session, as the one order puts `disputes` after `sessions`, and its own enrollment lock is
// the one already held. The event's insert references the enrollment, the session and the case,
// each held or written by this transaction.
//
// THE PUSH (004:T111, SRS DEC-194). `session_time_changed`, naming the session, to both parties, on
// this transaction, its after-commit list bound by the administrator kind.
//
// 006:T029 of specs/006-programme (B-FA; SRS DEC-115; FR-744; T026's Done line; the owner's approval
// of 2026-12-01): a cancelled free assessment returns its count, `admin_cancelled`, through booking's
// side on the same transaction, after the session's cancel and under the enrollment's lock (which
// takes the programme's first); booking writes it only where the programme is free, awaits its offer
// and is not returned yet, and logs it. The cancellation's line says whether it did. Absent where a
// composition root has not bound it yet (lane s's Q-s1): nothing returned.
//
// THE LOG (the owner's rule). A refusal writes one info line of ids and a reason code, through
// this file's one `refusal`; a cancellation writes one of ids and whether the case was opened
// (an automatic action), never the reason, which the audit entry keeps.
//
// THE LIVE EVENT (T066; FR-427; research R-324, item 6; the note under T066, Q3 (a)). The
// session's two participants are read from the session's own copies with no lock
// (`participantIdsOfSession`; they never change), and once the writes are done `session` is added for both
// to the administrator kind's after-commit list bound to this transaction (`publisherOn`), sent once
// it commits and dropped on a rollback.
import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError, type ErrorCode } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import { publisherOn } from '../../platform/live/live-publisher.js';
import type { Logger } from '../../platform/logging/logger.js';
import { type CompensationCase, openCompensationCase } from '../moderation/index.js';
import type { AssessmentSide } from './assessment-not-held.port.js';
import type { EnrollmentSide } from './enrollment-side.port.js';
import { type MakeupNotices, tell } from './makeup-notices.js';
import { participantIdsOfSession, type SessionParties } from './participant-events.repository.js';
import { cancelByAdmin, lockRows } from './remaining-sessions.repository.js';
import { type SessionToCancel, sessionToCancel } from './session-cancel.repository.js';
import { recordSessionEvents, type SessionEventRecord } from './session-events.repository.js';

/** What the cancellation reads and writes, each on the caller's transaction. */
export interface SessionCancelStore {
  sessionToCancel(tx: Transaction, sessionId: string): Promise<SessionToCancel | null>;
  /** T066: the session's two participants, from its own copies, with no lock. */
  partiesOf(tx: Transaction, sessionId: string): Promise<SessionParties | null>;
  /** T111: both accounts, `FOR UPDATE`, in one call in id order. */
  lockAccounts(tx: Transaction, userIds: readonly string[]): Promise<void>;
  lockSessions(tx: Transaction, ids: readonly string[]): Promise<void>;
  /** Cancels those of `ids` still `scheduled`, `cancelled_by_admin`. */
  cancelByAdmin(tx: Transaction, ids: readonly string[]): Promise<void>;
  /** The enrollment's `admin_cancellation` case, opened or joined (moderation's). */
  openCase(tx: Transaction, enrollmentId: string): Promise<CompensationCase>;
  recordEvents(tx: Transaction, events: readonly SessionEventRecord[]): Promise<void>;
}

/** The store over sessions' tables and moderation's entry. */
export const sessionCancelStore: SessionCancelStore = {
  sessionToCancel,
  partiesOf: participantIdsOfSession,
  lockAccounts: (tx, userIds) => lockRows(tx, 'users', userIds),
  lockSessions: (tx, ids) => lockRows(tx, 'sessions', ids),
  cancelByAdmin,
  openCase: (tx, enrollmentId) => openCompensationCase(tx, enrollmentId, 'admin_cancellation'),
  recordEvents: recordSessionEvents,
};

export interface SessionCancelInput {
  readonly sessionId: string;
  /** The administrator's reason, which the router's audit entry records. */
  readonly reason: string;
}

export interface SessionCancelled {
  readonly sessionId: string;
  readonly status: 'cancelled_by_admin';
  readonly caseId: string;
}

export interface SessionCancel {
  /** `sessions.cancel` on the administrator call's transaction (this file's head). */
  cancel(tx: Transaction, adminId: string, input: SessionCancelInput): Promise<SessionCancelled>;
}

/** Why a cancellation was refused, as its one log line names it. */
type RefusalReason = 'not_found' | 'not_scheduled';

/**
 * Logs the refusal with ids and its reason only, and answers the error to throw, marked «logged»
 * so `onError` writes no second line (PR #130's review, round 1, Minor 4).
 */
function refusal(
  log: Pick<Logger, 'info'>,
  ids: { readonly adminId: string; readonly sessionId: string; readonly enrollmentId?: string },
  errorCode: ErrorCode,
  reason: RefusalReason,
): DomainError {
  log.info({ ...ids, errorCode, reason }, 'A session cancellation was refused');
  return markRefusalLogged(new DomainError(errorCode));
}

export function createSessionCancel({
  enrollments,
  log,
  clock = clockTimestamp,
  store = sessionCancelStore,
  notices,
}: {
  readonly enrollments: Pick<EnrollmentSide, 'lockEnrollments'> &
    Partial<Pick<AssessmentSide, 'returnFreeAssessment'>>;
  readonly log: Pick<Logger, 'info'>;
  /** The database's clock on the call's transaction, the event's instant. */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  readonly store?: SessionCancelStore;
  /** T111: the notifications' writer; absent, a cancellation pushes nothing. */
  readonly notices?: MakeupNotices;
}): SessionCancel {
  return {
    cancel: async (tx, adminId, { sessionId }) => {
      const seen = await store.sessionToCancel(tx, sessionId);
      if (seen === null) throw refusal(log, { adminId, sessionId }, 'NOT_FOUND', 'not_found');
      const { enrollmentId } = seen;
      // T066: both participants, from the session's own copies, which never change.
      const parties = await store.partiesOf(tx, sessionId);
      // A session is never hard-deleted.
      if (parties === null) throw new Error('sessions: a session read has no participants');
      const people = [parties.studentUserId, parties.teacherUserId].sort();
      await store.lockAccounts(tx, people);
      await enrollments.lockEnrollments(tx, [enrollmentId]);
      await store.lockSessions(tx, [sessionId]);
      const session = await store.sessionToCancel(tx, sessionId);
      if (session === null) throw refusal(log, { adminId, sessionId }, 'NOT_FOUND', 'not_found');
      if (session.status !== 'scheduled') {
        throw refusal(
          log,
          { adminId, sessionId, enrollmentId },
          'SESSION_NOT_SCHEDULED',
          'not_scheduled',
        );
      }
      const at = await clock(tx);
      await store.cancelByAdmin(tx, [sessionId]);
      // 006:T029 (FR-744): a free assessment's count returned.
      const freeReturned =
        (await enrollments.returnFreeAssessment?.(tx, enrollmentId, 'admin_cancelled')) ?? false;
      const { caseId, opened } = await store.openCase(tx, enrollmentId);
      await store.recordEvents(tx, [
        { enrollmentId, sessionId, kind: 'cancelled_by_admin', caseId, occurredAt: at },
      ]);
      log.info(
        { adminId, sessionId, enrollmentId, caseId, caseOpened: opened, freeReturned },
        'A session was cancelled by an administrator',
      );
      await tell(notices, tx, people, 'session_time_changed', { sessionId, enrollmentId });
      // T066: sent once this transaction commits.
      publisherOn(tx)?.afterCommit([parties.studentUserId, parties.teacherUserId], {
        type: 'session',
        sessionId,
        enrollmentId,
      });
      return { sessionId, status: 'cancelled_by_admin', caseId };
    },
  };
}
