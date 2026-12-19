// 002:T231: the logo (the owner's «Ijazah Logo Concepts», copied into docs/design/redesign/logo/),
// the mark alone and the mark with the word, light and dark by the scheme, in both directions; and
// the draw-in of frame «الدخول: حركة الشعار» (`wla` in docs/design/redesign/app.js), played each
// time it mounts, the final logo at once with reduce-motion on.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from '@testing-library/react-native';

import { tokens } from '../tokens';
import { colour, inBothDirections, nodesOf, renderIn } from './__tests__/harness';
import { MARK_PATH } from './glyphs';
import { Logo } from './Logo';

// The system's reduced motion, as Reanimated reads it; off unless a case turns it on.
let mockReduced = false;
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  ...jest.requireActual<object>('react-native-reanimated'),
  useReducedMotion: () => mockReduced,
}));

// React Native's SVG shapes hand only the props they know to the native node, and the test renderer
// shows host nodes only, so the draw-in's values (Reanimated's test values on the shape) would not
// show. Here a path and a rect are host nodes with every prop they get; the rest is the library's.
jest.mock('react-native-svg', () => {
  const actual = jest.requireActual<Record<string, unknown>>('react-native-svg');
  const { createElement, forwardRef, useImperativeHandle } =
    jest.requireActual<typeof import('react')>('react');
  // Reanimated hands a new value to the shape's ref as well; the test value is what is read here.
  const host = (name: string) =>
    forwardRef((props: object, ref) => {
      useImperativeHandle(ref, () => ({ setNativeProps: () => undefined }));
      return createElement(name, props);
    });
  return { ...actual, __esModule: true, Path: host('RNSVGPath'), Rect: host('RNSVGRect') };
});

beforeEach(() => {
  mockReduced = false;
});

afterEach(() => {
  jest.useRealTimers();
});

const REPO = join(__dirname, '..', '..', '..', '..', '..');
const LOGOS = join(REPO, 'docs', 'design', 'redesign', 'logo');
const APP_JS = readFileSync(join(REPO, 'docs', 'design', 'redesign', 'app.js'), 'utf8');

/** The first drawing of a frame of the new look (`<key>:p=>…` in app.js; the old look's has none). */
function frameSvg(key: string): string {
  const line = APP_JS.split('\n').find((l) => l.startsWith(`${key}:p=>`) && l.includes('<svg'));
  const svg = line?.match(/<svg[\s\S]*?<\/svg>/)?.[0];
  if (svg === undefined) throw new Error(`no frame ${key}`);
  return svg;
}

/** The `d` of every `<path>` of `markup` whose attributes match `attrs`. */
function pathDs(markup: string, attrs: RegExp = /./): string[] {
  return [...markup.matchAll(/<path\b([^>]*)>/g)]
    .filter((m) => attrs.test(m[1] ?? ''))
    .map((m) => m[1]?.match(/\bd="([^"]*)"/)?.[1] ?? '');
}

const norm = (d: unknown) => String(d).replace(/\s+/g, ' ').trim();

/** The welcome's word «إجازة», the five glyphs the mock-up draws as outlines. */
const WORD_GLYPHS = pathDs(frameSvg('welcome')).slice(1).map(norm);
/** The draw-in's masks in the frame: the arch's two strokes, then the stand's two. */
const FRAME_STROKES = pathDs(frameSvg('wla'), /stroke="#fff"/).map(norm);

type Rendered = Awaited<ReturnType<typeof renderIn>>;
type Node = ReturnType<typeof nodesOf>[number];

/** The animated parts, each with its props as drawn now (Reanimated's test values included). */
function animatedOf(r: Rendered): Record<string, unknown>[] {
  return nodesOf(r)
    .filter((n) => n.props['jestAnimatedProps'] !== undefined)
    .map((n) => {
      const props = n.props['jestAnimatedProps'] as { value?: object };
      const style = n.props['jestAnimatedStyle'] as { value?: object } | undefined;
      return { ...n.props, ...props.value, ...style?.value };
    });
}

function under(node: Node): Node[] {
  const out: Node[] = [];
  const walk = (n: unknown) => {
    if (n === null || typeof n !== 'object') return;
    const host = n as Node;
    out.push(host);
    for (const child of host.children ?? []) walk(child);
  };
  for (const child of node.children ?? []) walk(child);
  return out;
}

