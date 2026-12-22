import { Children, cloneElement, Fragment, isValidElement, type ReactNode } from 'react';
import { Image, Pressable, View, type ViewStyle } from 'react-native';

import type { ColorScheme, ColorToken, MediaSize, TextStyle } from '../tokens';
import { useTheme } from '../theme';
import { TextLink } from './Button';
import { Glyph } from './Icon';
import { border, media, opacity, pressed, radius, shadow, size, space } from './style';
import { type TextProps, Words } from './Text';
import type { Content, IconSpec, Press, StatusTone } from './types';

/**
 * Card: a container, not a layout engine: it does not decide its own margins. Pressable when it
 * has `onPress` (a whole-card link). Design: `.card`, `.card--*`.
 */
export interface CardProps {
  /** row (icon and text side by side), compact (a smaller gap), surface, hero (20 radius), accent (gold, ijazah), warning, primary (green, white text), selected; every one at size «A» (T198). */
  readonly variant?:
    | 'default'
    | 'row'
    | 'compact'
    | 'surface'
    | 'hero'
    | 'accent'
    | 'warning'
    | 'primary'
    | 'selected';
  readonly onPress?: Press;
  readonly children: Content;
}

/** Section: a titled group of content in a body, with one optional trailing action. Design: `.section`. */
export interface SectionProps {
  readonly title: string;
  readonly action?: { readonly label: string; readonly onPress: Press };
  readonly children: Content;
}

/**
 * List: grouped rows (settings, account, application summary) with an optional header. A row is
 * pressable when it has `onPress`; its value sits at the end. Design: `.list`, `.list__row`,
 * `.list__row--selected`, `.list__row--danger`, `.list__value`, `.list__header`.
 */
export interface ListProps {
  readonly header?: string;
  readonly children: Content;
}

export interface ListRowProps {
  readonly label: Content;
  readonly value?: Content;
  readonly leading?: Content;
  readonly trailing?: Content;
  readonly tone?: 'default' | 'selected' | 'danger';
  readonly onPress?: Press;
  /**
   * 002:T235: a row of a radio list (the mock-up's `rad`): a radio, announced checked or not, with
   * the primary check at its end while checked and no chevron.
   */
  readonly checked?: boolean;
  /** 002:T235: a radio row that cannot be chosen (a time taken), dimmed. */
  readonly disabled?: boolean;
  readonly accessibilityLabel?: string;
}

/**
 * Summary: label and value rows (an order, a receipt, a confirmation). `total` is the bold last
 * row; `emphasis` is the highlighted row (the amount the teacher receives). Design: `.summary`.
 */
export interface SummaryProps {
  readonly rows: readonly {
    readonly label: string;
    readonly value: Content;
    readonly kind?: 'row' | 'total' | 'emphasis';
  }[];
}

/** Stats: a few numbers side by side; `tile` draws each on a surface. Design: `.stats`, `.stat--tile`. */
export interface StatsProps {
  readonly items: readonly { readonly value: Content; readonly label: string }[];
  readonly tile?: boolean;
}

/**
 * Avatar: a person, always round, initials or a photo. `speaking` adds the live ring. Design:
 * `.avatar`, `.avatar--*`.
 */
export interface AvatarProps {
  readonly initials: string;
  readonly imageUri?: string;
  /** T198: `card-avatar` is a card's (40). */
  readonly size?: 'sm' | 'md' | 'touch' | 'lg' | 'xl' | '2xl' | '3xl' | 'card-avatar';
  readonly tone?: 'default' | 'neutral' | 'primary';
  readonly speaking?: boolean;
}

/**
 * IconTile: a thing, an icon in a tinted square (round when `round`). Design: `.icon-tile`,
 * `.icon-tile--*`.
 */
export interface IconTileProps {
  readonly icon: IconSpec;
  readonly size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  readonly tone?: StatusTone | 'primary' | 'outline' | 'default';
  readonly round?: boolean;
}

// ---------------------------------------------------------------------------------------------
// T032: the implementations. T014: Stats, for the booking phase's screens.

type CardVariant = NonNullable<CardProps['variant']>;

