// T199 (ADR 0030 D1, D4): the logo's mark, the mihrab and the mushaf with no word, is a drawing
// of the icon registry (`packages/tokens/icons.json`) and of the phone (`glyphs.tsx`), with a
// knocked-out version for the home tab's green circle. Both are drawn in the circle's frame, so
// the mark sits in the same place whichever state the tab is in.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from '@jest/globals';
import { processColor } from 'react-native';

import { iconNames } from '../icons';
import { colour, inBothDirections, nodesOf } from './__tests__/harness';
import { Icon } from './Icon';
import {
  DrawnGlyph,
  drawnIcons,
  drawnMarkup,
  type DrawnName,
  KNOCKOUT_PATH,
  MARK_PATH,
  MARK_VIEW_BOX,
  MarkGlyph,
} from './glyphs';

const registry = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../../packages/tokens/icons.json'), 'utf8'),
) as Record<string, string>;

/** The registry's form of a drawing in the mark's frame, inside the 24 × 24 icon box. */
const framed = (d: string) =>
  `<svg width="24" height="24" viewBox="${MARK_VIEW_BOX}"><path style="fill: currentColor; stroke: none" fill-rule="evenodd" d="${d}"/></svg>`;

describe('the logo mark', () => {
  it('is in the registry, with its knockout, drawn as the phone draws them', () => {
    // The mock-up's mark (`LOGO` in its app.js) starts at the mihrab's tip.
    expect(MARK_PATH.startsWith('M 1023 195.8 C 1023 197.2')).toBe(true);
    // The knockout is a circle round the mark with the mark cut out of it (even-odd).
    expect(KNOCKOUT_PATH.length).toBeGreaterThan(MARK_PATH.length);
    expect(KNOCKOUT_PATH.endsWith(` ${MARK_PATH}`)).toBe(true);
    expect(iconNames).toEqual(expect.arrayContaining(['logo-mark', 'logo-mark-knockout']));
    expect(registry['logo-mark']).toBe(framed(MARK_PATH));
    expect(registry['logo-mark-knockout']).toBe(framed(KNOCKOUT_PATH));
  });

  it('draws the mark in one colour of the scheme, its holes open', async () => {
    await inBothDirections(
      () => <MarkGlyph knockout={false} size={58} color="text-muted" />,
      (rendered) => {
        const svg = nodesOf(rendered).find((node) => node.type === 'RNSVGSvgView');
        expect(svg?.props['fill']).toBe(colour('light', 'text-muted'));
        const paths = nodesOf(rendered).filter((node) => node.type === 'RNSVGPath');
        expect(paths.map((node) => node.props['d'])).toEqual([MARK_PATH]);
        expect(paths[0]?.props['fillRule']).toBe(0);
      },
    );
  });

  it('draws the knockout as the circle with the mark cut out', async () => {
    await inBothDirections(
      () => <MarkGlyph knockout size={58} color="primary" />,
      (rendered) => {
        const svg = nodesOf(rendered).find((node) => node.type === 'RNSVGSvgView');
        expect(svg?.props['fill']).toBe(colour('light', 'primary'));
        const paths = nodesOf(rendered).filter((node) => node.type === 'RNSVGPath');
        expect(paths.map((node) => node.props['d'])).toEqual([KNOCKOUT_PATH]);
        expect(paths[0]?.props['fillRule']).toBe(0);
      },
    );
  });
});

