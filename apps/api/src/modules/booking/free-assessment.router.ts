// 006:T026 of specs/006-programme (B-FA; SRS DEC-115; FR-738 to FR-745, FR-760; contracts
// `programme.ts`): the user surface's `booking.assessment`, merged into `booking` by `app.router.ts`
// (its `006:` block). Thin (R-API-1): the student kind, so an anonymous caller is UNAUTHENTICATED, a
// teacher FORBIDDEN and a suspended or banned student ACCOUNT_RESTRICTED before the service; one
// service call with the session's own account and gender, never anything the input says of a party
// (R-GENDER-4); the output parsed by its schema. `bookFree` is keyed (scope
// `booking.assessment.bookFree`) and counted under `rate_limit_payment_initiation` by the caller's
// own id, as `checkout.pay` is (the conflict check's §2.5); `freeStatus` is a query under the
// signed-in default. Another student's hold answers NOT_FOUND, as an unknown one. Booking's services
// are bound by `main.ts`; a surface built for a spec without them fails closed.
import {
  bookFreeInput,
  bookFreeOutput,
  freeStatusInput,
  freeStatusOutput,
} from '@ijazah/contracts';

import { DomainError } from '../../platform/errors/domain-error.js';
import { defaultRateLimits } from '../../platform/guards/rate-limit.guard.js';
import type { AppContext, UserCaller } from '../../surfaces/context.js';
import { createAppRouter, studentProcedure } from '../../surfaces/procedures.js';
import type { FreeAssessmentServices } from './free-assessment.service.js';

// The caller the student kind authenticated, never a value computed here (T062).
const initiation = { key: defaultRateLimits.paymentInitiation, subject: 'caller' } as const;

const studentOf = (caller: UserCaller) => ({ userId: caller.userId, gender: caller.gender });

function servicesOf(ctx: Pick<AppContext, 'services'>): FreeAssessmentServices {
  // Unwired only on a surface built for a spec: fail closed rather than answer nothing.
  if (ctx.services.freeAssessment === undefined) throw new DomainError('INTERNAL');
  return ctx.services.freeAssessment;
}

export const freeAssessmentRouter = createAppRouter({
  bookFree: studentProcedure({
    input: bookFreeInput,
    output: bookFreeOutput,
    rateLimit: initiation,
  }).mutation(({ ctx, input }) => servicesOf(ctx).bookFree(studentOf(ctx.caller), input)),

  freeStatus: studentProcedure({ input: freeStatusInput, output: freeStatusOutput }).query(
    ({ ctx, input }) => servicesOf(ctx).freeStatus(studentOf(ctx.caller), input),
  ),
});
