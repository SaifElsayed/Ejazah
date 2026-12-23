// T029 of specs/005-certification (FR-632; SRS DEC-142): the bell, with a dot, spoken too, while
// anything is unread. With the centre off it is not drawn and its count is not read. A count that could
// not be read draws no dot and says nothing: the page says what failed.
import { IconButton } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { openPage } from '../../../../lib/navigate';
import { isCentreOff, useNotificationCentreOn, useUnreadCount } from '../api';

export function NotificationBell({ route }: { readonly route: string }) {
  const t = useT();
  const on = useNotificationCentreOn();
  const count = useUnreadCount(on);
  if (!on || isCentreOff(count.error)) return null;
  const unread = (count.data?.unread ?? 0) > 0;
  return (
    <IconButton
      icon={{ name: 'bell' }}
      variant="surface"
      dot={unread}
      accessibilityLabel={t(
        unread ? 'common.a11y.notificationsUnread' : 'common.a11y.notifications',
      )}
      onPress={() => openPage(route)}
    />
  );
}
