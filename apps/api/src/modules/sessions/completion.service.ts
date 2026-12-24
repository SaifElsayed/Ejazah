// T015 of specs/004-sessions/tasks.md (FR-423, FR-424, FR-447, FR-448, FR-449, FR-486; SC-404;
// research R-309, R-322; plan.md decision 4; ADR 0023): an enrollment's completion, the one check
// every path that settles a session calls on its own transaction (the evaluation T014, an outage's
// record T016, a review or dispute resolution T033, T034) and `advance-remedies` calls again for the
// enrollments whose last window has closed (T028).
//
// WHEN (FR-449). A `confirmed` enrollment becomes `completed`, through `EnrollmentSide.complete`
// (booking writes the status and its one `enrollment_events` row `completed`), when all of these
// hold, read under the caller's locks:
//   - every session of it, make-ups included, has a settled outcome that is not frozen: `done`,
//     `student_no_show`, `teacher_no_show`, `both_no_show`, `cancelled_by_agreement`,
//     `cancelled_by_admin` or (003:T112) `postponed`. Not `scheduled`; not `disputed` (the outcome frozen beside it, R-308);
//     not `under_threshold` or `provider_outage`, which wait in the review queue for an
//     administrator's outcome (R-SESS-6) and may still owe a remedy;
//   - the last session's dispute window has closed: `dispute_window_hours` after the latest
//     scheduled end among the sessions that can be disputed (every one but the two cancellations,
//     FR-473), so a dispute can no longer reopen what the enrollment owes (plan.md decision 4);
//   - (T113; SRS DEC-196) no ruling on a session of it, nor an outcome an administrator settled, may
//     still be changed: until `ruling_revision_hours` after it (`rulingClosesAt`, the correction's own
//     rule). A ruling given after the window, on the last session, would else complete the enrollment
//     that minute and be corrected by nobody;
//   - no remedy is owed: every session owed one (`teacher_no_show`, `both_no_show`,
//     `cancelled_by_agreement`, FR-462) has its remedy, and none is open (`awaiting_choice`,
//     `proposed`, `counter_proposed`, `frozen`); a `booked` remedy's make-up is a session of the
//     enrollment, so it is settled first; a `refund_case` is the case's to decide, no longer owed by
//     the enrollment, and `lapsed` owes nothing;
//   - no `student_suspended` compensation case is open on it (FR-486, plan.md decision 1), nor an
//     `admin_cancellation` one (B38, the owner's decision of 2026-11-10 under T023, Q3 (a): a hold
//     can be undone, a completion cannot), nor (T071, FR-504) a `teacher_suspended` one, the
//     enrollment paused until the teacher's reinstatement or its end closes it, moderation's rows
//     read through its entry (R-301);
//   - (006:T010 of specs/006-programme, FR-712, R-501 V-1) a programme's enrollment, first: fully
//     paid and not `awaiting_offer`, `offered` or `paused` (`programmeMayComplete`); and (006:T015,
//     PR #158 r1 Follow-up 2, Q-6 (a)) no `slot_unavailable` or `party_restricted` case open on it,
//     the two the confirm step opens when a paid month's or the rest's generation is refused, so a
//     programme paid in full with only session 1 written waits for the administrator's resolution.
// An enrollment in any other state, or with no session, is left as it is.
//
// NO COUNT (FR-448, R-322, the owner's decision of 2026-11-05). Nothing here reads the
// Teacher-No-Show count or the repeated-absence mark, and no count ends an enrollment: an
// enrollment's absences each owe their remedy and it continues.
//
// THE SNAPSHOT (FR-424). The enrollment is read through `EnrollmentSide.enrollmentFor`, its
// snapshot's terms, never the package; nothing assumes every session of it was generated at once:
// the sessions read are whatever rows it has, the make-ups and a restore's sessions included.
//
// THE LOCKS (contracts/kernel.md, "evaluation, a review or dispute resolution"; T005's rules). The
// caller holds the enrollment's `enrollments` row (`EnrollmentSide.lockEnrollments`) and, before it,
// every lock its path takes in the one order; the sessions it settles after it. This takes no lock:
// every writer of the enrollment's sessions, remedies and cases takes the enrollment first, so what
// it reads cannot change under it (rule 1), and its one write, the move, touches the row held.
//
// THE CLOCK (the owner's decision of 2026-11-08 on lane D's questions, Q3). The window's close is
// compared with the database's clock, `clockTimestamp(tx)` (T002), as `evaluate-sessions` and the
// restore read it, never the process's; a reader injected so a unit spec can stand one in.
//
// THE LOG (the owner's rule and decision of 2026-11-08, Q2; PR #129's review, round 1, Minor 3).
// The completion is an automatic final action with one info line, `{ enrollmentId }` only, which
// the caller writes once `completeIfDue` answers true: the sweep after its transaction has
// committed (`evaluation.service.ts`), so a rolled-back session leaves no line; the outage record, a
// review's resolution and a dispute's ruling on the request's after-commit list, so a rolled-back
// call leaves none either (T085, `completed-line.ts`). This writes none. A completion postponed writes none, since the
// check runs every minute. The enrollment's
// `enrollment_events` row `completed` is its durable evidence.
import { addHours } from '@ijazah/time';
import { z } from 'zod';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { rulingRevisionHours } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { openCaseOf, sessionDisputesOfSession } from '../moderation/index.js';
import {
  type CompletionSession,
  completionSessionsOf,
  type RemedyStatus,
} from './completion.repository.js';
import type { EnrollmentSide, ProgrammeTerms } from './enrollment-side.port.js';
import { OPEN_REMEDY_STATUSES } from './remaining-sessions.repository.js';
import { adminSettledSessionsOf } from './ruling-revision.repository.js';
import { rulingClosesAt } from './ruling-revision-window.js';

