// 005:T043 and 004:T099 (batch A1; decisions 24 and 27): what booking needs of the chat's blocks, which
// only the chat module owns. Chat imports booking, so booking may not import chat: it declares this
// port, which chat implements (`enrollmentChatBlocks`, `apps/api/src/modules/chat/index.ts`) and
// `main.ts` and `worker.ts` hand in: a dependency against the arrows (docs/ARCHITECTURE.md §4), as
// sessions' `EnrollmentPayments` is. Each call runs on the caller's transaction, which holds both
// parties' `users` rows: a block and a lift take them first, so none moves before the caller commits.
import type { Transaction } from '../../platform/db/prisma.repository.js';

export interface ChatBlocks {
  /** Whether a block placed by `blockerUserId` stands on the enrollment's chat; no lock of its own. */
  standsBy(tx: Transaction, enrollmentId: string, blockerUserId: string): Promise<boolean>;
  /**
   * 004:T099: every block standing on the chat of `from` placed on the chat of `to`, the enrollment
   * this transaction has just inserted, its blocker and its instant kept; how many.
   */
  carry(
    tx: Transaction,
    enrollments: { readonly from: string; readonly to: string },
  ): Promise<number>;
}
