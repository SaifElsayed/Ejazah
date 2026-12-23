// R2 T213, T270 (FR-207): the tab bar's motion as shared values, over the arithmetic of `tab-drag.ts`.
// Two ways to another page: a press turns the pages by one screen (`turnTo`); a finger that drags
// carries the pill, and the pages with it, and lets go near a tab (`grab`, `carryTo`). Each starts
// from where the pill and the pages are, so nothing jumps, and the later one wins: it takes over the
// values, and what the earlier one was to do at its end is never done.
import { useMemo } from 'react';
import { Easing, type SharedValue, useSharedValue, withTiming } from 'react-native-reanimated';

import { duration } from './style';
import {
  type Capsule,
  centreAt,
  GLIDE_MS,
  HOME,
  homeCentre,
  NONE,
  type PagesAt,
  pagesPlace,
  pillCentre,
  PRESS_CURVE,
  startTurn,
} from './tab-drag';

export interface TabMotion {
  /** Where the pill is going (under a drag, the finger), and how far from it the pill still is. */
  readonly goal: SharedValue<number>;
  readonly lag: SharedValue<number>;
  /** The pill's opacity: 0 on home. */
  readonly shown: SharedValue<number>;
  /** A finger is dragging the pill. */
  readonly held: SharedValue<boolean>;
  /** `PagesAt`'s own. */
  readonly away: SharedValue<number>;
  readonly at: SharedValue<number>;
  readonly leaving: SharedValue<number>;
  readonly turn: SharedValue<number>;
}

export function useTabMotion(open: number): TabMotion {
  const goal = useSharedValue(0);
  const lag = useSharedValue(0);
  const shown = useSharedValue(0);
  const held = useSharedValue(false);
  const away = useSharedValue(open === HOME ? 1 : 0);
  const at = useSharedValue(open);
  const leaving = useSharedValue(NONE);
  const turn = useSharedValue(0);
  return useMemo(
    () => ({ goal, lag, shown, held, away, at, leaving, turn }),
    [goal, lag, shown, held, away, at, leaving, turn],
  );
}

const PRESS = { duration: GLIDE_MS, easing: Easing.bezier(...PRESS_CURVE) };
/** After a finger's own movement: already moving, it only slows down. */
const FOLLOW = { duration: GLIDE_MS, easing: Easing.out(Easing.cubic) };
const FADE = { duration: duration.base };

/** What the pages are drawn from now. */
export function pagesNow(motion: TabMotion, capsule: Capsule): PagesAt {
  'worklet';
  const { goal, lag, away, at, leaving, turn } = motion;
  return {
    place: pagesPlace(capsule, goal.value + lag.value, away.value),
    away: away.value,
    at: at.value,
    leaving: leaving.value,
    turn: turn.value,
  };
}

/** The pill's place for a slot: under its tab, or, hidden, at the end beside the home circle. */
function pillAt(capsule: Capsule, slot: number): number {
  'worklet';
  if (slot === HOME) return pillCentre(capsule, homeCentre(capsule.centres));
  return centreAt(capsule.centres, slot);
}

/** At `slot`, with no motion. */
export function restAt(motion: TabMotion, capsule: Capsule, slot: number): void {
  'worklet';
  motion.at.value = slot;
  motion.leaving.value = NONE;
  motion.turn.value = 0;
  motion.held.value = false;
  motion.goal.value = pillAt(capsule, slot);
  motion.lag.value = 0;
  motion.away.value = slot === HOME ? 1 : 0;
  motion.shown.value = slot === HOME ? 0 : 1;
}

/** A finger let go, or was taken away: the pill and the pages go on to `slot` together. */
export function carryTo(
  motion: TabMotion,
  capsule: Capsule,
  reduced: boolean,
  slot: number,
  done?: () => void,
): void {
  'worklet';
  if (reduced) {
    restAt(motion, capsule, slot);
    done?.();
    return;
  }
  const pill = motion.goal.value + motion.lag.value;
  const goal = slot === HOME ? pill : pillAt(capsule, slot);
  motion.held.value = false;
  motion.at.value = slot;
  motion.leaving.value = NONE;
  motion.turn.value = 0;
  motion.away.value = withTiming(slot === HOME ? 1 : 0, FOLLOW);
  motion.shown.value = withTiming(slot === HOME ? 0 : 1, FADE);
  motion.goal.value = goal;
  motion.lag.value = pill - goal;
  motion.lag.value = withTiming(0, FOLLOW, (finished) => {
    if (finished === true) done?.();
  });
}

/** A press on `slot`, or an opening from elsewhere; no motion when it is there or on its way. */
export function turnTo(
  motion: TabMotion,
  capsule: Capsule,
  reduced: boolean,
  slot: number,
  done?: () => void,
): void {
  'worklet';
  if (slot === motion.at.value) {
    if (motion.leaving.value === NONE && motion.lag.value === 0) done?.();
    return;
  }
  if (reduced) {
    restAt(motion, capsule, slot);
    done?.();
    return;
  }
  const now = pagesNow(motion, capsule);
  const still = Math.abs(now.place - centreAt(capsule.centres, now.at)) < 1;
  if (now.leaving === NONE && !still) {
    // The pages are still on their way from a drag: they go on from there.
    carryTo(motion, capsule, reduced, slot, done);
    return;
  }
  const start = startTurn(capsule.centres, now, slot);
  const hidden = motion.shown.value === 0;
  const pill = hidden ? pillAt(capsule, HOME) : motion.goal.value + motion.lag.value;
  const goal = pillAt(capsule, slot);
  motion.at.value = slot;
  motion.leaving.value = start.leaving;
  motion.away.value = slot === HOME ? 1 : 0;
  motion.shown.value = withTiming(slot === HOME ? 0 : 1, FADE);
  motion.goal.value = goal;
  motion.lag.value = pill - goal;
  motion.lag.value = withTiming(0, PRESS);
  motion.turn.value = start.turn;
  motion.turn.value = withTiming(1, PRESS, (finished) => {
    if (finished !== true) return;
    motion.leaving.value = NONE;
    motion.lag.value = 0;
    done?.();
  });
}

/** A finger at `x` starts to drag: the pill comes to it, or on home appears under it. */
export function grab(motion: TabMotion, reduced: boolean, x: number): void {
  'worklet';
  const lag = motion.shown.value === 0 ? 0 : motion.goal.value + motion.lag.value - x;
  motion.held.value = true;
  motion.leaving.value = NONE;
  motion.turn.value = 0;
  motion.goal.value = x;
  motion.lag.value = lag;
  motion.lag.value = reduced ? 0 : withTiming(0, FOLLOW);
  motion.away.value = reduced ? 0 : withTiming(0, FOLLOW);
  motion.shown.value = reduced ? 1 : withTiming(1, FADE);
}
