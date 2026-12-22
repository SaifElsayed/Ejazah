import { createContext, useContext } from 'react';
import { Text as NativeText, type TextStyle as NativeTextStyle } from 'react-native';

import { useLocale } from '../../i18n';
import { type FontFace, fontFamily } from '../fonts';
import { type ColorToken, type TextStyle as Ramp } from '../tokens';
import { useTheme } from '../theme';
import { capOf, toneColor, type, weight as weights } from './style';
import type { Content, Tone } from './types';

/**
 * Text: every run of text on a screen. Picks the Arabic or Latin face from the active locale and
 * the Quranic face for `ayah`; no screen sets a font family, a size or a colour (R-MOBILE-4).
 * T196: the face is drawn by its loaded name at the weight (design/fonts.ts); an LTR run inside
 * Arabic is Latin (design.md, `.ltr`), and Amiri Quran is only ever `ayah`.
 * Design: `.text-*`, `.tone-*`, `.ltr` in components.css.
 */
export interface TextProps {
  /** How far it follows the phone's text size, when not its step's own (`capOf`): 1 in a drawn shape. */
  readonly cap?: number;
  /** The ramp (T258, the mock-up's): display 24, title-1 20 (a page's title), title-2 18, title-3 and headline 16, body and body-lg 14, callout 13, caption 12, micro 11, ayah 24; T198 (ADR 0030 D1): a card's title 15 and body 13, the hero's day 18 and time 15; the code's digit 22; T261: a chat message, small 13 and large 17. */
  readonly variant?:
    | 'display'
    | 'title-1'
    | 'title-2'
    | 'title-3'
    | 'headline'
    | 'body-lg'
    | 'body'
    | 'callout'
    | 'caption'
    | 'micro'
    | 'ayah'
    | 'card-title'
    | 'card-body'
    | 'hero-day'
    | 'hero-time'
    | 'code'
    | 'chat-small'
    | 'chat-large';
  readonly weight?: 'regular' | 'medium' | 'bold';
  readonly tone?: Tone;
  readonly align?: 'start' | 'center' | 'end';
  /** An LTR run inside Arabic: an email, a certificate number, an order reference. Isolated, never mirrored. */
  readonly ltr?: boolean;
  readonly numberOfLines?: number;
  /** 002:T237: a price struck through beside «مجانًا» (`sfree`'s `<s>`). */
  readonly strike?: boolean;
  readonly children: Content;
}

/** The steps of the ramp that are bold unless a weight is given (`.text-display` to `.text-headline`). */
const BOLD_BY_DEFAULT: ReadonlySet<Ramp> = new Set([
  'display',
  'title-1',
  'title-2',
  'title-3',
  'headline',
  'hero-day',
  'hero-time',
]);

// Unicode's isolates: the run is laid out on its own, left to right, inside either direction.
const LEFT_TO_RIGHT_ISOLATE = '⁦';
const POP_DIRECTIONAL_ISOLATE = '⁩';

/** Whether what is drawn lies in a card (T258). */
export const InCard = createContext(false);

/** Inside a card a headline is the card's title, 15, and the body its body, 13 (`.card`, T198). */
const CARD_STEP: Partial<Record<Ramp, Ramp>> = { headline: 'card-title', body: 'card-body' };

/** The face of `font.family` a run draws in: Quranic for ayah, else by the run's script. */
function faceOf(variant: Ramp, ltr: boolean, arabic: boolean): FontFace {
  if (variant === 'ayah') return 'quran';
  return arabic && !ltr ? 'arabic' : 'latin';
}

const alignments: Readonly<Record<NonNullable<TextProps['align']>, NativeTextStyle>> = {
  // `auto` is the start of the reading direction; `end` moves the run to the end of its row, since
  // React Native's `textAlign` has no logical end (R-MOBILE-5).
  start: { textAlign: 'auto' },
  center: { textAlign: 'center' },
  end: { alignSelf: 'flex-end' },
};

/** The text a primitive draws in a semantic colour of its own; screens use `Text`. */
export function Words({
  variant = 'body',
  weight,
  color,
  align = 'start',
  ltr = false,
  numberOfLines,
  strike = false,
  cap,
  style,
  accessibilityRole,
  onPress,
  children,
}: Omit<TextProps, 'tone'> & {
  readonly color: ColorToken;
  readonly style?: NativeTextStyle;
  /** A link inside a running text (`InlineLink`). */
  readonly accessibilityRole?: 'link';
  readonly onPress?: () => void;
}) {
  const theme = useTheme();
  const face = faceOf(variant, ltr, useLocale() === 'ar');
  const chosen = weight ?? (BOLD_BY_DEFAULT.has(variant) ? 'bold' : 'regular');
  const isolated =
    ltr && (typeof children === 'string' || typeof children === 'number')
      ? `${LEFT_TO_RIGHT_ISOLATE}${children}${POP_DIRECTIONAL_ISOLATE}`
      : children;
  return (
    <NativeText
      {...(numberOfLines === undefined ? {} : { numberOfLines })}
      {...(onPress === undefined ? {} : { onPress })}
      {...(accessibilityRole === undefined ? {} : { accessibilityRole })}
      maxFontSizeMultiplier={cap ?? capOf(variant)}
      style={[
        type(variant),
        // T258: React Native cuts a text at its own box, and an Arabic letter reaches below the design's
        // line: the dots of «حسابي» were cut.
        { overflow: 'visible' },
        {
          fontFamily: fontFamily(face, chosen),
          fontWeight: weights[chosen],
          color: theme.color[color],
        },
        alignments[align],
        ltr ? { writingDirection: 'ltr' } : null,
        strike ? { textDecorationLine: 'line-through' } : null,
        style,
      ]}
    >
      {isolated}
    </NativeText>
  );
}

/** Text in a tone of the ramp. */
export function Text({ tone = 'default', variant = 'body', ...props }: TextProps) {
  const step = (useContext(InCard) ? CARD_STEP[variant] : undefined) ?? variant;
  // The weight stays the step's that was asked for: a card's title is bold as a headline is.
  const weight = props.weight ?? (BOLD_BY_DEFAULT.has(variant) ? 'bold' : 'regular');
  return <Words {...props} variant={step} weight={weight} color={toneColor[tone]} />;
}
