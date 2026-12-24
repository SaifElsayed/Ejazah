// 006:T080 of specs/006-programme (the owner, 2026-12-23: «لو مدفعش ده انا مقلتش عليه ان الخصم يتشال»; SRS
// DEC-186; FR-748, FR-761 as amended; ERD §15 rule 130): THE ASSESSMENT'S FEE STAYS THE STUDENT'S. A
// student who paid an assessment and did not go on, the offer declined or not paid in time, and later
// books the same teacher on the same track with no assessment, has its fee taken off that package, however
// late. 500 for the assessment and an offer of 5,000: 4,500 to pay, 5,000 in all, as one who paid in time.
//
// ONCE. A fee is carried by one open or paid programme at most, the table's own unique index (rule 130). A
// package that closes before any payment leaves it to the next one.
//
// WHEN. Looked for at the booking and, where none was free then, again as the offer is sent: the earlier
// offer may have lapsed in between. One refunded in between is dropped there, for another or for none.
// Both hold both accounts' locks, so two bookings of the pair never take one fee. After the offer it
// never changes: the price was shown.
//
// NOT CARRIED: a fee refunded, whole or in part (payments' `assessmentFeeKeptOf`); one the administration
// decides on (a teacher's refusal, a missing offer, an end by an administrator); another track's; a free
// assessment, which paid nothing. The teacher keeps the share of the assessment already released: the new
// order's is of what it charges, so nobody is paid twice.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { type FeePair, unusedFeesOf } from './carried-fee.repository.js';

/** Payments' read, handed in: the assessment's fee was paid and none of it refunded. */
export type AssessmentFeeKeptOf = (tx: Transaction, enrollmentId: string) => Promise<boolean>;

/** The earlier enrollment whose fee the pair's next package carries, or null; none where unbound. */
export async function carriedFeeOf(
  tx: Transaction,
  pair: FeePair,
  feeKept: AssessmentFeeKeptOf | undefined,
  unusedOf: typeof unusedFeesOf = unusedFeesOf,
): Promise<string | null> {
  if (feeKept === undefined) return null;
  // One read at a time on the one transaction, the last closed first.
  for (const enrollmentId of await unusedOf(tx, pair)) {
    if (await feeKept(tx, enrollmentId)) return enrollmentId;
  }
  return null;
}