/** `.card--*`: the surface, the border and the radius of each variant; the padding is size «A». */
const cardSurface: Readonly<
  Record<CardVariant, { background: ColorToken; border: ColorToken; radius: number; gap: number }>
> = {
  default: {
    background: 'surface-raised',
    border: 'border',
    radius: radius.md,
    gap: space['3'],
  },
  row: {
    background: 'surface-raised',
    border: 'border',
    radius: radius.md,
    gap: space['3'],
  },
  compact: {
    background: 'surface-raised',
    border: 'border',
    radius: radius.md,
    gap: space['2'],
  },
  surface: {
    background: 'surface',
    border: 'border',
    radius: radius.md,
    gap: space['3'],
  },
  hero: {
    background: 'surface-raised',
    border: 'border',
    radius: radius.xl,
    gap: space['3'],
  },
  accent: {
    background: 'accent-subtle',
    border: 'accent-border',
    radius: radius.md,
    gap: space['3'],
  },
  warning: {
    background: 'warning-subtle',
    border: 'warning-border',
    radius: radius.md,
    gap: space['3'],
  },
  primary: {
    background: 'primary',
    border: 'primary',
    radius: radius.md,
    gap: space['3'],
  },
  selected: {
    background: 'primary-subtle',
    border: 'primary',
    radius: radius.md,
    gap: space['3'],
  },
};

export function Card({ variant = 'default', onPress, children }: CardProps) {
  const { color } = useTheme();
  const surface = cardSurface[variant];
  const style: ViewStyle = {
    flexDirection: variant === 'row' ? 'row' : 'column',
    alignItems: variant === 'row' ? 'center' : 'stretch',
    gap: surface.gap,
    // T198 (ADR 0030 D1): every card is one size, «A»: 12 by 14.
    paddingVertical: space['card-block'],
    paddingHorizontal: space['card-inline'],
    borderWidth: variant === 'selected' ? border.selected : border.hairline,
    borderColor: color[surface.border],
    borderRadius: surface.radius,
    backgroundColor: color[surface.background],
  };
  if (onPress === undefined) return <View style={style}>{children}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      cssInterop={false}
      style={({ pressed: down }) => [style, down ? pressed : null]}
    >
      {children}
    </Pressable>
  );
}

export function Section({ title, action, children }: SectionProps) {
  return (
    <View style={{ gap: space['3'] }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: space['3'],
        }}
      >
        <View
          accessible
          accessibilityRole="header"
          accessibilityLabel={title}
          style={{ flex: 1, minWidth: 0 }}
        >
          <Words variant="headline" color="text">
            {title}
          </Words>
        </View>
        {action === undefined ? null : <TextLink label={action.label} onPress={action.onPress} />}
      </View>
      {children}
    </View>
  );
}

export function List({ header, children }: ListProps) {
  const { color } = useTheme();
  const rows = flatten(children);
  return (
    <View
      style={{
        overflow: 'hidden',
        borderWidth: border.hairline,
        borderColor: color.border,
        borderRadius: radius.md,
        backgroundColor: color['surface-raised'],
      }}
    >
      {header === undefined ? null : (
        <View
          style={{
            paddingTop: space['3'],
            paddingHorizontal: space['4'],
            paddingBottom: space['1'],
          }}
        >
          <Words variant="caption" weight="medium" color="text-muted">
            {header}
          </Words>
        </View>
      )}
      {rows.map((row, index) => (
        // A divider above every row after the first; above the first only under a header.
        <View
          key={isValidElement(row) && row.key !== null ? row.key : index}
          style={
            index > 0 || header !== undefined
              ? { borderTopWidth: border.hairline, borderTopColor: color.border }
              : null
          }
        >
          {row}
        </View>
      ))}
    </View>
  );
}

/**
 * The rows of a List, through fragments. A fragment numbers its rows from 0 as the List does, so each
 * row's key carries its fragments' keys: two rows never share one.
 */
