// 003:T129 (SRS DEC-111; the owner's Q-1 (a) of 2026-11-29; the owner's «موافق (أ)» of 2026-11-29 on
// lane s1's port): what catalog asks about a make-up time that only sessions can answer. The make-up
// booked on a time names it (`sessions.makeup_time_id`), and `sessions` is the sessions module's
// table (R-API-6); sessions imports catalog, so catalog may not import sessions, and its make-up
// times' service takes this port instead, which `main.ts` binds to sessions' entry, as `CatalogUse`
// is bound to booking's (ARCHITECTURE §4).
//
// The answer is read on the caller's transaction and takes no lock: the caller takes its locks
// first, the teacher's account, `lockKey('teacher-slots', teacherId)` and the teacher's make-up
// times' rows, and then asks (lock, then read). A make-up's booking takes the same key before it
// inserts (kernel.md, the make-up time's row), so a delete and a booking never cross.
import type { LocalDate } from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';

export interface MakeupTimeBookings {
  /**
   * Of `makeupTimeIds`, each time's earliest `scheduled` make-up that is not soft-deleted, as its
   * local date (`sessions.scheduled_date_local`, in the session's zone). A time with none is absent
   * from the map: it may be deleted (`makeup_time_booked` otherwise).
   */
  nextBookedOf(
    tx: Transaction,
    makeupTimeIds: readonly string[],
  ): Promise<ReadonlyMap<string, LocalDate>>;
}
