// 003:T149 as amended (the owner, 2026-12-23): booking's queries for the later months a Student went on
// to with the same Teacher after a recitation month, on the caller's transaction. Queries only, no
// lock; `went-on.service.ts` holds the rule.
import type { EnrollmentStatus } from '@ijazah/contracts';

import type { Transaction } from '../../platform/db/prisma.repository.js';

/** A recitation month with its two parties. */
interface PairMonth {
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
}

/** Of `enrollmentIds`, the recitation programmes' months, each with its parties. */
export async function recitationMonthsAmong(
  tx: Pick<Transaction, 'enrollment'>,
  enrollmentIds: readonly string[],
): Promise<readonly PairMonth[]> {
  if (enrollmentIds.length === 0) return [];
  const rows = await tx.enrollment.findMany({
    where: { id: { in: [...enrollmentIds] }, programme: { track: 'recitation' } },
    select: { id: true, studentUserId: true, teacherUserId: true },
  });
  return rows.map(({ id, ...pair }) => ({ enrollmentId: id, ...pair }));
}

/** A recitation enrollment of a pair. */
export interface LaterMonth {
  readonly id: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly createdAt: Date;
  readonly status: EnrollmentStatus;
  /** When its programme closed; null while it runs. */
  readonly closedAt: Date | null;
}

/**
 * The recitation enrollments of those Students with those Teachers, on any package, written at or
 * after `since`. Over `enrollments_student_user_id_idx`, as `notRenewedAmong` reads them.
 */
export async function laterMonthsSince(
  tx: Pick<Transaction, 'enrollment'>,
  months: readonly PairMonth[],
  since: Date,
): Promise<readonly LaterMonth[]> {
  const rows = await tx.enrollment.findMany({
    where: {
      studentUserId: { in: [...new Set(months.map(({ studentUserId }) => studentUserId))] },
      teacherUserId: { in: [...new Set(months.map(({ teacherUserId }) => teacherUserId))] },
      createdAt: { gte: since },
      programme: { track: 'recitation' },
    },
    select: {
      id: true,
      studentUserId: true,
      teacherUserId: true,
      createdAt: true,
      status: true,
      programme: { select: { closedAt: true } },
    },
  });
  return rows.map(({ programme, ...row }) => ({ ...row, closedAt: programme?.closedAt ?? null }));
}
