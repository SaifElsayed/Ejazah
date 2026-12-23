// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-123, DEC-125; ADR 0028 D1, D3; ERD §15
// rules 95, 97 to 99): the time requests' reads and writes over booking's own tables
// (`enrollment_time_requests`, `enrollment_slots`, `enrollments`, `programmes`), each on the caller's
// transaction. The reads take no lock: the service locks in kernel.md's T041 row and reads again
// under the locks. A soft-deleted enrollment is left out by the client's extension (T148).
//
// A request is never removed (rule 99, DELETE revoked): it moves from `open` once, to `accepted`,
// `refused`, `withdrawn`, `expired` or `cancelled`, `closed_at` set with it (rule 98), each write
// guarded by `state = 'open'` so a second writer moves nothing. A party's count is derived from the
// rows (R-DB-4): its requests `is_counted` and not returned, by `sent_by`.
//
// Finding 3 (a1) (B-MW lane h; owner-decisions §H 63 (1); ERD §15 rule 105, rule 98's note): an
// accepted next-month request may later be undone, once, by the student's removal of the time it
// added: `undone_at` and `undo_cause` set together, guarded by `state = 'accepted'` and
// `undone_at IS NULL`; the row stays `accepted`. Every read of the accepted next-month changes here
// leaves an undone one out.
import type { $Enums } from '@prisma/client';

import type { Transaction } from '../../platform/db/prisma.repository.js';

type Client = Pick<
  Transaction,
  'enrollment' | 'enrollmentSlot' | 'enrollmentTimeRequest' | 'programme'
>;

/** The two parties' roles, as `sent_by` stores them. */
export type TimeRequestSender = 'student' | 'teacher';

/** The enrollment a request is about, as the rules read it. */
export interface RequestEnrollment {
  readonly id: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  /** The booking's first time (`enrollments.slot_id`, Q-d1 (a)). */
  readonly slotId: string;
  readonly status: string;
  /** The zone the enrollment snapshot its slot in, the sessions' and the times' (ADR 0028 D5). */
  readonly timezone: string;
  readonly durationMinutes: number;
  /** The programme's state, null for an enrollment that is no programme's. */
  readonly programmeState: string | null;
}

/** One request as the rules read it. */
export interface TimeRequestRow {
  readonly id: string;
  readonly enrollmentId: string;
  readonly sentBy: TimeRequestSender;
  readonly kind: 'swap' | 'next_add' | 'next_swap' | 'next_return';
  readonly replacedEnrollmentSlotId: string | null;
  /** The replaced row's slot, null on a next-month add. */
  readonly replacedSlotId: string | null;
  readonly proposedSlotId: string;
  readonly state: 'open' | 'accepted' | 'refused' | 'withdrawn' | 'expired' | 'cancelled';
  readonly answerDueAt: Date | null;
  readonly pausedAt: Date | null;
  readonly isCounted: boolean;
  readonly closedAt: Date | null;
  readonly returnedAt: Date | null;
  readonly createdAt: Date;
  /** §H 67 (ERD §15 rule 106): the accepted `next_swap` a `next_return` returns from; null otherwise. */
  readonly returnsRequestId: string | null;
  /** Finding 3 (a1) (rule 105): when an accepted next-month change was undone; null otherwise. */
  readonly undoneAt: Date | null;
}

interface RequestColumns extends Omit<TimeRequestRow, 'replacedSlotId' | 'sentBy'> {
  readonly sentBy: string;
  readonly replacedEnrollmentSlot: { readonly slotId: string } | null;
}

function requestOf({ replacedEnrollmentSlot, sentBy, ...row }: RequestColumns): TimeRequestRow {
  // `sent_by` is one of the enrollment's two parties: the service writes only these (rule 98).
  if (sentBy !== 'student' && sentBy !== 'teacher') {
    throw new Error('enrollment_time_requests: a sender that is neither party');
  }
  return { ...row, sentBy, replacedSlotId: replacedEnrollmentSlot?.slotId ?? null };
}

