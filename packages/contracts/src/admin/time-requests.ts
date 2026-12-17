// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-125; FR-785; owner-decisions §C3 23): the
// administrator's two actions on a time request, served by the booking module under the
// `enrollments` namespace: cancel an open request (its proposed time freed) and return a closed one
// to its sender's count, each with a mandatory reason, audited, keyed under the administrator's
// idempotency key and counted under `rate_limit_time_request_admin`. The panel's reads are T045's.
// Refused `CONFLICT` with `details.cause` below, writing nothing. No amount crosses.
import { z } from 'zod';

import { idempotencyKey } from '../idempotency-key.js';
import {
  timeRequestKind,
  timeRequestParty,
  timeRequestState,
  timeRequestTime,
  timeRequestUndoCause,
} from '../time-requests.js';
import { typedText } from '../text.js';

/** The reason's bounds, `enrollment_time_requests.return_reason`'s (ERD §15 rule 98). */
export const TIME_REQUEST_REASON_MAX_LENGTH = 500;

const timeRequestReason = typedText({ min: 1, max: TIME_REQUEST_REASON_MAX_LENGTH });

export const enrollmentsCancelTimeRequestInput = z
  .strictObject({ requestId: z.uuid(), reason: timeRequestReason, idempotencyKey })
  .strict();

export const enrollmentsReturnTimeRequestInput = z
  .strictObject({ requestId: z.uuid(), reason: timeRequestReason, idempotencyKey })
  .strict();

/** What either action leaves: the request's id, its state and whether it is returned. */
export const enrollmentsTimeRequestActionOutput = z.object({
  requestId: z.uuid(),
  enrollmentId: z.uuid(),
  state: z.enum(['open', 'accepted', 'refused', 'withdrawn', 'expired', 'cancelled']),
  returned: z.boolean(),
});

/**
 * Why an action was refused: `time_request_not_open` (cancel of a closed request),
 * `time_request_open` (return of an open one), `time_request_returned` (returned already),
 * `time_request_not_counted` (a withdrawal within the grace minutes counts nothing to return).
 */
export const timeRequestAdminRefusal = z.enum([
  'time_request_not_open',
  'time_request_open',
  'time_request_returned',
  'time_request_not_counted',
]);

export type EnrollmentsCancelTimeRequestInput = z.infer<typeof enrollmentsCancelTimeRequestInput>;
export type EnrollmentsReturnTimeRequestInput = z.infer<typeof enrollmentsReturnTimeRequestInput>;
export type EnrollmentsTimeRequestActionOutput = z.infer<
  typeof enrollmentsTimeRequestActionOutput
>;
export type TimeRequestAdminRefusal = z.infer<typeof timeRequestAdminRefusal>;

// 006:T045 of specs/006-programme (B-MW lane g; SRS DEC-125; FR-785; owner-decisions §C3 23, §C1 14):
// the administrator's read of one enrollment's weekly times and every time request with its outcome
// (`enrollments.timeRequests`), audited on the enrollment as any administrative read is. Additive
// (R-API-9). No amount crosses.

export const enrollmentsTimeRequestsInput = z.strictObject({ enrollmentId: z.uuid() }).strict();

/**
 * Where a weekly time stands (ADR 0028 D1): `current`, one the enrollment books on now; `held`, one
 * a swap or the next month replaced, still held, hidden from other students, until the last session
 * on it ends (`heldUntilAt` after the database's clock); `replaced`, one replaced whose hold is over.
 */
export const enrollmentTimeStatus = z.enum(['current', 'held', 'replaced']);

/** One weekly time in the teacher's zone: a current one with no replacement, a held one with its hold. */
export const enrollmentTimeAdminView = timeRequestTime
  .extend({
    /** The `enrollment_slots` row; null on an enrollment booked on its `slot_id` alone. */
    enrollmentSlotId: z.uuid().nullable(),
    position: z.int().min(1).max(7),
    status: enrollmentTimeStatus,
    replacedAt: z.iso.datetime().nullable(),
    heldUntilAt: z.iso.datetime().nullable(),
  })
  .refine(({ status, replacedAt }) => (status === 'current') === (replacedAt === null), {
    message: 'a current time has no replacement, a held or replaced one has',
    path: ['replacedAt'],
  })
  .refine(({ status, heldUntilAt }) => status !== 'held' || heldUntilAt !== null, {
    message: 'a held time names the end of its hold',
    path: ['heldUntilAt'],
  });

/**
 * How a request closed (ERD `time_request_close_cause`, owner-decisions §H 59 (2)): the receiver's
 * answer, its sender's withdrawal, the window's end, an administrator's cancel, or an automatic
 * closing as refused (the enrollment ended, the proposed time deactivated, the renewal switch turned
 * off, the renewal opened).
 */
