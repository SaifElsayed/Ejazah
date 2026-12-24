// 003:T131 of specs/003-booking (SRS DEC-111, FR-MAKEUP-1, FR-DISPUTE-1 and FR-DISPUTE-7 as amended;
// B-MK's conflict check §2.4; the owner's Q-8 (a) of 2026-11-29): the queries of a make-up's
// withdrawal on sessions' own tables, each on the caller's transaction. The rules (who withdraws,
// when, what the remedy becomes) are `makeup-withdrawal.service.ts`' and `dispute-raise.service.ts`'.
// The writes are conditional on the state the caller read under its locks, so a row another path
// moved meanwhile is left as it is.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { RemedyRowStatus } from './remedy-offer.repository.js';
import { TIME_FREEING_STATUSES } from './sessions.repository.js';

/** A pending counter's columns, cleared as its status leaves (ERD §15 rule 42). */
const NO_COUNTER = {
  counterSlotId: null,
  counterDate: null,
  counterStartTimeLocal: null,
  counterTimezone: null,
  counterProposedAt: null,
} as const;

type Client = Pick<Transaction, 'session' | 'sessionRemedy' | 'sessionParticipantEvent'>;

/** A make-up of a session, as a withdrawal decides on it. */
export interface MakeupOfSession {
  readonly id: string;
  readonly status: string;
  readonly scheduledStartAt: Date;
}

/** The session's make-ups, soft-deleted ones left out, in id order; bounded by its remedy's. */
export async function makeupsOf(
  tx: Pick<Transaction, 'session'>,
  sessionId: string,
): Promise<readonly MakeupOfSession[]> {
  return tx.session.findMany({
    where: { makeupForSessionId: sessionId, deletedAt: null },
    orderBy: { id: 'asc' },
    select: { id: true, status: true, scheduledStartAt: true },
  });
}

/**
 * When the session's make-up starts (Q-8d: «not started» is before the make-up session's own
 * `scheduled_start_at`): the earliest of its make-ups that still hold time (a withdrawn, postponed or
 * cancelled one never started); null while none is booked.
 */
export async function makeupStartsAtOf(
  tx: Pick<Transaction, 'session'>,
  sessionId: string,
): Promise<Date | null> {
  const { _min } = await tx.session.aggregate({
    where: {
      makeupForSessionId: sessionId,
      deletedAt: null,
      status: { notIn: [...TIME_FREEING_STATUSES] },
    },
    _min: { scheduledStartAt: true },
  });
  return _min.scheduledStartAt;
}

/**
 * Whether the teacher has joined the room of one of `makeupIds` (the provider's `joined` event, Q-8c);
 * over `session_participant_events`' session index, bounded by the ids.
 */
export async function teacherJoinedAny(
  tx: Pick<Transaction, 'sessionParticipantEvent'>,
  makeupIds: readonly string[],
  teacherUserId: string,
): Promise<boolean> {
  if (makeupIds.length === 0) return false;
  const joined = await tx.sessionParticipantEvent.findFirst({
    where: { sessionId: { in: [...makeupIds] }, userId: teacherUserId, eventType: 'joined' },
    select: { id: true },
  });
  return joined !== null;
}

/**
 * Of `sessionIds`, those with a make-up (not withdrawn) whose room the teacher joined (Q-8c, the
 * provider's `joined` event): his raise on them is refused, so `sessions.get` offers none. No lock;
 * over `session_participant_events`' user index, bounded by the ids.
 */
export async function attendedMakeupsOf(
  tx: Pick<Transaction, 'sessionParticipantEvent'>,
  sessionIds: readonly string[],
  teacherUserId: string,
): Promise<ReadonlySet<string>> {
  if (sessionIds.length === 0) return new Set();
  const rows = await tx.sessionParticipantEvent.findMany({
    where: {
      userId: teacherUserId,
      eventType: 'joined',
      session: {
        makeupForSessionId: { in: [...sessionIds] },
        status: { not: 'makeup_withdrawn' },
        deletedAt: null,
      },
    },
    select: { session: { select: { makeupForSessionId: true } } },
  });
  return new Set(
    rows.flatMap(({ session }) =>
      session.makeupForSessionId === null ? [] : [session.makeupForSessionId],
    ),
  );
}

