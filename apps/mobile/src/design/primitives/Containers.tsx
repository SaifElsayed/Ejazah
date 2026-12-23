import { Children, cloneElement, Fragment, isValidElement, type ReactNode } from 'react';
import { Image, Pressable, View, type ViewStyle } from 'react-native';

import type { ColorToken, MediaSize, TextStyle } from '../tokens';
import { useTheme } from '../theme';
import { TextLink } from './Button';
import { Beside } from './Beside';
import { Glyph } from './Icon';
import { border, media, opacity, pressed, radius, shadow, size, space, textCap } from './style';
import { InCard, type TextProps, Words } from './Text';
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
 * Summary: label and value rows. `facts` (the default) reads as the rows of a list: the label in the
 * text's colour, the value muted (T260); `order`, what is being paid for: the label muted, the value in
 * the text's colour. `total` is the bold last row; `emphasis` is the highlighted row (the amount the
 * teacher receives). Design: `.list__row`, `.summary`.
 */
export interface SummaryProps {
  readonly look?: 'facts' | 'order';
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
}

// ---------------------------------------------------------------------------------------------
// T032: the implementations. T014: Stats, for the booking phase's screens.

type CardVariant = NonNullable<CardProps['variant']>;

/** `.card--*`: the surface, the border and the radius of each variant; the padding is size «A». */
const cardSurface: Readonly<
  Record<CardVariant, { background: ColorToken; border: ColorToken; radius: number; gap: number }>
> = {
  default: {
    background: 'surface',
    border: 'border',
    radius: radius.xl,
    gap: space['2'],
  },
  row: {
    background: 'surface',
    border: 'border',
    radius: radius.xl,
    gap: space['2'],
  },
  compact: {
    background: 'surface',
    border: 'border',
    radius: radius.xl,
    gap: space['2'],
  },
  surface: {
    background: 'surface',
    border: 'border',
    radius: radius.xl,
    gap: space['2'],
  },
  hero: {
    background: 'surface',
    border: 'border',
    radius: radius.xl,
    gap: space['1'],
  },
  accent: {
    background: 'accent-subtle',
    border: 'accent-border',
    radius: radius.xl,
    gap: space['2'],
  },
  warning: {
    background: 'warning-subtle',
    border: 'warning-border',
    radius: radius.xl,
    gap: space['2'],
  },
  primary: {
    background: 'primary',
    border: 'primary',
    radius: radius.xl,
    gap: space['2'],
  },
  selected: {
    background: 'surface',
    border: 'primary',
    radius: radius.xl,
    gap: space['2'],
  },
};

export function Card({ variant = 'default', onPress, children }: CardProps) {
  const { color } = useTheme();
  const surface = cardSurface[variant];
  // The thicker edge of a selected card is taken from its padding, so choosing one moves nothing.
  const edge = variant === 'selected' ? border.selected : border.hairline;
  const inset = edge - border.hairline;
  const style: ViewStyle = {
    flexDirection: variant === 'row' ? 'row' : 'column',
    alignItems: variant === 'row' ? 'center' : 'stretch',
    gap: surface.gap,
    // T198 (ADR 0030 D1): every card is one size, «A»: 12 by 14.
    paddingVertical: space['card-block'] - inset,
    paddingHorizontal: space['card-inline'] - inset,
    borderWidth: edge,
    borderColor: color[surface.border],
    borderRadius: surface.radius,
    backgroundColor: color[surface.background],
  };
  const content = <InCard.Provider value>{children}</InCard.Provider>;
  if (onPress === undefined) return <View style={style}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      cssInterop={false}
      style={({ pressed: down }) => [style, down ? pressed : null]}
    >
      {content}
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
        {action === undefined ? null : (
          // The link's touch area reaches past the header's line, never moving it.
          <View style={{ marginVertical: -space['3'] }}>
            <TextLink label={action.label} onPress={action.onPress} />
          </View>
        )}
      </View>
      {children}
    </View>
  );
}

