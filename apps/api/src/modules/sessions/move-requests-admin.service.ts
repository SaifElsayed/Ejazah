// 004:T090 of specs/004-sessions (R3; the owner's B1 (a1) of 2026-12-14; FR-785's pattern for time
// requests, `booking/time-requests.service.ts`): the administrator's two actions on a move request,
// `sessions.moveRequests.withdraw` and `.return`, each with its mandatory reason, keyed on the call's
// transaction (`runOn`) and audited by the router on its first run only.
//
// WITHDRAW. A pending request becomes `withdrawn` with the administrator, the reason and the
// database's clock; its held time is freed with it, since only a pending request holds one
// (`heldMoveTimesAmong`). Both parties are told (`session`) after the commit.
//
// RETURN. A closed request (any status but `pending`) not returned yet gets `returned_at`, the
// administrator and the reason; the week's count leaves a returned request out
// (`partyRequestsSince`), so its sender may send one more.
//
// THE LOCKS (kernel.md's one order): the request read with no lock for its parties, then both
// accounts (one call, sorted), the enrollment, the session and the request, `FOR UPDATE`; the request
// read again under them decides. A party's request and the count read under the same users and
// enrollment rows, so a return racing a new request is decided by the database's lock order.
//
// A refusal writes nothing and one info line (ids and its reason), marked «logged».
import type {
  MoveRequestAdminRefusal,
  SessionsMoveRequestActionOutput,
  SessionsMoveRequestReturnInput,
  SessionsMoveRequestWithdrawInput,
} from '@ijazah/contracts/admin';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { LivePublisher } from '../../platform/live/live-publisher.js';
import type { Logger } from '../../platform/logging/logger.js';
import { lockRequests, lockSessions } from './cancellation.repository.js';
import type { EnrollmentSide } from './enrollment-side.port.js';
import {
  type MoveRequestToAct,
  moveRequestToAct,
  returnMoveRequest,
  withdrawMoveRequest,
} from './move-requests-admin.repository.js';
import { lockSessionParties } from './sessions.repository.js';

export type { MoveRequestToAct } from './move-requests-admin.repository.js';

/** What an action writes besides its status. */
export interface MoveRequestAdminWrite {
  readonly adminId: string;
  readonly reason: string;
  readonly at: Date;
}

/** What the actions read, lock and write, each on the caller's transaction; faked in a spec. */
export interface MoveRequestsAdminStore {
  /** The request and its session's parties; no lock. */
  requestToAct(tx: Transaction, id: string): Promise<MoveRequestToAct | null>;
  /** Both accounts, `FOR UPDATE`, in one call. */
  lockAccounts(tx: Transaction, ids: readonly string[]): Promise<void>;
  lockSessions(tx: Transaction, ids: readonly string[]): Promise<void>;
  lockRequests(tx: Transaction, ids: readonly string[]): Promise<void>;
  /** `withdrawn` where still `pending`; whether it moved the row. */
  withdraw(tx: Transaction, id: string, write: MoveRequestAdminWrite): Promise<boolean>;
  /** Returned where not `pending` and not returned yet; whether it moved the row. */
  returnToCount(tx: Transaction, id: string, write: MoveRequestAdminWrite): Promise<boolean>;
}

export const moveRequestsAdminStore: MoveRequestsAdminStore = {
  requestToAct: moveRequestToAct,
  lockAccounts: lockSessionParties,
  lockSessions,
  lockRequests,
  withdraw: withdrawMoveRequest,
  returnToCount: returnMoveRequest,
};

interface Answer {
  readonly answer: SessionsMoveRequestActionOutput;
  readonly replayed: boolean;
}

export interface MoveRequestsAdmin {
  withdraw(
    tx: Transaction,
    adminId: string,
    input: SessionsMoveRequestWithdrawInput,
    live: LivePublisher,
  ): Promise<Answer>;
  returnToCount(
    tx: Transaction,
    adminId: string,
    input: SessionsMoveRequestReturnInput,
    live: LivePublisher,
  ): Promise<Answer>;
}

