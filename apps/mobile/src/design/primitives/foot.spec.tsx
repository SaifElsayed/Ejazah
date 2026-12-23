// T257, T258 (FR-218): what floats at the screen's edge stands clear of the phone's own bar, and a page's
// scroll ends above the tab bar only where there is one.
import { describe, expect, it } from '@jest/globals';
import { render, renderHook, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { styleOf } from './__tests__/harness';
import { Foot, TabFoot, useFloor, useScrollEnd } from './foot';
import { layout, space } from './style';
import { Words } from './Text';

/** The phone's insets with a bar of `bottom`; the library names its sides. */
const insets = (bottom: number) =>
  Object.fromEntries([
    ...['top', 'left', 'right'].map((side) => [side, 0]),
    ['bottom', bottom],
  ]) as unknown as EdgeInsets;

const over = (bottom: number) =>
  function Over({ children }: { readonly children: ReactNode }) {
    return (
      <SafeAreaInsetsContext.Provider value={insets(bottom)}>
        {children}
      </SafeAreaInsetsContext.Provider>
    );
  };

describe('useFloor', () => {
  it.each([
    [0, 14],
    [8, 14],
    [48, 48 + space['1']],
  ])('with a phone bar of %i, stands %i from the edge', async (bottom, floor) => {
    const { result } = await renderHook(() => useFloor(14), { wrapper: over(bottom) });
    expect(result.current).toBe(floor);
  });
});

describe('useScrollEnd', () => {
  it('is the page its own under no tab bar, and past the bar under one', async () => {
    expect((await renderHook(() => useScrollEnd(24))).result.current).toBe(24);
    const { result } = await renderHook(() => useScrollEnd(24), {
      wrapper: ({ children }: { readonly children: ReactNode }) => (
        <TabFoot.Provider value={80}>{children}</TabFoot.Provider>
      ),
    });
    expect(result.current).toBe(80 + space['5']);
  });
});

// 002:T267 (PR #185 r1 m4): the fade lies over the page's last lines.
describe('Foot', () => {
  it('lets a finger through its fade to the page under it', async () => {
    await render(
      <Foot>
        <Words color="text">متابعة</Words>
      </Foot>,
    );
    const foot = screen.getByText('متابعة').parent?.parent ?? null;
    const fade = foot?.children[0];
    if (foot === null || fade === undefined || typeof fade === 'string') throw new Error('no fade');
    expect(foot.props['pointerEvents']).toBe('box-none');
    expect(styleOf(foot)['marginTop']).toBe(-layout.fade);
    expect(styleOf(fade)['height']).toBe(layout.fade);
    expect(fade.props['pointerEvents']).toBe('none');
  });
});
