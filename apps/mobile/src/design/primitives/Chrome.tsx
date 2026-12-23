import { router } from 'expo-router';
import {
  type ComponentType,
  type ReactNode,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type LayoutChangeEvent,
  Pressable,
  useWindowDimensions,
  View,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
  State,
} from 'react-native-gesture-handler';
import Reanimated, {
  type SharedValue,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { useT } from '../../i18n';
import { useDirection } from '../../lib/direction';
import { useFormatters } from '../../lib/formatters';
import { useTheme } from '../theme';
import type { ColorScheme, ColorToken } from '../tokens';
import { PressableIcon, ROUND_REACH, TextLink } from './Button';
import { Avatar } from './Containers';
import { Foot, TabFoot, useFloor } from './foot';
import { InputGroup } from './Forms';
import { Glyph } from './Icon';
import { Steps } from './Progress';
import { Chip } from './Selection';
import { MarkGlyph } from './glyphs';
import { border, duration, layout, pressed, radius, shadow, size, space, textCap } from './style';
import {
  activeTab,
  type Capsule,
  DRAG_FROM,
  HOME,
  nearestTab,
  NONE,
  pageShift,
  PILL_INSET,
  pillCentre,
  pillLeft,
} from './tab-drag';
import {
  carryTo,
  grab,
  pagesNow,
  restAt,
  type TabMotion,
  turnTo,
  useTabMotion,
} from './tab-motion';
import { Words } from './Text';
import type { Content, IconSpec, Press } from './types';

/**
 * AppHeader: the root of every tab. The title at the start, actions at the end; no divider until
 * the body scrolls. Design: `.app-header`. 002:T232: `Brand` (the green square with «إ») is
 * retired; the welcome draws the logo (`Logo`).
 */
export interface AppHeaderProps {
  readonly title?: string;
  readonly subtitle?: string;
  readonly actions?: Content;
}

/**
 * NavHeader: a pushed screen: back (or close), the title, one optional trailing action, optional
 * steps under the bar. Design: `.nav-header`, `.back-btn`.
 */
export interface NavHeaderProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly back: { readonly kind: 'back' | 'close'; readonly onPress: Press };
  readonly trailing?: Content;
  readonly steps?: { readonly steps: readonly string[]; readonly current: number };
}

/** PageIntro: the large title and lede of a flow step (auth, onboarding). Design: `.page-intro`. */
export interface PageIntroProps {
  readonly title: string;
  readonly lede?: string;
  /** T260: the lede is a small line close under the title: today's date on a home. */
  readonly small?: boolean;
}

/**
 * ActionBar: actions pinned above a body that scrolls, ending above the home indicator. A screen
 * whose content fits ends its body with the actions instead. Design: `.action-bar`,
 * `.action-bar--row`, `.action-bar__note`.
 */
export interface ActionBarProps {
  readonly layout?: 'column' | 'row';
  readonly note?: string;
  readonly children: Content;
}

/**
 * TabBar: one per role, the same component. T198, T199 (ADR 0030 D1): home is the logo's mark in a
 * circle, grey when away and on its green circle at home; the other tabs float beside it in a
 * rounded capsule, one drawing each, a grey outline when inactive and the same drawing filled
 * green when active. A tab is named for the screen reader; the bar shows no words. Design:
 * `.tabbar--split`, `.tabbar__home`, `.tabbar__pill` in docs/design/redesign/tpl.html.
 */
export interface TabBarProps {
  readonly home: { readonly route: string; readonly label: string };
  readonly items: readonly {
    readonly route: string;
    readonly label: string;
    readonly icon: IconSpec;
  }[];
  /**
   * The open route, as the tab navigator's own state names it: a screen pushed over the tabs
   * leaves it as it was (PR #173 r1 Major 1).
   */
  readonly activeRoute: string;
}

/**
 * TabPager: R2 T213 (FR-207): the tab roots side by side in the icons' order, home first, under
 * the role's TabBar. The open one is shown; each other page sits a screen away on its own side and
 * is hidden from the screen reader and the finger. Home is no page while a tab is open. At launch
 * only the open root is drawn; the others follow by themselves, one at a time, once it has settled
 * (T271), and a root once drawn stays. A finger that comes down before that has its own tab's root
 * drawn first and the rest at once after it. The bar floats over the pages, so a page ends its
 * scroll above it (`TabFoot`, T258). Design: `.pgr` in the mock-up's pill block.
 */
