// 006:T025 of specs/006-programme (B-FA; SRS DEC-115; FR-735 to FR-737, FR-759, FR-760; the
// conflict check's §2.5 and §2.7): the administrator surface's `freeOffers` namespace, mounted under
// `freeOffers` by `admin.router.ts` (its `006:` block). Thin (R-API-1): the administrator kind refuses
// an anonymous caller and an unverified second factor and runs one transaction; one service call
// with the session's administrator, never the input's; the call's one audit entry; the output parsed
// by its schema. What each decides is `free-offers.service.ts`'.
//
// - `list`: audited `free_offers.listed` naming the reader, as `payouts.listed` is
//   (`payments/payouts-admin.router.ts:31`: a list has no single target).
// - `start`, `end`: keyed on the kind's transaction (`runOn`); counted under their own limit,
//   `rate_limit_free_offer_switch` (5 per 3600 s, the administrator as subject; the review session's
//   answer (a) of 2026-12-01), checked before the transaction opens, as `payouts.mark` is. Audited
//   `free_offer.started` / `free_offer.ended` on the `admin` target, the offer's id, period, end
//   date and the numbers in force in `after` (the owner's «Audit target 'admin'», 2026-12-01). A
//   replay writes no second entry (`ctx.audit.replayed()`).
// - `returnAllowance`, `countAgain` (Q-14 (a)): keyed the same way, under the administrator kind's
//   general limit; audited `free_offer.allowance_returned` / `.allowance_counted_again` on the
//   enrollment, the typed reason as the entry's reason, the two columns as `before` and `after`.
// The services are bound by `main.ts`; a surface built for a spec without them fails closed.
import {
  freeOffersAllowanceInput,
  freeOffersAllowanceOutput,
  freeOffersEndInput,
  freeOffersListInput,
  freeOffersListOutput,
  freeOffersStartInput,
  freeOffersSwitchOutput,
} from '@ijazah/contracts/admin';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { AdminContext } from '../../surfaces/context.js';
import { adminProcedure, createAdminRouter } from '../../surfaces/procedures.js';
import type { FreeOfferAdmin } from './free-offers.service.js';

/** The switch's own limit (SRS §3.14's row of 2026-12-01), the administrator as subject. */
const switchLimit = { key: 'rate_limit_free_offer_switch', subject: 'caller' } as const;

function servicesOf(ctx: Pick<AdminContext, 'services'>): FreeOfferAdmin {
  // Unwired only on a surface built for a spec: fail closed rather than answer nothing.
  if (ctx.services.freeOffers === undefined) throw new DomainError('INTERNAL');
  return ctx.services.freeOffers;
}

export const freeOffersAdminRouter = createAdminRouter({
  list: adminProcedure({ input: freeOffersListInput, output: freeOffersListOutput }).query(
    async ({ ctx, input }) => {
      const { adminId } = ctx.administrator;
      const page = await servicesOf(ctx).list(ctx.tx, input);
      ctx.audit.record({ action: 'free_offers.listed', targetType: 'admin', targetId: adminId });
      return page;
    },
  ),

  start: adminProcedure({
    input: freeOffersStartInput,
    output: freeOffersSwitchOutput,
    rateLimit: switchLimit,
  }).mutation(async ({ ctx, input }) => {
    const { adminId } = ctx.administrator;
    const { outcome, replayed } = await servicesOf(ctx).start(ctx.tx, adminId, input);
    if (replayed) {
      ctx.audit.replayed();
      return outcome.offer;
    }
    const { offer, inForce } = outcome;
    ctx.audit.record({
      action: 'free_offer.started',
      targetType: 'admin',
      targetId: adminId,
      after: {
        offerId: offer.offerId,
        track: offer.track,
        periodMode: offer.periodMode,
        periodDays: offer.periodDays,
        endsAt: offer.endsAt,
        ...inForce,
      },
    });
    return offer;
  }),

  end: adminProcedure({
    input: freeOffersEndInput,
    output: freeOffersSwitchOutput,
    rateLimit: switchLimit,
  }).mutation(async ({ ctx, input }) => {
    const { adminId } = ctx.administrator;
    const { outcome, replayed } = await servicesOf(ctx).end(ctx.tx, adminId, input);
    if (replayed) {
      ctx.audit.replayed();
      return outcome.offer;
    }
    const { offer, inForce } = outcome;
    ctx.audit.record({
      action: 'free_offer.ended',
      targetType: 'admin',
      targetId: adminId,
      after: {
        offerId: offer.offerId,
        track: offer.track,
        endedAt: offer.endedAt,
        startedWith: { ...offer.startedWith },
        ...inForce,
      },
    });
    return offer;
  }),

  returnAllowance: adminProcedure({
    input: freeOffersAllowanceInput,
    output: freeOffersAllowanceOutput,
  }).mutation(async ({ ctx, input }) => {
    const { outcome, replayed } = await servicesOf(ctx).returnAllowance(
      ctx.tx,
      ctx.administrator.adminId,
      input,
    );
    if (replayed) {
      ctx.audit.replayed();
      return outcome.answer;
    }
    ctx.audit.record({
      action: 'free_offer.allowance_returned',
      targetType: 'enrollment',
      targetId: input.enrollmentId,
      reason: input.reason,
      before: { ...outcome.before },
      after: { ...outcome.after },
    });
    return outcome.answer;
  }),

  countAgain: adminProcedure({
    input: freeOffersAllowanceInput,
    output: freeOffersAllowanceOutput,
  }).mutation(async ({ ctx, input }) => {
    const { outcome, replayed } = await servicesOf(ctx).countAgain(
      ctx.tx,
      ctx.administrator.adminId,
      input,
    );
    if (replayed) {
      ctx.audit.replayed();
      return outcome.answer;
    }
    ctx.audit.record({
      action: 'free_offer.allowance_counted_again',
      targetType: 'enrollment',
      targetId: input.enrollmentId,
      reason: input.reason,
      before: { ...outcome.before },
      after: { ...outcome.after },
    });
    return outcome.answer;
  }),
});
