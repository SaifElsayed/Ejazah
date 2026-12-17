// R3 T094 of specs/004-sessions (SRS DEC-137, FR-ADMIN-4 as amended; FR-518; ERD §6 `chat_blocks`;
// the owner's Q-E3 of 2026-12-14): the `chatBlocks` namespace. The administrator reads a user's or an
// enrollment's blocks, a page at a time, newest first, and lifts a standing block with a mandatory
// reason (audited). Additive only once merged (R-API-9).
import { z } from 'zod';
import { typedText } from '../text.js';

/** One block as the administrator reads it: who blocked whom, when, and its lift. */
export const chatBlockRecord = z.object({
  blockId: z.uuid(),
  enrollmentId: z.uuid(),
  blockerUserId: z.uuid(),
  blockedUserId: z.uuid(),
  blockedAt: z.iso.datetime(),
  /** Absent while the block stands. */
  liftedAt: z.iso.datetime().optional(),
  /** Who lifted it, beside `liftedAt`: its blocker or an administrator. */
  liftedBy: z.enum(['blocker', 'admin']).optional(),
});

/** The blocks a user placed or received, newest first, after the block `cursor` names. */
// The person is `targetUserId`, as `users.get`'s is (a `userId` key is refused in any input, R-GENDER-4).
export const chatBlocksOfUserInput = z.strictObject({
  targetUserId: z.uuid(),
  cursor: z.uuid().optional(),
});

/** An enrollment's blocks, newest first, after the block `cursor` names. */
export const chatBlocksOfEnrollmentInput = z.strictObject({
  enrollmentId: z.uuid(),
  cursor: z.uuid().optional(),
});

/** A page of blocks; `nextCursor` while more follow. */
export const chatBlocksPage = z.object({
  blocks: z.array(chatBlockRecord),
  nextCursor: z.uuid().optional(),
});

/** The longest reason of an administrator's lift, in characters (as `adminReason`). */
export const CHAT_BLOCK_LIFT_REASON_MAX_LENGTH = 1000;

/** An administrator's lift of a standing block, with its reason. */
export const chatBlockLiftInput = z.strictObject({
  blockId: z.uuid(),
  reason: typedText({ min: 1, max: CHAT_BLOCK_LIFT_REASON_MAX_LENGTH }),
});

export type ChatBlockRecord = z.infer<typeof chatBlockRecord>;
export type ChatBlocksOfUserInput = z.infer<typeof chatBlocksOfUserInput>;
export type ChatBlocksOfEnrollmentInput = z.infer<typeof chatBlocksOfEnrollmentInput>;
export type ChatBlocksPage = z.infer<typeof chatBlocksPage>;
export type ChatBlockLiftInput = z.infer<typeof chatBlockLiftInput>;
