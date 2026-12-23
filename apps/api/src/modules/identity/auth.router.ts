// T048: the `auth` namespace (app-surface.md "`auth` — sign-in" and "Rate-limit subjects";
// FR-120 to FR-123, FR-129, FR-135). Thin: the input validated, the declared rate limit, one
// service call, the output parsed by its schema (R-API-1). Mounted under `auth` by `app.router.ts`.
//
// Each public procedure counts the subject the contract names, after its budget where it has one:
// the client address for a nonce (nothing else is known yet), the nonce for a provider sign-in (one
// per mint, so `providerNonce`'s limit bounds it), the address in lower case for a code or a
// password, and the SHA-256 of a refresh token, never the client address, so one carrier's NAT
// does not throttle everyone behind it. A procedure whose output carries a token is never keyed
// through the idempotency table (app-surface.md: the table stores the outcome in plain JSON).
//
// T172 (SRS NFR-SEC-10, DEC-103): every procedure that counts a platform-wide budget first counts
// the client address, so one address sending made-up e-mails is refused before it spends the
// budget: the sign-ins (`email.signIn`, `email.resetPassword`, `signInWithProvider`) and the nonce
// under `rate_limit_address_authentication`, the code requests under
// `rate_limit_address_one_time_code`; one counter per address per key, across its paths.
//
// R1 T202 (SRS FR-AUTH-6 as amended, DEC-135): the reset in two steps beside the one call, which
// stays for old builds. `email.verifyResetCode` counts as `email.verifySignUpCode` does;
// `email.setNewPassword` counts as `email.resetPassword` does, the client address
// and the budget first, and then, its input naming no address, the SHA-256 of its permit, as
// `refresh` counts its token's.
//
// T252 (SRS NFR-SEC-10, DEC-167): the two code steps count the client address under
// `rate_limit_address_authentication` before the e-mail, so one client trying codes on made-up
// addresses is refused. They name no budget: a stranger who spent it would stop everyone's codes.
//
// 002:T285 (SRS DEC-190; FR-135 as amended): `auth.signInRequest`, while one device at a time is on. The
// phone whose sign-in waits asks after it (`wait`) and stops (`cancel`), by its own key, which stands for
// a credential: both count `rate_limit_token_refresh` by the key's SHA-256, as `refresh` counts its
// token's, never the client address, and answer any key that waits on nothing alike. The signed-in
// device asked reads `pending` and gives its `answer`, for its own session only; a restricted account
// has no live stream, so none of its devices is ever asked.
import {
  answerSignInRequestInput,
  answerSignInRequestOutput,
  emailSignInInput,
  emptyInput,
  oneTimeCodeRequestOutput,
  pendingSignInRequestOutput,
  providerNonceOutput,
  refreshInput,
  refreshOutput,
  requestPasswordResetInput,
  requestSignUpCodeInput,
  resetPasswordInput,
  sessionOutput,
  setNewPasswordInput,
  signInAttemptInput,
  signInWaitOutput,
  signInWithProviderInput,
  signInWithProviderOutput,
  verifyResetCodeInput,
  verifyResetCodeOutput,
  verifySignUpCodeInput,
  verifySignUpCodeOutput,
} from '@ijazah/contracts';
import { z } from 'zod';

import { hashLookupToken } from '../../platform/crypto/hashing.js';
import { defaultRateLimits, type RateLimitKey } from '../../platform/guards/rate-limit.guard.js';
import { createAppRouter, publicProcedure, userProcedure } from '../../surfaces/procedures.js';
import { normalizeEmail } from './one-time-codes.js';

/** `auth.providerNonce`'s own limit (app-surface.md), a seeded setting. */
export const PROVIDER_NONCE_RATE_LIMIT = 'rate_limit_provider_nonce' satisfies RateLimitKey;

/**
 * `auth.providerNonce`'s own platform-wide budget (T133), a seeded setting: a mint flood spread
 * over many addresses stops here and spends nothing of the sign-in's budget.
 */
export const PROVIDER_NONCE_BUDGET = 'rate_limit_provider_nonce_budget' satisfies RateLimitKey;

/** `auth.refresh`'s own limit (research R-101), a seeded setting. */
export const TOKEN_REFRESH_RATE_LIMIT = 'rate_limit_token_refresh' satisfies RateLimitKey;

const {
  authentication,
  authenticationBudget,
  oneTimeCode,
  oneTimeCodeBudget,
  addressAuthentication,
  addressOneTimeCode,
} = defaultRateLimits;

/** The subject of an address-keyed limit: the address as it is stored and compared. */
const byAddress = ({ input }: { readonly input: { readonly email: string } }) =>
  normalizeEmail(input.email);

