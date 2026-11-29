// 003:T129 (SRS DEC-111, FR-PROFILE-4 as amended; B-MK's conflict check §2.2): the
// `teacher.makeupTimes` namespace. Thin, as `teacher.slots` is: every procedure the teacher kind
// admitting an approved teacher, payout verified or not (FR-315), so a student, an applicant or an
// anonymous caller is refused before the service is reached and a suspended or banned account is
// `ACCOUNT_RESTRICTED`; the input validated, one service call on the caller's own times with the
// request's logger, the output parsed by its schema (R-API-1). `create` is keyed
// (`idempotent-procedures.ts`). Mounted under `teacher.makeupTimes` by `app.router.ts`.
import {
  makeupTime,
  makeupTimesCreateInput,
  makeupTimesDeleteInput,
  makeupTimesDeleteOutput,
  makeupTimesListOutput,
} from '@ijazah/contracts';
import { z } from 'zod';

import { createAppRouter, teacherProcedure } from '../../surfaces/procedures.js';

export const makeupTimesRouter = createAppRouter({
  list: teacherProcedure({
    admits: 'approved',
    input: z.void(),
    output: makeupTimesListOutput,
  }).query(({ ctx }) =>
    ctx.services.catalog.makeupTimes.list(ctx.caller.userId, ctx.caller.gender),
  ),

  create: teacherProcedure({
    admits: 'approved',
    input: makeupTimesCreateInput,
    output: makeupTime,
  }).mutation(({ ctx, input }) =>
    ctx.services.catalog.makeupTimes.create(ctx.caller.userId, input, ctx.log),
  ),

  delete: teacherProcedure({
    admits: 'approved',
    input: makeupTimesDeleteInput,
    output: makeupTimesDeleteOutput,
  }).mutation(({ ctx, input }) =>
    ctx.services.catalog.makeupTimes.delete(ctx.caller.userId, input, ctx.log),
  ),
});
