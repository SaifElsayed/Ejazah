// 003:T149 as amended (the owner, 2026-12-23): booking's queries for whether a Student went on with the
// same Teacher after a recitation month, on the caller's transaction. Queries only, no lock;
// `went-on.service.ts` holds the rule.
import type { EnrollmentStatus } from '@ijazah/contracts';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { RecitationMonth } from './renewals.repository.js';

/** Of `enrollmentIds`, the recitation programmes' months, each with its pair's package. */
export async function recitationMonthsAmong(
  tx: Pick<Transaction, 'enrollment'>,
  enrollmentIds: readonly string[],
): Promise<readonly RecitationMonth[]> {
  if (enrollmentIds.length === 0) return [];
  const rows = await tx.enrollment.findMany({
    where: { id: { in: [...enrollmentIds] }, programme: { track: 'recitation' } },
    select: { id: true, studentUserId: true, packageId: true },
  });
  return rows.map(({ id, ...pair }) => ({ enrollmentId: id, ...pair }));
}

/** An enrollment of a pair whose month was paid. */
export interface PaidMonth {
  readonly id: string;
  readonly studentUserId: string;
  readonly packageId: string;
  readonly createdAt: Date;
  readonly status: EnrollmentStatus;
  /** When its programme closed; null while it runs. */
  readonly closedAt: Date | null;
}

/**
 * The enrollments of those Students on those packages, written at or after `since`, whose month was
 * paid: `programmes.payment_plan`, NULL until the confirm step records the first payment of the offer
 * (an order of 0 at a 100 % discount goes through the same step). Over
 * `enrollments_student_user_id_idx`, as `notRenewedAmong` reads them.
 */
export async function paidMonthsSince(
  tx: Pick<Transaction, 'enrollment'>,
  months: readonly RecitationMonth[],
  since: Date,
): Promise<readonly PaidMonth[]> {
  const rows = await tx.enrollment.findMany({
    where: {
      studentUserId: { in: [...new Set(months.map(({ studentUserId }) => studentUserId))] },
      packageId: { in: [...new Set(months.map(({ packageId }) => packageId))] },
      createdAt: { gte: since },
      programme: { paymentPlan: { not: null } },
    },
    select: {
      id: true,
      studentUserId: true,
      packageId: true,
      createdAt: true,
      status: true,
      programme: { select: { closedAt: true } },
    },
  });
  return rows.map(({ programme, ...row }) => ({ ...row, closedAt: programme?.closedAt ?? null }));
}
