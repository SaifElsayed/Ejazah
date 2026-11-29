// T026 of specs/004-sessions/tasks.md (FR-473, FR-474, FR-495; SRS FR-DISPUTE-1 as amended on
// 2026-11-05; research R-308; plan.md decision 5; the third analysis, G1; contracts/app-surface.md,
// "`sessions.dispute`"; contracts/kernel.md, the «dispute raised» row): either participant raises a
// dispute over a session of theirs, with a reason.
//
// KEYED (ADR 0008, R-API-14). The raise runs inside the kernel's idempotency transaction under the
// client's key, the caller as actor and `{ sessionId, reason }` as input: a retry with the same key
// answers the first result and writes nothing new; the same key with another input is `CONFLICT`.
// `dispute_window_hours` is read before that transaction opens, as the kernel reads its own setting.
//
// THE LOCKS (kernel.md's «dispute raised» row; T005's rules). The session is read once with no lock
// to learn its enrollment; then the raiser's `users` row (the dispute references it), the session's
// enrollment (`EnrollmentSide.lockEnrollments`: the `session_events` row and the dispute reference
// it) and the session, in that order, and the session read again under them (rule 1). A second
// raise of the same session waits on the enrollment, then reads it `disputed`. The `disputes`
// insert and the `session_events` insert reference only rows already held.
//
// THE RULES, read under the locks, in this order; each refusal writes nothing and one info line with
// the session's and the caller's ids, the code and the reason, its error marked «logged»
// (`markRefusalLogged`), so the handler's one-place refusal log writes no second (PR #130's review,
// Minor 4):
//   - a session the caller is not a party of, or one that does not exist, `NOT_FOUND`; one whose
//     counterparty's recorded gender differs from the caller's, the same `NOT_FOUND` (R-GENDER-2,
//     FR-432), the server's records deciding, never the input;
//   - the raiser no longer active, or a teacher no longer approved, `ACCOUNT_RESTRICTED`: the caller
//     kind's own refusal, read again under the raiser's lock, as the join reads it (K2);
//   - a cancelled session, by agreement or by an administrator, `NOT_DISPUTABLE` (FR-473; decision
//     5); `under_threshold` or `provider_outage` `SESSION_UNDER_REVIEW`; `disputed` `DISPUTE_OPEN`;
//   - outside `[endsAt, endsAt + dispute_window_hours)` by the database's clock, `DISPUTE_WINDOW_CLOSED`
//     (the line's «else»: before the end too); the window compared as completion compares it.
// A session whose earlier dispute an administrator resolved, or whose ruling was revised, holds its
// settled status again and is raised like any other while its window is open (G1): no remedy exists
// before the window closes.
//
// THE WRITE. Moderation opens the dispute (`openSessionDispute`; rule 46 refuses a second open one,
// answered `DISPUTE_OPEN`); the session is marked `disputed`, its outcome copied to
// `outcome_under_dispute` in the same update, or left NULL from `scheduled`, which the evaluation then
// writes (T014); one `session_events` row `dispute_raised` (FR-495). One info line after the commit,
// `{ sessionId, disputeId, userId }`, never the reason.
//
// 003:T131 of specs/003-booking (SRS DEC-111, FR-MAKEUP-1 and FR-DISPUTE-1 as amended; B-MK's conflict
// check §2.4; the owner's Q-8 (a) of 2026-11-29). THE TEACHER'S DISPUTE (8a): the remedy is offered at
// once now (T130), so a make-up may be booked inside the window. A teacher's raise on a session whose
// make-up is `scheduled` and has not started (the database's clock before the make-up's own
// `scheduled_start_at`) withdraws it in the raise's transaction (`makeup-withdrawal.service.ts`: the
// make-up `makeup_withdrawn`, its time freed, one `makeup_withdrawn` row; the remedy `held` until the
// ruling); one warn line `{ sessionId, makeupSessionId, disputeId, action: 'makeup_withdrawn' }` after
// the commit, and the live channel's `session` (the session and its make-up) and `enrollment`
// signals to both parties (Q-10 (a)), queued inside the keyed effect; no push. ATTENDING (8c): from
// the teacher's first `joined` event in one of the session's make-ups' rooms, his raise is refused
// `NOT_DISPUTABLE`, `details.cause` `makeup_attended`. A student's raise (8b) leaves the make-up
// booked: what a ruling then owes decides it. A withdrawn make-up is never disputed, as a cancelled
// one. THE LOCKS on a teacher's raise (kernel.md's «dispute raised» row as amended): the raiser's
// `users` row, his `lockKey('teacher-slots')` (a make-up's booking takes both first, so none is
// booked from here on), the enrollment, then the session and its `scheduled` make-ups in one call
// (id order, read under the account and the key), then the session's remedy; the make-ups read again
// under them.
import type { SessionsDisputeRaiseInput, SessionsDisputeRaiseOutput } from '@ijazah/contracts';
import { addHours } from '@ijazah/time';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockKey, lockRows } from '../../platform/db/row-lock.js';
import { DomainError, type ErrorCode } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { LivePublisher } from '../../platform/live/live-publisher.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { sessionPartiesOf } from '../identity/index.js';
import { type NewSessionDispute, openSessionDispute } from '../moderation/index.js';
import { DISPUTE_WINDOW_SETTING, disputeWindowHours } from './completion.service.js';
import {
  DISPUTABLE_STATUSES,
  type DisputableStatus,
  markDisputed,
} from './dispute-raise.repository.js';
import type { EnrollmentSide } from './enrollment-side.port.js';
import { type MakeupOfSession, teacherJoinedAny } from './makeup-withdrawal.repository.js';
import {
  type MakeupWithdrawalStore,
  makeupWithdrawalStore,
  scheduledMakeupIds,
  withdrawOnDispute,
} from './makeup-withdrawal.service.js';
import { lockRemedyOfSession } from './remedy-offer.repository.js';
import { recordSessionEvents, type SessionEventRecord } from './session-events.repository.js';
import { type PartySessionRow, sessionOfParty } from './sessions.repository.js';
import type { PartyStanding } from './sessions.service.js';

