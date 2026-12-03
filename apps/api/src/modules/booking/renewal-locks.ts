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
//
// 006:T042 (B-MW lane e2; kernel.md's T042 row): the renewal opens on the next month's times, so the
// slots are every one it may take: its `slot_id`, its current weekly times and the times its open and
// accepted next-month requests propose, read after the `users` locks (every writer of those rows
// takes them first) and locked in one call in id order, the live holds on all of them in one call;
// after the enrollment, its open time requests in one call, which the opening closes.
import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { type LockedTable, lockRows } from '../../platform/db/row-lock.js';
import {
  activeHoldIdsOnSlot,
  type RenewalSource,
  renewalSlotIdsOf,
  renewalSourceOf,
} from './renewals.repository.js';
import { openTimeRequestIdsOf } from './time-requests.repository.js';

/** The reads and locks the order takes, stood in by a spec. */
export interface RenewalLockStore {
  sourceOf(tx: Transaction, enrollmentId: string): Promise<RenewalSource | null>;
  lockRows(tx: Transaction, table: LockedTable, ids: readonly string[]): Promise<void>;
  activeHoldIdsOnSlot(tx: Transaction, slotId: string, at: Date): Promise<string[]>;
  /** 006:T042: the slots of its weekly times and next-month requests (`renewalSlotIdsOf`). */
  slotIdsOf(tx: Transaction, enrollmentId: string): Promise<readonly string[]>;
  /** 006:T042: its open time requests, by id. */
  openRequestIdsOf(tx: Transaction, enrollmentId: string): Promise<readonly string[]>;
  clock(tx: Transaction): Promise<Date>;
}

export const renewalLockStore: RenewalLockStore = {
  sourceOf: renewalSourceOf,
  lockRows,
  activeHoldIdsOnSlot,
  slotIdsOf: renewalSlotIdsOf,
  openRequestIdsOf: openTimeRequestIdsOf,
  clock: clockTimestamp,
};

const sortedUnique = (ids: readonly string[]): string[] => [...new Set(ids)].sort();

/** The locks in the one order over `seen` (this file's head), then the enrollment read again. */
export async function lockedRenewalSource(
  tx: Transaction,
  seen: RenewalSource,
  store: RenewalLockStore,
): Promise<RenewalSource | null> {
  await store.lockRows(tx, 'users', [seen.teacherUserId, seen.studentUserId].sort());
  const slotIds = sortedUnique([
    seen.slotId,
    ...(await store.slotIdsOf(tx, seen.enrollmentId)),
  ]);
  await store.lockRows(tx, 'availability_slots', slotIds);
  const at = await store.clock(tx);
  const holds: string[] = [];
  // One query at a time on the one transaction: an enrollment's weekly times are few.
  for (const slotId of slotIds) holds.push(...(await store.activeHoldIdsOnSlot(tx, slotId, at)));
  await store.lockRows(tx, 'slot_holds', sortedUnique(holds));
  await store.lockRows(tx, 'programmes', [seen.enrollmentId]);
  await store.lockRows(tx, 'enrollments', [seen.enrollmentId]);
  const requests = await store.openRequestIdsOf(tx, seen.enrollmentId);
  if (requests.length > 0) {
    await store.lockRows(tx, 'enrollment_time_requests', sortedUnique(requests));
  }
  return store.sourceOf(tx, seen.enrollmentId);
}
