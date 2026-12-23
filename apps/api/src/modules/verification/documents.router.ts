// T068: the administrator surface's `documents` and `users` namespaces (admin-surface.md
// "`documents`"; FR-160, FR-166). Thin (R-API-1); the actor is the session's administrator. Viewing
// a document is an action worth its entry (`document.view`, NFR-SEC-3), unlike a list read; the
// identity request's three actions are audited on the person (`user.require_identity`, with the
// reason) and on the request (`verification_request.accept`, `.request_another`, with the note; the
// latter's entry names the document turned away and the request that replaces it). T081 of
// specs/004-sessions: `users.delete`, an administrator's deletion at the owner's request. T004 of
// specs/005-certification: `users.setCertificateName`, a student's certificate name at their request.
// Mounted under `documents` and `users` by `admin.router.ts`.
import {
  documentsAcceptInput,
  documentsLinkInput,
  documentsLinkOutput,
  documentsRequestAnotherInput,
  usersCancelDeletionInput,
  usersRemoveSignInIdentityInput,
  usersDeleteInput,
  usersGetInput,
  usersGetOutput,
  usersListInput,
  usersListOutput,
  usersPhotoLinkInput,
  usersPhotoLinkOutput,
  usersRemovePhotoInput,
  usersRequireIdentityInput,
  usersSetCertificateNameInput,
  usersSignOutEverywhereInput,
} from '@ijazah/contracts/admin';
import { z } from 'zod';

import { adminProcedure, createAdminRouter } from '../../surfaces/procedures.js';

export const documentsRouter = createAdminRouter({
  link: adminProcedure({ input: documentsLinkInput, output: documentsLinkOutput }).mutation(
    async ({ ctx, input }) => {
      const link = await ctx.services.documents.link(
        ctx.tx,
        ctx.administrator.adminId,
        input.documentId,
      );
      ctx.audit.record({
        action: 'document.view',
        targetType: 'document',
        targetId: input.documentId,
      });
      return link;
    },
  ),

  accept: adminProcedure({ input: documentsAcceptInput, output: z.void() }).mutation(
    async ({ ctx, input }) => {
      await ctx.services.documents.accept(ctx.tx, ctx.administrator.adminId, input);
      ctx.audit.record({
        action: 'verification_request.accept',
        targetType: 'verification_request',
        targetId: input.requestId,
        ...(input.note === undefined ? {} : { reason: input.note }),
      });
    },
  ),

  requestAnother: adminProcedure({
    input: documentsRequestAnotherInput,
    output: z.void(),
  }).mutation(async ({ ctx, input }) => {
    const { requestId, documentId } = await ctx.services.documents.requestAnother(
      ctx.tx,
      ctx.administrator.adminId,
      input,
    );
    ctx.audit.record({
      action: 'verification_request.request_another',
      targetType: 'verification_request',
      targetId: input.requestId,
      reason: input.note,
      before: { documentId },
      after: { requestId },
    });
  }),
});

