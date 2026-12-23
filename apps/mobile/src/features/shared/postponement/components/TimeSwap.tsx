// 002:T238 (diff B #43, #44, #47, #48; D #42, #43): the old ← new strip the change-time sheets draw
// (`swp`, app.js:337): the old time muted, the arrow forward in the reading direction, the new one
// bold in green, on one rounded pill. Draws only.
// 002:T266 (FR-494): `NewTimeZones`, a move's new time in its zone and the viewer's under the strip,
// each named by its city, only while the two clocks differ.
import { View } from 'react-native';

import { Icon, Text } from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { type TeacherClock, ZoneLines, zonesShown } from '../../room/components/ZoneLines';

export function NewTimeZones({
  moved,
  viewerZone,
}: {
  readonly moved: TeacherClock;
  readonly viewerZone: string;
}) {
  if (zonesShown(moved.startsAt, moved.timezone, viewerZone).length === 1) return null;
  return (
    <ZoneLines instant={moved.startsAt} sessionZone={viewerZone} viewerZone={moved.timezone} />
  );
}

export function TimeSwap({ old, next }: { readonly old: string; readonly next: string }) {
  const { color } = useTheme();
  return (
    <View
      testID="time-swap"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        alignItems: 'center',
        alignSelf: 'center',
        gap: tokens.space['stack-block'],
        paddingVertical: tokens.space['2'],
        paddingHorizontal: tokens.space['4'],
        borderRadius: tokens.radius.full,
        borderWidth: tokens.borderWidth.hairline,
        borderColor: color['border-strong'],
        backgroundColor: color.surface,
      }}
    >
      <Text variant="callout" tone="muted">
        {old}
      </Text>
      {/* The arrow, the reading direction's own, goes with the new time when the two do not fit one line. */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: tokens.space['stack-block'],
          maxWidth: '100%',
        }}
      >
        <Icon name="arrow-right" size="sm" tone="muted" />
        <View style={{ flexShrink: 1 }}>
          <Text variant="callout" weight="bold" tone="success">
            {next}
          </Text>
        </View>
      </View>
    </View>
  );
}
