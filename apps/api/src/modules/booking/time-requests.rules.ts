// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-123, DEC-125; FR-775, FR-776, FR-783; ADR
// 0028 D4; owner-decisions §C1 13, §C3 22): the mid-subscription swap's plan and a party's count,
// pure. No database, no clock: the service reads every fact under its locks and the database's
// clock, then asks these.
//
// THE MONTH. A programme month is the 28 days from its first session as first generated, an anchor
// that never moves, read in the teacher's zone (the sessions' own `scheduled_date_local`, in the
// enrollment's `snapshot_slot_timezone`, the slots' zone, ADR 0028 D5), in four 7-day blocks
// (`packages/time`'s `moveInMonthBlock`). The month's first session as generated is its lowest
// sequence number among its sessions that are no make-up (a postponement leaves the original row
// with its date). A swap accepted after the month was generated may have moved that session inside
// the first block; the anchor is found again by walking the enrollment's accepted swaps back, newest
// first, from the session's current weekly time to the time it had at generation, and taking that
// weekday on or before the session's date (`monthAnchorOf`). No column stores the anchor (ERD has
// none; the residual ambiguity is lane e1's question Q-e1-1).
//
// THE PLAN. Each session on the replaced time (its weekday and start in the teacher's zone) that is
// `scheduled`, of a programme month and no make-up, moves to the new weekday inside its own block,
// at the new time's start, resolved by `packages/time` on its own date (R-TIME-2; a DST gap moves the
// instant, never the asked date). It stays where it is, and the plan says why, when:
//   - `within_start`: its start or its new start is before `cutAt` (the acceptance plus
//     `time_swap_start_hours`): the swap applies 24 hours after the accept, and a block whose old
//     session or new occurrence is past or under that keeps the old time (DEC-123);
//   - `open_matter`: something is open on it (a pending cancellation request, an open complaint on
//     the enrollment), DEC-123;
//   - `outside_month`: the hard guard, its new date outside [anchor, anchor + 28 days), logged by
//     the caller for the administrator;
//   - `same_day`: its new date already holds another session of the enrollment (never two on one
//     day).
// The count never changes: a plan moves sessions, it adds and removes none. The old time stays held
// until the last session still on it ends (`heldUntilAt`, DEC-123; FR-776).
import { RECITATION_SESSIONS_PER_WEEKLY_TIME, slotDayOfWeek } from '@ijazah/contracts';
import {
  addDays,
  addHours,
  dayOfWeekOfDate,
  type DayOfWeek,
  latestOnOrBefore,
  type LocalDate,
  type LocalTime,
  moveInMonthBlock,
  type Occurrence,
  resolveOccurrences,
  type TimeZoneId,
} from '@ijazah/time';

/** A weekly time as a session reads it: its weekday and local start in the teacher's zone. */
export interface TimeKey {
  readonly dayOfWeek: number;
  readonly startTimeLocal: LocalTime;
}

/** A session of the enrollment as the plan reads it. */
export interface PlannedSession {
  readonly id: string;
  /** Its programme month; null on the assessment (session 1), never moved. */
  readonly programmeMonth: number | null;
  readonly sequenceNumber: number;
  readonly dateLocal: LocalDate;
  readonly startTimeLocal: LocalTime;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly status: string;
  readonly isMakeup: boolean;
  /** Something open on it: a pending cancellation request, an open complaint on the enrollment. */
  readonly openMatter: boolean;
  /** When it was generated: its month's batch. */
  readonly createdAt: Date;
}

/** An accepted swap of the enrollment: the time it replaced, the time it put in, when. */
export interface AcceptedSwap {
  readonly from: TimeKey;
  readonly to: TimeKey;
  readonly at: Date;
}

/** Why a session on the replaced time stays where it is. */
export type KeptReason = 'within_start' | 'open_matter' | 'outside_month' | 'same_day';

/** A session moved: its old and new local dates, its new start and the instants resolved. */
export interface SessionMove {
  readonly sessionId: string;
  readonly fromDate: LocalDate;
  readonly toDate: LocalDate;
  readonly startTimeLocal: LocalTime;
  readonly startsAt: Date;
  readonly endsAt: Date;
  /** The new place as `packages/time` resolved it, for the booking's overlap check. */
  readonly occurrence: Occurrence;
}

