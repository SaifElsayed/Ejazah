// T109 (SRS DEC-189): the owner's cases of 2026-12-23, at the file's end.
// T013 (FR-442, FR-443, FR-444; R-SESS-4; research R-305): the attendance rules, one example per
// rule of the task and per row of SRS §3.7.5's table, R-SESS-4's CI test (SC-402), and the session
// joined in its last second and after its end evaluated as usual with no error. Every instant is a
// whole second after the scheduled start of a sixty-minute session, under the seed's defaults
// (`prisma/seed.ts:96-99`: threshold 70 %, join window 10 minutes, minimum connection 60 seconds,
// early-join lead 15 minutes), so the threshold is ⌈0.7 × 3600⌉ = 2520 seconds.
import { addSeconds, measureSeconds } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import { SETTINGS_REGISTRY } from '../../platform/settings/registry.js';
import {
  type AttendanceEvent,
  type AttendanceSettings,
  type AttendanceWindow,
  attendanceStandingOf,
  connectedIntervals,
  evaluateAttendance,
} from './attendance.rules.js';

const START = new Date('2026-11-08T17:00:00Z');
const LENGTH = 3_600;
const TEACHER = '0190a000-0000-7000-8000-000000000001';
const STUDENT = '0190a000-0000-7000-8000-000000000002';

const SETTINGS: AttendanceSettings = {
  joinWindowMinutes: 10,
  waitAfterWindowMinutes: 5,
  minimumConnectionSeconds: 60,
  attendanceThresholdPct: 70,
  earlyJoinLeadMinutes: 15,
};

/** The instant `second` seconds after the scheduled start. */
function at(second: number): Date {
  return new Date(addSeconds(START, second));
}

function window(outages: [number, number][] = []): AttendanceWindow {
  return {
    startsAt: at(0),
    endsAt: at(LENGTH),
    teacherUserId: TEACHER,
    studentUserId: STUDENT,
    outages: outages.map(([from, to]) => ({ startsAt: at(from), endsAt: at(to) })),
  };
}

function joined(userId: string, connectionRef: string, second: number): AttendanceEvent {
  return { kind: 'joined', userId, connectionRef, occurredAt: at(second) };
}

function left(userId: string, connectionRef: string, second: number): AttendanceEvent {
  return { kind: 'left', userId, connectionRef, occurredAt: at(second) };
}

function roomEnded(second: number): AttendanceEvent {
  return { kind: 'room_ended', occurredAt: at(second) };
}

/** A connection of `userId` from `from` to `to`, its own reference. */
function connection(userId: string, ref: string, from: number, to: number): AttendanceEvent[] {
  return [joined(userId, ref, from), left(userId, ref, to)];
}

const TEACHER_WHOLE = connection(TEACHER, 't1', 0, LENGTH);

