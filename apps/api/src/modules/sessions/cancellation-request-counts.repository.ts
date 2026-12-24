// T025 of specs/004-sessions/tasks.md (FR-459; SRS FR-CANCEL-5; contracts/admin-surface.md,
// `users.get`; plan.md decision 8): the cancellation requests a user made, counted over
// `cancellation_requests`, sessions' own table (R-API-6), on the caller's transaction.
//
// Counted from the rows, never stored (R-DB-4): every request whose `requested_by_user_id` is the
// user, whatever its status and whatever became of its session, and of them those made at or after
// `recentSince`. Nothing joins `users`, so a deleted user's requests are counted as before.
//
// No lock and no write: nothing is decided on the counts. No index is added (R-DB-9): both counts
// read `cancellation_requests_requested_by_user_id_idx`, bounded by one user's requests.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import {
  type CancellationRequestStatus,
  type RequestedTime,
  requestedTimeOf,
} from './cancellation.repository.js';

type Client = Pick<Transaction, 'cancellationRequest'>;

/** T114: a party's request as the week's count reads it. */
export interface PartyRequest {
  readonly status: CancellationRequestStatus;
  readonly createdAt: Date;
  readonly sessionStartsAt: Date;
  readonly requested: RequestedTime | null;
}

/** The requests a user made, in total and since an instant. */
export interface CancellationRequestCounts {
  readonly total: number;
  readonly recent: number;
}

/** The user's requests, all of them and those made at or after `recentSince` (`created_at`). */
export async function cancellationRequestCountsOf(
  tx: Client,
  userId: string,
  recentSince: Date,
): Promise<CancellationRequestCounts> {
  const total = await tx.cancellationRequest.count({ where: { requestedByUserId: userId } });
  const recent = await tx.cancellationRequest.count({
    where: { requestedByUserId: userId, createdAt: { gte: recentSince } },
  });
  return { total, recent };
}

/**
 * 004:T090 (FR-515; R4 (a)): the move requests `userId` sent on the enrollment's sessions after
 * `since` (the rolling week's start, exclusive), for the weekly limit, each with its status and its
 * two times: the service leaves out one that lapsed with no answer (T114, DEC-197); no
 * lock (the caller holds the enrollment's row, which every request on it takes first). Over
 * `cancellation_requests_requested_by_user_id_idx`, bounded by one user's requests.
 */
export async function partyRequestsSince(
  tx: Client,
  enrollmentId: string,
  userId: string,
  since: Date,
): Promise<readonly PartyRequest[]> {
  const rows = await tx.cancellationRequest.findMany({
    // 004:T090 (B1 (a1)): a request an administrator returned to the count is left out.
    where: {
      requestedByUserId: userId,
      createdAt: { gt: since },
      returnedAt: null,
      session: { deletedAt: null, enrollmentId },
    },
    select: {
      status: true,
      createdAt: true,
      requestedMakeupTimeId: true,
      requestedDateLocal: true,
      requestedStartTimeLocal: true,
      requestedTimezone: true,
      session: { select: { scheduledStartAt: true } },
    },
  });
  return rows.map((row) => ({
    status: row.status,
    createdAt: row.createdAt,
    sessionStartsAt: row.session.scheduledStartAt,
    requested: requestedTimeOf(row),
  }));
}