/** The hours a participant may dispute a session after its scheduled end (SRS §3.14, FR-473). */
export const DISPUTE_WINDOW_SETTING = 'dispute_window_hours';

/** The window's schema: whole hours, at least one. */
export const disputeWindowHours = z.int().positive();

/** T113: the hours after a ruling in which its administrator may still change it (SRS §3.14). */
export const RULING_REVISION_SETTING = 'ruling_revision_hours';

/** The outcomes completion takes as settled and not frozen (this file's head). */
const SETTLED: ReadonlySet<CompletionSession['status']> = new Set([
  'done',
  'student_no_show',
  'teacher_no_show',
  'both_no_show',
  'cancelled_by_agreement',
  'cancelled_by_admin',
  // 003:T112 (the owner's Q-B (a)): a postponed session, as an agreed cancellation.
  'postponed',
]);

/** The two cancellations, never disputed (FR-473), so without a dispute window. */
export const UNDISPUTABLE: ReadonlySet<CompletionSession['status']> = new Set([
  'cancelled_by_agreement',
  'cancelled_by_admin',
  // 003:T112 (the owner's Q-B (a)): a postponed session, as an agreed cancellation.
  'postponed',
]);

/** The outcomes that owe a remedy (FR-462). */
const OWES_REMEDY: ReadonlySet<CompletionSession['status']> = new Set([
  'teacher_no_show',
  'both_no_show',
  'cancelled_by_agreement',
  // 003:T112 (the owner's Q-B (a)): a postponed session, as an agreed cancellation.
  'postponed',
]);

/** A remedy not yet final (data-model.md §3, "An open remedy"), `frozen` included. */
const OPEN_REMEDY: ReadonlySet<RemedyStatus> = new Set(OPEN_REMEDY_STATUSES);

/** What completion reads, each on the caller's transaction with no lock. */
export interface CompletionStore {
  sessionsOf(tx: Transaction, enrollmentId: string): Promise<readonly CompletionSession[]>;
  /** T113: each of its sessions an administrator decided on, and when (this file's head). */
  rulingsOf(
    tx: Transaction,
    enrollmentId: string,
  ): Promise<readonly { readonly scheduledEndAt: Date; readonly ruledAt: Date }[]>;
  /** Whether a `student_suspended` compensation case is open on the enrollment (moderation's). */
  studentSuspendedCaseOpen(tx: Transaction, enrollmentId: string): Promise<boolean>;
  /** Whether an `admin_cancellation` compensation case is open on the enrollment (Q3 (a)). */
  adminCancellationCaseOpen(tx: Transaction, enrollmentId: string): Promise<boolean>;
  /** T071: whether a `teacher_suspended` compensation case is open on it (the pause). */
  teacherSuspendedCaseOpen(tx: Transaction, enrollmentId: string): Promise<boolean>;
  /**
   * 006:T015 (Q-6 (a)): whether a `slot_unavailable` or `party_restricted` case is open on it, the
   * two the confirm step opens when a paid programme order's generation is refused.
   */
  generationCaseOpen(tx: Transaction, enrollmentId: string): Promise<boolean>;
}

/** 006:T015 (Q-6 (a)): the cases a refused generation of a paid programme order opens. */
const GENERATION_CASES = ['slot_unavailable', 'party_restricted'] as const;

const completionStore: CompletionStore = {
  sessionsOf: completionSessionsOf,
  rulingsOf: async (tx, enrollmentId) => {
    const rulings: { scheduledEndAt: Date; ruledAt: Date }[] = [];
    // One query at a time on the one transaction; only the sessions an administrator settled.
    for (const { id, scheduledEndAt, adminSettledAt } of await adminSettledSessionsOf(
      tx,
      enrollmentId,
    )) {
      // A ruling's own instant, which its revision never moves, as `disputes.revise` reads it.
      const ruled = (await sessionDisputesOfSession(tx, id)).findLast(
        ({ status }) => status === 'resolved',
      );
      rulings.push({ scheduledEndAt, ruledAt: ruled?.resolvedAt ?? adminSettledAt });
    }
    return rulings;
  },
  studentSuspendedCaseOpen: async (tx, enrollmentId) =>
    (await openCaseOf(tx, enrollmentId, 'student_suspended')) !== null,
  adminCancellationCaseOpen: async (tx, enrollmentId) =>
    (await openCaseOf(tx, enrollmentId, 'admin_cancellation')) !== null,
  teacherSuspendedCaseOpen: async (tx, enrollmentId) =>
    (await openCaseOf(tx, enrollmentId, 'teacher_suspended')) !== null,
  generationCaseOpen: async (tx, enrollmentId) => {
    // One query at a time on the one transaction (PR #156 r1 nit: pg's «already executing» warning).
    for (const reason of GENERATION_CASES) {
      if ((await openCaseOf(tx, enrollmentId, reason)) !== null) return true;
    }
    return false;
  },
};

