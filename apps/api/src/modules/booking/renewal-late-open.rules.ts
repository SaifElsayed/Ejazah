// 006:T028 amended (B-FA lane r2; SRS DEC-116's note and FR-754's note of 2026-12-01; the owner's
// Q-8 (b) modified and round 4 (a), and his «موافق» on the teacher seeing a late turn-on's outcome
// before pressing): the late turn-on's one rule. `programme.get`'s `renewalLateOpen` (no lock) and
// `programme.setRenewal` (under its locks) both answer through it, so the screen and the procedure
// never disagree. Within `renewal_late_open_days` of the month's end (below), the end + the days
// included, and with its weekly time free: `can_open`; past the days: `late_open_passed`, the time
// never read; else `time_taken`. `until` is the end + the days, whole days by `packages/time`.
// PR #165 r1, the owner's «موافق ب» (2026-12-02; «يبان مقفول من الأول، مش يضغط ويترفض»): within the
// days, Follow-up 1's checks are read before the weekly time (`package_inactive`, `payee_unverified`,
// `party_suspended`, the step's own function), so each shows before a press and is refused alike.
// The review session (2026-12-02): the answer is the wire's, so `party_suspended` is answered
// `renewal_unavailable`, which names no party (the owner's intent: the teacher never learns the
// student is suspended). This rule is the one place the internal cause becomes the wire's; the
// internal one rides beside it in `cause`, for the log line only. 003:T144 (batch A1): the two
// declared genders differing (`gender_mismatch`) is answered `renewal_unavailable` too: the teacher
// never learns the student's. 003:T145 (SRS DEC-156): a hidden package renews, so `package_inactive`
// is a deleted one alone.
//
// THE MONTH'S END (006:T047 of specs/006-programme, R4 lane B; SRS DEC-133; FR-754 as amended,
// FR-802). The one instant the renewal opens at, the late turn-on and the weekly time's release count
// from, and the next month's section reads: the latest scheduled end among the enrollment's regular
// sessions, whatever their status. A make-up is never one (`makeup_for_session_id`), nor is the
// assessment (number 1, no month); a restored enrollment's added weeks are, though they carry no
// month. A moved or postponed session keeps its own row and its own time, and its new time is
// written as a make-up of it (`004:` T090, FR-515), so a move never moves this instant; a session
// cancelled keeps its time too. A weekly time's swap moves the row itself (T041), and this with it.
//
// THE WEEKLY TIME'S RELEASE (006:T047 (14); SRS FR-BOOK-10 as amended 2026-12-12). A make-up never
// holds the weekly time, so an ended month not renewed gives it back whatever make-ups remain
// (`weeklyTimeReleaseOf`): never while a renewal is open; at once where a paid renewal does not carry
// one of its times (as Q-e2-5 (a) frees it); nothing where the renewal carries them all (they are its
// own now); else on FR-BOOK-10's date, the last regular session's local date plus the buffer and one
// week, and with no renewal opened, not before the late-open days have passed. The renewal may open at
// the end + the days itself, the release only after it, so no instant admits both.
import { addDays, type LocalDate } from '@ijazah/time';

/** §3.14 (2026-12-01): the days after the month's end its renewal may still open (7). */
export const RENEWAL_LATE_OPEN_DAYS_SETTING = 'renewal_late_open_days';

/** Follow-up 1's causes and 003:T144's, read by the step at the end and by the late turn-on alike. */
export type RenewalPartiesRefusal =
  'package_inactive' | 'payee_unverified' | 'party_suspended' | 'gender_mismatch';

/** Each internal cause as the teacher reads it (`programme.get`, the `CONFLICT` cause). */
const WIRE_STATE = {
  package_inactive: 'package_inactive',
  payee_unverified: 'payee_unverified',
  party_suspended: 'renewal_unavailable',
  gender_mismatch: 'renewal_unavailable',
} as const satisfies Record<RenewalPartiesRefusal, string>;

export type RenewalLateOpenState =
  'can_open' | 'late_open_passed' | 'time_taken' | (typeof WIRE_STATE)[RenewalPartiesRefusal];

/** A late turn-on's outcome for one ended enrollment. */
export interface RenewalLateOpen {
  readonly state: RenewalLateOpenState;
  readonly endedAt: Date;
  readonly until: Date;
  /** For one of `RenewalPartiesRefusal`: the internal cause, for the log line only, never the wire. */
  readonly cause?: RenewalPartiesRefusal;
}

