// R2 T213 (FR-207; the design note 50ب11): the tab bar's drag as arithmetic, without a gesture.
// Lengths are in the capsule's frame, from its physical left edge. The Arabic bar runs right to
// left (its first tab, «استكشف», has the largest centre); the English bar left to right.
import { describe, expect, it, jest } from '@jest/globals';

import {
  activeTab,
  type Capsule,
  gapOf,
  homeCentre,
  homePage,
  nearestTab,
  pageOffset,
  pillCentre,
  pillLeft,
  settle,
} from './tab-drag';

// A 312-wide capsule of three 100-wide tabs inside its 4 px padding: centres 54, 156, 258.
const ltr: Capsule = { width: 312, tabWidth: 100, centres: [54, 156, 258] };
const rtl: Capsule = { width: 312, tabWidth: 100, centres: [258, 156, 54] };

describe('the nearest tab (FR-207: on release the pill springs to the tab nearest its centre)', () => {
  it('is the tab whose centre is nearest, in both directions', () => {
    expect(nearestTab(ltr.centres, 100)).toBe(0);
    expect(nearestTab(ltr.centres, 110)).toBe(1);
    expect(nearestTab(rtl.centres, 110)).toBe(1);
    expect(nearestTab(rtl.centres, 220)).toBe(0);
  });

  it('is the end tab when the pill is pulled past an end', () => {
    expect(nearestTab(ltr.centres, -40)).toBe(0);
    expect(nearestTab(ltr.centres, 400)).toBe(2);
    expect(nearestTab(rtl.centres, 400)).toBe(0);
    expect(nearestTab(rtl.centres, -40)).toBe(2);
  });
});

describe('the pill under the finger (FR-207: 4 px in from each end, the stretch 0.35, at most 18 px)', () => {
  it('follows the finger between the two insets', () => {
    expect(pillLeft(ltr, 156)).toBe(106);
    expect(pillCentre(ltr, 156)).toBe(156);
    expect(pillLeft(ltr, 54)).toBe(4);
    expect(pillLeft(ltr, 258)).toBe(208);
  });

  it('stretches past the start by 0.35 of the pull', () => {
    // The finger 20 px past the first centre: the pill 7 px past its inset.
    expect(pillLeft(ltr, 34)).toBeCloseTo(4 - 7);
    expect(pillLeft(rtl, 278)).toBeCloseTo(208 + 7);
  });

  it('stretches past the end by 0.35 of the pull', () => {
    expect(pillLeft(ltr, 278)).toBeCloseTo(208 + 7);
    expect(pillLeft(rtl, 34)).toBeCloseTo(4 - 7);
  });

  it('never stretches more than 18 px, however far the pull', () => {
    expect(pillLeft(ltr, 54 - 200)).toBe(4 - 18);
    expect(pillLeft(ltr, 258 + 200)).toBe(208 + 18);
    // 18 ÷ 0.35 ≈ 51.4 px of pull reaches the cap.
    expect(pillLeft(ltr, 54 - 52)).toBe(4 - 18);
    expect(pillLeft(ltr, 54 - 51)).toBeCloseTo(4 - 17.85);
  });
});

describe('the active icon (FR-207: taken the moment the pill centre is within half a gap)', () => {
  it('is the gap between two centres', () => {
    expect(gapOf(ltr.centres)).toBe(102);
    expect(gapOf(rtl.centres)).toBe(102);
  });

  it('switches at the half gap and not before', () => {
    // Half a gap is 51: from the first centre 54, the switch to the second is past 105.
    expect(activeTab(ltr.centres, 54)).toBe(0);
    expect(activeTab(ltr.centres, 104.9)).toBe(0);
    // Exactly half a gap from both: neither, until the pill is past it (PR #173 r1 Nit 1).
    expect(activeTab(ltr.centres, 105)).toBe(-1);
    expect(activeTab(ltr.centres, 105.1)).toBe(1);
    expect(activeTab(rtl.centres, 207.1)).toBe(0);
    expect(activeTab(rtl.centres, 206.9)).toBe(1);
  });

  it('is no icon when the pill is pulled half a gap past an end', () => {
    expect(activeTab(ltr.centres, 54 - 52)).toBe(-1);
    expect(activeTab(rtl.centres, 258 + 52)).toBe(-1);
  });
});

describe('the pages (FR-207: each page at (its tab centre − the pill centre) × width ÷ gap)', () => {
  const screen = 390;
  const gap = 102;

  it('puts the open page in place and the others a screen away, on their own side', () => {
    expect(pageOffset(54, 54, screen, gap)).toBe(0);
    expect(pageOffset(156, 54, screen, gap)).toBe(390);
    expect(pageOffset(258, 54, screen, gap)).toBe(780);
    // Right to left, the next tab sits to the left, so its page waits a screen to the left.
    expect(pageOffset(156, 258, screen, gap)).toBe(-390);
  });

  it('moves the pages with the pill, the next one entering opposite to its movement', () => {
    // The pill halfway from the first tab to the second: both pages half a screen across.
    expect(pageOffset(54, 105, screen, gap)).toBe(-195);
    expect(pageOffset(156, 105, screen, gap)).toBe(195);
  });
});

describe("home's place (FR-207: one gap past the last tab's centre, only when the drag starts on home)", () => {
  it('is one gap beyond «استكشف», on the side of the home circle', () => {
    expect(homeCentre(rtl.centres)).toBe(360);
    expect(homeCentre(ltr.centres)).toBe(-48);
  });

  it('is a page only when the drag starts on home', () => {
    expect(homePage(rtl.centres, true)).toBe(360);
    expect(homePage(rtl.centres, false)).toBeNull();
    expect(homePage(ltr.centres, true)).toBe(-48);
  });
});

describe('reduced motion (FR-207: no glide and no slide)', () => {
  it('jumps to the target with no animation', () => {
    const animate = jest.fn((to: number) => ({ animatedTo: to }));
    expect(settle(true, 156, animate)).toBe(156);
    expect(animate).not.toHaveBeenCalled();
  });

  it('animates to the target otherwise', () => {
    const animate = jest.fn((to: number) => ({ animatedTo: to }));
    expect(settle(false, 156, animate)).toEqual({ animatedTo: 156 });
  });
});