export interface TabPagerProps extends TabBarProps {
  /** Each tab root by its route, home's included. */
  readonly pages: Readonly<Record<string, () => Content>>;
  /** Called once for each root about to be drawn before it is opened: the layout loads it. */
  readonly onDraw: (route: string) => void;
  /** Whether the tabs are the screen in front: under a pushed screen nothing is drawn ahead. */
  readonly inFront: boolean;
  /**
   * What was read ahead may be old by now: called on the first touch on the bar, and as each root
   * opens for the first time, whatever opened it (a page's own button too).
   */
  readonly onMayBeOld: () => void;
}

/**
 * SearchRow: the search field with the filter trigger beside it; the trigger shows the count of
 * applied filters. Applied filters are removable chips under it (FilterChips). Design:
 * `.search-row`, `.filter-trigger`, `.filter-trigger--active`, `.filter-trigger__count`, `.filter-chips`.
 */
export interface SearchRowProps {
  readonly value: string;
  readonly onChangeText: (value: string) => void;
  readonly placeholder: string;
  readonly filters?: { readonly count: number; readonly onPress: Press };
}

export interface FilterChipsProps {
  readonly chips: readonly {
    readonly key: string;
    readonly content: Content;
    readonly onRemove: Press;
  }[];
  readonly onClearAll: Press;
}

// ---------------------------------------------------------------------------------------------
// T032: the implementations; T014: FilterChips, for the booking phase's screens. The top and bottom
// insets of the device are the screen's (a safe area view at the route), so the headers start at
// the bar and the bottom bars reserve the home indicator's token.

export function AppHeader({ title, subtitle, actions }: AppHeaderProps) {
  return (
    <View
      style={{
        flexShrink: 0,
        minHeight: layout.header,
        paddingHorizontal: layout.gutter,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: space['3'],
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        {title === undefined ? null : (
          <View accessible accessibilityRole="header" accessibilityLabel={title}>
            <Words variant="title-1" color="text" numberOfLines={1}>
              {title}
            </Words>
          </View>
        )}
        {subtitle === undefined ? null : (
          <Words variant="caption" color="text-muted" numberOfLines={1}>
            {subtitle}
          </Words>
        )}
      </View>
      {actions === undefined ? null : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space['2'] }}>
          {actions}
        </View>
      )}
    </View>
  );
}

export function NavHeader({ title, subtitle, back, trailing, steps }: NavHeaderProps) {
  return (
    <View
      style={{
        flexShrink: 0,
        paddingHorizontal: layout.gutter,
        paddingBottom: space['2'],
        gap: space['3'],
      }}
    >
      <View
        style={{
          minHeight: layout.header,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space['3'],
        }}
      >
        <BackArrow back={back} />
        <View accessible accessibilityRole="header" style={{ flex: 1, minWidth: 0 }}>
          <Words variant="title-3" color="text" numberOfLines={2}>
            {title}
          </Words>
          {subtitle === undefined ? null : (
            <Words variant="caption" color="text-muted" numberOfLines={2}>
              {subtitle}
            </Words>
          )}
        </View>
        {trailing === undefined ? null : (
          <View
            style={{
              marginStart: 'auto',
              // T260: the title keeps the most of the bar; a long link beside it wraps.
              maxWidth: '36%',
              flexDirection: 'row',
              alignItems: 'center',
              gap: space['2'],
            }}
          >
            {trailing}
          </View>
        )}
      </View>
      {steps === undefined ? null : <Steps steps={steps.steps} current={steps.current} />}
    </View>
  );
}

export function PageIntro({ title, lede, small = false }: PageIntroProps) {
  return (
    <View style={{ gap: small ? space.half : space['2'] }}>
      <View accessible accessibilityRole="header">
        <Words variant="title-1" color="text">
          {title}
        </Words>
      </View>
      {lede === undefined ? null : (
        <Words variant={small ? 'caption' : 'body'} color="text-muted">
          {lede}
        </Words>
      )}
    </View>
  );
}

export function ActionBar({ layout: arrangement = 'column', note, children }: ActionBarProps) {
  return (
    <Foot row={arrangement === 'row'}>
      {children}
      {note === undefined ? null : (
        <Words variant="caption" color="text-muted" align="center">
          {note}
        </Words>
      )}
    </Foot>
  );
}

