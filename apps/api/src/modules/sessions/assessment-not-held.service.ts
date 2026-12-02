// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-756, FR-760; the owner's Q-10 (a) and Q-13
// (a) of 2026-12-01; kernel.md, «the assessment's "did not happen"»): «الجلسة ماتمّتش»,
// `sessions.assessmentNotHeld.claim` and `.answer`.
//
// WHO (R-GENDER-2). Either party of the programme's assessment claims; the other party answers. The
// caller names the session; one who is not its party, a session that is no assessment (session 1 or
// a make-up along its chain, `assessmentChainOf`), an enrollment that is no programme, a
// counterparty of the other gender by the server's records (read under the locks, R-GENDER-4) and a
// session that does not exist answer the same `NOT_FOUND`. Either account not active
// `ACCOUNT_RESTRICTED`.
//
// THE CLAIM. A held session (`done` or `student_no_show`: a teacher's or both parties' absence is
// already owed its make-up) of the assessment, within `assessment_not_held_claim_hours` (48) of its
// scheduled end by the database's clock read under the locks (admitted before the 48th hour, refused
// from it), while the programme awaits its offer (once the offer is sent the assessment is settled),
// once per assessment (rule 91: a programme carries one claim), never while a session dispute of the
// session is open (read under the session's lock, which a dispute's raising takes before its
// insert). Refused `CONFLICT` `not_held_once`, `not_held_window_passed`, `not_held_dispute_open`, in
// that order. Written: the programme's `not_held_*` through booking's side; nothing else changes
// until the answer, and while the claim waits the outcome reads `waiting` (`assessment-outcome.ts`),
// so the offer's 24 h and the release wait.
//
// THE ANSWER. The other party, within `assessment_not_held_answer_hours` (48) of the claim, once:
// the claimant `not_held_not_yours`, a second answer `not_held_once`, past the window
// `not_held_window_passed`. `refused`: the answer alone is written; the room's record, the 72 h
// complaint and the administrator's ruling go on as before. `agreed` (Q-10 (a)): never while a
// session dispute is open (`not_held_dispute_open`); the session moves to `cancelled_by_agreement`
// (no new status; it frees both parties' time, counts nothing, moves no money), one `session_events`
// row `cancellation_accepted`, and its make-up is offered at once by `offerLocked` under these locks,
// as an accepted cancellation's is. The session's DTO then carries `notHeldAgreed` (the label
// «ماتمّتش (باتفاق الطرفين)»). A session that moved meanwhile (an administrator's correction) is
// refused `not_held_window_passed`, nothing written. 006:T029 amended (SRS DEC-118's note of
// 2026-12-01, the owner's «موافق على كله»; the review session's rule; FR-756's note): `agreed` only
// while the offer's stage runs, booking's `offerStageOver` under the programme's lock (not sent, not
// closed, its 24 h not passed); else `not_held_offer_sent`, nothing written. A claim on a `done`
// session no longer holds the outcome (`assessment-outcome.ts`); `refused` stays allowed.
//
// THE LOCKS (kernel.md's row; «cancellation accepted»'s, as the make-up's offer needs). `users` (both
// parties, one call, id order), the teacher's `lockKey('teacher-slots')`, `programmes` then
// `enrollments` (`EnrollmentSide.lockEnrollments`), the session, its `session_remedies`; then the
// programme's columns, the chain, the session and the disputes read again under them, and the
// database's clock. Two claims at once, or a claim and a dispute's raising, serialize on the session
// row (tests/db-integrity/assessment-not-held.spec.ts).
//
// Keyed by the kernel's idempotency, so a retry with the same key answers the first outcome and
// writes nothing; `rate_limit_assessment_not_held` is the router's. No push: the other party is told
// on the live channel, `session` and `enrollment`, inside the keyed effect.
//
// THE LOG (FR-760). Every refusal one info line of ids, the code and the reason code; a claim and an
// answer one line of ids after the commit, an agreement's offer its own (`offeredLine`). Never the
// reason the person wrote.
import type {
  SessionsAssessmentNotHeldAnswerInput,
  SessionsAssessmentNotHeldAnswerOutput,
  SessionsAssessmentNotHeldClaimInput,
  SessionsAssessmentNotHeldClaimOutput,
  SessionsAssessmentNotHeldRefusalCause,
  SessionsGetOutput,
} from '@ijazah/contracts';
import { addHours } from '@ijazah/time';
import { z } from 'zod';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError, type ErrorCode } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { LivePublisher } from '../../platform/live/live-publisher.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { sessionPartiesOf } from '../identity/index.js';
import { sessionDisputesOfSession } from '../moderation/index.js';
import type {
  AssessmentFacts,
  AssessmentParty,
  AssessmentSide,
  NotHeldClaim,
} from './assessment-not-held.port.js';
import {
  assessmentChainRowsOf,
  type ClaimedSession,
  claimedSessionOf,
  markNotHeldAgreed,
} from './assessment-not-held.repository.js';
import { assessmentChainOf, type ChainSession } from './assessment-outcome.js';
import { lockRemediesOf, lockSessions, lockTeacherSlots } from './cancellation.repository.js';
import type { EnrollmentSide, EnrollmentTerms } from './enrollment-side.port.js';
import { type Offered, offeredLine, type RemedyOffer } from './remedy-offer.service.js';
import { recordSessionEvents, type SessionEventRecord } from './session-events.repository.js';
import { lockSessionParties } from './sessions.repository.js';
import type { PartyStanding } from './sessions.service.js';

