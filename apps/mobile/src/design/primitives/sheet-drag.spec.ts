// R2 T213 (FR-207; the design note 50ب12): the sheet's pull-down as arithmetic, without a gesture.
// A pull is in px downward from where the sheet's gesture took over; a speed in px per ms.
import { describe, expect, it } from '@jest/globals';

import { pullOwner, releaseSheet, scrimOpacity, sheetOffset } from './sheet-drag';

describe('who owns a pull (FR-207: the sheet only at the top of its content)', () => {
  it('is the sheet when the pull starts downward and the content is at its top', () => {
    expect(pullOwner(10, 0)).toBe('sheet');
  });

  it('is the content while the content is scrolled down: it scrolls up first', () => {
    expect(pullOwner(10, 1)).toBe('content');
    expect(pullOwner(40, 120)).toBe('content');
  });

  it('is the content when the pull starts upward', () => {
    expect(pullOwner(-10, 0)).toBe('content');
  });

  it('is not decided while the finger has barely moved', () => {
    expect(pullOwner(5, 0)).toBe('undecided');
    expect(pullOwner(-5, 0)).toBe('undecided');
  });
});

describe('the sheet under the finger (FR-207: down with the finger, never up; the scrim fades)', () => {
  it('follows the finger down and never rises past its place', () => {
    expect(sheetOffset(60)).toBe(60);
    expect(sheetOffset(-30)).toBe(0);
  });

  it('fades the scrim by the pull over the sheet height', () => {
    expect(scrimOpacity(100, 400)).toBe(0.75);
    expect(scrimOpacity(-20, 400)).toBe(1);
    expect(scrimOpacity(500, 400)).toBe(0);
  });
});

describe('the release (FR-207: past a quarter, or a flick over 0.6 px/ms past 40 px, closes)', () => {
  it('closes past a quarter of the height', () => {
    expect(releaseSheet(101, 400, 0)).toBe('close');
  });

  it('springs back at a quarter or less', () => {
    expect(releaseSheet(100, 400, 0)).toBe('return');
    expect(releaseSheet(30, 400, 0.2)).toBe('return');
  });

  it('closes on a flick faster than 0.6 px/ms over more than 40 px', () => {
    expect(releaseSheet(41, 400, 0.61)).toBe('close');
  });

  it('springs back from a flick too short or too slow', () => {
    expect(releaseSheet(40, 400, 2)).toBe('return');
    expect(releaseSheet(60, 400, 0.6)).toBe('return');
  });
});