describe('evaluateAttendance: SRS §3.7.5 table (FR-444)', () => {
  it('Done: both connected together for the whole session', () => {
    expect(
      evaluateAttendance(
        [...TEACHER_WHOLE, ...connection(STUDENT, 's1', 0, LENGTH)],
        window(),
        SETTINGS,
      ),
    ).toEqual({
      outcome: 'done',
      simultaneousSeconds: 3_600,
      teacherJoined: true,
      studentJoined: true,
    });
  });

  it('Done at exactly ⌈threshold × length⌉ seconds together, even for one who entered late; an absence one second below', () => {
    const atThreshold = [...TEACHER_WHOLE, ...connection(STUDENT, 's1', 1_080, LENGTH)];
    expect(evaluateAttendance(atThreshold, window(), SETTINGS)).toMatchObject({
      outcome: 'done',
      simultaneousSeconds: 2_520,
    });
    const below = [...TEACHER_WHOLE, ...connection(STUDENT, 's1', 1_081, LENGTH)];
    expect(evaluateAttendance(below, window(), SETTINGS)).toMatchObject({
      outcome: 'student_no_show',
      simultaneousSeconds: 2_519,
    });
  });

  it('rounds the threshold up: 70 % of 3601 seconds needs 2521', () => {
    const longer: AttendanceWindow = { ...window(), endsAt: at(3_601) };
    const late = (seconds: number) => connection(STUDENT, 's1', 3_601 - seconds, 3_601);
    const events = [...connection(TEACHER, 't1', 0, 3_601), ...late(2_520)];
    expect(evaluateAttendance(events, longer, SETTINGS).outcome).toBe('student_no_show');
    const enough = [...connection(TEACHER, 't1', 0, 3_601), ...late(2_521)];
    expect(evaluateAttendance(enough, longer, SETTINGS).outcome).toBe('done');
  });

  it('Student-No-Show: the teacher joined and the student never did', () => {
    expect(evaluateAttendance(TEACHER_WHOLE, window(), SETTINGS)).toEqual({
      outcome: 'student_no_show',
      simultaneousSeconds: 0,
      teacherJoined: true,
      studentJoined: false,
    });
  });

  it('Teacher-No-Show: the student joined and the teacher never did', () => {
    expect(evaluateAttendance(connection(STUDENT, 's1', 0, LENGTH), window(), SETTINGS)).toEqual({
      outcome: 'teacher_no_show',
      simultaneousSeconds: 0,
      teacherJoined: false,
      studentJoined: true,
    });
  });

  it('Both-No-Show: no event at all', () => {
    expect(evaluateAttendance([], window(), SETTINGS)).toEqual({
      outcome: 'both_no_show',
      simultaneousSeconds: 0,
      teacherJoined: false,
      studentJoined: false,
    });
  });

  it('Done, not a review, when both entered in time and were together below the threshold (T109)', () => {
    const events = [
      ...connection(TEACHER, 't1', 0, 1_800),
      ...connection(STUDENT, 's1', 0, LENGTH),
    ];
    expect(evaluateAttendance(events, window(), SETTINGS)).toEqual({
      outcome: 'done',
      simultaneousSeconds: 1_800,
      teacherJoined: true,
      studentJoined: true,
    });
  });

  it('Provider-Outage: an outage overlapping the session comes before every other row', () => {
    const done = [...TEACHER_WHOLE, ...connection(STUDENT, 's1', 0, LENGTH)];
    expect(evaluateAttendance(done, window([[1_000, 1_100]]), SETTINGS)).toEqual({
      outcome: 'provider_outage',
      simultaneousSeconds: 3_600,
      teacherJoined: true,
      studentJoined: true,
    });
    expect(evaluateAttendance([], window([[-600, 1]]), SETTINGS).outcome).toBe('provider_outage');
    expect(
      evaluateAttendance(TEACHER_WHOLE, window([[LENGTH - 1, LENGTH + 600]]), SETTINGS).outcome,
    ).toBe('provider_outage');
  });

  it('an outage touching the session but not overlapping it (half-open) changes nothing', () => {
    const done = [...TEACHER_WHOLE, ...connection(STUDENT, 's1', 0, LENGTH)];
    expect(
      evaluateAttendance(
        done,
        window([
          [-600, 0],
          [LENGTH, LENGTH + 600],
        ]),
        SETTINGS,
      ).outcome,
    ).toBe('done');
  });
});

