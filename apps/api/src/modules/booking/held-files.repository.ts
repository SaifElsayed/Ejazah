// T004 of specs/004-sessions/tasks.md (FR-487; research R-327): the parties of some people's
// enrollments, read for `heldFileOwnersAmong` (`held-files.service.ts`), on the caller's client with
// no lock. Over the two parties' plain indexes, a page at a time (T103).
import type { Transaction } from '../../platform/db/prisma.repository.js';

/** An enrollment and its two parties. */
export interface EnrollmentParties {
  readonly id: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
}

/**
 * One page of the enrollments `userIds` are a party of, in any status, in id order after `after`, at
 * most `limit`; a soft-deleted one left out (T148).
 */
export async function enrollmentPartiesAmong(
  tx: Pick<Transaction, 'enrollment'>,
  userIds: readonly string[],
  after: string | undefined,
  limit: number,
): Promise<EnrollmentParties[]> {
  if (userIds.length === 0) return [];
  return tx.enrollment.findMany({
    where: {
      ...(after === undefined ? {} : { id: { gt: after } }),
      OR: [{ studentUserId: { in: [...userIds] } }, { teacherUserId: { in: [...userIds] } }],
    },
    orderBy: { id: 'asc' },
    take: limit,
    select: { id: true, studentUserId: true, teacherUserId: true },
  });
}
