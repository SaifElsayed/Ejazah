// T199 (ADR 0030 D1, D4): the logo's mark, the mihrab and the mushaf with no word, is a drawing
// of the icon registry (`packages/tokens/icons.json`) and of the phone (`glyphs.tsx`), with a
// knocked-out version for the home tab's green circle. Both are drawn in the circle's frame, so
// the mark sits in the same place whichever state the tab is in.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from '@jest/globals';

import { iconNames } from '../icons';
import { colour, inBothDirections, nodesOf } from './__tests__/harness';
import { KNOCKOUT_PATH, MARK_PATH, MARK_VIEW_BOX, MarkGlyph } from './glyphs';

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
