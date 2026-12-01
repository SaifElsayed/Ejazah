// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-761, FR-760; contracts `programme.ts`):
// the user surface's `booking.programme`, merged into `booking` by `app.router.ts` (its `006:`
// block). Thin (R-API-1): the student kind, so an anonymous caller is UNAUTHENTICATED, a teacher
// FORBIDDEN and a suspended or banned student ACCOUNT_RESTRICTED before the service; one service call
// with the session's own account and gender, never anything the input says of a party (R-GENDER-4);
// the output parsed by its schema. `bookAgain` is keyed (scope `booking.programme.bookAgain`) and
// counted under `rate_limit_payment_initiation` by the caller's own id, as `bookFree` is (the conflict
// check's §2.5). Another student's hold answers NOT_FOUND, as an unknown one. Booking's services are
// bound by `main.ts`; a surface built for a spec without them fails closed.
import { bookAgainInput, bookAgainOutput } from '@ijazah/contracts';

import { DomainError } from '../../platform/errors/domain-error.js';
import { defaultRateLimits } from '../../platform/guards/rate-limit.guard.js';
import type { AppContext } from '../../surfaces/context.js';
import { createAppRouter, studentProcedure } from '../../surfaces/procedures.js';
import type { BookAgainServices } from './book-again.service.js';

// The caller the student kind authenticated, never a value computed here (T062).
const initiation = { key: defaultRateLimits.paymentInitiation, subject: 'caller' } as const;

function servicesOf(ctx: Pick<AppContext, 'services'>): BookAgainServices {
  // Unwired only on a surface built for a spec: fail closed rather than answer nothing.
  if (ctx.services.bookAgain === undefined) throw new DomainError('INTERNAL');
  return ctx.services.bookAgain;
}

export const bookAgainRouter = createAppRouter({
  bookAgain: studentProcedure({
    input: bookAgainInput,
    output: bookAgainOutput,
    rateLimit: initiation,
  }).mutation(({ ctx, input }) =>
    servicesOf(ctx).bookAgain({ userId: ctx.caller.userId, gender: ctx.caller.gender }, input),
  ),
});
