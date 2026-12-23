// T049: the `account` namespace (app-surface.md "`account` — the signed-in person"; FR-131,
// FR-132, FR-137). Thin: the input validated, one service call on the caller's own account, the
// output parsed by its schema (R-API-1), so `me` answers the fields the contract names and nothing
// else. Every procedure is the user kind; `me` and `setLanguage` admit a suspended or banned account
// (the restricted screen reads its standing and switches its language), the rest do not. Mounted
// under `account` by `app.router.ts`; `account.identityVerification` is the verification module's
// router, merged there. `account.delete` (T082) admits a restricted account (a suspended person may
// still leave, FR-140), counts the caller's attempts on the authentication budget, and is keyed.
// R1 T206: `account.delete` closes the account until the sweep erases it; `cancelDeletion` is
// «إلغاء الحذف», admitted while the deletion is pending.
// R1 T205 (SRS DEC-135, DEC-143; FR-AUTH-11, FR-AUTH-12 as amended): `acceptTerms` records the
// caller's acceptance of the Terms in force (`AccountService.acceptTerms`); it is on the kinds' list
// admitted while the Terms are not accepted (surfaces/procedures.ts), and admits a suspended or
// banned account, which `me` asks to accept too.
import {
  acceptTermsInput,
  certificateNameSetInput,
  certificateNameSetOutput,
  deleteAccountInput,
  deletionCheckOutput,
  emptyInput,
  meOutput,
  pushTokenRegisterInput,
  pushTokenRemoveInput,
  reportDeviceTimezoneInput,
  setLanguageInput,
  setTimezoneInput,
  updateProfileInput,
} from '@ijazah/contracts';
import { z } from 'zod';

import { defaultRateLimits } from '../../platform/guards/rate-limit.guard.js';
import { createAppRouter, studentProcedure, userProcedure } from '../../surfaces/procedures.js';

const { authentication, authenticationBudget } = defaultRateLimits;

export const accountRouter = createAppRouter({
  me: userProcedure({ input: z.void(), output: meOutput, admitsRestricted: true }).query(
    ({ ctx }) => ctx.services.identity.account.me(ctx.caller.userId),
  ),

  acceptTerms: userProcedure({
    input: acceptTermsInput,
    output: z.void(),
    admitsRestricted: true,
  }).mutation(async ({ ctx, input }) => {
    await ctx.services.identity.account.acceptTerms(ctx.caller.userId, input.termsVersion);
  }),

  updateProfile: userProcedure({ input: updateProfileInput, output: z.void() }).mutation(
    async ({ ctx, input }) => {
      await ctx.services.identity.account.updateProfile(ctx.caller.userId, input);
    },
  ),

  // 002:T263 (SRS DEC-172): «حذف الصورة». An active account's, as the upload is (FR-137).
  removePhoto: userProcedure({ input: emptyInput, output: z.void() }).mutation(async ({ ctx }) => {
    await ctx.services.identity.account.removePhoto(ctx.caller.userId);
  }),

  setLanguage: userProcedure({
    input: setLanguageInput,
    output: z.void(),
    admitsRestricted: true,
  }).mutation(async ({ ctx, input }) => {
    await ctx.services.identity.account.setLanguage(ctx.caller.userId, input.language);
  }),

  setTimezone: userProcedure({ input: setTimezoneInput, output: z.void() }).mutation(
    async ({ ctx, input }) => {
      await ctx.services.identity.account.setTimezone(ctx.caller.userId, input.timezone);
    },
  ),

  reportDeviceTimezone: userProcedure({
    input: reportDeviceTimezoneInput,
    output: z.void(),
  }).mutation(async ({ ctx, input }) => {
    await ctx.services.identity.account.reportDeviceTimezone(ctx.caller.userId, input.timezone);
  }),

  delete: userProcedure({
    input: deleteAccountInput,
    output: z.void(),
    admitsRestricted: true,
    rateLimit: { key: authentication, budget: authenticationBudget, subject: 'caller' },
  }).mutation(async ({ ctx, input }) => {
    await ctx.services.identity.deletion.deleteAccount(ctx.caller.userId, input);
  }),

  // 002:T234 (frames st119, st121): the deletion page's read before any typing: the refusal
  // `account.delete` would give now, or none, and the instant the account would be erased. A read,
  // under the default limit; admits a restricted account, as `account.delete` does.
  deletionCheck: userProcedure({
    input: z.void(),
    output: deletionCheckOutput,
    admitsRestricted: true,
  }).query(({ ctx }) => ctx.services.identity.deletion.deletionCheck(ctx.caller.userId)),

  // R1 T206 (SRS DEC-136; FR-AUTH-14 as amended): «إلغاء الحذف», the caller's pending deletion
  // cleared; nothing changes when none is pending. On the kinds' one admitted list
  // (surfaces/procedures.ts); admits a restricted account, which may have asked on the web.
  cancelDeletion: userProcedure({
    input: emptyInput,
    output: z.void(),
    admitsRestricted: true,
  }).mutation(async ({ ctx }) => {
    await ctx.services.identity.deletion.cancelOwn(ctx.caller.userId);
  }),

  // T004 of specs/005-certification (FR-602; ADR 0019 D1; app-surface.md,
  // `account.certificateName.set`): the student's certificate name, entered once, keyed; refused
  // `already_set` once the account holds one, and the student's waiting requests released on the
  // same transaction (the service's). The student kind, under the default limit. 005:T019 (Q-T1):
  // the request's list goes with it, for the released requests' `ijazahRequest` events.
  certificateName: createAppRouter({
    set: studentProcedure({
      input: certificateNameSetInput,
      output: certificateNameSetOutput,
    }).mutation(({ ctx, input }) =>
      ctx.services.identity.certificateName.setOwn(ctx.caller.userId, input, ctx.live),
    ),
  }),

  // T005 of specs/005-certification (FR-620; R-405; app-surface.md, `account.pushToken.register` and
  // `.remove`): the phone's push token on the caller's own account, registered at start and removed
  // at sign-out. The user kind, under the default limit; neither answer echoes the token. `.remove`
  // admits a suspended or banned account (the review session's answer to lane E2's Q2, 2026-11-17,
  // on `account.delete`'s precedent): it only removes the caller's own token, so a restricted person
  // signs out cleanly; registering stays the active account's.
  pushToken: createAppRouter({
    register: userProcedure({ input: pushTokenRegisterInput, output: z.void() }).mutation(
      async ({ ctx, input }) => {
        await ctx.services.identity.pushTokens.register(ctx.caller.userId, input);
      },
    ),
    remove: userProcedure({
      input: pushTokenRemoveInput,
      output: z.void(),
      admitsRestricted: true,
    }).mutation(async ({ ctx, input }) => {
      await ctx.services.identity.pushTokens.remove(ctx.caller.userId, input);
    }),
  }),
});
