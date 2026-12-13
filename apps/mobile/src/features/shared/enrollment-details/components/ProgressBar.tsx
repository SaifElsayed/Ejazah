// 003:T140 (SRS DEC-134; FR-392 as amended; the notes item 21): the details' one progress bar
// «{n} من {m}» in place of the counts «القادمة» and «المتبقية», its numbers `progress.ts`'s. The bar is
// drawn from the design tokens the declared `Progress` contract names (`size.progress`, `radius.full`,
// `primary` on `border-strong`); its fill and the rest share the row by n and m − n, so the fill
// starts where the reading does.
import { View } from 'react-native';

import { Text } from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';

export function ProgressBar({ n, m }: { readonly n: number; readonly m: number }) {
  const t = useT();
  const { color } = useTheme();
  const label = t('common.format.progress', { done: n, total: m });
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: m, now: n }}
      style={{ gap: tokens.space['2'] }}
    >
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <View
        style={{
          flexDirection: 'row',
          height: tokens.size.progress,
          borderRadius: tokens.radius.full,
          backgroundColor: color['border-strong'],
          overflow: 'hidden',
        }}
      >
        <View
          testID="progress-fill"
          style={{ flex: n, borderRadius: tokens.radius.full, backgroundColor: color.primary }}
        />
        {m > n ? <View style={{ flex: m - n }} /> : null}
      </View>
    </View>
  );
}