/** The enrollment with its programme's state, or null (soft-deleted or unknown). */
export async function requestEnrollmentOf(
  tx: Pick<Client, 'enrollment'>,
  enrollmentId: string,
): Promise<RequestEnrollment | null> {
  const row = await tx.enrollment.findFirst({
    where: { id: enrollmentId },
    select: {
      id: true,
      studentUserId: true,
      teacherUserId: true,
      slotId: true,
      status: true,
      snapshotSlotTimezone: true,
      snapshotDurationMinutes: true,
      programme: { select: { state: true } },
    },
  });
  if (row === null) return null;
  return {
    id: row.id,
    studentUserId: row.studentUserId,
    teacherUserId: row.teacherUserId,
    slotId: row.slotId,
    status: row.status,
    timezone: row.snapshotSlotTimezone,
    durationMinutes: row.snapshotDurationMinutes,
    programmeState: row.programme?.state ?? null,
  };
}

/** The one request `where` names, or null (the select in place, R-DB-3's rule). */
async function requestWhere(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  where: { readonly id: string } | { readonly enrollmentId: string; readonly state: 'open' },
): Promise<TimeRequestRow | null> {
  const row = await tx.enrollmentTimeRequest.findFirst({
    where,
    select: {
      id: true,
      enrollmentId: true,
      sentBy: true,
      kind: true,
      replacedEnrollmentSlotId: true,
      proposedSlotId: true,
      state: true,
      answerDueAt: true,
      pausedAt: true,
      isCounted: true,
      closedAt: true,
      returnedAt: true,
      createdAt: true,
      returnsRequestId: true,
      undoneAt: true,
      replacedEnrollmentSlot: { select: { slotId: true } },
    },
  });
  return row === null ? null : requestOf(row);
}

/** The request, or null. Over the primary key. */
export async function timeRequestOf(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  requestId: string,
): Promise<TimeRequestRow | null> {
  return requestWhere(tx, { id: requestId });
}

/** The enrollment's open request, or null: one at most (rule 97's partial unique). */
export async function openTimeRequestOf(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  enrollmentId: string,
): Promise<TimeRequestRow | null> {
  return requestWhere(tx, { enrollmentId, state: 'open' });
}

/**
 * When each of the party's counted requests on the enrollment was sent, oldest first (FR-783): not
 * withdrawn within the grace minutes nor closed with nobody's answer (`is_counted`), not returned by
 * an administrator. Over
 * `enrollment_time_requests_enrollment_id_idx`, bounded by the enrollment's requests.
 */
export async function countedRequestTimes(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  enrollmentId: string,
  sentBy: TimeRequestSender,
): Promise<readonly Date[]> {
  const rows = await tx.enrollmentTimeRequest.findMany({
    where: { enrollmentId, sentBy, isCounted: true, returnedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true },
  });
  return rows.map(({ createdAt }) => createdAt);
}

/** An accepted mid-subscription swap: the slot it replaced, the slot it took and when. */
export interface AcceptedSwapRow {
  /** 006:T043/T044 (lane h, Q-f1): the request, for the phone's last swap. */
  readonly requestId: string;
  readonly fromSlotId: string;
  readonly toSlotId: string;
  readonly at: Date;
}

/** The enrollment's accepted swaps, oldest first (the month anchor's walk back). */
export async function acceptedSwapsOf(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  enrollmentId: string,
): Promise<readonly AcceptedSwapRow[]> {
  const rows = await tx.enrollmentTimeRequest.findMany({
    where: { enrollmentId, kind: 'swap', state: 'accepted' },
    orderBy: { closedAt: 'asc' },
    select: {
      id: true,
      proposedSlotId: true,
      closedAt: true,
      replacedEnrollmentSlot: { select: { slotId: true } },
    },
  });
  return rows.flatMap(({ id, proposedSlotId, closedAt, replacedEnrollmentSlot }) =>
    replacedEnrollmentSlot === null || closedAt === null
      ? []
      : [
          {
            requestId: id,
            fromSlotId: replacedEnrollmentSlot.slotId,
            toSlotId: proposedSlotId,
            at: closedAt,
          },
        ],
  );
}

/**
 * A new open request, its id: a `swap` (the default) or, 006:T042, a next-month `next_add` (no
 * replaced time, rule 98) or `next_swap`; §H 67, a `next_return` naming the swap it returns from
 * (rule 106).
 */
export async function insertTimeRequest(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  {
    kind = 'swap',
    ...row
  }: {
    readonly enrollmentId: string;
    readonly sentBy: TimeRequestSender;
    readonly kind?: TimeRequestRow['kind'];
    readonly replacedEnrollmentSlotId: string | null;
    readonly proposedSlotId: string;
    readonly returnsRequestId?: string | null;
    readonly answerDueAt: Date | null;
    readonly pausedAt: Date | null;
    readonly createdAt: Date;
  },
): Promise<string> {
  const { id } = await tx.enrollmentTimeRequest.create({
    data: { ...row, kind, state: 'open' },
    select: { id: true },
  });
  return id;
}

