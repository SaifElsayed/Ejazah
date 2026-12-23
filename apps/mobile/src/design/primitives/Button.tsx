import {
  ActivityIndicator,
  Pressable,
  Text as NativeText,
  View,
  type ViewStyle,
} from 'react-native';

import type { ColorToken } from '../tokens';
import { useTheme } from '../theme';
import { Glyph } from './Icon';
import { border, opacity, pressed, radius, shadow, size, space, textCap, weight } from './style';
import { Words } from './Text';
import type { Accessible, IconSpec, Press } from './types';

/**
 * Button: the one action control. Never accepts a colour. T198 (ADR 0030 D1): the Claude app's
 * sizes, `lg` 44 (the default, the primary action of a screen) and `md` 36, whose touch area still
 * reaches the touch size (44) through its hit slop. `loading` keeps the label
 * width so the layout does not jump; `disabled` dims to opacity.disabled and never animates.
 * Design: `.btn`, `.btn--*`.
 */
export interface ButtonProps extends Accessible {
  readonly label: string;
  /** primary, secondary (outlined), ghost (text), danger (outlined, red label), add (dashed), inverse (on a primary surface), apple and google (each provider's brand rules). */
  readonly variant?:
    'primary' | 'secondary' | 'ghost' | 'danger' | 'add' | 'inverse' | 'apple' | 'google';
  readonly size?: 'md' | 'lg';
  /**
   * Full width (`block`), sharing a row with its siblings (`grow`), or half of a row that wraps: a
   * label too long for its half takes a line of its own, never cut (`half`, 002:T259).
   */
  readonly layout?: 'inline' | 'block' | 'grow' | 'half';
  readonly icon?: IconSpec;
  readonly loading?: boolean;
  readonly disabled?: boolean;
  readonly onPress: Press;
}

/**
 * IconButton: a round control of 40, its touch area 44, holding one icon. Always labelled. The dot marks
 * unread or pending (the bell). Design: `.icon-btn`, `.icon-btn--*`, `.icon-btn__dot`, `.back-btn`.
 */
export interface IconButtonProps extends Required<Accessible> {
  readonly icon: IconSpec;
  /** T258: `surface` floats, a round white (dark: lighter) button with a soft shadow; `quiet` is it with a muted icon. */
  readonly variant?: 'plain' | 'surface' | 'quiet' | 'primary' | 'muted';
  readonly dot?: boolean;
  readonly disabled?: boolean;
  readonly onPress: Press;
}

/**
 * TextLink: an inline action that is still a full touch target (minimum height and width 44).
 * Design: `.link`, `.link--muted`, `.link--strong`.
 */
export interface TextLinkProps extends Accessible {
  readonly label: string;
  /** 002:T244: `danger`, a row's «إزالة». */
  readonly variant?: 'default' | 'muted' | 'strong' | 'danger';
  /** 002:T241: `sm` for the caption's small text, in the same touch target. */
  readonly size?: 'md' | 'sm';
  readonly icon?: IconSpec;
  /** T260: under a line it belongs to: it stands close to the words and its touch area reaches over them. */
  readonly tight?: boolean;
  /** 002:T244: `button` where it acts in place instead of leading elsewhere. */
  readonly role?: 'link' | 'button';
  readonly disabled?: boolean;
  readonly onPress: Press;
}

interface Paint {
  readonly background: ColorToken | 'transparent';
  readonly border: ColorToken | 'transparent';
  readonly label: ColorToken;
  readonly dashed?: boolean;
  readonly floats?: boolean;
}

/** `.btn--*`: the surface, the border and the label of each variant. */
const buttonPaint: Readonly<Record<NonNullable<ButtonProps['variant']>, Paint>> = {
  primary: { background: 'primary', border: 'transparent', label: 'on-primary' },
  secondary: { background: 'surface', border: 'border-strong', label: 'text' },
  ghost: { background: 'transparent', border: 'transparent', label: 'active' },
  danger: { background: 'surface', border: 'border-strong', label: 'danger' },
  add: { background: 'transparent', border: 'border-strong', label: 'active', dashed: true },
  inverse: { background: 'on-primary-overlay', border: 'transparent', label: 'on-primary' },
  apple: { background: 'brand-apple', border: 'transparent', label: 'on-brand-apple' },
  google: { background: 'surface', border: 'border-strong', label: 'text' },
};

/** The two outlined ways on, beside a filled one, take the lighter weight (`.btn--secondary`, `.btn--google`). */
const MEDIUM: ReadonlySet<NonNullable<ButtonProps['variant']>> = new Set(['secondary', 'google']);

const layouts: Readonly<Record<NonNullable<ButtonProps['layout']>, ViewStyle>> = {
  inline: { alignSelf: 'flex-start' },
  block: { alignSelf: 'stretch' },
  grow: { flex: 1, minWidth: 0 },
  half: { flexGrow: 1, minWidth: '48%', maxWidth: '100%' },
};

