// 006:T055 (FR-809; ADR 0031 D8): how far a rate moved from the one in force. A rate is a ratio and
// not an amount, so this is not `packages/money`'s; whole-number arithmetic all the same.
import type { RateE8 } from '@ijazah/money';

const PERCENT = 100n;
/** Tenths of a percent to the whole. */
const PER_MILLE = 1000n;
const TENTHS = 10;

function distance(from: RateE8, to: RateE8): bigint {
  return to > from ? BigInt(to) - BigInt(from) : BigInt(from) - BigInt(to);
}

/** Whether `to` is more than `percent` away from `from`, up or down; exactly `percent` is not. */
export function movedPast(from: RateE8, to: RateE8, percent: number): boolean {
  return distance(from, to) * PERCENT > BigInt(from) * BigInt(percent);
}

/** The move in percent to one decimal, half up, negative for a fall: 50 → 61 is 22. */
export function movedPercent(from: RateE8, to: RateE8): number {
  const base = BigInt(from);
  const tenths = Number((distance(from, to) * PER_MILLE * 2n + base) / (base * 2n));
  return (to < from && tenths !== 0 ? -tenths : tenths) / TENTHS;
}
