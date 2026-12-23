// 002:T235 (frames «اختيار الموعد», «اختيار الموعد بيومين في الأسبوع»; the mock-up's `.dtl`,
// app.js:361, tpl.html:163): the strip of day tiles of the booking sheet. Each tile: the day's name,
// its date, one dot per time it offers; the chosen ones filled green and lifted; a day with no time
// disabled. A row that scrolls sideways when the screen is narrow. No motion: the lift is a place,
// not an animation, so reduce-motion has nothing to stop.
// T283 (the owner, on the tiles beside the design's): the name bold, the date on the design's own line,
// the dots drawn rather than typed, so they stand full, each part at the height the frame gives it,
// the tile's corner 18 and its green shadow whole; the date follows the phone's text size.
import { Pressable, ScrollView, View } from 'react-native';

import { useTheme } from '../theme';
import { border, opacity, pressed, radius, shadow, size, space, textCap } from './style';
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
/** The line the day's name stands on, 18: the frame's 11 by 1.7. */
const NAME_LINE = space['4'] + space.half;
/** Many dots go to a second line, never widening the tile. */
const DOTS_WIDTH = TILE_WIDTH - space['4'];
/** What the chosen tile's shadow needs around the strip (`.dtl`'s padding), given back outside it. */
const SHADOW_SIDE = space['stack-block'];

export function DayTiles({ days, accessibilityLabel }: DayTilesProps) {
  const { color } = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, marginHorizontal: -SHADOW_SIDE, marginBottom: -space['3'] }}
    >
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={accessibilityLabel}
        // Room for the chosen tile's lift above and its shadow below and beside (`.dtl`'s padding).
        style={{
          flexDirection: 'row',
          gap: space['2'],
          paddingTop: space['2'],
          paddingBottom: space['5'],
          paddingHorizontal: SHADOW_SIDE,
        }}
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
                  gap: border.hairline,
                  borderRadius: radius.tile,
                  backgroundColor: tile.selected ? color.primary : color['surface-strong'],
                },
                tile.selected
                  ? { transform: [{ translateY: -space['1'] }], boxShadow: shadow('chosen', color) }
                  : null,
                tile.disabled === true ? { opacity: opacity.disabled } : null,
                down ? pressed : null,
              ]}
            >
              <Words
                variant="micro"
                weight="bold"
                color={ink}
                numberOfLines={1}
                style={{ lineHeight: NAME_LINE }}
              >
                {tile.day}
              </Words>
              <Words
                variant="title-1"
                weight="bold"
                cap={textCap.title}
                color={ink}
                style={{ lineHeight: space['6'] }}
              >
                {tile.date}
              </Words>
              {/* One dot a time; the empty line keeps the date where it stands on every tile. */}
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                  alignItems: 'center',
                  // A row that may wrap keeps its one line at the top unless told.
                  alignContent: 'center',
                  gap: border.hairline + space.half,
                  minHeight: space['stack-block'],
                  maxWidth: DOTS_WIDTH,
                }}
              >
                {Array.from({ length: tile.dots }, (_, index) => (
                  <View
                    key={index}
                    testID="day-tile-dot"
                    style={{
                      width: size['time-dot'],
                      height: size['time-dot'],
                      borderRadius: radius.full,
                      backgroundColor: color[tile.selected ? 'on-primary' : 'primary'],
                    }}
                  />
                ))}
              </View>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}
