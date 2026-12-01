// 006:T028 amended (B-FA lane r2; SRS DEC-116's note and FR-754's note of 2026-12-01; the owner's
// Q-8 (b) modified and round 4 (a), and his «موافق» on the teacher seeing a late turn-on's outcome
// before pressing): the late turn-on's one rule. `programme.get`'s `renewalLateOpen` (no lock) and
// `programme.setRenewal` (under its locks) both answer through it, so the screen and the procedure
// never disagree. Within `renewal_late_open_days` of the enrollment's end, the end + the days
// included, and with its weekly time free: `can_open`; past the days: `late_open_passed`, the time
// never read; else `time_taken`. `until` is the end + the days, whole days by `packages/time`.
import { addDays } from '@ijazah/time';

export type RenewalLateOpenState = 'can_open' | 'late_open_passed' | 'time_taken';

/** A late turn-on's outcome for one ended enrollment. */
export interface RenewalLateOpen {
  readonly state: RenewalLateOpenState;
  readonly endedAt: Date;
  readonly until: Date;
}

export async function renewalLateOpenOf(facts: {
  /** The enrollment's `completed` event. */
  readonly endedAt: Date;
  /** The database's clock. */
  readonly at: Date;
  readonly lateDays: number;
  /** Whether the weekly time is taken now, read only within the days. */
  readonly timeTaken: () => Promise<boolean>;
}): Promise<RenewalLateOpen> {
  const until = new Date(addDays(facts.endedAt, facts.lateDays));
  const state: RenewalLateOpenState =
    facts.at.getTime() > until.getTime()
      ? 'late_open_passed'
      : (await facts.timeTaken())
        ? 'time_taken'
        : 'can_open';
  return { state, endedAt: facts.endedAt, until };
}