const svgsOf = (r: Rendered) => nodesOf(r).filter((n) => n.type === 'RNSVGSvgView');
const masksOf = (r: Rendered) => nodesOf(r).filter((n) => n.type === 'RNSVGMask');
/** The shapes drawn, outside the masks. */
function shapesOf(r: Rendered): Node[] {
  const out: Node[] = [];
  const walk = (n: unknown) => {
    if (n === null || typeof n !== 'object') return;
    if (Array.isArray(n)) {
      for (const child of n) walk(child);
      return;
    }
    const host = n as Node;
    if (host.type === 'RNSVGMask') return;
    if (host.type === 'RNSVGPath') out.push(host);
    for (const child of host.children ?? []) walk(child);
  };
  walk(r.toJSON());
  return out;
}

/** The length of a stroke the frame draws as straight segments. */
function lengthOf(d: string): number {
  const points = [...d.matchAll(/[ML]\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/g)].map((m) => [
    Number(m[1]),
    Number(m[2]),
  ]);
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const [x0 = 0, y0 = 0] = points[i - 1] ?? [];
    const [x1 = 0, y1 = 0] = points[i] ?? [];
    total += Math.hypot(x1 - x0, y1 - y0);
  }
  return total;
}

/** How much of each mask stroke is still hidden: 1 before it starts, 0 once drawn. */
function hidden(r: Rendered): number[] {
  return animatedOf(r)
    .filter((part) => 'strokeDashoffset' in part)
    .map((part) => Number(part['strokeDashoffset']) / (1.05 * lengthOf(String(part['d']))));
}

/** The book's opening: its horizontal scale about the logo's middle. */
function bookScale(r: Rendered): number {
  const opening = animatedOf(r).find((part) => 'transform' in part);
  const transform = (opening?.['transform'] ?? []) as Record<string, number>[];
  return transform.find((t) => 'scaleX' in t)?.['scaleX'] ?? Number.NaN;
}

/** The word's wipe: the revealing band's start and width. */
function wipe(r: Rendered): { x: number; width: number } {
  const band = animatedOf(r).find((part) => 'width' in part && 'x' in part) ?? {};
  return { x: Number(band['x']), width: Number(band['width']) };
}

async function flush(ms: number): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
  });
}

function fakeClock(): void {
  jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
}

describe('Logo, the sources', () => {
  it('keeps the four logos as SVG, the mark the app draws, green by the scheme', () => {
    const light = { MushafLight: false, MushafWordLight: true };
    const dark = { MushafDark: false, MushafWordDark: true };
    for (const [files, fill] of [
      [light, tokens.color.light.primary],
      [dark, tokens.color.dark['primary-strong']],
    ] as const) {
      for (const [name, worded] of Object.entries(files)) {
        const svg = readFileSync(join(LOGOS, `${name}.svg`), 'utf8');
        const mark = [...svg.matchAll(/<path fill="([^"]*)" fill-rule="evenodd" d="([^"]*)"/g)];
        expect(mark).toHaveLength(1);
        expect(mark[0]?.[1]?.toLowerCase()).toBe(fill);
        expect(norm(mark[0]?.[2])).toBe(norm(MARK_PATH));
        expect(svg.includes('>إجازة</text>')).toBe(worded);
      }
    }
    expect(WORD_GLYPHS).toHaveLength(5);
    expect(FRAME_STROKES).toHaveLength(4);
  });
});

describe('Logo, at rest', () => {
  for (const scheme of ['light', 'dark'] as const) {
    const fill = scheme === 'light' ? colour('light', 'primary') : colour('dark', 'primary-strong');

    it(`draws the mark with the word «إجازة» in the ${scheme} scheme's green`, async () => {
      await inBothDirections(
        () => <Logo variant="word" size={150} />,
        (r) => {
          const [svg, ...more] = svgsOf(r);
          expect(more).toHaveLength(0);
          expect(svg?.props['fill']).toBe(fill);
          // The frame's box (`viewBox="224 173 1600 1600"`).
          expect([
            svg?.props['minX'],
            svg?.props['minY'],
            svg?.props['vbWidth'],
            svg?.props['vbHeight'],
          ]).toEqual([224, 173, 1600, 1600]);
          expect(shapesOf(r).map((n) => norm(n.props['d']))).toEqual([
            norm(MARK_PATH),
            ...WORD_GLYPHS,
          ]);
          expect(masksOf(r)).toHaveLength(0);
        },
        scheme,
      );
    });

    it(`draws the mark alone in the ${scheme} scheme's green`, async () => {
      await inBothDirections(
        () => <Logo variant="mark" size={84} />,
        (r) => {
          const svgs = svgsOf(r);
          expect(svgs).toHaveLength(1);
          expect(svgs[0]?.props['fill']).toBe(fill);
          expect(shapesOf(r).map((n) => norm(n.props['d']))).toEqual([norm(MARK_PATH)]);
        },
        scheme,
      );
    });
  }

  it('is the size it is given, square, and hidden from the screen reader', async () => {
    await inBothDirections(
      () => <Logo variant="word" size={150} />,
      (r) => {
        const svg = svgsOf(r)[0] as Node;
        expect([svg.props['bbWidth'], svg.props['bbHeight']]).toEqual([150, 150]);
        const hiding = nodesOf(r).find(
          (n) =>
            n.props['importantForAccessibility'] === 'no-hide-descendants' &&
            n.props['accessibilityElementsHidden'] === true,
        );
        expect(hiding !== undefined && under(hiding).some((n) => n.type === 'RNSVGSvgView')).toBe(
          true,
        );
      },
    );
  });
});

