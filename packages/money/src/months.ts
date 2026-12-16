// 006:T053 (ADR 0031 D2; FR-748, FR-807): the one division of a rest over its months, shared by the
// pounds' `programmeMonthAmount` and the order's currency's `moneyMonthAmount`. Not published.
import { programmeMonthCount, programmeMonthSessions } from './index.js';

/** `value` ÷ `by`, rounded up to a whole multiple of `step`; whole numbers only (R-MONEY-1). */
export function dividedUp(value: bigint, by: bigint, step = 1n): bigint {
  const unit = by * step;
  return ((value + unit - 1n) / unit) * step;
}

/**
 * A rest's months: how many, each one before the last, and what those leave for the last. A session
 * is rounded up to `step`: the piaster for pounds, the currency's pay step for the others.
 */
export function monthsOfRest(
  rest: number,
  sessionCount: number,
  weeklyTimes: number,
  step = 1,
): { readonly monthCount: number; readonly full: bigint; readonly last: bigint } {
  const monthCount = programmeMonthCount(sessionCount, weeklyTimes);
  const session = dividedUp(BigInt(rest), BigInt(sessionCount), BigInt(step));
  const full = session * BigInt(programmeMonthSessions(weeklyTimes));
  return { monthCount, full, last: BigInt(rest) - full * BigInt(monthCount - 1) };
}
