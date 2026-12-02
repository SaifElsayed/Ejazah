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
// The review session (2026-12-02): the answer is the wire's, so `party_suspended` is answered
// `renewal_unavailable`, which names no party (the owner's intent: the teacher never learns the
// student is suspended). This rule is the one place the internal cause becomes the wire's; the
// internal one rides beside it in `cause`, for the log line only.
import { addDays } from '@ijazah/time';

/** Follow-up 1's three causes, read by the step at the end and by the late turn-on alike. */
export type RenewalPartiesRefusal = 'package_inactive' | 'payee_unverified' | 'party_suspended';

/** Each internal cause as the teacher reads it (`programme.get`, the `CONFLICT` cause). */
const WIRE_STATE = {
  package_inactive: 'package_inactive',
  payee_unverified: 'payee_unverified',
  party_suspended: 'renewal_unavailable',
} as const satisfies Record<RenewalPartiesRefusal, string>;

export type RenewalLateOpenState =
  'can_open' | 'late_open_passed' | 'time_taken' | (typeof WIRE_STATE)[RenewalPartiesRefusal];

/** A late turn-on's outcome for one ended enrollment. */
export interface RenewalLateOpen {
  readonly state: RenewalLateOpenState;
  readonly endedAt: Date;
  readonly until: Date;
  /** For one of Follow-up 1's three: the internal cause, for the log line only, never the wire. */
  readonly cause?: RenewalPartiesRefusal;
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
  const outcome = { endedAt: facts.endedAt, until };
  if (facts.at.getTime() > until.getTime()) return { state: 'late_open_passed', ...outcome };
  const cause = await facts.refusal();
  if (cause !== null) return { state: WIRE_STATE[cause], ...outcome, cause };
  return { state: (await facts.timeTaken()) ? 'time_taken' : 'can_open', ...outcome };
}