/** What the raise reads, locks and writes, each on the caller's transaction; faked in a spec. */
export interface DisputeRaiseStore {
  /** The session when `userId` is one of its parties, else null; no lock. */
  sessionOfParty(
    tx: Transaction,
    sessionId: string,
    userId: string,
  ): Promise<PartySessionRow | null>;
  /** The live accounts of `userIds` from identity's records; a deleted one is absent. */
  partiesOf(
    tx: Transaction,
    userIds: readonly string[],
  ): Promise<ReadonlyMap<string, PartyStanding>>;
  /** The raiser's `users` row, `FOR UPDATE`. */
  lockRaiser(tx: Transaction, userId: string): Promise<void>;
  /** The sessions' rows, `FOR UPDATE`, in one call in id order (003:T131: the session and its make-ups). */
  lockSessions(tx: Transaction, sessionIds: readonly string[]): Promise<void>;
  /** 003:T131: the teacher's `lockKey('teacher-slots')`. */
  lockTeacherSlots(tx: Transaction, teacherUserId: string): Promise<void>;
  /** 003:T131: the session's remedy row, `FOR UPDATE`, after the sessions. */
  lockRemedyOfSession(tx: Transaction, sessionId: string): Promise<void>;
  /** 003:T131 (8c): whether the teacher joined one of the make-ups' rooms. */
  teacherJoinedAny(
    tx: Transaction,
    makeupIds: readonly string[],
    teacherUserId: string,
  ): Promise<boolean>;
  /** 003:T131 (8a): the make-up's withdrawal's reads and writes. */
  readonly withdrawal: MakeupWithdrawalStore;
  /** Moderation's `openSessionDispute`: the dispute's id, or null when one is open. */
  openDispute(tx: Transaction, dispute: NewSessionDispute): Promise<string | null>;
  markDisputed(tx: Transaction, sessionId: string, from: DisputableStatus): Promise<boolean>;
  recordEvents(tx: Transaction, events: readonly SessionEventRecord[]): Promise<void>;
}

/** The store over sessions' tables and lock, identity's accounts and moderation's disputes. */
export const disputeRaiseStore: DisputeRaiseStore = {
  sessionOfParty,
  partiesOf: sessionPartiesOf,
  lockRaiser: (tx, userId) => lockRows(tx, 'users', [userId]),
  lockSessions: (tx, sessionIds) => lockRows(tx, 'sessions', sessionIds),
  lockTeacherSlots: (tx, teacherUserId) => lockKey(tx, 'teacher-slots', teacherUserId),
  lockRemedyOfSession,
  teacherJoinedAny,
  withdrawal: makeupWithdrawalStore,
  openDispute: openSessionDispute,
  markDisputed,
  recordEvents: recordSessionEvents,
};

