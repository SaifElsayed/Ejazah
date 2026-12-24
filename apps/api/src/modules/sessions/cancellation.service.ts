// T021 of specs/004-sessions: `sessions.cancellation.request` and `.answer` (FR-456, FR-457, FR-458,
// FR-461, FR-485, FR-495; SC-411; research R-310; contracts/app-surface.md,
// "`sessions.cancellation`"; contracts/kernel.md, the rows «cancellation request, a decline» and
// «cancellation accepted»).
//
// WHO MAY ASK OR ANSWER (FR-456, R-GENDER-2). Either party of a session asks; the counterparty
// answers. The caller's own id finds the session, or the request with its session, together with
// its party, so another person's and a nonexistent one answer the same `NOT_FOUND`, and so does the
// requester answering their own request. A counterparty of the other gender by the server's records
// answers that `NOT_FOUND` too, read under the locks as the join reads it (R-GENDER-4).
//
// THE LOCKS (kernel.md; T005's rules; the general rule of Phase 3). A request and a decline take
// `users` (both parties, one call, id order), the session's `enrollments` row, the `sessions` row,
// then `cancellation_requests`: every `session_events` row they write key-shares the enrollment, so
// the enrollment is taken before the session. An acceptance takes «cancellation accepted»'s row:
// `users` (both), the teacher's `lockKey('teacher-slots')`, `enrollments`, `sessions`, the session's
// `session_remedies`, then the request; the make-up it owes is offered in that transaction, under
// those locks, by T028's `offerLocked` (decision 5), one info line `{ remedyId, sessionId,
// enrollmentId, action }` written after the commit (Q11); an acceptance made before T028 landed is
// offered its remedy by T028's sweep (the analysis's F8), and so is one whose student was suspended.
// A request decides on the session's pending request, so it locks that row, when there is one, and
// reads it again (rule 1); the second line is rule 45's partial unique index, whose refusal is
// answered as the same `CANCELLATION_PENDING`. Each decision is read under the locks: the session,
// the request and both accounts read again, and the database's clock read after them
// (`clockTimestamp`), so an answer that waited on a lock past the start is refused (SC-411).
//
// THE WINDOW (FR-458, R-320; decision 14 (ii)). Until the session's scheduled start, with no minimum
// notice: at or after it a request and an answer are refused `CANCELLATION_EXPIRED` and change
// nothing. A request is read as expired from the start whatever its row says;
// `expire-cancellation-requests` (T022) writes `expired` for the record.
//
// A SESSION NO LONGER SCHEDULED (the owner's decision of 2026-11-06 on PR #126's review, follow-up
// 3). Every path that cancels a session leaves its pending request as it is (an administrator's
// cancellation, T023; an enrollment's end, T004 to T006; a complaint's decision, T060), so an
// answer, accept or decline, to a request whose session is no longer `scheduled` is refused
// `SESSION_NOT_SCHEDULED`, read under the locks, nothing written; a request on such a session the
// same.
//
// THE ORDER OF THE REFUSALS. A request: `NOT_FOUND`, `SESSION_NOT_SCHEDULED`,
// `CANCELLATION_EXPIRED`, then `CANCELLATION_PENDING` with the open request's id. An answer (the
// owner's decision of 2026-11-10 on B37, Q2): `NOT_FOUND`, `CANCELLATION_EXPIRED`,
// `SESSION_NOT_SCHEDULED`, then a request no longer pending (answered, or written expired)
// `CONFLICT` with `details.cause` `not_pending`, an addition to the contract (contracts/README.md,
// "Errors").
//
// WHAT IS WRITTEN. A request: one `pending` row and one `session_events` row
// `cancellation_requested`, keyed by the kernel's idempotency (`sessions.cancellation.request`), so
// a retry with the same key answers the first outcome and writes nothing. An answer: the request
// `accepted` or `declined` with `responded_at`, one `session_events` row `cancellation_accepted` or
// `cancellation_declined`, and on an acceptance the session `cancelled_by_agreement` (FR-457), which
// frees both parties' time (ERD §15 rule 19) and counts nothing against either party (FR-485). No
// path here cancels a whole enrollment or moves a session (FR-461).
//
// THE LOG (the owner's rule). Every refusal writes one info line, through this file's `refusal()`,
// with the ids (the session or the request, the caller, and a pending request's id) and the reason
// code, nothing else: never the reason the person wrote.
//
// THE LIVE EVENTS (T066; FR-427; research R-324, item 6; the note under T066, Q3 (a)). Each call is
// handed the request's after-commit list by its router (`ctx.live`). A request adds `session` for the
// counterparty inside the keyed effect, so a replay, which runs no effect, adds nothing; an answer,
// not keyed, adds `session` for the requester inside its own transaction. Both are addressed from
// the session and the request read under the locks; the participant kind sends the list once the
// handler resolves and drops it when it throws.
//
// THE PUSHES (005:T016; FR-619; SRS DEC-70 as amended by DEC-71; the note under T016, Q-N3 (a)). A
// request records `cancellation_requested` for the counterparty and an answer
// `cancellation_request_accepted` or `cancellation_request_declined` for the requester, through
// the writer `main.ts` hands in (`NotificationWriter.record`), each last on its transaction with
// the session's and the enrollment's ids only (R-HONEST-5). The writer queues its push on the
// transaction's after-commit list, so each transaction binds the request's list to itself while it
// runs (`bindToTransaction`, as the person's own deletion does) and unbinds it when it ends; the
// participant kind sends it once the handler resolves, and drops it when it throws. The request's
// is recorded inside the keyed effect, so a replay records nothing. The row references its
// recipient, whose `users` row the transaction already holds `FOR UPDATE` (both parties, first).
// The expiry (`cancellation-expiry.service.ts`) records none in v1.0.
// 004:T090 of specs/004-sessions/tasks.md (R3; SRS DEC-132, DEC-111; FR-CANCEL-1 to FR-CANCEL-5 as
// amended; spec.md FR-456 to FR-459, FR-462, FR-469, FR-495 as amended, FR-515; the notes items 3أ to
// 3د, 5 to 9, 23, 50و, 50أ2 ب5, 50ب5; the owner's decisions of 2026-12-09 to 2026-12-13, R3 (b), R4
// (a)): THE MOVE REQUEST, «طلب نقل حلقة واحدة», on this machinery, its names kept.
//
//   THE NEW TIME. One free occurrence of the teacher's make-up-only times (DEC-111), read by
//   `makeup-options.ts`' `readingIn` in `move-request.ts`' window and kept by its `movable`: an
//   earlier one at least `move_request_earliest_lead_hours` after the picking and after the end of
//   the enrollment's previous session, a later one within the make-up horizon. The student names it
//   on sending (`makeupTimeId` and `localDate`); the teacher's request names none and the student
//   names it on accepting («قبول ونقل الحلقة»). A teacher naming a time, or a student naming none,
//   is refused `VALIDATION_FAILED`. With no free occurrence the request (and the acceptance of the
//   teacher's) is refused `CONFLICT` `no_makeup_time`; a time not among the free ones
//   `SLOT_NOT_OFFERED`. `moveOptions` answers both phones whether one is free, so each disables the
//   action before a press; only the student reads the occurrences.
//   THE HOLD. A pending request holds its time until its answer or lapse (`makeup-options.ts`): two
//   requests on one occurrence, and a request against a make-up's booking, meet on the teacher's
//   `users` row, which every one of them takes first, and the second reads the first's hold under it.
//   THE NOTICE, THE WEEK AND THE SWITCH. A request is refused `CANCELLATION_EXPIRED` later than
//   `move_request_notice_hours` before the session (the start included); `CONFLICT` `weekly_limit`
//   once the party sent `move_requests_per_week` on the enrollment in the rolling week before, a
//   refused one counted (`cancellation-request-counts.repository.ts`), and (004:T114) one that lapsed
//   with no answer not; `CONFLICT` `feature_off` while
//   `move_request_enabled` is 0 (requests sent before go on); the reason is optional, kept when sent.
//   THE TIME TO ANSWER (004:T114, SRS DEC-197). The sending takes `move_request_answer_hours` on top
//   of the notice, and an earlier new time named on it starts no earlier than both together
//   (`move-request.ts`). `moveOptions` answers why none may be sent, in the request's own order, and
//   when the week lets another; while a request is pending on the session it lists the times the
//   student accepts the teacher's request with, under the acceptance's lead, and gives no such reason.
//   THE LAPSE. `move-request-deadline.ts`: `move_request_notice_hours` before the earlier of the
//   session's time and the new time. An answer at or after it is refused `CANCELLATION_EXPIRED`.
//   THE ACCEPTANCE. In one transaction under «cancellation accepted»'s locks, widened to
//   `bookOnTime`'s order (`users`, the key, the enrollment's weekly slots, the teacher's kept make-up
//   times, the enrollment, the session, its remedies, the request): the new time read again free
//   under them (its own hold left out), the request `accepted` (the teacher's with the time the
//   student picked), the session `cancelled_by_agreement`, and its make-up booked on the new time
//   (`bookMoveOn`, the remedy never offered for a choice). The database's exclusion rolls the whole
//   acceptance back, `MAKEUP_REFUSED`. A request sent before T090 (a student's with no time) is
//   accepted as before: the remedy offered by `offerLocked`.
//   THE DECLINE frees the held time with the request's status; the session stays where it is.
//
// Every refusal writes nothing and one info line of ids and its cause (`refusal()`).
import type {
  SessionsCancellationAnswerInput,
  SessionsCancellationAnswerOutput,
  SessionsCancellationMoveOptionsInput,
  SessionsCancellationMoveOptionsOutput,
  SessionsCancellationRequestInput,
  SessionsCancellationRequestOutput,
  SessionsGetOutput,
  SessionsMoveRefusalCause,
} from '@ijazah/contracts';
import { MOVE_REQUEST_NO_REASON_TEXT } from '@ijazah/contracts';
import {
  addMinutes,
  addSeconds,
  type LocalDate,
  resolveLocalDateTime,
  unixSeconds,
} from '@ijazah/time';
import { z } from 'zod';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import { isUniqueViolation } from '../../platform/db/db-errors.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import {
  DomainError,
  type ErrorCode,
  type FieldIssue,
} from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { bindToTransaction, type LivePublisher } from '../../platform/live/live-publisher.js';
import type { Logger } from '../../platform/logging/logger.js';
import { moveRequestAnswerHours } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { keptMakeupTimesOf, type MakeupTimeRow } from '../catalog/index.js';
import { sessionPartiesOf } from '../identity/index.js';
import { type PartyRequest, partyRequestsSince } from './cancellation-request-counts.repository.js';
import {
  answerRequest,
  type CancellationRequestRow,
  cancelByAgreement,
  insertRequest,
  lockRemediesOf,
  lockRequests,
  lockSessions,
  lockTeacherSlots,
  pendingRequestOf,
  previousSessionEndOf,
  requestById,
  requestOfParty,
  type RequestedTime,
} from './cancellation.repository.js';
import { type EnrollmentSide, weeklySlotIdsOf } from './enrollment-side.port.js';
import { lockMakeupTimes, lockSlots } from './makeup-booking.repository.js';
import {
  bookMoveOn,
  type MakeupBooked,
  makeupRefusalOf,
  type MoveBookingStore,
  moveBookingStore,
} from './makeup-booking.service.js';
import {
  createMakeupOccurrences,
  MAKEUP_LEAD_SETTING,
  MAKEUP_TIME_HORIZON_SETTING,
  type MakeupOccurrence,
  type MoveOccurrences,
} from './makeup-options.js';
import { moveRequestLapsesAt } from './move-request-deadline.js';
import {
  MOVE_REQUEST_ANSWER_SETTING,
  MOVE_REQUEST_EARLIEST_LEAD_SETTING,
  MOVE_REQUEST_NOTICE_SETTING,
  MOVE_REQUESTS_PER_WEEK_SETTING,
  movable,
  moveRequestHours,
  moveRequestOn,
  moveRequestsPerWeek,
  moveWindowOf,
  nextRequestAt,
  type SendingHours,
  sendableAt,
  sendingLeadHours,
  weekOpensAt,
} from './move-request.js';
import { offeredLine, type RemedyOffer, windowsAt } from './remedy-offer.service.js';
import { recordSessionEvents, type SessionEventRecord } from './session-events.repository.js';
import { lockSessionParties, type PartySessionRow, sessionOfParty } from './sessions.repository.js';