export const usersRouter = createAdminRouter({
  requireIdentity: adminProcedure({ input: usersRequireIdentityInput, output: z.void() }).mutation(
    async ({ ctx, input }) => {
      const { requestId } = await ctx.services.documents.requireIdentity(
        ctx.tx,
        ctx.administrator.adminId,
        { userId: input.targetUserId, reason: input.reason },
      );
      ctx.audit.record({
        action: 'user.require_identity',
        targetType: 'user',
        targetId: input.targetUserId,
        reason: input.reason,
        after: { requestId },
      });
    },
  ),

  // T058 of specs/004-sessions (FR-481, FR-459; SRS FR-ADMIN-4; admin-surface.md, "`users`"): the
  // user directory, read by the verification module over identity's and sessions' entries. The list
  // is a name search under Phase 1's `rate_limit_search`, the administrator as subject, checked
  // before the transaction (R-SEC-6; C2); the record's entry names the user and carries no before or
  // after, so no date of birth can reach it (PDPL).
  list: adminProcedure({
    input: usersListInput,
    output: usersListOutput,
    rateLimit: { key: 'rate_limit_search', subject: 'caller' },
  }).query(async ({ ctx, input }) => {
    const { adminId } = ctx.administrator;
    const page = await ctx.services.users.list(ctx.tx, adminId, input);
    ctx.audit.record({ action: 'users.listed', targetType: 'admin', targetId: adminId });
    return page;
  }),

  get: adminProcedure({ input: usersGetInput, output: usersGetOutput }).query(
    async ({ ctx, input }) => {
      const record = await ctx.services.users.get(ctx.tx, ctx.administrator.adminId, input);
      ctx.audit.record({ action: 'user.viewed', targetType: 'user', targetId: input.targetUserId });
      return record;
    },
  ),

  // T081 of specs/004-sessions (FR-512; SRS FR-ADMIN-22; the notes under T081): an administrator
  // deletes an account at its owner's request through support ⚠️ irreversible. Its own limit,
  // `rate_limit_admin_user_delete`, the administrator as subject, checked before the transaction;
  // keyed by identity's deletion on the kind's transaction (`runOn`); audited
  // `user.deleted_by_admin` on the person with the reason, which records the owner's request (the
  // procedure cannot verify it), on its first run only. Answers nothing.
  delete: adminProcedure({
    input: usersDeleteInput,
    output: z.void(),
    rateLimit: { key: 'rate_limit_admin_user_delete', subject: 'caller' },
  }).mutation(async ({ ctx, input }) => {
    const { replayed } = await ctx.services.users.delete(ctx.tx, ctx.administrator.adminId, input);
    if (replayed) {
      ctx.audit.replayed();
      return;
    }
    ctx.audit.record({
      action: 'user.deleted_by_admin',
      targetType: 'user',
      targetId: input.targetUserId,
      reason: input.reason,
    });
  }),

  // R1 T206 (SRS DEC-136; the administrator can cancel a pending deletion, audited): the person's
  // closed account is restored through identity's `cancelByAdministrator`, keyed on the kind's
  // transaction (`runOn`, `users.cancelDeletion`); `CONFLICT` `deletion`/`not_pending` when none is
  // pending. The kind's default limit. Audited `user.deletion_cancelled_by_admin` on the person with
  // the reason, on its first run only. Answers nothing.
  cancelDeletion: adminProcedure({ input: usersCancelDeletionInput, output: z.void() }).mutation(
    async ({ ctx, input }) => {
      const { replayed } = await ctx.services.users.cancelDeletion(
        ctx.tx,
        ctx.administrator.adminId,
        input,
      );
      if (replayed) {
        ctx.audit.replayed();
        return;
      }
      ctx.audit.record({
        action: 'user.deletion_cancelled_by_admin',
        targetType: 'user',
        targetId: input.targetUserId,
        reason: input.reason,
      });
    },
  ),

  // R1 T207 (SRS DEC-138; the owner's Q4 of 2026-12-13): an administrator removes a linked sign-in
  // through identity's removal, keyed on the kind's transaction (`runOn`, `users.removeSignInIdentity`);
  // never the account's only way to sign in (`CONFLICT` `identityId`/`only_sign_in_method`), and every
  // session of the account is revoked. The kind's default limit. Audited
  // `user.sign_in_identity_removed` on the person with the reason and, as `before`, the identity, its
  // provider and the instant it was linked, on its first run only. Answers nothing.
  removeSignInIdentity: adminProcedure({
    input: usersRemoveSignInIdentityInput,
    output: z.void(),
  }).mutation(async ({ ctx, input }) => {
    const { replayed, removed } = await ctx.services.users.removeSignInIdentity(
      ctx.tx,
      ctx.administrator.adminId,
      input,
    );
    if (replayed) {
      ctx.audit.replayed();
      return;
    }
    ctx.audit.record({
      action: 'user.sign_in_identity_removed',
      targetType: 'user',
      targetId: input.targetUserId,
      reason: input.reason,
      before: { identityId: input.identityId, ...removed },
    });
  }),

  // L3-2 of the third review (the owner's choice of 2026-12-23): the person's profile photo opened by one
  // signed link per press, through identity, under `rate_limit_kept_document_link` (the kept files'
  // limit, the administrator as subject). Audited `user.photo_viewed` on the person with the reason,
  // never the photo's key or its link.
  photoLink: adminProcedure({
    input: usersPhotoLinkInput,
    output: usersPhotoLinkOutput,
    rateLimit: { key: 'rate_limit_kept_document_link', subject: 'caller' },
  }).mutation(async ({ ctx, input }) => {
    const link = await ctx.services.users.photoLink(ctx.tx, ctx.administrator.adminId, input);
    ctx.audit.record({
      action: 'user.photo_viewed',
      targetType: 'user',
      targetId: input.targetUserId,
      reason: input.reason,
    });
    return link;
  }),

  // L3-2: the photo taken off through identity, keyed on the kind's transaction (`runOn`,
  // `users.removePhoto`), its file removed once that has committed. The kind's default limit. Audited
  // `user.photo_removed` on the person with the reason alone, on its first run only. Answers nothing.
  removePhoto: adminProcedure({ input: usersRemovePhotoInput, output: z.void() }).mutation(
    async ({ ctx, input }) => {
      const { replayed } = await ctx.services.users.removePhoto(
        ctx.tx,
        ctx.administrator.adminId,
        input,
      );
      if (replayed) {
        ctx.audit.replayed();
        return;
      }
      ctx.audit.record({
        action: 'user.photo_removed',
        targetType: 'user',
        targetId: input.targetUserId,
        reason: input.reason,
      });
    },
  ),

  // 002:T285 (SRS FR-ADMIN-23, DEC-190): a person signed out of every device through identity, keyed on
  // the kind's transaction (`runOn`, `users.signOutEverywhere`): every session revoked, the push tokens
  // removed, an open app told once that has committed. The kind's default limit. Audited
  // `user.signed_out_everywhere` on the person with the reason alone, on its first run only. Answers
  // nothing.
  signOutEverywhere: adminProcedure({
    input: usersSignOutEverywhereInput,
    output: z.void(),
  }).mutation(async ({ ctx, input }) => {
    const { replayed } = await ctx.services.users.signOutEverywhere(
      ctx.tx,
      ctx.administrator.adminId,
      input,
    );
    if (replayed) {
      ctx.audit.replayed();
      return;
    }
    ctx.audit.record({
      action: 'user.signed_out_everywhere',
      targetType: 'user',
      targetId: input.targetUserId,
      reason: input.reason,
    });
  }),

  // T004 of specs/005-certification (FR-602; ADR 0019 D1; admin-surface.md,
  // `users.setCertificateName`; the note under T004, Q4 (a)): an administrator sets or changes a
  // student's certificate name at the student's request, through identity's certificate-name service
  // as `users.delete` reaches identity's deletion. `rate_limit_ijazah_decision`, the administrator as
  // subject, checked before the transaction; keyed on the kind's transaction (`runOn`); audited
  // `user.certificate_name_set` on the person with the reason and no name (admin-surface.md: the
  // target is a kind and an id, never a name), on its first run only. Answers nothing.
  setCertificateName: adminProcedure({
    input: usersSetCertificateNameInput,
    output: z.void(),
    rateLimit: { key: 'rate_limit_ijazah_decision', subject: 'caller' },
  }).mutation(async ({ ctx, input }) => {
    const { replayed } = await ctx.services.users.setCertificateName(
      ctx.tx,
      ctx.administrator.adminId,
      input,
    );
    if (replayed) {
      ctx.audit.replayed();
      return;
    }
    ctx.audit.record({
      action: 'user.certificate_name_set',
      targetType: 'user',
      targetId: input.targetUserId,
      reason: input.reason,
    });
  }),
});
