// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-756): the «did not happen» claim's reads and
// its one write over sessions' own table, each on the caller's transaction. The reads take no lock:
// the service locks the rows they name in kernel.md's order and reads them again under the locks.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { ChainSession } from './assessment-outcome.js';

type Client = Pick<Transaction, 'session'>;

/** A session as the claim decides on it. */
export interface ClaimedSession {
  readonly id: string;
  readonly enrollmentId: string;
  readonly status: ChainSession['status'];
  readonly scheduledEndAt: Date;
}

/** The session, or null when there is none (or it is soft-deleted). Over the primary key; no lock. */
export async function claimedSessionOf(
  tx: Client,
  sessionId: string,
): Promise<ClaimedSession | null> {
  return tx.session.findFirst({
    where: { id: sessionId, deletedAt: null },
    select: { id: true, enrollmentId: true, status: true, scheduledEndAt: true },
  });
}

/**
 * 002:T247: of `sessionIds`, those a waiting claim still stands on (held, or disputed until its
 * ruling), each with its times: the length a claim's new time takes. One an administrator corrected
 * to another outcome is left out, so its claim holds no time. Over the primary key; no lock.
 */
export async function claimedTimesOf(
  tx: Client,
  sessionIds: readonly string[],
): Promise<ReadonlyMap<string, { readonly startsAt: Date; readonly endsAt: Date }>> {
  const rows = await tx.session.findMany({
    where: {
      id: { in: [...sessionIds] },
      deletedAt: null,
      status: { in: ['done', 'student_no_show', 'disputed'] },
    },
    select: { id: true, scheduledStartAt: true, scheduledEndAt: true },
  });
  return new Map(
    rows.map((row) => [row.id, { startsAt: row.scheduledStartAt, endsAt: row.scheduledEndAt }]),
  );
}

/**
 * The enrollment's session 1 and its make-ups, as `assessment-outcome.repository.ts` reads them, over
 * the `(enrollment_id, sequence_number)` index; no lock. Bounded by one enrollment's make-ups.
 */
export async function assessmentChainRowsOf(
  tx: Client,
  enrollmentId: string,
): Promise<readonly ChainSession[]> {
  const rows = await tx.session.findMany({
    where: {
      enrollmentId,
      deletedAt: null,
      OR: [{ sequenceNumber: 1 }, { makeupForSessionId: { not: null } }],
    },
    orderBy: { sequenceNumber: 'asc' },
    select: {
      id: true,
      sequenceNumber: true,
      status: true,
      outcomeUnderDispute: true,
      scheduledEndAt: true,
      makeupForSessionId: true,
      remedy: { select: { status: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    sequenceNumber: row.sequenceNumber,
    status: row.status,
    ...(row.outcomeUnderDispute === null ? {} : { outcomeUnderDispute: row.outcomeUnderDispute }),
    endsAt: row.scheduledEndAt,
    makeupForSessionId: row.makeupForSessionId,
    remedyStatus: row.remedy?.status ?? null,
  }));
}

/**
 * An agreed claim (Q-10 (a)): the session, still `done` or `student_no_show`, moved to
 * `cancelled_by_agreement`, which frees both parties' time (ERD §15 rule 19), is owed a make-up
 * (`OWING_STATUSES`) and counts nothing against either party; whether it moved.
 */
export async function markNotHeldAgreed(tx: Client, sessionId: string): Promise<boolean> {
  const { count } = await tx.session.updateMany({
    where: { id: sessionId, status: { in: ['done', 'student_no_show'] } },
    data: { status: 'cancelled_by_agreement' },
  });
  return count === 1;
}