/** One tab. R2 T213 (FR-207): no tap highlight; the pill's own move is the answer to a touch. */
function Tab({
  label,
  active,
  style,
  onLayout,
  onTouch,
  onPress,
  children,
}: {
  readonly label: string;
  readonly active: boolean;
  readonly style: ViewStyle;
  readonly onLayout?: (event: LayoutChangeEvent) => void;
  readonly onTouch?: () => void;
  readonly onPress: () => void;
  readonly children: Content;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      onLayout={onLayout}
      onTouchStart={onTouch}
      style={style}
    >
      {children}
    </Pressable>
  );
}

const FILL = { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 } as const;

// R2 T213: Gesture Handler's declarations name React's types from their own folder, where pnpm's
// strict layout puts no `@types/react`, so this one loses its children's type; it is the component it
// is, typed with the props it takes.
const GestureRoot = GestureHandlerRootView as unknown as ComponentType<
  ViewProps & { readonly children: ReactNode }
>;
/** R2 T213 (FR-207; the design note 50ب11): the pill's fill (the mock-up's `--track`) and its edge. */
function pillColours(scheme: ColorScheme): {
  readonly fill: ColorToken;
  readonly edge: ColorToken;
} {
  return scheme === 'light'
    ? { fill: 'surface-strong', edge: 'border-strong' }
    : { fill: 'border-strong', edge: 'border-code' };
}

/**
 * R2 T213 (FR-207): a slot's two looks, one over the other: when `lit` comes to `slot` the lit one
 * fades in as the other fades out (0.2 s). T270: the screen's own thread fades them, so a pressed icon
 * lights as the pill leaves for it, also while the app is busy with the pages.
 */
function Looks({
  lit,
  slot,
  off,
  on,
}: {
  readonly lit: SharedValue<number>;
  readonly slot: number;
  readonly off: Content;
  readonly on: Content;
}) {
  const offStyle = useAnimatedStyle(
    () => ({ opacity: withTiming(lit.value === slot ? 0 : 1, { duration: duration.base }) }),
    [lit, slot],
  );
  const onStyle = useAnimatedStyle(
    () => ({ opacity: withTiming(lit.value === slot ? 1 : 0, { duration: duration.base }) }),
    [lit, slot],
  );
  return (
    <View>
      <Reanimated.View style={offStyle}>{off}</Reanimated.View>
      <Reanimated.View style={[FILL, onStyle]}>{on}</Reanimated.View>
    </View>
  );
}

interface Measured {
  readonly x: number;
  readonly width: number;
}

/** The capsule as the drag arithmetic reads it, once it and every tab in it are laid out. */
function capsuleOf(width: number, tabs: readonly (Measured | undefined)[], count: number) {
  const measured = tabs.filter((tab): tab is Measured => tab !== undefined);
  if (width === 0 || measured.length !== count || count === 0) return null;
  const capsule: Capsule = {
    width,
    tabWidth: measured[0]?.width ?? 0,
    centres: measured.map((tab) => tab.x + tab.width / 2),
  };
  return capsule;
}

/** R2 T213 (FR-207): what the pill, the icons and the pages share. */
interface Drag {
  /** As measured. */
  readonly capsule: Capsule | null;
  /** The pill is drawn once the values are at rest on the measured capsule. */
  readonly ready: boolean;
  readonly onCapsuleLayout: (event: LayoutChangeEvent) => void;
  readonly onTabLayout: (index: number) => (event: LayoutChangeEvent) => void;
  readonly motion: TabMotion;
  /** Opens `slot` by `navigate`, unless it is the one open or on its way to it. */
  readonly ask: (slot: number, navigate: () => void) => void;
  /** The slot open, or the one the app is on its way to. */
  readonly current: () => number;
}

/** How long an opening the bar asked for is waited for, while the app draws the page. */
const ASKED_MS = 2000;

