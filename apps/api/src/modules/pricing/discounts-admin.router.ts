// 006:T057 of specs/006-programme (SRS DEC-150, DEC-153; FR-810, FR-814, FR-817): the administrator
// surface's `discounts` namespace. Thin (R-API-1): the administrator kind refuses an anonymous caller
// and an unverified second factor and runs one transaction; one service call with the session's
// administrator; the call's audit entry; the output parsed by its schema.
//
// Every act is counted under `rate_limit_pricing_action`, per administrator, before the transaction
// opens, and audited with its typed reason on the `admin` target (006:T025's precedent: a discount has
// no label of its own in the log), the discount's id, country and terms in the snapshots. `list` and
// `preview` read, and are audited as every administrator's read is.
import {
  discountItem,
  type DiscountItem,
  discountsCreateInput,
  discountsEndInput,
  discountsListInput,
  discountsListOutput,
  discountsPreviewInput,
  discountsPreviewOutput,
  discountsReplaceInput,
  discountsSwitchInput,
} from '@ijazah/contracts/admin';

import type { AuditSnapshot } from '../../platform/audit/audit-writer.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { AdminContext } from '../../surfaces/context.js';
import { adminProcedure, createAdminRouter } from '../../surfaces/procedures.js';
import type { DiscountAdministration } from './discounts-admin.service.js';

const actionLimit = { key: 'rate_limit_pricing_action', subject: 'caller' } as const;

/** `countryDiscounts` joins `AdminSurfaceServices` when the integration wires it (`context.ts`). */
type WithDiscounts = AdminContext['services'] & {
  readonly countryDiscounts?: DiscountAdministration;
};

function servicesOf(ctx: Pick<AdminContext, 'services'>): DiscountAdministration {
  const { countryDiscounts } = ctx.services as WithDiscounts;
  // Unwired only on a surface built for a spec: fail closed rather than answer nothing.
  if (countryDiscounts === undefined) throw new DomainError('INTERNAL');
  return countryDiscounts;
}

/** The discount as its audit entry keeps it: its terms and its state, no count and no cost. */
function snapshotOf(item: DiscountItem): AuditSnapshot {
  return {
    discountId: item.discountId,
    countryCode: item.countryCode,
    percent: item.percent,
    bearer: item.bearer,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    enabled: item.enabled,
    explained: item.explanation !== null,
    maxSubscriptions: item.limits?.maxSubscriptions ?? null,
    maxAddition_piasters: item.limits?.maxAddition_piasters ?? null,
    closedAt: item.closedAt,
  };
}

export const discountsAdminRouter = createAdminRouter({
  list: adminProcedure({ input: discountsListInput, output: discountsListOutput }).query(
    async ({ ctx, input }) => {
      const { adminId } = ctx.administrator;
      const page = await servicesOf(ctx).list(ctx.tx, input);
      ctx.audit.record({ action: 'discounts.listed', targetType: 'admin', targetId: adminId });
      return page;
    },
  ),

  preview: adminProcedure({ input: discountsPreviewInput, output: discountsPreviewOutput }).query(
    async ({ ctx, input }) => {
      const { adminId } = ctx.administrator;
      const most = servicesOf(ctx).preview(input);
      ctx.audit.record({ action: 'discounts.previewed', targetType: 'admin', targetId: adminId });
      return most;
    },
  ),

  create: adminProcedure({
    input: discountsCreateInput,
    output: discountItem,
    rateLimit: actionLimit,
  }).mutation(async ({ ctx, input }) => {
    const { adminId } = ctx.administrator;
    const opened = await servicesOf(ctx).create(ctx.tx, adminId, input);
    ctx.audit.record({
      action: 'discount.created',
      targetType: 'admin',
      targetId: adminId,
      reason: input.reason,
      after: snapshotOf(opened),
    });
    return opened;
  }),

  replace: adminProcedure({
    input: discountsReplaceInput,
    output: discountItem,
    rateLimit: actionLimit,
  }).mutation(async ({ ctx, input }) => {
    const { adminId } = ctx.administrator;
    const { replaced, opened } = await servicesOf(ctx).replace(ctx.tx, adminId, input);
    ctx.audit.record({
      action: 'discount.replaced',
      targetType: 'admin',
      targetId: adminId,
      reason: input.reason,
      before: snapshotOf(replaced),
      after: snapshotOf(opened),
    });
    return opened;
  }),

  end: adminProcedure({
    input: discountsEndInput,
    output: discountItem,
    rateLimit: actionLimit,
  }).mutation(async ({ ctx, input }) => {
    const { adminId } = ctx.administrator;
    const ended = await servicesOf(ctx).end(ctx.tx, adminId, input);
    ctx.audit.record({
      action: 'discount.ended',
      targetType: 'admin',
      targetId: adminId,
      reason: input.reason,
      after: snapshotOf(ended),
    });
    return ended;
  }),

  switch: adminProcedure({
    input: discountsSwitchInput,
    output: discountItem,
    rateLimit: actionLimit,
  }).mutation(async ({ ctx, input }) => {
    const { adminId } = ctx.administrator;
    const switched = await servicesOf(ctx).switch(ctx.tx, adminId, input);
    ctx.audit.record({
      action: input.enabled ? 'discount.turned_on' : 'discount.turned_off',
      targetType: 'admin',
      targetId: adminId,
      reason: input.reason,
      after: snapshotOf(switched),
    });
    return switched;
  }),
});