function flatten(children: ReactNode, within = ''): ReactNode[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<{ children?: ReactNode }>(child)) return [child];
    const key = `${within}${child.key ?? ''}`;
    return child.type === Fragment
      ? flatten(child.props.children, key)
      : [cloneElement(child, { key })];
  });
}

const rowText: Readonly<Record<NonNullable<ListRowProps['tone']>, ColorToken>> = {
  default: 'text',
  selected: 'primary-strong',
  danger: 'danger',
};

export function ListRow({
  label,
  value,
  leading,
  trailing,
  tone = 'default',
  onPress,
  checked,
  disabled = false,
  accessibilityLabel,
}: ListRowProps) {
  const { color } = useTheme();
  const style: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space['3'],
    // T198 (ADR 0030 D1): a row is the Claude app's 46.
    minHeight: size.row,
    paddingVertical: space['2'],
    paddingHorizontal: space['4'],
    backgroundColor: tone === 'selected' ? color['primary-subtle'] : 'transparent',
  };
  const content = (
    <>
      {leading}
      <View style={{ flex: 1, minWidth: 0 }}>
        {typeof label === 'string' ? <Words color={rowText[tone]}>{label}</Words> : label}
      </View>
      {value === undefined ? null : typeof value === 'string' ? (
        <Words variant="callout" color="text-muted" numberOfLines={1}>
          {value}
        </Words>
      ) : (
        value
      )}
      {/* Forward is the reading direction's: `chevron-right` mirrors right-to-left. */}
      {trailing ??
        (checked !== undefined ? (
          // 002:T235: a radio row's end, the check while chosen, never a chevron.
          checked ? (
            <View testID="list-row-check">
              <Glyph name="check" size="md" color="primary-strong" />
            </View>
          ) : null
        ) : onPress === undefined ? null : (
          <Glyph name="chevron-right" size="sm" color="text-muted" />
        ))}
    </>
  );
  if (onPress === undefined) return <View style={style}>{content}</View>;
  const radio = checked !== undefined;
  return (
    <Pressable
      accessibilityRole={radio ? 'radio' : 'button'}
      {...(accessibilityLabel === undefined ? {} : { accessibilityLabel })}
      {...(radio ? { accessibilityState: { checked, disabled } } : {})}
      disabled={disabled}
      onPress={onPress}
      cssInterop={false}
      style={({ pressed: down }) => [
        style,
        disabled ? { opacity: opacity.disabled } : null,
        down ? { backgroundColor: color.hover } : null,
      ]}
    >
      {content}
    </Pressable>
  );
}

export function Summary({ rows }: SummaryProps) {
  const { color } = useTheme();
  return (
    <View
      style={{
        paddingHorizontal: space['4'],
        borderWidth: border.hairline,
        borderColor: color.border,
        borderRadius: radius.md,
        backgroundColor: color.surface,
      }}
    >
      {rows.map((row, index) => {
        const kind = row.kind ?? 'row';
        const total = kind === 'total';
        const emphasis = kind === 'emphasis';
        const text: TextStyle = total ? 'headline' : 'body';
        return (
          <View
            key={row.label}
            style={[
              {
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: emphasis ? 'center' : 'baseline',
                gap: space['3'],
                paddingVertical: space['3'],
              },
              index > 0 ? { borderTopWidth: border.hairline, borderTopColor: color.border } : null,
              // The highlighted row runs to the summary's edges (`.summary__row--emphasis`).
              emphasis
                ? {
                    marginHorizontal: -space['4'],
                    paddingHorizontal: space['4'],
                    backgroundColor: color['surface-strong'],
                  }
                : null,
            ]}
          >
            <Words
              variant={text}
              weight={total ? 'bold' : 'regular'}
              color={total ? 'text' : 'text-muted'}
            >
              {row.label}
            </Words>
            {typeof row.value === 'string' || typeof row.value === 'number' ? (
              <Words
                variant={emphasis ? 'title-3' : text}
                weight={total || emphasis ? 'bold' : 'medium'}
                color="text"
                align="end"
              >
                {row.value}
              </Words>
            ) : (
              row.value
            )}
          </View>
        );
      })}
    </View>
  );
}

