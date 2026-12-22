// T029 of specs/005-certification: the user surface's `notifications`, the notification centre
// (FR-632; SRS DEC-142). Thin (R-API-1): the user kind, so an anonymous caller and a suspended or
// banned account are refused before the service; the caller's own id from the session, never from the
// input (R-GENDER-4); one service call; the output parsed by its schema, which holds no title or text,
// and no name but the other party's of the caller's own rows (002:T248; SRS DEC-163). The two reads and the two marks are counted under the signed-in default limit. Mounted under
// `notifications` by `app.router.ts`; the service is bound by `main.ts`, and a surface built without it
// fails closed.
import {
  notificationsListInput,
  notificationsListOutput,
  notificationsMarkAllReadInput,
  notificationsMarkAllReadOutput,
  notificationsMarkReadInput,
  notificationsMarkReadOutput,
  notificationsUnreadCountInput,
  notificationsUnreadCountOutput,
} from '@ijazah/contracts';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { AppContext } from '../../surfaces/context.js';
import { createAppRouter, userProcedure } from '../../surfaces/procedures.js';
import type { NotificationCentre } from './notification-centre.service.js';

function centreOf(ctx: Pick<AppContext, 'services'>): NotificationCentre {
  if (ctx.services.notifications === undefined) throw new DomainError('INTERNAL');
  return ctx.services.notifications;
}

export const notificationsRouter = createAppRouter({
  list: userProcedure({ input: notificationsListInput, output: notificationsListOutput }).query(
    ({ ctx, input }) => centreOf(ctx).list({ userId: ctx.caller.userId }, input, ctx.log),
  ),

  unreadCount: userProcedure({
    input: notificationsUnreadCountInput,
    output: notificationsUnreadCountOutput,
  }).query(({ ctx }) => centreOf(ctx).unreadCount({ userId: ctx.caller.userId }, ctx.log)),

  markRead: userProcedure({
    input: notificationsMarkReadInput,
    output: notificationsMarkReadOutput,
  }).mutation(({ ctx, input }) =>
    centreOf(ctx).markRead({ userId: ctx.caller.userId }, input, ctx.log),
  ),

  markAllRead: userProcedure({
    input: notificationsMarkAllReadInput,
    output: notificationsMarkAllReadOutput,
  }).mutation(({ ctx }) => centreOf(ctx).markAllRead({ userId: ctx.caller.userId }, ctx.log)),
});