export const timeRequestCloseCause = z.enum([
  'accepted',
  'refused_by_receiver',
  'withdrawn',
  'expired',
  'cancelled_by_admin',
  'closed_enrollment_ended',
  'closed_time_inactive',
  'closed_renewal_off',
  'closed_at_renewal',
]);

/** The state each cause closes in (ERD §15 rule 103). */
const STATE_OF_CAUSE: Readonly<Record<z.infer<typeof timeRequestCloseCause>, string>> = {
  accepted: 'accepted',
  refused_by_receiver: 'refused',
  withdrawn: 'withdrawn',
  expired: 'expired',
  cancelled_by_admin: 'cancelled',
  closed_enrollment_ended: 'refused',
  closed_time_inactive: 'refused',
  closed_renewal_off: 'refused',
  closed_at_renewal: 'refused',
};

/** A request as the administrator reads it: its outcome, its count and an administrator's return. */
export const timeRequestAdminView = z
  .object({
    id: z.uuid(),
    kind: timeRequestKind,
    sentBy: timeRequestParty,
    state: timeRequestState,
    /** The time it replaces (a swap's); null on a next-month add. */
    replaced: timeRequestTime.nullable(),
    proposed: timeRequestTime,
    answerDueAt: z.iso.datetime().nullable(),
    pausedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    closedAt: z.iso.datetime().nullable(),
    /** How it closed; null while open, and on a row closed before the cause was recorded. */
    closeCause: timeRequestCloseCause.nullable(),
    /** Whether it counts toward its sender's requests (not withdrawn within the grace minutes). */
    isCounted: z.boolean(),
    returnedAt: z.iso.datetime().nullable(),
    returnedByAdminId: z.uuid().nullable(),
    returnReason: z.string().nullable(),
    /** Whether the proposed time is still one of the teacher's active times. */
    proposedActive: z.boolean(),
    /**
     * B-MW lane h (owner-decisions §H 66 (3); ERD §15 rule 105): when the student undid this accepted
     * next-month change by removing its time before the renewal opened, and why; null otherwise.
     * Always sent (round 5, the reviewer's ruling): the admin panel and the API deploy together.
     */
    undoneAt: z.iso.datetime().nullable(),
    undoCause: timeRequestUndoCause.nullable(),
    /**
     * §H 67 (B-MW lane h; ERD §15 rule 106): on a `next_return`, the accepted swap it returns from (in
     * the same list); null on the other kinds. Always sent: the panel and the API deploy together.
     */
    returnsRequestId: z.uuid().nullable(),
  })
  .refine(
    ({ returnedAt, returnedByAdminId, returnReason }) =>
      (returnedAt === null) === (returnedByAdminId === null) &&
      (returnedAt === null) === (returnReason === null),
    { message: 'a return is set whole (ERD §15 rule 98)', path: ['returnReason'] },
  )
  .refine(({ state, closeCause }) => closeCause === null || STATE_OF_CAUSE[closeCause] === state, {
    message: 'a close’s cause agrees with its state (ERD §15 rule 103)',
    path: ['closeCause'],
  })
  .refine(
    ({ state, kind, undoneAt, undoCause }) =>
      (undoneAt === null) === (undoCause === null) &&
      (undoneAt === null ||
        (state === 'accepted' &&
          (kind === 'next_swap' || (kind === 'next_add' && undoCause !== 'returned_by_request')))),
    {
      message: 'an undo is set whole, on an accepted next-month request (ERD §15 rule 105)',
      path: ['undoneAt'],
    },
  );

/**
 * The enrollment's times, current by position then held then replaced, and its requests newest
 * first, every one (bounded by the enrollment's requests: FR-783's count and wait), in the zone the
 * enrollment snapshot its times in.
 */
export const enrollmentsTimeRequestsOutput = z.object({
  enrollmentId: z.uuid(),
  timezone: z.string().min(1),
  times: z.array(enrollmentTimeAdminView),
  requests: z.array(timeRequestAdminView),
  /**
   * The rules in force now (SRS §3.14), for the panel's explanation: the hours to answer a swap,
   * the minutes a sender edits or withdraws uncounted, the requests per party before the wait, and
   * the wait's days.
   */
  terms: z.object({
    answerHours: z.int().positive(),
    graceMinutes: z.int().positive(),
    count: z.int().positive(),
    waitDays: z.int().positive(),
  }),
});

export type EnrollmentsTimeRequestsInput = z.infer<typeof enrollmentsTimeRequestsInput>;
export type EnrollmentsTimeRequestsOutput = z.infer<typeof enrollmentsTimeRequestsOutput>;
export type EnrollmentTimeAdminView = z.infer<typeof enrollmentTimeAdminView>;
export type TimeRequestAdminView = z.infer<typeof timeRequestAdminView>;
export type TimeRequestCloseCause = z.infer<typeof timeRequestCloseCause>;
