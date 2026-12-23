// T197 (ADR 0030 D1, D2; docs/design/design.md as amended): the token contract of the new look.
// `tokens.json` carries the sizes measured on the Claude app (the main button 44, the small button
// 36 with the 44 touch area kept, the list row 46, the tab bar 58; card size «A»; the hero and the
// stacked cards a quarter smaller), the code box's and the focused field's borders, the small
// menu's edge and its light-mode shadow, and one colour more: a lighter red for dark mode only,
// at least 4.5:1 on the dark surfaces (the dark red read 3.1:1). Nothing else is added to the palette.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

type Node = string | { readonly [key: string]: Node };

const source = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', 'tokens.json'), 'utf8'),
) as Record<string, Node>;

/** The token at a dotted path, aliases followed (`{palette.red.700}`); undefined when there is none. */
function token(path: string, seen: readonly string[] = []): string | undefined {
  const value = path
    .split('.')
    .reduce<Node | undefined>(
      (node, key) => (typeof node === 'object' ? node[key] : undefined),
      source,
    );
  if (typeof value !== 'string') return undefined;
  const alias = /^\{(.+)\}$/.exec(value)?.[1];
  if (alias === undefined) return value;
  if (seen.includes(alias)) throw new Error(`alias cycle through ${alias}`);
  return token(alias, [...seen, alias]);
}

/** The keys of a group, documentation keys left out. */
function keys(path: string): string[] {
  const group = path
    .split('.')
    .reduce<Node | undefined>(
      (node, key) => (typeof node === 'object' ? node[key] : undefined),
      source,
    );
  return typeof group === 'object' ? Object.keys(group).filter((key) => !key.startsWith('$')) : [];
}

/** WCAG 2.2 relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
  const channel = (offset: number): number => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG 2.2 contrast ratio of two `#rrggbb` colours. */
function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

describe('the sizes measured on the Claude app', () => {
  it('give the main button 44, the small button 36 within the 44 touch area, the list row 46, the tab bar 58', () => {
    expect(token('size.button')).toBe('44px');
    expect(token('size.button-small')).toBe('36px');
    expect(token('size.touch')).toBe('44px');
    expect(token('size.row')).toBe('46px');
    expect(token('layout.tabbar-capsule')).toBe('58px');
  });

  it('give every card size «A»: padding 12 × 14, title 15, body 13, avatar 40, search field 40', () => {
    expect(token('space.card-block')).toBe('12px');
    expect(token('space.card-inline')).toBe('14px');
    expect(token('text.card-title.size')).toBe('15px');
    expect(token('text.card-body.size')).toBe('13px');
    expect(token('media.card-avatar')).toBe('40px');
    expect(token('size.search-field')).toBe('40px');
  });

  it('give the hero and the stacked cards a quarter smaller: day 18, time 15, the stacked card and its date tile', () => {
    expect(token('text.hero-day.size')).toBe('18px');
    expect(token('text.hero-time.size')).toBe('15px');
    expect(token('space.stack-block')).toBe('10px');
    expect(token('size.date-tile')).toBe('40px');
    expect(token('size.date-tile-height')).toBe('42px');
  });
});

describe('the borders', () => {
  it('draw the code box in a medium grey 1.5 and the active box in green 2', () => {
    expect(token('border-width.code')).toBe('1.5px');
    expect(token('border-width.code-active')).toBe('2px');
    expect(token('color.light.border-code')).toBe(token('palette.neutral.400'));
    expect(token('color.dark.border-code')).toBe(token('palette.neutral.600'));
  });

  it('draw the focused field with one green border', () => {
    expect(token('border-width.field-focus')).toBe('2px');
  });

  it('give the small menu a thin edge in both schemes and a light-mode shadow', () => {
    expect(token('border-width.menu')).toBe('1px');
    expect(token('color.light.border-menu')).toBe(token('palette.neutral.150'));
    expect(token('color.dark.border-menu')).toBe(token('palette.neutral.700'));
    expect(token('shadow.menu')).toBe('0 6px 18px rgba(28, 28, 26, 0.12)');
  });

  it('give the floating tab bar its light line, seen on the dark bar and soft on the light one (T270)', () => {
    expect(token('color.light.border-bar')).toBe('#dcdcd8');
    expect(token('color.dark.border-bar')).toBe('#4f4f4a');
    // The bar on the phone's dark scheme is neutral 800; the line of the Claude app's bar is 1.7:1.
    const bar = token('phone.color.dark.surface-raised') ?? token('palette.neutral.800') ?? '';
    expect(contrast(token('color.dark.border-bar') ?? '', bar)).toBeGreaterThanOrEqual(1.6);
    // The open home's circle is green, its line a step deeper on light and lighter on dark.
    expect(token('color.light.border-bar-lit')).toBe(token('palette.green.700'));
    expect(token('color.dark.border-bar-lit')).toBe('#84d2aa');
    expect(token('shadow.bar')).toBe('0 8px 30px var(--color-shadow-float)');
  });
});