export function List({ header, children }: ListProps) {
  const { color } = useTheme();
  const rows = flatten(children);
  const list = (
    <View
      style={{
        overflow: 'hidden',
        borderWidth: border.hairline,
        borderColor: color.border,
        borderRadius: radius.xl,
        backgroundColor: color.surface,
      }}
    >
      {rows.map((row, index) => (
        // A divider above every row after the first, in from the list's edges.
        <View key={isValidElement(row) && row.key !== null ? row.key : index}>
          {index === 0 ? null : (
            <View
              style={{
                marginHorizontal: space['4'],
                borderTopWidth: border.hairline,
                borderTopColor: color.border,
              }}
            />
          )}
          {row}
        </View>
      ))}
    </View>
  );
  if (header === undefined) return list;
  // The group's name stands over the list, on the rows' own line (`.sgt`).
  return (
    <View style={{ gap: space['2'] }}>
      <View accessible accessibilityRole="header" style={{ paddingHorizontal: space['4'] }}>
        <Words variant="callout" color="text-muted">
          {header}
        </Words>
      </View>
      {list}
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
    paddingVertical: space['row-block'],
    paddingHorizontal: space['4'],
    backgroundColor: tone === 'selected' ? color['primary-subtle'] : 'transparent',
  };
  const content = (
    <>
      {leading}
      {/* T259: `flex` gives the line its width; `Beside` puts under it what does not fit beside. */}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Beside
          share={value === undefined ? 'fill' : 'words'}
          end={
            value === undefined ? (
              trailing
            ) : typeof value === 'string' ? (
              <Words variant="callout" color="text-muted">
                {value}
              </Words>
            ) : (
              value
            )
          }
        >
          {typeof label === 'string' ? <Words color={rowText[tone]}>{label}</Words> : label}
        </Beside>
      </View>
      {/* Forward is the reading direction's: `chevron-right` mirrors right-to-left. */}
      {value === undefined ||
      trailing === undefined ||
      trailing === false ||
      trailing === null ? null : (
        <View>{trailing}</View>
      )}
      {trailing === undefined &&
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

export function Summary({ rows, look = 'facts' }: SummaryProps) {
  const { color } = useTheme();
  return (
    <View
      style={{
        paddingHorizontal: space['4'],
        borderWidth: border.hairline,
        borderColor: color.border,
        borderRadius: radius.xl,
        backgroundColor: color.surface,
      }}
    >
      {rows.map((row, index) => {
        const kind = row.kind ?? 'row';
        const total = kind === 'total';
        const emphasis = kind === 'emphasis';
        const text: TextStyle = total ? 'headline' : 'body';
        const loud = total || emphasis;
        const facts = look === 'facts';
        return (
          <View
            key={row.label}
            style={[
              {
                minHeight: size.row,
                justifyContent: 'center',
                paddingVertical: space['row-block'],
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
            <Beside
              align={emphasis ? 'center' : 'baseline'}
              end={
                typeof row.value === 'string' || typeof row.value === 'number' ? (
                  <Words
                    variant={emphasis ? 'title-3' : facts && !loud ? 'callout' : text}
                    weight={loud ? 'bold' : facts ? 'regular' : 'medium'}
                    color={facts && !loud ? 'text-muted' : 'text'}
                  >
                    {row.value}
                  </Words>
                ) : (
                  row.value
                )
              }
            >
              <Words
                variant={text}
                weight={total ? 'bold' : 'regular'}
                color={total || facts ? 'text' : 'text-muted'}
              >
                {row.label}
              </Words>
            </Beside>
          </View>
        );
      })}
    </View>
  );
}

export function Stats({ items, tile = false }: StatsProps) {
  const { scheme, color } = useTheme();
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
                  borderRadius: radius.md,
                  backgroundColor: color[scheme === 'light' ? 'bg' : 'surface-strong'],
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
  sm: 'body',
  md: 'body',
  touch: 'card-title',
  lg: 'card-title',
  xl: 'body',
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
        <Words variant={avatarInitials[scale]} weight="bold" color={paint.text} cap={textCap.fixed}>
          {initials}
        </Words>
      ) : (
        <Image source={{ uri: imageUri }} style={{ width: diameter, height: diameter }} />
      )}
    </View>
  );
}

type TileSize = NonNullable<IconTileProps['size']>;

/** Every tile is round (T258, `.icon-tile`). */
const tileSide: Readonly<Record<TileSize, number>> = {
  // T260: in a list row and at the head of a card, 36 (`.todo-ic`).
  sm: media.md,
  md: media.md,
  lg: media.lg,
  xl: media.xl,
  '2xl': media['2xl'],
};

/** `.icon-tile--*`: the tint, the icon colour and the border of each tone. */
const tileTone: Readonly<
  Record<
    NonNullable<IconTileProps['tone']>,
    { background: ColorToken; icon: ColorToken; border?: ColorToken }
  >
> = {
  // T198 (ADR 0030 D2; the owner's answer of 2026-12-13): a list icon is grey.
  // T260: its drawing in the text's colour (`.todo-ic`).
  default: { background: 'surface-strong', icon: 'text' },
  primary: { background: 'primary', icon: 'on-primary' },
  neutral: { background: 'surface-strong', icon: 'text-muted' },
  outline: { background: 'surface', icon: 'text-muted', border: 'border-strong' },
  success: { background: 'primary-strong', icon: 'bg' },
  warning: { background: 'warning-subtle', icon: 'warning-text', border: 'warning-border' },
  danger: { background: 'danger-subtle', icon: 'danger', border: 'danger-border' },
  accent: { background: 'accent-soft', icon: 'accent-text', border: 'accent-border' },
};

export function IconTile({ icon, size: scale = 'md', tone = 'default' }: IconTileProps) {
  const { color } = useTheme();
  const side = tileSide[scale];
  const paint = tileTone[tone];
  return (
    <View
      style={{
        width: side,
        height: side,
        flexShrink: 0,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.full,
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
 * date tile (the day over the month, or a time on one line) or none, a title with an optional trailing value
 * (an amount), and a caption. Used by «مواعيدك القادمة», «بقية اليوم» and «قادم لك».
 */
export interface StackedCardsProps {
  /** 002:T273: one card alone is no pile: drawn as the app's own white card (the homes). */
  readonly whiteAlone?: boolean;
  readonly cards: readonly {
    readonly key: string;
    readonly tile?: { readonly top: string; readonly bottom?: string };
    readonly title: string;
    readonly caption?: string;
    readonly trailing?: string;
    readonly onPress?: Press;
  }[];
}

/**
 * The pile's tones, lighter down it (`.n.n .stk>.stc:nth-child(1-3)`, the text mixed into the page
 * at 10, 6.5 and 3.5 per cent); a card past the third keeps the third's.
 */
const PILE: readonly ColorToken[] = ['pile-top', 'pile-middle', 'pile-low'];

/**
 * The date tile (`.sdt`): the day over the month; or a time, its period beside it on the one line
 * (002:T281), in a tile wide enough for either's digits, so a pile's titles start together.
 */
function DateTile({ top, bottom }: { readonly top: string; readonly bottom?: string }) {
  const { color } = useTheme();
  const isTime = bottom === undefined;
  return (
    <View
      style={{
        minWidth: size[isTime ? 'time-tile' : 'date-tile'],
        paddingHorizontal: space[isTime ? '2' : '1'],
        height: size['date-tile-height'],
        flexShrink: 0,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.md,
        backgroundColor: color['surface-strong'],
      }}
    >
      {/* A time is longer than a day's number: a step smaller, and never on two lines (`.sdt--t`). */}
      <Words
        variant={isTime ? 'body' : 'headline'}
        weight="bold"
        color="text"
        cap={textCap.fixed}
        numberOfLines={1}
      >
        {top}
      </Words>
      {isTime ? null : (
        <Words variant="micro" color="text-muted" cap={textCap.fixed}>
          {bottom}
        </Words>
      )}
    </View>
  );
}

export function StackedCards({ cards, whiteAlone = false }: StackedCardsProps) {
  const { color } = useTheme();
  const white = whiteAlone && cards.length === 1;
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
          backgroundColor: color[PILE[Math.min(index, PILE.length - 1)] ?? 'pile-low'],
          ...(white
            ? {
                alignItems: 'center',
                paddingTop: space['card-block'],
                paddingBottom: space['card-block'],
                borderWidth: border.hairline,
                borderColor: color[cardSurface.default.border],
                borderRadius: cardSurface.default.radius,
                backgroundColor: color[cardSurface.default.background],
              }
            : {}),
        };
        const content = (
          <>
            {card.tile === undefined ? null : <DateTile {...card.tile} />}
            <View style={{ flex: 1, minWidth: 0, gap: space['half'] }}>
              <Beside
                share="fill"
                align="flex-start"
                end={
                  card.trailing === undefined ? undefined : (
                    <Words variant="callout" weight="bold" color="text">
                      {card.trailing}
                    </Words>
                  )
                }
              >
                <Words weight="medium" color="text">
                  {card.title}
                </Words>
              </Beside>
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
