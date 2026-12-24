// T013 (FR-442, FR-443, FR-444; R-SESS-4; research R-305): a session's outcome from its recorded
// attendance, decided once by the evaluation (T014) after the scheduled end. Pure: no database, no
// clock, no setting read and no log; the caller hands in the session's events
// (`session_participant_events`), its window, the outage windows overlapping it (`provider_outages`)
// and the five settings, and writes what comes back. Instant arithmetic is `@ijazah/time`'s
// (R-TIME-1); here only whole seconds are compared.
//
// 1. Per connection (`connection_ref`): an interval from its `joined` to its first later `left`; a
//    `left` with no open interval ignored; a connection never left closing at the first `room_ended`
//    at or after its join, or at the scheduled end, whichever is first; nothing past the scheduled
//    end. A connection beginning at or after the scheduled end is dropped here, before any of T003's
//    operations sees it: `intervalsOf` refuses an inverted interval with `TimeError`, which would
//    fail the evaluation every minute and leave the session unevaluated (R-SESS-2; the owner's
//    decision of 2026-11-06 on T003's signatures).
// 2. Per participant: the union of their connections.
// 3. Joined (FR-442): a connection began no later than start + `joinWindowMinutes`, and the union
//    within [start − `earlyJoinLeadMinutes`, end] measures at least `minimumConnectionSeconds`.
// 4. Simultaneous (FR-443, R-SESS-4): the intersection of the two unions, clipped to [start, end].
// 5. The outcome by SRS §3.7.5's table as 004:T109 (DEC-189) amended it, the first line that holds:
//    a. an outage window overlapping [start, end];
//    b. together ⌈`attendanceThresholdPct` % × length⌉ seconds or more: `done`, whenever each entered;
//    c. both entered by the moment of step 6 (004:T110, DEC-193: the join window and the wait after it,
//       minute 15) and were together `minimumConnectionSeconds` or more: `done`, however short (the
//       parties may dispute it, FR-DISPUTE-1);
//    d. each alone: the teacher is present only when they entered in the join window and were still
//       there `waitAfterWindowMinutes` after it closed (step 6). Teacher present: `student_no_show`,
//       or `done` when the student was there then too. Else the student who joined (step 3) meets the
//       teacher's absence, however early they left: `teacher_no_show`. Else nobody's: `both_no_show`.
// 6. There at an instant: a connection holds it, or the gap around it is shorter than
//    `minimumConnectionSeconds` (a connection cut and rejoined, FR-SESS-18).
//
// `under_threshold` is no longer an outcome of the evaluation (T109); sessions settled so before it
// keep it, in the review queue.
//
// ONE SECOND (LiveKit's resolution; R-305 as amended by the owner's decision of 2026-11-08): every
// instant is floored to its second before anything is compared, and within one second of one
// connection a `left` closes an interval already open on it (a `joined` in that second then
// reopening it: a reconnect, with no gap); otherwise the `joined` opens it and the same second's
// `left` closes it at zero length. Different connections never meet here: intervals are paired per
// connection, and touching intervals of one participant unite. Reading each second only for
// whether it holds a `joined`, a `left` or both makes the result independent of the events' order
// and of a duplicate (a `joined` while open, or a `left` while closed, changes nothing).
import type { SessionStatus } from '@ijazah/contracts';
import {
  addMinutes,
  addSeconds,
  clip,
  intersect,
  type Interval,
  measureSeconds,
  percentOfSeconds,
  union,
  unixSeconds,
} from '@ijazah/time';

/**
 * One `session_participant_events` row as the rules read it: `kind` is its `event_type`. A
 * participant's event carries its `user_id` and `connection_ref`; `room_ended` carries neither (ERD
 * §15 rule 41).
 */
export type AttendanceEvent =
  | {
      readonly kind: 'joined' | 'left';
      readonly userId: string;
      readonly connectionRef: string;
      readonly occurredAt: Date;
    }
  | { readonly kind: 'room_ended'; readonly occurredAt: Date };

/**
 * The session being evaluated: its scheduled start and end (`sessions.scheduled_start_at` and
 * `scheduled_end_at`), its two participants, and the `provider_outages` windows the caller found
 * overlapping it (any given that do not overlap are ignored).
 */
export interface AttendanceWindow {
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly teacherUserId: string;
  readonly studentUserId: string;
  readonly outages: readonly Interval[];
}

