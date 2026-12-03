// T070 of specs/004-sessions (FR-503; SRS FR-CANCEL-9, DEC-69; contracts/admin-surface.md,
// "`enrollments`"): the administrator surface's `enrollments` namespace, booking's first
// administrator procedure. Thin (R-API-1): the input validated, one service call on the call's
// transaction, the call's one audit entry described, the output parsed by its schema. The actor is
// the session's administrator, never the input's. Mounted under `enrollments` by `admin.router.ts`
// (the integration's line, the note under T070, N9).
//
// `enrollments.releaseSlot` declares its own limit, `rate_limit_slot_release`, the administrator as
// subject, checked before the transaction opens and apart from the key; keyed on the kind's
// transaction (`runOn`), it audits `enrollment.slot_released` on the enrollment with the reason on
// its first run only, a replay recording none (`ctx.audit.replayed()`). A refusal rolls the call
// back, its audit entry with it. What it does is `slot-release.service.ts`'.
//
// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-125; owner-decisions §C3 23):
// `enrollments.cancelTimeRequest` (an open request cancelled, its proposed time freed) and
// `enrollments.returnTimeRequest` (a closed counted request returned to its sender's count), each with
// its mandatory reason, counted under `rate_limit_time_request_admin` by the administrator, keyed on
// the kind's transaction (`runOn`) and audited on the request's enrollment (a target type the labels
// know, ADR 0021 D2) on its first run only (`time_request.cancelled`, `time_request.returned`). What they do is `time-requests.service.ts`'.
//
// 006:T045 (B-MW lane g; FR-785; owner-decisions §C3 23): `enrollments.timeRequests`, the
// enrollment's weekly times (current, held, replaced) and every time request with its outcome, a read
// audited `time_requests.viewed` on the enrollment as `sessions.monitor.get` is. What it reads is
// `time-requests-admin.read.ts`'.
import {
  enrollmentsCancelTimeRequestInput,
  enrollmentsReleaseSlotInput,
  enrollmentsReleaseSlotOutput,
  enrollmentsReturnTimeRequestInput,
  enrollmentsTimeRequestActionOutput,
  enrollmentsTimeRequestsInput,
  enrollmentsTimeRequestsOutput,
} from '@ijazah/contracts/admin';

import { adminProcedure, createAdminRouter } from '../../surfaces/procedures.js';

// 006:T041: the administrator as subject, apart from the key (as `releaseSlot`'s).
const timeRequestAdminLimit = { key: 'rate_limit_time_request_admin', subject: 'caller' } as const;

export const enrollmentsAdminRouter = createAdminRouter({
  releaseSlot: adminProcedure({
    input: enrollmentsReleaseSlotInput,
    output: enrollmentsReleaseSlotOutput,
    rateLimit: { key: 'rate_limit_slot_release', subject: 'caller' },
  }).mutation(async ({ ctx, input }) => {
    const { answer, replayed } = await ctx.services.enrollments.releaseSlot(
      ctx.tx,
      ctx.administrator.adminId,
      input,
    );
    if (replayed) {
      ctx.audit.replayed();
      return answer;
    }
    ctx.audit.record({
      action: 'enrollment.slot_released',
      targetType: 'enrollment',
      targetId: input.enrollmentId,
      reason: input.reason,
    });
    return answer;
  }),
  cancelTimeRequest: adminProcedure({
    input: enrollmentsCancelTimeRequestInput,
    output: enrollmentsTimeRequestActionOutput,
    rateLimit: timeRequestAdminLimit,
  }).mutation(async ({ ctx, input }) => {
    const { answer, replayed } = await ctx.services.enrollmentTimeRequests.cancelTimeRequest(
      ctx.tx,
      ctx.administrator.adminId,
      input,
      ctx.live,
    );
    if (replayed) {
      ctx.audit.replayed();
      return answer;
    }
    ctx.audit.record({
      action: 'time_request.cancelled',
      targetType: 'enrollment',
      targetId: answer.enrollmentId,
      reason: input.reason,
    });
    return answer;
  }),
  returnTimeRequest: adminProcedure({
    input: enrollmentsReturnTimeRequestInput,
    output: enrollmentsTimeRequestActionOutput,
    rateLimit: timeRequestAdminLimit,
  }).mutation(async ({ ctx, input }) => {
    const { answer, replayed } = await ctx.services.enrollmentTimeRequests.returnTimeRequest(
      ctx.tx,
      ctx.administrator.adminId,
      input,
      ctx.live,
    );
    if (replayed) {
      ctx.audit.replayed();
      return answer;
    }
    ctx.audit.record({
      action: 'time_request.returned',
      targetType: 'enrollment',
      targetId: answer.enrollmentId,
      reason: input.reason,
    });
    return answer;
  }),
  timeRequests: adminProcedure({
    input: enrollmentsTimeRequestsInput,
    output: enrollmentsTimeRequestsOutput,
  }).query(async ({ ctx, input }) => {
    const answer = await ctx.services.enrollmentTimeRequests.timeRequests(
      ctx.tx,
      ctx.administrator.adminId,
      input,
    );
    ctx.audit.record({
      action: 'time_requests.viewed',
      targetType: 'enrollment',
      targetId: input.enrollmentId,
    });
    return answer;
  }),
});
