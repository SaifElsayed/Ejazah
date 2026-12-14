// T069: the administrator surface's `credentials` namespace (admin-surface.md "`credentials` — the
// credential review"; FR-163, FR-164). Thin: the input validated, one service call on the call's
// transaction, the action's audit entry described, the output parsed by its schema (R-API-1). The
// actor is the session's administrator, never the input's. The reason of a rejection, of a request
// for another document and of a correction is mandatory in the schema; T174 (SRS DEC-97): its text,
// and an approval's optional note, go into the credential's history alone, and the entry records
// that one was given (`AUDIT_REASON_NOTE_GIVEN`). An approval's and a correction's entry hold the
// transcription before and after with no name and no chain (`auditTranscriptionsOf`; T116, FR-164
// as amended); a request for another document's, the application it set waiting on the applicant,
// when it set one, as its before and after (T155). The list and the
// panel are reads (`credentials.read`) naming the reader, which no audit list shows (owner's
// decision 2026-10-21).
// Mounted under `credentials` by `admin.router.ts`.
import {
  AUDIT_REASON_NOTE_GIVEN,
  adminCredentialsApproveInput,
  adminCredentialsCorrectInput,
  adminCredentialsGetInput,
  adminCredentialsGetOutput,
  adminCredentialsListInput,
  adminCredentialsListOutput,
  adminCredentialsRejectInput,
  adminCredentialsRequestDocumentInput,
  adminCredentialsRiwayatOutput,
} from '@ijazah/contracts/admin';
import { z } from 'zod';

import { adminProcedure, createAdminRouter } from '../../surfaces/procedures.js';
import { auditTranscriptionsOf } from './credential-review.service.js';

export const credentialsAdminRouter = createAdminRouter({
  list: adminProcedure({
    input: adminCredentialsListInput,
    output: adminCredentialsListOutput,
  }).query(({ ctx, input }) => {
    const { adminId } = ctx.administrator;
    ctx.audit.record({ action: 'credentials.read', targetType: 'admin', targetId: adminId });
    return ctx.services.credentials.list(ctx.tx, input);
  }),

  get: adminProcedure({ input: adminCredentialsGetInput, output: adminCredentialsGetOutput }).query(
    ({ ctx, input }) => {
      const { adminId } = ctx.administrator;
      ctx.audit.record({ action: 'credentials.read', targetType: 'admin', targetId: adminId });
      return ctx.services.credentials.get(ctx.tx, input.credentialId);
    },
  ),

  // 002:T209 (Q-A2-1): the seeded riwayat list, for the riwaya chosen at the approval and changed
  // by a correction. A read naming the reader, as the list and the panel are.
  riwayat: adminProcedure({ input: z.void(), output: adminCredentialsRiwayatOutput }).query(
    ({ ctx }) => {
      const { adminId } = ctx.administrator;
      ctx.audit.record({ action: 'credentials.read', targetType: 'admin', targetId: adminId });
      return ctx.services.credentials.riwayat(ctx.tx);
    },
  ),

  approve: adminProcedure({ input: adminCredentialsApproveInput, output: z.void() }).mutation(
    async ({ ctx, input }) => {
      const move = await ctx.services.credentials.approve(ctx.tx, ctx.administrator.adminId, input);
      ctx.audit.record({
        action: 'credential.approve',
        targetType: 'credential',
        targetId: input.credentialId,
        ...(input.note === undefined ? {} : { reason: AUDIT_REASON_NOTE_GIVEN }),
        ...auditTranscriptionsOf(move),
      });
    },
  ),

  reject: adminProcedure({ input: adminCredentialsRejectInput, output: z.void() }).mutation(
    async ({ ctx, input }) => {
      await ctx.services.credentials.reject(ctx.tx, ctx.administrator.adminId, input);
      ctx.audit.record({
        action: 'credential.reject',
        targetType: 'credential',
        targetId: input.credentialId,
        reason: AUDIT_REASON_NOTE_GIVEN,
      });
    },
  ),

  requestDocument: adminProcedure({
    input: adminCredentialsRequestDocumentInput,
    output: z.void(),
  }).mutation(async ({ ctx, input }) => {
    const move = await ctx.services.credentials.requestDocument(
      ctx.tx,
      ctx.administrator.adminId,
      input,
    );
    ctx.audit.record({
      action: 'credential.request_document',
      targetType: 'credential',
      targetId: input.credentialId,
      reason: AUDIT_REASON_NOTE_GIVEN,
      ...move,
    });
  }),

  correct: adminProcedure({ input: adminCredentialsCorrectInput, output: z.void() }).mutation(
    async ({ ctx, input }) => {
      const move = await ctx.services.credentials.correct(ctx.tx, ctx.administrator.adminId, input);
      ctx.audit.record({
        action: 'credential.correct',
        targetType: 'credential',
        targetId: input.credentialId,
        reason: AUDIT_REASON_NOTE_GIVEN,
        ...auditTranscriptionsOf(move),
      });
    },
  ),
});
