// T037 of specs/004-sessions: the `chat` namespace's `chat.list` and `chat.send`
// (contracts/app-surface.md, "`chat`"; FR-488, FR-491). Thin: the participant kind, so an anonymous
// caller and a suspended or banned account are refused before the service is reached; the input
// validated, one service call with the caller's own account, never anything the input says
// (R-GENDER-4), and the output parsed by its schema, which strips a field it does not name.
// `chat.send` is keyed by the kernel's idempotency in the service and counted under its own limit,
// `rate_limit_chat_message`, per caller (FR-491); `chat.list` under the signed-in default (T062).
// Mounted under `chat` by `app.router.ts`. T038: `chat.attachmentLink`, a read of the same kind under
// the signed-in default, answering a signed link to a message's document. T066: `chat.send` hands
// the service the request's after-commit list (`ctx.live`), which the kind sends once the handler
// resolves and drops when it throws.
// R3 T094 (SRS DEC-137, FR-SESS-22; FR-518): `chat.block` and `chat.unblock`, mutations of the same kind
// under the signed-in default, not keyed (each answers the state it leaves), the caller's own account
// and the enrollment alone handed to the service.
// R3 T094 (SRS FR-ADMIN-4 as amended): `chatBlocksAdminRouter`, the administrator surface's `chatBlocks`
// namespace, which `admin.router.ts` mounts under `chatBlocks`: `ofUser` and `ofEnrollment`, a page of
// the blocks on a user's and on an enrollment's panel, each audited `chat_blocks.viewed` on its user or
// enrollment; `lift`, an administrator's lift of a standing block, audited `chat_block.lifted` on the
// block's enrollment with the typed reason; a block already lifted writes no entry (the lift on record
// stands, `ctx.audit.replayed()`). Not keyed: a second lift answers the block as it is. The services
// are bound by `main.ts`; a surface built for a spec without them fails closed.
import {
  chatBlockInput,
  chatBlockOutput,
  chatAttachmentLinkInput,
  chatAttachmentLinkOutput,
  chatListInput,
  chatListOutput,
  chatSendInput,
  chatSendOutput,
} from '@ijazah/contracts';
import {
  chatBlockLiftInput,
  chatBlockRecord,
  chatBlocksOfEnrollmentInput,
  chatBlocksOfUserInput,
  chatBlocksPage,
} from '@ijazah/contracts/admin';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { RateLimitKey } from '../../platform/guards/rate-limit.guard.js';
import type { AdminContext } from '../../surfaces/context.js';
import {
  adminProcedure,
  createAdminRouter,
  createAppRouter,
  participantProcedure,
} from '../../surfaces/procedures.js';
import type { ChatBlockAdministration } from './chat.service.js';

/** The settings key of the chat message limit (SRS §3.14 «Chat message rate limit», FR-491). */
export const CHAT_MESSAGE_RATE_LIMIT = 'rate_limit_chat_message' satisfies RateLimitKey;

export const chatRouter = createAppRouter({
  list: participantProcedure({ input: chatListInput, output: chatListOutput }).query(
    ({ ctx, input }) => ctx.services.chat.list({ userId: ctx.caller.userId }, input, ctx.log),
  ),

  send: participantProcedure({
    input: chatSendInput,
    output: chatSendOutput,
    rateLimit: { key: CHAT_MESSAGE_RATE_LIMIT, subject: 'caller' },
  }).mutation(({ ctx, input }) =>
    ctx.services.chat.send({ userId: ctx.caller.userId }, input, ctx.log, ctx.live),
  ),

  // R3 T094.
  block: participantProcedure({ input: chatBlockInput, output: chatBlockOutput }).mutation(
    ({ ctx, input }) => ctx.services.chat.block({ userId: ctx.caller.userId }, input, ctx.log),
  ),

  unblock: participantProcedure({ input: chatBlockInput, output: chatBlockOutput }).mutation(
    ({ ctx, input }) => ctx.services.chat.unblock({ userId: ctx.caller.userId }, input, ctx.log),
  ),

  // T038.
  attachmentLink: participantProcedure({
    input: chatAttachmentLinkInput,
    output: chatAttachmentLinkOutput,
  }).query(({ ctx, input }) =>
    ctx.services.chat.attachmentLink({ userId: ctx.caller.userId }, input, ctx.log),
  ),
});

/**
 * The administrator's block services. `AdminSurfaceServices` gains `chatBlocks?` with the
 * integration's wiring (`surfaces/context.ts`); until then it is read as an optional member. Unwired
 * only on a surface built for a spec: fail closed rather than answer nothing.
 */
function blocksOf(ctx: Pick<AdminContext, 'services'>): ChatBlockAdministration {
  const bound = (ctx.services as { readonly chatBlocks?: ChatBlockAdministration }).chatBlocks;
  if (bound === undefined) throw new DomainError('INTERNAL');
  return bound;
}

export const chatBlocksAdminRouter = createAdminRouter({
  ofUser: adminProcedure({ input: chatBlocksOfUserInput, output: chatBlocksPage }).query(
    async ({ ctx, input }) => {
      const page = await blocksOf(ctx).ofUser(ctx.tx, input);
      ctx.audit.record({
        action: 'chat_blocks.viewed',
        targetType: 'user',
        targetId: input.targetUserId,
      });
      return page;
    },
  ),

  ofEnrollment: adminProcedure({
    input: chatBlocksOfEnrollmentInput,
    output: chatBlocksPage,
  }).query(async ({ ctx, input }) => {
    const page = await blocksOf(ctx).ofEnrollment(ctx.tx, input);
    ctx.audit.record({
      action: 'chat_blocks.viewed',
      targetType: 'enrollment',
      targetId: input.enrollmentId,
    });
    return page;
  }),

  lift: adminProcedure({ input: chatBlockLiftInput, output: chatBlockRecord }).mutation(
    async ({ ctx, input }) => {
      const { lifted, block } = await blocksOf(ctx).lift(
        ctx.tx,
        ctx.administrator.adminId,
        input,
        ctx.log,
      );
      if (!lifted) {
        ctx.audit.replayed();
        return block;
      }
      ctx.audit.record({
        action: 'chat_block.lifted',
        targetType: 'enrollment',
        targetId: block.enrollmentId,
        reason: input.reason,
        after: { blockId: block.blockId, liftedAt: block.liftedAt },
      });
      return block;
    },
  ),
});
