// 002:T231 (diff A §5; ADR 0030 D1, D4): the logo, as the owner's «Ijazah Logo Concepts» draws it
// (copied as SVG into docs/design/redesign/logo/): the mihrab and the mushaf (`variant="mark"`), or
// with the word «إجازة» inside the arch (`variant="word"`); green by the scheme, the light logo's
// (`primary`) on light and the dark logo's (green 400, dark's `primary-strong`) on dark. The mark is
// the logo's path (`MARK_PATH`, the same in the four files); the word is the mock-up's outline of it
// (`welcome` in docs/design/redesign/app.js), as the files set it in Amiri bold, a face the app
// does not ship. The box is the frame's (`viewBox="224 173 1600 1600"`).
//
// `animated`: frame «الدخول: حركة الشعار» (`wla`), played once each time the logo mounts, on its own
// clock (the frame's 5 s loop, its fade-out at the end left out): the arch drawn from its top by
// two strokes (0.02–0.15), the stand by two more (0.11–0.21), the book opened from its middle
// (0.19–0.29), then the word wiped in from the reading start (0.27–0.38). React Native's SVG has no
// `pathLength`, so a stroke's dash is its own length. With reduce-motion on, the final logo at once.
import { useEffect, useId } from 'react';
import { View } from 'react-native';
import Reanimated, {
  Easing,
  type EasingFunction,
  type EasingFunctionFactory,
  type SharedValue,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, G, LinearGradient, Mask, Path, Rect, Stop } from 'react-native-svg';

import { useTheme } from '../theme';
import { MARK_PATH } from './glyphs';

/** Logo: the mark alone or with the word, `size` across, drawn in at mount when `animated`. */
export interface LogoProps {
  readonly variant: 'mark' | 'word';
  readonly size: number;
  readonly animated?: boolean;
}

const VIEW_BOX = { x: 224, y: 173, size: 1600 } as const;
const VIEW_BOX_TEXT = `${VIEW_BOX.x} ${VIEW_BOX.y} ${VIEW_BOX.size} ${VIEW_BOX.size}`;

// The mark's five outlines: the arch, the book's three and the stand (the frame's three parts).
const OUTLINES = MARK_PATH.split(/(?=M )/).map((d) => d.trim());
const ARCH = OUTLINES[0] ?? '';
const STAND = OUTLINES[2] ?? '';
const BOOK = [OUTLINES[1], OUTLINES[3], OUTLINES[4]].join(' ');

