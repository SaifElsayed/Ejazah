// 004:T113 of specs/004-sessions/tasks.md (SRS DEC-196): what the correction of a ruling asks of the
// releases of the teacher's share, which only payments owns. Payments imports sessions, so sessions
// may not import payments (as `enrollment-payments.port.ts` says): payments implements it with
// `releasesOf` (`modules/payments/index.ts`), handed in by the admin module.
//
// THE READ, WITH NO LOCK. The correction holds the enrollment's row, which a release's mark takes
// before it writes (kernel.md, `payouts.mark`'s row), so none is marked between this read and the
// correction's commit.
import type { Transaction } from '../../platform/db/prisma.repository.js';

/** A release as the correction reads it: when it fell due, and when it was marked paid. */
export interface ReleasedShare {
  readonly dueAt: Date;
  /** Null while no administrator marked it paid. */
  readonly markedAt: Date | null;
}

export interface ShareReleases {
  /** The written releases of the enrollments, a cancelled one left out. */
  releasesOf(tx: Transaction, enrollmentIds: readonly string[]): Promise<readonly ReleasedShare[]>;
}