/** Hours after the session's end a party may claim it did not happen (SRS §3.14, 48). */
export const NOT_HELD_CLAIM_SETTING = 'assessment_not_held_claim_hours';
/** Hours after the claim the other party may answer it (SRS §3.14, 48). */
export const NOT_HELD_ANSWER_SETTING = 'assessment_not_held_answer_hours';

/** Both settings' read-site schema: whole hours, at least 1 (the registry bounds them, 1 to 72). */
const windowHours = z.int().positive();

/** The held statuses a claim may name: a teacher's or both parties' absence is owed already. */
const CLAIMABLE: ReadonlySet<string> = new Set(['done', 'student_no_show']);

/** What the claim reads, locks and writes on sessions' tables; faked in a spec. */
export interface AssessmentNotHeldStore {
  partiesOf(
    tx: Transaction,
    userIds: readonly string[],
  ): Promise<ReadonlyMap<string, PartyStanding>>;
  /** Both accounts, `FOR UPDATE`, in one call. */
  lockAccounts(tx: Transaction, userIds: readonly string[]): Promise<void>;
  lockTeacherSlots(tx: Transaction, teacherUserId: string): Promise<void>;
  lockSessions(tx: Transaction, ids: readonly string[]): Promise<void>;
  lockRemediesOf(tx: Transaction, sessionId: string): Promise<void>;
  sessionOf(tx: Transaction, sessionId: string): Promise<ClaimedSession | null>;
  chainOf(tx: Transaction, enrollmentId: string): Promise<readonly ChainSession[]>;
  /** Whether a session dispute of the session is open; read under the session's lock. */
  disputeOpenOn(tx: Transaction, sessionId: string): Promise<boolean>;
  markNotHeldAgreed(tx: Transaction, sessionId: string): Promise<boolean>;
  recordEvents(tx: Transaction, events: readonly SessionEventRecord[]): Promise<void>;
}

export const assessmentNotHeldStore: AssessmentNotHeldStore = {
  partiesOf: sessionPartiesOf,
  lockAccounts: lockSessionParties,
  lockTeacherSlots,
  lockSessions,
  lockRemediesOf,
  sessionOf: claimedSessionOf,
  chainOf: assessmentChainRowsOf,
  disputeOpenOn: async (tx, sessionId) =>
    (await sessionDisputesOfSession(tx, sessionId)).some(({ status }) => status === 'open'),
  markNotHeldAgreed,
  recordEvents: recordSessionEvents,
};

/** The person asking, from the server-held session. */
export interface NotHeldCaller {
  readonly userId: string;
}