/** What an accepted swap does to the enrollment's sessions. */
export interface SwapPlan {
  readonly moves: readonly SessionMove[];
  readonly kept: readonly { readonly sessionId: string; readonly reason: KeptReason }[];
  /** The end of the last session still on the old time; null when none stays on it. */
  readonly heldUntilAt: Date | null;
}

const sameTime = (one: TimeKey, other: TimeKey): boolean =>
  one.dayOfWeek === other.dayOfWeek && one.startTimeLocal === other.startTimeLocal;

const timeOf = (session: Pick<PlannedSession, 'dateLocal' | 'startTimeLocal'>): TimeKey => ({
  dayOfWeek: dayOfWeekOfDate(session.dateLocal),
  startTimeLocal: session.startTimeLocal,
});

/**
 * The month's anchor from its first session as generated: the swaps accepted after the month was
 * generated walked back, newest first, from the session's current time to its time at generation;
 * the anchor is that weekday on or before the session's date (a session moves only inside its own
 * block, the first block starting at the anchor).
 */
export function monthAnchorOf(
  first: Pick<PlannedSession, 'dateLocal' | 'startTimeLocal' | 'createdAt'>,
  swaps: readonly AcceptedSwap[],
): LocalDate {
  let current = timeOf(first);
  const later = swaps
    .filter(({ at }) => at.getTime() > first.createdAt.getTime())
    .toSorted((one, other) => other.at.getTime() - one.at.getTime());
  for (const swap of later) {
    if (sameTime(swap.to, current)) current = swap.from;
  }
  return latestOnOrBefore(first.dateLocal, current.dayOfWeek as DayOfWeek);
}

/** Each programme month's anchor, from its lowest-numbered session that is no make-up. */
export function monthAnchorsOf(
  sessions: readonly PlannedSession[],
  swaps: readonly AcceptedSwap[],
): ReadonlyMap<number, LocalDate> {
  const firsts = new Map<number, PlannedSession>();
  for (const session of sessions) {
    const month = session.programmeMonth;
    if (month === null || session.isMakeup) continue;
    const seen = firsts.get(month);
    if (seen === undefined || session.sequenceNumber < seen.sequenceNumber)
      firsts.set(month, session);
  }
  const anchors = new Map<number, LocalDate>();
  for (const month of [...firsts.keys()].toSorted((one, other) => one - other)) {
    const first = firsts.get(month);
    if (first !== undefined) anchors.set(month, monthAnchorOf(first, swaps));
  }
  return anchors;
}

/** The swap's moves and what stays, for the sessions of the enrollment (this file's head). */
export function swapPlan(input: {
  readonly sessions: readonly PlannedSession[];
  readonly anchors: ReadonlyMap<number, LocalDate>;
  readonly from: TimeKey;
  readonly to: TimeKey & { readonly durationMinutes: number; readonly timezone: TimeZoneId };
  readonly cutAt: Date;
}): SwapPlan {
  const { from, to, cutAt } = input;
  const scheduled = input.sessions.filter(({ status }) => status === 'scheduled');
  const busy = new Set(scheduled.map(({ dateLocal }) => dateLocal));
  const moves: SessionMove[] = [];
  const kept: { sessionId: string; reason: KeptReason }[] = [];
  const onOld = scheduled
    .filter((session) => !session.isMakeup && session.programmeMonth !== null)
    .filter((session) => sameTime(timeOf(session), from))
    .toSorted((one, other) => one.sequenceNumber - other.sequenceNumber);
  for (const session of onOld) {
    const keep = (reason: KeptReason) => kept.push({ sessionId: session.id, reason });
    if (session.startsAt.getTime() < cutAt.getTime()) {
      keep('within_start');
      continue;
    }
    if (session.openMatter) {
      keep('open_matter');
      continue;
    }
    const anchor = input.anchors.get(session.programmeMonth ?? 0);
    const moved =
      anchor === undefined
        ? ({ kind: 'outside_month' } as const)
        : moveInMonthBlock({
            anchor,
            date: session.dateLocal,
            dayOfWeek: to.dayOfWeek as DayOfWeek,
          });
    if (moved.kind === 'outside_month') {
      keep('outside_month');
      continue;
    }
    const [occurrence] = resolveOccurrences(
      {
        dayOfWeek: to.dayOfWeek as DayOfWeek,
        startTimeLocal: to.startTimeLocal,
        durationMinutes: to.durationMinutes,
        timezone: to.timezone,
      },
      { fromLocalDate: moved.date, count: 1 },
    );
    if (occurrence === undefined) throw new Error('resolveOccurrences returned no occurrence');
    if (Date.parse(occurrence.startsAt) < cutAt.getTime()) {
      keep('within_start');
      continue;
    }
    if (busy.has(moved.date)) {
      keep('same_day');
      continue;
    }
    busy.delete(session.dateLocal);
    busy.add(moved.date);
    moves.push({
      sessionId: session.id,
      fromDate: session.dateLocal,
      toDate: moved.date,
      startTimeLocal: occurrence.requestedStartTimeLocal,
      startsAt: new Date(occurrence.startsAt),
      endsAt: new Date(occurrence.endsAt),
      occurrence,
    });
  }
  const movedIds = new Set(moves.map(({ sessionId }) => sessionId));
  const stays = onOld.filter(({ id }) => !movedIds.has(id));
  const heldUntilAt = stays.reduce<Date | null>(
    (latest, { endsAt }) => (latest === null || endsAt > latest ? endsAt : latest),
    null,
  );
  return { moves, kept, heldUntilAt };
}