// T198 (ADR 0030 D1): three icons drawn for the platform in Lucide's stroke, as the mock-up draws
// them: «مساران» (`split`), «اشتراكاتي» (`cards`, three cards fanned) and «طلابي» (`users3`). One
// drawing each: outlined, or filled with what is cut out of it drawn in the surface behind.
const MOCK_UP = {
  split:
    '<path d="M12 21v-7"/><path d="M12 14C12 10 8.5 8.5 4.6 4.6"/><path d="M12 14C12 10 15.5 8.5 19.4 4.6"/><path d="M4 10V4h6"/><path d="M20 10V4h-6"/>',
  // 001:T181 (design note 60), redrawn 002:T281 after the picture the owner sent: three outlined
  // people, the middle one larger and in front, each a closed part that fills.
  users3:
    '<path class="f" d="M0.9 18.2v-1.6C0.9 15.5 2.4 14.6 4.5 14.6S8.1 15.5 8.1 16.6v1.6z"/><path class="f" d="M15.9 18.2v-1.6C15.9 15.5 17.4 14.6 19.5 14.6S23.1 15.5 23.1 16.6v1.6z"/><path class="cg" stroke-width="5.2" d="M6.75 18.2v-2.05c0-1.15 2.25-2.4 5.25-2.4s5.25 1.25 5.25 2.4v2.05z"/><path class="f" d="M6.75 18.2v-2.05c0-1.15 2.25-2.4 5.25-2.4s5.25 1.25 5.25 2.4v2.05z"/><circle class="f" cx="12" cy="8.45" r="2.65"/><circle class="f" cx="4.5" cy="10.25" r="1.8"/><circle class="f" cx="19.5" cy="10.25" r="1.8"/>',
  cards:
    '<g transform="rotate(-20 12 20)"><rect class="cg" x="7.25" y="5" width="9.5" height="14" rx="2"/><rect class="cc" x="7.25" y="5" width="9.5" height="14" rx="2"/></g><g transform="rotate(0 12 20)"><rect class="cg" x="7.25" y="5" width="9.5" height="14" rx="2"/><rect class="cc" x="7.25" y="5" width="9.5" height="14" rx="2"/></g><g transform="rotate(20 12 20)"><rect class="cg" x="7.25" y="5" width="9.5" height="14" rx="2"/><rect class="cc" x="7.25" y="5" width="9.5" height="14" rx="2"/><path class="ln" d="M9.75 9h4.5M9.75 12.5h2.5"/></g>',
} as const;

describe('the drawn icons (T198)', () => {
  it('are in the registry as the mock-up draws them, and the phone draws the same', () => {
    const three = ['split', 'users3', 'cards'] as const;
    expect(drawnIcons).toEqual(expect.arrayContaining([...three]));
    expect(iconNames).toEqual(expect.arrayContaining([...drawnIcons]));
    for (const name of three) {
      expect(drawnMarkup(name)).toBe(MOCK_UP[name]);
      expect(registry[name]).toBe(MOCK_UP[name]);
    }
  });

  it('outlines a drawing in its colour, nothing filled', async () => {
    await inBothDirections(
      () => (
        <DrawnGlyph
          name="users3"
          size={24}
          strokeWidth={1.75}
          color="text-muted"
          filled={false}
          knock="surface-raised"
        />
      ),
      (rendered) => {
        const svg = nodesOf(rendered).find((node) => node.type === 'RNSVGSvgView');
        expect(svg?.props).toMatchObject({ stroke: colour('light', 'text-muted'), fill: 'none' });
        expect(nodesOf(rendered).filter((node) => node.type === 'RNSVGCircle')).toHaveLength(3);
        // The three bodies in the icon's stroke, and the gap round the middle one, in the surface behind.
        const bodies = nodesOf(rendered).filter((node) => node.type === 'RNSVGPath');
        expect(bodies.map((node) => node.props['strokeWidth'])).toEqual([
          undefined,
          undefined,
          5.2,
          undefined,
        ]);
        expect(bodies[2]?.props['stroke']).toEqual(brush(colour('light', 'surface-raised')));
      },
    );
  });

  it('fills the same drawing in its colour when filled', async () => {
    await inBothDirections(
      () => (
        <DrawnGlyph
          name="cards"
          size={24}
          strokeWidth={1.75}
          color="primary"
          filled
          knock="surface-raised"
        />
      ),
      (rendered) => {
        const svg = nodesOf(rendered).find((node) => node.type === 'RNSVGSvgView');
        expect(svg?.props).toMatchObject({
          stroke: colour('light', 'primary'),
          fill: colour('light', 'primary'),
        });
        expect(nodesOf(rendered).filter((node) => node.type === 'RNSVGRect')).toHaveLength(6);
      },
    );
  });
});

