// T199 (ADR 0030 D1, D4): the logo's mark, the mihrab and the mushaf with no word, is a drawing
// of the icon registry (`packages/tokens/icons.json`) and of the phone (`glyphs.tsx`), with a
// knocked-out version for the home tab's green circle. Both are drawn in the circle's frame, so
// the mark sits in the same place whichever state the tab is in.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from '@jest/globals';

import { iconNames } from '../icons';
import { colour, inBothDirections, nodesOf } from './__tests__/harness';
import {
  DrawnGlyph,
  drawnIcons,
  drawnMarkup,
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
  users3:
    '<circle class="f" cx="12" cy="8" r="3.5"/><path class="f" d="M6 20a6 6 0 0 1 12 0z"/><circle class="f" cx="19" cy="9" r="2.5"/><path d="M18.6 14.1A4.6 4.6 0 0 1 22.6 19"/><circle class="f" cx="5" cy="9" r="2.5"/><path d="M5.4 14.1A4.6 4.6 0 0 0 1.4 19"/>',
  cards:
    '<g transform="rotate(-20 12 20)"><rect class="cg" x="7.25" y="5" width="9.5" height="14" rx="2"/><rect class="cc" x="7.25" y="5" width="9.5" height="14" rx="2"/></g><g transform="rotate(0 12 20)"><rect class="cg" x="7.25" y="5" width="9.5" height="14" rx="2"/><rect class="cc" x="7.25" y="5" width="9.5" height="14" rx="2"/></g><g transform="rotate(20 12 20)"><rect class="cg" x="7.25" y="5" width="9.5" height="14" rx="2"/><rect class="cc" x="7.25" y="5" width="9.5" height="14" rx="2"/><path class="ln" d="M9.75 9h4.5M9.75 12.5h2.5"/></g>',
} as const;

describe('the drawn icons (T198)', () => {
  it('are in the registry as the mock-up draws them, and the phone draws the same', () => {
    expect(drawnIcons).toEqual(['split', 'users3', 'cards']);
    expect(iconNames).toEqual(expect.arrayContaining([...drawnIcons]));
    for (const name of drawnIcons) {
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
        expect(nodesOf(rendered).filter((node) => node.type === 'RNSVGPath')).toHaveLength(3);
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
