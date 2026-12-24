// 003:T131 of specs/003-booking (SRS DEC-111, FR-MAKEUP-1, FR-DISPUTE-1 and FR-DISPUTE-7 as amended;
// B-MK's conflict check §2.4; the owner's Q-8 (a) of 2026-11-29): a booked make-up withdrawn before it
// starts, and what a ruling leaves owed. Each runs on its caller's transaction, under its caller's
// locks: the enrollment, the session and its make-up in one call (id order), then the session's
// remedy (kernel.md, the raise's and the rulings' rows), every decision read again under them.
//
// - THE TEACHER'S DISPUTE (8a, `withdrawOnDispute`): a `scheduled` make-up of the disputed session
//   that has not started (the database's clock before its own `scheduled_start_at`) becomes
//   `makeup_withdrawn` (its time freed: ERD §15 rule 19 frees the status), one `makeup_withdrawn` row
//   on it, and the session's `booked` remedy `held` until the ruling. A make-up started stays.
// - THE RULING (8a's ruling, 8b, 8d, `settleAfterRuling`), after the outcome is written: one that
//   still owes (`teacher_no_show`, `both_no_show`) leaves a `held` or `frozen` remedy as it is,
//   `advance-remedies` offering it again (`RemedyOffer`, a fresh horizon and choice window); (004:T113,
//   SRS DEC-196, FR-MAKEUP-4) moves one whose choice window ran under the dispute (`proposed`,
//   `awaiting_choice`, `counter_proposed`, its counter released) to `held` too, so the same run's
//   fresh offer gives the student the whole window from the ruling and nothing is booked before he
//   chose; and (PR #164 r1 Major 1) moves a `lapsed` one back to `held` when the session's latest
//   lapse event is a ruling's (`remedy_lapsed_by_ruling`), never an end's or a deletion's; one that owes nothing
//   withdraws a make-up that has not started, as 8a, and lapses the remedy, while a
//   make-up started stays given and its remedy `booked`; the lapse's event is `remedy_lapsed_by_ruling`
//   (ERD changelog row 85), never an end's `remedy_lapsed`. An open remedy with no make-up lapses the
//   same way: what is owed follows the final outcome (FR-462).
// - A MAKE-UP THE SYSTEM HANDED TO A CASE (004:T113, SRS DEC-196; PR #188's first review, finding 3).
//   A ruling that owes nothing takes the remedy back from a case still open that the system opened for
//   it alone, for want of a time (`HANDED_BY_THE_SYSTEM`): the remedy lapses by the ruling, so a later
//   ruling that owes it again has it offered again, and the case, once no other remedy is in it, is
//   dismissed by the same administrator with the reason they gave, so the teacher's share waits for
//   nothing. A decided case, and one opened by a person or by an end, are left as they are.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { LivePublisher } from '../../platform/live/live-publisher.js';
import type { Logger } from '../../platform/logging/logger.js';
import {
  type CaseClosing,
  closeCase,
  compensationCasesOf,
  type EnrollmentCase,
} from '../moderation/index.js';
import {
  holdRemedy,
  type LapseKind,
  lapseRemedy,
  latestLapseKindOf,
  type MakeupOfSession,
  makeupsOf,
  remediesOfCase,
  type RemedyState,
  remedyStateOf,
  reviveLapsedRemedy,
  withdrawMakeup,
} from './makeup-withdrawal.repository.js';
import type { RemedyCaseReason } from './remedy-case.service.js';
import type { RemedyRowStatus } from './remedy-offer.repository.js';
import { recordSessionEvents, type SessionEventRecord } from './session-events.repository.js';

/** What a withdrawal reads and writes, each on the caller's transaction; faked in a spec. */
export interface MakeupWithdrawalStore {
  makeupsOf(tx: Transaction, sessionId: string): Promise<readonly MakeupOfSession[]>;
  remedyStateOf(tx: Transaction, sessionId: string): Promise<RemedyState | null>;
  withdrawMakeup(tx: Transaction, makeupId: string): Promise<boolean>;
  holdRemedy(tx: Transaction, remedyId: string): Promise<boolean>;
  lapseRemedy(
    tx: Transaction,
    remedyId: string,
    from: readonly RemedyRowStatus[],
    at: Date,
  ): Promise<boolean>;
  /** PR #164 r1 Major 1: the kind of the session's latest lapse event; null for none. */
  latestLapseKindOf(tx: Transaction, sessionId: string): Promise<LapseKind | null>;
  /** PR #164 r1 Major 1: a `lapsed` remedy `held` again; whether it moved. */
  reviveLapsedRemedy(tx: Transaction, remedyId: string): Promise<boolean>;
  recordEvents(tx: Transaction, events: readonly SessionEventRecord[]): Promise<void>;
  /** 004:T113: moderation's, the enrollment's compensation cases. */
  casesOf(tx: Transaction, enrollmentId: string): Promise<readonly EnrollmentCase[]>;
  /** 004:T113: how many remedies the case holds. */
  remediesOfCase(tx: Transaction, caseId: string): Promise<number>;
  /** 004:T113: moderation's one closing, whose enrollment lock is the caller's; null: not open. */
  closeCase(tx: Transaction, caseId: string, closing: CaseClosing): Promise<Date | null>;
}

