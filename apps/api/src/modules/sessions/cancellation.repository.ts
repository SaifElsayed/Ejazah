// T021 of specs/004-sessions (FR-456 to FR-458; research R-310; data-model.md §2.6): the queries of
// `cancellation_requests`, each on the caller's transaction. The rules (who may ask or answer, the
// locks, the order, the refusals) are `cancellation.service.ts`'. A request's session is read by its
// party together, so another person's request answers as a nonexistent one (R-GENDER-2).
//
// One pending request per session is the database's (ERD §15 rule 45,
// `cancellation_requests_one_pending_key`); an answer is a conditional update on the request still
// `pending`, and an acceptance's cancellation a conditional update on the session still
// `scheduled`, so a row another path moved meanwhile is left as it is. A soft-deleted session is
// left out by the client's extension (T148).
//
// 004:T090 (SRS DEC-132; ERD changelog row 108): the request carries its new time, one occurrence of
// the teacher's make-up-only times (`requested_*`, all four NULL or all set), written at the sending
// on the student's request and at the acceptance on the teacher's, and its reason is optional. The
// times pending requests hold (`heldMoveTimesAmong`), the enrollment's previous session's end
// (`previousSessionEndOf`) and the sweep's due requests by their lapse (`dueForExpiry`) are read
// here; the instants are resolved by the callers through `packages/time` (R-DB-4).
import {
  addDays,
  calendarDateOf,
  dateColumnOf,
  type LocalDate,
  type LocalTime,
  localTimeOf,
  timeColumnOf,
} from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockKey, lockRows } from '../../platform/db/row-lock.js';
import { TIME_FREEING_STATUSES } from './sessions.repository.js';

type Client = Pick<Transaction, 'cancellationRequest' | 'session' | 'sessionRemedy'>;

/** `cancellation_request_status` (ERD §5); 004:T090 (B1 (a1)): `withdrawn` by an administrator. */
export type CancellationRequestStatus =
  'pending' | 'accepted' | 'declined' | 'expired' | 'withdrawn';

/** 004:T090: a request's new time, one occurrence of a make-up-only time, in the time's own zone. */
export interface RequestedTime {
  readonly makeupTimeId: string;
  readonly localDate: LocalDate;
  /** `HH:MM:SS`, as the column holds it. */
  readonly startTimeLocal: LocalTime;
  readonly timezone: string;
}

/** A request as the service decides on it and as `sessions.get` shows it. */
export interface CancellationRequestRow {
  readonly id: string;
  readonly sessionId: string;
  readonly requestedByUserId: string;
  /** 004:T090: optional, kept when sent. */
  readonly reason: string | null;
  readonly status: CancellationRequestStatus;
  /** 004:T090: the new time; null on the teacher's request until its acceptance, and on a request of before. */
  readonly requested: RequestedTime | null;
  /** 004:T090: when it was sent (the week's count, the administrator's record). */
  readonly createdAt: Date;
}

/** The stored columns of a requested time. */
interface RequestedColumns {
  readonly requestedMakeupTimeId: string | null;
  readonly requestedDateLocal: Date | null;
  readonly requestedStartTimeLocal: Date | null;
  readonly requestedTimezone: string | null;
}

/** The requested time of the stored columns; null unless all four are set (the migration's check). */
export function requestedTimeOf(columns: RequestedColumns): RequestedTime | null {
  const { requestedMakeupTimeId, requestedDateLocal, requestedStartTimeLocal, requestedTimezone } =
    columns;
  if (
    requestedMakeupTimeId === null ||
    requestedDateLocal === null ||
    requestedStartTimeLocal === null ||
    requestedTimezone === null
  ) {
    return null;
  }
  return {
    makeupTimeId: requestedMakeupTimeId,
    localDate: calendarDateOf(requestedDateLocal),
    startTimeLocal: localTimeOf(requestedStartTimeLocal),
    timezone: requestedTimezone,
  };
}

/** The columns a requested time is written to. */
function requestedColumnsOf(requested: RequestedTime): RequestedColumns {
  return {
    requestedMakeupTimeId: requested.makeupTimeId,
    requestedDateLocal: dateColumnOf(requested.localDate),
    requestedStartTimeLocal: timeColumnOf(requested.startTimeLocal),
    requestedTimezone: requested.timezone,
  };
}

/** A stored row as the service reads it. */
function rowOf(
  stored: RequestedColumns & {
    readonly id: string;
    readonly sessionId: string;
    readonly requestedByUserId: string;
    readonly reason: string | null;
    readonly status: CancellationRequestStatus;
    readonly createdAt: Date;
  },
): CancellationRequestRow {
  return {
    id: stored.id,
    sessionId: stored.sessionId,
    requestedByUserId: stored.requestedByUserId,
    reason: stored.reason,
    status: stored.status,
    requested: requestedTimeOf(stored),
    createdAt: stored.createdAt,
  };
}