const email = createAppRouter({
  requestSignUpCode: publicProcedure({
    input: requestSignUpCodeInput,
    output: oneTimeCodeRequestOutput,
    rateLimit: {
      key: oneTimeCode,
      budget: oneTimeCodeBudget,
      addressKey: addressOneTimeCode,
      subjectOf: byAddress,
    },
  }).mutation(({ ctx, input }) =>
    ctx.services.identity.emailAuth.requestSignUpCode(input.email, input.password),
  ),

  verifySignUpCode: publicProcedure({
    input: verifySignUpCodeInput,
    output: verifySignUpCodeOutput,
    rateLimit: { key: oneTimeCode, addressKey: addressAuthentication, subjectOf: byAddress },
  }).mutation(({ ctx, input }) =>
    ctx.services.identity.emailAuth.verifySignUpCode(input.email, input.code),
  ),

  signIn: publicProcedure({
    input: emailSignInInput,
    output: sessionOutput,
    rateLimit: {
      key: authentication,
      budget: authenticationBudget,
      addressKey: addressAuthentication,
      subjectOf: byAddress,
    },
  }).mutation(({ ctx, input }) =>
    ctx.services.identity.emailAuth.signIn(input.email, input.password, input.attempt),
  ),

  requestPasswordReset: publicProcedure({
    input: requestPasswordResetInput,
    output: oneTimeCodeRequestOutput,
    rateLimit: {
      key: oneTimeCode,
      budget: oneTimeCodeBudget,
      addressKey: addressOneTimeCode,
      subjectOf: byAddress,
    },
  }).mutation(({ ctx, input }) =>
    ctx.services.identity.emailAuth.requestPasswordReset(input.email),
  ),

  resetPassword: publicProcedure({
    input: resetPasswordInput,
    output: sessionOutput,
    rateLimit: {
      key: authentication,
      budget: authenticationBudget,
      addressKey: addressAuthentication,
      subjectOf: byAddress,
    },
  }).mutation(({ ctx, input }) =>
    ctx.services.identity.emailAuth.resetPassword(input.email, input.code, input.newPassword),
  ),

  verifyResetCode: publicProcedure({
    input: verifyResetCodeInput,
    output: verifyResetCodeOutput,
    rateLimit: { key: oneTimeCode, addressKey: addressAuthentication, subjectOf: byAddress },
  }).mutation(({ ctx, input }) =>
    ctx.services.identity.emailAuth.verifyResetCode(input.email, input.code),
  ),

  setNewPassword: publicProcedure({
    input: setNewPasswordInput,
    output: sessionOutput,
    rateLimit: {
      key: authentication,
      budget: authenticationBudget,
      addressKey: addressAuthentication,
      subjectOf: ({ input }) => hashLookupToken(input.resetToken),
    },
  }).mutation(({ ctx, input }) =>
    ctx.services.identity.emailAuth.setNewPassword(input.resetToken, input.newPassword),
  ),
});

const byAttempt = ({ input }: { readonly input: { readonly attempt: string } }) =>
  hashLookupToken(input.attempt);

const signInRequest = createAppRouter({
  wait: publicProcedure({
    input: signInAttemptInput,
    output: signInWaitOutput,
    rateLimit: { key: TOKEN_REFRESH_RATE_LIMIT, subjectOf: byAttempt },
  }).mutation(({ ctx, input }) => ctx.services.identity.signInRequests.wait(input.attempt)),

  cancel: publicProcedure({
    input: signInAttemptInput,
    output: z.void(),
    rateLimit: { key: TOKEN_REFRESH_RATE_LIMIT, subjectOf: byAttempt },
  }).mutation(({ ctx, input }) => ctx.services.identity.signInRequests.cancel(input.attempt)),

  pending: userProcedure({ input: emptyInput, output: pendingSignInRequestOutput }).query(
    async ({ ctx }) => ({
      request: await ctx.services.identity.signInRequests.pending(
        ctx.caller.userId,
        ctx.caller.sessionId,
      ),
    }),
  ),

  answer: userProcedure({
    input: answerSignInRequestInput,
    output: answerSignInRequestOutput,
  }).mutation(({ ctx, input }) => ctx.services.identity.signInRequests.answer(ctx.caller, input)),
});

export const authRouter = createAppRouter({
  providerNonce: publicProcedure({
    input: emptyInput,
    output: providerNonceOutput,
    rateLimit: {
      key: PROVIDER_NONCE_RATE_LIMIT,
      budget: PROVIDER_NONCE_BUDGET,
      addressKey: addressAuthentication,
      subjectOf: ({ ctx }) => ctx.clientAddress,
    },
  }).mutation(({ ctx }) => ctx.services.identity.signIn.providerNonce()),

  signInWithProvider: publicProcedure({
    input: signInWithProviderInput,
    output: signInWithProviderOutput,
    rateLimit: {
      key: authentication,
      budget: authenticationBudget,
      addressKey: addressAuthentication,
      subjectOf: ({ input }) => input.nonce,
    },
  }).mutation(({ ctx, input }) => ctx.services.identity.signIn.signInWithProvider(input)),

  email,

  signInRequest,

  refresh: publicProcedure({
    input: refreshInput,
    output: refreshOutput,
    rateLimit: {
      key: TOKEN_REFRESH_RATE_LIMIT,
      subjectOf: ({ input }) => hashLookupToken(input.refreshToken),
    },
  }).mutation(({ ctx, input }) => ctx.services.identity.sessions.refresh(input.refreshToken)),

  // A restricted account signs out like any other (FR-137). Once the session is revoked, that
  // sign-in session's live streams read `account` and end, its other devices' stay (T063, FR-429);
  // the user kind sends it when this resolves, nothing when it throws.
  signOut: userProcedure({ input: emptyInput, output: z.void(), admitsRestricted: true }).mutation(
    async ({ ctx }) => {
      await ctx.services.identity.sessions.signOut(ctx.caller.sessionId);
      ctx.live.afterCommit(
        [ctx.caller.userId],
        { type: 'account' },
        { session: ctx.caller.sessionId },
      );
    },
  ),
});