export function createMoveRequestsAdmin({
  enrollments,
  idempotency,
  log,
  clock = clockTimestamp,
  store = moveRequestsAdminStore,
}: {
  readonly enrollments: Pick<EnrollmentSide, 'lockEnrollments'>;
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'runOn'>;
  readonly log: Pick<Logger, 'info'>;
  /** The database's clock on the call's transaction. */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  readonly store?: MoveRequestsAdminStore;
}): MoveRequestsAdmin {
  function refused(
    ids: { readonly requestId: string; readonly adminId: string },
    reason: MoveRequestAdminRefusal | 'not_found',
  ): DomainError {
    log.info({ ...ids, reason }, 'A move request action was refused');
    if (reason === 'not_found') return markRefusalLogged(new DomainError('NOT_FOUND'));
    return markRefusalLogged(
      new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: reason }] }),
    );
  }

  /** The request read under the locks in kernel.md's order (this file's head). */
  async function locked(tx: Transaction, adminId: string, requestId: string) {
    const ids = { requestId, adminId };
    const seen = await store.requestToAct(tx, requestId);
    if (seen === null) throw refused(ids, 'not_found');
    await store.lockAccounts(tx, [seen.studentUserId, seen.teacherUserId].sort());
    await enrollments.lockEnrollments(tx, [seen.enrollmentId]);
    await store.lockSessions(tx, [seen.sessionId]);
    await store.lockRequests(tx, [requestId]);
    const request = await store.requestToAct(tx, requestId);
    if (request === null) throw refused(ids, 'not_found');
    return { request, ids };
  }

  const tell = (live: LivePublisher, request: MoveRequestToAct): void => {
    live.afterCommit([request.studentUserId, request.teacherUserId], {
      type: 'session',
      sessionId: request.sessionId,
      enrollmentId: request.enrollmentId,
    });
  };

  return {
    withdraw: async (tx, adminId, { idempotencyKey, ...input }, live) => {
      const { outcome, replayed } = await idempotency.runOn(
        tx,
        { scope: 'sessions.moveRequests.withdraw', key: idempotencyKey, actorId: adminId, input },
        async (keyed) => {
          const { request, ids } = await locked(keyed, adminId, input.requestId);
          if (request.status !== 'pending') throw refused(ids, 'move_request_not_pending');
          const at = await clock(keyed);
          if (!(await store.withdraw(keyed, request.id, { adminId, reason: input.reason, at }))) {
            throw new Error(
              'sessions.moveRequests.withdraw: a request read under its lock did not move',
            );
          }
          log.info(
            {
              requestId: request.id,
              sessionId: request.sessionId,
              adminId,
              action: 'withdrawn_by_admin',
            },
            'A move request was withdrawn by an administrator',
          );
          tell(live, request);
          return {
            requestId: request.id,
            enrollmentId: request.enrollmentId,
            status: 'withdrawn',
            returned: request.returnedAt !== null,
          };
        },
      );
      return { answer: outcome as SessionsMoveRequestActionOutput, replayed };
    },

    returnToCount: async (tx, adminId, { idempotencyKey, ...input }, live) => {
      const { outcome, replayed } = await idempotency.runOn(
        tx,
        { scope: 'sessions.moveRequests.return', key: idempotencyKey, actorId: adminId, input },
        async (keyed) => {
          const { request, ids } = await locked(keyed, adminId, input.requestId);
          if (request.status === 'pending') throw refused(ids, 'move_request_pending');
          if (request.returnedAt !== null) throw refused(ids, 'move_request_returned');
          const at = await clock(keyed);
          if (
            !(await store.returnToCount(keyed, request.id, { adminId, reason: input.reason, at }))
          ) {
            throw new Error(
              'sessions.moveRequests.return: a request read under its lock did not move',
            );
          }
          log.info(
            {
              requestId: request.id,
              sessionId: request.sessionId,
              adminId,
              action: 'returned_by_admin',
            },
            'A move request was returned to its sender’s count',
          );
          tell(live, request);
          return {
            requestId: request.id,
            enrollmentId: request.enrollmentId,
            status: request.status,
            returned: true,
          };
        },
      );
      return { answer: outcome as SessionsMoveRequestActionOutput, replayed };
    },
  };
}