/** `open` is the open slot: a tab's index, or `HOME` on home and on a route that is no tab. */
function useDrag(count: number, open: number): Drag {
  const [width, setWidth] = useState(0);
  const [tabs, setTabs] = useState<readonly (Measured | undefined)[]>([]);
  const [ready, setReady] = useState(false);
  const capsule = useMemo(() => capsuleOf(width, tabs, count), [width, tabs, count]);
  const reduced = useReducedMotion();
  const motion = useTabMotion(open);
  const placedOn = useRef<Capsule | null>(null);
  const openNow = useRef(open);
  // What the bar asked the app to open and is not open yet, in order.
  const asked = useRef({ slots: [] as readonly number[], at: 0 });
  const waited = useCallback(
    () => (performance.now() - asked.current.at < ASKED_MS ? asked.current.slots : []),
    [],
  );
  const current = useCallback(() => waited().at(-1) ?? openNow.current, [waited]);
  const ask = useCallback(
    (slot: number, navigate: () => void) => {
      if (slot === openNow.current && waited().length === 0) return;
      asked.current = { slots: [...waited(), slot], at: performance.now() };
      navigate();
    },
    [waited],
  );
  // T270: a newly measured capsule takes the open tab with no motion; after that an opening from
  // elsewhere moves the bar to it. One the bar asked for finds it there, or already on its way to a
  // later press, which it must not call back.
  useEffect(() => {
    const own = waited().indexOf(open);
    if (openNow.current !== open) {
      asked.current = { ...asked.current, slots: own < 0 ? [] : waited().slice(own + 1) };
    }
    openNow.current = open;
    if (capsule === null) {
      motion.at.value = open;
      return;
    }
    if (placedOn.current !== capsule) {
      placedOn.current = capsule;
      restAt(motion, capsule, open);
      setReady(true);
      return;
    }
    if (own < 0) scheduleOnUI(turnTo, motion, capsule, reduced, open);
  }, [capsule, open, reduced, motion, waited]);
  return {
    capsule,
    ready,
    onCapsuleLayout: (event) => setWidth(event.nativeEvent.layout.width),
    onTabLayout: (index) => (event) => {
      const { x, width: tabWidth } = event.nativeEvent.layout;
      setTabs((now) => {
        const next = [...now];
        next[index] = { x, width: tabWidth };
        return next;
      });
    },
    motion,
    ask,
    current,
  };
}

/** The tab bar: home's circle, then the capsule of the other tabs; a press navigates. */
export function TabBar(props: TabBarProps) {
  const open = props.items.findIndex((item) => item.route === props.activeRoute);
  const drag = useDrag(props.items.length, open);
  return <Bar {...props} floor={useFloor(layout['inset-bottom'])} drag={drag} />;
}

/**
 * The bar itself. R2 T213 (FR-207): the pill sits under the open tab inside the capsule, in the
 * capsule's own frame (laid out left to right, the frame of the drag), hidden on home and on a
 * route that is no tab. T270: a press moves it to its tab in 0.3 s, and only that tab's icon lights;
 * a finger that drags takes it along, stretched past either end, the icon it is on lit; on release
 * the nearest tab opens. The cut lines of a lit icon are in the pill's colour. A light line runs
 * round the capsule and the home circle.
 */