/** `sessions.assessmentNotHeld.*`; `live` is the request's after-commit list (`ctx.live`). */
export interface AssessmentNotHeld {
  claim(
    caller: NotHeldCaller,
    input: SessionsAssessmentNotHeldClaimInput,
    log: Logger,
    live: LivePublisher,
  ): Promise<SessionsAssessmentNotHeldClaimOutput>;
  answer(
    caller: NotHeldCaller,
    input: SessionsAssessmentNotHeldAnswerInput,
    log: Logger,
    live: LivePublisher,
  ): Promise<SessionsAssessmentNotHeldAnswerOutput>;
}

export interface AssessmentNotHeldDependencies {
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  readonly enrollments: Pick<EnrollmentSide, 'enrollmentFor' | 'lockEnrollments'>;
  /** Booking's side of the programme's columns (`assessment-not-held.port.ts`). */
  readonly assessments: Pick<
    AssessmentSide,
    'assessmentOf' | 'recordClaim' | 'recordAnswer' | 'offerStageOver'
  >;
  readonly settings: SettingsReader;
  /** T028: the agreed session's make-up, offered under the answer's locks. */
  readonly offer: Pick<RemedyOffer, 'offerLocked'>;
  readonly store?: AssessmentNotHeldStore;
  /** The database's clock on a transaction (`clockTimestamp`). */
  readonly clock?: (tx: Transaction) => Promise<Date>;
}

/** Why a claim or an answer was refused, as its one log line names it. */
type RefusalReason =
  | 'not_a_party'
  | 'gender_differs'
  | 'party_not_active'
  | 'not_an_assessment'
  | 'not_held_session'
  | 'no_claim'
  | 'offer_sent'
  | 'session_moved'
  | SessionsAssessmentNotHeldRefusalCause;

interface Ids {
  readonly sessionId: string;
  readonly userId: string;
  readonly enrollmentId?: string;
}

const REFUSED = 'An assessment «did not happen» call was refused';

/** Logs the refusal with ids and its reason only; the error to throw, marked «logged». */
function refusal(log: Logger, ids: Ids, errorCode: ErrorCode, reason: RefusalReason): DomainError {
  log.info({ ...ids, errorCode, reason }, REFUSED);
  return markRefusalLogged(new DomainError(errorCode));
}

/** `CONFLICT` with `details.cause` `cause`, logged under `reason` (the cause by default). */
function conflict(
  log: Logger,
  ids: Ids,
  cause: SessionsAssessmentNotHeldRefusalCause,
  reason: RefusalReason = cause,
): DomainError {
  log.info({ ...ids, errorCode: 'CONFLICT', reason }, REFUSED);
  return markRefusalLogged(
    new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: cause }] }),
  );
}

/** What the claim and the answer decide on, read under the locks. */
interface Locked {
  readonly ids: Ids;
  readonly terms: EnrollmentTerms;
  readonly party: AssessmentParty;
  readonly counterpartyId: string;
  readonly facts: AssessmentFacts;
  readonly session: ClaimedSession;
  readonly at: Date;
}

/** The counterparty told on the live channel, inside the keyed effect (a replay tells nothing). */
function tell(live: LivePublisher, locked: Locked): void {
  const enrollmentId = locked.terms.id;
  live.afterCommit([locked.counterpartyId], {
    type: 'session',
    sessionId: locked.session.id,
    enrollmentId,
  });
  live.afterCommit([locked.counterpartyId], { type: 'enrollment', enrollmentId });
}

