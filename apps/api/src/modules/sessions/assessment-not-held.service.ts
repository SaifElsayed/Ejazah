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
// from it), while the programme awaits its offer (once the offer is sent the assessment is settled)
// and the offer's window runs (review 3, L2-3: past it nobody could agree to the claim),
// once per assessment (rule 91: a programme carries one claim), never while a session dispute of the
// session is open (read under the session's lock, which a dispute's raising takes before its
// insert). Refused `CONFLICT` `not_held_once`, `not_held_window_passed`, `not_held_dispute_open`, in
// that order. Written: the programme's `not_held_*` through booking's side; nothing else changes
// until the answer, and while the claim waits the outcome reads `waiting` (`assessment-outcome.ts`),
// so the offer's 24 h and the release wait.
//
// THE ANSWER. The other party, within `assessment_not_held_answer_hours` (48) of the claim and, while
// the offer is awaited, before its window closes when that is earlier (review 3, L2-3; the `answerBy`
// every reader says, `answerEndOf`), once:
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
// while the programme awaits its offer: once it is sent `not_held_offer_sent`, closed or its 24 h
// passed (booking's `offerWindowClosesAt` under the programme's lock) `not_held_window_passed`,
// nothing written. A claim on a `done`
// session no longer holds the outcome (`assessment-outcome.ts`); `refused` stays allowed.
//
// THE LOCKS (kernel.md's row; «cancellation accepted»'s, as the make-up's offer needs). `users` (both
// parties, one call, id order), the teacher's `lockKey('teacher-slots')`, `programmes` then
// `enrollments` (`EnrollmentSide.lockEnrollments`), the session, its `session_remedies`; then the
// programme's columns, the chain, the session and the disputes read again under them, and the
// database's clock. Two claims at once, or a claim and a dispute's raising, serialize on the session
// row (tests/db-integrity/assessment-not-held.spec.ts).
//
// THE NEW TIME (002:T247, batch DC-B; SRS DEC-118 as amended; the owner's answers of 2026-12-19 and
// 2026-12-22). A claim may name one free occurrence of the teacher's make-up times (`makeupTimeId`,
// `localDate`, both or neither, else `VALIDATION_FAILED`, `time_required`), from
// `move_request_earliest_lead_hours` (24) ahead of it, inside `assessment_reschedule_days` (7), its
// answer still open after it (`redoTimesOf`, `options`' own list): read under the locks, no longer
// free `SLOT_NOT_OFFERED`, nothing written. It is held on the programme until the answer, for every
// reading of the make-up times (`makeup-options.ts`); the answer closes 12 hours before it when that
// is earlier (`not-held-deadline.ts`), and from the close, a refusal, or the end of the programme or
// of the claim nobody holds it, with no write. `agreed` books the make-up on it in the same
// transaction, as an accepted move's (`bookMoveOn`; the database's exclusion `MAKEUP_REFUSED`, all
// rolled back); a time stopped or taken meanwhile leaves the agreement standing: the make-up is
// offered as for a claim without one, the answer says `timeUnavailable`, one line `time_unavailable`.
//
// ITS LOCKS. A claim naming a time and an agreement take, in `bookOnTime`'s order between the key and
// the programme, the enrollment's weekly slots and the teacher's kept make-up times. Two claims, a
// claim and a move request, or a claim and a booking on one occurrence meet on the teacher's `users`
// row, taken first; the one after reads the hold or the session
// (tests/db-integrity/assessment-redo-time.spec.ts).
//
// Keyed by the kernel's idempotency, so a retry with the same key answers the first outcome and
// writes nothing; `rate_limit_assessment_not_held` is the router's. The other party is told
// on the live channel, `session` and `enrollment`, inside the keyed effect. 004:T111 (SRS DEC-194): an
// agreement whose make-up is booked at once tells both `makeup_booked`; one whose make-up is offered
// tells the student as any offer does.
//
// THE LOG (FR-760). Every refusal one info line of ids, the code and the reason code; a claim and an
// answer one line of ids after the commit, an agreement's offer its own (`offeredLine`). Never the
// reason the person wrote.
import type {
  SessionsAssessmentNotHeldAnswerInput,
  SessionsAssessmentNotHeldAnswerOutput,
  SessionsAssessmentNotHeldClaimInput,
  SessionsAssessmentNotHeldClaimOutput,
  SessionsAssessmentNotHeldOptionsInput,
  SessionsAssessmentNotHeldOptionsOutput,
  SessionsAssessmentNotHeldRefusalCause,
  SessionsGetOutput,
} from '@ijazah/contracts';
import { addHours, addSeconds } from '@ijazah/time';
import { z } from 'zod';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import {
  DomainError,
  type ErrorCode,
  type FieldIssue,
} from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { type LivePublisher, onList } from '../../platform/live/live-publisher.js';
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
import {
  type EnrollmentSide,
  type EnrollmentTerms,
  weeklySlotIdsOf,
} from './enrollment-side.port.js';
import {
  bookMoveOn,
  type MakeupBooked,
  makeupRefusalOf,
  type MoveBookingStore,
  moveBookingStore,
} from './makeup-booking.service.js';
import { type MakeupNotices, tell as tellPush } from './makeup-notices.js';
import {
  ASSESSMENT_RESCHEDULE_SETTING,
  assessmentWindowOf,
  type MakeupOccurrence,
  type MakeupSubject,
  type MoveOccurrences,
} from './makeup-options.js';
import { MOVE_REQUEST_EARLIEST_LEAD_SETTING, moveRequestHours } from './move-request.js';
import {
  answerClosesAtOf,
  type NotHeldAnswerHours,
  readAnswerHours,
  redoStartsAt,
  type RedoTime,
} from './not-held-deadline.js';
import {
  HOURS_AND_MINUTES,
  type PostponementPickStore,
  postponementPickStore,
  timeOf,
} from './postponement.service.js';
import { type Offered, offeredLine, type RemedyOffer, windowsAt } from './remedy-offer.service.js';
import { recordSessionEvents, type SessionEventRecord } from './session-events.repository.js';
import { lockSessionParties } from './sessions.repository.js';
import type { PartyStanding } from './sessions.service.js';

