// T020 (R-207, FR-312, FR-318): what catalog asks about a slot or a package that only booking can
// answer. Booking imports catalog, so catalog may not import booking; its package and slot services
// take this port instead, and `main.ts` binds it to booking's entry, as Phase 1's
// `AccountConsequences` registry binds its subscribers (research R-121 of Phase 1).
//
// Each answer is read on the caller's transaction (`tx`) and takes no lock: the caller takes its
// locks first, in T005's order, and then asks (lock, then read). A slot's edit locks the teacher's
// account and then holds `lockKey('teacher-slots', teacherId)` (R-206); `checkout.hold` locks the
// same account before it inserts, so an edit and a hold cannot cross.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { SlotBooking, SlotReach } from './slots.service.js';

export interface CatalogUse {
  /**
   * Whether an active hold, or an enrollment awaiting payment or confirmed, uses the slot: its
   * day, start time and length then stay as they are (`SLOT_IN_USE`, FR-318).
   */
  slotInUse(tx: Transaction, slotId: string): Promise<boolean>;
  /**
   * Whether any enrollment was made on the package: its track and length then stay as they are
   * (`PACKAGE_FROZEN`, FR-312).
   */
  packageHasEnrollment(tx: Transaction, packageId: string): Promise<boolean>;
  /**
   * Of `packageIds`, each package's enrollments (T018, the teacher's list: `frozen` and
   * `activeEnrollmentCount`), in one question rather than one per package. A package with none is
   * absent from the map.
   */
  packageEnrollmentCounts(
    tx: Transaction,
    packageIds: readonly string[],
  ): Promise<ReadonlyMap<string, PackageEnrollmentCounts>>;
  /**
   * 006:T028 (B-FA; SRS DEC-116; the owner's addition 2): the open recitation renewal holding the
   * slot now, its student and its window's end; null for none (`renewal_open`).
   */
  openRenewalOnSlot(
    tx: Transaction,
    slotId: string,
  ): Promise<{ readonly studentUserId: string; readonly until: Date } | null>;
  /**
   * B-MW lane h, Q-h1 (owner-decisions §H 66 (1)): of `slotIds`, each slot a time request awaiting
   * its answer proposes, with the end of its window (null with none); a slot with none is absent.
   * One question for the teacher's list.
   */
  requestHoldsOf(
    tx: Transaction,
    slotIds: readonly string[],
  ): Promise<ReadonlyMap<string, { readonly until: Date | null }>>;
  /**
   * 002:T245: of `slotIds`, each slot a confirmed enrollment meets on, with its student and the date
   * of its last session; a slot with none is absent. One question for the teacher's list.
   */
  bookingsOf(
    tx: Transaction,
    slotIds: readonly string[],
  ): Promise<ReadonlyMap<string, SlotBooking>>;
  /**
   * 006:T048 (R4; SRS DEC-139; FR-799): whether one of `reaches` stands now: an enrollment uses its
   * slot, by `slotInUse`'s rule, with a lesson an offer stretched at least that long, so the minutes
   * reached are its student's.
   */
  stretchHeld(tx: Transaction, reaches: readonly SlotReach[]): Promise<boolean>;
}

/** A package's enrollments as `packageEnrollmentCounts` counts them (T018). */
export interface PackageEnrollmentCounts {
  /** Every live enrollment, any status: the package is frozen once there is one (FR-312). */
  readonly total: number;
  /** The `confirmed` ones, the enrollments under way. */
  readonly active: number;
}
