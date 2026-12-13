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

/** Where a page sits: `(its tab centre − the pill centre) × screen width ÷ gap` (FR-207). */
export function pageOffset(page: number, pill: number, screen: number, gap: number): number {
  'worklet';
  return ((page - pill) * screen) / gap;
}

/** Home's place: one gap beyond «استكشف», the first tab, on the home circle's side. */
export function homeCentre(centres: readonly number[]): number {
  'worklet';
  const first = centres[0] ?? 0;
  return first - ((centres[1] ?? first) - first);
}

/** Home is a page of the pager only when the drag starts on home; otherwise none (null). */
export function homePage(centres: readonly number[], startsOnHome: boolean): number | null {
  'worklet';
  return startsOnHome ? homeCentre(centres) : null;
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

/** The pill's glide to the finger and, on release, to the nearest tab (FR-207: about 340 ms). */
export const GLIDE_MS = 340;
/** The glide's back ease: the mock-up's overshoot of 1.2 (`Easing.out(Easing.back(1.2))`). */
export const GLIDE_BACK = 1.2;