/** What the cancellation reads, locks and writes, each on the caller's transaction; faked in a spec. */
export interface CancellationStore {
  /** The session when `userId` is one of its two parties, else null; no lock. */
  sessionOfParty(
    tx: Transaction,
    sessionId: string,
    userId: string,
  ): Promise<PartySessionRow | null>;
  /** The request when `userId` is a party of its session, else null; no lock. */
  requestOfParty(
    tx: Transaction,
    requestId: string,
    userId: string,
  ): Promise<CancellationRequestRow | null>;
  /** The live accounts' genders from identity's records; a deleted one is absent. */
  partiesOf(
    tx: Transaction,
    userIds: readonly string[],
  ): Promise<ReadonlyMap<string, { readonly gender: 'male' | 'female' }>>;
  /** Both accounts, `FOR UPDATE`, in one call. */
  lockAccounts(tx: Transaction, userIds: readonly string[]): Promise<void>;
  /** The teacher's `lockKey('teacher-slots')`. */
  lockTeacherSlots(tx: Transaction, teacherUserId: string): Promise<void>;
  /** 004:T090: the enrollment's weekly slots, `FOR UPDATE`, in one call in id order. */
  lockSlots(tx: Transaction, ids: readonly string[]): Promise<void>;
  /** 004:T090: catalog's entry, the teacher's kept make-up times (no lock). */
  keptMakeupTimesOf(tx: Transaction, teacherUserId: string): Promise<readonly MakeupTimeRow[]>;
  /** 004:T090: the make-up times' rows, `FOR UPDATE`, in one call in id order. */
  lockMakeupTimes(tx: Transaction, ids: readonly string[]): Promise<void>;
  lockSessions(tx: Transaction, ids: readonly string[]): Promise<void>;
  /** The session's remedy rows, `FOR UPDATE`. */
  lockRemediesOf(tx: Transaction, sessionId: string): Promise<void>;
  lockRequests(tx: Transaction, ids: readonly string[]): Promise<void>;
  /** The session's pending request's id, else null. */
  pendingRequestOf(tx: Transaction, sessionId: string): Promise<string | null>;
  requestById(tx: Transaction, id: string): Promise<CancellationRequestRow | null>;
  insertRequest(
    tx: Transaction,
    row: {
      readonly sessionId: string;
      readonly requestedByUserId: string;
      readonly reason: string | null;
      readonly requested: RequestedTime | null;
    },
  ): Promise<string>;
  /**
   * The conditional answer, with the time the student picked on the teacher's request; whether it
   * moved the row.
   */
  answerRequest(
    tx: Transaction,
    id: string,
    answer: 'accepted' | 'declined',
    at: Date,
    picked?: RequestedTime | null,
  ): Promise<boolean>;
  /** The conditional cancellation; whether it moved the row. */
  cancelByAgreement(tx: Transaction, sessionId: string): Promise<boolean>;
  /** 004:T090: the end of the enrollment's latest session holding time before `before`. */
  previousSessionEndOf(tx: Transaction, enrollmentId: string, before: Date): Promise<Date | null>;
  /** 004:T090: the party's requests on the enrollment sent after `since`. */
  partyRequestsSince(
    tx: Transaction,
    enrollmentId: string,
    userId: string,
    since: Date,
  ): Promise<readonly PartyRequest[]>;
  /** T004's writer of `session_events` rows. */
  recordEvents(tx: Transaction, events: readonly SessionEventRecord[]): Promise<void>;
}