/**
 * The settings `join_window_minutes`, `attendance_wait_minutes`, `minimum_connection_seconds`,
 * `attendance_threshold_pct`, `early_join_lead_minutes`.
 */
export interface AttendanceSettings {
  readonly joinWindowMinutes: number;
  /** T109: how long after the join window closes a party who is alone must still be there. */
  readonly waitAfterWindowMinutes: number;
  readonly minimumConnectionSeconds: number;
  readonly attendanceThresholdPct: number;
  readonly earlyJoinLeadMinutes: number;
}

/** The five settled rows of SRS §3.7.5's table (T109: `under_threshold` is written no more). */
export type AttendanceOutcome = Extract<
  SessionStatus,
  'done' | 'student_no_show' | 'teacher_no_show' | 'both_no_show' | 'provider_outage'
>;

/**
 * The evaluation's answer: the outcome, the simultaneous seconds it was decided on (written once to
 * `sessions.simultaneous_connected_seconds`, R-DB-4), and who joined by FR-442.
 */
export interface Attendance {
  readonly outcome: AttendanceOutcome;
  readonly simultaneousSeconds: number;
  readonly teacherJoined: boolean;
  readonly studentJoined: boolean;
}

/** The epoch, from which a span's whole seconds count (`unixSeconds`). */
const EPOCH = new Date(0);

interface Mark {
  readonly second: number;
  readonly kind: 'joined' | 'left';
}

/** A span of whole epoch seconds, `[start, end)`. */
interface Span {
  readonly start: number;
  readonly end: number;
}

/** A span's instants, built by `@ijazah/time` (R-TIME-1). */
function intervalOf(span: Span): Interval {
  return {
    startsAt: new Date(addSeconds(EPOCH, span.start)),
    endsAt: new Date(addSeconds(EPOCH, span.end)),
  };
}

/**
 * One connection's spans (step 1), each ending at the scheduled end at the latest, a span beginning
 * at or after it dropped. `roomEnds` is sorted.
 */
function connectionSpans(
  marks: readonly Mark[],
  roomEnds: readonly number[],
  endSecond: number,
): Span[] {
  // Each second the connection saw: whether a `joined`, a `left`, or both fell in it.
  const seconds = new Map<number, { joined: boolean; left: boolean }>();
  for (const mark of marks) {
    const kinds = seconds.get(mark.second) ?? { joined: false, left: false };
    kinds[mark.kind] = true;
    seconds.set(mark.second, kinds);
  }
  const spans: Span[] = [];
  let open: number | undefined;
  for (const [second, kinds] of [...seconds].sort(([a], [b]) => a - b)) {
    if (open !== undefined) {
      // Open: a leave closes it, and a join in the same second reopens it (a reconnect, no gap).
      if (kinds.left) {
        spans.push({ start: open, end: second });
        open = kinds.joined ? second : undefined;
      }
    } else if (kinds.joined) {
      // Not open: the join opens it, and a leave in the same second closes it at zero length.
      if (kinds.left) spans.push({ start: second, end: second });
      else open = second;
    }
  }
  if (open !== undefined) {
    const from = open;
    const roomEnd = roomEnds.find((second) => second >= from);
    spans.push({ start: from, end: Math.min(roomEnd ?? endSecond, endSecond) });
  }
  return spans
    .filter((span) => span.start < endSecond)
    .map((span) => ({ start: span.start, end: Math.min(span.end, endSecond) }));
}

/** Each participant's connections' spans, keyed by user id (steps 1 and 2's input). */
function spansByUser(events: readonly AttendanceEvent[], endSecond: number): Map<string, Span[]> {
  const roomEnds = events
    .filter((event) => event.kind === 'room_ended')
    .map((event) => unixSeconds(event.occurredAt))
    .sort((a, b) => a - b);
  const connections = new Map<string, { userId: string; marks: Mark[] }>();
  for (const event of events) {
    if (event.kind === 'room_ended') continue;
    // A connection belongs to one user; keyed by both so a reference repeated across users stays apart.
    const key = JSON.stringify([event.userId, event.connectionRef]);
    let connection = connections.get(key);
    if (connection === undefined) {
      connection = { userId: event.userId, marks: [] };
      connections.set(key, connection);
    }
    connection.marks.push({ second: unixSeconds(event.occurredAt), kind: event.kind });
  }
  const byUser = new Map<string, Span[]>();
  for (const { userId, marks } of connections.values()) {
    const spans = connectionSpans(marks, roomEnds, endSecond);
    byUser.set(userId, [...(byUser.get(userId) ?? []), ...spans]);
  }
  return byUser;
}