describe('evaluateAttendance: joined (FR-442)', () => {
  it('joined with a connection begun at the join window’s last second, not one second later', () => {
    const inWindow = [...TEACHER_WHOLE, ...connection(STUDENT, 's1', 600, LENGTH)];
    expect(evaluateAttendance(inWindow, window(), SETTINGS).studentJoined).toBe(true);
    // Below the threshold: held all the same, in by minute 15 and met (T110); one second past it, not.
    const late = (from: number) =>
      evaluateAttendance(
        [...TEACHER_WHOLE, ...connection(STUDENT, 's1', from, 3_000)],
        window(),
        SETTINGS,
      );
    expect(late(601)).toMatchObject({
      outcome: 'done',
      studentJoined: false,
      simultaneousSeconds: 2_399,
    });
    expect(late(901)).toMatchObject({ outcome: 'student_no_show', studentJoined: false });
  });

  it('joined at the minimum connection, not one second below it', () => {
    const enough = [...TEACHER_WHOLE, ...connection(STUDENT, 's1', 0, 60)];
    expect(evaluateAttendance(enough, window(), SETTINGS).studentJoined).toBe(true);
    const short = [...TEACHER_WHOLE, ...connection(STUDENT, 's1', 0, 59)];
    expect(evaluateAttendance(short, window(), SETTINGS)).toMatchObject({
      outcome: 'student_no_show',
      studentJoined: false,
    });
  });

  it('counts connected time from the early-join lead toward joining, not toward the simultaneous time', () => {
    const early = [
      ...connection(TEACHER, 't1', -120, -60),
      ...connection(STUDENT, 's1', -120, -60),
    ];
    // T109: neither was there at minute 15; the student had joined, so it is not theirs.
    expect(evaluateAttendance(early, window(), SETTINGS)).toEqual({
      outcome: 'teacher_no_show',
      simultaneousSeconds: 0,
      teacherJoined: true,
      studentJoined: true,
    });
  });

  it('counts nothing before the early-join lead toward joining', () => {
    const tooEarly = [...TEACHER_WHOLE, ...connection(STUDENT, 's1', -1_000, -850)];
    expect(evaluateAttendance(tooEarly, window(), SETTINGS).studentJoined).toBe(false);
    const straddling = [...TEACHER_WHOLE, ...connection(STUDENT, 's1', -1_000, -840)];
    expect(evaluateAttendance(straddling, window(), SETTINGS).studentJoined).toBe(true);
  });

  it('adds a participant’s connections together toward the minimum', () => {
    const two = [
      ...TEACHER_WHOLE,
      ...connection(STUDENT, 's1', 0, 30),
      ...connection(STUDENT, 's2', 100, 130),
    ];
    expect(evaluateAttendance(two, window(), SETTINGS).studentJoined).toBe(true);
  });
});

describe('evaluateAttendance: connections (FR-443, R-305)', () => {
  it('R-SESS-4 (SC-402): a disconnect and reconnection yields the sum of the overlaps', () => {
    const events = [
      ...connection(TEACHER, 't1', 0, 2_000),
      ...connection(TEACHER, 't2', 2_100, LENGTH),
      ...connection(STUDENT, 's1', 0, 1_200),
      ...connection(STUDENT, 's2', 1_260, LENGTH),
    ];
    // [0, 1200) + [1260, 2000) + [2100, 3600) = 1200 + 740 + 1500.
    expect(evaluateAttendance(events, window(), SETTINGS)).toMatchObject({
      outcome: 'done',
      simultaneousSeconds: 3_440,
    });
  });

  it('counts a reconnection overlapping the old connection once', () => {
    const events = [
      ...TEACHER_WHOLE,
      ...connection(STUDENT, 's1', 0, 2_000),
      ...connection(STUDENT, 's2', 1_500, LENGTH),
    ];
    expect(evaluateAttendance(events, window(), SETTINGS).simultaneousSeconds).toBe(3_600);
  });

  it('ignores a leave with no open interval', () => {
    const events = [
      ...TEACHER_WHOLE,
      left(STUDENT, 's0', 100),
      ...connection(STUDENT, 's1', 0, 1_000),
      left(STUDENT, 's1', 2_000),
    ];
    expect(evaluateAttendance(events, window(), SETTINGS).simultaneousSeconds).toBe(1_000);
  });

  it('closes a connection never left at the first room end after it', () => {
    const events = [
      ...TEACHER_WHOLE,
      roomEnded(-300),
      joined(STUDENT, 's1', 0),
      roomEnded(3_000),
      roomEnded(3_300),
    ];
    expect(evaluateAttendance(events, window(), SETTINGS)).toMatchObject({
      outcome: 'done',
      simultaneousSeconds: 3_000,
    });
  });

  it('closes a connection never left at the scheduled end when no room end follows it', () => {
    const events = [...TEACHER_WHOLE, roomEnded(-300), joined(STUDENT, 's1', 0)];
    expect(evaluateAttendance(events, window(), SETTINGS).simultaneousSeconds).toBe(3_600);
  });

  it('counts nothing past the scheduled end, however late the leave', () => {
    const events = [
      ...connection(TEACHER, 't1', 0, LENGTH + 900),
      ...connection(STUDENT, 's1', 0, LENGTH + 600),
    ];
    expect(evaluateAttendance(events, window(), SETTINGS).simultaneousSeconds).toBe(3_600);
  });

  it('counts nothing before the scheduled start toward the simultaneous time', () => {
    const events = [
      ...connection(TEACHER, 't1', -600, 1_000),
      ...connection(STUDENT, 's1', -600, 1_000),
    ];
    expect(evaluateAttendance(events, window(), SETTINGS).simultaneousSeconds).toBe(1_000);
  });

  it('ignores an event of a user who is neither participant', () => {
    const events = [
      ...TEACHER_WHOLE,
      ...connection('0190a000-0000-7000-8000-000000000009', 'x1', 0, LENGTH),
    ];
    expect(evaluateAttendance(events, window(), SETTINGS).outcome).toBe('student_no_show');
  });

  it('keys an interval by its connection, so events delivered out of order pair the same', () => {
    const inOrder = [
      ...TEACHER_WHOLE,
      joined(STUDENT, 's1', 0),
      joined(STUDENT, 's2', 1_000),
      left(STUDENT, 's1', 1_200),
      left(STUDENT, 's2', 3_000),
    ];
    expect(evaluateAttendance([...inOrder].reverse(), window(), SETTINGS)).toEqual(
      evaluateAttendance(inOrder, window(), SETTINGS),
    );
    expect(evaluateAttendance(inOrder, window(), SETTINGS).simultaneousSeconds).toBe(3_000);
  });

  it('changes nothing for a duplicated event', () => {
    const events = [...TEACHER_WHOLE, ...connection(STUDENT, 's1', 0, 2_600)];
    const duplicated = [...events, ...events, roomEnded(3_300), roomEnded(3_300)];
    expect(evaluateAttendance(duplicated, window(), SETTINGS)).toEqual(
      evaluateAttendance([...events, roomEnded(3_300)], window(), SETTINGS),
    );
  });
});

