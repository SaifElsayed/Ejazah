// 006:T008 of specs/006-programme (FR-706a; R-505; B-P2's conflict check, Q-3 (a) amended and Q-8
// (a), the owner, 2026-11-23): where session 1 of a programme, the assessment, stands, read through
// this module's entry so booking never reads `sessions` (R-API-6). Booking derives the offer's
// deadline from it on every read while the programme awaits its offer; this module owns what a
// status means (as `progress.ts`). Read-only, no lock; no sessions writer changes.
//
// THE CHAIN. Session 1 (sequence 1, no make-up's origin), then the make-up booked for it
// (`makeup_for_session_id`), then that make-up's own, to the last:
// - `done` or `student_no_show` (consumed: the fee kept either way) → `delivered` at that session's
//   scheduled end (the room closes at the end, the owner's 2026-11-09 rule);
// - `scheduled` → `waiting`;
// - a make-up booked for it → the walk goes on with the make-up;
// - a remedy open (`awaiting_choice`, `proposed`, `counter_proposed`, `frozen`) or `booked` with no
//   make-up row yet, or an outcome owed a remedy that has none yet (`OWING_STATUSES`: offered once
//   its dispute window closes, `remedy-offer.sweep.ts`) → `waiting`: a make-up is pending;
// - anything else is an end with no make-up pending (analyze N-2): a remedy `lapsed` or handed to a
//   `refund_case`, an administrator's cancellation owed no remedy, and a session still unsettled (a
//   dispute, a review below the threshold, a provider's outage; R-505's «a dispute unresolved past
//   24 h after its scheduled end») → `ended` at that session's scheduled end.
// The walk reads session 1 and the make-ups only, so a later session never moves it. The read is
// `assessment-outcome.repository.ts`'.
import type { SessionStatus } from '@ijazah/contracts';

import { OWING_STATUSES, type RemedyRowStatus } from './remedy-offer.repository.js';

/** Where session 1's outcome chain stands (this file's head). */
export type AssessmentOutcome =
  | { readonly kind: 'delivered'; readonly endsAt: Date }
  | { readonly kind: 'waiting' }
  | { readonly kind: 'ended'; readonly endsAt: Date };

/** A session of the chain as the walk reads it. */
export interface ChainSession {
  readonly id: string;
  readonly sequenceNumber: number;
  readonly status: SessionStatus;
  /** 006:T079: a disputed session's frozen outcome; absent otherwise. The walk below never reads it. */
  readonly outcomeUnderDispute?: SessionStatus;
  readonly endsAt: Date;
  readonly makeupForSessionId: string | null;
  readonly remedyStatus: RemedyRowStatus | null;
}

/** The statuses that consume a session (SRS §3.8.3; `progress.ts`). */
const CONSUMED: ReadonlySet<SessionStatus> = new Set(['done', 'student_no_show']);
/** A remedy still to give its make-up; 003:T131 (Q-8a): `held`, its make-up withdrawn until the ruling. */
const PENDING_REMEDIES: ReadonlySet<RemedyRowStatus> = new Set([
  'awaiting_choice',
  'proposed',
  'counter_proposed',
  'frozen',
  'booked',
  'held',
]);
const OWING: ReadonlySet<SessionStatus> = new Set(OWING_STATUSES);
const WAITING: AssessmentOutcome = { kind: 'waiting' };

/** Where one session of the chain leaves it, its make-up (if any) aside. */
function settledOf(session: ChainSession): AssessmentOutcome {
  if (CONSUMED.has(session.status)) return { kind: 'delivered', endsAt: session.endsAt };
  if (session.status === 'scheduled') return WAITING;
  if (session.remedyStatus !== null) {
    return PENDING_REMEDIES.has(session.remedyStatus)
      ? WAITING
      : { kind: 'ended', endsAt: session.endsAt };
  }
  return OWING.has(session.status) ? WAITING : { kind: 'ended', endsAt: session.endsAt };
}

/** Session 1, then each make-up booked for the one before it, in order (this file's head). */
export function assessmentChainOf(sessions: readonly ChainSession[]): readonly ChainSession[] {
  const makeupOf = new Map<string, ChainSession>();
  for (const session of sessions) {
    // 003:T131: a withdrawn make-up gives nothing; the chain stays on its original's remedy.
    if (session.makeupForSessionId === null || session.status === 'makeup_withdrawn') continue;
    const known = makeupOf.get(session.makeupForSessionId);
    if (known === undefined || known.sequenceNumber < session.sequenceNumber) {
      makeupOf.set(session.makeupForSessionId, session);
    }
  }
  const chain: ChainSession[] = [];
  let current = sessions.find(
    ({ sequenceNumber, makeupForSessionId }) => sequenceNumber === 1 && makeupForSessionId === null,
  );
  // Bounded: each step moves to a later sequence number among the rows read.
  while (current !== undefined && chain.length <= sessions.length) {
    chain.push(current);
    current = makeupOf.get(current.id);
  }
  return chain;
}