// The frame's strokes (`lgMa`, `lgMs`), each from the arch's top down one side, and from the
// stand's top across.
const ARCH_STROKES = [
  'M1022 254 L1015 266 L1007 278 L998 288 L978 308 L952 329 L923 348 L897 361 L870 373 L844 385 L818 396 L794 409 L772 422 L751 436 L730 451 L712 468 L696 487 L683 506 L671 527 L663 548 L634 599 L610 607 L588 616 L567 628 L548 644 L532 661 L517 680 L506 700 L497 723 L491 746 L487 770 L486 795 L486 824 L485 852 L485 880 L485 909 L485 937 L485 965 L485 992 L485 1021 L485 1049 L485 1077 L485 1106 L485 1134 L485 1162 L485 1192 L485 1220 L485 1249 L477 1291 L471 1316 L465 1340 L459 1366 L456 1384',
  'M1028 254 L1035 266 L1043 278 L1052 288 L1072 308 L1098 329 L1127 348 L1153 361 L1180 373 L1206 385 L1232 396 L1256 409 L1278 422 L1299 436 L1320 451 L1338 468 L1354 487 L1367 506 L1379 527 L1387 548 L1416 599 L1440 607 L1462 616 L1483 628 L1502 644 L1518 661 L1533 680 L1544 700 L1553 723 L1559 746 L1563 770 L1564 795 L1564 824 L1565 852 L1565 880 L1565 909 L1565 937 L1565 965 L1565 992 L1565 1021 L1565 1049 L1565 1077 L1565 1106 L1565 1134 L1565 1162 L1565 1192 L1565 1220 L1565 1249 L1573 1291 L1579 1316 L1585 1340 L1591 1366 L1594 1384',
] as const;
const STAND_STROKES = [
  'M615 1185 L495 1395 L1500 1765',
  'M1433 1185 L1553 1395 L548 1765',
] as const;
const WORD_GLYPHS = [
  {
    x: 0,
    d: 'M 0 0m 14.9 33.7q 2.6 1.7 5.7 -0.1q 6.9 -4 9.3 -10.4q 2.4 -6.4 0.8 -13.2q -3.2 -13.7 -14.2 -13.9q -7.8 0 -9.8 5.6q -2 5.7 0.4 14.3q 2.5 8.9 6.7 14.6q 0.2 2.6 1.1 3.1Z m 10.9 -21.5q -3.7 5.8 -9.8 6q -2.7 0.2 -3.9 -2.1q -3.3 -6 5.2 -6q 5.5 0 8.5 2.1Z m -5.1 49.5q 0.6 0.8 1.7 0.5q 2 -0.7 3.9 -1.8q 1.9 -1.1 3.5 -2.5q 0.8 -0.8 0.3 -1.8l -4.8 -7.6q -0.8 -1.1 -1.8 -0.2q -0.4 0.4 -1.75 1.25q -1.35 0.85 -3.55 2.15l -3.3 -5.4q -0.7 -1 -1.8 -0.2q -0.5 0.4 -2.35 1.5q -1.85 1.1 -4.95 3q -1.1 0.6 -0.3 1.7l 4.8 7.2q 0.6 0.8 1.7 0.5q 3 -1 5.6 -2.9l 3.1 4.6Z',
  },
  {
    x: 36.9,
    d: 'M 0 0m 23.7 29.5q 0.2 0.9 0.7 1.1q 1.1 0.3 3.2 -2.3q 1.6 -1.9 3 -4.7q 1.4 -2.8 2.4 -6.6q 4.7 -16.8 -6 -30.6q -6.2 -8 -15.2 -10.4q -3.3 -0.9 -5.6 0.2q -4.4 1.9 -7.85 3.45q -3.45 1.55 -5.95 2.75q -1.6 0.9 -1.1 2q 0.6 1.2 2.2 0.8q 6.8 -2 10.8 -1q 4.3 1.1 11 5.1q 11.8 7.1 14.3 13.8q 0.1 0.2 0.1 0.6q -0.9 4.7 -8.5 12.6q -0.7 0.7 -0.4 1.9l 2.9 11.3Z m -9.9 29.9q 0.6 0.8 1.7 0.5q 2 -0.7 3.85 -1.8q 1.85 -1.1 3.45 -2.5q 0.8 -0.8 0.3 -1.8l -4.8 -7.6q -0.7 -1 -1.8 -0.2q -1 0.8 -7.2 4.5q -1.1 0.7 -0.4 1.7l 4.9 7.2Z',
  },
  {
    x: 76.8,
    d: 'M 0 0m 7.9 72.5q 2 3.5 2.5 -0.7q 2.1 -18.6 2.4 -34q 0.3 -15.6 0.6 -18.9q 0.4 -7.8 9.5 -8.4q 3.1 -0.2 3.5 -3q 0.1 -0.5 0.05 -1.45q -0.05 -0.95 -0.25 -2.25q -0.4 -2.4 -1.1 -3.9q -0.6 -1.4 -2.2 -1.4q -14.1 0 -15 13.6q -0.2 3.1 -0.4 8.4q -0.2 5.3 -0.4 12.7q -0.2 6.8 -1.05 14q -0.85 7.2 -2.35 14.9q -0.5 2.6 0.5 4.1l 3.7 6.3Z',
  },
  {
    x: 99.7,
    d: 'M 0 0m 31.7 23.8q 2 -0.9 4.65 -1.8q 2.65 -0.9 6.05 -1.7q 6.7 -1.6 12.1 -1.5q 2.8 -0.1 1.1 -3.6l -3.1 -6q -1 -2.1 -2.9 -1.9q -2.6 0.3 -5.55 0.1q -2.95 -0.2 -6.25 -0.7q -3.3 -0.5 -6.2 -1.25q -2.9 -0.75 -5.5 -1.55q -7.5 -2.5 -12.2 -3.8q -4.7 -1.3 -6.7 -1.5q -1.9 -0.1 -3.5 -0.15q -1.6 -0.05 -2.9 0.05l -1.3 0.2v 11.1q 0.9 4.2 6.1 11.9q 5.3 7.9 10.4 7.6q 2 -0.1 5.9 -1.5q 3.9 -1.4 9.8 -4Z m -7.4 -9.2q -5.4 2.6 -11.3 2.6q -6.1 0 -9.3 -6.5q 4 0.2 9.15 1.15q 5.15 0.95 11.45 2.75Z m 2.8 -22.3q 0.6 0.8 1.7 0.5q 2 -0.7 3.85 -1.8q 1.85 -1.1 3.45 -2.5q 0.8 -0.8 0.3 -1.8l -4.8 -7.6q -0.7 -1 -1.8 -0.2q -1 0.8 -7.2 4.5q -1.1 0.7 -0.4 1.7l 4.9 7.2Z',
  },
  {
    x: 160.3,
    d: 'M 0 0m 9.9 69.2q 2 4.3 2.6 -2l 2.4 -24.4q 3 -32.8 -1.4 -41.3q -1 -1.8 -1.9 -1.5q -1 0.3 -0.9 4.8q 0.1 3.8 -0.8 12.55q -0.9 8.75 -2.7 22.25l -2.1 16.6q -0.3 2.1 0.6 4.1l 4.2 8.9Z m 13.7 -93.4q -5.3 -1 -7.6 -1.8q -2.3 -0.8 -8.3 -3.4q -1.8 -0.8 -2.8 0.7q -1.4 2.3 3 5.3q -2.9 1.8 -3.4 4.1q -0.8 4.4 3.6 10.4q 4.4 6.1 9.5 5.6q 3.7 -0.3 3.4 -3.9q -0.1 -1.8 -0.55 -3.05q -0.45 -1.25 -0.95 -2.05q -1.2 -1.7 -1.5 -1.9q -1.4 -1 -2.5 0.5q -1.1 1.6 -2.6 1.7q -1.6 0.1 -2.4 -0.8q -0.7 -0.9 0 -1.6q 3.1 -2.9 9.3 -3.1q 1.1 0 3 0.4q 1.1 0.2 1.8 0.35q 0.7 0.15 1.2 0.15q 1 0 1.7 -1q 0.5 -0.9 0.2 -1.8q -2.1 -4.3 -4.1 -4.8Z',
  },
] as const;

