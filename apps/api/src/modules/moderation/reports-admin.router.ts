// T011 of specs/005-certification: the administrator surface's `reports` namespace
// (contracts/admin-surface.md, `reports.list`, `.get`, `.resolve`; FR-612; research R-408; the note
// under T011, Q-R3 (a)). Thin (R-API-1): the administrator kind refuses an anonymous caller and an
// unverified second factor, runs one transaction and writes the call's audit entry on it; one
// service call with the session's administrator; the output parsed by its schema, so the queue never
// carries the reporter's reason. All three under the signed-in default limit (admin-surface.md:
// «default»). The audit target is a kind word and an id, never a name: `reports.listed` on the
// reader (the other list reads' `admin` target), `report.viewed` and `report.resolved` (with the
// administrator's note as its reason) on the report (`user_report` + its id). `resolve` is keyed
// (`idempotencyKey`, `runOn` on the kind's transaction); a replay records no second entry
// (`audit.replayed()`). Mounted under `reports` by `admin.router.ts` (the integration's line).
//
// 005:T034 (R1a; SRS FR-SESS-13 as amended, DEC-100; the note under T034): `reports.chat` reads an
// open session or chat report's enrollment chat, under the default limit, and audits `chat.read`
// on the enrollment the service names, one entry per page read, as `disputes.chat` does
// (`sessions/disputes-admin.router.ts`). What it reads is `report-chat.service.ts`'. 004:T088 (SRS
// FR-SESS-13 as amended, DEC-129): `reports.chatFileLink` audits `chat.file_view` on that enrollment
// with the `messageId` in `after`, one entry per press.
import {
  adminReportsChatFileLinkInput,
  adminReportsChatFileLinkOutput,
  adminReportsChatInput,
  adminReportsChatOutput,
  adminReportsGetInput,
  adminReportsGetOutput,
  adminReportsListInput,
  adminReportsListOutput,
  adminReportsResolveInput,
} from '@ijazah/contracts/admin';
import { z } from 'zod';

import { adminProcedure, createAdminRouter } from '../../surfaces/procedures.js';

/** A report as an audit entry names it (`admin/labels/target-label.ts`). */
const REPORT_TARGET = 'user_report';

export const reportsAdminRouter = createAdminRouter({
  list: adminProcedure({
    input: adminReportsListInput,
    output: adminReportsListOutput,
  }).query(async ({ ctx, input }) => {
    const { adminId } = ctx.administrator;
    const page = await ctx.services.reports.list(ctx.tx, adminId, input, ctx.log);
    ctx.audit.record({ action: 'reports.listed', targetType: 'admin', targetId: adminId });
    // The contract's array is mutable; the service answers a readonly one (B47 integration).
    return { ...page, items: [...page.items] };
  }),

  get: adminProcedure({
    input: adminReportsGetInput,
    output: adminReportsGetOutput,
  }).query(async ({ ctx, input }) => {
    const detail = await ctx.services.reports.get(
      ctx.tx,
      ctx.administrator.adminId,
      input,
      ctx.log,
    );
    ctx.audit.record({
      action: 'report.viewed',
      targetType: REPORT_TARGET,
      targetId: detail.reportId,
    });
    return detail;
  }),

  resolve: adminProcedure({
    input: adminReportsResolveInput,
    output: z.void(),
  }).mutation(async ({ ctx, input }) => {
    const { replayed } = await ctx.services.reports.resolve(
      ctx.tx,
      ctx.administrator.adminId,
      input,
      ctx.log,
    );
    if (replayed) {
      ctx.audit.replayed();
      return;
    }
    ctx.audit.record({
      action: 'report.resolved',
      targetType: REPORT_TARGET,
      targetId: input.reportId,
      reason: input.note,
    });
  }),

  // 005:T034: the enrollment's chat, inside the open report only.
  chat: adminProcedure({ input: adminReportsChatInput, output: adminReportsChatOutput }).query(
    async ({ ctx, input }) => {
      const { enrollmentId, page } = await ctx.services.reports.chat(
        ctx.tx,
        ctx.administrator.adminId,
        input,
        ctx.log,
      );
      ctx.audit.record({ action: 'chat.read', targetType: 'enrollment', targetId: enrollmentId });
      return page;
    },
  ),

  // 004:T088: one file of that chat, inside the open report only.
  chatFileLink: adminProcedure({
    input: adminReportsChatFileLinkInput,
    output: adminReportsChatFileLinkOutput,
  }).mutation(async ({ ctx, input }) => {
    const { enrollmentId, link } = await ctx.services.reports.chatFileLink(
      ctx.tx,
      ctx.administrator.adminId,
      input,
      ctx.log,
    );
    ctx.audit.record({
      action: 'chat.file_view',
      targetType: 'enrollment',
      targetId: enrollmentId,
      after: { messageId: input.messageId },
    });
    return link;
  }),
});
