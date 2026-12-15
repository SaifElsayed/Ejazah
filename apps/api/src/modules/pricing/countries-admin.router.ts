// 006:T056 (SRS DEC-147; FR-805, FR-806, FR-817): the administrator surface's `pricingCountries`
// namespace: the supported countries and their switches, and a user's own pricing country, read, set
// and lifted. Each act takes a reason and a key, is counted under `rate_limit_pricing_action` by the
// administrator, and writes one audit entry, none on a replay. Mounted by `admin.router.ts`.
import {
  pricingCountriesLiftForUserInput,
  pricingCountriesListInput,
  pricingCountriesListOutput,
  pricingCountriesOfUserInput,
  pricingCountriesSetEnabledInput,
  pricingCountriesSetForUserInput,
  pricingCountryItem,
  userPricingCountry,
} from '@ijazah/contracts/admin';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { AdminContext } from '../../surfaces/context.js';
import { adminProcedure, createAdminRouter } from '../../surfaces/procedures.js';
import type { PricingCountriesAdmin } from './countries.service.js';

/** The pricing acts' limit (SRS §3.14), the administrator as subject. */
const pricingLimit = { key: 'rate_limit_pricing_action', subject: 'caller' } as const;

function servicesOf(ctx: Pick<AdminContext, 'services'>): PricingCountriesAdmin {
  // Unwired only on a surface built for a spec: fail closed rather than answer nothing.
  if (ctx.services.pricingCountries === undefined) throw new DomainError('INTERNAL');
  return ctx.services.pricingCountries;
}

export const pricingCountriesAdminRouter = createAdminRouter({
  list: adminProcedure({
    input: pricingCountriesListInput,
    output: pricingCountriesListOutput,
  }).query(async ({ ctx }) => {
    const { adminId } = ctx.administrator;
    const page = await servicesOf(ctx).list(ctx.tx);
    ctx.audit.record({
      action: 'pricing_countries.listed',
      targetType: 'admin',
      targetId: adminId,
    });
    return page;
  }),

  setEnabled: adminProcedure({
    input: pricingCountriesSetEnabledInput,
    output: pricingCountryItem,
    rateLimit: pricingLimit,
  }).mutation(async ({ ctx, input }) => {
    const { adminId } = ctx.administrator;
    const { outcome, replayed } = await servicesOf(ctx).setEnabled(ctx.tx, adminId, input);
    if (replayed) ctx.audit.replayed();
    else {
      ctx.audit.record({
        action: input.enabled ? 'pricing_country.turned_on' : 'pricing_country.turned_off',
        targetType: 'admin',
        targetId: adminId,
        reason: input.reason,
        before: { country: input.code, enabled: !input.enabled },
        after: { country: input.code, enabled: input.enabled },
      });
    }
    return outcome.item;
  }),

  ofUser: adminProcedure({
    input: pricingCountriesOfUserInput,
    output: userPricingCountry,
  }).query(async ({ ctx, input }) => {
    const answer = await servicesOf(ctx).ofUser(ctx.tx, input.targetUserId);
    ctx.audit.record({
      action: 'pricing_country.user_read',
      targetType: 'user',
      targetId: input.targetUserId,
    });
    return answer;
  }),

  setForUser: adminProcedure({
    input: pricingCountriesSetForUserInput,
    output: userPricingCountry,
    rateLimit: pricingLimit,
  }).mutation(async ({ ctx, input }) => {
    const { outcome, replayed } = await servicesOf(ctx).setForUser(
      ctx.tx,
      ctx.administrator.adminId,
      input,
    );
    if (replayed) ctx.audit.replayed();
    else {
      ctx.audit.record({
        action: 'pricing_country.user_set',
        targetType: 'user',
        targetId: input.targetUserId,
        reason: input.reason,
        before: { country: outcome.before },
        after: { country: input.code },
      });
    }
    return outcome.item;
  }),

  liftForUser: adminProcedure({
    input: pricingCountriesLiftForUserInput,
    output: userPricingCountry,
    rateLimit: pricingLimit,
  }).mutation(async ({ ctx, input }) => {
    const { outcome, replayed } = await servicesOf(ctx).liftForUser(
      ctx.tx,
      ctx.administrator.adminId,
      input,
    );
    if (replayed) ctx.audit.replayed();
    else {
      ctx.audit.record({
        action: 'pricing_country.user_lifted',
        targetType: 'user',
        targetId: input.targetUserId,
        reason: input.reason,
        before: { country: outcome.before },
        after: { country: null },
      });
    }
    return outcome.item;
  }),
});