/** The word's glyphs as the frame sets them: `translate(687.3 774) scale(3.7)`, then flipped. */
const WORD_PLACE = 'translate(687.3 774) scale(3.7)';
const WORD_FLIP = 'matrix(1 0 0 -1 0 64.6)';
/** The wipe's band (`lgMw`): from x 1420, 0 wide, to x 600, 820 wide. */
const WIPE = { y: 700, height: 400, from: 1420, width: 820 } as const;

/** A mask's white is its opacity, not a colour drawn. */
const MASK_OPAQUE = 'white';
/** A stroke waits this far past its start (the frame's `stroke-dashoffset` 1.05 of a dash). */
const HIDDEN = 1.05;
const FRAME_MS = 5000;

interface Stage {
  readonly from: number;
  readonly to: number;
  readonly easing: EasingFunction | EasingFunctionFactory;
}
const DRAW = Easing.bezier(0.45, 0, 0.25, 1);
const STAGES = {
  arch: { from: 0.02, to: 0.15, easing: DRAW },
  stand: { from: 0.11, to: 0.21, easing: DRAW },
  book: { from: 0.19, to: 0.29, easing: Easing.bezier(0.2, 0.6, 0.3, 1) },
  word: { from: 0.27, to: 0.38, easing: Easing.linear },
} as const satisfies Record<string, Stage>;

/** The length of a stroke drawn as straight segments. */
function lengthOf(d: string): number {
  const points = [...d.matchAll(/[ML]\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/g)].map(
    (m) => [Number(m[1]), Number(m[2])] as const,
  );
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1] ?? [0, 0];
    const [x1, y1] = points[i] ?? [0, 0];
    total += Math.hypot(x1 - x0, y1 - y0);
  }
  return total;
}

const AnimatedPath = Reanimated.createAnimatedComponent(Path);
const AnimatedRect = Reanimated.createAnimatedComponent(Rect);

export function Logo({ variant, size, animated = false }: LogoProps) {
  const { scheme, color } = useTheme();
  const reduced = useReducedMotion();
  const green = scheme === 'dark' ? color['primary-strong'] : color.primary;
  const worded = variant === 'word';
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size }}
    >
      {animated && !reduced ? (
        <DrawIn size={size} green={green} worded={worded} />
      ) : (
        <Svg width={size} height={size} viewBox={VIEW_BOX_TEXT} fill={green}>
          <Path d={MARK_PATH} fillRule="evenodd" />
          {worded ? <Word /> : null}
        </Svg>
      )}
    </View>
  );
}

