// 006:T039 (B-MW lane c1; ADR 0028 D1; SRS DEC-121; ERD §15 rule 95): an enrollment's weekly times,
// read from `enrollment_slots`, the one reader booking's and sessions' callers share.
import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';

/** One weekly time of an enrollment: a row of `enrollment_slots`. */
export interface EnrollmentTime {
  readonly id: string;
  readonly enrollmentId: string;
  readonly slotId: string;
  /** The slot's stored day, 0 = Sunday, read in the teacher's zone (rule 95). */
  readonly dayOfWeek: number;
  /** The order the student sees, 1 to 7. */
  readonly position: number;
  readonly replacedAt: Date | null;
  readonly heldUntilAt: Date | null;
  /**
   * 006:T042 (§H 59 (1); ERD changelog row 99): set when the student takes the time out of the next
   * month; it stays current to the month's end and is not carried into the renewal.
   */
  readonly leavesAt: Date | null;
}

/** A weekly time an enrollment is written with: its slot, the slot's stored day, its position. */
export interface NewEnrollmentTime {
  readonly slotId: string;
  readonly dayOfWeek: number;
  readonly position: number;
}

/**
 * Writes the enrollment's weekly times (006:T039, ADR 0028 D1), in one statement, on the caller's
 * transaction holding the slots' locks; the database refuses two on one day
 * (`enrollment_slots_one_per_day_key`, rule 95).
 */
export async function insertEnrollmentTimes(
  tx: Pick<Transaction, 'enrollmentSlot'>,
  enrollmentId: string,
  times: readonly NewEnrollmentTime[],
): Promise<void> {
  await tx.enrollmentSlot.createMany({
    data: times.map((time) => ({ enrollmentId, ...time })),
  });
}

/**
 * 006:T042 (§H 59 (1); ERD changelog row 99): the student's next-month removal written on the
 * enrollment's current times: `slotIds` leave at `at` (the month's end), the others are taken back
 * (`leaves_at` NULL). Two statements over `enrollment_slots_enrollment_id_idx`, on the caller's
 * transaction holding the enrollment's lock, which the renewal's opening takes too.
 */
export async function markLeavingTimes(
  tx: Pick<Transaction, 'enrollmentSlot'>,
  enrollmentId: string,
  leaving: { readonly slotIds: readonly string[]; readonly at: Date },
): Promise<void> {
  const ids = [...leaving.slotIds];
  await tx.enrollmentSlot.updateMany({
    where: { enrollmentId, replacedAt: null, slotId: { notIn: ids } },
    data: { leavesAt: null },
  });
  if (ids.length > 0) {
    await tx.enrollmentSlot.updateMany({
      where: { enrollmentId, replacedAt: null, slotId: { in: ids } },
      data: { leavesAt: leaving.at },
    });
  }
}

/** An enrollment's times: the current ones, and the replaced ones still held. */
export interface EnrollmentTimes {
  readonly current: readonly EnrollmentTime[];
  readonly held: readonly EnrollmentTime[];
}

/**
 * An enrollment's weekly times, on the caller's transaction and with no lock (a caller that decides
 * and writes locks the slots first, kernel.md): `current`, the rows no swap or removal replaced, in
 * the order the student sees them; `held`, the replaced rows still held against the database's clock
 * (`held_until_at` after it: the end of the last session still on the time, ADR 0028 D1), which stay
 * hidden from other students. One statement over `enrollment_slots_enrollment_id_idx`, bounded by
 * the enrollment's few rows; the clock is read only when a replaced row carries a hold.
 */
export async function enrollmentTimes(
  tx: Transaction,
  enrollmentId: string,
): Promise<EnrollmentTimes> {
  const rows: EnrollmentTime[] = await tx.enrollmentSlot.findMany({
    where: { enrollmentId },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      enrollmentId: true,
      slotId: true,
      dayOfWeek: true,
      position: true,
      replacedAt: true,
      heldUntilAt: true,
      leavesAt: true,
    },
  });
  const current = rows.filter(({ replacedAt }) => replacedAt === null);
  const replaced = rows.filter(
    ({ replacedAt, heldUntilAt }) => replacedAt !== null && heldUntilAt !== null,
  );
  if (replaced.length === 0) return { current, held: [] };
  const now = (await clockTimestamp(tx)).getTime();
  const held = replaced.filter(
    ({ heldUntilAt }) => heldUntilAt !== null && heldUntilAt.getTime() > now,
  );
  return { current, held };
}