describe('evaluateAttendance: one connection’s leave and join in one second (R-305; the owner’s decision of 2026-11-08)', () => {
  it('a reconnect: an open connection receiving a leave and a join in one second stays continuous, with no gap', () => {
    for (const reconnect of [
      [left(STUDENT, 's1', 1_000), joined(STUDENT, 's1', 1_000)],
      [joined(STUDENT, 's1', 1_000), left(STUDENT, 's1', 1_000)],
    ]) {
      const events = [...TEACHER_WHOLE, joined(STUDENT, 's1', 0), ...reconnect];
      expect(evaluateAttendance(events, window(), SETTINGS)).toEqual({
        outcome: 'done',
        simultaneousSeconds: 3_600,
        teacherJoined: true,
        studentJoined: true,
      });
    }
  });

  it('an open connection’s leave closes it and the join in that second reopens it, so a later leave ends the second interval', () => {
    const events = [
      ...TEACHER_WHOLE,
      joined(STUDENT, 's1', 0),
      joined(STUDENT, 's1', 1_000),
      left(STUDENT, 's1', 1_000),
      left(STUDENT, 's1', 2_600),
    ];
    // [0, 1000) closed by the leave, [1000, 2600) opened by the join after it.
    expect(evaluateAttendance(events, window(), SETTINGS)).toMatchObject({
      outcome: 'done',
      simultaneousSeconds: 2_600,
    });
  });

  it('a connection not open receiving a join and a leave in one second opens and closes at zero length', () => {
    for (const blip of [
      [left(STUDENT, 's1', 100), joined(STUDENT, 's1', 100)],
      [joined(STUDENT, 's1', 100), left(STUDENT, 's1', 100)],
    ]) {
      expect(evaluateAttendance([...TEACHER_WHOLE, ...blip], window(), SETTINGS)).toEqual({
        outcome: 'student_no_show',
        simultaneousSeconds: 0,
        teacherJoined: true,
        studentJoined: false,
      });
    }
    // After an interval already closed, the same: [0, 50) only.
    const afterClosed = [
      ...TEACHER_WHOLE,
      ...connection(STUDENT, 's1', 0, 50),
      joined(STUDENT, 's1', 100),
      left(STUDENT, 's1', 100),
    ];
    expect(evaluateAttendance(afterClosed, window(), SETTINGS).simultaneousSeconds).toBe(50);
  });

  it('ties within a second are judged on the whole second, whatever the milliseconds', () => {
    const events = [
      ...TEACHER_WHOLE,
      joined(STUDENT, 's1', 0),
      {
        kind: 'left',
        userId: STUDENT,
        connectionRef: 's1',
        occurredAt: new Date('2026-11-08T17:16:40.900Z'),
      },
      {
        kind: 'joined',
        userId: STUDENT,
        connectionRef: 's1',
        occurredAt: new Date('2026-11-08T17:16:40.100Z'),
      },
      left(STUDENT, 's1', 2_600),
    ] satisfies AttendanceEvent[];
    expect(evaluateAttendance(events, window(), SETTINGS).simultaneousSeconds).toBe(2_600);
  });

  it('two connections, one leaving in the second the other joins: no gap between them', () => {
    const events = [
      ...TEACHER_WHOLE,
      joined(STUDENT, 's2', 1_000),
      left(STUDENT, 's1', 1_000),
      joined(STUDENT, 's1', 0),
      left(STUDENT, 's2', LENGTH),
    ];
    expect(evaluateAttendance(events, window(), SETTINGS).simultaneousSeconds).toBe(3_600);
  });
});