/** The store over sessions' tables, the kernel's locks and identity's accounts (R-API-6). */
export const cancellationStore: CancellationStore = {
  sessionOfParty,
  requestOfParty,
  partiesOf: sessionPartiesOf,
  lockAccounts: lockSessionParties,
  lockTeacherSlots,
  lockSlots,
  keptMakeupTimesOf,
  lockMakeupTimes,
  lockSessions,
  lockRemediesOf,
  lockRequests,
  pendingRequestOf,
  requestById,
  insertRequest,
  answerRequest,
  cancelByAgreement,
  previousSessionEndOf,
  partyRequestsSince,
  recordEvents: recordSessionEvents,
};

/** The person asking, from the server-held session. */
export interface CancellationCaller {
  readonly userId: string;
}

/**
 * `sessions.cancellation.request` and `.answer`; T066: `live` is the request's after-commit list
 * (`ctx.live`), the call's `session` event added to it. 004:T090: `.moveOptions`.
 */
export interface CancellationServices {
  request(
    caller: CancellationCaller,
    input: SessionsCancellationRequestInput,
    log: Logger,
    live: LivePublisher,
  ): Promise<SessionsCancellationRequestOutput>;
  answer(
    caller: CancellationCaller,
    input: SessionsCancellationAnswerInput,
    log: Logger,
    live: LivePublisher,
  ): Promise<SessionsCancellationAnswerOutput>;
  /** 004:T090: the new times a move request of the session may take, at the database's clock. */
  moveOptions(
    caller: CancellationCaller,
    input: SessionsCancellationMoveOptionsInput,
    log: Logger,
  ): Promise<SessionsCancellationMoveOptionsOutput>;
}