describe('Logo, the draw-in («الدخول: حركة الشعار»)', () => {
  it('draws the arch, then the stand, opens the book, then wipes the word in, as the frame times it', async () => {
    fakeClock();
    await inBothDirections(
      () => <Logo variant="word" size={150} animated />,
      async (r) => {
        // The frame's strokes reveal the mark's arch and stand.
        const strokes = masksOf(r).flatMap((mask) =>
          under(mask)
            .filter((n) => n.type === 'RNSVGPath')
            .map((n) => norm(n.props['d'])),
        );
        expect(strokes).toEqual(FRAME_STROKES);
        // The mark's parts together are the logo's mark.
        const parts = shapesOf(r).map((n) => norm(n.props['d']));
        const markParts = parts.filter((d) => !WORD_GLYPHS.includes(d));
        expect(markParts).toHaveLength(3);
        expect(markParts.flatMap((d) => d.split(/(?=M )/).map(norm)).sort()).toEqual(
          norm(MARK_PATH)
            .split(/(?=M )/)
            .map(norm)
            .sort(),
        );
        expect(parts.filter((d) => WORD_GLYPHS.includes(d))).toEqual(WORD_GLYPHS);
        // At the start nothing shows.
        expect(hidden(r).map((h) => Math.round(h * 100) / 100)).toEqual([1, 1, 1, 1]);
        expect(bookScale(r)).toBe(0);
        expect(wipe(r)).toEqual({ x: 1420, width: 0 });
        // 800 ms: the arch drawn (100–750), the stand on its way (550–1050), the book shut.
        await flush(800);
        const [a1, a2, s1, s2] = hidden(r);
        expect([a1, a2]).toEqual([0, 0]);
        expect(s1).toBeGreaterThan(0);
        expect(s1).toBeLessThan(1);
        expect(s2).toBe(s1);
        expect(bookScale(r)).toBe(0);
        // 1200 ms: the book opening (950–1450), the word not yet (1350–1900).
        await flush(400);
        expect(bookScale(r)).toBeGreaterThan(0);
        expect(bookScale(r)).toBeLessThan(1);
        expect(wipe(r).width).toBe(0);
        // 1600 ms: the word wiping in from the reading start.
        await flush(400);
        expect(wipe(r).width).toBeGreaterThan(0);
        expect(wipe(r).width).toBeLessThan(820);
        // 2100 ms: the whole logo, and it stays.
        await flush(500);
        expect(hidden(r)).toEqual([0, 0, 0, 0]);
        expect(bookScale(r)).toBe(1);
        expect(wipe(r)).toEqual({ x: 600, width: 820 });
        await flush(5000);
        expect(hidden(r)).toEqual([0, 0, 0, 0]);
      },
    );
  });

  it('plays again each time it mounts', async () => {
    fakeClock();
    const first = await renderIn('rtl', <Logo variant="mark" size={150} animated />);
    await flush(2100);
    expect(bookScale(first)).toBe(1);
    await first.unmount();
    const again = await renderIn('rtl', <Logo variant="mark" size={150} animated />);
    expect(bookScale(again)).toBe(0);
    expect(hidden(again).map((h) => Math.round(h * 100) / 100)).toEqual([1, 1, 1, 1]);
    // The mark alone has no word to wipe.
    expect(nodesOf(again).some((n) => n.type === 'RNSVGRect')).toBe(false);
    await again.unmount();
  });

  it('with reduce-motion on, draws the final logo at once, nothing moving', async () => {
    mockReduced = true;
    fakeClock();
    for (const scheme of ['light', 'dark'] as const) {
      await inBothDirections(
        () => <Logo variant="word" size={150} animated />,
        async (r) => {
          const check = () => {
            expect(animatedOf(r)).toHaveLength(0);
            expect(masksOf(r)).toHaveLength(0);
            expect(svgsOf(r)).toHaveLength(1);
            expect(shapesOf(r).map((n) => norm(n.props['d']))).toEqual([
              norm(MARK_PATH),
              ...WORD_GLYPHS,
            ]);
          };
          check();
          await flush(2100);
          check();
        },
        scheme,
      );
    }
  });
});
