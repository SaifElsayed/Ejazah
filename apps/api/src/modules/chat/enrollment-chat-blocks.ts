// 005:T043 and 004:T099 (batch A1): chat's half of booking's `ChatBlocks` port, over the blocks'
// queries (`chat.repository.ts`); `main.ts` and `worker.ts` hand it to booking.
import type { ChatBlocks } from '../booking/index.js';
import { carryStandingBlocks, standingBlocksOf } from './chat.repository.js';

export const enrollmentChatBlocks: ChatBlocks = {
  standsBy: async (tx, enrollmentId, blockerUserId) =>
    (await standingBlocksOf(tx, enrollmentId)).some(
      (block) => block.blockerUserId === blockerUserId,
    ),
  carry: carryStandingBlocks,
};
