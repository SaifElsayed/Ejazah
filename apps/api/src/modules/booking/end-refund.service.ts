// 006:T084 of specs/006-programme (SRS DEC-203; PR #188's first review, follow-up 2). An enrollment ended
// with a case that shows what its end owes the student (payments' `case-amount.rules.ts`), a lesson
// counted as taken left out. Once an administrator has closed that case, a ruling, its revision, a
// correction or an outage's review may still say that the lesson was not taken: its price is owed too,
// and no open case shows it. One opens then (`ruling_after_close`), on the ruling's own transaction, and
// shows the end's amount as it is now beside what was refunded; nothing is refunded by itself (DEC-82).
// The case of the end still open follows the ruling, so none opens beside it.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import {
  compensationCasesOf,
  type CompensationReason,
  openCompensationCase,
} from '../moderation/index.js';
import type { ProgrammeLog } from './programmes.service.js';

const RULING_AFTER_CLOSE = 'ruling_after_close' satisfies CompensationReason;

/**
 * Whether the end owes more than was refunded with no open case that shows it: payments' answer
 * (`refundLeftByEndOf`), handed in (R-208).
 */
export type RefundLeftByEndOf = (tx: Transaction, enrollmentId: string) => Promise<boolean>;

/** Moderation's reads and its one opening, faked in a spec. */
export interface EndRefundStore {
  readonly casesOf: typeof compensationCasesOf;
  readonly openCase: typeof openCompensationCase;
}

const endRefundStore: EndRefundStore = {
  casesOf: compensationCasesOf,
  openCase: openCompensationCase,
};

/**
 * Opens the case where the end was left owing; whether it did. The caller holds the enrollment's row and
 * has written the outcome. `onlyFirst`, the review's (`fee-after-ruling.ts`): none where such a case was
 * ever opened, a decided one included.
 */
export async function openEndCaseAfterRuling(
  tx: Transaction,
  enrollmentId: string,
  {
    log,
    refundLeft = async () => false,
    onlyFirst = false,
    store = endRefundStore,
  }: {
    readonly log: ProgrammeLog;
    /** None bound (a spec), nothing is known to be owed. */
    readonly refundLeft?: RefundLeftByEndOf | undefined;
    readonly onlyFirst?: boolean;
    readonly store?: EndRefundStore;
  },
): Promise<boolean> {
  if (!(await refundLeft(tx, enrollmentId))) return false;
  if (onlyFirst) {
    const cases = await store.casesOf(tx, enrollmentId);
    if (cases.some(({ reason }) => reason === RULING_AFTER_CLOSE)) return false;
  }
  const { caseId } = await store.openCase(tx, enrollmentId, RULING_AFTER_CLOSE);
  log.info(
    { enrollmentId, caseId, reason: RULING_AFTER_CLOSE },
    'A ruling added to what a closed end owes the student',
  );
  return true;
}

/** Whether that case is open now. No lock. */
export async function endCaseOpen(
  tx: Transaction,
  enrollmentId: string,
  { casesOf }: Pick<EndRefundStore, 'casesOf'> = endRefundStore,
): Promise<boolean> {
  return (await casesOf(tx, enrollmentId)).some(
    ({ reason, status }) => reason === RULING_AFTER_CLOSE && status === 'open',
  );
}