export function Button({
  label,
  variant = 'primary',
  size: height = 'lg',
  layout = 'inline',
  icon,
  loading = false,
  disabled = false,
  accessibilityLabel,
  onPress,
}: ButtonProps) {
  const { color } = useTheme();
  const paint = buttonPaint[variant];
  // An inverse button on a primary card does not dim: its label turns muted (`.btn--inverse[disabled]`).
  const inverseOff = disabled && variant === 'inverse';
  const labelColor: ColorToken = inverseOff ? 'on-primary-muted' : paint.label;
  const inactive = disabled || loading;
  // A small button's touch area reaches the touch size above and below it.
  const reach = height === 'lg' ? 0 : (size.touch - size['button-small']) / 2;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      {...(reach === 0 ? {} : { hitSlop: { top: reach, bottom: reach } })}
      cssInterop={false}
      style={({ pressed: down }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space['2'],
          // T259: a label longer than its button takes a second line and the button grows.
          minHeight: height === 'lg' ? size.button : size['button-small'],
          paddingVertical: space['1'],
          paddingHorizontal: space['button-inline'],
          borderWidth: border.hairline,
          borderStyle: paint.dashed === true ? 'dashed' : 'solid',
          borderRadius: radius.full,
          borderColor: paint.border === 'transparent' ? 'transparent' : color[paint.border],
          backgroundColor:
            paint.background === 'transparent' ? 'transparent' : color[paint.background],
        },
        layouts[layout],
        disabled && !inverseOff ? { opacity: opacity.disabled } : null,
        down ? pressed : null,
      ]}
    >
      {icon === undefined ? null : <Glyph size="button" {...icon} color={labelColor} />}
      <Words
        weight={MEDIUM.has(variant) ? 'medium' : 'bold'}
        cap={textCap.button}
        color={labelColor}
        align="center"
        style={{ flexShrink: 1, ...(loading ? { opacity: 0 } : {}) }}
      >
        {label}
      </Words>
      {loading ? (
        <View style={{ position: 'absolute', alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={color[labelColor]} />
        </View>
      ) : null}
    </Pressable>
  );
}

const iconPaint: Readonly<Record<NonNullable<IconButtonProps['variant']>, Paint>> = {
  plain: { background: 'transparent', border: 'transparent', label: 'text' },
  surface: { background: 'surface-raised', border: 'transparent', label: 'text', floats: true },
  quiet: { background: 'surface-raised', border: 'transparent', label: 'text-muted', floats: true },
  primary: { background: 'primary', border: 'transparent', label: 'on-primary' },
  muted: { background: 'transparent', border: 'transparent', label: 'text-muted' },
};

/** The touch area reaches the touch size around the drawn circle. */
export const ROUND_REACH = (size.touch - size['round-button']) / 2;

/** An icon button with a layout adjustment of its own (the back button's start margin). */
export function PressableIcon({
  icon,
  variant = 'plain',
  dot = false,
  disabled = false,
  accessibilityLabel,
  onPress,
  style,
}: IconButtonProps & { readonly style?: ViewStyle }) {
  const { color } = useTheme();
  const paint = iconPaint[variant];
  // A smaller circle (the chat's) reaches further, to the same touch size.
  const drawn = typeof style?.width === 'number' ? style.width : size['round-button'];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={Math.max(0, (size.touch - drawn) / 2)}
      cssInterop={false}
      style={({ pressed: down }) => [
        {
          width: size['round-button'],
          height: size['round-button'],
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: border.hairline,
          borderRadius: radius.full,
          borderColor: paint.border === 'transparent' ? 'transparent' : color[paint.border],
          backgroundColor:
            paint.background === 'transparent' ? 'transparent' : color[paint.background],
        },
        paint.floats === true ? { boxShadow: shadow('round', color) } : null,
        style,
        disabled ? { opacity: opacity.disabled } : null,
        down ? pressed : null,
      ]}
    >
      <Glyph {...icon} color={paint.label} />
      {dot ? (
        <View
          style={{
            position: 'absolute',
            top: space['2'],
            end: space['2'],
            width: size.dot,
            height: size.dot,
            borderRadius: radius.full,
            backgroundColor: color.active,
          }}
        />
      ) : null}
    </Pressable>
  );
}

export function IconButton(props: IconButtonProps) {
  return <PressableIcon {...props} />;
}

const linkPaint: Readonly<
  Record<NonNullable<TextLinkProps['variant']>, { color: ColorToken; weight: keyof typeof weight }>
> = {
  default: { color: 'primary-strong', weight: 'medium' },
  muted: { color: 'text-muted', weight: 'regular' },
  strong: { color: 'primary-strong', weight: 'bold' },
  danger: { color: 'danger', weight: 'medium' },
};

/**
 * InlineLink: T260: a link inside a running text, wrapping with its words; it takes the sentence's own
 * size and weight, and its colour alone tells it (`.lnk`). Drawn only inside a `Text`.
 */
export function InlineLink({
  label,
  onPress,
}: {
  readonly label: string;
  readonly onPress: Press;
}) {
  const { color } = useTheme();
  return (
    <NativeText
      accessibilityRole="link"
      onPress={onPress}
      style={{ color: color['primary-strong'] }}
    >
      {label}
    </NativeText>
  );
}

export function TextLink({
  label,
  variant = 'default',
  size: textSize = 'md',
  icon,
  tight = false,
  role = 'link',
  disabled = false,
  accessibilityLabel,
  onPress,
}: TextLinkProps) {
  const paint = disabled
    ? { ...linkPaint[variant], color: linkPaint.muted.color }
    : linkPaint[variant];
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? label}
      {...(disabled ? { accessibilityState: { disabled } } : {})}
      disabled={disabled}
      onPress={onPress}
      cssInterop={false}
      style={({ pressed: down }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          alignSelf: 'flex-start',
          gap: space['1'],
          minHeight: size.touch,
          minWidth: size.touch,
          // T260: the touch area reaches past the words on both sides, and the words stand on the edge.
          marginHorizontal: -space['2'],
          paddingHorizontal: space['2'],
        },
        tight ? { marginVertical: -space['3'] } : null,
        down ? pressed : null,
      ]}
    >
      <Words
        variant={textSize === 'sm' ? 'caption' : 'callout'}
        weight={paint.weight}
        color={paint.color}
      >
        {label}
      </Words>
      {icon === undefined ? null : <Glyph size="sm" {...icon} color={paint.color} />}
    </Pressable>
  );
}