function Bar({
  home,
  items,
  activeRoute,
  drag,
  floor,
  onTouch,
}: TabBarProps & {
  readonly drag: Drag;
  /** How far the bar stands from the screen's bottom edge (`useFloor`). */
  readonly floor: number;
  /** A finger came down on the tab of `route`. */
  readonly onTouch?: (route: string) => void;
}) {
  const { scheme, color } = useTheme();
  const reduced = useReducedMotion();
  const capsuleSize = layout['tabbar-capsule'];
  const floating: ViewStyle = {
    height: capsuleSize,
    borderRadius: radius.full,
    backgroundColor: color['surface-raised'],
    boxShadow: shadow('bar', color),
  };
  const open = items.findIndex((item) => item.route === activeRoute);
  const pill = pillColours(scheme);
  const { capsule, motion, ask, current } = drag;
  // Where the finger came down.
  const touch = useSharedValue(0);
  // The slot with the active look: the tab pressed or open, home's circle, or the one under a drag.
  const lit = useDerivedValue(() => {
    if (capsule === null || !motion.held.value) return motion.at.value;
    const under = activeTab(capsule.centres, pillCentre(capsule, motion.goal.value));
    return under < 0 ? NONE : under;
  });
  const go = useCallback(
    (slot: number) => {
      const item = slot === HOME ? home : items[slot];
      if (item !== undefined) ask(slot, () => router.navigate(item.route as never));
    },
    [home, items, ask],
  );
  // A drag the system took away: back to the page that is open.
  const goBack = useCallback(() => {
    if (capsule !== null) scheduleOnUI(carryTo, motion, capsule, reduced, current());
  }, [capsule, motion, reduced, current]);
  // A press on home, or a screen reader's on a tab. Every opening is asked for when its pages have
  // turned, so the last press is the last one asked for, however busy the app was in between.
  const press = (slot: number) => {
    if (capsule === null) {
      go(slot);
      return;
    }
    const done = () => {
      'worklet';
      scheduleOnRN(go, slot);
    };
    scheduleOnUI(turnTo, motion, capsule, reduced, slot, done);
  };
  // A finger's touch on the capsule is the gesture's, which opens the tab when the pages have turned.
  const finger = useRef(false);
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .withTestId('tab-drag')
        // T270: less than this is a finger's own tremble in a press. (Activating on the touch itself
        // never held on Android: the finger's down reaches `onTouchesDown` before the gesture begins.)
        .minDistance(DRAG_FROM)
        .onBegin((event) => {
          touch.value = event.x;
        })
        .onStart((event) => {
          if (capsule !== null) grab(motion, reduced, event.x);
        })
        .onUpdate((event) => {
          if (capsule !== null) motion.goal.value = event.x;
        })
        .onFinalize((event, success) => {
          if (capsule === null) return;
          const dragged = motion.held.value;
          // A finger that lifts before it drags ends the gesture unstarted: a press. Taken away by
          // the system, it opens nothing.
          if (!success && event.state !== State.FAILED) {
            if (dragged) scheduleOnRN(goBack);
            return;
          }
          const place = pillCentre(capsule, dragged ? motion.goal.value : touch.value);
          const target = nearestTab(capsule.centres, place);
          const done = () => {
            'worklet';
            scheduleOnRN(go, target);
          };
          if (dragged) carryTo(motion, capsule, reduced, target, done);
          else turnTo(motion, capsule, reduced, target, done);
        }),
    [capsule, reduced, go, goBack, motion, touch],
  );
  const pillStyle = useAnimatedStyle(
    () => ({
      opacity: motion.shown.value,
      transform: [
        {
          translateX:
            capsule === null ? 0 : pillLeft(capsule, motion.goal.value + motion.lag.value),
        },
      ],
    }),
    [capsule, motion],
  );
  const circle = (on: boolean) => (
    <View
      style={{
        width: capsuleSize,
        height: capsuleSize,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.full,
        borderWidth: border.hairline,
        borderColor: color[on ? 'border-bar-lit' : 'border-bar'],
        backgroundColor: on ? color.active : 'transparent',
      }}
    >
      <MarkGlyph
        knockout={false}
        size={capsuleSize}
        color={on ? (scheme === 'light' ? 'on-primary' : 'bg') : 'text-muted'}
      />
    </View>
  );
  return (
    <GestureRoot
      accessibilityRole="tablist"
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        start: 0,
        end: 0,
        bottom: floor,
        flexDirection: 'row',
        gap: layout['tabbar-gap'],
        paddingHorizontal: layout.gutter,
      }}
    >
      <Tab
        label={home.label}
        active={home.route === activeRoute}
        onTouch={() => onTouch?.(home.route)}
        onPress={() => press(HOME)}
        style={{
          ...floating,
          width: capsuleSize,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Looks lit={lit} slot={HOME} off={circle(false)} on={circle(true)} />
      </Tab>
      <GestureDetector gesture={pan}>
        <View
          onLayout={drag.onCapsuleLayout}
          onTouchStart={() => {
            finger.current = true;
          }}
          onTouchEnd={() => {
            finger.current = false;
          }}
          onTouchCancel={() => {
            finger.current = false;
          }}
          style={{
            ...floating,
            flex: 1,
            flexDirection: 'row',
            padding: space['1'],
            overflow: 'hidden',
          }}
        >
          {capsule === null || !drag.ready ? null : (
            <View pointerEvents="none" style={{ ...FILL, direction: 'ltr' }}>
              <Reanimated.View
                style={[
                  {
                    position: 'absolute',
                    top: PILL_INSET,
                    bottom: PILL_INSET,
                    start: 0,
                    width: capsule.tabWidth,
                    borderRadius: radius.full,
                    borderWidth: border.hairline,
                    borderColor: color[pill.edge],
                    backgroundColor: color[pill.fill],
                  },
                  pillStyle,
                ]}
              />
            </View>
          )}
          {items.map((item, index) => {
            const icon = (on: boolean) => (
              <Glyph
                {...item.icon}
                size="bar"
                fill={on ? 'filled' : 'none'}
                color={on ? 'active' : 'text-muted'}
                knock={on ? pill.fill : 'surface-raised'}
              />
            );
            return (
              <Tab
                key={item.route}
                label={item.label}
                active={index === open}
                onPress={() => {
                  if (!finger.current || capsule === null) press(index);
                }}
                onTouch={() => onTouch?.(item.route)}
                onLayout={drag.onTabLayout(index)}
                style={{
                  flex: 1,
                  minHeight: size.touch,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Looks lit={lit} slot={index} off={icon(false)} on={icon(true)} />
              </Tab>
            );
          })}
          {/* Over the tabs, not the capsule's own border, which would move the pill's frame. */}
          <View
            pointerEvents="none"
            style={{
              ...FILL,
              borderRadius: radius.full,
              borderWidth: border.hairline,
              borderColor: color['border-bar'],
            }}
          />
        </View>
      </GestureDetector>
    </GestureRoot>
  );
}

/**
 * One page of the pager, where `pageShift` puts it (FR-207); before the capsule is measured, the open
 * page in its place and the others `fallback` away. `slot` is its tab's index, or `HOME`.
 */
function Page({
  drag,
  slot,
  fallback,
  shown,
  children,
}: {
  readonly drag: Drag;
  readonly slot: number;
  readonly fallback: number;
  readonly shown: boolean;
  readonly children: Content;
}) {
  const screen = useWindowDimensions().width;
  const { capsule, ready, motion } = drag;
  const style = useAnimatedStyle(() => {
    if (capsule === null || !ready) {
      return { opacity: fallback === 0 ? 1 : 0, transform: [{ translateX: fallback }] };
    }
    const shift = pageShift(capsule.centres, slot, pagesNow(motion, capsule));
    return {
      opacity: shift === null ? 0 : 1,
      transform: [{ translateX: (shift ?? 1) * screen }],
    };
  }, [capsule, ready, motion, slot, fallback, screen]);
  return (
    <Reanimated.View
      pointerEvents={shown ? 'auto' : 'none'}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
      style={[FILL, style]}
    >
      {children}
    </Reanimated.View>
  );
}

/** T271: how long the open root has to itself after it is drawn, before the others are drawn ahead. */
const AHEAD_AFTER_MS = 1000;
/** The pause between two roots drawn ahead, in which a press or a scroll gets its turn. */
const AHEAD_EACH_MS = 150;

export function TabPager({ pages, onDraw, inFront, onMayBeOld, ...bar }: TabPagerProps) {
  const { color } = useTheme();
  const { isRTL } = useDirection();
  const screen = useWindowDimensions().width;
  const [touched, setTouched] = useState(false);
  const [drawn, setDrawn] = useState<readonly string[]>([bar.activeRoute]);
  // A root once drawn stays drawn: the open route joins the list as it opens.
  if (!drawn.includes(bar.activeRoute)) setDrawn([...drawn, bar.activeRoute]);
  const order = [bar.home.route, ...bar.items.map((item) => item.route)];
  const draw = (route: string) => {
    onDraw(route);
    setDrawn((now) => (now.includes(route) ? now : [...now, route]));
  };
  // Drawn as a transition, which gives way to a press.
  const drawAhead = useEffectEvent((route: string) => startTransition(() => draw(route)));
  const ahead = inFront ? order.find((route) => !drawn.includes(route)) : undefined;
  const wait = touched ? 0 : drawn.length === 1 ? AHEAD_AFTER_MS : AHEAD_EACH_MS;
  useEffect(() => {
    if (ahead === undefined) return undefined;
    const timer = setTimeout(() => drawAhead(ahead), wait);
    return () => clearTimeout(timer);
  }, [ahead, wait]);
  const opened = useRef(new Set([bar.activeRoute]));
  const openedNow = useEffectEvent((route: string) => {
    if (opened.current.has(route)) return;
    opened.current.add(route);
    onMayBeOld();
  });
  useEffect(() => openedNow(bar.activeRoute), [bar.activeRoute]);
  const open = order.indexOf(bar.activeRoute);
  const drag = useDrag(bar.items.length, Math.max(open - 1, HOME));
  const floor = useFloor(layout['inset-bottom']);
  // Before the capsule is measured, each page is whole screens away; right to left, the next
  // tab's page is to the left.
  const side = isRTL ? -1 : 1;
  return (
    <TabFoot.Provider value={floor + layout['tabbar-capsule']}>
      <View style={{ flex: 1, overflow: 'hidden', backgroundColor: color.bg }}>
        {order.map((route, index) => {
          if (!drawn.includes(route)) return null;
          return (
            <Page
              key={route}
              drag={drag}
              slot={index - 1}
              fallback={(index - open) * screen * side}
              shown={index === open}
            >
              {pages[route]?.()}
            </Page>
          );
        })}
      </View>
      <Bar
        {...bar}
        drag={drag}
        floor={floor}
        onTouch={(route) => {
          if (!drawn.includes(route)) draw(route);
          if (touched) return;
          setTouched(true);
          onMayBeOld();
        }}
      />
    </TabFoot.Provider>
  );
}

export function SearchRow({ value, onChangeText, placeholder, filters }: SearchRowProps) {
  const { color } = useTheme();
  const t = useT();
  const format = useFormatters();
  const applied = filters !== undefined && filters.count > 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space['2'] }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <InputGroup
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          leadingIcon={{ name: 'search' }}
          size="md"
          surface
        />
      </View>
      {filters === undefined ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            applied
              ? t('common.a11y.filtersActive', { count: filters.count })
              : t('common.a11y.filters')
          }
          onPress={filters.onPress}
          hitSlop={ROUND_REACH}
          cssInterop={false}
          style={({ pressed: down }) => [
            {
              width: size['control-md'],
              height: size['control-md'],
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: radius.full,
              backgroundColor: color[applied ? 'primary-subtle' : 'surface-raised'],
              boxShadow: shadow('round', color),
            },
            down ? pressed : null,
          ]}
        >
          <Glyph name="filter" size="button" color={applied ? 'primary-strong' : 'text'} />
          {applied ? (
            <View
              style={{
                position: 'absolute',
                top: -space['1'],
                end: -space['1'],
                minWidth: space['5'],
                height: space['5'],
                paddingHorizontal: space['1'],
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: radius.full,
                backgroundColor: color.primary,
              }}
            >
              <Words variant="micro" weight="bold" color="on-primary" cap={textCap.fixed}>
                {format.number(filters.count)}
              </Words>
            </View>
          ) : null}
        </Pressable>
      )}
    </View>
  );
}

