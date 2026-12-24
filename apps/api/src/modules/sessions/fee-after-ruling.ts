// 006:T079 of specs/006-programme (SRS DEC-183): the assessment's fee once an administrator's ruling, its
// revision or a correction (`dispute-resolution.service.ts`, `revision.service.ts`) says the student did
// not miss the session recorded as missed. While the request runs nothing is owed: the offer may still
// come. Closed for want of an offer before the ruling, the close kept the fee, and booking opens the
// case that asks for it back (`AssessmentSide.openFeeCaseAfterRuling`), on the ruling's transaction.
//
// THE CASE THE RULING ITSELF CLOSED (PR #188's second review, finding 1). The close leaves the fee to a
// case already open on it, the system's for want of a make-up time among them. A ruling that owes no
// make-up dismisses that case (`settleAfterRuling`), so the fee is asked for in its own. Only after such a
// close: a teacher's dropout opens a case that showed the fee while he was recorded absent, and decided it.
//
// THE REVIEW (PR #187's third review, finding 1). An outage recorded after the close moves the missed
// assessment to the review, whose outcome is the first to say what the close could not: every outcome but
// the student's absence asks the fee back. The absence it replaced is no longer on the session, so the
// case's own history decides: one opened before, open or decided, is never opened twice.
//
// ANY LESSON OF AN ENDED ENROLLMENT (006:T084, SRS DEC-203; PR #188's first review, follow-up 2). The end
// owes the student the lessons not taken. A ruling that says one counted as taken was not adds its price,
// and once the case of the end is closed no one is asked for it: booking opens the case for it
// (`EnrollmentSide.openEndCaseAfterRuling`), after the assessment's own step, whose case shows the same.
// After a review too, as often as a lesson is owed: the fee is one sum, the lessons are many.
import type { SessionStatus } from '@ijazah/contracts';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { AssessmentSide } from './assessment-not-held.port.js';
import type { EnrollmentSide } from './enrollment-side.port.js';

/** Booking's half of the port; absent where nothing is bound (a spec). */
export type FeeAfterRuling = Partial<
  Pick<AssessmentSide, 'openFeeCaseAfterRuling' | 'feeCaseOpen'> &
    Pick<EnrollmentSide, 'openEndCaseAfterRuling' | 'endCaseOpen'>
>;

/** Whether the lesson counts as taken by that outcome, so what the end owes leaves it out. */
const isTaken = (outcome: SessionStatus | null): boolean =>
  outcome === 'done' || outcome === 'student_no_show';

/** An outcome moved by a ruling, its revision or a correction. */
interface Moved {
  readonly enrollmentId: string;
  readonly was: SessionStatus | null;
  readonly outcome: SessionStatus;
  /** The system's case the ruling dismissed (`RulingSettled.closedCaseId`); it may have decided the fee. */
  readonly closedCaseId?: string | null;
}

/**
 * Asks the fee back where the outcome moved off `student_no_show`, or where the ruling dismissed the case
 * that was to decide it, and a lesson's price where the outcome moved off one that takes the lesson; called
 * once the outcome is written and settled.
 */
export async function settleFeeAfterRuling(
  tx: Transaction,
  enrollments: FeeAfterRuling,
  { enrollmentId, was, outcome, closedCaseId = null }: Moved,
): Promise<void> {
  if (outcome !== 'student_no_show') {
    if (was === 'student_no_show') await enrollments.openFeeCaseAfterRuling?.(tx, enrollmentId);
    else if (closedCaseId !== null) {
      await enrollments.openFeeCaseAfterRuling?.(tx, enrollmentId, { onlyNoOffer: true });
    }
  }
  if (isTaken(was) && !isTaken(outcome)) {
    await enrollments.openEndCaseAfterRuling?.(tx, enrollmentId);
  }
}

/**
 * Whether an outcome moved back to `student_no_show` leaves the case that asks for the fee open: the fee
 * is the teacher's by the rule again, and an administrator closes the case.
 */
export async function feeCaseLeftOpen(
  tx: Transaction,
  enrollments: FeeAfterRuling,
  { enrollmentId, was, outcome }: Moved,
): Promise<boolean> {
  if (outcome !== 'student_no_show' || was === 'student_no_show') return false;
  return (await enrollments.feeCaseOpen?.(tx, enrollmentId)) ?? false;
}

/** Whether an outcome moved back to one that takes the lesson leaves the case for its price open. */
export async function endCaseLeftOpen(
  tx: Transaction,
  enrollments: FeeAfterRuling,
  { enrollmentId, was, outcome }: Moved,
): Promise<boolean> {
  if (isTaken(was) || !isTaken(outcome)) return false;
  return (await enrollments.endCaseOpen?.(tx, enrollmentId)) ?? false;
}

/** Asks the fee back once the review of a session under it is settled (this file's head). */
export async function settleFeeAfterReview(
  tx: Transaction,
  enrollments: FeeAfterRuling,
  { enrollmentId, outcome }: { readonly enrollmentId: string; readonly outcome: SessionStatus },
): Promise<void> {
  if (outcome === 'student_no_show') return;
  await enrollments.openFeeCaseAfterRuling?.(tx, enrollmentId, { onlyFirst: true });
  if (!isTaken(outcome)) {
    await enrollments.openEndCaseAfterRuling?.(tx, enrollmentId);
  }
}
