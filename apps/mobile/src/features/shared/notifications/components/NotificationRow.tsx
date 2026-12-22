// T029 of specs/005-certification (FR-632; SRS DEC-142): one row of the centre: its kind's tile,
// tinted while unread, the kind's words, when it came («منذ ساعة» today, its date before), and a dot,
// spoken «غير مقروء», while unread. Pressing it opens its screen and turns it read; a row already read
// that opens nothing is not pressable. 002:T248: the words name the other party and the times when the
// server answers them (`named.ts`).
import type { NotificationItem } from '@ijazah/contracts';
import { secondsUntil } from '@ijazah/time/calendar';
import { View } from 'react-native';

import { IconTile, ListRow, Text } from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { wordsOf } from '../kinds';
import { useRowWords } from '../named';

const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

export function NotificationRow({
  item,
  zone,
  answeredAt,
  now,
  onPress,
}: {
  readonly item: NotificationItem;
  readonly zone: string;
  /** The server's instant of the page that holds the row, which «منذ» is counted to. */
  readonly answeredAt: string;
  /** The server's instant now, which the time left and the deadlines are read at. */
  readonly now: Date;
  readonly onPress?: (() => void) | undefined;
}) {
  const t = useT();
  const format = useFormatters();
  const { icon, tone } = wordsOf(item.kind);
  const words = useRowWords(item, zone, now);
  const unread = !item.read;

  const when = () => {
    if (item.group !== 'today') return format.date(item.createdAt, zone);
    const passed = secondsUntil(answeredAt, new Date(item.createdAt));
    const minutes = Math.floor(passed / SECONDS_PER_MINUTE);
    if (minutes < 1) return t('notifications.centre.time.now');
    return minutes < MINUTES_PER_HOUR
      ? t('notifications.centre.time.minutes', { count: minutes })
      : t('notifications.centre.time.hours', { count: Math.floor(minutes / MINUTES_PER_HOUR) });
  };

  return (
    <ListRow
      leading={<IconTile icon={{ name: icon }} size="sm" tone={unread ? tone : 'default'} />}
      label={
        <View style={{ gap: tokens.space['1'] }}>
          <Text variant="body" weight={unread ? 'medium' : 'regular'}>
            {words.title}
          </Text>
          <Text variant="caption" tone="muted">
            {words.body}
          </Text>
          <Text variant="caption" tone="muted">
            {when()}
          </Text>
        </View>
      }
      // `false` draws nothing in place of the row's chevron: the frame's rows have none.
      trailing={unread ? <UnreadDot /> : false}
      {...(onPress === undefined ? {} : { onPress })}
    />
  );
}

function UnreadDot() {
  const t = useT();
  const { color } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={t('notifications.a11y.unread')}
      style={{
        width: tokens.size.dot,
        height: tokens.size.dot,
        borderRadius: tokens.radius.full,
        backgroundColor: color.primary,
      }}
    />
  );
}
