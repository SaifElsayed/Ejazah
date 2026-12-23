// R2 T213 (FR-207; the design note 50ب11; the mock-up's pill block, `ejazah-tools\redesign-claude-
// shapes\app.js`): the tab bar's drag as arithmetic. Every length is in the capsule's own frame,
// from its physical left edge, which is the frame of the gesture's x and of a transform, so the
// same numbers hold in both directions: right to left, the first tab simply has the largest centre.
// Each function is a worklet, so the pan gesture calls it on the UI thread and a spec as plain code.
import { space } from './style';

/** The pill stays this far in from each end of the capsule (FR-207: 4 px). */
export const PILL_INSET = space['1'];
/** Past an end, the pill moves this share of the pull, up to `STRETCH_MAX` (FR-207). */
export const STRETCH_SHARE = 0.35;
export const STRETCH_MAX = 18;

/** Home's slot in the pager; a tab's slot is its index in the icons' order. */
export const HOME = -1;
/** No slot: no page is on its way out, no icon is lit. */
export const NONE = -2;

/** The capsule as measured: its width, one tab's width, and each tab's centre in the icons' order. */
export interface Capsule {
  readonly width: number;
  readonly tabWidth: number;
  readonly centres: readonly number[];
}

/** The distance between two neighbouring tab centres. */
export function gapOf(centres: readonly number[]): number {
  'worklet';
  return Math.abs((centres[1] ?? 0) - (centres[0] ?? 0));
}

/** The index of the tab whose centre is nearest `x`; the first on a tie. */
export function nearestTab(centres: readonly number[], x: number): number {
  'worklet';
  let best = 0;
  for (let index = 1; index < centres.length; index += 1) {
    if (Math.abs((centres[index] ?? 0) - x) < Math.abs((centres[best] ?? 0) - x)) best = index;
  }
  return best;
}

/**
 * The pill's left edge for a finger at `x`: centred under it between the two insets, and past an
 * inset moved by `STRETCH_SHARE` of the overshoot, never more than `STRETCH_MAX`.
 */
export function pillLeft(capsule: Capsule, x: number): number {
  'worklet';
  const low = PILL_INSET;
  const high = capsule.width - capsule.tabWidth - PILL_INSET;
  const raw = x - capsule.tabWidth / 2;
  if (raw < low) return low - Math.min(STRETCH_MAX, (low - raw) * STRETCH_SHARE);
  if (raw > high) return high + Math.min(STRETCH_MAX, (raw - high) * STRETCH_SHARE);
  return raw;
}

/** The pill's centre for a finger at `x`: the value the pages and the icons follow. */
export function pillCentre(capsule: Capsule, x: number): number {
  'worklet';
  return pillLeft(capsule, x) + capsule.tabWidth / 2;
}

/** The tab whose centre is within half a gap of the pill's centre, or -1 for none. */
export function activeTab(centres: readonly number[], pill: number): number {
  'worklet';
  const half = gapOf(centres) / 2;
  for (let index = 0; index < centres.length; index += 1) {
    if (Math.abs((centres[index] ?? 0) - pill) < half) return index;
  }
  return -1;
}

/** Home's place: one gap beyond «استكشف», the first tab, on the home circle's side. */
export function homeCentre(centres: readonly number[]): number {
  'worklet';
  const first = centres[0] ?? 0;
  return first - ((centres[1] ?? first) - first);
}

/** A slot's place in the pager: its tab's centre, or home's place. */
export function centreAt(centres: readonly number[], slot: number): number {
  'worklet';
  return slot === HOME ? homeCentre(centres) : (centres[slot] ?? 0);
}

/**
 * The place the pages sit at under a drag: the pill's centre; on home, home's place; `away` is how
 * much of the way back to home there is (1 on home, 0 on the capsule).
 */
export function pagesPlace(capsule: Capsule, pill: number, away: number): number {
  'worklet';
  const centre = pillCentre(capsule, pill);
  return centre + (homeCentre(capsule.centres) - centre) * away;
}

/** What the pages are drawn from. */
export interface PagesAt {
  /** `pagesPlace` now, and its `away`. */
  readonly place: number;
  readonly away: number;
  /** The slot that is open, or on its way in. */
  readonly at: number;
  /** The slot a press is leaving, or `NONE` at rest and under a drag. */
  readonly leaving: number;
  /** How much of that way is done, 0 to 1. */
  readonly turn: number;
}

/** The side of the screen `to`'s page comes from when `from`'s is the open one: 1 right, -1 left. */
function sideOf(centres: readonly number[], from: number, to: number): number {
  'worklet';
  return Math.sign(centreAt(centres, to) - centreAt(centres, from));
}

/**
 * How far a page stands from its place, in screens to the right, or null while it is out of sight.
 * Under a drag: `(its tab centre − the pages' place) ÷ gap` (FR-207). After a press (T270): the page
 * left goes out by one screen as the new one comes in beside it, whatever lies between their tabs.
 */
export function pageShift(centres: readonly number[], slot: number, now: PagesAt): number | null {
  'worklet';
  if (now.leaving === NONE) {
    if (slot === HOME && now.at !== HOME && now.away === 0) return null;
    return (centreAt(centres, slot) - now.place) / gapOf(centres);
  }
  const side = sideOf(centres, now.leaving, now.at);
  if (slot === now.at) return side * (1 - now.turn);
  return slot === now.leaving ? -side * now.turn : null;
}

/**
 * The page a press on `next` leaves, and how much of the way is behind it: the open page from its
 * place; during another press, the page that shows the most from where it is (T270).
 */
export function startTurn(
  centres: readonly number[],
  now: PagesAt,
  next: number,
): { readonly leaving: number; readonly turn: number } {
  'worklet';
  if (now.leaving === NONE) return { leaving: now.at, turn: 0 };
  const leaving = next === now.leaving || now.turn >= 0.5 ? now.at : now.leaving;
  return {
    leaving,
    turn: -sideOf(centres, leaving, next) * (pageShift(centres, leaving, now) ?? 0),
  };
}

/** Under reduced motion the value jumps to `target`; otherwise it moves there by `animate`. */
export function settle<T>(
  reduced: boolean,
  target: number,
  animate: (to: number) => T,
): number | T {
  'worklet';
  return reduced ? target : animate(target);
}

/**
 * T270 (the owner, 2026-12-23: «الانتقال بين الصفحات اللي فالناف بار او الازرار يكون 0.3»): a move
 * between two pages, by a press or by a release, and the pill's to a finger that starts a drag.
 */
export const GLIDE_MS = 300;
/** A press moves at an even pace: slow, quick, slow. */
export const PRESS_CURVE = [0.4, 0, 0.2, 1] as const;
/** A finger that moves this far drags the pill; one that lifts before it pressed the tab. */
export const DRAG_FROM = space['2'];