export function FilterChips({ chips, onClearAll }: FilterChipsProps) {
  const t = useT();
  // Nothing applied, nothing to remove or clear.
  if (chips.length === 0) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space['2'] }}>
      {chips.map((chip) =>
        typeof chip.content === 'string' ? (
          <Chip key={chip.key} label={chip.content} selected removable onPress={chip.onRemove} />
        ) : (
          <Chip key={chip.key} content={chip.content} selected removable onPress={chip.onRemove} />
        ),
      )}
      <TextLink label={t('common.action.clearAll')} onPress={onClearAll} />
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// 002:T231: the new look's headers and its floating button.

/** BarHeader: the back arrow and the title in the bar (`nav`, app.js:18). Design: `.nav-header`. */
export interface BarHeaderProps {
  readonly title: string;
  readonly back: { readonly kind: 'back' | 'close'; readonly onPress: Press };
  readonly trailing?: Content;
}

/** PersonHeader: the back arrow, an avatar, the name and a subtitle (the chat's, app.js:53). */
export interface PersonHeaderProps {
  readonly name: string;
  readonly subtitle?: string;
  readonly avatar: { readonly initials: string; readonly imageUri?: string };
  readonly back: { readonly kind: 'back' | 'close'; readonly onPress: Press };
  readonly trailing?: Content;
}