/** The make-up `makeup_withdrawn` where it is still `scheduled`; whether the row moved. */
export async function withdrawMakeup(tx: Client, makeupId: string): Promise<boolean> {
  const { count } = await tx.session.updateMany({
    where: { id: makeupId, status: 'scheduled' },
    data: { status: 'makeup_withdrawn' },
  });
  return count === 1;
}

/** A session's remedy as a ruling reads it; `caseId` only on one handed to a case (rule 42). */
export interface RemedyState {
  readonly id: string;
  readonly status: RemedyRowStatus;
  readonly caseId: string | null;
}

/** The session's remedy; null for none. No lock. */
export async function remedyStateOf(
  tx: Pick<Transaction, 'sessionRemedy'>,
  sessionId: string,
): Promise<RemedyState | null> {
  return tx.sessionRemedy.findUnique({
    where: { sessionId },
    select: { id: true, status: true, caseId: true },
  });
}

/** 004:T113: how many remedies the case holds. */
export async function remediesOfCase(
  tx: Pick<Transaction, 'sessionRemedy'>,
  caseId: string,
): Promise<number> {
  return tx.sessionRemedy.count({ where: { status: 'refund_case', caseId } });
}

/** 006:T082 (PR #188's second review, finding 2): of `caseIds`, those that hold a remedy. No lock. */
export async function casesHoldingRemedies(
  tx: Pick<Transaction, 'sessionRemedy'>,
  caseIds: readonly string[],
): Promise<ReadonlySet<string>> {
  if (caseIds.length === 0) return new Set();
  const held = await tx.sessionRemedy.findMany({
    where: { status: 'refund_case', caseId: { in: [...caseIds] } },
    select: { caseId: true },
  });
  return new Set(held.flatMap(({ caseId }) => (caseId === null ? [] : [caseId])));
}

/**
 * The remedy `held` where it is still `booked` (Q-8a) or (004:T113) its choice open, a pending
 * counter's columns cleared (rule 42); whether it moved.
 */
export async function holdRemedy(tx: Client, remedyId: string): Promise<boolean> {
  const { count } = await tx.sessionRemedy.updateMany({
    where: {
      id: remedyId,
      status: { in: ['booked', 'awaiting_choice', 'proposed', 'counter_proposed'] },
    },
    data: { status: 'held', ...NO_COUNTER },
  });
  return count === 1;
}

/** A lapse's two event kinds: an end's or a deletion's, and a ruling's (ERD changelog row 85). */
export type LapseKind = 'remedy_lapsed' | 'remedy_lapsed_by_ruling';

/**
 * PR #164 r1 Major 1: the kind of the session's latest lapse event, by its instant then its id; null
 * for none. No lock (append-only rows); over `session_events`' session index, bounded by the session.
 */
export async function latestLapseKindOf(
  tx: Pick<Transaction, 'sessionEvent'>,
  sessionId: string,
): Promise<LapseKind | null> {
  const latest = await tx.sessionEvent.findFirst({
    where: { sessionId, kind: { in: ['remedy_lapsed', 'remedy_lapsed_by_ruling'] } },
    orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
    select: { kind: true },
  });
  if (latest === null) return null;
  return latest.kind === 'remedy_lapsed_by_ruling' ? 'remedy_lapsed_by_ruling' : 'remedy_lapsed';
}

/**
 * PR #164 r1 Major 1: the remedy `held` again where it is still `lapsed`, its decision cleared, a
 * later ruling owing it; whether it moved.
 */
export async function reviveLapsedRemedy(tx: Client, remedyId: string): Promise<boolean> {
  const { count } = await tx.sessionRemedy.updateMany({
    where: { id: remedyId, status: 'lapsed' },
    data: { status: 'held', decidedAt: null },
  });
  return count === 1;
}

/**
 * The remedy `lapsed` at `at` where it is still one of `from`, nothing owed, its pending counter's
 * columns and its case cleared (rule 42); whether it moved.
 */
export async function lapseRemedy(
  tx: Client,
  remedyId: string,
  from: readonly RemedyRowStatus[],
  at: Date,
): Promise<boolean> {
  const { count } = await tx.sessionRemedy.updateMany({
    where: { id: remedyId, status: { in: [...from] } },
    data: { status: 'lapsed', decidedAt: at, caseId: null, ...NO_COUNTER },
  });
  return count === 1;
}
