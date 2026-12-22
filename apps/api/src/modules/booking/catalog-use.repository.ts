// T020 (R-207, FR-312, FR-318): booking's answers to catalog's `CatalogUse` port, bound in
// `main.ts`. Queries only, each on the caller's transaction, and no lock: the caller holds its
// locks before it asks (T005's rule 1, lock then read). A soft-deleted enrollment is left out by
// the client's extension (T148).
//
// Whether a slot is in use is R-205's occupancy since T026 (`slot-occupancy.service.ts`): an active
// hold or an enrollment `pending_payment`, or a `confirmed` one until its slot's release, the week
// after its last session plus `slot_release_buffer_weeks` (FR-BOOK-10).
import type { Transaction } from '../../platform/db/prisma.repository.js';

/**
 * Of `packageIds`, each package's live enrollments in any status and its `confirmed` ones (T018),
 * in one grouped statement, so a teacher's list asks once. A package with none is absent.
 */
export async function packageEnrollmentCounts(
  tx: Pick<Transaction, 'enrollment'>,
  packageIds: readonly string[],
): Promise<ReadonlyMap<string, { readonly total: number; readonly active: number }>> {
  const counts = new Map<string, { total: number; active: number }>();
  if (packageIds.length === 0) return counts;
  const groups = await tx.enrollment.groupBy({
    by: ['packageId', 'status'],
    where: { packageId: { in: [...packageIds] } },
    _count: { _all: true },
  });
  for (const { packageId, status, _count } of groups) {
    const held = counts.get(packageId) ?? { total: 0, active: 0 };
    held.total += _count._all;
    if (status === 'confirmed') held.active += _count._all;
    counts.set(packageId, held);
  }
  return counts;
}

/** Whether any enrollment, in any status, was made on the package. */
export async function packageHasEnrollment(
  tx: Pick<Transaction, 'enrollment'>,
  packageId: string,
): Promise<boolean> {
  const enrollment = await tx.enrollment.findFirst({
    where: { packageId },
    select: { id: true },
  });
  return enrollment !== null;
}

/** A confirmed enrollment meeting on a slot (002:T245). */
export interface SlotBookingRow {
  readonly slotId: string;
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
}

/**
 * 002:T245: of `slotIds`, the confirmed enrollments meeting on each, by the enrollment's own slot or
 * one of its current weekly times (006:T039), in two statements whatever the slots' number. One whose
 * time was given back holds nothing (006:T047); an unpaid booking has no session yet, so no end.
 */
export async function bookedEnrollmentsOn(
  tx: Pick<Transaction, 'enrollment' | 'enrollmentSlot'>,
  slotIds: readonly string[],
): Promise<SlotBookingRow[]> {
  if (slotIds.length === 0) return [];
  const booked = { status: 'confirmed' as const, slotReleasedAt: null };
  const [own, weekly] = await Promise.all([
    tx.enrollment.findMany({
      where: { slotId: { in: [...slotIds] }, ...booked },
      select: { id: true, slotId: true, studentUserId: true, teacherUserId: true },
    }),
    tx.enrollmentSlot.findMany({
      where: {
        slotId: { in: [...slotIds] },
        replacedAt: null,
        enrollment: { ...booked, deletedAt: null },
      },
      select: {
        slotId: true,
        enrollment: { select: { id: true, studentUserId: true, teacherUserId: true } },
      },
    }),
  ]);
  return [
    ...own.map(({ id, ...row }) => ({ ...row, enrollmentId: id })),
    ...weekly.map(({ slotId, enrollment: { id, ...parties } }) => ({
      ...parties,
      slotId,
      enrollmentId: id,
    })),
  ];
}