/** StepHeader: «الخطوة n من N» over the labelled segments (`zSt`/`apst`, app.js:150, 272). */
export interface StepHeaderProps {
  readonly steps: readonly string[];
  /** How many steps are reached, 1 to the count. */
  readonly current: number;
}

/** Fab: the floating primary pill with a plus, at the bottom end (`fab`, app.js:84). */
export interface FabProps {
  readonly label: string;
  readonly onPress: Press;
  /** A screen with no tab bar under it keeps the home indicator's inset. */
  readonly inset?: boolean;
}

/** The back (or close) arrow, a round button that floats at the gutter (`.back-btn`). */
function BackArrow({ back }: { readonly back: BarHeaderProps['back'] }) {
  const t = useT();
  return (
    <PressableIcon
      icon={back.kind === 'back' ? { name: 'chevron-left', size: 'lg' } : { name: 'x', size: 'lg' }}
      accessibilityLabel={t(back.kind === 'back' ? 'common.a11y.back' : 'common.a11y.close')}
      variant="surface"
      onPress={back.onPress}
    />
  );
}

/** The bar of the new look's headers: the arrow, what follows it, the trailing action. */
function HeaderBar({
  back,
  trailing,
  children,
}: {
  readonly back: BarHeaderProps['back'];
  readonly trailing?: Content;
  readonly children: Content;
}) {
  return (
    <View
      style={{
        flexShrink: 0,
        // A second line under the name grows the bar; the name never leaves it.
        minHeight: layout.header,
        paddingHorizontal: layout.gutter,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space['3'],
      }}
    >
      <BackArrow back={back} />
      {children}
      {trailing === undefined ? null : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space['2'] }}>
          {trailing}
        </View>
      )}
    </View>
  );
}

