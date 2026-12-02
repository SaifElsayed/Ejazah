// 006:T028 of specs/006-programme, PR #165 r1 Major 1 (Saif; kernel.md's `programme.setRenewal` row
// and its renewal-at-the-end row): the one lock order of a recitation enrollment's renewal, written
// once and taken by both its writers, `programme.setRenewal` (`renewal-switch.service.ts`) and the
// sweep's renewal at the package's end (`renewals.service.ts`' `openAtEnd`).
//
// The same set whatever the status read (an enrollment may end between the read and the locks), in
// `row-lock.ts`' one order: `users` (the teacher and the student, one call, id order: the order a
// hold takes the pair in, T005's rule 2, since the renewal's INSERT references both accounts);
// `availability_slots` (its weekly time); `slot_holds` (the live holds on it, one call); then
// `programmes` and `enrollments` (the enrollment). The enrollment is read again under them.
import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { type LockedTable, lockRows } from '../../platform/db/row-lock.js';
import { activeHoldIdsOnSlot, type RenewalSource, renewalSourceOf } from './renewals.repository.js';

/** The reads and locks the order takes, stood in by a spec. */
export interface RenewalLockStore {
  sourceOf(tx: Transaction, enrollmentId: string): Promise<RenewalSource | null>;
  lockRows(tx: Transaction, table: LockedTable, ids: readonly string[]): Promise<void>;
  activeHoldIdsOnSlot(tx: Transaction, slotId: string, at: Date): Promise<string[]>;
  clock(tx: Transaction): Promise<Date>;
}

export const renewalLockStore: RenewalLockStore = {
  sourceOf: renewalSourceOf,
  lockRows,
  activeHoldIdsOnSlot,
  clock: clockTimestamp,
};

/** The locks in the one order over `seen` (this file's head), then the enrollment read again. */
export async function lockedRenewalSource(
  tx: Transaction,
  seen: RenewalSource,
  store: RenewalLockStore,
): Promise<RenewalSource | null> {
  await store.lockRows(tx, 'users', [seen.teacherUserId, seen.studentUserId].sort());
  await store.lockRows(tx, 'availability_slots', [seen.slotId]);
  await store.lockRows(
    tx,
    'slot_holds',
    await store.activeHoldIdsOnSlot(tx, seen.slotId, await store.clock(tx)),
  );
  await store.lockRows(tx, 'programmes', [seen.enrollmentId]);
  await store.lockRows(tx, 'enrollments', [seen.enrollmentId]);
  return store.sourceOf(tx, seen.enrollmentId);
}