interface Participation {
  readonly union: Interval[];
  /** A connection of theirs began in the join window. */
  readonly entered: boolean;
  /** T110: a connection of theirs began by the end of the wait after it (step 5c). */
  readonly enteredToMeet: boolean;
  /** Entered, and connected for the minimum (step 3). */
  readonly joined: boolean;
  /** Entered, and still there when the wait after the window ended (steps 5d and 6). */
  readonly stayed: boolean;
}

/**
 * The last second an entry counts for one who is alone, and the second they must still be there, which
 * is the last entry of two who meet (T110).
 */
function secondsOf(
  window: Pick<AttendanceWindow, 'startsAt' | 'endsAt'>,
  settings: Pick<AttendanceSettings, 'joinWindowMinutes' | 'waitAfterWindowMinutes'>,
): { readonly entry: number; readonly stay: number } {
  const after = (minutes: number) => unixSeconds(new Date(addMinutes(window.startsAt, minutes)));
  return {
    entry: after(settings.joinWindowMinutes),
    stay: Math.min(
      after(settings.joinWindowMinutes + settings.waitAfterWindowMinutes),
      unixSeconds(window.endsAt),
    ),
  };
}

/** Step 6: whether the connected time holds `second`, a gap shorter than `gapSeconds` aside. */
function thereAt(connected: readonly Interval[], second: number, gapSeconds: number): boolean {
  const spans = connected.map(({ startsAt, endsAt }) => ({
    start: unixSeconds(startsAt),
    end: unixSeconds(endsAt),
  }));
  if (spans.some(({ start, end }) => start <= second && second <= end)) return true;
  const before = Math.max(...spans.filter(({ end }) => end < second).map(({ end }) => end));
  const after = Math.min(...spans.filter(({ start }) => start > second).map(({ start }) => start));
  return after - before < gapSeconds;
}

/** A participant's union (step 2), and whether they entered, joined (step 3) and stayed (step 6). */
function participationOf(
  spans: readonly Span[],
  window: AttendanceWindow,
  settings: AttendanceSettings,
): Participation {
  const seconds = secondsOf(window, settings);
  const joinBounds: Interval = {
    startsAt: new Date(addMinutes(window.startsAt, -settings.earlyJoinLeadMinutes)),
    endsAt: window.endsAt,
  };
  const connected = union(spans.map(intervalOf));
  const entered = spans.some((span) => span.start <= seconds.entry);
  const enteredToMeet = spans.some((span) => span.start <= seconds.stay);
  const joined =
    entered && measureSeconds(clip(connected, joinBounds)) >= settings.minimumConnectionSeconds;
  const stayed = entered && thereAt(connected, seconds.stay, settings.minimumConnectionSeconds);
  return { union: connected, entered, enteredToMeet, joined, stayed };
}

/**
 * A session's outcome from its recorded attendance (research R-305; FR-442, FR-443, FR-444). Never
 * throws for any order, duplicate or timing of the events, including a connection begun in the last
 * second or after the end; the window and the outages must not be inverted (the database's checks).
 */
export function evaluateAttendance(
  events: readonly AttendanceEvent[],
  window: AttendanceWindow,
  settings: AttendanceSettings,
): Attendance {
  const scheduled: Interval = { startsAt: window.startsAt, endsAt: window.endsAt };
  const byUser = spansByUser(events, unixSeconds(window.endsAt));
  const teacher = participationOf(byUser.get(window.teacherUserId) ?? [], window, settings);
  const student = participationOf(byUser.get(window.studentUserId) ?? [], window, settings);
  const simultaneousSeconds = measureSeconds(
    clip(intersect(teacher.union, student.union), scheduled),
  );
  const thresholdSeconds = percentOfSeconds(
    measureSeconds([scheduled]),
    settings.attendanceThresholdPct,
  );
  return {
    outcome: outcomeOf(
      clip(window.outages, scheduled).length > 0,
      simultaneousSeconds >= thresholdSeconds ||
        met(teacher, student, simultaneousSeconds, settings),
      teacher,
      student,
    ),
    simultaneousSeconds,
    teacherJoined: teacher.joined,
    studentJoined: student.joined,
  };
}

