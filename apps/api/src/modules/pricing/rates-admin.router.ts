// 006:T055 (SRS DEC-149; FR-809; ADR 0031 D8): the administrator surface's `exchangeRates` namespace,
// mounted under `exchangeRates` by `admin.router.ts`. Thin (R-API-1): the administrator kind refuses an
// anonymous caller and an unverified second factor and runs one transaction; one service call with the
// session's administrator; the call's one audit entry. What each decides is `rates.service.ts`'.
//
// - `list`: every supported currency; audited `exchange_rates.listed` naming the reader, as
//   `free_offers.listed` is (a list has no single target).
// - `accept`, `refuse`, `setByHand`, `returnToSource`: keyed on the kind's transaction, counted under
//   `rate_limit_pricing_action` by administrator, audited with the typed reason on the `admin` target
//   (a currency is no audit target), the currency and the rate in `before` and `after`. A replay writes
//   no second entry.
// The services are bound by `main.ts`; a surface built for a spec without them fails closed.
import {
  type ExchangeRateItem,
  exchangeRatesActOutput,
  exchangeRatesDecideInput,
  exchangeRatesListInput,
  exchangeRatesListOutput,
  exchangeRatesReturnInput,
  exchangeRatesSetInput,
} from '@ijazah/contracts/admin';

import type { AuditTrail } from '../../platform/audit/audit-writer.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { AdminContext } from '../../surfaces/context.js';
import { adminProcedure, createAdminRouter } from '../../surfaces/procedures.js';
import type { ExchangeRateActed, ExchangeRatesAdmin } from './rates.service.js';

/** The pricing acts' limit (SRS §3.14), the administrator as subject. */
const pricingLimit = { key: 'rate_limit_pricing_action', subject: 'caller' } as const;

function servicesOf(ctx: Pick<AdminContext, 'services'>): ExchangeRatesAdmin {
  // Unwired only on a surface built for a spec: fail closed rather than answer nothing.
  if (ctx.services.exchangeRates === undefined) throw new DomainError('INTERNAL');
  return ctx.services.exchangeRates;
}

/** The act's one audit entry, none on a replay; answers the currency as it now is. */
function recorded(
  ctx: {
    readonly audit: AuditTrail;
    readonly administrator: { readonly adminId: string };
  },
  action: string,
  reason: string,
  { outcome, replayed }: { readonly outcome: ExchangeRateActed; readonly replayed: boolean },
): ExchangeRateItem {
  const { item, before } = outcome;
  if (replayed) {
    ctx.audit.replayed();
    return item;
  }
  ctx.audit.record({
    action,
    targetType: 'admin',
    targetId: ctx.administrator.adminId,
    reason,
    before: { currency: item.currency, ...before },
    after: {
      currency: item.currency,
      rate: item.inForce?.rate ?? null,
      source: item.inForce?.source ?? null,
      rateId: item.inForce?.rateId ?? null,
    },
  });
  return item;
}

export const exchangeRatesAdminRouter = createAdminRouter({
  list: adminProcedure({ input: exchangeRatesListInput, output: exchangeRatesListOutput }).query(
    async ({ ctx }) => {
      const { adminId } = ctx.administrator;
      const page = await servicesOf(ctx).list(ctx.tx);
      ctx.audit.record({ action: 'exchange_rates.listed', targetType: 'admin', targetId: adminId });
      return page;
    },
  ),

  accept: adminProcedure({
    input: exchangeRatesDecideInput,
    output: exchangeRatesActOutput,
    rateLimit: pricingLimit,
  }).mutation(async ({ ctx, input }) =>
    recorded(
      ctx,
      'exchange_rate.accepted',
      input.reason,
      await servicesOf(ctx).accept(ctx.tx, ctx.administrator.adminId, input),
    ),
  ),

  refuse: adminProcedure({
    input: exchangeRatesDecideInput,
    output: exchangeRatesActOutput,
    rateLimit: pricingLimit,
  }).mutation(async ({ ctx, input }) =>
    recorded(
      ctx,
      'exchange_rate.refused',
      input.reason,
      await servicesOf(ctx).refuse(ctx.tx, ctx.administrator.adminId, input),
    ),
  ),

  setByHand: adminProcedure({
    input: exchangeRatesSetInput,
    output: exchangeRatesActOutput,
    rateLimit: pricingLimit,
  }).mutation(async ({ ctx, input }) =>
    recorded(
      ctx,
      'exchange_rate.set_by_hand',
      input.reason,
      await servicesOf(ctx).setByHand(ctx.tx, ctx.administrator.adminId, input),
    ),
  ),

  returnToSource: adminProcedure({
    input: exchangeRatesReturnInput,
    output: exchangeRatesActOutput,
    rateLimit: pricingLimit,
  }).mutation(async ({ ctx, input }) =>
    recorded(
      ctx,
      'exchange_rate.returned_to_source',
      input.reason,
      await servicesOf(ctx).returnToSource(ctx.tx, ctx.administrator.adminId, input),
    ),
  ),
});