/** 005:T016: the kinds a request and an answer push (FR-619; DEC-71). */
export type CancellationNoticeKind =
  'cancellation_requested' | 'cancellation_request_accepted' | 'cancellation_request_declined';

/**
 * 005:T016: where a request and an answer record their push, on their own transaction; `main.ts`
 * binds it to the notifications module's `NotificationWriter`.
 */
export interface CancellationNotices {
  record(
    tx: Transaction,
    notice: {
      readonly userId: string;
      readonly type: CancellationNoticeKind;
      readonly payload: { readonly sessionId: string; readonly enrollmentId: string };
    },
  ): Promise<unknown>;
}

export interface CancellationDependencies {
  readonly transactions: Transactions;
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  /** 004:T090: and the reads the make-up times' occurrences take (`makeup-options.ts`). */
  readonly enrollments: Pick<
    EnrollmentSide,
    'lockEnrollments' | 'enrollmentFor' | 'heldTimesOf' | 'programmeTimesOf'
  >;
  /** 004:T090: the move request's settings and its switch, each read at its decision. */
  readonly settings: SettingsReader;
  /** 005:T016: the pushes' writer. */
  readonly notifications: CancellationNotices;
  /** T028: the make-up a request of before T090 owes, offered under the acceptance's locks. */
  readonly offer: Pick<RemedyOffer, 'offerLocked'>;
  readonly store?: CancellationStore;
  /** 004:T090: the occurrences; `createMakeupOccurrences({ enrollments, settings })` unless faked. */
  readonly occurrences?: MoveOccurrences;
  /** 004:T090: an accepted move's booking writes; `moveBookingStore` unless a spec fakes them. */
  readonly moveBooking?: MoveBookingStore;
  /** The database's clock on a transaction (`clockTimestamp`). */
  readonly clock?: (tx: Transaction) => Promise<Date>;
}

/** Why a request or an answer was refused, as its one log line names it. */
type RefusalReason =
  | 'not_a_party'
  | 'own_request'
  | 'gender_differs'
  | 'not_scheduled'
  | 'request_pending'
  | 'not_pending'
  // 004:T090.
  | 'too_late'
  | 'lapsed'
  | 'time_required'
  | 'time_not_allowed'
  | 'not_offered'
  | 'makeup_refused'
  | SessionsMoveRefusalCause;

/** The ids a refusal's line names: the session or the request, the caller, a pending request. */
interface RefusalIds {
  readonly sessionId?: string;
  readonly requestId?: string;
  readonly userId: string;
}

/**
 * Logs the refusal with ids and its reason only, and answers the error to throw, marked «logged»
 * so `onError` writes no second line (PR #130's review, round 1, Minor 4).
 */
function refusal(
  log: Logger,
  ids: RefusalIds,
  errorCode: ErrorCode,
  reason: RefusalReason,
  // The shape of DomainError's own options (`domain-error.ts`), written out so no literal index is.
  details?: { readonly details?: readonly FieldIssue[]; readonly cause?: unknown },
): DomainError {
  log.info({ ...ids, errorCode, reason }, 'A cancellation request or answer was refused');
  return markRefusalLogged(new DomainError(errorCode, undefined, details));
}

/** 004:T090: a move's `CONFLICT`, its cause in `details.cause`. */
function moveConflict(log: Logger, ids: RefusalIds, cause: SessionsMoveRefusalCause): DomainError {
  return refusal(log, ids, 'CONFLICT', cause, { details: [{ path: 'cause', code: cause }] });
}

const SCOPE = 'sessions.cancellation.request';

const wholeHours = z.int().nonnegative();
const positiveWhole = z.int().positive();

/** `HH:MM` of an `HH:MM:SS` column, as the contract carries a time of day. */
const HOURS_AND_MINUTES = '00:00'.length;

/** The seconds of a minute, to read a session's length from its instants. */
const SECONDS_PER_MINUTE = unixSeconds(new Date(addMinutes(new Date(0), 1)));

/** 004:T090: the occurrence a caller names, by its time and local date. */
interface NamedTime {
  readonly makeupTimeId: string;
  readonly localDate: LocalDate;
}

/** The named time of an input: both fields, one alone, or none. */
function namedTimeOf(input: {
  readonly makeupTimeId?: string | undefined;
  readonly localDate?: string | undefined;
}): NamedTime | 'partial' | null {
  if (input.makeupTimeId === undefined && input.localDate === undefined) return null;
  if (input.makeupTimeId === undefined || input.localDate === undefined) return 'partial';
  return { makeupTimeId: input.makeupTimeId, localDate: input.localDate as LocalDate };
}

/** The instant a requested time starts, resolved by `packages/time` (R-TIME-2); null for none. */
export function requestedStartOf(requested: RequestedTime | null): Date | null {
  if (requested === null) return null;
  const { localDate, startTimeLocal, timezone } = requested;
  return new Date(
    resolveLocalDateTime({ localDate, localTime: startTimeLocal, timezone }).startsAt,
  );
}

/** The requested time an occurrence is. */
const requestedOf = (occurrence: MakeupOccurrence): RequestedTime => ({
  makeupTimeId: occurrence.makeupTimeId,
  localDate: occurrence.localDate,
  startTimeLocal: occurrence.startTimeLocal,
  timezone: occurrence.timezone,
});

