// 004:T090 of specs/004-sessions (R3; the owner's B1 (a1) of 2026-12-14): the queries of the
// administrator's withdrawal and return of a move request (`move-requests-admin.service.ts`), on
// `cancellation_requests` alone, sessions' own table; each on the caller's transaction.
import type { Transaction } from '../../platform/db/prisma.repository.js';

type Client = Pick<Transaction, 'cancellationRequest'>;

/** A request as an action decides on it: its status, whether it is returned, and its parties. */
export interface MoveRequestToAct {
  readonly id: string;
  readonly sessionId: string;
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly status: 'pending' | 'accepted' | 'declined' | 'expired' | 'withdrawn';
  readonly returnedAt: Date | null;
}

/** The request `id`, its session not soft-deleted; null when none. No lock. */
export async function moveRequestToAct(tx: Client, id: string): Promise<MoveRequestToAct | null> {
  const found = await tx.cancellationRequest.findFirst({
    where: { id, session: { deletedAt: null } },
    select: {
      id: true,
      sessionId: true,
      status: true,
      returnedAt: true,
      session: { select: { enrollmentId: true, studentUserId: true, teacherUserId: true } },
    },
  });
  return found === null
    ? null
    : {
        id: found.id,
        sessionId: found.sessionId,
        enrollmentId: found.session.enrollmentId,
        studentUserId: found.session.studentUserId,
        teacherUserId: found.session.teacherUserId,
        status: found.status,
        returnedAt: found.returnedAt,
      };
}

/** `withdrawn` with its administrator and reason where still `pending`; whether it moved the row. */
export async function withdrawMoveRequest(
  tx: Client,
  id: string,
  write: { readonly adminId: string; readonly reason: string; readonly at: Date },
): Promise<boolean> {
  const { count } = await tx.cancellationRequest.updateMany({
    where: { id, status: 'pending' },
    data: {
      status: 'withdrawn',
      withdrawnAt: write.at,
      withdrawnByAdminId: write.adminId,
      withdrawReason: write.reason,
    },
  });
  return count === 1;
}

/** Returned to its sender's count where closed and not returned yet; whether it moved the row. */
export async function returnMoveRequest(
  tx: Client,
  id: string,
  write: { readonly adminId: string; readonly reason: string; readonly at: Date },
): Promise<boolean> {
  const { count } = await tx.cancellationRequest.updateMany({
    where: { id, status: { not: 'pending' }, returnedAt: null },
    data: { returnedAt: write.at, returnedByAdminId: write.adminId, returnReason: write.reason },
  });
  return count === 1;
}