describe('evaluateAttendance: a connection at or after the scheduled end (R-SESS-2)', () => {
  it('evaluates as usual, with no error, when a participant joins in the session’s last second', () => {
    const events = [...TEACHER_WHOLE, joined(STUDENT, 's1', LENGTH - 1)];
    expect(evaluateAttendance(events, window(), SETTINGS)).toEqual({
      outcome: 'student_no_show',
      simultaneousSeconds: 1,
      teacherJoined: true,
      studentJoined: false,
    });
  });

  it('evaluates as usual, with no error, when a participant joins after its end', () => {
    for (const events of [
      [...TEACHER_WHOLE, joined(STUDENT, 's1', LENGTH)],
      [...TEACHER_WHOLE, joined(STUDENT, 's1', LENGTH + 30), left(STUDENT, 's1', LENGTH + 90)],
      [...TEACHER_WHOLE, roomEnded(LENGTH + 5), joined(STUDENT, 's1', LENGTH + 30)],
    ]) {
      expect(evaluateAttendance(events, window(), SETTINGS)).toEqual({
        outcome: 'student_no_show',
        simultaneousSeconds: 0,
        teacherJoined: true,
        studentJoined: false,
      });
    }
  });
});

// T033 of specs/004-sessions/tasks.md (FR-477, FR-SESS-9; the owner's decision of 2026-11-11 on lane
// A's questions, item 2): the intervals the telemetry shows are the ones the evaluation measures,
// each party's connected time and the two together clipped to the schedule, so the record and the
// figure the outcome was decided on cannot disagree.
describe('connectedIntervals: the telemetry’s intervals (T033)', () => {
  const span = (from: number, to: number) => ({ startsAt: at(from), endsAt: at(to) });

  it('answers each party’s union and the two together, clipped to the schedule', () => {
    const events = [
      ...connection(TEACHER, 't1', -120, 600),
      ...connection(TEACHER, 't2', 600, 1_800),
      ...connection(STUDENT, 's1', 300, 900),
      joined(STUDENT, 's2', 1_200),
      roomEnded(3_000),
    ];
    expect(connectedIntervals(events, window())).toEqual({
      teacher: [span(-120, 1_800)],
      student: [span(300, 900), span(1_200, 3_000)],
      together: [span(300, 900), span(1_200, 1_800)],
    });
  });

  it.each<[string, AttendanceEvent[]]>([
    ['whole attendance', [...TEACHER_WHOLE, ...connection(STUDENT, 's1', 0, LENGTH)]],
    [
      'a reconnection and an early join',
      [
        ...connection(TEACHER, 't1', -300, 1_000),
        ...connection(TEACHER, 't2', 1_000, LENGTH),
        ...connection(STUDENT, 's1', 120, 700),
        ...connection(STUDENT, 's2', 900, 2_400),
      ],
    ],
    [
      'a lost final leave closed by the room’s end',
      [...TEACHER_WHOLE, joined(STUDENT, 's1', 60), roomEnded(2_000)],
    ],
    ['a join after the end', [...TEACHER_WHOLE, joined(STUDENT, 's1', LENGTH + 5)]],
    ['nobody', []],
  ])('agrees with evaluateAttendance on the simultaneous seconds: %s', (_name, events) => {
    const { together } = connectedIntervals(events, window());
    expect(measureSeconds(together)).toBe(
      evaluateAttendance(events, window(), SETTINGS).simultaneousSeconds,
    );
  });
});