/** Hours after the session's end a party may claim it did not happen (SRS §3.14, 48). */
export const NOT_HELD_CLAIM_SETTING = 'assessment_not_held_claim_hours';

/** The claim hours' read-site schema: whole hours, at least 1 (the registry bounds them, 1 to 72). */
const windowHours = z.int().positive();
/** 002:T247: the reschedule days' read-site schema (the registry bounds them, 1 to 28). */
const rescheduleDays = z.int().positive();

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
  /** 002:T247: `sessions.assessmentNotHeld.options`, the new times the claim may name. */
  options(
    caller: NotHeldCaller,
    input: SessionsAssessmentNotHeldOptionsInput,
    log: Logger,
  ): Promise<SessionsAssessmentNotHeldOptionsOutput>;
}

export interface AssessmentNotHeldDependencies {
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  readonly enrollments: Pick<EnrollmentSide, 'enrollmentFor' | 'lockEnrollments'>;
  /** Booking's side of the programme's columns (`assessment-not-held.port.ts`). */
  readonly assessments: Pick<
    AssessmentSide,
    'assessmentOf' | 'recordClaim' | 'recordAnswer' | 'offerWindowClosesAt'
  >;
  readonly settings: SettingsReader;
  /** T028: the agreed session's make-up, offered under the answer's locks. */
  readonly offer: Pick<RemedyOffer, 'offerLocked'>;
  /** 002:T247: the times' read, outside the keyed effects. */
  readonly transactions: Transactions;
  /** 002:T247: the teacher's make-up occurrences in a window (`makeup-options.ts`' `readingIn`). */
  readonly occurrences: MoveOccurrences;
  /** 002:T247: the slots' and the make-up times' locks a new time takes; faked in a spec. */
  readonly pickStore?: PostponementPickStore;
  /** 002:T247: the make-up booked on the new time (`bookMoveOn`'s writes); faked in a spec. */
  readonly moveBooking?: MoveBookingStore;
  readonly store?: AssessmentNotHeldStore;
  /** The database's clock on a transaction (`clockTimestamp`). */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  /** 004:T111: the notifications' writer; absent, a make-up booked here pushes nothing. */
  readonly notices?: MakeupNotices;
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
  // Review 3, L2-3: refused `not_held_window_passed`, the log saying which end passed.
  | 'offer_window_passed'
  | 'programme_closed'
  | 'session_moved'
  // 002:T247: the new time.
  | 'time_required'
  | 'not_offered'
  | 'makeup_refused'
  | SessionsAssessmentNotHeldRefusalCause;

interface Ids {
  readonly sessionId: string;
  readonly userId: string;
  readonly enrollmentId?: string;
}

const REFUSED = 'An assessment «did not happen» call was refused';

/** Logs the refusal with ids and its reason only; the error to throw, marked «logged». */
function refusal(
  log: Logger,
  ids: Ids,
  errorCode: ErrorCode,
  reason: RefusalReason,
  details?: { readonly details: readonly FieldIssue[] },
): DomainError {
  log.info({ ...ids, errorCode, reason }, REFUSED);
  return markRefusalLogged(new DomainError(errorCode, undefined, details));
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

/** 002:T247: what a claim's new time is read for. */
interface RedoSubject {
  readonly terms: EnrollmentTerms;
  readonly sessionId: string;
  readonly at: Date;
}

const subjectOf = ({ terms, sessionId }: Omit<RedoSubject, 'at'>): MakeupSubject => ({
  sessionId,
  enrollmentId: terms.id,
  studentUserId: terms.studentUserId,
  teacherUserId: terms.teacherUserId,
  lengthMinutes: terms.durationMinutes,
});

/** 002:T247: an occurrence as the programme's columns hold it. */
const requestedOf = (time: MakeupOccurrence): RedoTime => ({
  makeupTimeId: time.makeupTimeId,
  localDate: time.localDate,
  startTimeLocal: time.startTimeLocal,
  timezone: time.timezone,
});

export function createAssessmentNotHeld({
  idempotency,
  enrollments,
  assessments,
  settings,
  offer,
  transactions,
  occurrences,
  pickStore = postponementPickStore,
  moveBooking = moveBookingStore,
  store = assessmentNotHeldStore,
  clock = clockTimestamp,
  notices,
}: AssessmentNotHeldDependencies): AssessmentNotHeld {
  /**
   * 002:T247: the new times a claim made at `at` may name (this file's head, THE NEW TIME), nearest
   * first; on the caller's transaction, under its locks when it holds them.
   */
  async function redoTimesOf(
    tx: Transaction,
    subject: RedoSubject,
  ): Promise<readonly MakeupOccurrence[]> {
    const { at } = subject;
    const [leadHours, days, hours] = await Promise.all([
      settings.read(MOVE_REQUEST_EARLIEST_LEAD_SETTING, moveRequestHours),
      settings.read(ASSESSMENT_RESCHEDULE_SETTING, rescheduleDays),
      readAnswerHours(settings),
    ]);
    const window = assessmentWindowOf(at, at, { leadHours, days });
    const { occurrences: read } = await occurrences.readingIn(tx, subjectOf(subject), window, at);
    return read.filter(
      (time) => time.state === 'free' && answerClosesAtOf(at, requestedOf(time), hours) > at,
    );
  }

  /**
   * 002:T247: the time an agreed claim holds, read again free under the locks, else undefined: taken,
   * stopped, or its make-up time changed since. Its own hold ended with the answer, written before.
   */
  async function stillFree(
    tx: Transaction,
    subject: RedoSubject,
    requested: RedoTime,
  ): Promise<MakeupOccurrence | undefined> {
    const from = redoStartsAt(requested);
    const window = { from, to: new Date(addSeconds(from, 1)) };
    const reading = await occurrences.readingIn(tx, subjectOf(subject), window, subject.at);
    return reading.occurrences.find(
      (time) =>
        time.state === 'free' &&
        time.makeupTimeId === requested.makeupTimeId &&
        time.localDate === requested.localDate &&
        time.startTimeLocal === requested.startTimeLocal &&
        time.timezone === requested.timezone,
    );
  }

  /** 002:T247: books the agreed session's make-up on `occurrence`, as an accepted move's. */
  async function bookRedo(
    tx: Transaction,
    log: Logger,
    ids: Ids,
    { terms, sessionId, at }: RedoSubject,
    occurrence: MakeupOccurrence,
  ): Promise<MakeupBooked> {
    try {
      return await bookMoveOn(
        tx,
        {
          sessionId,
          enrollmentId: terms.id,
          studentUserId: terms.studentUserId,
          teacherUserId: terms.teacherUserId,
          occurrence,
          at,
          windows: await windowsAt(settings, at),
        },
        moveBooking,
      );
    } catch (error: unknown) {
      if (makeupRefusalOf(error) === null) throw error;
      throw refusal(log, ids, 'MAKEUP_REFUSED', 'makeup_refused');
    }
  }

  /** The session's parties, the locks in kernel.md's order, and everything read again under them. */
  async function lockedOf(
    tx: Transaction,
    log: Logger,
    userId: string,
    sessionId: string,
    /** 002:T247: also the weekly slots and the make-up times, for a new time (ITS LOCKS). */
    withTimes: boolean,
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
    if (withTimes) {
      // The slots and the times read again under the key, which every write of either takes first.
      const slotted = await enrollments.enrollmentFor(tx, known.id);
      if (slotted === null) throw new Error('not-held: a seen enrollment vanished');
      await pickStore.lockSlots(tx, [...new Set(weeklySlotIdsOf(slotted))].sort());
      const kept = await pickStore.keptMakeupTimesOf(tx, known.teacherUserId);
      await pickStore.lockMakeupTimes(tx, kept.map(({ id }) => id).sort());
    }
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
      const [claimLimit, answerHours] = await Promise.all([
        settings.read(NOT_HELD_CLAIM_SETTING, windowHours),
        readAnswerHours(settings),
      ]);
      // 002:T247: one field without the other, refused before anything is read.
      const { makeupTimeId, localDate } = asked;
      if ((makeupTimeId === undefined) !== (localDate === undefined)) {
        throw refusal(
          log,
          { sessionId: asked.sessionId, userId },
          'VALIDATION_FAILED',
          'time_required',
          { details: [{ path: 'makeupTimeId', code: 'required' }] },
        );
      }
      const withTime = makeupTimeId !== undefined;
      const done: { ids?: Ids; makeupTimeId?: string } = {};
      const output = await idempotency.run(
        {
          scope: 'sessions.assessmentNotHeld.claim',
          key: idempotencyKey,
          actorId: userId,
          input: asked,
        },
        async (tx) => {
          const locked = await lockedOf(tx, log, userId, asked.sessionId, withTime);
          const { ids, facts, session, at } = locked;
          // B-FA lane k (Q-p10 (a)): the one rule `sessions.get`'s `notHeldClaimOpen` reads too.
          const refused = await claimRefusalOf({
            session,
            facts,
            at,
            claimHours: claimLimit,
            offerWindowClosesAt: () => assessments.offerWindowClosesAt(tx, locked.terms.id),
            disputeOpen: () => store.disputeOpenOn(tx, session.id),
          });
          if (refused === 'not_held_session') {
            throw refusal(log, ids, 'NOT_FOUND', 'not_held_session');
          }
          if (refused === 'offer_sent' || refused === 'offer_window_passed') {
            throw conflict(log, ids, 'not_held_window_passed', refused);
          }
          if (refused !== null) throw conflict(log, ids, refused);
          // 002:T247: the new time, read free under the locks before anything is written.
          let requested: RedoTime | null = null;
          if (withTime) {
            const { terms } = locked;
            const time = (await redoTimesOf(tx, { terms, sessionId: session.id, at })).find(
              (free) => free.makeupTimeId === makeupTimeId && free.localDate === localDate,
            );
            if (time === undefined) throw refusal(log, ids, 'SLOT_NOT_OFFERED', 'not_offered');
            requested = requestedOf(time);
          }
          const claimed = await assessments.recordClaim(tx, locked.terms.id, {
            by: locked.party,
            at,
            reason: asked.reason,
            sessionId: session.id,
            requested,
          });
          if (!claimed) {
            throw new Error('not-held: a claim read absent under its lock was not written');
          }
          // Read after the claim: one on a `student_no_show` holds the outcome, so the window waits.
          const offerCloses = await assessments.offerWindowClosesAt(tx, locked.terms.id);
          tell(live, locked);
          done.ids = ids;
          if (requested !== null) done.makeupTimeId = requested.makeupTimeId;
          return {
            sessionId: session.id,
            claimedAt: at.toISOString(),
            answerBy: answerEndOf({ at, requested }, answerHours, offerCloses).toISOString(),
          };
        },
      );
      if (done.ids !== undefined) {
        log.info(
          {
            ...done.ids,
            ...(done.makeupTimeId === undefined ? {} : { makeupTimeId: done.makeupTimeId }),
          },
          'An assessment was claimed not to have happened',
        );
      }
      return output;
    },

    answer: async ({ userId }, { idempotencyKey, ...asked }, log, live) => {
      const answerHours = await readAnswerHours(settings);
      const done: {
        ids?: Ids;
        offered?: Offered | null;
        /** 002:T247: the make-up an agreement booked. */
        makeupSessionId?: string;
        /** 002:T247: the make-up time of a claim's new time, no longer free at the agreement. */
        unavailable?: string;
      } = {};
      const output = await idempotency.run(
        {
          scope: 'sessions.assessmentNotHeld.answer',
          key: idempotencyKey,
          actorId: userId,
          input: asked,
        },
        (tx) =>
          onList(tx, live, async () => {
            // 002:T247: an agreement may book the claim's new time.
            const agreed = asked.answer === 'agreed';
            const locked = await lockedOf(tx, log, userId, asked.sessionId, agreed);
            const { ids, at } = locked;
            const { claim, state } = locked.facts;
            if (claim === null || claim.sessionId !== asked.sessionId) {
              throw refusal(log, ids, 'NOT_FOUND', 'no_claim');
            }
            if (claim.by === locked.party) throw conflict(log, ids, 'not_held_not_yours');
            if (claim.answer !== null) throw conflict(log, ids, 'not_held_once');
            // Review 3, L2-3: with the awaited offer's window, asked under the programme's lock; past it
            // the complaint is the route, nothing written.
            const closesAt = answerEndOf(
              claim,
              answerHours,
              await assessments.offerWindowClosesAt(tx, locked.terms.id),
            );
            if (at.getTime() >= closesAt.getTime())
              throw conflict(log, ids, 'not_held_window_passed');
            if (agreed) {
              // 006:T029 amended (SRS DEC-118's note; FR-756's note): only while the programme still
              // awaits its offer; «sent» is said only of one that was.
              if (state === 'closed') {
                throw conflict(log, ids, 'not_held_window_passed', 'programme_closed');
              }
              if (state !== 'awaiting_offer') throw conflict(log, ids, 'not_held_offer_sent');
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
            }
            if (!(await assessments.recordAnswer(tx, locked.terms.id, asked.answer, at))) {
              throw new Error('not-held: a claim read waiting under its lock was not answered');
            }
            const answered = {
              sessionId: asked.sessionId,
              answer: asked.answer,
              answeredAt: at.toISOString(),
            };
            tell(live, locked);
            done.ids = ids;
            if (!agreed) return answered;
            // 002:T247: the make-up on the claim's new time while it is still free, after the answer,
            // which ends the claim's own hold; else offered as for a claim naming none.
            const requested = claim.requested ?? null;
            const subject = { terms: locked.terms, sessionId: asked.sessionId, at };
            const time = requested === null ? undefined : await stillFree(tx, subject, requested);
            if (time !== undefined) {
              const booked = await bookRedo(tx, log, ids, subject, time);
              const { makeupSessionId, startsAt } = booked;
              done.makeupSessionId = makeupSessionId;
              const { studentUserId, teacherUserId, id: enrollmentId } = locked.terms;
              const parties = [studentUserId, teacherUserId].sort();
              await tellPush(notices, tx, parties, 'makeup_booked', {
                sessionId: makeupSessionId,
                enrollmentId,
              });
              return { ...answered, makeup: { makeupSessionId, startsAt: startsAt.toISOString() } };
            }
            done.offered = await offer.offerLocked(tx, asked.sessionId);
            if (requested === null) return answered;
            done.unavailable = requested.makeupTimeId;
            return { ...answered, timeUnavailable: true as const };
          }),
      );
      if (done.ids !== undefined) {
        log.info(
          {
            ...done.ids,
            answer: output.answer,
            ...(done.makeupSessionId === undefined
              ? {}
              : { makeupSessionId: done.makeupSessionId }),
          },
          'An assessment «did not happen» claim was answered',
        );
        if (done.unavailable !== undefined) {
          log.info(
            { ...done.ids, makeupTimeId: done.unavailable, reason: 'time_unavailable' },
            "An agreed claim's new time was no longer free; its make-up is offered instead",
          );
        }
        if (done.offered !== undefined && done.offered !== null) offeredLine(log, done.offered);
      }
      return output;
    },

    // 002:T247 (this file's head, THE NEW TIME): no lock, no write.
    options: async ({ userId }, { sessionId }, log) =>
      transactions.run(async (tx) => {
        const ids = { sessionId, userId };
        const session = await store.sessionOf(tx, sessionId);
        const terms =
          session === null ? null : await enrollments.enrollmentFor(tx, session.enrollmentId);
        if (
          session === null ||
          terms === null ||
          (terms.studentUserId !== userId && terms.teacherUserId !== userId)
        ) {
          throw refusal(log, ids, 'NOT_FOUND', 'not_a_party');
        }
        const counterpartyId =
          terms.studentUserId === userId ? terms.teacherUserId : terms.studentUserId;
        const standings = await store.partiesOf(tx, [terms.studentUserId, terms.teacherUserId]);
        const own = standings.get(userId);
        const counterparty = standings.get(counterpartyId);
        if (own === undefined) throw refusal(log, ids, 'NOT_FOUND', 'not_a_party');
        if (counterparty !== undefined && counterparty.gender !== own.gender) {
          throw refusal(log, ids, 'NOT_FOUND', 'gender_differs');
        }
        const [windowDays, claimHours] = await Promise.all([
          settings.read(ASSESSMENT_RESCHEDULE_SETTING, rescheduleDays),
          readClaimHours(settings),
        ]);
        const at = await clock(tx);
        const open = await notHeldClaimOpenOf(
          tx,
          {
            session,
            facts: await assessments.assessmentOf(tx, terms.id),
            partiesActive:
              own.accountStatus === 'active' && counterparty?.accountStatus === 'active',
          },
          {
            store,
            at,
            claimHours,
            offerWindowClosesAt: () => assessments.offerWindowClosesAt(tx, terms.id),
          },
        );
        if (!open) return { times: [], windowDays };
        const times = await redoTimesOf(tx, { terms, sessionId, at });
        return { times: times.map(timeOf), windowDays };
      }),
  };
}

// ---------------------------------------------------------------------------------------------
// B-FA lane x (T030, T031; Q-p1, Q-a1, the owner's «موافق», 2026-12-01): the claim as the reads show
// it, each by the rule the answer enforces, so a read and the answer never disagree.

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
 * Review 3, L2-3: the instant from which `claim` can no longer be answered: its own close
 * (`answerClosesAtOf`), or the awaited offer's window's when that is earlier.
 */
function answerEndOf(
  claim: Pick<NotHeldClaim, 'at' | 'requested'>,
  answerHours: NotHeldAnswerHours,
  offerWindowClosesAt: Date | null,
): Date {
  const own = answerClosesAtOf(claim.at, claim.requested, answerHours);
  return offerWindowClosesAt !== null && offerWindowClosesAt.getTime() < own.getTime()
    ? offerWindowClosesAt
    : own;
}

/** The offer's stage as a reader of a waiting claim holds it. */
export interface ClaimOfferStage {
  readonly state: AssessmentFacts['state'];
  /** `AssessmentSide.offerWindowClosesAt`. */
  readonly offerWindowClosesAt: Date | null;
}

/**
 * The claim on `sessionId` still waiting at `at`: unanswered, the programme awaiting its offer, and
 * before the answer's end (from it the answer is refused `not_held_window_passed`); null otherwise.
 */
export function waitingClaimOf(
  claim: NotHeldClaim | null,
  sessionId: string,
  at: Date,
  answerHours: NotHeldAnswerHours,
  stage: ClaimOfferStage,
): NonNullable<SessionsGetOutput['notHeldClaim']> | null {
  if (claim?.sessionId !== sessionId || claim.answer !== null) return null;
  if (stage.state !== 'awaiting_offer') return null;
  const answerBy = answerEndOf(claim, answerHours, stage.offerWindowClosesAt);
  if (at.getTime() >= answerBy.getTime()) return null;
  const { requested } = claim;
  return {
    by: claim.by,
    reason: claim.reason,
    claimedAt: claim.at.toISOString(),
    answerBy: answerBy.toISOString(),
    // 002:T247: the new time it asks for.
    ...(requested === null || requested === undefined
      ? {}
      : {
          requested: {
            localDate: requested.localDate,
            startTimeLocal: requested.startTimeLocal.slice(0, HOURS_AND_MINUTES),
            timezone: requested.timezone,
            startsAt: redoStartsAt(requested).toISOString(),
          },
        }),
  };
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
  | 'offer_window_passed'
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
  /** `AssessmentSide.offerWindowClosesAt`; asked only when it decides. */
  readonly offerWindowClosesAt: () => Promise<Date | null>;
  /** Whether a session dispute of the session is open; asked last, only when it decides. */
  readonly disputeOpen: () => Promise<boolean>;
}

/**
 * The claim's refusal on an assessment session of a party, or null when it is admitted: a held
 * session (`done`, `student_no_show`; a disputed one is refused for its dispute), no claim yet on the
 * assessment (waiting, refused or agreed), the programme awaiting its offer, before the claim hours
 * from the scheduled end and the offer's window's close, no dispute open.
 */
export async function claimRefusalOf(claim: ClaimCase): Promise<ClaimRefusal | null> {
  const { session, facts } = claim;
  if (!CLAIMABLE.has(session.status) && session.status !== 'disputed') return 'not_held_session';
  if (facts.claim !== null) return 'not_held_once';
  if (facts.state !== 'awaiting_offer') return 'offer_sent';
  const closesAt = new Date(addHours(session.scheduledEndAt, claim.claimHours));
  if (claim.at.getTime() >= closesAt.getTime()) return 'not_held_window_passed';
  const offerCloses = await claim.offerWindowClosesAt();
  if (offerCloses !== null && claim.at.getTime() >= offerCloses.getTime()) {
    return 'offer_window_passed';
  }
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
    readonly offerWindowClosesAt: ClaimCase['offerWindowClosesAt'];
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
    offerWindowClosesAt: reads.offerWindowClosesAt,
    disputeOpen: () => reads.store.disputeOpenOn(tx, session.id),
  });
  return refused === null;
}

/** `assessment_not_held_claim_hours` as the read reads it (the claim's own setting and schema). */
export function readClaimHours(settings: SettingsReader): Promise<number> {
  return settings.read(NOT_HELD_CLAIM_SETTING, windowHours);
}