export const makeupWithdrawalStore: MakeupWithdrawalStore = {
  makeupsOf,
  remedyStateOf,
  withdrawMakeup,
  holdRemedy,
  lapseRemedy,
  latestLapseKindOf,
  reviveLapsedRemedy,
  recordEvents: recordSessionEvents,
  casesOf: compensationCasesOf,
  remediesOfCase,
  closeCase,
};

/** The cases the system opens for a make-up it could book no time for, and for nothing else. */
const HANDED_BY_THE_SYSTEM: ReadonlySet<string> = new Set([
  'no_free_makeup_time',
  'makeup_refused',
] satisfies RemedyCaseReason[]);

/** The outcomes a remedy is owed for, as a ruling writes them. */
const OWED_BY_RULING: ReadonlySet<string> = new Set(['teacher_no_show', 'both_no_show']);

/** A remedy still open, its make-up not yet given (`held` among them, 003:T131). */
const OPEN: readonly RemedyRowStatus[] = [
  'awaiting_choice',
  'proposed',
  'counter_proposed',
  'frozen',
  'held',
];

/** 004:T113: the statuses whose choice or answer window runs, none of it kept over a ruling. */
const CHOOSING: ReadonlySet<RemedyRowStatus> = new Set([
  'awaiting_choice',
  'proposed',
  'counter_proposed',
]);

/** The session's scheduled make-up that has not started at `at`, if any. */
export function unstartedMakeupOf(
  makeups: readonly MakeupOfSession[],
  at: Date,
): MakeupOfSession | undefined {
  return makeups.find(
    ({ status, scheduledStartAt }) =>
      status === 'scheduled' && at.getTime() < scheduledStartAt.getTime(),
  );
}

/** The ids of the session's make-ups still `scheduled`: the rows its caller locks with it. */
export function scheduledMakeupIds(makeups: readonly MakeupOfSession[]): string[] {
  return makeups.filter(({ status }) => status === 'scheduled').map(({ id }) => id);
}

/** What `lockSessionAndMakeup` reads and locks, each on the caller's transaction. */
export interface SessionAndMakeupLocks {
  makeupsOf(tx: Transaction, sessionId: string): Promise<readonly MakeupOfSession[]>;
  lockSessions(tx: Transaction, ids: readonly string[]): Promise<void>;
  lockRemedyOfSession(tx: Transaction, sessionId: string): Promise<void>;
}

/**
 * kernel.md, «evaluation, a review or dispute resolution» and the revision's row: the session and its
 * scheduled make-ups in one call, id order, then its remedy, after the enrollment's lock the caller
 * holds. The revision's, the correction's and (004:T096) the review's.
 */
export async function lockSessionAndMakeup(
  tx: Transaction,
  store: SessionAndMakeupLocks,
  sessionId: string,
): Promise<void> {
  const makeups = await store.makeupsOf(tx, sessionId);
  await store.lockSessions(tx, [sessionId, ...scheduledMakeupIds(makeups)].sort());
  await store.lockRemedyOfSession(tx, sessionId);
}

/** One make-up withdrawn: its status, its row; whether it moved (else the caller's invariant broke). */
async function withdraw(
  tx: Transaction,
  store: MakeupWithdrawalStore,
  enrollmentId: string,
  makeup: MakeupOfSession,
  at: Date,
): Promise<void> {
  if (!(await store.withdrawMakeup(tx, makeup.id))) {
    throw new Error('sessions: a locked make-up left scheduled before its withdrawal');
  }
  await store.recordEvents(tx, [
    { enrollmentId, sessionId: makeup.id, kind: 'makeup_withdrawn', occurredAt: at },
  ]);
}