// 004:T092 (SRS DEC-144; FR-431 as amended): under the registry's default early-join lead, 2 minutes,
// a session joined early is evaluated as it was under 15: the time from the lead counts toward
// joining, never toward the simultaneous time, and a whole session joined 2 minutes early is done.
describe('evaluateAttendance at the default early-join lead (004:T092)', () => {
  const lead = SETTINGS_REGISTRY['early_join_lead_minutes']?.default as number;
  const atDefault: AttendanceSettings = { ...SETTINGS, earlyJoinLeadMinutes: lead };

  it('reads the lead of 2 minutes', () => {
    expect(lead).toBe(2);
  });

  it('a session both joined 2 minutes early and kept to its end: done, as under 15', () => {
    const early = [
      ...connection(TEACHER, 't1', -120, LENGTH),
      ...connection(STUDENT, 's1', -120, LENGTH),
    ];
    const expected = {
      outcome: 'done',
      simultaneousSeconds: LENGTH,
      teacherJoined: true,
      studentJoined: true,
    };
    expect(evaluateAttendance(early, window(), atDefault)).toEqual(expected);
    expect(evaluateAttendance(early, window(), SETTINGS)).toEqual(expected);
  });

  it('a minute connected inside the 2 minutes before the start joins, and counts nothing together', () => {
    const early = [
      ...connection(TEACHER, 't1', -120, -60),
      ...connection(STUDENT, 's1', -120, -60),
    ];
    const expected = {
      outcome: 'teacher_no_show',
      simultaneousSeconds: 0,
      teacherJoined: true,
      studentJoined: true,
    };
    expect(evaluateAttendance(early, window(), atDefault)).toEqual(expected);
    expect(evaluateAttendance(early, window(), SETTINGS)).toEqual(expected);
  });
});

