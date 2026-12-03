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
import {
  addDays,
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
    if (seen === undefined || session.sequenceNumber < seen.sequenceNumber) firsts.set(month, session);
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
        : moveInMonthBlock({ anchor, date: session.dateLocal, dayOfWeek: to.dayOfWeek as DayOfWeek });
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