/** Each party's connected time and the two together, as the telemetry shows them (T033). */
export interface ConnectedIntervals {
  readonly teacher: readonly Interval[];
  readonly student: readonly Interval[];
  readonly together: readonly Interval[];
}

/**
 * T033 of specs/004-sessions (FR-477, FR-SESS-9; the owner's decision of 2026-11-11 on lane A's
 * questions, item 2): the intervals the evaluation measures, for the administrator's telemetry. Each
 * party's union of their connections (steps 1 and 2, the same spans `evaluateAttendance` reads), and
 * the two together clipped to the scheduled window (step 4), whose measure is the evaluation's
 * simultaneous seconds. Pure; the outages play no part.
 */
export function connectedIntervals(
  events: readonly AttendanceEvent[],
  window: Omit<AttendanceWindow, 'outages'>,
): ConnectedIntervals {
  const scheduled: Interval = { startsAt: window.startsAt, endsAt: window.endsAt };
  const byUser = spansByUser(events, unixSeconds(window.endsAt));
  const teacher = union((byUser.get(window.teacherUserId) ?? []).map(intervalOf));
  const student = union((byUser.get(window.studentUserId) ?? []).map(intervalOf));
  return { teacher, student, together: clip(intersect(teacher, student), scheduled) };
}

/** Step 5c: both entered by the end of the wait and were together for the minimum connection. */
function met(
  one: Pick<Participation, 'enteredToMeet'>,
  other: Pick<Participation, 'enteredToMeet'>,
  simultaneousSeconds: number,
  settings: AttendanceSettings,
): boolean {
  return (
    one.enteredToMeet &&
    other.enteredToMeet &&
    simultaneousSeconds > 0 &&
    simultaneousSeconds >= settings.minimumConnectionSeconds
  );
}

/** SRS §3.7.5's table, the outage first (FR-444; step 5). */
function outcomeOf(
  outage: boolean,
  together: boolean,
  teacher: Participation,
  student: Participation,
): AttendanceOutcome {
  if (outage) return 'provider_outage';
  if (together || (teacher.stayed && student.stayed)) return 'done';
  if (teacher.stayed) return 'student_no_show';
  if (student.joined) return 'teacher_no_show';
  return 'both_no_show';
}

/** T109, T110: what the room tells a party of their attendance, by the evaluation's own rules. */
export interface AttendanceStanding {
  /** The last instant an entry counts for a party who is alone. */
  readonly entryUntil: Date;
  /** The instant a party who is alone must still be there; the last entry of two who meet (T110). */
  readonly stayUntil: Date;
  /** The caller entered by `entryUntil`. */
  readonly enteredInTime: boolean;
  /** T110: the caller entered by `stayUntil`, so the session counts once they meet the other. */
  readonly countsIfMet: boolean;
  /** The caller was still there at `stayUntil`; false until it comes. */
  readonly stayed: boolean;
  /** The two have been together long enough for the session to count (step 5c). */
  readonly met: boolean;
}

/**
 * T109 (SRS DEC-189): where `userId` stands in a session not settled yet, from what is recorded by
 * `now`: a connection still open is read as lasting until then.
 */
export function attendanceStandingOf(
  events: readonly AttendanceEvent[],
  window: Omit<AttendanceWindow, 'outages'>,
  settings: AttendanceSettings,
  userId: string,
  now: Date,
): AttendanceStanding {
  const seconds = secondsOf(window, settings);
  const upTo = Math.min(unixSeconds(now), unixSeconds(window.endsAt));
  const byUser = spansByUser(events, upTo);
  const whole: AttendanceWindow = { ...window, outages: [] };
  const own = participationOf(byUser.get(userId) ?? [], whole, settings);
  const otherId = userId === window.teacherUserId ? window.studentUserId : window.teacherUserId;
  const other = participationOf(byUser.get(otherId) ?? [], whole, settings);
  const together = measureSeconds(
    clip(intersect(own.union, other.union), { startsAt: window.startsAt, endsAt: window.endsAt }),
  );
  const instant = (second: number) => new Date(addSeconds(EPOCH, second));
  return {
    entryUntil: instant(seconds.entry),
    stayUntil: instant(seconds.stay),
    enteredInTime: own.entered,
    countsIfMet: own.enteredToMeet,
    stayed: upTo >= seconds.stay && own.stayed,
    met: met(own, other, together, settings),
  };
}