// T109 (SRS DEC-189; the owner, 2026-12-23): who is counted when the two did not have the session
// together. Minutes after the start; the join window 10, the wait 5, the minimum 60 seconds.
describe('evaluateAttendance: the owner’s cases (T109)', () => {
  const minutes = (value: number) => Math.round(value * 60);
  type Stay = readonly [from: number, to: number];
  const outcome = (length: number, teacher: readonly Stay[], student: readonly Stay[]) => {
    const spans = (userId: string, stays: readonly Stay[]) =>
      stays.flatMap(([from, to], index) =>
        connection(userId, `${userId}-${String(index)}`, minutes(from), minutes(to)),
      );
    return evaluateAttendance(
      [...spans(TEACHER, teacher), ...spans(STUDENT, student)],
      { ...window(), endsAt: at(minutes(length)) },
      SETTINGS,
    ).outcome;
  };

  it.each([
    // Together for the threshold, whenever each entered.
    ['the student late, together 49 of 60', 60, [[0, 60]], [[11, 60]], 'done'],
    ['the teacher late, together 49 of 60', 60, [[11, 60]], [[0, 60]], 'done'],
    ['both late, together 48 of 60', 60, [[12, 60]], [[12, 60]], 'done'],
    ['the latest teacher of 60 who counts', 60, [[18, 60]], [[0, 60]], 'done'],
    ['a teacher later than that', 60, [[19, 60]], [[0, 60]], 'teacher_no_show'],
    ['the latest teacher of 45 who counts', 45, [[13.5, 45]], [[0, 45]], 'done'],
    ['a teacher later than that and than 15', 45, [[15.5, 45]], [[0, 45]], 'teacher_no_show'],
    // Both in by minute 15 and met (004:T110; SRS DEC-193): the owner's cases of 2026-12-24.
    ['a teacher at 14 of 30, the student at 0', 30, [[14, 30]], [[0, 30]], 'done'],
    ['a student at 14 of 30, the teacher at 0', 30, [[0, 30]], [[14, 30]], 'done'],
    ['both at 14 of 30', 30, [[14, 30]], [[14, 30]], 'done'],
    ['a teacher at 9 of 30, gone at 29', 30, [[9, 29]], [[0, 30]], 'done'],
    ['a teacher at 14 of 60', 60, [[14, 60]], [[0, 60]], 'done'],
    ['a teacher at minute 15 itself', 60, [[15, 40]], [[0, 60]], 'done'],
    ['both by 15, together a minute', 60, [[14, 16]], [[15, 60]], 'done'],
    ['a teacher at 25 of 30', 30, [[25, 30]], [[0, 30]], 'teacher_no_show'],
    ['a teacher at 20 of 60, together 40', 60, [[20, 60]], [[0, 60]], 'teacher_no_show'],
    ['a teacher at 16 of 60, together 44', 60, [[16, 60]], [[0, 60]], 'done'],
    ['a teacher at 16 of 60, together 41', 60, [[16, 57]], [[0, 60]], 'teacher_no_show'],
    [
      'a teacher at 14, together less than a minute',
      60,
      [[14, 60]],
      [[0, 14.5]],
      'teacher_no_show',
    ],
    ['a student late, below the threshold', 60, [[0, 60]], [[20, 60]], 'student_no_show'],
    // Both in time and met: the session counts, however short.
    ['both in time, 25 of 60 together', 60, [[0, 60]], [[2, 27]], 'done'],
    ['both in time, the teacher gone first', 60, [[0, 30]], [[0, 60]], 'done'],
    ['the last entry in time of a 30-minute session', 30, [[0, 30]], [[10, 30]], 'done'],
    ['both in time, together one minute', 60, [[0, 9]], [[8, 60]], 'done'],
    [
      'in time, together less than a minute, the teacher gone',
      60,
      [[0, 8.5]],
      [[8, 60]],
      'teacher_no_show',
    ],
    [
      'in time, together less than a minute, the student gone',
      60,
      [[0, 60]],
      [[8, 8.5]],
      'student_no_show',
    ],
    // The teacher alone.
    ['the teacher waits to 15', 60, [[0, 15]], [], 'student_no_show'],
    ['the teacher enters at 9 and waits to 15', 60, [[9, 15]], [], 'student_no_show'],
    ['the teacher leaves at 14', 60, [[0, 14]], [], 'both_no_show'],
    ['the teacher for the first minute only', 60, [[0, 1]], [], 'both_no_show'],
    ['the teacher before the start only', 60, [[-2, -1]], [], 'both_no_show'],
    ['the teacher enters at 11, the student never', 60, [[11, 60]], [], 'both_no_show'],
    [
      'a cut over minute 15, back in 50 seconds',
      60,
      [
        [0, 14.6],
        [15.4, 20],
      ],
      [],
      'student_no_show',
    ],
    [
      'away over minute 15 for two minutes',
      60,
      [
        [0, 14],
        [16, 20],
      ],
      [],
      'both_no_show',
    ],
    [
      'a cut before minute 15',
      60,
      [
        [0, 5],
        [8, 60],
      ],
      [],
      'student_no_show',
    ],
    ['the teacher gone at 14, the student after him', 60, [[0, 14]], [[14.5, 60]], 'both_no_show'],
    // The student alone loses nothing, however early they leave.
    ['the student waits, the teacher never', 60, [], [[0, 15]], 'teacher_no_show'],
    ['the student leaves at 12, the teacher never', 60, [], [[0, 12]], 'teacher_no_show'],
    ['the student leaves at 5, the teacher at 13', 60, [[13, 60]], [[0, 5]], 'teacher_no_show'],
    ['the teacher gone at 5, the student after him', 60, [[0, 5]], [[8, 14]], 'teacher_no_show'],
    [
      'the student gone at 5, the teacher in time after them',
      60,
      [[8, 60]],
      [[0, 5]],
      'student_no_show',
    ],
    ['nobody', 60, [], [], 'both_no_show'],
  ] as const)('%s (%i minutes): %s, %s → %s', (_case, length, teacher, student, expected) => {
    expect(outcome(length, teacher, student)).toBe(expected);
  });

  it('one second past minute 15 the two hold it by the threshold alone (T110)', () => {
    const late = (from: number, to: number) =>
      evaluateAttendance(
        [...connection(TEACHER, 't1', from, to), ...connection(STUDENT, 's1', 0, LENGTH)],
        window(),
        SETTINGS,
      ).outcome;
    expect(late(900, 2_000)).toBe('done');
    expect(late(901, 2_000)).toBe('teacher_no_show');
    expect(late(901, 901 + 2_519)).toBe('teacher_no_show');
    expect(late(901, 901 + 2_520)).toBe('done');
  });

  it('a wait as long as the session asks for its last second, never past it', () => {
    const settings = { ...SETTINGS, waitAfterWindowMinutes: 90 };
    expect(evaluateAttendance(TEACHER_WHOLE, window(), settings).outcome).toBe('student_no_show');
    const early = connection(TEACHER, 't1', 0, LENGTH - 120);
    expect(evaluateAttendance(early, window(), settings).outcome).toBe('both_no_show');
  });

  it('with the wait at 0, the end of the join window is the moment', () => {
    const settings = { ...SETTINGS, waitAfterWindowMinutes: 0 };
    const until = (second: number) =>
      evaluateAttendance(connection(TEACHER, 't1', 0, second), window(), settings).outcome;
    expect(until(600)).toBe('student_no_show');
    expect(until(599)).toBe('both_no_show');
  });

  it('two who never overlapped have not met, even with no minimum connection', () => {
    const settings = { ...SETTINGS, minimumConnectionSeconds: 0 };
    const events = [...connection(TEACHER, 't1', 0, 60), ...connection(STUDENT, 's1', 120, 180)];
    expect(evaluateAttendance(events, window(), settings).outcome).toBe('teacher_no_show');
  });
});

