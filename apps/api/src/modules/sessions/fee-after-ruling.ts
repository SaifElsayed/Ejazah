// 006:T079 of specs/006-programme (SRS DEC-183): the assessment's fee once an administrator's ruling, its
// revision or a correction (`dispute-resolution.service.ts`, `revision.service.ts`) says the student did
// not miss the session recorded as missed. While the request runs nothing is owed: the offer may still
// come. Closed for want of an offer before the ruling, the close kept the fee, and booking opens the
// case that asks for it back (`AssessmentSide.openFeeCaseAfterRuling`), on the ruling's transaction.
import type { SessionStatus } from '@ijazah/contracts';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { AssessmentSide } from './assessment-not-held.port.js';

/** Booking's half of the port; absent where nothing is bound (a spec). */
export type FeeAfterRuling = Partial<Pick<AssessmentSide, 'openFeeCaseAfterRuling'>>;

/** Asks the fee back where the outcome moved off `student_no_show`; called once it is written. */
export async function settleFeeAfterRuling(
  tx: Transaction,
  enrollments: FeeAfterRuling,
  {
    enrollmentId,
    was,
    outcome,
  }: {
    readonly enrollmentId: string;
    readonly was: SessionStatus | null;
    readonly outcome: SessionStatus;
  },
): Promise<void> {
  if (was !== 'student_no_show' || outcome === 'student_no_show') return;
  await enrollments.openFeeCaseAfterRuling?.(tx, enrollmentId);
}