export interface Completion {
  /**
   * Completes the enrollment when FR-449's conditions hold (this file's head), on the caller's
   * transaction after the enrollment's lock; whether it was completed now, for the caller's one
   * line «Enrollment completed» (this file's head, THE LOG).
   */
  completeIfDue(tx: Transaction, enrollmentId: string): Promise<boolean>;
}

/** Whether every session is settled and not frozen, and none awaits or holds an open remedy. */
function settledAndOwesNothing(sessions: readonly CompletionSession[]): boolean {
  return sessions.every(
    ({ status, remedyStatus }) =>
      SETTLED.has(status) &&
      (remedyStatus === undefined ? !OWES_REMEDY.has(status) : !OPEN_REMEDY.has(remedyStatus)),
  );
}

/** The latest scheduled end among the sessions that can be disputed; null when there is none. */
function lastDisputableEnd(sessions: readonly CompletionSession[]): Date | null {
  let last: Date | null = null;
  for (const { status, scheduledEndAt } of sessions) {
    if (UNDISPUTABLE.has(status)) continue;
    if (last === null || scheduledEndAt > last) last = scheduledEndAt;
  }
  return last;
}

/** 006:T010: the states in which a programme is never completed (R-501 V-1). */
const PROGRAMME_NOT_DUE: ReadonlySet<ProgrammeTerms['state']> = new Set([
  'awaiting_offer',
  'offered',
  'paused',
]);

/**
 * 006:T010 of specs/006-programme (FR-712; research R-501 V-1; B-P2's conflict check, Q-8 (a)): a
 * programme completes only when fully paid (`months_paid` = `month_count`, or `in_full`) and not
 * `awaiting_offer`, `offered` or `paused`. Its months are generated one paid month at a time, so
 * every row that exists may be settled with a month unpaid; and the assessment alone, awaiting its
 * offer, is never completed 72 h after session 1 (B-P1's W6). Read with no lock under the
 * enrollment's, since every writer of the row takes `programmes` before `enrollments` (kernel.md,
 * 006:T006): a payment only raises `months_paid`, a pause or an offer only moves a programme not
 * fully paid, and a close or a reopen also moves this enrollment, whose row the caller holds; so a
 * stale read only postpones a completion, never makes a wrong one.
 */
function programmeMayComplete({ state, monthCount, monthsPaid, paymentPlan }: ProgrammeTerms) {
  const fullyPaid = paymentPlan === 'in_full' || (monthCount !== null && monthsPaid === monthCount);
  return fullyPaid && !PROGRAMME_NOT_DUE.has(state);
}

/** Completion over the enrollment side, the dispute window read when the rest already holds. */
export function createCompletion({
  enrollments,
  settings,
  clock = clockTimestamp,
  store = completionStore,
}: {
  readonly enrollments: Pick<EnrollmentSide, 'enrollmentFor' | 'complete'>;
  readonly settings: SettingsReader;
  /** The database's clock on the call's transaction (Q3); `clockTimestamp` in production. */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  readonly store?: CompletionStore;
}): Completion {
  return {
    completeIfDue: async (tx, enrollmentId) => {
      const terms = await enrollments.enrollmentFor(tx, enrollmentId);
      if (terms?.status !== 'confirmed') return false;
      if (terms.programme !== undefined && !programmeMayComplete(terms.programme)) return false;
      const sessions = await store.sessionsOf(tx, enrollmentId);
      if (sessions.length === 0 || !settledAndOwesNothing(sessions)) return false;
      const lastEnd = lastDisputableEnd(sessions);
      if (lastEnd !== null) {
        const hours = await settings.read(DISPUTE_WINDOW_SETTING, disputeWindowHours);
        const at = await clock(tx);
        if (at.getTime() < new Date(addHours(lastEnd, hours)).getTime()) return false;
        const rulings = await store.rulingsOf(tx, enrollmentId);
        if (rulings.length > 0) {
          const window = {
            disputeWindowHours: hours,
            rulingRevisionHours: await settings.read(RULING_REVISION_SETTING, rulingRevisionHours),
          };
          if (rulings.some((ruling) => at < rulingClosesAt(ruling, window))) return false;
        }
      }
      if (await store.studentSuspendedCaseOpen(tx, enrollmentId)) return false;
      if (await store.adminCancellationCaseOpen(tx, enrollmentId)) return false;
      if (await store.teacherSuspendedCaseOpen(tx, enrollmentId)) return false;
      // 006:T015 (Q-6 (a)): a programme whose paid sessions were never generated waits for its case.
      if (terms.programme !== undefined && (await store.generationCaseOpen(tx, enrollmentId))) {
        return false;
      }
      return enrollments.complete(tx, enrollmentId);
    },
  };
}
