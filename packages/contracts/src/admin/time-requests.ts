// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-125; FR-785; owner-decisions §C3 23): the
// administrator's two actions on a time request, served by the booking module under the
// `enrollments` namespace: cancel an open request (its proposed time freed) and return a closed one
// to its sender's count, each with a mandatory reason, audited, keyed under the administrator's
// idempotency key and counted under `rate_limit_time_request_admin`. The panel's reads are T045's.
// Refused `CONFLICT` with `details.cause` below, writing nothing. No amount crosses.
import { z } from 'zod';

import { idempotencyKey } from '../idempotency-key.js';

/** The reason's bounds, `enrollment_time_requests.return_reason`'s (ERD §15 rule 98). */
export const TIME_REQUEST_REASON_MAX_LENGTH = 500;

const timeRequestReason = z.string().trim().min(1).max(TIME_REQUEST_REASON_MAX_LENGTH);

export const enrollmentsCancelTimeRequestInput = z
  .object({ requestId: z.uuid(), reason: timeRequestReason, idempotencyKey })
  .strict();

export const enrollmentsReturnTimeRequestInput = z
  .object({ requestId: z.uuid(), reason: timeRequestReason, idempotencyKey })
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
