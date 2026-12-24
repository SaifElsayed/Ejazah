// 005:T054 of specs/005-certification/tasks.md (SRS DEC-201; FR-619): what a programme tells of a
// weekly-time request and of an opened renewal, by the notifications module's one writer, bound by the
// composition roots as `OfferNotices` is. Each is recorded on the transaction that writes its event, its
// payload the enrollment's id alone (R-HONEST-5): `time_request_received` to the party who must answer a
// request just sent; `renewal_opened`, with the new enrollment's id, to its student. An answer, a pause, a
// suspension and an end tell nothing.
//
// The writer enqueues the push once the transaction has committed, from the after-commit list bound to
// it: a request's own for the time requests, `withOutcomeNotices`' for the renewals, which have none.
//
// Optional everywhere: with no writer bound nothing is recorded, and nothing else changes.
import type { Transaction } from '../../platform/db/prisma.repository.js';

export interface ProgrammeNotices {
  record(
    tx: Transaction,
    notice: {
      readonly userId: string;
      readonly type: 'time_request_received' | 'renewal_opened';
      readonly payload: { readonly enrollmentId: string };
    },
  ): Promise<unknown>;
}