export function Stats({ items, tile = false }: StatsProps) {
  const { color } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: space['2'] }}>
      {items.map((item) => (
        // One stop for a screen reader: the number with what it counts (`.stat`).
        <View
          key={item.label}
          accessible
          style={[
            { flex: 1, minWidth: 0 },
            tile
              ? {
                  paddingVertical: space['2'],
                  paddingHorizontal: space['3'],
                  borderRadius: radius.sm,
                  backgroundColor: color.surface,
                }
              : null,
          ]}
        >
          {typeof item.value === 'string' || typeof item.value === 'number' ? (
            <Words variant={tile ? 'body' : 'title-3'} weight="bold" color="text">
              {item.value}
            </Words>
          ) : (
            item.value
          )}
          <Words variant="caption" color="text-muted">
            {item.label}
          </Words>
        </View>
      ))}
    </View>
  );
}

type AvatarSize = NonNullable<AvatarProps['size']>;

// T197: a step of the ramp `Text` draws. T198: a card's initials at the card's title size.
const avatarInitials: Readonly<Record<AvatarSize, NonNullable<TextProps['variant']>>> = {
  sm: 'callout',
  md: 'body',
  touch: 'headline',
  lg: 'headline',
  xl: 'title-2',
  '2xl': 'title-1',
  '3xl': 'display',
  'card-avatar': 'card-title',
};

const avatarTone: Readonly<
  Record<NonNullable<AvatarProps['tone']>, { background: ColorToken; text: ColorToken }>
> = {
  // T197 (ADR 0030 D2): an avatar is grey; green is for an action or the chosen item.
  default: { background: 'surface-strong', text: 'text' },
  neutral: { background: 'surface-strong', text: 'text' },
  primary: { background: 'primary', text: 'on-primary' },
};

export function Avatar({
  initials,
  imageUri,
  size: scale = 'md',
  tone = 'default',
  speaking = false,
}: AvatarProps) {
  const { color } = useTheme();
  const diameter = media[scale as MediaSize];
  const paint = avatarTone[tone];
  return (
    <View
      style={{
        width: diameter,
        height: diameter,
        flexShrink: 0,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        borderRadius: radius.full,
        backgroundColor: color[paint.background],
        boxShadow: speaking ? shadow('speaking', color) : [],
      }}
    >
      {imageUri === undefined ? (
        <Words variant={avatarInitials[scale]} weight="bold" color={paint.text}>
          {initials}
        </Words>
      ) : (
        <Image source={{ uri: imageUri }} style={{ width: diameter, height: diameter }} />
      )}
    </View>
  );
}

type TileSize = NonNullable<IconTileProps['size']>;

const tileGeometry: Readonly<Record<TileSize, { side: number; radius: number }>> = {
  sm: { side: media.sm, radius: radius.sm },
  md: { side: media.md, radius: radius.md },
  lg: { side: media.lg, radius: radius.md },
  xl: { side: media.xl, radius: radius.lg },
  '2xl': { side: media['2xl'], radius: radius.full },
};

/** `.icon-tile--*`: the tint, the icon colour and the border of each tone. */
const tileTone: Readonly<
  Record<
    NonNullable<IconTileProps['tone']>,
    { background: ColorToken; icon: ColorToken; border?: ColorToken }
  >
> = {
  // T198 (ADR 0030 D2; the owner's answer of 2026-12-13): a list icon is grey.
  default: { background: 'surface-strong', icon: 'text-muted' },
  primary: { background: 'primary', icon: 'on-primary' },
  neutral: { background: 'surface', icon: 'text-muted' },
  outline: { background: 'bg', icon: 'text-muted', border: 'border-strong' },
  success: { background: 'primary-subtle', icon: 'primary' },
  warning: { background: 'warning-subtle', icon: 'warning-text' },
  danger: { background: 'danger-subtle', icon: 'danger' },
  accent: { background: 'accent-subtle', icon: 'accent-text', border: 'accent-border' },
};