/**
 * When a party may send its next request (FR-783; SRS DEC-125): its counted requests (not withdrawn
 * within the grace minutes, not returned by an administrator), oldest first, in cycles of `count`;
 * once a cycle is full the party waits `waitDays` from its last request; a request at or after the
 * wait's end starts a new cycle. Null when the party may send at `now`.
 */
export function nextAllowedAt(
  counted: readonly Date[],
  rule: { readonly count: number; readonly waitDays: number },
  now: Date,
): Date | null {
  let inCycle = 0;
  let until: Date | null = null;
  for (const at of counted.toSorted((one, other) => one.getTime() - other.getTime())) {
    if (until !== null && at.getTime() >= until.getTime()) {
      inCycle = 0;
      until = null;
    }
    inCycle += 1;
    if (inCycle >= rule.count) until = new Date(addDays(at, rule.waitDays));
  }
  return until !== null && now.getTime() < until.getTime() ? until : null;
}

/**
 * B-MW lane h, round 6: the requests a party has left before the wait, by `nextAllowedAt`'s walk of
 * its counted requests in cycles of `count`: none while it waits, the whole count once the wait is
 * over, otherwise `count` less those in the cycle (never below none, a count lowered meanwhile).
 */
export function requestsLeftOf(
  counted: readonly Date[],
  rule: { readonly count: number; readonly waitDays: number },
  now: Date,
): number {
  let inCycle = 0;
  let until: Date | null = null;
  for (const at of counted.toSorted((one, other) => one.getTime() - other.getTime())) {
    if (until !== null && at.getTime() >= until.getTime()) {
      inCycle = 0;
      until = null;
    }
    inCycle += 1;
    if (inCycle >= rule.count) until = new Date(addDays(at, rule.waitDays));
  }
  if (until === null) return Math.max(rule.count - inCycle, 0);
  return now.getTime() < until.getTime() ? 0 : rule.count;
}

// 006:T042 of specs/006-programme (B-MW lane e2; SRS DEC-124; FR-778, FR-780, FR-781; owner-decisions
// §C2 15 to 17, §D 26, §G 36): the next month at a recitation renewal, pure.
//
// THE WINDOW. A recitation package is one month (T035), so «the month's end» is the end of its last
// session still held (none cancelled, postponed or withdrawn). The section shows from
// `next_month_section_days` days of 24 hours before that end (`opensAt`), until the renewal opens; a
// request is sent until `next_month_cutoff_hours` before the last session's start (`cutoffAt`).
//
// THE TIMES. The next month's times are the enrollment's current ones with its accepted next-month
// requests applied in the order they were accepted: an add after the others, a swap in its replaced
// time's place.
//
// THE CAP. Above the recitation cap at the opening, the first `cap` times in week order from Saturday
// (each day's earlier start first) are kept, in the student's order; the rest are cut (§D 26, §G 36).
//
// THE COUNT. The renewal is a month of exactly four sessions per time (DEC-122; owner-decisions §H 54,
// 2026-12-03: 4 × the next month's N, whatever the ended programme's count).

/** A session's statuses that hold no time: cancelled, postponed, a withdrawn make-up. */
const NOT_HELD: ReadonlySet<string> = new Set([
  'cancelled_by_agreement',
  'cancelled_by_admin',
  'postponed',
  'makeup_withdrawn',
]);

/** A month's sessions per weekly time (DEC-122): the recitation month's own constant. */
export const SESSIONS_PER_TIME_A_MONTH = RECITATION_SESSIONS_PER_WEEKLY_TIME;