/** 006:T042: an accepted next-month request: its kind, the time it replaces (a swap's) and the time it adds. */
export interface AcceptedNextRow {
  /** Finding 3 (a1): the request, which the student's removal of its time undoes. */
  readonly requestId: string;
  readonly kind: 'next_add' | 'next_swap';
  readonly replacedSlotId: string | null;
  readonly proposedSlotId: string;
}

/**
 * 006:T042 (SRS DEC-124): the enrollment's accepted next-month requests, in the order accepted, the
 * changes its renewal opens with. Over `enrollment_time_requests_enrollment_id_idx`, bounded by the
 * enrollment's requests.
 */
export async function acceptedNextChangesOf(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  enrollmentId: string,
): Promise<readonly AcceptedNextRow[]> {
  const rows = await tx.enrollmentTimeRequest.findMany({
    where: {
      enrollmentId,
      kind: { in: ['next_add', 'next_swap'] },
      state: 'accepted',
      // Finding 3 (a1): an undone change is not applied.
      undoneAt: null,
    },
    orderBy: [{ closedAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      kind: true,
      proposedSlotId: true,
      replacedEnrollmentSlot: { select: { slotId: true } },
    },
  });
  return rows.flatMap(({ id, kind, proposedSlotId, replacedEnrollmentSlot }) =>
    kind === 'swap' || kind === 'next_return'
      ? []
      : [
          {
            requestId: id,
            kind,
            proposedSlotId,
            replacedSlotId: replacedEnrollmentSlot?.slotId ?? null,
          },
        ],
  );
}

/** Finding 3 (a1): why an accepted next-month change was undone (ERD `time_request_undo_cause`). */
export type TimeRequestUndoCause = $Enums.TimeRequestUndoCause;

/** Finding 3 (a1): an accepted next-month change the student undid, when and why. */
export interface UndoneNextRow extends AcceptedNextRow {
  readonly undoneAt: Date;
  readonly cause: TimeRequestUndoCause;
}

/**
 * Finding 3 (a1): undoes the accepted next-month request at `at` with its cause (rule 105); whether
 * it moved. Guarded, so a second writer moves nothing: the caller holds the enrollment's lock.
 */
export async function undoNextChange(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  requestId: string,
  undo: { readonly at: Date; readonly cause: TimeRequestUndoCause },
): Promise<boolean> {
  const { count } = await tx.enrollmentTimeRequest.updateMany({
    where: {
      id: requestId,
      state: 'accepted',
      kind: { in: ['next_add', 'next_swap'] },
      undoneAt: null,
    },
    data: { undoneAt: undo.at, undoCause: undo.cause },
  });
  return count === 1;
}

/**
 * Finding 3 (a1): the enrollment's undone next-month changes, oldest first, for the section both
 * parties read. Over `enrollment_time_requests_enrollment_id_idx`, bounded by its requests.
 */
export async function undoneNextChangesOf(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  enrollmentId: string,
): Promise<readonly UndoneNextRow[]> {
  const rows = await tx.enrollmentTimeRequest.findMany({
    where: {
      enrollmentId,
      kind: { in: ['next_add', 'next_swap'] },
      state: 'accepted',
      undoneAt: { not: null },
    },
    orderBy: [{ undoneAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      kind: true,
      proposedSlotId: true,
      undoneAt: true,
      undoCause: true,
      replacedEnrollmentSlot: { select: { slotId: true } },
    },
  });
  return rows.flatMap(
    ({ id, kind, proposedSlotId, undoneAt, undoCause, replacedEnrollmentSlot }) =>
      kind === 'swap' || kind === 'next_return' || undoneAt === null || undoCause === null
        ? []
        : [
            {
              requestId: id,
              kind,
              proposedSlotId,
              replacedSlotId: replacedEnrollmentSlot?.slotId ?? null,
              undoneAt,
              cause: undoCause,
            },
          ],
  );
}

/** 006:T042: the enrollment's open request's id, for the renewal's lock after the enrollment. */
export async function openTimeRequestIdsOf(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  enrollmentId: string,
): Promise<readonly string[]> {
  const rows = await tx.enrollmentTimeRequest.findMany({
    where: { enrollmentId, state: 'open' },
    orderBy: { id: 'asc' },
    select: { id: true },
  });
  return rows.map(({ id }) => id);
}

/** The open request's new proposed time; whether it moved. */
export async function editProposedTime(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  requestId: string,
  proposedSlotId: string,
): Promise<boolean> {
  const { count } = await tx.enrollmentTimeRequest.updateMany({
    where: { id: requestId, state: 'open' },
    data: { proposedSlotId },
  });
  return count === 1;
}

/**
 * How a request closes: its final state, the cause beside it (006:T042, owner-decisions §H 59 (2);
 * ERD §15 rule 103 pairs them), the instant, and its count when the close changes it.
 */
export interface TimeRequestClose {
  readonly state: 'accepted' | 'refused' | 'withdrawn' | 'expired' | 'cancelled';
  readonly cause: $Enums.TimeRequestCloseCause;
  readonly at: Date;
  readonly isCounted?: boolean;
}

/** Closes the open request in `state` at `at` with its cause; `isCounted` when it changes it; whether it moved. */

export async function closeTimeRequest(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  requestId: string,
  close: TimeRequestClose,
): Promise<boolean> {
  const { count } = await tx.enrollmentTimeRequest.updateMany({
    where: { id: requestId, state: 'open' },
    data: {
      state: close.state,
      closeCause: close.cause,
      closedAt: close.at,
      ...(close.isCounted === undefined ? {} : { isCounted: close.isCounted }),
    },
  });
  return count === 1;
}

/** Pauses the open request's window at `at` (a party suspended, DEC-125); whether it moved. */
export async function pauseTimeRequest(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  requestId: string,
  at: Date,
): Promise<boolean> {
  const { count } = await tx.enrollmentTimeRequest.updateMany({
    where: { id: requestId, state: 'open', pausedAt: null },
    data: { pausedAt: at, answerDueAt: null },
  });
  return count === 1;
}

/**
 * Restarts the paused request's window in full, to `answerDueAt` (DEC-125), or (006:T042) with no
 * due instant for a next-month request, open until the renewal opens; whether it moved.
 */
export async function restartTimeRequest(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  requestId: string,
  answerDueAt: Date | null,
): Promise<boolean> {
  const { count } = await tx.enrollmentTimeRequest.updateMany({
    where: { id: requestId, state: 'open', pausedAt: { not: null } },
    data: { pausedAt: null, answerDueAt },
  });
  return count === 1;
}

/**
 * An administrator's return of a closed, counted request to its sender's count (rule 98: the three
 * columns together); whether it moved.
 */
export async function returnTimeRequest(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  requestId: string,
  returned: { readonly adminId: string; readonly reason: string; readonly at: Date },
): Promise<boolean> {
  const { count } = await tx.enrollmentTimeRequest.updateMany({
    where: { id: requestId, state: { not: 'open' }, isCounted: true, returnedAt: null },
    data: {
      returnedAt: returned.at,
      returnedByAdminId: returned.adminId,
      returnReason: returned.reason,
    },
  });
  return count === 1;
}

/**
 * The replaced weekly time left by an accepted swap: `replaced_at` at the accept, held until
 * `heldUntilAt` (the end of the last session still on it, null when none is: freed at once, ADR
 * 0028 D1); whether it moved. Read current under the enrollment's lock.
 */
export async function replaceEnrollmentTime(
  tx: Pick<Client, 'enrollmentSlot'>,
  enrollmentSlotId: string,
  replaced: { readonly at: Date; readonly heldUntilAt: Date | null },
): Promise<boolean> {
  const { count } = await tx.enrollmentSlot.updateMany({
    where: { id: enrollmentSlotId, replacedAt: null },
    data: { replacedAt: replaced.at, heldUntilAt: replaced.heldUntilAt },
  });
  return count === 1;
}

/** An open request's id and its enrollment's, for the sweep's pages. */
export interface OpenRequestRef {
  readonly id: string;
  readonly enrollmentId: string;
}

/**
 * A page of the open requests in id order after `after` (the sweep, `expire-time-requests`). Over
 * rule 97's partial unique index on open requests; bounded by `limit`.
 */
export async function openTimeRequestsAfter(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  after: string | undefined,
  limit: number,
): Promise<readonly OpenRequestRef[]> {
  return tx.enrollmentTimeRequest.findMany({
    where: { state: 'open', ...(after === undefined ? {} : { id: { gt: after } }) },
    orderBy: { id: 'asc' },
    take: limit,
    select: { id: true, enrollmentId: true },
  });
}

/**
 * 006:T045 (B-MW lane g; FR-785): every `enrollment_slots` row of the enrollment, replaced or not,
 * for the administrator's read. Over `enrollment_slots_enrollment_id_idx`, bounded by the
 * enrollment's rows (at most seven current, and those a swap or the next month replaced).
 */
export async function allEnrollmentTimesOf(
  tx: Pick<Client, 'enrollmentSlot'>,
  enrollmentId: string,
): Promise<
  readonly {
    readonly id: string;
    readonly slotId: string;
    readonly dayOfWeek: number;
    readonly position: number;
    readonly replacedAt: Date | null;
    readonly heldUntilAt: Date | null;
  }[]
> {
  return tx.enrollmentSlot.findMany({
    where: { enrollmentId },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      slotId: true,
      dayOfWeek: true,
      position: true,
      replacedAt: true,
      heldUntilAt: true,
    },
  });
}

/**
 * 006:T045 (B-MW lane g; FR-785): every request of the enrollment, newest first, with the
 * administrator's return, for the administrator's read. Over
 * `enrollment_time_requests_enrollment_id_idx`, bounded by the enrollment's requests (FR-783's count
 * and wait per party).
 */
export async function adminTimeRequestsOf(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  enrollmentId: string,
): Promise<
  readonly (Omit<TimeRequestRow, 'enrollmentId' | 'replacedEnrollmentSlotId'> & {
    readonly closeCause: $Enums.TimeRequestCloseCause | null;
    readonly returnedByAdminId: string | null;
    readonly returnReason: string | null;
    // B-MW lane h (§H 66 (3)): the student's undo of an accepted next-month change (rule 105).
    readonly undoneAt: Date | null;
    readonly undoCause: TimeRequestUndoCause | null;
  })[]
> {
  const rows = await tx.enrollmentTimeRequest.findMany({
    where: { enrollmentId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      enrollmentId: true,
      sentBy: true,
      kind: true,
      replacedEnrollmentSlotId: true,
      proposedSlotId: true,
      state: true,
      answerDueAt: true,
      pausedAt: true,
      isCounted: true,
      closedAt: true,
      returnedAt: true,
      closeCause: true,
      returnedByAdminId: true,
      returnReason: true,
      undoneAt: true,
      undoCause: true,
      createdAt: true,
      returnsRequestId: true,
      replacedEnrollmentSlot: { select: { slotId: true } },
    },
  });
  return rows.map(({ closeCause, returnedByAdminId, returnReason, undoCause, ...row }) => {
    const {
      enrollmentId: _enrollment,
      replacedEnrollmentSlotId: _row,
      ...request
    } = requestOf(row);
    return { ...request, closeCause, returnedByAdminId, returnReason, undoCause };
  });
}

/**
 * B-MW lane h, Q-h1 (owner-decisions §H 66 (1)): of `slotIds`, each slot an open time request
 * proposes, with the end of its window (`answer_due_at`; null on a next-month request or a paused
 * window), for the teacher's schedule. A slot is proposed by one open request at most (the send's
 * `slot_taken`); were there two, the later end wins and a null (no end) over any. Over
 * `enrollment_time_requests_proposed_slot_id_idx`, bounded by the teacher's slots. No lock.
 */
export async function openRequestHoldsOn(
  tx: Pick<Client, 'enrollmentTimeRequest'>,
  slotIds: readonly string[],
): Promise<ReadonlyMap<string, { readonly until: Date | null }>> {
  if (slotIds.length === 0) return new Map();
  const rows = await tx.enrollmentTimeRequest.findMany({
    where: { proposedSlotId: { in: [...slotIds] }, state: 'open' },
    orderBy: { id: 'asc' },
    select: { proposedSlotId: true, answerDueAt: true },
  });
  const holds = new Map<string, { readonly until: Date | null }>();
  for (const { proposedSlotId, answerDueAt } of rows) {
    const seen = holds.get(proposedSlotId)?.until;
    const kept =
      seen === null || (seen !== undefined && answerDueAt !== null && answerDueAt <= seen);
    if (!kept) holds.set(proposedSlotId, { until: answerDueAt });
  }
  return holds;
}
