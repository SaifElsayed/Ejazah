import { router } from 'expo-router';
import {
  type ComponentType,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
  Easing,
  FadeIn,
  FadeOut,
  LayoutAnimationConfig,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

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
  GLIDE_BACK,
  GLIDE_MS,
  gapOf,
  homeCentre,
  nearestTab,
  pageOffset,
  PILL_INSET,
  pillCentre,
  pillLeft,
  settle,
} from './tab-drag';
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
 * only the open root is drawn, so only its reads run; the first touch on the capsule draws every
 * other root, and a root once drawn stays. The bar floats over the pages, so a page ends its scroll
 * above it (`TabFoot`, T258). Design: `.pgr` in the mock-up's pill block.
 */
export interface TabPagerProps extends TabBarProps {
  /** Each tab root by its route, home's included. */
  readonly pages: Readonly<Record<string, () => Content>>;
  /** Called once, on the first touch on the capsule: the layout loads every other tab root. */
  readonly onWarm: () => void;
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

/**
 * One tab: a press goes to its route unless it is the one shown. R2 T213 (FR-207): no tap
 * highlight; the pill under the finger is the answer to a touch. A touch on the capsule is the
 * drag's (it opens the tab on release); the press stays for the screen reader.
 */
function Tab({
  route,
  label,
  active,
  style,
  onLayout,
  onPressed,
  children,
}: {
  readonly route: string;
  readonly label: string;
  readonly active: boolean;
  readonly style: ViewStyle;
  readonly onLayout?: (event: LayoutChangeEvent) => void;
  /** Called before the press goes anywhere. */
  readonly onPressed?: () => void;
  readonly children: Content;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={() => {
        onPressed?.();
        if (!active) router.navigate(route as never);
      }}
      onLayout={onLayout}
      style={style}
    >
      {children}
    </Pressable>
  );
}

/**
 * R2 T213 (FR-207): a look that changes in place, the old one fading out over the new one fading
 * in (0.2 s, the icons' pace); `look` names it, so a new look is a new view.
 */
function Fading({ look, children }: { readonly look: string; readonly children: Content }) {
  return (
    <Reanimated.View
      key={look}
      entering={FadeIn.duration(duration.base)}
      exiting={FadeOut.duration(duration.base)}
    >
      {children}
    </Reanimated.View>
  );
}

const FILL = { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 } as const;

// R2 T213: Gesture Handler's and Reanimated's declarations name React's types from their own
// folders, where pnpm's strict layout puts no `@types/react`, so these two lose their children's
// type; each is the component it is, typed with the props it takes.
const GestureRoot = GestureHandlerRootView as unknown as ComponentType<
  ViewProps & { readonly children: ReactNode }
>;
const SkipEntering = LayoutAnimationConfig as unknown as ComponentType<{
  readonly skipEntering: boolean;
  readonly children: ReactNode;
}>;

/** R2 T213 (FR-207; the design note 50ب11): the pill's fill (the mock-up's `--track`) and its edge. */
function pillColours(scheme: ColorScheme): {
  readonly fill: ColorToken;
  readonly edge: ColorToken;
} {
  return scheme === 'light'
    ? { fill: 'surface-strong', edge: 'border-strong' }
    : { fill: 'border-strong', edge: 'border-code' };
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

/**
 * R2 T213 (FR-207): what the pill, the icons and the pages share. The capsule as measured, and one
 * gesture value, `finger`: the pill's centre before the stretch, in the capsule's frame. At rest
 * it is the open tab's centre, or home's place (one gap beyond the first tab) on home and on a
 * route that is no tab, where the pill is hidden.
 */
interface Drag {
  readonly capsule: Capsule | null;
  /** The pill is drawn once the values are at rest on the measured capsule. */
  readonly ready: boolean;
  readonly onCapsuleLayout: (event: LayoutChangeEvent) => void;
  readonly onTabLayout: (index: number) => (event: LayoutChangeEvent) => void;
  readonly finger: SharedValue<number>;
  /** Where the finger is: the glide's goal, and on release the pill's. */
  readonly touch: SharedValue<number>;
  /** The pill's opacity. */
  readonly shown: SharedValue<number>;
  /** No touch since the last settle: the pages sit at `finger` itself, home's place included. */
  readonly rested: SharedValue<boolean>;
}

function useDrag(count: number, open: number): Drag {
  const [width, setWidth] = useState(0);
  const [tabs, setTabs] = useState<readonly (Measured | undefined)[]>([]);
  const [ready, setReady] = useState(false);
  const capsule = useMemo(() => capsuleOf(width, tabs, count), [width, tabs, count]);
  const finger = useSharedValue(0);
  const touch = useSharedValue(0);
  const shown = useSharedValue(0);
  const rested = useSharedValue(true);
  // The open tab settles the values: after a release opens it, and when it changes otherwise.
  useEffect(() => {
    if (capsule === null) return;
    const place = open < 0 ? homeCentre(capsule.centres) : (capsule.centres[open] ?? 0);
    finger.value = place;
    touch.value = place;
    shown.value = open < 0 ? 0 : 1;
    rested.value = true;
    setReady(true);
  }, [capsule, open, finger, touch, shown, rested]);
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
    finger,
    touch,
    shown,
    rested,
  };
}

/** Where the pages sit: at rest `finger` itself; in a drag, the pill's centre (FR-207). */
function pagerPlace(capsule: Capsule, rested: boolean, finger: number): number {
  'worklet';
  return rested ? finger : pillCentre(capsule, finger);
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
 * route that is no tab. A touch on the capsule glides it to the finger (and on home fades it in
 * while the circle's green fades out); it follows the finger, stretched past either end; on
 * release it glides to the nearest tab, which opens. An icon takes its active look while the pill's
 * centre is within half a gap of it, the cut lines in the pill's colour.
 */
function Bar({
  home,
  items,
  activeRoute,
  drag,
  floor,
  onCapsuleTouch,
}: TabBarProps & {
  readonly drag: Drag;
  /** How far the bar stands from the screen's bottom edge (`useFloor`). */
  readonly floor: number;
  readonly onCapsuleTouch?: () => void;
}) {
  const { scheme, color } = useTheme();
  const reduced = useReducedMotion();
  const capsuleSize = layout['tabbar-capsule'];
  const floating: ViewStyle = {
    height: capsuleSize,
    borderRadius: radius.full,
    backgroundColor: color['surface-raised'],
    boxShadow: shadow('float', color),
  };
  const atHome = home.route === activeRoute;
  const open = items.findIndex((item) => item.route === activeRoute);
  const pill = pillColours(scheme);
  const { capsule, finger, touch, shown, rested } = drag;
  // The icon with the active look, while the pill moves; the open tab's at rest.
  const [lit, setLit] = useState({ route: activeRoute, index: open });
  const litIndex = lit.route === activeRoute ? lit.index : open;
  // The home route a touch on the capsule left: its circle loses its green.
  const [left, setLeft] = useState<string | null>(null);
  const homeLit = atHome && left !== activeRoute;
  // Another tab is open: home has its green again when it next is.
  useEffect(() => {
    if (!atHome) setLeft(null);
  }, [atHome]);
  const go = useCallback(
    (index: number) => {
      const item = items[index];
      if (item !== undefined && index !== open) router.navigate(item.route as never);
    },
    [items, open],
  );
  useAnimatedReaction(
    () =>
      capsule === null || rested.value
        ? open
        : activeTab(capsule.centres, pillCentre(capsule, finger.value)),
    (now, before) => {
      if (now !== before) scheduleOnRN(setLit, { route: activeRoute, index: now });
    },
    [capsule, open, activeRoute],
  );
  const pan = useMemo(() => {
    const glide = { duration: GLIDE_MS, easing: Easing.out(Easing.back(GLIDE_BACK)) };
    const fade = { duration: duration.base };
    return (
      Gesture.Pan()
        .withTestId('tab-drag')
        // T257: the first move takes the touch, however small. (Activating it on the touch itself
        // never held on Android: the finger's down reaches `onTouchesDown` before the gesture
        // begins, so no drag ever started.)
        .minDistance(0)
        .onBegin((event) => {
          if (capsule === null) return;
          if (rested.value && open < 0) scheduleOnRN(setLeft, activeRoute);
          rested.value = false;
          touch.value = event.x;
          shown.value = settle(reduced, 1, (to) => withTiming(to, fade));
          finger.value = settle(reduced, event.x, (to) => withTiming(to, glide));
        })
        .onUpdate((event) => {
          if (capsule === null) return;
          // A move stops the glide at once: the pill is where the finger is.
          touch.value = event.x;
          finger.value = event.x;
        })
        .onFinalize((event, success) => {
          if (capsule === null) return;
          // A finger that lifts without a move ends the gesture unstarted: it is a tap, and opens
          // the tab it is on as a release does. Taken away by the system, it opens nothing.
          const tapped = !success && event.state === State.FAILED;
          if (!success && !tapped) {
            const place = open < 0 ? homeCentre(capsule.centres) : (capsule.centres[open] ?? 0);
            if (open < 0) {
              shown.value = settle(reduced, 0, (to) => withTiming(to, fade));
              scheduleOnRN(setLeft, null);
            }
            rested.value = true;
            finger.value = settle(reduced, place, (to) => withTiming(to, glide));
            return;
          }
          const target = nearestTab(capsule.centres, pillCentre(capsule, touch.value));
          const place = capsule.centres[target] ?? 0;
          const done = () => {
            'worklet';
            if (target === open) rested.value = true;
            else scheduleOnRN(go, target);
          };
          if (reduced) {
            finger.value = place;
            done();
            return;
          }
          finger.value = withTiming(place, glide, (finished) => {
            if (finished === true) done();
          });
        })
    );
  }, [capsule, reduced, open, activeRoute, go, finger, touch, shown, rested]);
  // A press on home while the pill still glides to a tab: the later press wins, so the glide ends
  // here and the tab it was going to never opens.
  const dropGlide = () => {
    if (capsule === null || rested.value) return;
    rested.value = true;
    finger.value = open < 0 ? homeCentre(capsule.centres) : (capsule.centres[open] ?? 0);
    shown.value = open < 0 ? 0 : 1;
    setLeft(null);
  };
  const pillStyle = useAnimatedStyle(
    () => ({
      opacity: shown.value,
      transform: [{ translateX: capsule === null ? 0 : pillLeft(capsule, finger.value) }],
    }),
    [capsule],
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
      <SkipEntering skipEntering>
        <Tab
          route={home.route}
          label={home.label}
          active={atHome}
          onPressed={dropGlide}
          style={{
            ...floating,
            width: capsuleSize,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Fading look={homeLit ? 'lit' : 'unlit'}>
            <View
              style={{
                width: capsuleSize,
                height: capsuleSize,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: radius.full,
                backgroundColor: homeLit ? color.active : 'transparent',
              }}
            >
              <MarkGlyph
                knockout={false}
                size={capsuleSize}
                color={homeLit ? (scheme === 'light' ? 'on-primary' : 'bg') : 'text-muted'}
              />
            </View>
          </Fading>
        </Tab>
        <GestureDetector gesture={pan}>
          <View
            onLayout={drag.onCapsuleLayout}
            onTouchStart={onCapsuleTouch}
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
              const shines = index === litIndex;
              return (
                <Tab
                  key={item.route}
                  route={item.route}
                  label={item.label}
                  active={index === open}
                  onLayout={drag.onTabLayout(index)}
                  style={{
                    flex: 1,
                    minHeight: size.touch,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Fading look={shines ? 'lit' : 'unlit'}>
                    <Glyph
                      {...item.icon}
                      size="bar"
                      fill={shines ? 'filled' : 'none'}
                      color={shines ? 'active' : 'text-muted'}
                      knock={shines ? pill.fill : 'surface-raised'}
                    />
                  </Fading>
                </Tab>
              );
            })}
          </View>
        </GestureDetector>
      </SkipEntering>
    </GestureRoot>
  );
}

/**
 * One page of the pager, at `(its centre − the pager's place) × screen ÷ gap` (FR-207); before the
 * capsule is measured, `fallback` screens away. `slot` is its tab's index, or -1 for home's place.
 */
function Page({
  drag,
  slot,
  fallback,
  shown,
  visible,
  children,
}: {
  readonly drag: Drag;
  readonly slot: number;
  readonly fallback: number;
  readonly shown: boolean;
  readonly visible: boolean;
  readonly children: Content;
}) {
  const screen = useWindowDimensions().width;
  const { capsule, ready, rested, finger } = drag;
  const style = useAnimatedStyle(() => {
    if (capsule === null || !ready) return { transform: [{ translateX: fallback }] };
    const centre = slot < 0 ? homeCentre(capsule.centres) : (capsule.centres[slot] ?? 0);
    const place = pagerPlace(capsule, rested.value, finger.value);
    return {
      transform: [{ translateX: pageOffset(centre, place, screen, gapOf(capsule.centres)) }],
    };
  }, [capsule, ready, slot, fallback, screen]);
  return (
    <Reanimated.View
      pointerEvents={shown ? 'auto' : 'none'}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
      style={[{ ...FILL, opacity: visible ? 1 : 0 }, style]}
    >
      {children}
    </Reanimated.View>
  );
}

export function TabPager({ pages, onWarm, ...bar }: TabPagerProps) {
  const { color } = useTheme();
  const { isRTL } = useDirection();
  const screen = useWindowDimensions().width;
  const [warm, setWarm] = useState(false);
  const [opened, setOpened] = useState<readonly string[]>([bar.activeRoute]);
  // A root once drawn stays drawn: the open route joins the list as it opens.
  if (!opened.includes(bar.activeRoute)) setOpened([...opened, bar.activeRoute]);
  const order = [bar.home.route, ...bar.items.map((item) => item.route)];
  const open = order.indexOf(bar.activeRoute);
  const drag = useDrag(bar.items.length, open - 1);
  const atHome = open === 0;
  const floor = useFloor(layout['inset-bottom']);
  // Before the capsule is measured, each page is whole screens away; right to left, the next
  // tab's page is to the left.
  const side = isRTL ? -1 : 1;
  return (
    <TabFoot.Provider value={floor + layout['tabbar-capsule']}>
      <View style={{ flex: 1, overflow: 'hidden', backgroundColor: color.bg }}>
        {order.map((route, index) => {
          if (!warm && !opened.includes(route)) return null;
          return (
            <Page
              key={route}
              drag={drag}
              slot={index - 1}
              fallback={(index - open) * screen * side}
              shown={index === open}
              // Home is a page only while it is open (FR-207: past an end, the page colour).
              visible={index > 0 || atHome}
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
        onCapsuleTouch={() => {
          if (warm) return;
          setWarm(true);
          onWarm();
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
