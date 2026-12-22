// T258 (003 FR-390): a listed session's time, one line with no city while both zones read the same
// clock, and a line for each, named by its city, where they do not.
import { describe, expect, it } from '@jest/globals';
import { screen } from '@testing-library/react-native';

import { inBothDirections } from '../../../design/primitives/__tests__/harness';
import { formatTime } from '../../../lib/formatters';
import { SessionTime } from './index';

const CAIRO = 'Africa/Cairo';
const RIYADH = 'Asia/Riyadh';
/** 20:00 in Cairo in winter, 21:00 in Riyadh. */
const DECEMBER = '2026-12-17T18:00:00.000Z';
/** 20:00 in Cairo in summer, and in Riyadh. */
const JULY = '2026-07-16T17:00:00.000Z';

describe('SessionTime', () => {
  it.each([
    ['one line where both read the same clock', JULY, RIYADH, 1],
    ['one line in one zone', DECEMBER, CAIRO, 1],
    ['two lines where they do not', DECEMBER, RIYADH, 2],
  ])('is %s', async (_case, instant, other, lines) => {
    await inBothDirections(
      () => <SessionTime instant={instant} zone={CAIRO} otherZone={other} />,
      (_rendered, direction) => {
        const locale = direction === 'rtl' ? 'ar' : 'en';
        const drawn = screen.getAllByText(/./).map((node) => [node.props.children].flat().join(''));
        expect(drawn).toHaveLength(lines);
        expect(drawn[0]).toContain(formatTime(instant, CAIRO, locale));
        expect(drawn[0]?.includes(direction === 'rtl' ? 'القاهرة' : 'Cairo')).toBe(lines > 1);
        if (lines > 1) expect(drawn[1]).toContain(formatTime(instant, other, locale));
      },
    );
  });
});