export interface DisputeRaiseDependencies {
  /** The kernel's idempotency, as `main.ts` binds it. */
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  readonly settings: SettingsReader;
  readonly enrollments: Pick<EnrollmentSide, 'lockEnrollments'>;
  /** The database's clock on the call's transaction; `clockTimestamp` in production. */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  readonly store?: DisputeRaiseStore;
}

export interface DisputeRaise {
  /** 003:T131: `live`, the request's after-commit list, carries a withdrawal's signals. */
  raiseDispute(
    caller: { readonly userId: string },
    input: SessionsDisputeRaiseInput,
    log: Logger,
    live?: LivePublisher,
  ): Promise<SessionsDisputeRaiseOutput>;
}

/** Why a raise was refused, as its one log line names it. */
type RefusalReason =
  | 'not_a_party'
  | 'gender_differs'
  | 'party_not_active'
  | 'teacher_not_approved'
  | 'cancelled'
  | 'under_review'
  | 'dispute_open'
  | 'before_end'
  | 'window_closed'
  // 003:T131 (8c): the teacher joined the make-up's room.
  | 'makeup_attended';

// 003:T112 (the owner's Q-B (a)): a postponed session is never disputed, as a cancelled one.
const CANCELLED: ReadonlySet<string> = new Set([
  'cancelled_by_agreement',
  'cancelled_by_admin',
  'postponed',
  // 003:T131 (Q-8a): a withdrawn make-up, never held, is never disputed either.
  'makeup_withdrawn',
]);
const UNDER_REVIEW: ReadonlySet<string> = new Set(['under_threshold', 'provider_outage']);
const DISPUTABLE: ReadonlySet<string> = new Set(DISPUTABLE_STATUSES);

const isDisputable = (status: string): status is DisputableStatus => DISPUTABLE.has(status);

/** Logs the refusal with ids and its reason only, and answers the error to throw, marked logged. */
function refusal(
  log: Logger,
  ids: { readonly sessionId: string; readonly userId: string },
  errorCode: ErrorCode,
  reason: RefusalReason,
): DomainError {
  log.info({ ...ids, errorCode, reason }, 'A session dispute was refused');
  // 003:T131 (8c): the attended make-up's refusal names its cause, as `CONFLICT`'s causes travel.
  const details = reason === 'makeup_attended' ? [{ path: 'cause', code: reason }] : undefined;
  return markRefusalLogged(
    new DomainError(errorCode, undefined, details === undefined ? {} : { details }),
  );
}