/**
 * The request `requestId` when `userId` is a party of its session, else null: by the primary key,
 * the session's two parties in the same statement. No lock.
 */
export async function requestOfParty(
  tx: Pick<Client, 'cancellationRequest'>,
  requestId: string,
  userId: string,
): Promise<CancellationRequestRow | null> {
  const found = await tx.cancellationRequest.findFirst({
    where: {
      id: requestId,
      session: { deletedAt: null, OR: [{ studentUserId: userId }, { teacherUserId: userId }] },
    },
    select: {
      id: true,
      sessionId: true,
      requestedByUserId: true,
      reason: true,
      status: true,
      requestedMakeupTimeId: true,
      requestedDateLocal: true,
      requestedStartTimeLocal: true,
      requestedTimezone: true,
      createdAt: true,
    },
  });
  return found === null ? null : rowOf(found);
}

/** The request `id`, read again under the caller's locks. */
export async function requestById(
  tx: Pick<Client, 'cancellationRequest'>,
  id: string,
): Promise<CancellationRequestRow | null> {
  const found = await tx.cancellationRequest.findUnique({
    where: { id },
    select: {
      id: true,
      sessionId: true,
      requestedByUserId: true,
      reason: true,
      status: true,
      requestedMakeupTimeId: true,
      requestedDateLocal: true,
      requestedStartTimeLocal: true,
      requestedTimezone: true,
      createdAt: true,
    },
  });
  return found === null ? null : rowOf(found);
}

/** The session's pending request's id, else null; over rule 45's partial unique index. */
export async function pendingRequestOf(
  tx: Pick<Client, 'cancellationRequest'>,
  sessionId: string,
): Promise<string | null> {
  const found = await tx.cancellationRequest.findFirst({
    where: { sessionId, status: 'pending' },
    select: { id: true },
  });
  return found?.id ?? null;
}

/**
 * The session's latest request, by id (uuidv7, so the newest), whatever its status, for
 * `sessions.get`; null when it has none. Over the `session_id` index, bounded by the session's
 * requests (one pending at a time).
 */
export async function latestRequestOf(
  tx: Pick<Client, 'cancellationRequest'>,
  sessionId: string,
): Promise<CancellationRequestRow | null> {
  const found = await tx.cancellationRequest.findFirst({
    where: { sessionId },
    orderBy: { id: 'desc' },
    select: {
      id: true,
      sessionId: true,
      requestedByUserId: true,
      reason: true,
      status: true,
      requestedMakeupTimeId: true,
      requestedDateLocal: true,
      requestedStartTimeLocal: true,
      requestedTimezone: true,
      createdAt: true,
    },
  });
  return found === null ? null : rowOf(found);
}

/**
 * Of `sessionIds`, those with a request pending at `at`: stored `pending`, its session still
 * `scheduled` and not started (FR-458: a request is expired from the start whatever its row says,
 * and over once its session is cancelled by another path), for the lists' `pendingCancellation`.
 * One statement over rule 45's partial unique index; bounded by the ids the caller holds.
 */
export async function pendingCancellationsAmong(
  tx: Pick<Client, 'cancellationRequest'>,
  sessionIds: readonly string[],
  at: Date,
): Promise<ReadonlySet<string>> {
  if (sessionIds.length === 0) return new Set();
  const rows = await tx.cancellationRequest.findMany({
    where: {
      sessionId: { in: [...sessionIds] },
      status: 'pending',
      session: { status: 'scheduled', scheduledStartAt: { gt: at } },
    },
    select: { sessionId: true },
  });
  return new Set(rows.map(({ sessionId }) => sessionId));
}

/**
 * A new request, `pending`; its id. The database refuses a second pending one (rule 45). 004:T090:
 * the reason only when sent, the requested time only when chosen (the student's request).
 */
export async function insertRequest(
  tx: Pick<Client, 'cancellationRequest'>,
  row: {
    readonly sessionId: string;
    readonly requestedByUserId: string;
    readonly reason: string | null;
    readonly requested: RequestedTime | null;
  },
): Promise<string> {
  const { requested, ...rest } = row;
  const { id } = await tx.cancellationRequest.create({
    data: {
      ...rest,
      ...(requested === null ? {} : requestedColumnsOf(requested)),
      status: 'pending',
    },
    select: { id: true },
  });
  return id;
}

/**
 * Writes the answer where the request is still `pending`; whether it moved the row. 004:T090: an
 * acceptance of the teacher's request writes the time the student picked with it.
 */