describe('attendanceStandingOf: what the room says (T109)', () => {
  const standing = (events: AttendanceEvent[], userId: string, second: number) => {
    const { outages: _outages, ...plain } = window();
    return attendanceStandingOf(events, plain, SETTINGS, userId, at(second));
  };

  it('names the two instants, and nothing done before anyone entered', () => {
    expect(standing([], TEACHER, -60)).toEqual({
      entryUntil: at(600),
      stayUntil: at(900),
      enteredInTime: false,
      countsIfMet: false,
      stayed: false,
      met: false,
    });
  });

  it('entered after the window and by minute 15: counts if the two meet, and not alone (T110)', () => {
    const events = [joined(STUDENT, 's1', 0), joined(TEACHER, 't1', 840)];
    expect(standing(events, TEACHER, 899)).toMatchObject({
      enteredInTime: false,
      countsIfMet: true,
      stayed: false,
      met: false,
    });
    expect(standing(events, TEACHER, 900)).toMatchObject({ met: true, stayed: false });
    expect(standing(events, STUDENT, 900)).toMatchObject({ met: true, countsIfMet: true });
    expect(standing([joined(TEACHER, 't1', 900)], TEACHER, 1_000).countsIfMet).toBe(true);
  });

  it('entered past minute 15: does not count if met, and the two do not meet by it (T110)', () => {
    const events = [joined(STUDENT, 's1', 0), joined(TEACHER, 't1', 901)];
    expect(standing(events, TEACHER, 2_000)).toMatchObject({ countsIfMet: false, met: false });
    expect(standing(events, STUDENT, 2_000)).toMatchObject({ countsIfMet: true, met: false });
  });

  it('a party alone: in time from the entry, stayed only once minute 15 has come', () => {
    const events = [joined(TEACHER, 't1', 100)];
    expect(standing(events, TEACHER, 200)).toMatchObject({ enteredInTime: true, stayed: false });
    expect(standing(events, TEACHER, 899)).toMatchObject({ stayed: false });
    expect(standing(events, TEACHER, 900)).toMatchObject({ stayed: true, met: false });
    expect(standing(events, STUDENT, 900)).toMatchObject({ enteredInTime: false, stayed: false });
  });

  it('left before minute 15 and back after it: in time, not stayed', () => {
    const events = [...connection(TEACHER, 't1', 0, 300), joined(TEACHER, 't2', 1_000)];
    expect(standing(events, TEACHER, 1_200)).toMatchObject({ enteredInTime: true, stayed: false });
  });

  it('entered after the window: not in time', () => {
    expect(standing([joined(TEACHER, 't1', 601)], TEACHER, 1_000)).toMatchObject({
      enteredInTime: false,
      stayed: false,
    });
  });

  it('met once the two have been together for the minimum, to both, and for good', () => {
    const events = [joined(TEACHER, 't1', 0), ...connection(STUDENT, 's1', 100, 160)];
    expect(standing(events, TEACHER, 130).met).toBe(false);
    expect(standing(events, TEACHER, 160).met).toBe(true);
    expect(standing(events, STUDENT, 2_000).met).toBe(true);
  });
});
