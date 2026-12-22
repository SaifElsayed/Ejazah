// 004:T093 (SRS DEC-144; FR-517; the notes items 50هـ, 50ز): the room's top bar: the counterparty's
// name and «متبقي {n} دقيقة», turning into «تنتهي الحلقة بعد {m:ss}» in the warning's tone in the
// last `room_end_warning_minutes` (`remaining.ts`); the flip beside «⋯» while the camera is on; «⋯»
// opens the session's options under it: the audio route (Q-C2 (a)) and the problem report.
// 002:T241 (frame st93): the clock before the warning.
import { useRef, useState } from 'react';
import { useWindowDimensions, View, type ViewInstance } from 'react-native';

import { Icon, IconButton, Menu, type MenuProps, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useDirection } from '../../../../lib/direction';
import { useFormatters } from '../../../../lib/formatters';
import type { RemainingLine } from '../remaining';

export function RoomTopBar({
  name,
  remaining,
  cameraOn,
  onFlip,
  options,
  onOpenOptions,
}: {
  readonly name: string;
  readonly remaining: RemainingLine | undefined;
  readonly cameraOn: boolean;
  readonly onFlip: () => void;
  readonly options: MenuProps['items'];
  /** 004:T093 (Q-C2 (a)): «⋯» is opening; the audio outputs are read again. */
  readonly onOpenOptions: () => void;
}) {
  const t = useT();
  const { isRTL } = useDirection();
  const window = useWindowDimensions();
  const more = useRef<ViewInstance>(null);
  const [menuAt, setMenuAt] = useState<{ top: number; end: number } | null>(null);
  const openMenu = () => {
    onOpenOptions();
    setMenuAt({ top: 0, end: 0 });
    more.current?.measureInWindow((x, y, width, height) =>
      setMenuAt({ top: y + height, end: isRTL ? x : window.width - x - width }),
    );
  };
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: tokens.space['2'],
        paddingHorizontal: tokens.layout.gutter,
        paddingVertical: tokens.space['2'],
      }}
    >
      <View style={{ flex: 1, minWidth: 0, gap: tokens.space['1'] }}>
        <Text variant="headline" numberOfLines={1}>
          {name}
        </Text>
        <Remaining line={remaining} />
      </View>
      {cameraOn ? (
        <IconButton
          icon={{ name: 'switch-camera' }}
          variant="surface"
          accessibilityLabel={t('session.room.flipCamera')}
          onPress={onFlip}
        />
      ) : null}
      <View ref={more} collapsable={false}>
        <IconButton
          icon={{ name: 'ellipsis-vertical' }}
          variant="surface"
          accessibilityLabel={t('session.room.more')}
          onPress={openMenu}
        />
      </View>
      <Menu
        open={menuAt !== null}
        onClose={() => setMenuAt(null)}
        anchor={menuAt ?? { top: 0, end: 0 }}
        items={options}
      />
    </View>
  );
}

function Remaining({ line }: { readonly line: RemainingLine | undefined }) {
  const t = useT();
  const format = useFormatters();
  if (line === undefined) return null;
  return line.kind === 'warning' ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space['1'] }}>
      <View testID="room-warning-clock">
        <Icon name="clock" size="sm" tone="warning" />
      </View>
      <Text variant="caption" tone="warning">
        {t('session.room.endsIn', { time: format.countdown(line.seconds) })}
      </Text>
    </View>
  ) : (
    <Text variant="caption" tone="muted">
      {t('session.room.remaining', { minutes: line.minutes })}
    </Text>
  );
}