/**
 * 006:T029 (SRS DEC-118; FR-756; the owner's Q-13 (a) of 2026-12-01): `claimWaiting`, a «did not
 * happen» claim on the assessment waiting for the other party's answer (`programmes.not_held_*`,
 * booking's, handed in by its reader): the outcome reads `waiting` whatever the sessions say, so the
 * offer's 24 h and the release wait (up to about 96 h after the end).
 */
export interface AssessmentOutcomeContext {
  readonly claimWaiting?: boolean;
  /**
   * 006:T029 amended (B-FA; SRS DEC-118's note of 2026-12-01, the owner's «موافق على كله»; FR-756's
   * note): the waiting claim's session. A claim on a session the room recorded as held by both
   * (`done`) holds nothing; any other (`student_no_show`, or one moved since) holds as before.
   */
  readonly claimSessionId?: string;
}

/** 006:T029 amended (FR-756's note): whether a waiting claim holds the outcome (the field above). */
function claimHolds(
  chain: readonly ChainSession[],
  { claimWaiting = false, claimSessionId }: AssessmentOutcomeContext,
): boolean {
  if (!claimWaiting) return false;
  return chain.find(({ id }) => id === claimSessionId)?.status !== 'done';
}

/**
 * Session 1's outcome chain (this file's head). Pure. 006:T029 (the owner's Q-11 (a)): both absent a
 * second time along the chain follows the student-absent rule, `delivered` at that session's end,
 * as `student_no_show` is; the first time is owed its make-up, once.
 */
export function assessmentOutcomeOf(
  sessions: readonly ChainSession[],
  context: AssessmentOutcomeContext = {},
): AssessmentOutcome {
  const chain = assessmentChainOf(sessions);
  if (claimHolds(chain, context)) return WAITING;
  let bothAbsent = 0;
  for (const [index, current] of chain.entries()) {
    if (CONSUMED.has(current.status) || current.status === 'scheduled') return settledOf(current);
    if (current.status === 'both_no_show') {
      bothAbsent += 1;
      // The second time: more than the one make-up both absent are owed.
      if (bothAbsent > 1) return { kind: 'delivered', endsAt: current.endsAt };
    }
    if (index === chain.length - 1) return settledOf(current);
  }
  return WAITING;
}

/**
 * 006:T029 (SRS DEC-118; FR-758): whether the teacher was absent at the assessment and again at its
 * make-up, two `teacher_no_show` along session 1's chain, after which the student may ask for the
 * refund (`programme.requestRefund`). Pure.
 */
export function teacherAbsentTwice(sessions: readonly ChainSession[]): boolean {
  return (
    assessmentChainOf(sessions).filter(({ status }) => status === 'teacher_no_show').length > 1
  );
}

/**
 * 006:T029 (SRS DEC-118's note; the owner's Q-s8 of 2026-12-01): whether a new time is booked after
 * a postponement of the assessment, a make-up of a postponed session along session 1's chain (a
 * withdrawn one gives nothing, `assessmentChainOf`). Once it is, the student's cancel after the
 * postponement is refused (`new_time_booked`). Pure.
 */
export function newTimeBookedAfterPostponement(sessions: readonly ChainSession[]): boolean {
  const chain = assessmentChainOf(sessions);
  return chain.some((_session, index) => index > 0 && chain[index - 1]?.status === 'postponed');
}

/**
 * 006:T029 (SRS DEC-118; the owner's Q-11 (a); lane s's Q-s7 (a)): whether `sessionId` is both absent
 * a second time along session 1's chain, after which the student-absent rule applies and no make-up
 * is owed (`remedy-offer.service.ts`). Pure.
 */
export function bothAbsentAgain(sessions: readonly ChainSession[], sessionId: string): boolean {
  const chain = assessmentChainOf(sessions);
  const at = chain.findIndex(({ id }) => id === sessionId);
  return (
    at > 0 &&
    chain[at]?.status === 'both_no_show' &&
    chain.slice(0, at).some(({ status }) => status === 'both_no_show')
  );
}