/** 004:T090: the reading's subject: the session, its parties and its length. */
const subjectOf = (session: PartySessionRow) => ({
  sessionId: session.id,
  enrollmentId: session.enrollmentId,
  studentUserId: session.studentUserId,
  teacherUserId: session.teacherUserId,
  lengthMinutes: Math.round(
    (unixSeconds(session.endsAt) - unixSeconds(session.startsAt)) / SECONDS_PER_MINUTE,
  ),
});

/** 004:T090: an occurrence as `moveOptions` answers it to the student (`makeupOption`). */
const optionOf = (occurrence: MakeupOccurrence) => ({
  makeupTimeId: occurrence.makeupTimeId,
  localDate: occurrence.localDate,
  startTimeLocal: occurrence.startTimeLocal.slice(0, HOURS_AND_MINUTES),
  timezone: occurrence.timezone,
  startsAt: occurrence.startsAt.toISOString(),
  // A make-up time's length is one of the session lengths (catalog's check).
  durationMinutes:
    occurrence.durationMinutes as SessionsCancellationMoveOptionsOutput['options'][number]['durationMinutes'],
  state: occurrence.state,
});

export function createCancellationServices({
  transactions,
  idempotency,
  enrollments,
  settings,
  notifications,
  offer,
  store = cancellationStore,
  occurrences = createMakeupOccurrences({ enrollments, settings }),
  moveBooking = moveBookingStore,
  clock = clockTimestamp,
}: CancellationDependencies): CancellationServices {
  /** The session's two accounts, in id order (rule 2). */
  const partiesInOrder = (session: PartySessionRow) =>
    [session.studentUserId, session.teacherUserId].sort();

  /** 004:T090: the notice, read at each decision. */
  const notice = () => settings.read(MOVE_REQUEST_NOTICE_SETTING, moveRequestHours);

  /** T114: the notice and the answering time, read at each sending. */
  async function sendingHours(): Promise<SendingHours> {
    const [noticeHours, answerHours] = await Promise.all([
      notice(),
      settings.read(MOVE_REQUEST_ANSWER_SETTING, moveRequestAnswerHours),
    ]);
    return { noticeHours, answerHours };
  }

  /** T114: when `userId` may send another request on `session`'s enrollment; null for now. */
  async function nextRequestOf(
    tx: Transaction,
    session: PartySessionRow,
    userId: string,
    at: Date,
    limits: { readonly perWeek: number; readonly noticeHours: number },
  ): Promise<Date | null> {
    const sent = await store.partyRequestsSince(tx, session.enrollmentId, userId, weekOpensAt(at));
    return nextRequestAt(
      sent.map(({ status, createdAt, sessionStartsAt, requested }) => ({
        status,
        createdAt,
        lapsesAt: moveRequestLapsesAt(
          sessionStartsAt,
          requestedStartOf(requested),
          limits.noticeHours,
        ),
      })),
      at,
      limits.perWeek,
    );
  }

  /**
   * Under the locks: the session read again, the other gender refused as a nonexistent session;
   * answers the session and the database's clock read after them. Each path then refuses in its
   * own order.
   */
  async function decidable(
    tx: Transaction,
    sessionId: string,
    log: Logger,
    ids: RefusalIds,
  ): Promise<{ readonly session: PartySessionRow; readonly at: Date }> {
    const session = await store.sessionOfParty(tx, sessionId, ids.userId);
    if (session === null) throw refusal(log, ids, 'NOT_FOUND', 'not_a_party');
    const parties = await store.partiesOf(tx, partiesInOrder(session));
    const own = parties.get(ids.userId);
    const other = parties.get(
      session.studentUserId === ids.userId ? session.teacherUserId : session.studentUserId,
    );
    if (own === undefined) throw refusal(log, ids, 'NOT_FOUND', 'not_a_party');
    if (other !== undefined && other.gender !== own.gender) {
      throw refusal(log, ids, 'NOT_FOUND', 'gender_differs');
    }
    return { session, at: await clock(tx) };
  }

  /** A session no longer `scheduled` refused `SESSION_NOT_SCHEDULED`. */
  function notScheduled(session: PartySessionRow, log: Logger, ids: RefusalIds): void {
    if (session.status !== 'scheduled') {
      throw refusal(log, ids, 'SESSION_NOT_SCHEDULED', 'not_scheduled');
    }
  }

  /**
   * 004:T090: the free occurrences a move of `session` may take, picked at `pickedAt` (this file's
   * head, THE NEW TIME), the held time of `exceptRequestId` left out; on the caller's locks. T114:
   * `sending` the notice and the answering time an earlier one leaves on the sending; none on an
   * acceptance.
   */
  async function freeMovesOf(
    tx: Transaction,
    session: PartySessionRow,
    pickedAt: Date,
    {
      sending,
      exceptRequestId,
    }: { readonly sending?: SendingHours; readonly exceptRequestId?: string },
  ): Promise<readonly MakeupOccurrence[]> {
    const [makeupLeadHours, horizonDays, earliestLeadHours, previousEndsAt] = await Promise.all([
      settings.read(MAKEUP_LEAD_SETTING, wholeHours),
      settings.read(MAKEUP_TIME_HORIZON_SETTING, positiveWhole),
      settings.read(MOVE_REQUEST_EARLIEST_LEAD_SETTING, moveRequestHours),
      store.previousSessionEndOf(tx, session.enrollmentId, session.startsAt),
    ]);
    const reading = await occurrences.readingIn(
      tx,
      subjectOf(session),
      moveWindowOf(pickedAt, { makeupLeadHours, horizonDays }),
      pickedAt,
      exceptRequestId,
    );
    return reading.occurrences.filter(
      ({ state, startsAt }) =>
        state === 'free' &&
        movable(startsAt, {
          pickedAt,
          sessionStartsAt: session.startsAt,
          previousEndsAt,
          earliestLeadHours:
            sending === undefined
              ? earliestLeadHours
              : sendingLeadHours({ earliestLeadHours, ...sending }),
        }),
    );
  }

  /**
   * 004:T090: `requested`, a pending request's own held time, as a free occurrence at `at`, read
   * at its start with its own hold left out; undefined when it is no longer free.
   */
  async function stillFree(
    tx: Transaction,
    session: PartySessionRow,
    requestId: string,
    requested: RequestedTime,
    at: Date,
  ): Promise<MakeupOccurrence | undefined> {
    const startsAt = requestedStartOf(requested);
    if (startsAt === null) return undefined;
    const reading = await occurrences.readingIn(
      tx,
      subjectOf(session),
      { from: startsAt, to: new Date(addSeconds(startsAt, 1)) },
      at,
      requestId,
    );
    return reading.occurrences.find(
      ({ makeupTimeId, localDate, state }) =>
        state === 'free' &&
        makeupTimeId === requested.makeupTimeId &&
        localDate === requested.localDate,
    );
  }

  /** T066: `session` for `to`, the session's other party, read under the call's locks. */
  const tell = (live: LivePublisher, to: string, session: PartySessionRow): void => {
    live.afterCommit([to], {
      type: 'session',
      sessionId: session.id,
      enrollmentId: session.enrollmentId,
    });
  };

  /** The party of `session` who is not `userId`. */
  const counterpartyOf = (session: PartySessionRow, userId: string): string =>
    session.studentUserId === userId ? session.teacherUserId : session.studentUserId;

  /** 005:T016: `work` on `tx` with the request's list bound to it, unbound when it ends. */
  async function bound<T>(tx: Transaction, live: LivePublisher, work: () => Promise<T>) {
    const unbind = bindToTransaction(tx, live);
    try {
      return await work();
    } finally {
      unbind();
    }
  }

  /** 005:T016: the push `type` for `to`, with the session's ids only (R-HONEST-5). */
  const notify = (
    tx: Transaction,
    to: string,
    type: CancellationNoticeKind,
    session: PartySessionRow,
  ) =>
    notifications.record(tx, {
      userId: to,
      type,
      payload: { sessionId: session.id, enrollmentId: session.enrollmentId },
    });

  /** 004:T090: `names` says whether the caller must name a time (this file's head, THE NEW TIME). */
  function namedByRole(
    named: NamedTime | 'partial' | null,
    names: boolean,
    log: Logger,
    ids: RefusalIds,
  ): NamedTime | null {
    if (named === 'partial' || (names && named === null)) {
      throw refusal(log, ids, 'VALIDATION_FAILED', 'time_required', {
        details: [{ path: 'makeupTimeId', code: 'required' }],
      });
    }
    if (!names && named !== null) {
      throw refusal(log, ids, 'VALIDATION_FAILED', 'time_not_allowed', {
        details: [{ path: 'makeupTimeId', code: 'not_allowed' }],
      });
    }
    return named;
  }

  /** 004:T090: the named time among `free`, else `SLOT_NOT_OFFERED`. */
  function chosenAmong(
    free: readonly MakeupOccurrence[],
    named: NamedTime,
    log: Logger,
    ids: RefusalIds,
  ): MakeupOccurrence {
    const chosen = free.find(
      ({ makeupTimeId, localDate }) =>
        makeupTimeId === named.makeupTimeId && localDate === named.localDate,
    );
    if (chosen === undefined) throw refusal(log, ids, 'SLOT_NOT_OFFERED', 'not_offered');
    return chosen;
  }

  /** 004:T090: an accepted move's booking; the database's exclusion logged as its refusal's line. */
  async function bookMove(
    tx: Transaction,
    session: PartySessionRow,
    occurrence: MakeupOccurrence,
    at: Date,
    log: Logger,
    ids: RefusalIds,
  ): Promise<MakeupBooked> {
    try {
      return await bookMoveOn(
        tx,
        {
          sessionId: session.id,
          enrollmentId: session.enrollmentId,
          studentUserId: session.studentUserId,
          teacherUserId: session.teacherUserId,
          occurrence,
          at,
          windows: await windowsAt(settings, at),
        },
        moveBooking,
      );
    } catch (error: unknown) {
      if (makeupRefusalOf(error) === null) throw error;
      throw refusal(log, ids, 'MAKEUP_REFUSED', 'makeup_refused', { cause: error });
    }
  }

  return {
    request: ({ userId }, { idempotencyKey, ...asked }, log, live) =>
      idempotency.run({ scope: SCOPE, key: idempotencyKey, actorId: userId, input: asked }, (tx) =>
        bound(tx, live, async () => {
          const ids = { sessionId: asked.sessionId, userId };
          const seen = await store.sessionOfParty(tx, asked.sessionId, userId);
          if (seen === null) throw refusal(log, ids, 'NOT_FOUND', 'not_a_party');
          await store.lockAccounts(tx, partiesInOrder(seen));
          // 004:T090: the key and the kept make-up times' rows, the new time read from them and
          // its row referenced by the request (row-lock.ts, Phase 3's general rule).
          await store.lockTeacherSlots(tx, seen.teacherUserId);
          const kept = await store.keptMakeupTimesOf(tx, seen.teacherUserId);
          await store.lockMakeupTimes(tx, kept.map(({ id }) => id).sort());
          await enrollments.lockEnrollments(tx, [seen.enrollmentId]);
          await store.lockSessions(tx, [seen.id]);
          let pending = await store.pendingRequestOf(tx, seen.id);
          if (pending !== null) {
            await store.lockRequests(tx, [pending]);
            pending = await store.pendingRequestOf(tx, seen.id);
          }
          const { session, at } = await decidable(tx, seen.id, log, ids);
          // The request's order (approved 2026-11-10; 004:T090): the status, the switch, the named
          // time, the notice (in place of the start), a pending request, the week, then the times.
          notScheduled(session, log, ids);
          if (!(await moveRequestOn(settings))) throw moveConflict(log, ids, 'feature_off');
          const named = namedByRole(namedTimeOf(asked), session.studentUserId === userId, log, ids);
          const hours = await sendingHours();
          const { noticeHours } = hours;
          if (!sendableAt(session.startsAt, at, hours)) {
            throw refusal(log, ids, 'CANCELLATION_EXPIRED', 'too_late');
          }
          if (pending !== null) {
            throw refusal(
              log,
              { ...ids, requestId: pending },
              'CANCELLATION_PENDING',
              'request_pending',
              { details: [{ path: 'requestId', code: pending }] },
            );
          }
          const perWeek = await settings.read(MOVE_REQUESTS_PER_WEEK_SETTING, moveRequestsPerWeek);
          if ((await nextRequestOf(tx, session, userId, at, { perWeek, noticeHours })) !== null) {
            throw moveConflict(log, ids, 'weekly_limit');
          }
          const free = await freeMovesOf(tx, session, at, { sending: hours });
          if (free.length === 0) throw moveConflict(log, ids, 'no_makeup_time');
          const chosen = named === null ? null : chosenAmong(free, named, log, ids);
          let requestId: string;
          try {
            requestId = await store.insertRequest(tx, {
              sessionId: session.id,
              requestedByUserId: userId,
              reason: asked.reason ?? null,
              requested: chosen === null ? null : requestedOf(chosen),
            });
          } catch (error: unknown) {
            if (isUniqueViolation(error, 'cancellation_requests_one_pending_key')) {
              throw refusal(log, ids, 'CANCELLATION_PENDING', 'request_pending', { cause: error });
            }
            throw error;
          }
          await store.recordEvents(tx, [
            {
              enrollmentId: session.enrollmentId,
              sessionId: session.id,
              kind: 'cancellation_requested',
              occurredAt: at,
            },
          ]);
          // T066: inside the keyed effect, so a replay adds nothing.
          tell(live, counterpartyOf(session, userId), session);
          // 005:T016: last on the keyed transaction, so a replay records nothing.
          await notify(tx, counterpartyOf(session, userId), 'cancellation_requested', session);
          return {
            requestId,
            status: 'pending' as const,
            expiresAt: moveRequestLapsesAt(
              session.startsAt,
              chosen?.startsAt ?? null,
              noticeHours,
            ).toISOString(),
          };
        }),
      ),

    answer: async ({ userId }, { requestId, accept, ...picked }, log, live) => {
      const answered = await transactions.run((tx) =>
        bound(tx, live, async () => {
          const found = await store.requestOfParty(tx, requestId, userId);
          if (found === null) throw refusal(log, { requestId, userId }, 'NOT_FOUND', 'not_a_party');
          if (found.requestedByUserId === userId) {
            throw refusal(log, { requestId, userId }, 'NOT_FOUND', 'own_request');
          }
          const seen = await store.sessionOfParty(tx, found.sessionId, userId);
          if (seen === null) throw refusal(log, { requestId, userId }, 'NOT_FOUND', 'not_a_party');
          const ids = { requestId, sessionId: seen.id, userId };

          await store.lockAccounts(tx, partiesInOrder(seen));
          if (accept) {
            // 004:T090: `bookOnTime`'s order: the key, the enrollment's weekly slots, the teacher's
            // kept make-up times (read under the key, which every make-up time's write takes first).
            await store.lockTeacherSlots(tx, seen.teacherUserId);
            const terms = await enrollments.enrollmentFor(tx, seen.enrollmentId);
            if (terms !== null) {
              await store.lockSlots(tx, [...new Set(weeklySlotIdsOf(terms))].sort());
            }
            const kept = await store.keptMakeupTimesOf(tx, seen.teacherUserId);
            await store.lockMakeupTimes(tx, kept.map(({ id }) => id).sort());
          }
          await enrollments.lockEnrollments(tx, [seen.enrollmentId]);
          await store.lockSessions(tx, [seen.id]);
          if (accept) await store.lockRemediesOf(tx, seen.id);
          await store.lockRequests(tx, [requestId]);

          const request = await store.requestById(tx, requestId);
          // A request is never deleted (data-model.md §2.6); its row stands under its own lock.
          if (request === null) throw new Error('sessions: a locked cancellation request vanished');
          const { session, at } = await decidable(tx, seen.id, log, ids);
          // 004:T090: the student names the time on accepting the teacher's request; the teacher
          // never names one, and a decline names none.
          const named = accept
            ? namedByRole(
                namedTimeOf(picked),
                session.studentUserId === userId &&
                  request.requestedByUserId === session.teacherUserId,
                log,
                ids,
              )
            : namedByRole(namedTimeOf(picked), false, log, ids);
          // The answer's order (the owner's decision of 2026-11-10, B37 Q2): the lapse (004:T090:
          // the notice before the earlier time), the status, then the request no longer pending,
          // `CONFLICT` with `details.cause` `not_pending`.
          const lapsesAt = moveRequestLapsesAt(
            session.startsAt,
            requestedStartOf(request.requested),
            await notice(),
          );
          if (at.getTime() >= lapsesAt.getTime()) {
            throw refusal(log, ids, 'CANCELLATION_EXPIRED', 'lapsed');
          }
          notScheduled(session, log, ids);
          if (request.status !== 'pending') {
            throw refusal(log, ids, 'CONFLICT', 'not_pending', {
              details: [{ path: 'cause', code: 'not_pending' }],
            });
          }

          const status = accept ? ('accepted' as const) : ('declined' as const);
          if (!accept) {
            await store.answerRequest(tx, requestId, status, at);
          } else if (named !== null) {
            // 004:T090: the teacher's request; the student's pick among the times free now.
            const free = await freeMovesOf(tx, session, at, { exceptRequestId: request.id });
            if (free.length === 0) throw moveConflict(log, ids, 'no_makeup_time');
            const chosen = chosenAmong(free, named, log, ids);
            await store.answerRequest(tx, requestId, status, at, requestedOf(chosen));
            await store.cancelByAgreement(tx, session.id);
            await bookMove(tx, session, chosen, at, log, ids);
          } else if (request.requested !== null) {
            // 004:T090: the student's request; its held time, read again free under the locks.
            const held = await stillFree(tx, session, request.id, request.requested, at);
            if (held === undefined) throw refusal(log, ids, 'SLOT_NOT_OFFERED', 'not_offered');
            await store.answerRequest(tx, requestId, status, at);
            await store.cancelByAgreement(tx, session.id);
            await bookMove(tx, session, held, at, log, ids);
          } else {
            // A request of before 004:T090: cancelled by agreement, its make-up offered (T028).
            await store.answerRequest(tx, requestId, status, at);
            await store.cancelByAgreement(tx, session.id);
          }
          await store.recordEvents(tx, [
            {
              enrollmentId: session.enrollmentId,
              sessionId: session.id,
              kind: accept ? 'cancellation_accepted' : 'cancellation_declined',
              occurredAt: at,
            },
          ]);
          const offered =
            accept && named === null && request.requested === null
              ? await offer.offerLocked(tx, session.id)
              : null;
          // T066: to the requester, inside this transaction.
          tell(live, request.requestedByUserId, session);
          // 005:T016: last on this transaction.
          await notify(
            tx,
            request.requestedByUserId,
            accept ? 'cancellation_request_accepted' : 'cancellation_request_declined',
            session,
          );
          return {
            offered,
            output: {
              requestId,
              status,
              sessionStatus: accept ? ('cancelled_by_agreement' as const) : session.status,
            },
          };
        }),
      );
      if (answered.offered !== null) offeredLine(log, answered.offered);
      return answered.output;
    },

    moveOptions: ({ userId }, { sessionId }, log) =>
      transactions.run(async (tx) => {
        const { session, at } = await decidable(tx, sessionId, log, { sessionId, userId });
        // The sheet's line reads the two numbers (`move_request_notice_hours`, the week's count).
        const [hours, perWeek] = await Promise.all([
          sendingHours(),
          settings.read(MOVE_REQUESTS_PER_WEEK_SETTING, moveRequestsPerWeek),
        ]);
        const { noticeHours } = hours;
        // The sheet's line says how long before the session a request is sent: both together.
        const numbers = { noticeHours: noticeHours + hours.answerHours, perWeek };
        const none = { available: false, options: [], ...numbers };
        if (session.status !== 'scheduled') return none;
        if (!(await moveRequestOn(settings))) return { ...none, unavailable: 'feature_off' };
        // T114: a pending request is answered, not sent: its times under the acceptance's lead.
        const answering = (await store.pendingRequestOf(tx, session.id)) !== null;
        if (!answering) {
          if (!sendableAt(session.startsAt, at, hours)) return { ...none, unavailable: 'too_late' };
          const next = await nextRequestOf(tx, session, userId, at, { perWeek, noticeHours });
          if (next !== null) {
            return { ...none, unavailable: 'weekly_limit', nextRequestAt: next.toISOString() };
          }
        }
        const free = await freeMovesOf(tx, session, at, answering ? {} : { sending: hours });
        if (free.length === 0) return { ...none, unavailable: 'no_makeup_time' };
        return {
          available: true,
          // The teacher reads whether one is free, never the student's other times.
          options: session.studentUserId === userId ? free.map(optionOf) : [],
          ...numbers,
        };
      }),
  };
}

