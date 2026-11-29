// 003:T129 (SRS DEC-111; the owner's «موافق (أ)» of 2026-11-29 on lane s1's port): the sessions
// module's answer to catalog's `MakeupTimeBookings` port, bound by `main.ts`. A make-up booked on a
// teacher's make-up time names it (`sessions.makeup_time_id`, ERD changelog row 83), and `sessions`
// is this module's table (R-API-6), so catalog asks here whether a time may be deleted
// (`makeup_time_booked`) and which date the teacher's list shows beside it.
//
// Read-only and lock-free, on the caller's transaction: catalog holds the teacher's account,
// `lockKey('teacher-slots', teacherId)` and the teacher's make-up times' rows first (kernel.md, the
// make-up time's row). Covered by `sessions_makeup_time_id_idx` (ERD §14, the foreign key's plain
// index); bounded by the ids asked, one row per time.
import { calendarDateOf, type LocalDate } from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';

/**
 * Of `makeupTimeIds`, each time's earliest `scheduled` make-up that is not soft-deleted, as its
 * local date; a time with none is absent.
 */
export async function makeupTimeBookingsOf(
  tx: Pick<Transaction, 'session'>,
  makeupTimeIds: readonly string[],
): Promise<ReadonlyMap<string, LocalDate>> {
  if (makeupTimeIds.length === 0) return new Map();
  const rows = await tx.session.groupBy({
    by: ['makeupTimeId'],
    where: { makeupTimeId: { in: [...makeupTimeIds] }, status: 'scheduled', deletedAt: null },
    _min: { scheduledDateLocal: true },
  });
  const booked = new Map<string, LocalDate>();
  for (const { makeupTimeId, _min } of rows) {
    if (makeupTimeId !== null && _min.scheduledDateLocal !== null) {
      booked.set(makeupTimeId, calendarDateOf(_min.scheduledDateLocal));
    }
  }
  return booked;
}
