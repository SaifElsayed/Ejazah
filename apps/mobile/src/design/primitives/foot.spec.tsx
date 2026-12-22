// T257, T258 (FR-218): what floats at the screen's edge stands clear of the phone's own bar, and a page's
// scroll ends above the tab bar only where there is one.
import { describe, expect, it } from '@jest/globals';
import { renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { TabFoot, useFloor, useScrollEnd } from './foot';
import { space } from './style';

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