describe('the colours', () => {
  const darkSurfaces = ['bg', 'surface', 'surface-raised', 'surface-strong'] as const;

  it('give dark mode a red of at least 4.5:1 on color.dark.surface and on every dark surface', () => {
    const red = token('color.dark.danger') ?? '';
    expect(contrast(red, token('color.dark.surface') ?? '')).toBeGreaterThanOrEqual(4.5);
    for (const surface of darkSurfaces) {
      expect(contrast(red, token(`color.dark.${surface}`) ?? '')).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keep the lighter red in dark mode only: light keeps its red and no light colour is it', () => {
    expect(token('color.light.danger')).toBe(token('palette.red.700'));
    const red = token('color.dark.danger');
    for (const name of keys('color.light')) expect(token(`color.light.${name}`)).not.toBe(red);
  });

  it('add no colour but reds, one orange and the two lines of the bar: the palette is the old one plus red 400, for a danger edge 200 and 900 (T258), orange 400 for the room’s unread dot (T267), and green 300 and neutral 650 for the bar’s line in dark (T270)', () => {
    expect(keys('palette.red')).toEqual(['50', '200', '400', '600', '700', '900']);
    expect(keys('palette.green')).toEqual(['50', '100', '200', '300', '400', '600', '700']);
    expect(keys('palette.gold')).toEqual(['50', '100', '200', '500', '800']);
    expect(keys('palette.orange')).toEqual(['50', '200', '400', '800']);
    expect(keys('palette.neutral')).toHaveLength(16);
    expect(keys('palette')).toEqual(['green', 'gold', 'neutral', 'orange', 'red', 'google']);
  });
});

// R1 T202 (ADR 0030 D4: a value of the mock-up reaches the app only through the tokens; lane G1's
// Q2): the numbers of frame «الدخول: النقلة عند الضغط على البريد». The welcome's logo leaves
// (`wtL`, `wtF`, `wtY`): it rises 117 and shrinks to 0.56 over 490 ms, the words gone by 350 ms and
// the ways in by 210 ms of it, on (0.3, 0, 0.2, 1). The email sign-in's fields come in (`wtBf`,
// `wtBf2`, `wtBf3`): each rises 16 over 770 ms, 70 ms after the one before, on (0.2, 0.6, 0.3, 1).
// The generator writes a curve only from `easing`, so the two curves are there.
describe('the motion of the sign-in (T202)', () => {
  it('gives the logo’s departure its rise, scale, durations and curve', () => {
    expect(token('motion.leave-rise')).toBe('117px');
    expect(token('motion.leave-scale')).toBe('0.56');
    expect(token('motion.leave-duration')).toBe('490ms');
    expect(token('motion.leave-words-gone')).toBe('350ms');
    expect(token('motion.leave-ways-gone')).toBe('210ms');
    expect(token('easing.leave')).toBe('cubic-bezier(0.3, 0, 0.2, 1)');
  });

  it('gives the sign-in’s fields their rise, duration, stagger and curve', () => {
    expect(token('motion.rise-distance')).toBe('16px');
    expect(token('motion.rise-duration')).toBe('770ms');
    expect(token('motion.rise-stagger')).toBe('70ms');
    expect(token('easing.rise')).toBe('cubic-bezier(0.2, 0.6, 0.3, 1)');
  });
});

describe("the phone's own values (T257, FR-218)", () => {
  const phone = keys('phone');

  it('each name a token of this file, by its path', () => {
    expect(phone.length).toBeGreaterThan(0);
    for (const path of phone) expect(token(path), path).toBeDefined();
  });
});