export async function answerRequest(
  tx: Pick<Client, 'cancellationRequest'>,
  id: string,
  answer: 'accepted' | 'declined',
  at: Date,
  picked: RequestedTime | null = null,
): Promise<boolean> {
  const { count } = await tx.cancellationRequest.updateMany({
    where: { id, status: 'pending' },
    data: {
      status: answer,
      respondedAt: at,
      ...(picked === null ? {} : requestedColumnsOf(picked)),
    },
  });
  return count === 1;
}

/**
 * Sets the session `cancelled_by_agreement` where it is still `scheduled` (FR-457); whether it moved
 * the row. The status frees both parties' time (ERD §15 rule 19's exclusions leave it out).
 */
export async function cancelByAgreement(
  tx: Pick<Client, 'session'>,
  sessionId: string,
): Promise<boolean> {
  const { count } = await tx.session.updateMany({
    where: { id: sessionId, status: 'scheduled' },
    data: { status: 'cancelled_by_agreement' },
  });
  return count === 1;
}

/**
 * Locks the session's remedy rows, `FOR UPDATE`, in kernel.md's «cancellation accepted» place
 * (after the session, before the request). The remedy is keyed by its session
 * (`session_remedies_session_id_key`) and every path that writes one locks the session first, so
 * the ids read under the session's lock stand; a scheduled session has none until the make-up an
 * acceptance owes is offered in this place (T028).
 */
export async function lockRemediesOf(tx: Transaction, sessionId: string): Promise<void> {
  const remedies = await tx.sessionRemedy.findMany({
    where: { sessionId },
    select: { id: true },
  });
  await lockRows(
    tx,
    'session_remedies',
    remedies.map(({ id }) => id),
  );
}

/** Locks requests `FOR UPDATE`, in id order, in one statement. */
export async function lockRequests(tx: Transaction, ids: readonly string[]): Promise<void> {
  await lockRows(tx, 'cancellation_requests', ids);
}

/** Locks sessions `FOR UPDATE`, in id order, in one statement. */
export async function lockSessions(tx: Transaction, ids: readonly string[]): Promise<void> {
  await lockRows(tx, 'sessions', ids);
}

/** The teacher's slots' advisory key, in its place of the one order (R-206). */
export async function lockTeacherSlots(tx: Transaction, teacherUserId: string): Promise<void> {
  await lockKey(tx, 'teacher-slots', teacherUserId);
}

/** 004:T090: a time a pending move request holds, with its session's parties and length. */
export interface HeldMoveTime {
  readonly requestId: string;
  readonly requested: RequestedTime;
  /** The session the request moves: its start (the lapse) and its length (the held time's). */
  readonly sessionStartsAt: Date;
  readonly sessionEndsAt: Date;
  readonly studentUserId: string;
  readonly teacherUserId: string;
}

/** The UTC date column a day either side of `at`'s: every zone's local date of `at` lies within. */
function dateColumnAround(at: Date, days: number): Date {
  const column = dateColumnOf(calendarDateOf(at));
  return new Date(addDays(column, days));
}

/**
 * 004:T090: the times the pending move requests of either party's scheduled sessions hold, whose
 * local date falls within a day of `window` (the caller resolves each instant and drops a lapsed
 * one, `move-request-deadline.ts`), `exceptRequestId`'s left out; no lock. Over the
 * `requested_makeup_time_id` index's rows and the sessions' parties, bounded by the window's dates.
 */
export async function heldMoveTimesAmong(
  tx: Pick<Client, 'cancellationRequest'>,
  parties: { readonly studentUserId: string; readonly teacherUserId: string },
  window: { readonly from: Date; readonly to: Date },
  exceptRequestId?: string,
): Promise<readonly HeldMoveTime[]> {
  const rows = await tx.cancellationRequest.findMany({
    where: {
      status: 'pending',
      requestedMakeupTimeId: { not: null },
      requestedDateLocal: {
        gte: dateColumnAround(window.from, -1),
        lte: dateColumnAround(window.to, 1),
      },
      ...(exceptRequestId === undefined ? {} : { id: { not: exceptRequestId } }),
      session: {
        deletedAt: null,
        status: 'scheduled',
        OR: [{ studentUserId: parties.studentUserId }, { teacherUserId: parties.teacherUserId }],
      },
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      sessionId: true,
      requestedByUserId: true,
      reason: true,
      status: true,
      requestedMakeupTimeId: true,
      requestedDateLocal: true,
      requestedStartTimeLocal: true,
      requestedTimezone: true,
      createdAt: true,
      session: {
        select: {
          scheduledStartAt: true,
          scheduledEndAt: true,
          studentUserId: true,
          teacherUserId: true,
        },
      },
    },
  });
  return rows.flatMap((row) => {
    const requested = requestedTimeOf(row);
    return requested === null
      ? []
      : [
          {
            requestId: row.id,
            requested,
            sessionStartsAt: row.session.scheduledStartAt,
            sessionEndsAt: row.session.scheduledEndAt,
            studentUserId: row.session.studentUserId,
            teacherUserId: row.session.teacherUserId,
          },
        ];
  });
}