export function BarHeader({ title, back, trailing }: BarHeaderProps) {
  return (
    <HeaderBar back={back} trailing={trailing}>
      <View
        accessible
        accessibilityRole="header"
        accessibilityLabel={title}
        style={{ flex: 1, minWidth: 0 }}
      >
        <Words variant="headline" color="text" numberOfLines={1}>
          {title}
        </Words>
      </View>
    </HeaderBar>
  );
}

export function PersonHeader({ name, subtitle, avatar, back, trailing }: PersonHeaderProps) {
  return (
    <HeaderBar back={back} trailing={trailing}>
      <Avatar
        initials={avatar.initials}
        {...(avatar.imageUri === undefined ? {} : { imageUri: avatar.imageUri })}
      />
      <View
        accessible
        accessibilityRole="header"
        accessibilityLabel={name}
        style={{ flex: 1, minWidth: 0 }}
      >
        <Words variant="headline" color="text" numberOfLines={1}>
          {name}
        </Words>
        {subtitle === undefined ? null : (
          <Words variant="caption" color="text-muted" numberOfLines={2}>
            {subtitle}
          </Words>
        )}
      </View>
    </HeaderBar>
  );
}

export function StepHeader({ steps, current }: StepHeaderProps) {
  const { color } = useTheme();
  const t = useT();
  return (
    <View
      style={{
        flexShrink: 0,
        gap: space['2'],
        paddingHorizontal: layout.gutter,
        paddingBottom: space['1'],
      }}
    >
      <Words variant="caption" color="text-muted">
        {t('common.a11y.step', { step: current, total: steps.length })}
      </Words>
      <View style={{ flexDirection: 'row', gap: space['2'] }}>
        {steps.map((label, index) => {
          const reached = index < current;
          return (
            <View key={label} style={{ flex: 1, gap: space['2'] }}>
              <View
                style={{
                  height: size['steps-bar'],
                  borderRadius: radius.xs,
                  backgroundColor: reached ? color.active : color['surface-strong'],
                }}
              />
              <Words
                variant="micro"
                weight="bold"
                color={reached ? 'primary-strong' : 'text-muted'}
                numberOfLines={1}
              >
                {label}
              </Words>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export function Fab({ label, onPress, inset = false }: FabProps) {
  const { color } = useTheme();
  // Over the tab bar where there is one.
  const tabs = useContext(TabFoot);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      cssInterop={false}
      style={({ pressed: down }) => [
        {
          position: 'absolute',
          end: space['4'],
          bottom: tabs > 0 ? tabs + space['3'] : inset ? layout['inset-bottom'] : space['4'],
          zIndex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space['2'],
          height: size.button,
          paddingStart: space['card-inline'],
          paddingEnd: space['4'],
          borderRadius: radius.full,
          backgroundColor: color.primary,
          boxShadow: shadow('float', color),
        },
        down ? pressed : null,
      ]}
    >
      <Glyph name="plus" size="button" color="on-primary" />
      <Words weight="bold" color="on-primary" cap={textCap.button}>
        {label}
      </Words>
    </Pressable>
  );
}