/** 8a: the teacher's dispute withdraws the make-up not yet started; its id, or null for none. */
export async function withdrawOnDispute(
  tx: Transaction,
  store: MakeupWithdrawalStore,
  { enrollmentId, sessionId, at }: { enrollmentId: string; sessionId: string; at: Date },
): Promise<string | null> {
  const makeup = unstartedMakeupOf(await store.makeupsOf(tx, sessionId), at);
  if (makeup === undefined) return null;
  const remedy = await store.remedyStateOf(tx, sessionId);
  // A scheduled make-up is its remedy's booking (T029): the remedy is `booked`.
  if (remedy?.status !== 'booked' || !(await store.holdRemedy(tx, remedy.id))) {
    throw new Error("sessions: a scheduled make-up's remedy is not booked under its lock");
  }
  await withdraw(tx, store, enrollmentId, makeup, at);
  return makeup.id;
}

/**
 * 003:T131 (the owner's «موافق» on Q-s2-3 (a), Q-10 (a)): a withdrawn make-up told to both parties on
 * the live channel after the commit, the session, its make-up and the enrollment; no push.
 */
export function withdrawalSignals(
  live: LivePublisher | undefined,
  parties: { readonly studentUserId: string; readonly teacherUserId: string },
  ids: {
    readonly enrollmentId: string;
    readonly sessionId: string;
    readonly makeupSessionId: string;
  },
): void {
  if (live === undefined) return;
  const both = [parties.studentUserId, parties.teacherUserId];
  const { enrollmentId } = ids;
  live.afterCommit(both, { type: 'session', sessionId: ids.sessionId, enrollmentId });
  live.afterCommit(both, { type: 'session', sessionId: ids.makeupSessionId, enrollmentId });
  live.afterCommit(both, { type: 'enrollment', enrollmentId });
}

/** The administrator who ruled, and the reason they gave. */
export interface RuledBy {
  readonly adminId: string;
  readonly reason: string;
}

/** What a ruling's settlement did, for its caller's lines. */
export interface RulingSettled {
  readonly withdrawnMakeupId: string | null;
  readonly lapsedRemedyId: string | null;
  /** The remedy `held` for a fresh offer: one an earlier ruling lapsed, or (T113) one offered already. */
  readonly revivedRemedyId: string | null;
  /** T113: the system's case dismissed, the ruling owing nothing it was opened for. */
  readonly closedCaseId: string | null;
}

const NOTHING: RulingSettled = {
  withdrawnMakeupId: null,
  lapsedRemedyId: null,
  revivedRemedyId: null,
  closedCaseId: null,
};

/**
 * PR #164 r1 Major 1 (FR-MAKEUP-1: what is owed follows the final outcome): an owing ruling brings
 * back a `lapsed` remedy only when the session's latest lapse is a ruling's; an end's or a deletion's
 * (`remedy_lapsed`) stays. `held`, the sweep offers it again with a fresh horizon (Q-8a). 004:T113:
 * one whose window ran under the dispute is `held` the same way, for a whole window from the ruling.
 */
async function offerAfreshAfterOwingRuling(
  tx: Transaction,
  store: MakeupWithdrawalStore,
  sessionId: string,
  remedy: { readonly id: string; readonly status: RemedyRowStatus },
): Promise<RulingSettled> {
  if (CHOOSING.has(remedy.status)) {
    if (!(await store.holdRemedy(tx, remedy.id))) {
      throw new Error('sessions: a locked open remedy left its state before it was held');
    }
    return { ...NOTHING, revivedRemedyId: remedy.id };
  }
  if (remedy.status !== 'lapsed') return NOTHING;
  if ((await store.latestLapseKindOf(tx, sessionId)) !== 'remedy_lapsed_by_ruling') return NOTHING;
  if (!(await store.reviveLapsedRemedy(tx, remedy.id))) {
    throw new Error('sessions: a locked lapsed remedy left its state before its revival');
  }
  return { ...NOTHING, revivedRemedyId: remedy.id };
}

/** Whether the remedy is in an open case the system opened for it (this file's head). */
async function inSystemsOpenCase(
  tx: Transaction,
  store: MakeupWithdrawalStore,
  enrollmentId: string,
  { status, caseId }: RemedyState,
): Promise<boolean> {
  if (status !== 'refund_case') return false;
  return (await store.casesOf(tx, enrollmentId)).some(
    (one) => one.caseId === caseId && one.status === 'open' && HANDED_BY_THE_SYSTEM.has(one.reason),
  );
}

/**
 * 8a's ruling, 8b and 8d (this file's head, THE RULING), after `outcome` is written. `lockedOnly`
 * names the remedy statuses the caller holds locked when it holds only open ones (a standing ruling's
 * locks); a remedy outside them is left as it is.
 */