// The owner's answer of 2026-12-13 (lane A2's Q3 (b)): the tab bar's filled forms of `clock`,
// `search` and `user` are drawn, with their inner lines cut out, as the mock-up draws them (`FI` in
// docs/design/redesign/app.js): one drawing each, outlined when inactive and filled when active.
// The mock-up draws each filled part again as its edge (`FIc`), so a cut never eats the outline.
const TAB_FORMS = {
  'tab-user': '<circle class="f" cx="12" cy="8" r="4"/><path class="f" d="M4 21a8 8 0 0 1 16 0z"/>',
  'tab-search':
    '<circle class="f" cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/><path class="cut" d="M8 10.5a3.2 3.2 0 0 1 2.8-2.9"/>',
  'tab-clock': '<circle class="f" cx="12" cy="12" r="9"/><path class="cut" d="M12 7v5l3 2"/>',
  // R1 T198 (lane A4's open point, settled (a)): «مستحقاتي» as the mock-up's filled form draws it,
  // named for the tab. `cutf` is a part cut out of the filled body in the surface behind and
  // outlined otherwise; `dot` is always filled in the drawing's colour.
  'tab-dues':
    '<path class="f" d="M3 6.5A2.5 2.5 0 0 1 5.5 4H18v3h1a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><rect class="cutf" x="14.5" y="11" width="6.5" height="5" rx="1.5"/><circle class="dot" cx="17.6" cy="13.5" r="1"/>',
} as const;
const DUES_BODY =
  'M3 6.5A2.5 2.5 0 0 1 5.5 4H18v3h1a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z';
const TAB_FORM_NAMES = Object.keys(TAB_FORMS) as (keyof typeof TAB_FORMS)[];

/** The mock-up's `FIc`: the drawing, then each filled part again with the class `edge`. */
const withEdges = (drawing: string) =>
  drawing +
  (drawing.match(/<[^>]*class="f"[^>]*>/g) ?? [])
    .map((part) => part.replace('class="f"', 'class="edge"'))
    .join('');

/** A colour as react-native-svg hands it to the native part; `none` is no brush. */
const brush = (hex: string) => ({ type: 0, payload: processColor(hex) });

const drawnTab = (name: DrawnName, filled: boolean) => (
  <DrawnGlyph
    name={name}
    size={24}
    strokeWidth={1.75}
    color={filled ? 'primary' : 'text-muted'}
    filled={filled}
    knock="surface-raised"
  />
);

