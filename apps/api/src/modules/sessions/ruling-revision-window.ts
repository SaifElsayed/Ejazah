// 004:T113 of specs/004-sessions/tasks.md (SRS DEC-196; FR-DISPUTE-7, FR-472 as amended): until when an
// administrator may change what an administrator decided on a session, the one rule
// `ruling-revision.ts` (a dispute's ruling), `outcome-correction.ts` (an outcome nobody disputed) and
// completion (`completion.service.ts`, which waits for it) read.
//
// Until the later of the session's dispute window's end and the ruling's own instant plus
// `ruling_revision_hours` (0: the dispute window alone), and never from its make-up's start. The
// ruling's instant: a dispute's `resolved_at`, which a revision never moves; for an outcome nobody
// disputed, `sessions.admin_settled_at`, which the review's decision and each correction write.
//
// PAST THE DISPUTE WINDOW it is open only while the enrollment still runs and no share that counts the
// session was released (`shareReleasedOn`); one not known (undefined) keeps the dispute window alone.
// Inside the dispute window neither is asked, as before: a ruling that ended its enrollment is revised
// there and `notUndone` says so (FR-DISPUTE-7).
import { addHours } from '@ijazah/time';

import type { ReleasedShare } from './ruling-revision.port.js';

/** What the window's end is read from. */
export interface DecidedOutcome {
  readonly scheduledEndAt: Date;
  /** The ruling's instant, or the administrator's last settlement's; null or absent for none. */
  readonly ruledAt?: Date | null;
}

/** An outcome an administrator may still change, as the window reads it. */
export interface ChangeableOutcome extends DecidedOutcome {
  /** 003:T131: the session's make-up's start; null while none is booked. */
  readonly makeupStartsAt: Date | null;
  /** Its enrollment is `confirmed`; absent where the caller does not know it. */
  readonly enrollmentRunning?: boolean;
  /** A release that counts the session was marked paid; absent where the caller does not know it. */
  readonly shareReleased?: boolean;
}

export interface RevisionHours {
  readonly disputeWindowHours: number;
  /** `ruling_revision_hours`; absent as 0, the dispute window alone. */
  readonly rulingRevisionHours?: number;
}

export type FinalCause = 'window_closed' | 'makeup_started' | 'enrollment_ended' | 'share_released';

const windowEnd = ({ scheduledEndAt }: DecidedOutcome, { disputeWindowHours }: RevisionHours) =>
  new Date(addHours(scheduledEndAt, disputeWindowHours));

/** The later of the dispute window's end and the ruling's instant plus the setting. */
export function rulingClosesAt(outcome: DecidedOutcome, hours: RevisionHours): Date {
  const closes = windowEnd(outcome, hours);
  const { rulingRevisionHours = 0 } = hours;
  if (outcome.ruledAt === undefined || outcome.ruledAt === null || rulingRevisionHours === 0) {
    return closes;
  }
  const ruled = new Date(addHours(outcome.ruledAt, rulingRevisionHours));
  return ruled > closes ? ruled : closes;
}

/** The instant from which it may be changed no more, as things are now: what the panel shows. */
export function changeableUntil(outcome: ChangeableOutcome, hours: RevisionHours): Date {
  const extended = outcome.enrollmentRunning === true && outcome.shareReleased === false;
  const closes = extended ? rulingClosesAt(outcome, hours) : windowEnd(outcome, hours);
  const { makeupStartsAt } = outcome;
  return makeupStartsAt !== null && makeupStartsAt < closes ? makeupStartsAt : closes;
}

/** Why it is final at `now`, or null while it may still be changed. */
export function finalCause(
  outcome: ChangeableOutcome,
  { now, ...hours }: RevisionHours & { readonly now: Date },
): FinalCause | null {
  if (now < changeableUntil(outcome, hours)) return null;
  if (now >= rulingClosesAt(outcome, hours)) return 'window_closed';
  const { makeupStartsAt } = outcome;
  if (makeupStartsAt !== null && now >= makeupStartsAt) return 'makeup_started';
  if (outcome.enrollmentRunning === false) return 'enrollment_ended';
  return outcome.shareReleased === true ? 'share_released' : 'window_closed';
}

/**
 * Whether a share counting the session was released: a release an administrator marked paid whose due
 * instant is at or after the session's dispute window's end. A release that falls due while the
 * enrollment runs (the ijazah half) is due as the window of the last session it counts closes
 * (payments' `share-release.rules.ts`), so a later session is none of it.
 */
export function shareReleasedOn(
  releases: readonly ReleasedShare[],
  session: DecidedOutcome,
  hours: RevisionHours,
): boolean {
  const closes = windowEnd(session, hours);
  return releases.some(({ markedAt, dueAt }) => markedAt !== null && dueAt >= closes);
}