/** Saturday, the week's last day in the ERD's numbering (Sunday 0 … Saturday 6): the slot day's bound. */
const SATURDAY = slotDayOfWeek.maxValue;
/** Saturday first (§G 36): Saturday is 0, Sunday 1, … Friday 6. */
const weekOrderOf = (dayOfWeek: number): number => (dayOfWeek === SATURDAY ? 0 : dayOfWeek + 1);

/** A session as the next month's window reads it. */
export interface MonthSession {
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly status: string;
}

/** The next month's window of an enrollment (this block's head). */
export interface NextMonthWindow {
  readonly lastSessionStartsAt: Date;
  readonly lastSessionEndsAt: Date;
  readonly opensAt: Date;
  readonly cutoffAt: Date;
}

/** The window of `sessions`, or null when none is still held. */
export function nextMonthWindowOf(
  sessions: readonly MonthSession[],
  rule: { readonly sectionDays: number; readonly cutoffHours: number },
): NextMonthWindow | null {
  const last = sessions
    .filter(({ status }) => !NOT_HELD.has(status))
    .reduce<MonthSession | null>(
      (latest, session) =>
        latest === null || session.startsAt.getTime() > latest.startsAt.getTime()
          ? session
          : latest,
      null,
    );
  if (last === null) return null;
  return {
    lastSessionStartsAt: last.startsAt,
    lastSessionEndsAt: last.endsAt,
    opensAt: new Date(addDays(last.endsAt, -rule.sectionDays)),
    cutoffAt: new Date(addHours(last.startsAt, -rule.cutoffHours)),
  };
}

/** Where `now` stands in the window: before it, open to sends, or past the send cut-off. */
export type NextMonthState = 'before' | 'open' | 'past_cutoff';

export function nextMonthStateOf(window: NextMonthWindow, now: Date): NextMonthState {
  if (now.getTime() < window.opensAt.getTime()) return 'before';
  return now.getTime() < window.cutoffAt.getTime() ? 'open' : 'past_cutoff';
}

/** A weekly time of the next month: its slot, the slot's day and start, its position. */
export interface NextTime {
  readonly slotId: string;
  readonly dayOfWeek: number;
  readonly startTimeLocal: LocalTime;
  readonly position: number;
}

/** An accepted next-month request, applied in the order accepted. */
export interface AcceptedNextChange {
  readonly kind: 'next_add' | 'next_swap';
  /** The time a swap replaces; null on an add. */
  readonly replacedSlotId: string | null;
  readonly proposed: Omit<NextTime, 'position'>;
}

/** The next month's times (this block's head), in position order. */
export function nextMonthTimesOf(
  current: readonly NextTime[],
  accepted: readonly AcceptedNextChange[],
): readonly NextTime[] {
  const times = [...current];
  for (const { kind, replacedSlotId, proposed } of accepted) {
    if (kind === 'next_add') {
      const last = Math.max(0, ...times.map(({ position }) => position));
      times.push({ ...proposed, position: last + 1 });
      continue;
    }
    const index = times.findIndex(({ slotId }) => slotId === replacedSlotId);
    const replaced = times[index];
    if (replaced !== undefined) times[index] = { ...proposed, position: replaced.position };
  }
  return times.toSorted((one, other) => one.position - other.position);
}

/** The cap's cut at the opening (this block's head). */
export function capCutOf(
  times: readonly NextTime[],
  cap: number,
): { readonly kept: readonly NextTime[]; readonly cut: readonly NextTime[] } {
  const ordered = times.toSorted((one, other) => one.position - other.position);
  if (ordered.length <= cap) return { kept: ordered, cut: [] };
  const keptIds = new Set(
    times
      .toSorted((one, other) =>
        one.dayOfWeek === other.dayOfWeek
          ? one.startTimeLocal.localeCompare(other.startTimeLocal)
          : weekOrderOf(one.dayOfWeek) - weekOrderOf(other.dayOfWeek),
      )
      .slice(0, cap)
      .map(({ slotId }) => slotId),
  );
  return {
    kept: ordered.filter(({ slotId }) => keptIds.has(slotId)),
    cut: ordered.filter(({ slotId }) => !keptIds.has(slotId)),
  };
}

/** The renewal's session count (this block's head). */
export function nextSessionCountOf(nextTimes: number): number {
  return SESSIONS_PER_TIME_A_MONTH * nextTimes;
}
