// 002:T235 (frames «اختيار الموعد», «اختيار الموعد بيومين في الأسبوع»; the mock-up's `.dtl`,
// app.js:361, tpl.html:163): the strip of day tiles of the booking sheet. Each tile: the day's name,
// its date, one dot per time it offers; the chosen ones filled green and lifted; a day with no time
// disabled. A row that scrolls sideways when the screen is narrow. No motion: the lift is a place,
// not an animation, so reduce-motion has nothing to stop.
import { Pressable, ScrollView, View } from 'react-native';

import { useTheme } from '../theme';
import { opacity, pressed, radius, shadow, space, textCap } from './style';
import { Words } from './Text';
import type { Accessible, Press } from './types';

export interface DayTilesProps extends Required<Accessible> {
  readonly days: readonly {
    readonly key: string;
    /** The day's name: «السبت». */
    readonly day: string;
    /** The day of the month, formatted: «12». */
    readonly date: string;
    /** How many times the day offers, one dot each. */
    readonly dots: number;
    readonly selected: boolean;
    readonly disabled?: boolean;
    readonly onPress: Press;
  }[];
}

/** The tile's width, the frame's 56: a 48 step and an 8 one. */
const TILE_WIDTH = space['12'] + space['2'];
/** The frame's 74: a 64 step and a 10 one. */
const TILE_HEIGHT = space['16'] + space['stack-block'];

export function DayTiles({ days, accessibilityLabel }: DayTilesProps) {
  const { color } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={accessibilityLabel}
        // Room above for the chosen tile's lift and its shadow (`.dtl`'s padding).
        style={{ flexDirection: 'row', gap: space['2'], paddingVertical: space['2'] }}
      >
        {days.map((tile) => {
          const ink = tile.selected ? 'on-primary' : 'text';
          return (
            <Pressable
              key={tile.key}
              accessibilityRole="button"
              accessibilityLabel={`${tile.day} ${tile.date}`}
              accessibilityState={{ selected: tile.selected, disabled: tile.disabled === true }}
              disabled={tile.disabled === true}
              onPress={tile.onPress}
              cssInterop={false}
              style={({ pressed: down }) => [
                {
                  // T259: a day's name longer than the tile widens it, never cut.
                  minWidth: TILE_WIDTH,
                  minHeight: TILE_HEIGHT,
                  paddingHorizontal: space['2'],
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingVertical: space['1'],
                  borderRadius: radius.xl,
                  backgroundColor: tile.selected ? color.primary : color['surface-strong'],
                },
                tile.selected
                  ? { transform: [{ translateY: -space['1'] }], boxShadow: shadow('sm', color) }
                  : null,
                tile.disabled === true ? { opacity: opacity.disabled } : null,
                down ? pressed : null,
              ]}
            >
              <Words variant="micro" weight="medium" color={ink} numberOfLines={1}>
                {tile.day}
              </Words>
              <Words variant="title-1" weight="bold" cap={textCap.fixed} color={ink}>
                {tile.date}
              </Words>
              {/* One dot a time; an empty line keeps every tile the same height. */}
              <Words variant="caption" color={tile.selected ? 'on-primary' : 'primary'}>
                {tile.dots > 0 ? '•'.repeat(tile.dots) : ' '}
              </Words>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}
