// 002:T248 (SRS DEC-163, FR-NOTIF-2 as amended): what the notification centre's rows read of
// sessions, for booking's `notification-details.service.ts`, each on the caller's transaction with no
// lock, in one statement for a page's ids: the sessions the viewer is a party of, the move requests
// sent on them, and when an enrollment's first session stands.
//
// A session is read by its party together, so an id that is not the viewer's answers as one that
// does not exist (R-GENDER-2). The new time is answered as it is stored; its instant is resolved by the
// reader (R-DB-4, `requestedStartOf`).
import type { Transaction } from '../../platform/db/prisma.repository.js';
import {
  type CancellationRequestStatus,
  type RequestedTime,
  requestedTimeOf,
} from './cancellation.repository.js';

/** A session as a row of the centre names it. */
export interface NotifiedSessionRow {
  readonly id: string;
  readonly enrollmentId: string;
  readonly startsAt: Date;
  /** Still to be held as planned: neither ended, postponed nor cancelled. */
  readonly scheduled: boolean;
}

/** Of `sessionIds`, those `userId` is a party of; bounded by the ids, over the primary key. */
export async function notifiedSessionsOf(
  tx: Pick<Transaction, 'session'>,
  userId: string,
  sessionIds: readonly string[],
): Promise<readonly NotifiedSessionRow[]> {
  if (sessionIds.length === 0) return [];
  const rows = await tx.session.findMany({
    where: {
      id: { in: [...sessionIds] },
      deletedAt: null,
      OR: [{ studentUserId: userId }, { teacherUserId: userId }],
    },
    select: { id: true, enrollmentId: true, scheduledStartAt: true, status: true },
  });
  return rows.map(({ id, enrollmentId, scheduledStartAt, status }) => ({
    id,
    enrollmentId,
    startsAt: scheduledStartAt,
    scheduled: status === 'scheduled',
  }));
}

/** 005:T052: the start of a session `userId` is a party of, null once it is no longer to be held. */
export async function scheduledStartOf(
  tx: Pick<Transaction, 'session'>,
  userId: string,
  sessionId: string,
): Promise<Date | null> {
  const [session] = await notifiedSessionsOf(tx, userId, [sessionId]);
  return session?.scheduled === true ? session.startsAt : null;
}

/** A move request as a row of the centre names it. */
export interface NotifiedMoveRequestRow {
  readonly sessionId: string;
  readonly requestedByUserId: string;
  readonly status: CancellationRequestStatus;
  readonly createdAt: Date;
  /** The new time; null on the teacher's request until it is accepted. */
  readonly requested: RequestedTime | null;
}

/**
 * Every move request of `sessionIds`, oldest first (uuidv7), whatever its status: a session carries a
 * few at most, one pending at a time (ERD §15 rule 45) and the sender's own week's count bounding
 * them (004:T090). Over the `session_id` index.
 */
export async function moveRequestsAmong(
  tx: Pick<Transaction, 'cancellationRequest'>,
  sessionIds: readonly string[],
): Promise<readonly NotifiedMoveRequestRow[]> {
  if (sessionIds.length === 0) return [];
  const rows = await tx.cancellationRequest.findMany({
    where: { sessionId: { in: [...sessionIds] } },
    orderBy: { id: 'asc' },
    select: {
      sessionId: true,
      requestedByUserId: true,
      status: true,
      createdAt: true,
      requestedMakeupTimeId: true,
      requestedDateLocal: true,
      requestedStartTimeLocal: true,
      requestedTimezone: true,
    },
  });
  return rows.map((row) => ({
    sessionId: row.sessionId,
    requestedByUserId: row.requestedByUserId,
    status: row.status,
    createdAt: row.createdAt,
    requested: requestedTimeOf(row),
  }));
}

/** When session 1 of each of `enrollmentIds` stands; none for an enrollment without one. */
export async function firstSessionStartsAmong(
  tx: Pick<Transaction, 'session'>,
  enrollmentIds: readonly string[],
): Promise<ReadonlyMap<string, Date>> {
  if (enrollmentIds.length === 0) return new Map();
  const rows = await tx.session.findMany({
    where: { enrollmentId: { in: [...enrollmentIds] }, sequenceNumber: 1, deletedAt: null },
    select: { enrollmentId: true, scheduledStartAt: true },
  });
  return new Map(
    rows.map(({ enrollmentId, scheduledStartAt }) => [enrollmentId, scheduledStartAt]),
  );
}
