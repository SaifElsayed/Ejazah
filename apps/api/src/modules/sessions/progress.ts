// T049 (FR-392, R-DB-4): an enrollment's progress, derived from its sessions on every read and stored
// nowhere. ERD `enrollments`: the sessions remaining are the snapshot's count less the sessions
// consumed, and consumed are `done` and `student_no_show` (SRS §3.8.3, FR-NOSHOW-1): a teacher's
// absence, both absent, a cancellation, a review or a dispute consumes nothing until it is settled
// so (FR-NOSHOW-2, FR-NOSHOW-6, FR-DISPUTE-4). The sessions module owns what a status means; booking
// hands in the snapshot's count. Pure: no clock is read, the caller passes `now`.
//
// A DISPUTED SESSION (T014; research R-308; the note under T014, K7). While a session is
// `disputed` its outcome is frozen beside the status, in `outcome_under_dispute`, and that is what
// counts: consumed when it is `done` or `student_no_show`, not when it is another or not yet written
// (a dispute raised before the evaluation). So the «remaining» of Phase 2's lists counts a disputed
// session by its frozen outcome.
import type { SessionStatus } from '@ijazah/contracts';

import type { EnrollmentSessionRow } from './sessions.repository.js';

/** The statuses that consume a session from the package (SRS §3.8.3). */
const CONSUMED: ReadonlySet<SessionStatus> = new Set(['done', 'student_no_show']);

/** The session's outcome as it stands: its status, or a disputed one's frozen outcome (none before the evaluation). */
export function recordedOutcomeOf({
  status,
  outcomeUnderDispute,
}: Pick<EnrollmentSessionRow, 'status' | 'outcomeUnderDispute'>): SessionStatus | undefined {
  return status === 'disputed' ? outcomeUnderDispute : status;
}

/**
 * Whether the session is consumed: by its status, a disputed one by its frozen outcome. 003:T140 B5
 * (the owner's (ب) of 2026-12-13): exported through the module's entry, so booking's lists answer
 * each session's `counts` by this one rule and the details' bar counts as «remaining» does.
 */
export function sessionConsumed(
  session: Pick<EnrollmentSessionRow, 'status' | 'outcomeUnderDispute'>,
): boolean {
  const outcome = recordedOutcomeOf(session);
  return outcome !== undefined && CONSUMED.has(outcome);
}

/** Where an enrollment stands: `next` and `last` absent while it has no such session. */
export interface SessionProgress {
  /** The earliest scheduled session not yet over, the one in progress included. */
  readonly next?: EnrollmentSessionRow;
  /** The final session by sequence number. */
  readonly last?: EnrollmentSessionRow;
  /** The scheduled sessions not yet over. */
  readonly upcoming: number;
  /** The sessions consumed. */
  readonly completed: number;
  /** The snapshot's count less those consumed, never below none. */
  readonly remaining: number;
}

/** The progress of one enrollment's `sessions` at `now`, for a package of `sessionCount`. */
export function sessionProgress(
  sessions: readonly EnrollmentSessionRow[],
  { sessionCount, now }: { readonly sessionCount: number; readonly now: Date },
): SessionProgress {
  const ahead = sessions
    .filter(({ status, endsAt }) => status === 'scheduled' && endsAt.getTime() > now.getTime())
    .toSorted((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const completed = sessions.filter(sessionConsumed).length;
  const last = sessions.reduce<EnrollmentSessionRow | undefined>(
    (latest, one) =>
      latest === undefined || one.sequenceNumber > latest.sequenceNumber ? one : latest,
    undefined,
  );
  const [next] = ahead;
  return {
    ...(next === undefined ? {} : { next }),
    ...(last === undefined ? {} : { last }),
    upcoming: ahead.length,
    completed,
    remaining: Math.max(0, sessionCount - completed),
  };
}