export async function settleAfterRuling(
  tx: Transaction,
  store: MakeupWithdrawalStore,
  {
    enrollmentId,
    sessionId,
    outcome,
    at,
    by,
    lockedOnly,
  }: {
    enrollmentId: string;
    sessionId: string;
    outcome: string;
    at: Date;
    by: RuledBy;
    lockedOnly?: readonly RemedyRowStatus[];
  },
): Promise<RulingSettled> {
  const remedy = await store.remedyStateOf(tx, sessionId);
  if (remedy === null) return NOTHING;
  if (lockedOnly !== undefined && !lockedOnly.includes(remedy.status)) return NOTHING;
  if (OWED_BY_RULING.has(outcome)) {
    return offerAfreshAfterOwingRuling(tx, store, sessionId, remedy);
  }
  let withdrawnMakeupId: string | null = null;
  let emptied: string | null = null;
  if (remedy.status === 'booked') {
    const makeup = unstartedMakeupOf(await store.makeupsOf(tx, sessionId), at);
    // A make-up started, or given, stays given (8b).
    if (makeup === undefined) return NOTHING;
    await withdraw(tx, store, enrollmentId, makeup, at);
    withdrawnMakeupId = makeup.id;
  } else if (await inSystemsOpenCase(tx, store, enrollmentId, remedy)) {
    emptied = remedy.caseId;
  } else if (!OPEN.includes(remedy.status)) {
    return NOTHING;
  }
  const from: readonly RemedyRowStatus[] = emptied === null ? [...OPEN, 'booked'] : ['refund_case'];
  if (!(await store.lapseRemedy(tx, remedy.id, from, at))) {
    throw new Error('sessions: a locked remedy left its state before it lapsed');
  }
  // The owner's «أ» of 2026-11-29 (ERD changelog row 85): a ruling's lapse has a kind of its own, so
  // the panel tells it from an end's or a deletion's `remedy_lapsed`.
  await store.recordEvents(tx, [
    { enrollmentId, sessionId, kind: 'remedy_lapsed_by_ruling', occurredAt: at },
  ]);
  const closedCaseId =
    emptied !== null && (await store.remediesOfCase(tx, emptied)) === 0 ? emptied : null;
  if (closedCaseId !== null) {
    const { adminId, reason } = by;
    const closing: CaseClosing = { status: 'dismissed', resolution: null, note: reason, adminId };
    if ((await store.closeCase(tx, closedCaseId, closing)) === null) {
      throw new Error('sessions: an open case closed under its enrollment’s lock');
    }
  }
  return { withdrawnMakeupId, lapsedRemedyId: remedy.id, revivedRemedyId: null, closedCaseId };
}

/** The line of a case a ruling dismissed: an automatic step, ids and its action only. */
export function logCaseDismissed(
  log: Pick<Logger, 'info'>,
  sessionId: string,
  { closedCaseId }: Pick<RulingSettled, 'closedCaseId'>,
): void {
  if (closedCaseId === null) return;
  log.info(
    { caseId: closedCaseId, sessionId, action: 'case_dismissed_by_ruling' },
    'A ruling dismissed the case of a make-up no longer owed',
  );
}

/**
 * 003:T131, 004:T096: `settleAfterRuling` with its signals (after the commit) and its line for a
 * make-up withdrawn or a remedy revived: the revision's, the correction's and the review's. Answers what
 * it did.
 */
export async function settleAndTell(
  tx: Transaction,
  store: MakeupWithdrawalStore,
  write: { sessionId: string; enrollmentId: string; outcome: string; at: Date; by: RuledBy },
  parties: { readonly studentUserId: string; readonly teacherUserId: string },
  { live, log }: { live: LivePublisher | undefined; log: Pick<Logger, 'info' | 'warn'> },
): Promise<RulingSettled> {
  const { sessionId, enrollmentId } = write;
  const settled = await settleAfterRuling(tx, store, write);
  logCaseDismissed(log, sessionId, settled);
  if (settled.withdrawnMakeupId !== null) {
    const makeupSessionId = settled.withdrawnMakeupId;
    // Q-s2-3 (a): inside a keyed call's effect, so a replay tells nothing.
    withdrawalSignals(live, parties, { enrollmentId, sessionId, makeupSessionId });
    log.warn(
      { sessionId, makeupSessionId, action: 'makeup_withdrawn' },
      'A ruling withdrew the make-up',
    );
  }
  if (settled.revivedRemedyId !== null) {
    // PR #164 r1 Major 1: an automatic move, one line of ids and its action.
    log.info(
      { remedyId: settled.revivedRemedyId, sessionId, action: 'revived_by_ruling' },
      'A ruling revived the remedy',
    );
  }
  return settled;
}
