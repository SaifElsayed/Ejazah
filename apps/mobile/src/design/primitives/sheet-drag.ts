// R2 T213 (FR-207; the design note 50ب12; the mock-up's sheet block, `ejazah-tools\redesign-claude-
// shapes\app.js`): the sheet's pull-down as arithmetic. A pull is in px downward from where the
// sheet took the gesture over; a speed is in px per ms. Each function is a worklet, so the pan
// gesture calls it on the UI thread and a spec as plain code.

/** How far the finger moves before a pull belongs to the sheet or to its content (the mock-up's 6). */
export const PULL_SLOP = 6;
/** A release past this share of the sheet's height closes it (FR-207: a quarter). */
export const CLOSE_SHARE = 0.25;
/** A flick closes it when faster than this, in px per ms, over more than `FLICK_DISTANCE` (FR-207). */
export const FLICK_SPEED = 0.6;
export const FLICK_DISTANCE = 40;

export type PullOwner = 'sheet' | 'content' | 'undecided';

/**
 * Who a pull belongs to, `dy` px from its start, over content scrolled `scrollTop` px: the sheet
 * when it starts downward at the top of the content; the content when it starts upward or the
 * content is scrolled (a pull then scrolls it up first); nobody yet within the slop.
 */
export function pullOwner(dy: number, scrollTop: number): PullOwner {
  'worklet';
  if (Math.abs(dy) <= PULL_SLOP) return 'undecided';
  return dy > 0 && scrollTop <= 0 ? 'sheet' : 'content';
}

/** The sheet follows the finger down and never rises past its place. */
export function sheetOffset(pull: number): number {
  'worklet';
  return Math.max(0, pull);
}

/** The scrim fades with the pull: `1 − pull ÷ the sheet's height`, between 0 and 1. */
export function scrimOpacity(pull: number, height: number): number {
  'worklet';
  return Math.max(0, 1 - sheetOffset(pull) / height);
}

/** On release: close past a quarter of the height or on a fast flick past 40 px; else return. */
export function releaseSheet(pull: number, height: number, speed: number): 'close' | 'return' {
  'worklet';
  const pastQuarter = pull > height * CLOSE_SHARE;
  const flicked = speed > FLICK_SPEED && pull > FLICK_DISTANCE;
  return pastQuarter || flicked ? 'close' : 'return';
}
