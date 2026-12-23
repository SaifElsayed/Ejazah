// T032: Steps and Timeline (R-MOBILE-4/5), in both directions.
import { describe, expect, it } from '@jest/globals';
import { screen } from '@testing-library/react-native';

import { tokens } from '../tokens';
import { colour, inBothDirections, nodesOf, styleOf, unmarked } from './__tests__/harness';
import { Progress, Steps, Timeline } from './index';

describe('Steps', () => {
  it('draws one bar per step, primary up to the current, and announces where the user is', async () => {
    await inBothDirections(
      () => <Steps steps={['المواد', 'الوثائق', 'الإجازات']} current={1} />,
      (rendered, direction) => {
        const bars = nodesOf(rendered).filter(
          (node) => styleOf(node)['height'] === tokens.size['steps-bar'],
        );
        expect(bars.map((bar) => styleOf(bar)['backgroundColor'])).toEqual([
          colour('light', 'active'),
          colour('light', 'active'),
          colour('light', 'surface-strong'),
        ]);
        expect(styleOf(screen.getByText('الوثائق'))['fontWeight']).toBe(tokens.font.weight.medium);
        const name = direction === 'rtl' ? 'الخطوة 2 من 3' : 'Step 2 of 3';
        expect(screen.getByLabelText(name, { normalizer: unmarked })).toBeTruthy();
      },
    );
  });
});

describe('Timeline', () => {
  it('numbers the stages in circles, the reached ones green and a done one checked (T260)', async () => {
    await inBothDirections(
      () => (
        <Timeline
          items={[
            { title: 'أُرسل الطلب', meta: '15 أكتوبر', state: 'done' },
            { title: 'قيد المراجعة', state: 'current' },
            { title: 'القرار', state: 'pending' },
          ]}
        />
      ),
      (rendered) => {
        const markers = nodesOf(rendered).filter(
          (node) => styleOf(node)['width'] === tokens.media.xs,
        );
        expect(markers.map((marker) => styleOf(marker)['backgroundColor'])).toEqual([
          colour('light', 'primary'),
          colour('light', 'primary'),
          'transparent',
        ]);
        expect(styleOf(screen.getByText('15 أكتوبر'))['fontSize']).toBe(tokens.text.caption.size);
        // The done one's number gives way to its check.
        expect(screen.queryByText(/^[1١]$/)).toBeNull();
        expect(screen.getByText(/^[2٢]$/)).toBeTruthy();
        expect(screen.getByText(/^[3٣]$/)).toBeTruthy();
      },
    );
  });
});

// 003:T140 B3 (the owner's (ب) of 2026-12-13, on the second review): Progress, implemented with the
// screen that needs it (the details' bar), against its declared props. Design: `.progress` (a row of
// segments `space-1` apart), `.progress__seg` (`size.progress` high, `radius.full`, `surface-strong`),
// `.progress__seg--done` (`active`).
describe('Progress', () => {
  const segmentsOf = (rendered: Parameters<typeof nodesOf>[0]) =>
    nodesOf(rendered).filter(
      (node) =>
        styleOf(node)['height'] === tokens.size.progress &&
        styleOf(node)['borderRadius'] === tokens.radius.full,
    );

  it('draws one segment per session, primary up to done, and announces «{done} من {total}»', async () => {
    await inBothDirections(
      () => <Progress done={3} total={8} />,
      (rendered, direction) => {
        expect(segmentsOf(rendered).map((seg) => styleOf(seg)['backgroundColor'])).toEqual([
          ...Array.from({ length: 3 }, () => colour('light', 'active')),
          ...Array.from({ length: 5 }, () => colour('light', 'surface-strong')),
        ]);
        const bar = screen.getByRole('progressbar');
        expect(styleOf(bar)['gap']).toBe(tokens.space['1']);
        expect(bar.props.accessibilityValue).toEqual({ min: 0, max: 8, now: 3 });
        const name = direction === 'rtl' ? '3 من 8' : '3 of 8';
        expect(screen.getByLabelText(name, { normalizer: unmarked })).toBeTruthy();
      },
    );
  });

  it('draws one bar when segments is false: the fill and the rest share it by done and total − done', async () => {
    await inBothDirections(
      () => <Progress done={3} total={8} segments={false} />,
      (rendered) => {
        expect(segmentsOf(rendered).map((seg) => styleOf(seg)['backgroundColor'])).toEqual([
          colour('light', 'surface-strong'),
        ]);
        const shares = nodesOf(rendered)
          .map((node) => styleOf(node))
          // The track has its height; the harness's own screen is flex 1.
          .filter(
            (style) => style['flex'] !== undefined && style['flex'] !== 1 && !('height' in style),
          )
          .map((style) => [style['flex'], style['backgroundColor']]);
        expect(shares).toEqual([
          [3, colour('light', 'active')],
          [5, undefined],
        ]);
      },
    );
  });

  it('draws one bar past 12 sessions, and never fills past the total', async () => {
    await inBothDirections(
      () => <Progress done={30} total={24} />,
      (rendered) => {
        expect(segmentsOf(rendered)).toHaveLength(1);
        expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({
          min: 0,
          max: 24,
          now: 24,
        });
      },
    );
  });
});
