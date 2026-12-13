import { router } from 'expo-router';
import { useState } from 'react';
import {
  type LayoutChangeEvent,
  Pressable,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';

import { useT } from '../../i18n';
import { useDirection } from '../../lib/direction';
import { useFormatters } from '../../lib/formatters';
import { useTheme } from '../theme';
import type { ColorScheme, ColorToken } from '../tokens';
import { PressableIcon, TextLink } from './Button';
import { InputGroup } from './Forms';
import { Glyph } from './Icon';
import { Steps } from './Progress';
import { Chip } from './Selection';
import { MarkGlyph } from './glyphs';
import { border, layout, media, pressed, radius, shadow, size, space } from './style';
import { type Capsule, PILL_INSET, pillLeft } from './tab-drag';
import { Words } from './Text';
import type { Content, IconSpec, Press } from './types';

/**
 * AppHeader: the root of every tab. The title (or the brand) at the start, actions at the end; no
 * divider until the body scrolls. Design: `.app-header`.
 */
export interface AppHeaderProps {
  readonly title?: string;
  readonly subtitle?: string;
  readonly brand?: boolean;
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
}

/** Brand: the wordmark and its mark. Design: `.brand`, `.brand-mark`, `.brand-mark--lg`. */
export interface BrandProps {
  readonly size?: 'md' | 'lg';
  readonly nameVisible?: boolean;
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
 * circle, grey when away and the green knockout at home; the other tabs float beside it in a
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
  readonly activeRoute: string;
}

/**
 * TabPager: R2 T213 (FR-207): the tab roots side by side in the icons' order, home first, above
 * the role's TabBar. The open one is shown; each other page sits a screen away on its own side and
 * is hidden from the screen reader and the finger. Home is no page while a tab is open. At launch
 * only the open root is drawn, so only its reads run; the first touch on the capsule draws every
 * other root, and a root once drawn stays. A route under the tabs that is no tab (the Teacher's
 * «باقاتي») is drawn alone by `lone`. Design: `.pgr` in the mock-up's pill block.
 */
export interface TabPagerProps extends TabBarProps {
  /** Each tab root by its route, home's included. */
  readonly pages: Readonly<Record<string, () => Content>>;
  /** The open route, drawn alone when it is no tab. */
  readonly lone: () => Content;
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

export function AppHeader({ title, subtitle, brand = false, actions }: AppHeaderProps) {
  return (
    <View
      style={{
        flexShrink: 0,
        height: layout.header,
        paddingHorizontal: layout.gutter,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: space['3'],
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        {brand ? <Brand /> : null}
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
  const t = useT();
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
          height: layout.header,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space['1'],
        }}
      >
        <PressableIcon
          icon={
            back.kind === 'back' ? { name: 'chevron-left', size: 'lg' } : { name: 'x', size: 'lg' }
          }
          accessibilityLabel={t(back.kind === 'back' ? 'common.a11y.back' : 'common.a11y.close')}
          onPress={back.onPress}
          // `.back-btn`: the icon sits on the gutter, the touch target reaches past it.
          style={{ marginStart: -space['3'] }}
        />
        <View accessible accessibilityRole="header" style={{ flex: 1, minWidth: 0 }}>
          <Words variant="title-3" color="text" numberOfLines={1}>
            {title}
          </Words>
          {subtitle === undefined ? null : (
            <Words variant="caption" color="text-muted" numberOfLines={1}>
              {subtitle}
            </Words>
          )}
        </View>
        {trailing === undefined ? null : (
          <View
            style={{
              marginStart: 'auto',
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

export function PageIntro({ title, lede }: PageIntroProps) {
  return (
    <View style={{ gap: space['2'] }}>
      <View accessible accessibilityRole="header">
        <Words variant="title-1" color="text">
          {title}
        </Words>
      </View>
      {lede === undefined ? null : <Words color="text-muted">{lede}</Words>}
    </View>
  );
}

export function Brand({ size: scale = 'md', nameVisible = true }: BrandProps) {
  const { color } = useTheme();
  const t = useT();
  const large = scale === 'lg';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space['2'] }}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          width: large ? media['2xl'] : media.sm,
          height: large ? media['2xl'] : media.sm,
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: large ? radius.xl : radius.sm,
          backgroundColor: color.primary,
        }}
      >
        <Words variant={large ? 'display' : 'headline'} weight="bold" color="on-primary">
          {t('common.brand.mark')}
        </Words>
      </View>
      {nameVisible ? (
        <Words variant="title-3" color="text">
          {t('common.brand.name')}
        </Words>
      ) : null}
    </View>
  );
}

export function ActionBar({ layout: arrangement = 'column', note, children }: ActionBarProps) {
  const { color } = useTheme();
  return (
    <View
      style={{
        flexShrink: 0,
        flexDirection: arrangement === 'row' ? 'row' : 'column',
        alignItems: arrangement === 'row' ? 'center' : 'stretch',
        gap: space['2'],
        paddingTop: space['3'],
        paddingHorizontal: layout.gutter,
        paddingBottom: layout['inset-bottom'],
        borderTopWidth: border.hairline,
        borderTopColor: color.border,
        backgroundColor: color.bg,
      }}
    >
      {children}
      {note === undefined ? null : (
        <Words variant="caption" color="text-muted" align="center">
          {note}
        </Words>
      )}
    </View>
  );
}

/**
 * One tab: a press goes to its route unless it is the one shown. R2 T213 (FR-207): no tap
 * highlight; the pill under the finger is the answer to a touch.
 */
function Tab({
  route,
  label,
  active,
  style,
  onLayout,
  children,
}: {
  readonly route: string;
  readonly label: string;
  readonly active: boolean;
  readonly style: ViewStyle;
  readonly onLayout?: (event: LayoutChangeEvent) => void;
  readonly children: Content;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={() => {
        if (!active) router.navigate(route as never);
      }}
      onLayout={onLayout}
      style={style}
    >
      {children}
    </Pressable>
  );
}

const FILL = { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 } as const;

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

/** The tab bar: home's circle, then the capsule of the other tabs; a press navigates. */
export function TabBar(props: TabBarProps) {
  return <Bar {...props} />;
}

/**
 * The bar itself. R2 T213 (FR-207): the pill sits under the open tab inside the capsule, in the
 * capsule's own frame (laid out left to right, the frame of the drag), and is hidden on home and
 * on a route that is no tab. The active icon's cut lines take the pill's colour.
 */
function Bar({
  home,
  items,
  activeRoute,
  onCapsuleTouch,
}: TabBarProps & { readonly onCapsuleTouch?: () => void }) {
  const { scheme, color } = useTheme();
  const [width, setWidth] = useState(0);
  const [tabs, setTabs] = useState<readonly (Measured | undefined)[]>([]);
  const capsule = layout['tabbar-capsule'];
  const floating: ViewStyle = {
    height: capsule,
    borderRadius: radius.full,
    backgroundColor: color['surface-raised'],
    boxShadow: shadow('sm', color),
  };
  const atHome = home.route === activeRoute;
  const open = items.findIndex((item) => item.route === activeRoute);
  const pill = pillColours(scheme);
  const measured = capsuleOf(width, tabs, items.length);
  const centre = measured?.centres[open];
  const measure = (index: number) => (event: LayoutChangeEvent) => {
    const { x, width: tabWidth } = event.nativeEvent.layout;
    setTabs((now) => {
      const next = [...now];
      next[index] = { x, width: tabWidth };
      return next;
    });
  };
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexShrink: 0,
        flexDirection: 'row',
        gap: space['2'],
        paddingTop: space['2'],
        paddingHorizontal: layout.gutter,
        paddingBottom: layout['inset-bottom'],
        backgroundColor: color.bg,
      }}
    >
      <Tab
        route={home.route}
        label={home.label}
        active={atHome}
        style={{ ...floating, width: capsule, alignItems: 'center', justifyContent: 'center' }}
      >
        <MarkGlyph knockout={atHome} size={capsule} color={atHome ? 'primary' : 'text-muted'} />
      </Tab>
      <View
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        onTouchStart={onCapsuleTouch}
        style={{
          ...floating,
          flex: 1,
          flexDirection: 'row',
          padding: space['1'],
          overflow: 'hidden',
        }}
      >
        {measured === null || centre === undefined ? null : (
          <View pointerEvents="none" style={{ ...FILL, direction: 'ltr' }}>
            <View
              style={{
                position: 'absolute',
                top: PILL_INSET,
                bottom: PILL_INSET,
                start: 0,
                width: measured.tabWidth,
                borderRadius: radius.full,
                borderWidth: border.hairline,
                borderColor: color[pill.edge],
                backgroundColor: color[pill.fill],
                transform: [{ translateX: pillLeft(measured, centre) }],
              }}
            />
          </View>
        )}
        {items.map((item, index) => {
          const active = index === open;
          return (
            <Tab
              key={item.route}
              route={item.route}
              label={item.label}
              active={active}
              onLayout={measure(index)}
              style={{
                flex: 1,
                minHeight: size.touch,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Glyph
                size="lg"
                {...item.icon}
                fill={active ? 'filled' : 'none'}
                color={active ? 'primary' : 'text-muted'}
                knock={active ? pill.fill : 'surface-raised'}
              />
            </Tab>
          );
        })}
      </View>
    </View>
  );
}

export function TabPager({ pages, lone, onWarm, ...bar }: TabPagerProps) {
  const { color } = useTheme();
  const { isRTL } = useDirection();
  const screen = useWindowDimensions().width;
  const [warm, setWarm] = useState(false);
  const [opened, setOpened] = useState<readonly string[]>([bar.activeRoute]);
  // A root once drawn stays drawn: the open route joins the list as it opens.
  if (!opened.includes(bar.activeRoute)) setOpened([...opened, bar.activeRoute]);
  const order = [bar.home.route, ...bar.items.map((item) => item.route)];
  const open = order.indexOf(bar.activeRoute);
  // At rest the pill sits on the open tab, so each page is whole screens away (FR-207's formula
  // with the pill on the open tab's centre); right to left, the next tab's page is to the left.
  const side = isRTL ? -1 : 1;
  return (
    <>
      <View style={{ flex: 1, overflow: 'hidden', backgroundColor: color.bg }}>
        {order.map((route, index) => {
          if (!warm && !opened.includes(route)) return null;
          const shown = index === open;
          // Home is a page only while it is open (FR-207: past an end, the page colour).
          const away = !shown && (open < 0 || index === 0);
          return (
            <View
              key={route}
              pointerEvents={shown ? 'auto' : 'none'}
              accessibilityElementsHidden={!shown}
              importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
              style={{
                ...FILL,
                opacity: away ? 0 : 1,
                transform: [{ translateX: away ? 0 : (index - open) * screen * side }],
              }}
            >
              {pages[route]?.()}
            </View>
          );
        })}
        {open < 0 ? <View style={FILL}>{lone()}</View> : null}
      </View>
      <Bar
        {...bar}
        onCapsuleTouch={() => {
          if (warm) return;
          setWarm(true);
          onWarm();
        }}
      />
    </>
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
          cssInterop={false}
          style={({ pressed: down }) => [
            {
              width: size['control-md'],
              height: size['control-md'],
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: border.hairline,
              borderRadius: radius.md,
              borderColor: applied ? color['primary-border'] : color.border,
              backgroundColor: applied ? color['primary-subtle'] : color.surface,
            },
            down ? pressed : null,
          ]}
        >
          <Glyph name="sliders-horizontal" color={applied ? 'primary-strong' : 'text'} />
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
              <Words variant="micro" weight="bold" color="on-primary">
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
