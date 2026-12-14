// R3 004:T094 (SRS DEC-137, FR-ADMIN-4 as amended; FR-518; the owner's Q-E8 of 2026-12-14): a user's
// or an enrollment's chat blocks over the client, a page at a time on the administrator's press, as
// the server pages them (`chatBlocks.ofUser`, `.ofEnrollment`, newest first, `nextCursor` while more
// follow). Each read is audited `chat_blocks.viewed` on the server, so a page is kept a little while.
// A lift reads them again, on both panels.
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';

import { useAdmin } from '../../lib/admin-context';
import type { AdminClient } from '../../lib/client';

type ChatBlocks = AdminClient['api']['chatBlocks'];
export type ChatBlocksPage = Awaited<ReturnType<ChatBlocks['ofUser']['query']>>;
export type ChatBlock = ChatBlocksPage['blocks'][number];

/** Whose blocks: a user's (made and received) or an enrollment's. */
export type ChatBlocksOf =
  | { readonly kind: 'user'; readonly userId: string }
  | { readonly kind: 'enrollment'; readonly enrollmentId: string };

const CHAT_BLOCKS = ['chatBlocks'] as const;
/** How long a read stays fresh: going back to the record does not read it again at once. */
const FRESH_MS = 30_000;

export function useChatBlocks(of: ChatBlocksOf) {
  const { client } = useAdmin();
  const id = of.kind === 'user' ? of.userId : of.enrollmentId;
  return useInfiniteQuery({
    queryKey: [...CHAT_BLOCKS, of.kind, id],
    queryFn: ({ pageParam }: { readonly pageParam: string | undefined }) => {
      const cursor = pageParam === undefined ? {} : { cursor: pageParam };
      return of.kind === 'user'
        ? client.api.chatBlocks.ofUser.query({ targetUserId: of.userId, ...cursor })
        : client.api.chatBlocks.ofEnrollment.query({ enrollmentId: of.enrollmentId, ...cursor });
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: ChatBlocksPage) => last.nextCursor,
    staleTime: FRESH_MS,
  });
}

/** Reads every panel's blocks again, after a lift. */
export function useRereadChatBlocks(): () => Promise<void> {
  const queries = useQueryClient();
  return () => queries.invalidateQueries({ queryKey: CHAT_BLOCKS });
}
