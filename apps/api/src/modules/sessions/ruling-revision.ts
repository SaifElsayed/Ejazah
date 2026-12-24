// T059 of specs/004-sessions/tasks.md (SRS FR-DISPUTE-7; FR-472; research R-308, «A ruling's
// revision»; contracts/admin-surface.md, `disputes.revise` and `disputes.get`'s `revisable`): whether
// a session dispute's ruling may be revised now, read when shown and never stored (R-DB-4), the one
// function `disputes.revise` answers under its locks and `disputes.get` reads with none, so the
// panel's button and the procedure cannot disagree.
//
// R-308's conditions: the dispute is resolved and no dispute of the session is open; the session
// still holds a ruling's outcome (`done` or a no-show), not reclassified to the review queue since;
// its dispute window open (the scheduled end plus `dispute_window_hours`, open until that instant and
// closed from it, as `outcome-correction.ts` and completion read it); no remedy exists for it; and the
// dispute is the session's last resolved one. The order, as T059's note (F2) orders the correction:
// what the session is (under review, disputed), then when (the window, then a remedy), and a later
// ruling last, so a ruling past its window reads final.
//
// 003:T131 of specs/003-booking (SRS DEC-111, FR-DISPUTE-7 as amended; the owner's Q-8d (a) of
// 2026-11-29, «not started» = before the make-up session's own `scheduled_start_at`): the remedy is
// offered at once now, so «no remedy exists» reads «its make-up has not started». A revision is
// admitted until the sooner of the window's end (`scheduled_end_at` + `dispute_window_hours`, 72) and
// the make-up's `scheduled_start_at`, never counted from the remedy's offer: `RULING_FINAL`, cause
// `makeup_started`. Example: a session Mon 18:00–18:45 with its make-up booked Wed 20:00 is revisable
// until Wed 20:00; with the make-up on Fri, until Thu 18:45.
//
// 004:T113 (SRS DEC-196): and until `ruling_revision_hours` (24) after the ruling where that is later,
// however late it was given, by `ruling-revision-window.ts`: past the dispute window only while the
// enrollment runs (`enrollment_ended`) and no share that counts the session was released
// (`share_released`). Example: ruled on Fri 12:00, the same session is revisable until Sat 12:00.
import { finalCause, type FinalCause, type RevisionHours } from './ruling-revision-window.js';

/** A dispute of the session as the rule reads it. */
export interface RevisedDispute {
  readonly id: string;
  readonly status: 'open' | 'resolved' | 'dismissed';
  /** T113: the ruling's instant, which a revision never moves. */
  readonly resolvedAt?: Date | null;
}

/** What the rule reads of the session and its disputes. */
export interface RevisableRuling {
  /** The dispute to revise. */
  readonly dispute: RevisedDispute;
  /** Every session dispute of the session, the revised one included. */
  readonly disputes: readonly RevisedDispute[];
  readonly status: string;
  readonly scheduledEndAt: Date;
  /** 003:T131: the session's make-up's start; null while none is booked. */
  readonly makeupStartsAt: Date | null;
  /** T113 (`ChangeableOutcome`): absent where the caller does not know them. */
  readonly enrollmentRunning?: boolean;
  readonly shareReleased?: boolean;
}

/** Why a revision is refused. */
export type RevisionRefusal =
  | { readonly code: 'SESSION_UNDER_REVIEW' }
  | { readonly code: 'DISPUTE_OPEN' }
  | { readonly code: 'RULING_FINAL'; readonly cause: FinalCause }
  | { readonly code: 'RULING_SUPERSEDED' };

const UNDER_REVIEW: ReadonlySet<string> = new Set(['under_threshold', 'provider_outage']);

/** The revision's refusal at `now`, or null when it is admitted (this file's head). */
export function revisionRefusal(
  ruling: RevisableRuling,
  window: RevisionHours & { readonly now: Date },
): RevisionRefusal | null {
  if (UNDER_REVIEW.has(ruling.status)) return { code: 'SESSION_UNDER_REVIEW' };
  if (
    ruling.dispute.status === 'open' ||
    ruling.status === 'disputed' ||
    ruling.disputes.some(({ status }) => status === 'open')
  ) {
    return { code: 'DISPUTE_OPEN' };
  }
  const cause = finalCause({ ...ruling, ruledAt: ruling.dispute.resolvedAt ?? null }, window);
  if (cause !== null) return { code: 'RULING_FINAL', cause };
  const later = ruling.disputes.some(
    ({ id, status }) => id > ruling.dispute.id && status === 'resolved',
  );
  if (later) return { code: 'RULING_SUPERSEDED' };
  return null;
}
