// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-761; the conflict check's §2.2a):
// booking's query for `booking.programme.bookAgain`, on the caller's transaction. Queries only;
// `book-again.service.ts` holds the rule.
//
// Bounded: a student's programmes with one teacher are few (one per package they booked with that
// teacher), read by the enrollments' `student_user_id` index and the programmes' primary key.
import type { Transaction } from '../../platform/db/prisma.repository.js';

/**
 * The enrollment ids of the programmes, any kind and any state, of `studentUserId` with
 * `teacherUserId`, a soft-deleted enrollment left out, by id: the ones whose session 1 may have been
 * delivered (`assessment_needed`'s question).
 */
export async function pairProgrammesOf(
  tx: Pick<Transaction, 'programme'>,
  studentUserId: string,
  teacherUserId: string,
): Promise<string[]> {
  const rows = await tx.programme.findMany({
    where: { enrollment: { studentUserId, teacherUserId, deletedAt: null } },
    orderBy: { enrollmentId: 'asc' },
    select: { enrollmentId: true },
  });
  return rows.map(({ enrollmentId }) => enrollmentId);
}
