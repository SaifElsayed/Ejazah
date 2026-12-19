// T026, T027: the `discovery` namespace (app-surface.md "`discovery` — booking's router over
// catalog's service"; FR-330 to FR-338, R-204, R-205). Thin: every procedure the student kind, so an
// anonymous caller, a teacher and a suspended or banned student are refused before the service is
// reached; every call counted under `rate_limit_search` by the caller's own id; the input
// validated, one service call with the session's gender (R-GENDER-4, R-GENDER-5), the output
// parsed by its schema (R-API-1). Mounted under `discovery` by `app.router.ts`. `teacher` is the
// profile (T027, FR-336): an excluded or unknown teacher answers NOT_FOUND with no field (FR-331,
// R-GENDER-2). 003:T137 (FR-416): `available`, «معلمون متاحون هذا الأسبوع». 006:T059 (FR-805):
// `browse` and `teacher` are priced for the caller, by the country the request claims.
import {
  discoveryAvailableOutput,
  discoveryBrowseInput,
  discoveryBrowseOutput,
  discoveryFiltersInput,
  discoveryFiltersOutput,
  discoveryTeacherInput,
  discoveryTeacherOutput,
  emptyInput,
} from '@ijazah/contracts';

import { defaultRateLimits } from '../../platform/guards/rate-limit.guard.js';
import { createAppRouter, studentProcedure } from '../../surfaces/procedures.js';

const { search } = defaultRateLimits;

export const discoveryRouter = createAppRouter({
  browse: studentProcedure({
    input: discoveryBrowseInput,
    output: discoveryBrowseOutput,
    rateLimit: { key: search, subject: 'caller' },
  }).query(({ ctx, input }) =>
    ctx.services.discovery.browse(ctx.caller.gender, input, {
      userId: ctx.caller.userId,
      claim: ctx.countryClaim,
    }),
  ),

  filters: studentProcedure({
    input: discoveryFiltersInput,
    output: discoveryFiltersOutput,
    rateLimit: { key: search, subject: 'caller' },
  }).query(({ ctx, input }) => ctx.services.discovery.filters(ctx.caller.gender, input)),

  teacher: studentProcedure({
    input: discoveryTeacherInput,
    output: discoveryTeacherOutput,
    rateLimit: { key: search, subject: 'caller' },
  }).query(({ ctx, input }) =>
    // B-FA lane x (Q-p4): with the asking student's own id, for `bookAgainOpen`.
    ctx.services.discovery.teacher(ctx.caller.gender, input, ctx.caller.userId, ctx.countryClaim),
  ),

  // 003:T137 (FR-416; the notes items 17, 18): «معلمون متاحون هذا الأسبوع» on the first-time home,
  // booking's read with the session's gender; the input strictly empty, so no gender is ever read.
  available: studentProcedure({
    input: emptyInput,
    output: discoveryAvailableOutput,
    rateLimit: { key: search, subject: 'caller' },
  }).query(({ ctx }) =>
    // 002:T233 (diff A G7): priced for the caller, as `browse`, by the country the request claims.
    ctx.services.discovery.available(ctx.caller.gender, {
      userId: ctx.caller.userId,
      claim: ctx.countryClaim,
    }),
  ),
});