/**
 * 004:T090 (FR-515): the end of the enrollment's latest session holding time that starts before
 * `before` (an earlier new time starts after it), or null for none; no lock. Over the sessions'
 * `enrollment_id` index, one row.
 */
export async function previousSessionEndOf(
  tx: Pick<Client, 'session'>,
  enrollmentId: string,
  before: Date,
): Promise<Date | null> {
  const found = await tx.session.findFirst({
    where: {
      enrollmentId,
      deletedAt: null,
      status: { notIn: [...TIME_FREEING_STATUSES] },
      scheduledStartAt: { lt: before },
    },
    orderBy: { scheduledEndAt: 'desc' },
    select: { scheduledEndAt: true },
  });
  return found?.scheduledEndAt ?? null;
}

// ---------------------------------------------------------------------------------------------
// T022: `expire-cancellation-requests`' queries (FR-458; contracts/kernel.md, its row).
// ---------------------------------------------------------------------------------------------

/**
 * A pending request that may have lapsed, as the sweep reads it with no lock. 004:T090: with its
 * session's start and its requested time, so the sweep computes its lapse exactly.
 */
export interface DueRequest {
  readonly id: string;
  readonly sessionId: string;
  readonly enrollmentId: string;
  readonly startsAt: Date;
  readonly requested: RequestedTime | null;
}

/**
 * The pending requests that may have lapsed by `lapsedBy` (004:T090: the sweep's instant plus the
 * notice, so a request lapses when the earlier of its two times starts by it), in id order after
 * `after`, at most `limit`; no lock: those whose session starts by `lapsedBy`, and those whose
 * requested local date is within a day of it (any zone's), the caller deciding each exactly by
 * `moveRequestLapsesAt`. Over rule 45's partial unique index (the pending requests, one per session)
 * and the sessions' primary key; a session's start whatever its status (FR-458).
 */
export async function dueForExpiry(
  tx: Pick<Client, 'cancellationRequest'>,
  lapsedBy: Date,
  after: string | undefined,
  limit: number,
): Promise<readonly DueRequest[]> {
  const rows = await tx.cancellationRequest.findMany({
    where: {
      status: 'pending',
      session: { deletedAt: null },
      OR: [
        { session: { scheduledStartAt: { lte: lapsedBy } } },
        { requestedDateLocal: { lte: dateColumnAround(lapsedBy, 1) } },
      ],
      ...(after === undefined ? {} : { id: { gt: after } }),
    },
    orderBy: { id: 'asc' },
    take: limit,
    select: {
      id: true,
      sessionId: true,
      requestedByUserId: true,
      reason: true,
      status: true,
      requestedMakeupTimeId: true,
      requestedDateLocal: true,
      requestedStartTimeLocal: true,
      requestedTimezone: true,
      createdAt: true,
      session: { select: { enrollmentId: true, scheduledStartAt: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    sessionId: row.sessionId,
    enrollmentId: row.session.enrollmentId,
    startsAt: row.session.scheduledStartAt,
    requested: requestedTimeOf(row),
  }));
}

/** A request as the sweep decides on it under its locks: its status and its session's start. */
export interface RequestToExpire extends DueRequest {
  readonly status: CancellationRequestStatus;
}

/** The request `id` with its session's start, read again under the caller's locks. */
export async function requestToExpire(
  tx: Pick<Client, 'cancellationRequest'>,
  id: string,
): Promise<RequestToExpire | null> {
  const found = await tx.cancellationRequest.findFirst({
    where: { id, session: { deletedAt: null } },
    select: {
      id: true,
      sessionId: true,
      requestedByUserId: true,
      reason: true,
      status: true,
      requestedMakeupTimeId: true,
      requestedDateLocal: true,
      requestedStartTimeLocal: true,
      requestedTimezone: true,
      createdAt: true,
      session: { select: { enrollmentId: true, scheduledStartAt: true } },
    },
  });
  return found === null
    ? null
    : {
        id: found.id,
        sessionId: found.sessionId,
        enrollmentId: found.session.enrollmentId,
        status: found.status,
        startsAt: found.session.scheduledStartAt,
        requested: requestedTimeOf(found),
      };
}

/**
 * Writes `expired` where the request is still `pending`; whether it moved the row. No
 * `responded_at`: an expiry is no answer (ERD §15 rule 45).
 */
export async function expireRequest(
  tx: Pick<Client, 'cancellationRequest'>,
  id: string,
): Promise<boolean> {
  const { count } = await tx.cancellationRequest.updateMany({
    where: { id, status: 'pending' },
    data: { status: 'expired' },
  });
  return count === 1;
}