/** 006:T047: a session as the month's end reads it. */
export interface MonthEndSession {
  readonly sequenceNumber: number;
  /** The programme's month; null on the assessment and on a restored enrollment's added weeks. */
  readonly programmeMonth: number | null;
  readonly endsAt: Date;
  /** A make-up, a postponed session's new one or a moved session's new one. */
  readonly isMakeup: boolean;
}

/** The session numbered first with no month: the programme's assessment, never a regular one. */
const isAssessment = ({ sequenceNumber, programmeMonth }: MonthEndSession): boolean =>
  sequenceNumber === 1 && programmeMonth === null;

/** 006:T047: the last regular session of `sessions` (this file's head, THE MONTH'S END), or null. */
export function lastRegularSessionOf<S extends MonthEndSession>(sessions: readonly S[]): S | null {
  return sessions
    .filter((session) => !session.isMakeup && !isAssessment(session))
    .reduce<S | null>(
      (latest, session) =>
        latest === null || session.endsAt.getTime() > latest.endsAt.getTime() ? session : latest,
      null,
    );
}

/** 006:T047: the month's end of `sessions` (this file's head, THE MONTH'S END), or null. */
export const monthEndOf = (sessions: readonly MonthEndSession[]): Date | null =>
  lastRegularSessionOf(sessions)?.endsAt ?? null;

export async function renewalLateOpenOf(facts: {
  /** The month's end (`monthEndOf`). */
  readonly endedAt: Date;
  /** The database's clock. */
  readonly at: Date;
  readonly lateDays: number;
  /** 006:T047: the weekly time already given back: past its days, whatever the setting says since. */
  readonly released?: boolean;
  /** Follow-up 1's checks, read only within the days, before the weekly time; null when they pass. */
  readonly refusal: () => Promise<RenewalPartiesRefusal | null>;
  /** Whether the weekly time is taken now, read only within the days. */
  readonly timeTaken: () => Promise<boolean>;
}): Promise<RenewalLateOpen> {
  const until = new Date(addDays(facts.endedAt, facts.lateDays));
  const outcome = { endedAt: facts.endedAt, until };
  if (facts.released === true || facts.at.getTime() > until.getTime())
    return { state: 'late_open_passed', ...outcome };
  const cause = await facts.refusal();
  if (cause !== null) return { state: WIRE_STATE[cause], ...outcome, cause };
  return { state: (await facts.timeTaken()) ? 'time_taken' : 'can_open', ...outcome };
}

/** 006:T047: where the renewal of an ended month stands, as the weekly time's release reads it. */
export type MonthRenewal =
  /** No enrollment of the student on the package since the month's end. */
  | 'none'
  /** One offered and not yet paid: it holds the weekly time. */
  | 'open'
  /** Paid, carrying every time of the ended month. */
  | 'carries_all'
  /** Paid, without one of them (cut at the cap, taken out, or swapped). */
  | 'dropped_a_time'
  /** One since the end that neither waits nor was paid: lapsed, or a new booking of another time. */
  | 'lapsed';

/** Why the weekly time is released, or why it is not yet. */
export type WeeklyTimeRelease =
  | { readonly due: true; readonly cause: 'not_renewed' | 'renewal_lapsed' | 'time_not_carried' }
  | {
      readonly due: false;
      readonly reason:
        'month_not_ended' | 'renewal_open' | 'renewed' | 'may_still_open' | 'before_date';
    };

/** 006:T047: whether an ended month's weekly time is released now (this file's head). */
export function weeklyTimeReleaseOf(facts: {
  readonly endedAt: Date | null;
  readonly at: Date;
  /** The local date now, in the enrollment's zone, and FR-BOOK-10's, read there too. */
  readonly today: LocalDate;
  readonly releasedOn: LocalDate;
  readonly lateDays: number;
  readonly renewal: MonthRenewal;
}): WeeklyTimeRelease {
  const { endedAt, at, today, releasedOn, lateDays, renewal } = facts;
  if (endedAt === null || endedAt.getTime() > at.getTime()) {
    return { due: false, reason: 'month_not_ended' };
  }
  if (renewal === 'open') return { due: false, reason: 'renewal_open' };
  if (renewal === 'carries_all') return { due: false, reason: 'renewed' };
  if (renewal === 'dropped_a_time') return { due: true, cause: 'time_not_carried' };
  if (renewal === 'none' && at.getTime() <= new Date(addDays(endedAt, lateDays)).getTime()) {
    return { due: false, reason: 'may_still_open' };
  }
  // Canonical local dates order as text.
  if (today < releasedOn) return { due: false, reason: 'before_date' };
  return { due: true, cause: renewal === 'none' ? 'not_renewed' : 'renewal_lapsed' };
}