export function createDisputeRaise({
  idempotency,
  settings,
  enrollments,
  clock = clockTimestamp,
  store = disputeRaiseStore,
}: DisputeRaiseDependencies): DisputeRaise {
  return {
    raiseDispute: async ({ userId }, { sessionId, reason, idempotencyKey }, log, live) => {
      const ids = { sessionId, userId };
      const windowHours = await settings.read(DISPUTE_WINDOW_SETTING, disputeWindowHours);
      const withdrawn: { makeupSessionId?: string } = {};
      const raised = await idempotency.run(
        {
          scope: 'sessions.dispute.raise',
          key: idempotencyKey,
          actorId: userId,
          input: { sessionId, reason },
        },
        async (tx) => {
          const seen = await store.sessionOfParty(tx, sessionId, userId);
          if (seen === null) throw refusal(log, ids, 'NOT_FOUND', 'not_a_party');
          const teachers = seen.teacherUserId === userId;
          await store.lockRaiser(tx, userId);
          // 003:T131: a teacher's raise holds his key, so no make-up of his is booked meanwhile, and
          // locks the session's scheduled make-ups with it (this file's head, THE LOCKS).
          let makeups: readonly MakeupOfSession[] = [];
          if (teachers) {
            await store.lockTeacherSlots(tx, userId);
            makeups = await store.withdrawal.makeupsOf(tx, sessionId);
          }
          await enrollments.lockEnrollments(tx, [seen.enrollmentId]);
          await store.lockSessions(tx, [sessionId, ...scheduledMakeupIds(makeups)].sort());
          if (teachers) await store.lockRemedyOfSession(tx, sessionId);
          const session = await store.sessionOfParty(tx, sessionId, userId);
          if (session === null) throw refusal(log, ids, 'NOT_FOUND', 'not_a_party');

          const counterpartyId =
            session.studentUserId === userId ? session.teacherUserId : session.studentUserId;
          const parties = await store.partiesOf(tx, [session.studentUserId, session.teacherUserId]);
          const own = parties.get(userId);
          const counterparty = parties.get(counterpartyId);
          if (own === undefined) throw refusal(log, ids, 'NOT_FOUND', 'not_a_party');
          if (counterparty !== undefined && counterparty.gender !== own.gender) {
            throw refusal(log, ids, 'NOT_FOUND', 'gender_differs');
          }
          if (own.accountStatus !== 'active') {
            throw refusal(log, ids, 'ACCOUNT_RESTRICTED', 'party_not_active');
          }
          if (userId === session.teacherUserId && !own.teacherApproved) {
            throw refusal(log, ids, 'ACCOUNT_RESTRICTED', 'teacher_not_approved');
          }

          const { status } = session;
          if (CANCELLED.has(status)) throw refusal(log, ids, 'NOT_DISPUTABLE', 'cancelled');
          if (UNDER_REVIEW.has(status)) {
            throw refusal(log, ids, 'SESSION_UNDER_REVIEW', 'under_review');
          }
          if (!isDisputable(status)) throw refusal(log, ids, 'DISPUTE_OPEN', 'dispute_open');
          if (teachers) {
            // 8c, read again under the locks: the make-ups' rooms the teacher joined.
            makeups = await store.withdrawal.makeupsOf(tx, sessionId);
            const held = makeups.filter(({ status: one }) => one !== 'makeup_withdrawn');
            if (await store.teacherJoinedAny(tx, held.map(({ id }) => id), userId)) {
              throw refusal(log, ids, 'NOT_DISPUTABLE', 'makeup_attended');
            }
          }

          const at = await clock(tx);
          if (at.getTime() < session.endsAt.getTime()) {
            throw refusal(log, ids, 'DISPUTE_WINDOW_CLOSED', 'before_end');
          }
          const closesAt = new Date(addHours(session.endsAt, windowHours));
          if (at.getTime() >= closesAt.getTime()) {
            throw refusal(log, ids, 'DISPUTE_WINDOW_CLOSED', 'window_closed');
          }

          const disputeId = await store.openDispute(tx, {
            enrollmentId: session.enrollmentId,
            sessionId,
            raisedByUserId: userId,
            reason,
          });
          if (disputeId === null) throw refusal(log, ids, 'DISPUTE_OPEN', 'dispute_open');
          // Under the session's lock its status cannot have moved since it was read.
          if (!(await store.markDisputed(tx, sessionId, status))) {
            throw new Error('sessions: a locked session moved under its lock');
          }
          await store.recordEvents(tx, [
            {
              enrollmentId: session.enrollmentId,
              sessionId,
              kind: 'dispute_raised',
              occurredAt: at,
            },
          ]);
          // 8a: the teacher's dispute withdraws the make-up that has not started.
          const makeupSessionId = teachers
            ? await withdrawOnDispute(tx, store.withdrawal, {
                enrollmentId: session.enrollmentId,
                sessionId,
                at,
              })
            : null;
          if (makeupSessionId !== null) {
            withdrawn.makeupSessionId = makeupSessionId;
            // Q-10 (a): inside the keyed effect, so a replay tells nothing; sent after the commit.
            const both = [session.studentUserId, session.teacherUserId];
            const enrollmentId = session.enrollmentId;
            live?.afterCommit(both, { type: 'session', sessionId, enrollmentId });
            live?.afterCommit(both, { type: 'session', sessionId: makeupSessionId, enrollmentId });
            live?.afterCommit(both, { type: 'enrollment', enrollmentId });
          }
          return { disputeId, status: 'open' as const };
        },
      );
      log.info({ sessionId, disputeId: raised.disputeId, userId }, 'A session dispute was raised');
      if (withdrawn.makeupSessionId !== undefined) {
        log.warn(
          {
            sessionId,
            makeupSessionId: withdrawn.makeupSessionId,
            disputeId: raised.disputeId,
            action: 'makeup_withdrawn',
          },
          "A teacher's dispute withdrew the make-up",
        );
      }
      return raised;
    },
  };
}
