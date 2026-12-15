// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-123, DEC-125; FR-774 to FR-786): the user
// surface's `programme.timeRequests` namespace, mounted under `programme` by `programmes.router.ts`.
// Thin (R-API-1): the participant kind, either role, an anonymous caller UNAUTHENTICATED and a
// suspended or banned account ACCOUNT_RESTRICTED before the service; the input validated; one
// service call with the session's own account, never anything the input says of a party
// (R-GENDER-4), and the request's after-commit list (`ctx.live`); the output parsed by its schema.
// Anyone but the enrollment's two parties answers NOT_FOUND, as an unknown id (R-GENDER-2).
//
// Every mutation is keyed (`programme.timeRequests.*`) and counted under `rate_limit_time_request`
// by the caller's own id (10 an hour by default, against automated use; a person never meets it,
// and it is apart from a party's count of requests, SRS §3.14); the two reads, `get` and `options`,
// are under the signed-in default limit.
//
// 006:T042 (B-MW lane e2; SRS DEC-124; FR-778 to FR-781): the next month's request, `sendNext`,
// keyed and counted as the others (an edit, a withdrawal and an answer go through the procedures
// above); the section `nextMonth` and the times a next-month request may propose, `nextOptions`,
// under the signed-in default. The student's removal, `nextLeaving` (§H 59 (1)), keyed and counted as
// the others; the service refuses the teacher (`next_leaving_student_only`).
import {
  timeRequestActionInput,
  timeRequestEditInput,
  timeRequestGetInput,
  timeRequestGetOutput,
  timeRequestNextLeavingInput,
  timeRequestNextMonthInput,
  timeRequestNextMonthOutput,
  timeRequestNextOptionsInput,
  timeRequestOptionsInput,
  timeRequestOptionsOutput,
  timeRequestOutput,
  timeRequestSendInput,
  timeRequestSendNextInput,
} from '@ijazah/contracts';

import { createAppRouter, participantProcedure } from '../../surfaces/procedures.js';

// The caller the participant kind authenticated, never a value computed here (T062).
const timeRequestLimit = { key: 'rate_limit_time_request', subject: 'caller' } as const;

export const timeRequestsRouter = createAppRouter({
  send: participantProcedure({
    input: timeRequestSendInput,
    output: timeRequestOutput,
    rateLimit: timeRequestLimit,
  }).mutation(({ ctx, input }) =>
    ctx.services.booking.timeRequests.send(ctx.caller.userId, input, ctx.live),
  ),
  edit: participantProcedure({
    input: timeRequestEditInput,
    output: timeRequestOutput,
    rateLimit: timeRequestLimit,
  }).mutation(({ ctx, input }) =>
    ctx.services.booking.timeRequests.edit(ctx.caller.userId, input, ctx.live),
  ),
  withdraw: participantProcedure({
    input: timeRequestActionInput,
    output: timeRequestOutput,
    rateLimit: timeRequestLimit,
  }).mutation(({ ctx, input }) =>
    ctx.services.booking.timeRequests.withdraw(ctx.caller.userId, input, ctx.live),
  ),
  accept: participantProcedure({
    input: timeRequestActionInput,
    output: timeRequestOutput,
    rateLimit: timeRequestLimit,
  }).mutation(({ ctx, input }) =>
    ctx.services.booking.timeRequests.accept(ctx.caller.userId, input, ctx.live),
  ),
  refuse: participantProcedure({
    input: timeRequestActionInput,
    output: timeRequestOutput,
    rateLimit: timeRequestLimit,
  }).mutation(({ ctx, input }) =>
    ctx.services.booking.timeRequests.refuse(ctx.caller.userId, input, ctx.live),
  ),
  get: participantProcedure({ input: timeRequestGetInput, output: timeRequestGetOutput }).query(
    ({ ctx, input }) => ctx.services.booking.timeRequests.get(ctx.caller.userId, input),
  ),
  options: participantProcedure({
    input: timeRequestOptionsInput,
    output: timeRequestOptionsOutput,
  }).query(({ ctx, input }) => ctx.services.booking.timeRequests.options(ctx.caller.userId, input)),
  sendNext: participantProcedure({
    input: timeRequestSendNextInput,
    output: timeRequestOutput,
    rateLimit: timeRequestLimit,
  }).mutation(({ ctx, input }) =>
    ctx.services.booking.timeRequests.sendNext(ctx.caller.userId, input, ctx.live),
  ),
  nextOptions: participantProcedure({
    input: timeRequestNextOptionsInput,
    output: timeRequestOptionsOutput,
  }).query(({ ctx, input }) =>
    ctx.services.booking.timeRequests.nextOptions(ctx.caller.userId, input),
  ),
  nextMonth: participantProcedure({
    input: timeRequestNextMonthInput,
    output: timeRequestNextMonthOutput,
  }).query(({ ctx, input }) =>
    ctx.services.booking.timeRequests.nextMonth(ctx.caller.userId, input, ctx.countryClaim),
  ),
  nextLeaving: participantProcedure({
    input: timeRequestNextLeavingInput,
    output: timeRequestNextMonthOutput,
    rateLimit: timeRequestLimit,
  }).mutation(({ ctx, input }) =>
    ctx.services.booking.timeRequests.nextLeaving(ctx.caller.userId, input, ctx.countryClaim),
  ),
});
