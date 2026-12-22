// T029 of specs/005-certification (FR-NOTIF-2, FR-632; SRS DEC-142; the frames «الإشعارات» and
// «الإشعارات فارغة»): the page the bell opens, one for both roles. The rows as `notifications.list`
// answers them, newest first, 20 a load and «عرض المزيد» for the next, under «اليوم», «آخر 7 أيام» and
// «سابقًا», a group drawn only when it holds a row; the groups are the server's, in the account's zone.
// Opening a row turns it read and opens its screen. «تعليم الكل كمقروء» while something is unread, in
// the rows drawn or by the count. While the centre is off the page says it is not available, with no
// row and no retry. While this phone's own notifications are off, a bar over the rows says so.
import type { NotificationGroup, NotificationItem } from '@ijazah/contracts';
import { router } from 'expo-router';

import {
  Button,
  EmptyState,
  List,
  NavHeader,
  Section,
  Text,
  TextLink,
} from '../../../../design/primitives';
import { type MessageKey, useT } from '../../../../i18n';
import { useOnline } from '../../../../lib/online';
import { StackScreen } from '../../screen';
import { LoadError, NotLoaded, OfflineNotice } from '../../states';
import {
  isCentreOff,
  useMarkAllRead,
  useMarkRead,
  useNotificationCentreOn,
  useNotifications,
  useUnreadCount,
  type Viewer,
} from '../api';
import { NotificationRow } from '../components/NotificationRow';
import { PhoneOffBar } from '../components/PhoneOffBar';
import { type NotificationTargets, targetOf } from '../kinds';
import { useServerNow } from '../named';
import { usePhoneNotifications } from '../phone';

const GROUPS: readonly (readonly [NotificationGroup, MessageKey])[] = [
  ['today', 'notifications.groups.today'],
  ['last_7_days', 'notifications.groups.last7Days'],
  ['earlier', 'notifications.groups.earlier'],
];

const EMPTY_TEXT: Readonly<Record<Viewer, MessageKey>> = {
  student: 'notifications.empty.text',
  teacher: 'notifications.centre.emptyTeacher',
};

export function NotificationCentre({
  viewer,
  targets,
}: {
  readonly viewer: Viewer;
  readonly targets: NotificationTargets;
}) {
  const t = useT();
  const online = useOnline();
  const on = useNotificationCentreOn();
  const list = useNotifications();
  const count = useUnreadCount(on);
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const phone = usePhoneNotifications();

  const pages = list.data?.pages;
  const now = useServerNow(pages?.at(-1)?.answeredAt, list.dataUpdatedAt);
  const rows = (pages ?? []).flatMap((page) => page.items.map((item) => ({ item, page })));
  const unread = rows.some(({ item }) => !item.read) || (count.data?.unread ?? 0) > 0;
  const off = !on || isCentreOff(list.error);
  const retry = () => void list.refetch();

  const open = (item: NotificationItem) => {
    const target = targetOf(item, targets);
    if (item.read && target === undefined) return undefined;
    return () => {
      if (!item.read) markRead.mutate(item.notificationId);
      if (target !== undefined) router.push(target);
    };
  };

  const header = (
    <NavHeader
      title={t('notifications.title')}
      back={{ kind: 'back', onPress: () => router.back() }}
      {...(off || rows.length === 0 || !unread
        ? {}
        : {
            trailing: (
              <TextLink
                label={t('notifications.markAllRead')}
                onPress={() => {
                  if (!markAll.isPending) markAll.mutate();
                }}
              />
            ),
          })}
    />
  );

  if (off) {
    return (
      <StackScreen header={header}>
        <Text tone="muted">{t('notifications.centre.unavailable')}</Text>
      </StackScreen>
    );
  }
  if (pages === undefined) {
    return (
      <StackScreen header={header}>
        <NotLoaded failed={list.isError} error={list.error} onRetry={retry} />
      </StackScreen>
    );
  }
  return (
    <StackScreen header={header}>
      {phone.off ? <PhoneOffBar onOpenSettings={phone.openSettings} /> : null}
      <OfflineNotice onRetry={retry} />
      {list.isError && online ? <LoadError error={list.error} onRetry={retry} /> : null}
      {markAll.isError ? (
        <LoadError error={markAll.error} onRetry={() => markAll.mutate()} />
      ) : null}
      {rows.length === 0 ? (
        <EmptyState
          icon={{ name: 'bell' }}
          title={t('notifications.empty.title')}
          text={t(EMPTY_TEXT[viewer])}
        />
      ) : null}
      {GROUPS.map(([group, title]) => {
        const held = rows.filter(({ item }) => item.group === group);
        if (held.length === 0) return null;
        return (
          <Section key={group} title={t(title)}>
            <List>
              {held.map(({ item, page }) => (
                <NotificationRow
                  key={item.notificationId}
                  item={item}
                  zone={page.timezone}
                  answeredAt={page.answeredAt}
                  now={now}
                  onPress={open(item)}
                />
              ))}
            </List>
          </Section>
        );
      })}
      {list.hasNextPage ? (
        <Button
          label={t('notifications.centre.more')}
          variant="secondary"
          layout="block"
          loading={list.isFetchingNextPage}
          onPress={() => void list.fetchNextPage()}
        />
      ) : null}
    </StackScreen>
  );
}
