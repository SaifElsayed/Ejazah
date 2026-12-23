// R2 T213 (FR-207; the design note 50ب11): the tab bar's drag as arithmetic, without a gesture.
// Lengths are in the capsule's frame, from its physical left edge. The Arabic bar runs right to
// left (its first tab, «استكشف», has the largest centre); the English bar left to right.
import { describe, expect, it, jest } from '@jest/globals';

import {
  activeTab,
  type Capsule,
  gapOf,
  HOME,
  homeCentre,
  nearestTab,
  NONE,
  pageShift,
  pagesPlace,
  pillCentre,
  pillLeft,
  settle,
  startTurn,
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

describe('the pages under a drag (FR-207: each at (its tab centre − the pill centre) ÷ gap, in screens)', () => {
  /** At rest or in a drag, with the pages at `place` and the tab `at` open. */
  const dragged = (place: number, at = 0) => ({ place, away: 0, at, leaving: NONE, turn: 0 });

  it('puts the open page in place and the others a screen away, on their own side', () => {
    expect(pageShift(ltr.centres, 0, dragged(54))).toBeCloseTo(0);
    expect(pageShift(ltr.centres, 1, dragged(54))).toBeCloseTo(1);
    expect(pageShift(ltr.centres, 2, dragged(54))).toBeCloseTo(2);
    // Right to left, the next tab sits to the left, so its page waits a screen to the left.
    expect(pageShift(rtl.centres, 1, dragged(258))).toBeCloseTo(-1);
  });

  it('moves the pages with the pill, the next one entering opposite to its movement', () => {
    // The pill halfway from the first tab to the second: both pages half a screen across.
    expect(pageShift(ltr.centres, 0, dragged(105))).toBeCloseTo(-0.5);
    expect(pageShift(ltr.centres, 1, dragged(105))).toBeCloseTo(0.5);
  });
});

describe("home's place (FR-207: one gap past «استكشف»)", () => {
  it('is on the side of the home circle', () => {
    expect(homeCentre(rtl.centres)).toBe(360);
    expect(homeCentre(ltr.centres)).toBe(-48);
  });

  it('holds the pages while home is open, and lets them go to the pill as the drag leaves home', () => {
    expect(pagesPlace(ltr, 156, 1)).toBeCloseTo(-48);
    expect(pagesPlace(ltr, 156, 0)).toBeCloseTo(156);
    expect(pagesPlace(ltr, 156, 0.5)).toBeCloseTo(54);
  });

  it('is a page only while home is open or being left: past an end is the page colour', () => {
    const drag = { place: 36, away: 0, at: 0, leaving: NONE, turn: 0 };
    expect(pageShift(ltr.centres, HOME, drag)).toBeNull();
    expect(pageShift(ltr.centres, HOME, { ...drag, away: 0.5 })).not.toBeNull();
    expect(pageShift(ltr.centres, HOME, { ...drag, place: -48, away: 1, at: HOME })).toBeCloseTo(0);
  });
});

// T270: a press moves two pages by one screen, whatever lies between their tabs.
describe('the pages after a press (FR-207: the open page leaves as the new one comes in beside it)', () => {
  it('turns by one screen, the page between two tabs out of sight', () => {
    const turn = { place: 258, away: 0, at: 2, leaving: 0, turn: 0.25 };
    expect(pageShift(ltr.centres, 0, turn)).toBeCloseTo(-0.25);
    expect(pageShift(ltr.centres, 2, turn)).toBeCloseTo(0.75);
    expect(pageShift(ltr.centres, 1, turn)).toBeNull();
    expect(pageShift(ltr.centres, HOME, turn)).toBeNull();
    // Right to left, the same two tabs: the new page comes from the left.
    expect(pageShift(rtl.centres, 2, turn)).toBeCloseTo(-0.75);
  });

  it('comes from home and goes back to it on the side of its circle', () => {
    const leaving = { place: 156, away: 0, at: 1, leaving: HOME, turn: 0.5 };
    expect(pageShift(ltr.centres, HOME, leaving)).toBeCloseTo(-0.5);
    expect(pageShift(ltr.centres, 1, leaving)).toBeCloseTo(0.5);
    const back = { place: -48, away: 1, at: HOME, leaving: 1, turn: 0.5 };
    expect(pageShift(ltr.centres, 1, back)).toBeCloseTo(0.5);
    expect(pageShift(ltr.centres, HOME, back)).toBeCloseTo(-0.5);
  });

  it('starts from the open page at rest', () => {
    const rest = { place: 54, away: 0, at: 0, leaving: NONE, turn: 0 };
    expect(startTurn(ltr.centres, rest, 2)).toEqual({ leaving: 0, turn: 0 });
  });

  it('takes a second press from where the pages are, with no jump of the page that shows the most', () => {
    const early = { place: 156, away: 0, at: 1, leaving: 0, turn: 0.25 };
    const late = { ...early, turn: 0.75 };
    for (const [motion, next, page] of [
      [early, 0, 1], // back to the page it was leaving
      [early, 2, 0],
      [late, 2, 1],
      [late, HOME, 1],
    ] as const) {
      const again = startTurn(ltr.centres, motion, next);
      expect(again.leaving).toBe(page);
      expect(pageShift(ltr.centres, page, { ...motion, ...again, at: next })).toBeCloseTo(
        pageShift(ltr.centres, page, motion) ?? Number.NaN,
      );
    }
  });
});
