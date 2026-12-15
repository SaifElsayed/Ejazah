// T049: the `enrollments` namespace (app-surface.md "`enrollments` and the teacher's lists"; FR-390,
// FR-392, FR-393, FR-395). Thin: the student kind, so an anonymous caller, a teacher and a suspended
// or banned student are refused before the service is reached; the input validated, one service
// call with the session's own account, never anything the input says (M3), the output parsed by its
// schema, which strips a field it does not name (R-API-1, R-HONEST-4). Another student's enrollment
// answers NOT_FOUND with no field. Mounted under `enrollments` by `app.router.ts`. 003:T137 (FR-390,
// FR-415, FR-416): `home`, the student's home over their own enrollments, taking no input. 006:T052
// (FR-803): `list` hands the session's gender too, for `bookAgainOpen`'s visibility predicate (R-GENDER-4).
import {
  emptyInput,
  enrollmentsGetInput,
  enrollmentsGetOutput,
  enrollmentsHomeOutput,
  enrollmentsListInput,
  enrollmentsListOutput,
} from '@ijazah/contracts';

import { createAppRouter, studentProcedure } from '../../surfaces/procedures.js';

export const enrollmentsRouter = createAppRouter({
  list: studentProcedure({ input: enrollmentsListInput, output: enrollmentsListOutput }).query(
    ({ ctx, input }) =>
      ctx.services.booking.enrollments(ctx.caller.userId, input, ctx.caller.gender),
  ),

  get: studentProcedure({ input: enrollmentsGetInput, output: enrollmentsGetOutput }).query(
    ({ ctx, input }) => ctx.services.booking.enrollment(ctx.caller.userId, input),
  ),

  home: studentProcedure({ input: emptyInput, output: enrollmentsHomeOutput }).query(({ ctx }) =>
    ctx.services.booking.home(ctx.caller.userId),
  ),
});