/** `sessions.get`'s `cancellation`, as the contract shapes it. */
export type CancellationView = NonNullable<SessionsGetOutput['cancellation']>;

/** 004:T090: a requested time as the views carry it, its instant resolved; nothing for none. */
export function requestedViewOf(requested: RequestedTime | null) {
  const startsAt = requestedStartOf(requested);
  if (requested === null || startsAt === null) return {};
  return {
    requested: {
      localDate: requested.localDate,
      startTimeLocal: requested.startTimeLocal.slice(0, HOURS_AND_MINUTES),
      timezone: requested.timezone,
      startsAt: startsAt.toISOString(),
    },
  };
}

/**
 * The session's latest request as `viewerId` reads it at `at` (FR-458, FR-495): a stored `pending`
 * reads as `expired` from its lapse (004:T090: `noticeHours` before the earlier of the session's and
 * the new time) and once the session is no longer `scheduled` (follow-up 3 of PR #126's review:
 * «shown as over»); its expiry is the lapse, the answer's deadline («ردّ قبل …»). 004:T090: the new
 * time once chosen («القديم ← الجديد»), the reason always (`MOVE_REQUEST_NO_REASON_TEXT` when none
 * was sent, the owner's (أ) of 12/14).
 */
export function cancellationViewOf(
  request: CancellationRequestRow,
  session: Pick<PartySessionRow, 'startsAt' | 'status'>,
  viewerId: string,
  at: Date,
  noticeHours: number,
): CancellationView {
  const lapsesAt = moveRequestLapsesAt(
    session.startsAt,
    requestedStartOf(request.requested),
    noticeHours,
  );
  const over = session.status !== 'scheduled' || at.getTime() >= lapsesAt.getTime();
  return {
    requestId: request.id,
    requestedByMe: request.requestedByUserId === viewerId,
    reason: request.reason ?? MOVE_REQUEST_NO_REASON_TEXT,
    // 004:T090 (B1 (a1)): an administrator's withdrawal reads to the parties as over.
    status:
      request.status === 'withdrawn' || (request.status === 'pending' && over)
        ? 'expired'
        : request.status,
    expiresAt: lapsesAt.toISOString(),
    ...requestedViewOf(request.requested),
  };
}