export function IconTile({
  icon,
  size: scale = 'md',
  tone = 'default',
  round = false,
}: IconTileProps) {
  const { color } = useTheme();
  const geometry = tileGeometry[scale];
  const paint = tileTone[tone];
  return (
    <View
      style={{
        width: geometry.side,
        height: geometry.side,
        flexShrink: 0,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: round ? radius.full : geometry.radius,
        backgroundColor: color[paint.background],
        ...(paint.border === undefined
          ? {}
          : { borderWidth: border.hairline, borderColor: color[paint.border] }),
      }}
    >
      <Glyph {...icon} color={paint.icon} />
    </View>
  );
}

/**
 * 002:T231: StackedCards: the pile of rounded cards, each one over the foot of the one before
 * (`upC`/`upS`, app.js:140-141; `.stk` in tpl.html), toned lighter down the pile. A card has a
 * date tile (the day over the month, or a time) or none, a title with an optional trailing value
 * (an amount), and a caption. Used by «مواعيدك القادمة», «بقية اليوم» and «قادم لك».
 */
export interface StackedCardsProps {
  readonly cards: readonly {
    readonly key: string;
    readonly tile?: { readonly top: string; readonly bottom: string };
    readonly title: string;
    readonly caption?: string;
    readonly trailing?: string;
    readonly onPress?: Press;
  }[];
}

/**
 * The pile's tones, lighter down it (`.n.n .stk>.stc:nth-child(1-3)`, the text mixed into the page
 * at 10, 6.5 and 3.5 per cent), in each scheme's nearest token; a card past the third keeps the
 * third's.
 */
function pileTones(scheme: ColorScheme): readonly ColorToken[] {
  return scheme === 'light'
    ? ['surface-strong', 'surface', 'bg']
    : ['surface-strong', 'surface-raised', 'surface'];
}

/** The date tile (`.sdt`): the day over the month, or a time over its period. */
function DateTile({ top, bottom }: { readonly top: string; readonly bottom: string }) {
  const { color } = useTheme();
  return (
    <View
      style={{
        width: size['date-tile'],
        height: size['date-tile-height'],
        flexShrink: 0,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.md,
        backgroundColor: color['surface-strong'],
      }}
    >
      <Words variant="headline" color="text">
        {top}
      </Words>
      <Words variant="micro" color="text-muted">
        {bottom}
      </Words>
    </View>
  );
}

export function StackedCards({ cards }: StackedCardsProps) {
  const { scheme, color } = useTheme();
  const tones = pileTones(scheme);
  return (
    <View>
      {cards.map((card, index) => {
        const last = index === cards.length - 1;
        const style: ViewStyle = {
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: space['3'],
          ...(index === 0 ? {} : { marginTop: -space['5'] }),
          paddingTop: space['stack-block'],
          paddingHorizontal: space['card-inline'],
          // Every card but the last runs on under the next one by the overlap.
          paddingBottom: last ? space['stack-block'] : space['stack-block'] + space['5'],
          borderRadius: radius.xl,
          borderTopWidth: border.hairline,
          borderTopColor: color.border,
          backgroundColor: color[tones[Math.min(index, tones.length - 1)] ?? 'surface'],
        };
        const content = (
          <>
            {card.tile === undefined ? null : <DateTile {...card.tile} />}
            <View style={{ flex: 1, minWidth: 0, gap: space['half'] }}>
              <View
                style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space['2'] }}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Words weight="medium" color="text">
                    {card.title}
                  </Words>
                </View>
                {card.trailing === undefined ? null : (
                  <Words variant="callout" weight="bold" color="text">
                    {card.trailing}
                  </Words>
                )}
              </View>
              {card.caption === undefined ? null : (
                <Words variant="caption" color="text-muted">
                  {card.caption}
                </Words>
              )}
            </View>
          </>
        );
        if (card.onPress === undefined)
          return (
            <View key={card.key} style={style}>
              {content}
            </View>
          );
        return (
          <Pressable
            key={card.key}
            accessibilityRole="button"
            onPress={card.onPress}
            cssInterop={false}
            style={({ pressed: down }) => [style, down ? pressed : null]}
          >
            {content}
          </Pressable>
        );
      })}
    </View>
  );
}
