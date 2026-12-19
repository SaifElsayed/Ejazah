// 002:T238 (diff B #43, #44, #47, #48; D #42, #43): the old ← new strip the change-time sheets draw
// (`swp`, app.js:337): the old time muted, the arrow forward in the reading direction, the new one
// bold in green, on one rounded pill. Draws only.
import { View } from 'react-native';

import { Icon, Text } from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';

export function TimeSwap({ old, next }: { readonly old: string; readonly next: string }) {
  const { color } = useTheme();
  return (
    <View
      testID="time-swap"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'center',
        gap: tokens.space['2'],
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
      {/* Forward is the reading direction's: `chevron-right` mirrors right-to-left (no `arrow-right` glyph). */}
      <Icon name="chevron-right" size="sm" />
      <Text variant="callout" weight="bold" tone="primary">
        {next}
      </Text>
    </View>
  );
}
