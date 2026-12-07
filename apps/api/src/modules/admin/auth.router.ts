// T067: the administrator surface's `auth` namespace (admin-surface.md "`auth` — sign-in and the
// second factor" and "Rate-limit subjects"; FR-170 to FR-172). Thin: the input validated, the
// declared rate limit, one service call, the output parsed by its schema (R-API-1). Mounted under
// `auth` by `admin.router.ts`.
//
// The seven sign-in procedures are the surface's only anonymous ones. Each counts the subject the
// contract names under `rate_limit_admin_authentication`: the address in lower case after the
// surface's own budget for a password, the SHA-256 of the session token for the second factor, of
// the invite token for the password-set link. Both keys are the surface's own, never the app's
// (T133): a flood of the app's sign-in, spread over many addresses or aimed at an administrator's,
// spends nothing an administrator's sign-in counts. The throttle runs before the handler, so a
// refused attempt never reaches the password and never counts toward the lockout (FR-172). T149 (the
// owner's decision of 2026-12-07): the password's call and the second factor's also count the
// client's address, first, under one limit of the surface's own, so an address neither locks one
// known administrator after another nor dodges the second factor's limit with made-up tokens.
// `signOut` and `me` are the administrator kind's, audited like any call: the sign-out under
// `admin.sign_out`, `me` as a read (`auth.read`) naming the reader, which no audit list shows
// (owner's decision 2026-10-21).
import {
  adminEmptyInput,
  adminMeOutput,
  adminMfaRecoverInput,
  adminMfaRecoverOutput,
  adminMfaSetupBeginInput,
  adminMfaSetupBeginOutput,
  adminMfaSetupConfirmInput,
  adminMfaSetupConfirmOutput,
  adminMfaVerifyInput,
  adminMfaVerifyOutput,
  adminSetPasswordInput,
  adminSignInInput,
  adminSignInOutput,
} from '@ijazah/contracts/admin';
import { z } from 'zod';

import { hashLookupToken } from '../../platform/crypto/hashing.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RateLimitKey } from '../../platform/guards/rate-limit.guard.js';
import {
  adminProcedure,
  adminPublicProcedure,
  createAdminRouter,
} from '../../surfaces/procedures.js';
import { normalizeAdminEmail } from './admin-auth.service.js';

/** The surface's own per-subject limit for its six sign-in procedures (T133), a seeded setting. */
export const ADMIN_AUTHENTICATION_RATE_LIMIT =
  'rate_limit_admin_authentication' satisfies RateLimitKey;

/** `auth.signIn`'s platform-wide budget, the surface's own (T133), a seeded setting. */
export const ADMIN_AUTHENTICATION_BUDGET =
  'rate_limit_admin_authentication_budget' satisfies RateLimitKey;

/**
 * The limit per client address of the sign-in and the second factor, one count for both (T149), a
 * seeded setting.
 */
export const ADMIN_ADDRESS_RATE_LIMIT =
  'rate_limit_address_admin_authentication' satisfies RateLimitKey;

/** The second factor's limits: the client's address, then the session token's hash, never the token. */
const secondFactorLimit = {
  key: ADMIN_AUTHENTICATION_RATE_LIMIT,
  addressKey: ADMIN_ADDRESS_RATE_LIMIT,
  subjectOf: ({ input }: { readonly input: { readonly sessionToken: string } }) =>
    hashLookupToken(input.sessionToken),
} as const;

const setup = createAdminRouter({
  begin: adminPublicProcedure({
    input: adminMfaSetupBeginInput,
    output: adminMfaSetupBeginOutput,
    rateLimit: secondFactorLimit,
  }).mutation(({ ctx, input }) => ctx.services.auth.beginSetup(input.sessionToken)),

  confirm: adminPublicProcedure({
    input: adminMfaSetupConfirmInput,
    output: adminMfaSetupConfirmOutput,
    rateLimit: secondFactorLimit,
  }).mutation(({ ctx, input }) => ctx.services.auth.confirmSetup(input.sessionToken, input.code)),
});

const mfa = createAdminRouter({
  /**
   * Deprecated by T149, as T096 deprecated `admins.regenerateRecoveryCodes`: the second factor now
   * answers the token that replaces the sign-in's, which this procedure's output has no room for, and
   * its contract stays as published (R-API-9: additive only). It refuses every call with the code the
   * panel starts the sign-in again on, and changes nothing; `verifyCode` replaces it.
   */
  verify: adminPublicProcedure({
    input: adminMfaVerifyInput,
    output: z.void(),
    rateLimit: secondFactorLimit,
  }).mutation((): never => {
    throw new DomainError('ADMIN_SIGN_IN_FAILED');
  }),

  verifyCode: adminPublicProcedure({
    input: adminMfaVerifyInput,
    output: adminMfaVerifyOutput,
    rateLimit: secondFactorLimit,
  }).mutation(({ ctx, input }) => ctx.services.auth.verifyMfa(input.sessionToken, input.code)),

  recover: adminPublicProcedure({
    input: adminMfaRecoverInput,
    output: adminMfaRecoverOutput,
    rateLimit: secondFactorLimit,
  }).mutation(({ ctx, input }) =>
    ctx.services.auth.recover(input.sessionToken, input.recoveryCode),
  ),

  setup,
});

export const authRouter = createAdminRouter({
  signIn: adminPublicProcedure({
    input: adminSignInInput,
    output: adminSignInOutput,
    rateLimit: {
      key: ADMIN_AUTHENTICATION_RATE_LIMIT,
      addressKey: ADMIN_ADDRESS_RATE_LIMIT,
      budget: ADMIN_AUTHENTICATION_BUDGET,
      subjectOf: ({ input }) => normalizeAdminEmail(input.email),
    },
  }).mutation(({ ctx, input }) => ctx.services.auth.signIn(input.email, input.password)),

  mfa,

  setPassword: adminPublicProcedure({
    input: adminSetPasswordInput,
    output: z.void(),
    rateLimit: {
      key: ADMIN_AUTHENTICATION_RATE_LIMIT,
      subjectOf: ({ input }) => hashLookupToken(input.inviteToken),
    },
  }).mutation(async ({ ctx, input }) => {
    await ctx.services.auth.setPassword(input.inviteToken, input.password);
  }),

  signOut: adminProcedure({ input: adminEmptyInput, output: z.void() }).mutation(
    async ({ ctx }) => {
      const { adminId, sessionId } = ctx.administrator;
      await ctx.services.sessions.signOut(sessionId, ctx.tx);
      ctx.audit.record({ action: 'admin.sign_out', targetType: 'admin', targetId: adminId });
    },
  ),

  me: adminProcedure({ input: z.void(), output: adminMeOutput }).query(({ ctx }) => {
    const { adminId } = ctx.administrator;
    ctx.audit.record({ action: 'auth.read', targetType: 'admin', targetId: adminId });
    return ctx.services.admins.me(ctx.tx, adminId);
  }),
});
