// T024 of specs/004-sessions/tasks.md (spec FR-439; research R-323 GAP-3; contracts/admin-surface.md,
// `sessions.monitor.get`'s `correctable`): whether an administrator's correction of an outcome nobody
// disputed would be admitted now, read when shown and never stored (R-DB-4). The one function T059's
// `sessions.review.revise` answers, so the panel's button and the procedure cannot disagree.
//
// FR-439's conditions: the session settled `done`, `student_no_show`, `teacher_no_show` or
// `both_no_show` (a `disputed` one has a dispute, an `under_threshold` or `provider_outage` one is
// under review, a `scheduled` or cancelled one is not settled); its dispute window open, the
// scheduled end plus `dispute_window_hours`, open until that instant and closed from it, as
// completion reads it (`completion.service.ts`); no remedy offered for it; and never disputed, a
// resolved dispute included (its ruling is revised by `disputes.revise` instead).
//
// 003:T131 of specs/003-booking (SRS DEC-111, FR-DISPUTE-7 as amended, FR-439's note; the owner's Q-8d
// (a) of 2026-11-29): «no remedy offered» reads «its make-up has not started», the sooner of the
// window's end and the make-up session's own `scheduled_start_at` (`RULING_FINAL`, `makeup_started`).
//
// 004:T113 (SRS DEC-196): an outcome an administrator settled (the review's decision after a breakdown,
// or an earlier correction: `admin_settled_at`) is corrected until `ruling_revision_hours` after it
// where that is later than the window, as a ruling is (`ruling-revision-window.ts`).
import { finalCause, type FinalCause, type RevisionHours } from './ruling-revision-window.js';

/** The outcomes a correction may replace. */
const CORRECTABLE_OUTCOMES: ReadonlySet<string> = new Set([
  'done',
  'student_no_show',
  'teacher_no_show',
  'both_no_show',
]);

/** A session as the correction decides on it. */
export interface CorrectableSession {
  readonly status: string;
  readonly scheduledEndAt: Date;
  /** 003:T131: the session's make-up's start; null while none is booked. */
  readonly makeupStartsAt: Date | null;
  readonly everDisputed: boolean;
  /** T113: when an administrator last settled the outcome; null or absent where none did. */
  readonly ruledAt?: Date | null;
  /** T113 (`ChangeableOutcome`): absent where the caller does not know them. */
  readonly enrollmentRunning?: boolean;
  readonly shareReleased?: boolean;
}

/**
 * Why a correction is refused (T059): `CONFLICT` `not_settled` (`scheduled` or cancelled),
 * `SESSION_UNDER_REVIEW`, `DISPUTE_OPEN`, `RULING_FINAL` (`finalCause`),
 * or `CONFLICT` `ruled` (a dispute of the session was resolved: `disputes.revise` revises it).
 */
export type CorrectionRefusal =
  | { readonly code: 'CONFLICT'; readonly cause: 'not_settled' | 'ruled' }
  | { readonly code: 'SESSION_UNDER_REVIEW' }
  | { readonly code: 'DISPUTE_OPEN' }
  | { readonly code: 'RULING_FINAL'; readonly cause: FinalCause };

const UNDER_REVIEW: ReadonlySet<string> = new Set(['under_threshold', 'provider_outage']);

/**
 * T059 (B39's conflict check, F2): the correction's refusal at `now`, or null when it is admitted,
 * in the note's order: what the session is (not settled, under review, disputed) before when (the
 * window, then a remedy), and a ruling last, so a ruling past its window reads final.
 */
export function correctionRefusal(
  session: CorrectableSession,
  window: RevisionHours & { readonly now: Date },
): CorrectionRefusal | null {
  if (UNDER_REVIEW.has(session.status)) return { code: 'SESSION_UNDER_REVIEW' };
  if (session.status === 'disputed') return { code: 'DISPUTE_OPEN' };
  if (!CORRECTABLE_OUTCOMES.has(session.status)) return { code: 'CONFLICT', cause: 'not_settled' };
  const cause = finalCause(session, window);
  if (cause !== null) return { code: 'RULING_FINAL', cause };
  if (session.everDisputed) return { code: 'CONFLICT', cause: 'ruled' };
  return null;
}

/** Whether the session's outcome may be corrected at `now`: no refusal (`correctionRefusal`). */
export function isCorrectable(
  session: CorrectableSession,
  window: RevisionHours & { readonly now: Date },
): boolean {
  return correctionRefusal(session, window) === null;
}
