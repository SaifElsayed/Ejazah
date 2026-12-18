// T044 of specs/004-sessions (FR-465; R-MOBILE-12; R-320): what the teacher's answer panel draws,
// read from `sessions.get`'s `remedy` and nothing else: a counter-proposal is pending only on a
// `counter_proposed` remedy that carries one, and the server decides the answer again
// (`sessions.remedy.answerCounter`'s refusals, the answer window being the server's).
// `REMEDY_NOT_OPEN` (no counter pending any more, or its window closed) is said in plain words;
// every other failure is T065's `genericErrorKey`.
// 004:T107 (PR #164; batch B item 16): on a disputed session the server refuses the answer
// `REMEDY_NOT_OPEN` too (reason `session_disputed`, which it never sends); the session's own status
// tells the two apart, and the teacher reads that his answer waits for the dispute.
import type { RemedyView, SessionStatus } from '@ijazah/contracts';

import { errorCodeOf } from '../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../lib/error-message';

export type PendingCounter = NonNullable<RemedyView['counter']>;

/** The counter-proposal awaiting the teacher's answer, if any. */
export function pendingCounterOf(remedy: RemedyView | undefined): PendingCounter | undefined {
  return remedy?.status === 'counter_proposed' ? remedy.counter : undefined;
}

/** The words for a failed answer on a session of `status`. */
export function answerProblemOf(error: unknown, status?: SessionStatus): ErrorMessage {
  if (errorCodeOf(error) !== 'REMEDY_NOT_OPEN') {
    return genericErrorKey(error, 'common.state.actionError');
  }
  return status === 'disputed'
    ? { key: 'teacher.counter.waitsForDispute' }
    : { key: 'teacher.counter.notOpen' };
}
