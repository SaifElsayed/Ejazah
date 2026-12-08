// T085 of specs/004-sessions («Not scheduled», item (13); the owner's decision of 2026-12-08, (a), all
// three places): the line «Enrollment completed» `{ enrollmentId }` of a completion made on an
// administrator call's transaction (the outage record, a review's resolution, a dispute's ruling).
//
// It is queued on the request's after-commit list, which the administrator kind binds to the
// transaction it opens (`publisherOn(tx)`'s `afterCommitDo`, T081), so it is written once that
// transaction has committed, exactly once, and never after a rollback: a failed audit write or commit
// leaves no line for a completion that never happened. A transaction no caller bound a list to is
// refused before the call reads or writes anything, as an administrator's deletion refuses one
// (`deletion.service.ts`).
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { publisherOn } from '../../platform/live/live-publisher.js';
import type { Logger } from '../../platform/logging/logger.js';

/**
 * What writes an enrollment's completion line once `tx` has committed. Asked for at the start of the
 * call, and called for each enrollment `completeIfDue` answers true for.
 */
export function completedLineOn(
  tx: Transaction,
  log: Pick<Logger, 'info'>,
): (enrollmentId: string) => void {
  const list = publisherOn(tx);
  if (list?.afterCommitDo === undefined) {
    throw new Error(
      'A completion is made on a transaction its caller kind bound an after-commit list to (T085), so its line is written only once it has committed.',
    );
  }
  const afterCommitDo = list.afterCommitDo.bind(list);
  return (enrollmentId) => {
    afterCommitDo(() => {
      log.info({ enrollmentId }, 'Enrollment completed');
    });
  };
}
