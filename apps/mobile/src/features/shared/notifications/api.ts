// T029 of specs/005-certification (FR-NOTIF-2, FR-632; SRS DEC-142): what the notification centre reads
// and writes. The switch, from `platform.publicConfig`'s `notificationCentre`: on unless the server says
// off, as `useMoveRequestOn` reads its own; a call refused `feature_off` says off too, so a switch
// turned off since the config was read hides the bell at the next read.
//
// The unread count and the list are read when they are shown and when the app returns to the foreground
// (lib/focus.ts), and by the live channel under their root `notifications`; nothing polls. A mark is
// drawn at once on what is cached; the count is then read again, and after a refusal the list as well,
// so what the server holds is what stays.
import type {
  NotificationsListOutput,
  NotificationsUnreadCountOutput,
  PublicConfig,
} from '@ijazah/contracts';
import {
  type InfiniteData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { useApi } from '../../../lib/api';
import { errorDetailsOf } from '../../../lib/client';

/** The root of both reads' keys. */
export const NOTIFICATIONS_QUERY_ROOT = ['notifications'] as const;
export const UNREAD_COUNT_QUERY_KEY = [...NOTIFICATIONS_QUERY_ROOT, 'unreadCount'] as const;
export const NOTIFICATIONS_QUERY_KEY = [...NOTIFICATIONS_QUERY_ROOT, 'list'] as const;

export type Viewer = 'student' | 'teacher';
type Pages = InfiniteData<NotificationsListOutput, string | undefined>;

/** Whether the call was refused because the centre is turned off. */
export function isCentreOff(error: unknown): boolean {
  return errorDetailsOf(error).some((detail) => detail.code === 'feature_off');
}

/** Whether the centre is offered: the switch, on unless the server says off. */
export function useNotificationCentreOn(): boolean {
  const { client } = useApi();
  const config = useQuery<PublicConfig>({
    queryKey: ['platform', 'publicConfig'],
    queryFn: () => client.publicConfig(),
  });
  return config.data?.notificationCentre !== false;
}

/** `notifications.unreadCount`, while `enabled`. */
export function useUnreadCount(enabled: boolean) {
  const { client } = useApi();
  return useQuery<NotificationsUnreadCountOutput>({
    queryKey: UNREAD_COUNT_QUERY_KEY,
    queryFn: () => client.api.notifications.unreadCount.query({}),
    enabled,
  });
}

/** `notifications.list`, 20 a page by its cursor. */
export function useNotifications() {
  const { client } = useApi();
  return useInfiniteQuery({
    queryKey: NOTIFICATIONS_QUERY_KEY,
    queryFn: ({ pageParam }): Promise<NotificationsListOutput> =>
      client.api.notifications.list.query(pageParam === undefined ? {} : { cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** The cached rows `marks` names, drawn read. */
function drawRead(queries: QueryClient, marks: (notificationId: string) => boolean): void {
  queries.setQueryData<Pages>(NOTIFICATIONS_QUERY_KEY, (held) =>
    held === undefined
      ? held
      : {
          ...held,
          pages: held.pages.map((page) => ({
            ...page,
            items: page.items.map((item) =>
              marks(item.notificationId) ? { ...item, read: true } : item,
            ),
          })),
        },
  );
}

/** `notifications.markRead`: the row drawn read and the count one less, at once. */
export function useMarkRead() {
  const { client } = useApi();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (notificationId: string) =>
      client.api.notifications.markRead.mutate({ notificationId }),
    onMutate: async (notificationId) => {
      const reading = queries.isFetching({ queryKey: NOTIFICATIONS_QUERY_KEY }) > 0;
      // A read under way would put back what it read before the mark.
      await queries.cancelQueries({ queryKey: NOTIFICATIONS_QUERY_ROOT });
      drawRead(queries, (id) => id === notificationId);
      queries.setQueryData<NotificationsUnreadCountOutput>(UNREAD_COUNT_QUERY_KEY, (held) =>
        held === undefined ? held : { unread: Math.max(0, held.unread - 1) },
      );
      return { reading };
    },
    onError: () => void queries.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_ROOT }),
    // The count again, and the list when the mark stopped a read of it.
    onSuccess: (_marked, _notificationId, { reading }) =>
      void queries.invalidateQueries({
        queryKey: reading ? NOTIFICATIONS_QUERY_ROOT : UNREAD_COUNT_QUERY_KEY,
      }),
  });
}

/** `notifications.markAllRead`: every row drawn read and the count 0 once the server marked them. */
export function useMarkAllRead() {
  const { client } = useApi();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: () => client.api.notifications.markAllRead.mutate({}),
    onSuccess: async () => {
      await queries.cancelQueries({ queryKey: NOTIFICATIONS_QUERY_ROOT });
      drawRead(queries, () => true);
      queries.setQueryData<NotificationsUnreadCountOutput>(UNREAD_COUNT_QUERY_KEY, { unread: 0 });
      // One that arrived meanwhile is unread, and is drawn so.
      void queries.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_ROOT });
    },
  });
}
