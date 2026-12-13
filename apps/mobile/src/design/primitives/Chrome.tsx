import { router } from 'expo-router';
import { Pressable, View, type ViewStyle } from 'react-native';

import { useT } from '../../i18n';
import { useFormatters } from '../../lib/formatters';
import { useTheme } from '../theme';
import { PressableIcon, TextLink } from './Button';
import { InputGroup } from './Forms';
import { Glyph } from './Icon';
import { Steps } from './Progress';
import { Chip } from './Selection';
import { MarkGlyph } from './glyphs';
import { border, layout, media, pressed, radius, shadow, size, space } from './style';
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

/** One tab: a press goes to its route unless it is the one shown. */
function Tab({
  route,
  label,
  active,
  style,
  children,
}: {
  readonly route: string;
  readonly label: string;
  readonly active: boolean;
  readonly style: ViewStyle;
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
      cssInterop={false}
      style={({ pressed: down }) => [style, down ? pressed : null]}
    >
      {children}
    </Pressable>
  );
}

/** The tab bar: home's circle, then the capsule of the other tabs; a press navigates. */
export function TabBar({ home, items, activeRoute }: TabBarProps) {
  const { color } = useTheme();
  const capsule = layout['tabbar-capsule'];
  const floating: ViewStyle = {
    height: capsule,
    borderRadius: radius.full,
    backgroundColor: color['surface-raised'],
    boxShadow: shadow('sm', color),
  };
  const atHome = home.route === activeRoute;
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
      <View style={{ ...floating, flex: 1, flexDirection: 'row', padding: space['1'] }}>
        {items.map((item) => {
          const active = item.route === activeRoute;
          return (
            <Tab
              key={item.route}
              route={item.route}
              label={item.label}
              active={active}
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
                knock="surface-raised"
              />
            </Tab>
          );
        })}
      </View>
    </View>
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
