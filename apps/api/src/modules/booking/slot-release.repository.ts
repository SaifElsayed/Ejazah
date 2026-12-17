// T070 of specs/004-sessions (FR-503; SRS FR-CANCEL-9): the release's reads and its one write of
// `enrollments`, on the caller's transaction. No lock is taken here: the service takes the kernel's
// locks in kernel.md's order before it reads the enrollment again and writes (T005's rule 1).
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { EnrollmentCancellationReason } from './enrollment-events.repository.js';
import { enrollmentTimes } from './enrollment-slots.repository.js';

/** What the release reads of an enrollment: its slot and teacher, its closing and its release. */
export interface HeldEnrollment {
  readonly id: string;
  readonly teacherUserId: string;
  readonly slotId: string;
  /**
   * 006:T039 (ADR 0028 D1): every weekly time it holds, current or replaced and still held, each
   * once; absent (a spec's row) read as `[slotId]`.
   */
  readonly slotIds?: readonly string[];
  readonly status:
    'pending_payment' | 'confirmed' | 'completed' | 'terminated_no_show' | 'cancelled';
  /** Set once a payment confirmed it (R-HONEST-1); a closing that can be held was confirmed. */
  readonly confirmedAt: Date | null;
  /** The last cancellation's reason while `cancelled`; null otherwise (a restore clears it). */
  readonly cancellationReason: EnrollmentCancellationReason | null;
  readonly slotReleasedAt: Date | null;
  /** 004:T098 (DEC-155): whether it is a programme, whose end is final. */
  readonly programme: boolean;
}

/**
 * The enrollment, with no lock; null when there is none (a soft-deleted one left out, T148).
 * 006:T039: with its weekly times through booking's reader, `enrollments.slot_id` alone for an
 * enrollment with no row yet.
 */
export async function heldEnrollmentOf(
  tx: Transaction,
  id: string,
): Promise<HeldEnrollment | null> {
  const row = await tx.enrollment.findUnique({
    where: { id },
    select: {
      id: true,
      teacherUserId: true,
      slotId: true,
      status: true,
      confirmedAt: true,
      cancellationReason: true,
      slotReleasedAt: true,
      programme: { select: { enrollmentId: true } },
    },
  });
  if (row === null) return null;
  const { current, held } = await enrollmentTimes(tx, id);
  const slotIds = [...new Set([...current, ...held].map(({ slotId }) => slotId))];
  return {
    ...row,
    slotIds: slotIds.length === 0 ? [row.slotId] : slotIds,
    programme: row.programme !== null,
  };
}

/**
 * Writes `slot_released_at` once, `WHERE slot_released_at IS NULL`; whether it did. The caller holds
 * the enrollment's lock and read it again under it, so the condition only guards a second writer.
 */
export async function markSlotReleased(tx: Transaction, id: string, at: Date): Promise<boolean> {
  const { count } = await tx.enrollment.updateMany({
    where: { id, slotReleasedAt: null },
    data: { slotReleasedAt: at },
  });
  return count === 1;
}

/** 006:T047: an enrollment of the student on the package since a month's end, as its release reads it. */
export interface LaterEnrollment {
  readonly status: HeldEnrollment['status'];
  /** Its programme's state; null with no programme. */
  readonly programmeState: 'awaiting_offer' | 'offered' | 'active' | 'paused' | 'closed' | null;
  /** Its current weekly times (`slot_id` and the current `enrollment_slots` rows). */
  readonly slotIds: readonly string[];
}

/**
 * 006:T047: the student's enrollments on the package other than the ended month, written at or after
 * `since` (`renewedAfter`'s rule, `renewals.repository.ts`), oldest first. Over
 * `enrollments_student_user_id_idx`; no lock.
 */
export async function enrollmentsSince(
  tx: Pick<Transaction, 'enrollment'>,
  ended: {
    readonly enrollmentId: string;
    readonly studentUserId: string;
    readonly packageId: string;
  },
  since: Date,
): Promise<readonly LaterEnrollment[]> {
  const rows = await tx.enrollment.findMany({
    where: {
      studentUserId: ended.studentUserId,
      packageId: ended.packageId,
      id: { not: ended.enrollmentId },
      createdAt: { gte: since },
    },
    orderBy: { id: 'asc' },
    select: {
      status: true,
      slotId: true,
      programme: { select: { state: true } },
      weeklyTimes: { where: { replacedAt: null }, select: { slotId: true } },
    },
  });
  return rows.map(({ status, slotId, programme, weeklyTimes }) => ({
    status,
    programmeState: programme?.state ?? null,
    slotIds: [...new Set([slotId, ...weeklyTimes.map((time) => time.slotId)])],
  }));
}
