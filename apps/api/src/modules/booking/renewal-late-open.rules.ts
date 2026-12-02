// 006:T028 amended (B-FA lane r2; SRS DEC-116's note and FR-754's note of 2026-12-01; the owner's
// Q-8 (b) modified and round 4 (a), and his «موافق» on the teacher seeing a late turn-on's outcome
// before pressing): the late turn-on's one rule. `programme.get`'s `renewalLateOpen` (no lock) and
// `programme.setRenewal` (under its locks) both answer through it, so the screen and the procedure
// never disagree. Within `renewal_late_open_days` of the enrollment's end, the end + the days
// included, and with its weekly time free: `can_open`; past the days: `late_open_passed`, the time
// never read; else `time_taken`. `until` is the end + the days, whole days by `packages/time`.
// PR #165 r1, the owner's «موافق ب» (2026-12-02; «يبان مقفول من الأول، مش يضغط ويترفض»): within the
// days, Follow-up 1's checks are read before the weekly time (`package_inactive`, `payee_unverified`,
// `party_suspended`, the step's own function), so each shows before a press and is refused alike.
import { addDays } from '@ijazah/time';

/** Follow-up 1's three causes, read by the step at the end and by the late turn-on alike. */
export type RenewalPartiesRefusal = 'package_inactive' | 'payee_unverified' | 'party_suspended';

export type RenewalLateOpenState =
  'can_open' | 'late_open_passed' | 'time_taken' | RenewalPartiesRefusal;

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
  /** Follow-up 1's checks, read only within the days, before the weekly time; null when they pass. */
  readonly refusal: () => Promise<RenewalPartiesRefusal | null>;
  /** Whether the weekly time is taken now, read only within the days. */
  readonly timeTaken: () => Promise<boolean>;
}): Promise<RenewalLateOpen> {
  const until = new Date(addDays(facts.endedAt, facts.lateDays));
  return { state: await stateOf(facts, until), endedAt: facts.endedAt, until };
}

async function stateOf(
  facts: Parameters<typeof renewalLateOpenOf>[0],
  until: Date,
): Promise<RenewalLateOpenState> {
  if (facts.at.getTime() > until.getTime()) return 'late_open_passed';
  const refusal = await facts.refusal();
  if (refusal !== null) return refusal;
  return (await facts.timeTaken()) ? 'time_taken' : 'can_open';
}