describe("the tab bar's filled forms (the owner's answer, 2026-12-13)", () => {
  it('are in the registry as the mock-up draws them, edges included, and the phone draws the same', () => {
    expect(drawnIcons).toEqual(expect.arrayContaining(TAB_FORM_NAMES));
    expect(iconNames).toEqual(expect.arrayContaining(TAB_FORM_NAMES));
    for (const name of TAB_FORM_NAMES) {
      expect(drawnMarkup(name)).toBe(withEdges(TAB_FORMS[name]));
      expect(registry[name]).toBe(withEdges(TAB_FORMS[name]));
    }
  });

  it('filled: the inner lines are cut out in the surface behind, the edge drawn again over them', async () => {
    await inBothDirections(
      () => drawnTab('tab-clock', true),
      (rendered) => {
        const [face, edge] = nodesOf(rendered).filter((node) => node.type === 'RNSVGCircle');
        expect(face?.props['fill']).toEqual(brush(colour('light', 'primary')));
        expect(edge?.props['fill']).toBeNull();
        const hands = nodesOf(rendered).find(
          (node) => node.type === 'RNSVGPath' && node.props['d'] === 'M12 7v5l3 2',
        );
        expect(hands?.props).toMatchObject({
          fill: null,
          stroke: brush(colour('light', 'surface-raised')),
        });
      },
    );
  });

  it('outlined: every line in its colour, nothing filled', async () => {
    await inBothDirections(
      () => drawnTab('tab-search', false),
      (rendered) => {
        const svg = nodesOf(rendered).find((node) => node.type === 'RNSVGSvgView');
        expect(svg?.props).toMatchObject({ stroke: colour('light', 'text-muted'), fill: 'none' });
        const lens = nodesOf(rendered).find((node) => node.type === 'RNSVGCircle');
        expect(lens?.props['fill']).toBeNull();
        const glint = nodesOf(rendered).find(
          (node) =>
            node.type === 'RNSVGPath' && node.props['d'] === 'M8 10.5a3.2 3.2 0 0 1 2.8-2.9',
        );
        expect(glint?.props).toMatchObject({
          fill: null,
          stroke: brush(colour('light', 'text-muted')),
        });
      },
    );
  });

  it('«مستحقاتي» filled: the body green, the pocket cut out in the surface, the stud green (T198)', async () => {
    await inBothDirections(
      () => drawnTab('tab-dues', true),
      (rendered) => {
        const [body, edge] = nodesOf(rendered).filter(
          (node) => node.type === 'RNSVGPath' && node.props['d'] === DUES_BODY,
        );
        expect(body?.props['fill']).toEqual(brush(colour('light', 'primary')));
        expect(edge?.props['fill']).toBeNull();
        const pocket = nodesOf(rendered).find((node) => node.type === 'RNSVGRect');
        expect(pocket?.props).toMatchObject({
          fill: brush(colour('light', 'surface-raised')),
          stroke: null,
        });
        const stud = nodesOf(rendered).find((node) => node.type === 'RNSVGCircle');
        expect(stud?.props).toMatchObject({
          fill: brush(colour('light', 'primary')),
          stroke: null,
        });
      },
    );
  });

  it('«مستحقاتي» outlined: the body and the pocket outlined, the stud filled (T198)', async () => {
    await inBothDirections(
      () => drawnTab('tab-dues', false),
      (rendered) => {
        const body = nodesOf(rendered).find(
          (node) => node.type === 'RNSVGPath' && node.props['d'] === DUES_BODY,
        );
        expect(body?.props['fill']).toBeNull();
        const pocket = nodesOf(rendered).find((node) => node.type === 'RNSVGRect');
        expect(pocket?.props['fill']).toBeNull();
        const stud = nodesOf(rendered).find((node) => node.type === 'RNSVGCircle');
        expect(stud?.props).toMatchObject({
          fill: brush(colour('light', 'text-muted')),
          stroke: null,
        });
      },
    );
  });
});

// R2 T211 (the owner's «موافق» on the second review, 2026-12-13): `arrow-up`, the chat's send, joins
// the registry as Lucide draws it, and the phone draws the registry's paths, in its colour.
describe('arrow-up (R2 T211)', () => {
  it('is in the registry as Lucide draws it, and the phone draws the same paths', async () => {
    expect(iconNames).toContain('arrow-up');
    const paths = [...(registry['arrow-up'] ?? '').matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);
    expect(paths).toEqual(['m5 12 7-7 7 7', 'M12 19V5']);
    await inBothDirections(
      () => <Icon name="arrow-up" tone="primary" />,
      (rendered) => {
        const drawn = nodesOf(rendered).filter((node) => node.type === 'RNSVGPath');
        expect(drawn.map((node) => node.props['d'])).toEqual(paths);
        const svg = nodesOf(rendered).find((node) => node.type === 'RNSVGSvgView');
        expect(svg?.props).toMatchObject({ stroke: colour('light', 'primary') });
      },
    );
  });
});

describe("«طلابي»'s icon (001:T181)", () => {
  // 001:T181: filled, the three people fill whole, the side ones' bodies too (no part stays a line).
  it('fills the three people whole when filled', async () => {
    await inBothDirections(
      () => drawnTab('users3', true),
      (rendered) => {
        const parts = nodesOf(rendered).filter(
          (node) => node.type === 'RNSVGCircle' || node.type === 'RNSVGPath',
        );
        expect(parts).toHaveLength(7);
        const people = parts.filter((part) => part.props['strokeWidth'] !== 5.2);
        expect(people).toHaveLength(6);
        for (const part of people) {
          expect(part.props['fill']).toEqual(brush(colour('light', 'primary')));
        }
      },
    );
  });
});