function Word() {
  return (
    <G transform={WORD_PLACE}>
      <G transform={WORD_FLIP}>
        {WORD_GLYPHS.map((glyph) => (
          <Path key={glyph.x} transform={`translate(${glyph.x} 0)`} d={glyph.d} />
        ))}
      </G>
    </G>
  );
}

/** A stage's progress, 0 to 1 on the frame's clock, started as the logo mounts. */
function useStage(stage: Stage): SharedValue<number> {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withDelay(
      stage.from * FRAME_MS,
      withTiming(1, { duration: (stage.to - stage.from) * FRAME_MS, easing: stage.easing }),
    );
  }, [progress, stage]);
  return progress;
}

function DrawIn({
  size,
  green,
  worded,
}: {
  readonly size: number;
  readonly green: string;
  readonly worded: boolean;
}) {
  // Each logo's own masks: two on a screen must not share an id.
  const id = useId().replace(/[^A-Za-z0-9]/g, '');
  const arch = useStage(STAGES.arch);
  const stand = useStage(STAGES.stand);
  const book = useStage(STAGES.book);
  const word = useStage(STAGES.word);
  const band = useAnimatedProps(() => ({
    x: WIPE.from - WIPE.width * word.value,
    width: WIPE.width * word.value,
  }));
  // The book opens about the box's middle, which is the middle of this layer.
  const opening = useAnimatedStyle(() => ({ transform: [{ scaleX: book.value }] }));
  const maskBox = { x: VIEW_BOX.x, y: VIEW_BOX.y, width: VIEW_BOX.size, height: VIEW_BOX.size };
  return (
    <>
      <Svg width={size} height={size} viewBox={VIEW_BOX_TEXT} fill={green}>
        <Defs>
          <Mask id={`${id}a`} maskUnits="userSpaceOnUse" {...maskBox}>
            {ARCH_STROKES.map((d) => (
              <Stroke key={d} d={d} width={150} shown={arch} />
            ))}
          </Mask>
          <Mask id={`${id}s`} maskUnits="userSpaceOnUse" {...maskBox}>
            {STAND_STROKES.map((d) => (
              <Stroke key={d} d={d} width={210} shown={stand} />
            ))}
          </Mask>
          {worded ? (
            <>
              <LinearGradient id={`${id}g`} x1="0" x2="1">
                <Stop offset="0" stopColor={MASK_OPAQUE} stopOpacity={0} />
                <Stop offset="0.14" stopColor={MASK_OPAQUE} />
              </LinearGradient>
              <Mask id={`${id}w`} maskUnits="userSpaceOnUse" {...maskBox}>
                <AnimatedRect
                  y={WIPE.y}
                  height={WIPE.height}
                  fill={`url(#${id}g)`}
                  animatedProps={band}
                />
              </Mask>
            </>
          ) : null}
        </Defs>
        <Path d={ARCH} fillRule="evenodd" mask={`url(#${id}a)`} />
        <Path d={STAND} fillRule="evenodd" mask={`url(#${id}s)`} />
        {worded ? (
          <G mask={`url(#${id}w)`}>
            <Word />
          </G>
        ) : null}
      </Svg>
      <Reanimated.View
        style={[{ position: 'absolute', top: 0, start: 0, width: size, height: size }, opening]}
      >
        <Svg width={size} height={size} viewBox={VIEW_BOX_TEXT} fill={green}>
          <Path d={BOOK} fillRule="evenodd" />
        </Svg>
      </Reanimated.View>
    </>
  );
}

/** One of the frame's revealing strokes, hidden until `shown` draws it from its start. */
function Stroke({
  d,
  width,
  shown,
}: {
  readonly d: string;
  readonly width: number;
  readonly shown: SharedValue<number>;
}) {
  const length = lengthOf(d);
  const drawn = useAnimatedProps(() => ({
    strokeDashoffset: HIDDEN * length * (1 - shown.value),
  }));
  return (
    <AnimatedPath
      d={d}
      fill="none"
      stroke={MASK_OPAQUE}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={[length, 2 * length]}
      animatedProps={drawn}
    />
  );
}
