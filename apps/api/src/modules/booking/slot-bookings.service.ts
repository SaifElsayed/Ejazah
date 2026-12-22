// 002:T245 (diff E G4; the owner's yes, round 2, 1): who a teacher's booked slot is held by, and until
// when: the student as the lists name them (deleted, or of the other gender: no name) and the date of
// the enrollment's last session, the sessions module's (`lastSessionDateOf`), the one its slot's
// release counts from (R-205). Bound to catalog's `CatalogUse` port in this module's `index.ts`; read
// on the caller's transaction, with no lock, for the slots of one teacher.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { SlotBooking } from '../catalog/index.js';
import { lastSessionDateOf } from '../sessions/index.js';
import { bookedEnrollmentsOn } from './catalog-use.repository.js';
import { enrollmentListsStore, partyNameOf, partyNamesOf } from './enrollment-lists.service.js';

/** Of `slotIds`, each booked one's student and last date; were there two, the later end's. */
export async function slotBookingsOf(
  tx: Transaction,
  slotIds: readonly string[],
): Promise<ReadonlyMap<string, SlotBooking>> {
  const bookings = new Map<string, SlotBooking>();
  const rows = await bookedEnrollmentsOn(tx, slotIds);
  if (rows.length === 0) return bookings;
  const [dates, names] = await Promise.all([
    lastSessionDateOf(tx, [...new Set(rows.map(({ enrollmentId }) => enrollmentId))]),
    partyNamesOf(tx, enrollmentListsStore, rows, ({ studentUserId }) => studentUserId),
  ]);
  for (const { slotId, enrollmentId, studentUserId } of rows) {
    const until = dates.get(enrollmentId);
    const seen = bookings.get(slotId)?.until;
    if (until === undefined || (seen !== undefined && seen >= until)) continue;
    const { displayNameOrNull, deleted } = partyNameOf(names, studentUserId);
    bookings.set(slotId, { student: { displayNameOrNull, deleted }, until });
  }
  return bookings;
}
