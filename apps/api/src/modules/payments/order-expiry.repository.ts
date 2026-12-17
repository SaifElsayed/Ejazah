// T040 (FR-364, FR-PAYG-6, R-215; ARCHITECTURE §8.1; PR #109's review, M2 and round 2 N1): what the
// `expire-pending-payments` sweep reads and writes of payments' rows, each on the caller's
// transaction.
//
// MARKING AN ORDER EXPIRED. A `created` order past its `expires_at` (written at its creation, FR-355)
// moves to `expired`, and its hosted page's address, kept only while the order is `created`, is
// cleared, as every move clears it (data-model §2.4). The orders' rows are locked first, in id order
// in one statement (T005's rule 2, payments last in the order and nothing taken after them), and the
// move is one conditional update that reads the status and the expiry again under the lock (rule 1):
// an order a paid event moved meanwhile is left as it is. The enrollment is not locked: nothing of it
// is read or written, and the webhook's branch, which takes the enrollment and then the order, only
// ever waits here, never the other way round (the lock-order note under T040).
//
// A PAID ORDER TO HAND ON. A page, in id order, of the `paid` orders whose first `paid` event was
// recorded (`payment_events.created_at`, the database's clock, as the confirm job reads it) at or
// before the caller's instant and that the confirm job has not confirmed, whatever the enrollment's
// status (T146; SRS FR-PAYG-19), with each one's enrollment; read with no lock, the job deciding
// under its own. Confirmed: a programme's order by its own marker (`confirmed_at`, which the job
// writes whatever it settles); a `package` order by the `confirmed` event that names it, the one the
// job reads, the marker being never written for it. T083's promise stands: an order confirmed is not
// read, so a run's work does not grow with every order the platform takes. Which of the orders read a
// case covers is moderation's answer, asked through its entry by the sweep.
//
// 006:T014 (SRS DEC-110, DEC-113; Q-1 (a)): an automatic charge's order is never expired here; the
// automatic charge's inquiry (`automatic-charge.ts`) asks the gateway first and ends it.
//
// Every page is at most `limit` rows after the caller's cursor; no new index (R-DB-9): a page scans
// the orders by their primary key.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockRows } from '../../platform/db/row-lock.js';

type Client = Pick<Transaction, 'payment'>;

/** A `created` order's ids past their expiry at `at`, in id order after `after`, at most `limit`. */
export async function expiredOrderIds(
  tx: Client,
  at: Date,
  after: string | undefined,
  limit: number,
): Promise<readonly string[]> {
  const rows = await tx.payment.findMany({
    where: {
      status: 'created',
      // 006:T014 (SRS DEC-110, DEC-113): an automatic order is the inquiry's to end, never expired here.
      automatic: false,
      expiresAt: { lte: at },
      ...(after === undefined ? {} : { id: { gt: after } }),
    },
    orderBy: { id: 'asc' },
    take: limit,
    select: { id: true },
  });
  return rows.map(({ id }) => id);
}

/**
 * Marks those of `paymentIds` still `created` and past their expiry at `at` expired, clearing their
 * hosted page's address; locks the orders first (this file's head). The caller holds no lock after
 * the payments' place in T005's order.
 */
export async function markOrdersExpired(
  tx: Transaction,
  paymentIds: readonly string[],
  at: Date,
): Promise<void> {
  if (paymentIds.length === 0) return;
  const ids = [...new Set(paymentIds)].sort();
  await lockRows(tx, 'payments', ids);
  await tx.payment.updateMany({
    where: { id: { in: ids }, status: 'created', automatic: false, expiresAt: { lte: at } },
    data: { status: 'expired', checkoutUrlEncrypted: null },
  });
}

/**
 * A paid order not confirmed yet, its enrollment, and when its first paid event was recorded (as
 * `paidOrderOf`). T146: `marked` when the job marks the order itself once it settles it (every kind
 * but `package`), so no closed case has to say that it did.
 */
export interface PaidOrderRef {
  readonly paymentId: string;
  readonly enrollmentId: string;
  readonly paidRecordedAt: Date | null;
  readonly marked: boolean;
}

/**
 * A page of the `paid` orders whose paid event was recorded at or before `recordedBefore` and that the
 * confirm job has not confirmed (T083, T146; this file's head), in id order after `after`, at most
 * `limit`, each with its enrollment and its first paid event's record.
 */
export async function paidOrdersRecordedBefore(
  tx: Client,
  recordedBefore: Date,
  after: string | undefined,
  limit: number,
): Promise<readonly PaidOrderRef[]> {
  const rows = await tx.payment.findMany({
    where: {
      status: 'paid',
      enrollment: { deletedAt: null },
      OR: [
        { kind: { not: 'package' }, confirmedAt: null },
        { kind: 'package', enrollmentEvents: { none: { kind: 'confirmed' } } },
      ],
      events: { some: { eventType: 'paid', createdAt: { lte: recordedBefore } } },
      ...(after === undefined ? {} : { id: { gt: after } }),
    },
    orderBy: { id: 'asc' },
    take: limit,
    select: {
      id: true,
      enrollmentId: true,
      kind: true,
      events: {
        where: { eventType: 'paid' },
        orderBy: { createdAt: 'asc' },
        take: 1,
        select: { createdAt: true },
      },
    },
  });
  return rows.map(({ id, enrollmentId, kind, events }) => ({
    paymentId: id,
    enrollmentId,
    paidRecordedAt: events[0]?.createdAt ?? null,
    marked: kind !== 'package',
  }));
}
