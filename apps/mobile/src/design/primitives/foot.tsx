// T257, T258 (FR-218): the foot of a screen. The tab bar floats over the pages, so a page ends its
// scroll above it; a pinned action lies over the end of the scroll, which fades into the page.
import { createContext, type ReactNode, useContext } from 'react';
import { View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { Defs, LinearGradient, Rect, Stop, Svg } from 'react-native-svg';

import { useTheme } from '../theme';
import { layout, space } from './style';

/** The height of the phone's own bars; 0 where nothing measures them (a spec with no provider). */
export function useInsets(): { readonly top: number; readonly bottom: number } {
  const insets: { readonly top: number; readonly bottom: number } | null =
    useContext(SafeAreaInsetsContext);
  return { top: insets?.top ?? 0, bottom: insets?.bottom ?? 0 };
}

/**
 * How far something that floats stands from the screen's bottom edge: `least`, or just above the
 * phone's own bar (the gesture line or the three buttons) where that is taller. For what is drawn to
 * the edge itself, the tab bar and a sheet; a route's own frame already keeps the phone's bar clear.
 */
export function useFloor(least: number): number {
  const { bottom } = useInsets();
  return Math.max(least, bottom === 0 ? 0 : bottom + space['1']);
}

/** The height the tab bar takes from the page's bottom edge; 0 on a screen with no tab bar over it. */
export const TabFoot = createContext(0);

/** The room a scroll leaves at its end: past the tab bar where there is one, else `otherwise`. */
export function useScrollEnd(otherwise: number): number {
  const foot = useContext(TabFoot);
  return foot === 0 ? otherwise : foot + space['5'];
}

/** The end of a scroll that a pinned action lies over. */
export const UNDER_FOOT = layout.fade + space['4'];

/** What is pinned at a screen's foot: the end of the scroll fades into the page above it. */
export function Foot({
  row = false,
  children,
}: {
  readonly row?: boolean;
  readonly children: ReactNode;
}) {
  const { color } = useTheme();
  return (
    <View pointerEvents="box-none" style={{ flexShrink: 0, marginTop: -layout.fade }}>
      <View pointerEvents="none" style={{ height: layout.fade }}>
        <Svg width="100%" height={layout.fade}>
          <Defs>
            <LinearGradient id="foot" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={color.bg} stopOpacity={0} />
              <Stop offset="1" stopColor={color.bg} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height={layout.fade} fill="url(#foot)" />
        </Svg>
      </View>
      <View
        style={{
          flexDirection: row ? 'row' : 'column',
          alignItems: row ? 'center' : 'stretch',
          gap: space['2'],
          paddingHorizontal: layout.gutter,
          paddingBottom: layout['inset-bottom'],
          backgroundColor: color.bg,
        }}
      >
        {children}
      </View>
    </View>
  );
}
