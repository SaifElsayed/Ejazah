// 006:T026 of specs/006-programme (B-FA; SRS DEC-115; FR-739, FR-741, FR-742, FR-744; ERD §15
// rule 89): booking's counts of the free assessments, each on the caller's transaction. Counted
// means a programme naming the offer with no return (rule 89); a free booking's instant is its
// enrollment's `confirmed_at`, written by the free confirm. Queries only: the rules and the locks
// are `free-assessment.service.ts`'.
import type { PackageTrack } from '@ijazah/contracts';

import type { Transaction } from '../../platform/db/prisma.repository.js';

type Client = Pick<Transaction, 'programme'>;

/** The student's counted free assessments in the offer, and when the last of them was booked. */
export async function countedOf(
  tx: Client,
  offerId: string,
  studentUserId: string,
): Promise<{ readonly count: number; readonly lastBookedAt: Date | null }> {
  const rows = await tx.programme.findMany({
    where: {
      freeOfferId: offerId,
      freeReturnedAt: null,
      enrollment: { studentUserId, deletedAt: null },
    },
    select: { enrollment: { select: { confirmedAt: true } } },
  });
  const booked = rows.flatMap(({ enrollment }) =>
    enrollment.confirmedAt === null ? [] : [enrollment.confirmedAt.getTime()],
  );
  return {
    count: rows.length,
    lastBookedAt: booked.length === 0 ? null : new Date(Math.max(...booked)),
  };
}

/** The track's free assessments booked in `[from, to)` and not returned (the daily cap, FR-742). */
export function bookedOnTrackBetween(
  tx: Client,
  track: PackageTrack,
  window: { readonly from: Date; readonly to: Date },
): Promise<number> {
  return tx.programme.count({
    where: {
      assessmentKind: 'free',
      track,
      freeReturnedAt: null,
      enrollment: { confirmedAt: { gte: window.from, lt: window.to }, deletedAt: null },
    },
  });
}

/** Marks a just-started programme's assessment free on the offer (rule 89: both set together). */
export async function markFreeAssessment(
  tx: Client,
  enrollmentId: string,
  offerId: string,
): Promise<void> {
  await tx.programme.update({
    where: { enrollmentId },
    data: { assessmentKind: 'free', freeOfferId: offerId },
  });
}
