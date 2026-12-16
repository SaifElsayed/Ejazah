// T033 (FR-363, FR-PAYG-6, ADR 0010 D7; the owner's decision of 2026-11-03): what booking's release
// of a hold needs of an enrollment's gateway orders, answered by the module that owns them, since
// booking never reads a `payments` row (R-API-6) and never imports this module (R-208). Whether one
// order is `paid` (the enrollment then stays awaiting payment, for `confirm-enrollment`), and
// whether the last one failed (an expiry then cancels it `payment_failed`, else `payment_expired`).
//
// THE LOCK (T005's rules 1 and 2). The caller holds the enrollments' rows; this finds their orders,
// locks them in one `lockRows(tx, 'payments', ids)` call in id order, and reads their state again
// under the lock. An order cannot be added meanwhile: its insert references a locked enrollment.
import { piasters } from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockRows } from '../../platform/db/row-lock.js';
import type { OrderStanding } from '../booking/index.js';
import type { PaidAddition } from '../pricing/index.js';

/**
 * Of `enrollmentIds`, each one's order standing; an enrollment with no order is absent. Expects the
 * caller to hold the enrollments' locks; takes the orders' after them.
 */
export async function orderStandingsOf(
  tx: Transaction,
  enrollmentIds: readonly string[],
): Promise<ReadonlyMap<string, OrderStanding>> {
  const standings = new Map<string, OrderStanding>();
  if (enrollmentIds.length === 0) return standings;
  const where = { enrollmentId: { in: [...enrollmentIds] } };
  const found = await tx.payment.findMany({ where, orderBy: { id: 'asc' }, select: { id: true } });
  if (found.length === 0) return standings;
  await lockRows(
    tx,
    'payments',
    found.map(({ id }) => id),
  );
  const orders = await tx.payment.findMany({
    where,
    orderBy: { id: 'asc' },
    select: { enrollmentId: true, status: true },
  });
  // In id order, a UUIDv7's creation order, so the last order an enrollment meets is its latest.
  for (const { enrollmentId, status } of orders) {
    const paid = standings.get(enrollmentId)?.paid === true || status === 'paid';
    standings.set(enrollmentId, { paid, lastFailed: status === 'failed' });
  }
  return standings;
}

/**
 * 006:T057 (SRS DEC-153; FR-814): what the platform added for each enrollment on the orders its
 * student paid, the assessment's apart; one with no such order is absent. A refunded order counts too:
 * its addition may have been paid to the teacher before the refund, and a use given back for it would
 * let the platform add more than the limit it was shown. Read on the caller's transaction; the caller
 * holds the enrollments, so no order is added meanwhile.
 */
export async function paidAdditionsOf(
  tx: Transaction,
  enrollmentIds: readonly string[],
): Promise<ReadonlyMap<string, PaidAddition>> {
  const additions = new Map<string, PaidAddition>();
  if (enrollmentIds.length === 0) return additions;
  const rows = await tx.payment.groupBy({
    by: ['enrollmentId', 'kind'],
    where: { enrollmentId: { in: [...enrollmentIds] }, status: { in: ['paid', 'refunded'] } },
    _sum: { teacherTopupPiasters: true },
  });
  for (const { enrollmentId, kind, _sum } of rows) {
    const before = additions.get(enrollmentId);
    const sum_piasters = Number(_sum.teacherTopupPiasters ?? 0n);
    const assessment = kind === 'assessment' ? sum_piasters : 0;
    additions.set(enrollmentId, {
      assessment_piasters: piasters((before?.assessment_piasters ?? 0) + assessment),
      package_piasters: piasters((before?.package_piasters ?? 0) + sum_piasters - assessment),
    });
  }
  return additions;
}