export function createAssessmentNotHeld({
  idempotency,
  enrollments,
  assessments,
  settings,
  offer,
  store = assessmentNotHeldStore,
  clock = clockTimestamp,
}: AssessmentNotHeldDependencies): AssessmentNotHeld {
  /** The session's parties, the locks in kernel.md's order, and everything read again under them. */
  async function lockedOf(
    tx: Transaction,
    log: Logger,
    userId: string,
    sessionId: string,
  ): Promise<Locked> {
    const asked = { sessionId, userId };
    const seen = await store.sessionOf(tx, sessionId);
    const known = seen === null ? null : await enrollments.enrollmentFor(tx, seen.enrollmentId);
    if (known === null || (known.studentUserId !== userId && known.teacherUserId !== userId)) {
      throw refusal(log, asked, 'NOT_FOUND', 'not_a_party');
    }
    const parties = [known.studentUserId, known.teacherUserId].sort();
    await store.lockAccounts(tx, parties);
    await store.lockTeacherSlots(tx, known.teacherUserId);
    await enrollments.lockEnrollments(tx, [known.id]);
    await store.lockSessions(tx, [sessionId]);
    await store.lockRemediesOf(tx, sessionId);

    const ids = { ...asked, enrollmentId: known.id };
    const terms = await enrollments.enrollmentFor(tx, known.id);
    const standings = await store.partiesOf(tx, parties);
    const facts = await assessments.assessmentOf(tx, known.id);
    const chain = await store.chainOf(tx, known.id);
    const session = await store.sessionOf(tx, sessionId);
    // An enrollment and a session are never hard-deleted; their parties never change (ERD).
    if (terms === null || session === null) throw new Error('not-held: a locked row vanished');
    const party: AssessmentParty = terms.studentUserId === userId ? 'student' : 'teacher';
    const counterpartyId = party === 'student' ? terms.teacherUserId : terms.studentUserId;
    const own = standings.get(userId);
    const counterparty = standings.get(counterpartyId);
    if (own === undefined) throw refusal(log, ids, 'NOT_FOUND', 'not_a_party');
    if (counterparty !== undefined && counterparty.gender !== own.gender) {
      throw refusal(log, ids, 'NOT_FOUND', 'gender_differs');
    }
    if (own.accountStatus !== 'active' || counterparty?.accountStatus !== 'active') {
      throw refusal(log, ids, 'ACCOUNT_RESTRICTED', 'party_not_active');
    }
    if (facts === null || !assessmentChainOf(chain).some(({ id }) => id === sessionId)) {
      throw refusal(log, ids, 'NOT_FOUND', 'not_an_assessment');
    }
    return { ids, terms, party, counterpartyId, facts, session, at: await clock(tx) };
  }

  /** Refuses an agreement or a claim while the session is disputed or a dispute of it is open. */
  async function refuseWhileDisputed(tx: Transaction, log: Logger, locked: Locked): Promise<void> {
    const { session } = locked;
    if (session.status === 'disputed' || (await store.disputeOpenOn(tx, session.id))) {
      throw conflict(log, locked.ids, 'not_held_dispute_open');
    }
  }

  return {
    claim: async ({ userId }, { idempotencyKey, ...asked }, log, live) => {
      const [claimLimit, answerLimit] = await Promise.all([
        settings.read(NOT_HELD_CLAIM_SETTING, windowHours),
        settings.read(NOT_HELD_ANSWER_SETTING, windowHours),
      ]);
      const done: { ids?: Ids } = {};
      const output = await idempotency.run(
        {
          scope: 'sessions.assessmentNotHeld.claim',
          key: idempotencyKey,
          actorId: userId,
          input: asked,
        },
        async (tx) => {
          const locked = await lockedOf(tx, log, userId, asked.sessionId);
          const { ids, facts, session, at } = locked;
          // B-FA lane k (Q-p10 (a)): the one rule `sessions.get`'s `notHeldClaimOpen` reads too.
          const refused = await claimRefusalOf({
            session,
            facts,
            at,
            claimHours: claimLimit,
            disputeOpen: () => store.disputeOpenOn(tx, session.id),
          });
          if (refused === 'not_held_session') {
            throw refusal(log, ids, 'NOT_FOUND', 'not_held_session');
          }
          if (refused === 'offer_sent') {
            throw conflict(log, ids, 'not_held_window_passed', 'offer_sent');
          }
          if (refused !== null) throw conflict(log, ids, refused);
          const claim: Pick<NotHeldClaim, 'by' | 'at' | 'reason' | 'sessionId'> = {
            by: locked.party,
            at,
            reason: asked.reason,
            sessionId: session.id,
          };
          if (!(await assessments.recordClaim(tx, locked.terms.id, claim))) {
            throw new Error('not-held: a claim read absent under its lock was not written');
          }
          tell(live, locked);
          done.ids = ids;
          return {
            sessionId: session.id,
            claimedAt: at.toISOString(),
            answerBy: new Date(addHours(at, answerLimit)).toISOString(),
          };
        },
      );
      if (done.ids !== undefined)
        log.info(done.ids, 'An assessment was claimed not to have happened');
      return output;
    },

    answer: async ({ userId }, { idempotencyKey, ...asked }, log, live) => {
      const answerLimit = await settings.read(NOT_HELD_ANSWER_SETTING, windowHours);
      const done: { ids?: Ids; offered?: Offered | null } = {};
      const output = await idempotency.run(
        {
          scope: 'sessions.assessmentNotHeld.answer',
          key: idempotencyKey,
          actorId: userId,
          input: asked,
        },
        async (tx) => {
          const locked = await lockedOf(tx, log, userId, asked.sessionId);
          const { ids, at } = locked;
          const { claim } = locked.facts;
          if (claim === null || claim.sessionId !== asked.sessionId) {
            throw refusal(log, ids, 'NOT_FOUND', 'no_claim');
          }
          if (claim.by === locked.party) throw conflict(log, ids, 'not_held_not_yours');
          if (claim.answer !== null) throw conflict(log, ids, 'not_held_once');
          const closesAt = answerClosesAtOf(claim.at, answerLimit);
          if (at.getTime() >= closesAt.getTime())
            throw conflict(log, ids, 'not_held_window_passed');
          if (asked.answer === 'agreed') {
            // 006:T029 amended (SRS DEC-118's note; FR-756's note): only while the programme still
            // awaits its offer and its 24 h run, asked under the programme's lock at the clock's
            // instant; past them the complaint is the route, nothing written.
            if (await assessments.offerStageOver(tx, locked.terms.id, at)) {
              throw conflict(log, ids, 'not_held_offer_sent');
            }
            await refuseWhileDisputed(tx, log, locked);
            if (!(await store.markNotHeldAgreed(tx, asked.sessionId))) {
              throw conflict(log, ids, 'not_held_window_passed', 'session_moved');
            }
            await store.recordEvents(tx, [
              {
                enrollmentId: locked.terms.id,
                sessionId: asked.sessionId,
                kind: 'cancellation_accepted',
                occurredAt: at,
              },
            ]);
            done.offered = await offer.offerLocked(tx, asked.sessionId);
          }
          if (!(await assessments.recordAnswer(tx, locked.terms.id, asked.answer, at))) {
            throw new Error('not-held: a claim read waiting under its lock was not answered');
          }
          tell(live, locked);
          done.ids = ids;
          return { sessionId: asked.sessionId, answer: asked.answer, answeredAt: at.toISOString() };
        },
      );
      if (done.ids !== undefined) {
        log.info(
          { ...done.ids, answer: output.answer },
          'An assessment «did not happen» claim was answered',
        );
        if (done.offered !== undefined && done.offered !== null) offeredLine(log, done.offered);
      }
      return output;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// B-FA lane x (T030, T031; Q-p1, Q-a1, the owner's «موافق», 2026-12-01): the claim as the reads show
// it, each by the rule the answer enforces, so a read and the answer never disagree.

/** The answer's window's end, the claim + `assessment_not_held_answer_hours`: the answer's own. */
export function answerClosesAtOf(claimAt: Date, answerHours: number): Date {
  return new Date(addHours(claimAt, answerHours));
}

/** An agreed claim on `sessionId`, the label's data (Q-10 (a)); null on any other session. */
export function notHeldAgreedOf(
  claim: NotHeldClaim | null,
  sessionId: string,
): NonNullable<SessionsGetOutput['notHeldAgreed']> | null {
  if (claim?.sessionId !== sessionId || claim.answer !== 'agreed' || claim.answeredAt === null) {
    return null;
  }
  return { by: claim.by, reason: claim.reason, answeredAt: claim.answeredAt.toISOString() };
}

/**
 * The claim on `sessionId` still waiting at `at`: unanswered and before the answer's window ends
 * (from its end the answer is refused `not_held_window_passed`); null otherwise.
 */
export function waitingClaimOf(
  claim: NotHeldClaim | null,
  sessionId: string,
  at: Date,
  answerHours: number,
): NonNullable<SessionsGetOutput['notHeldClaim']> | null {
  if (claim?.sessionId !== sessionId || claim.answer !== null) return null;
  const answerBy = answerClosesAtOf(claim.at, answerHours);
  if (at.getTime() >= answerBy.getTime()) return null;
  return {
    by: claim.by,
    reason: claim.reason,
    claimedAt: claim.at.toISOString(),
    answerBy: answerBy.toISOString(),
  };
}

/** `assessment_not_held_answer_hours` as the reads read it (the answer's own setting and schema). */
export function readAnswerHours(settings: SettingsReader): Promise<number> {
  return settings.read(NOT_HELD_ANSWER_SETTING, windowHours);
}

// ---------------------------------------------------------------------------------------------
// B-FA lane k, second run (006:T029; the owner's «أيوة الاتنين» on lane p's Q-p10 (a), 2026-12-01):
// the claim's admission as one rule, which the claim decides by under its locks and `sessions.get`'s
// `notHeldClaimOpen` reads with none, so the phone's link and the claim never disagree.

/** Why a claim is refused, in the claim's order (this file's head, THE CLAIM). */
export type ClaimRefusal =
  | 'not_held_session'
  | 'not_held_once'
  | 'offer_sent'
  | 'not_held_window_passed'
  | 'not_held_dispute_open';

/** What the claim's admission is judged on. */
export interface ClaimCase {
  readonly session: Pick<ClaimedSession, 'status' | 'scheduledEndAt'>;
  readonly facts: Pick<AssessmentFacts, 'claim' | 'state'>;
  /** The database's instant. */
  readonly at: Date;
  /** `assessment_not_held_claim_hours`. */
  readonly claimHours: number;
  /** Whether a session dispute of the session is open; asked last, only when it decides. */
  readonly disputeOpen: () => Promise<boolean>;
}

/**
 * The claim's refusal on an assessment session of a party, or null when it is admitted: a held
 * session (`done`, `student_no_show`; a disputed one is refused for its dispute), no claim yet on the
 * assessment (waiting, refused or agreed), the programme awaiting its offer, before the claim hours
 * from the scheduled end, no dispute open.
 */
export async function claimRefusalOf(claim: ClaimCase): Promise<ClaimRefusal | null> {
  const { session, facts } = claim;
  if (!CLAIMABLE.has(session.status) && session.status !== 'disputed') return 'not_held_session';
  if (facts.claim !== null) return 'not_held_once';
  if (facts.state !== 'awaiting_offer') return 'offer_sent';
  const closesAt = new Date(addHours(session.scheduledEndAt, claim.claimHours));
  if (claim.at.getTime() >= closesAt.getTime()) return 'not_held_window_passed';
  if (session.status === 'disputed' || (await claim.disputeOpen())) return 'not_held_dispute_open';
  return null;
}

/**
 * `sessions.get`'s `notHeldClaimOpen`: whether a claim by its caller, a party of the session, would be
 * admitted now, by `claimRefusalOf` after the claim's own checks of `lockedOf` (both accounts active,
 * the enrollment a programme, the session along its assessment's chain). No lock.
 */
export async function notHeldClaimOpenOf(
  tx: Transaction,
  asked: {
    readonly session: Pick<ClaimedSession, 'id' | 'enrollmentId' | 'status' | 'scheduledEndAt'>;
    readonly facts: AssessmentFacts | null;
    readonly partiesActive: boolean;
  },
  reads: {
    readonly store: Pick<AssessmentNotHeldStore, 'chainOf' | 'disputeOpenOn'>;
    readonly at: Date;
    readonly claimHours: number;
  },
): Promise<boolean> {
  const { session, facts } = asked;
  if (!asked.partiesActive || facts === null) return false;
  const chain = await reads.store.chainOf(tx, session.enrollmentId);
  if (!assessmentChainOf(chain).some(({ id }) => id === session.id)) return false;
  const refused = await claimRefusalOf({
    session,
    facts,
    at: reads.at,
    claimHours: reads.claimHours,
    disputeOpen: () => reads.store.disputeOpenOn(tx, session.id),
  });
  return refused === null;
}

/** `assessment_not_held_claim_hours` as the read reads it (the claim's own setting and schema). */
export function readClaimHours(settings: SettingsReader): Promise<number> {
  return settings.read(NOT_HELD_CLAIM_SETTING, windowHours);
}
