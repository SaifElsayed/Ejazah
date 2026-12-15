// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-123, DEC-125; FR-775, FR-776, FR-782,
// FR-783; owner-decisions §C1 13, §C3 21–22): the swap's plan and the request rules, pure.
//
// The edge specs of owner-decisions §C1 item 13 (day 28; Tue → Sun; a mid-week start; N > 1; DST;
// recitation; ijazah by months; ijazah in full; the new occurrence already past in its block while
// the old is ahead), each asserting the same count, every date inside its month and no two sessions
// on one day.
import {
  dayOfWeekOfDate,
  type LocalDate,
  type LocalTime,
  moveInMonthBlock,
  resolveOccurrences,
} from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import {
  type AcceptedSwap,
  capCutOf,
  type MonthSession,
  monthAnchorOf,
  monthAnchorsOf,
  nextAllowedAt,
  requestsLeftOf,
  nextMonthStateOf,
  nextMonthTimesOf,
  nextMonthWindowOf,
  nextSessionCountOf,
  type NextTime,
  type PlannedSession,
  swapPlan,
  type TimeKey,
} from './time-requests.rules.js';

const ZONE = 'Africa/Cairo';
const LENGTH = 45;

/** A generated month: N times' occurrences from `anchor`, merged in instant order. */
function month(
  anchor: LocalDate,
  times: readonly TimeKey[],
  options: { readonly month: number; readonly firstSequence: number; readonly createdAt: Date },
): PlannedSession[] {
  const merged = times
    .flatMap((time) =>
      resolveOccurrences(
        {
          dayOfWeek: time.dayOfWeek as 0,
          startTimeLocal: time.startTimeLocal,
          durationMinutes: LENGTH,
          timezone: ZONE,
        },
        { fromLocalDate: anchor, count: 4 },
      ),
    )
    .sort((one, other) => Date.parse(one.startsAt) - Date.parse(other.startsAt));
  return merged.map((occurrence, index) => ({
    id: `m${String(options.month)}-s${String(index + 1)}`,
    programmeMonth: options.month,
    sequenceNumber: options.firstSequence + index,
    dateLocal: occurrence.requestedLocalDate,
    startTimeLocal: occurrence.requestedStartTimeLocal,
    startsAt: new Date(occurrence.startsAt),
    endsAt: new Date(occurrence.endsAt),
    status: 'scheduled',
    isMakeup: false,
    openMatter: false,
    createdAt: options.createdAt,
  }));
}

const time = (dayOfWeek: number, startTimeLocal: LocalTime = '18:00:00'): TimeKey => ({
  dayOfWeek,
  startTimeLocal,
});

/** The sessions after the plan: each moved one at its new date and start. */
function applied(sessions: readonly PlannedSession[], plan: ReturnType<typeof swapPlan>) {
  return sessions.map((session) => {
    const move = plan.moves.find(({ sessionId }) => sessionId === session.id);
    return move === undefined
      ? session
      : { ...session, dateLocal: move.toDate, startTimeLocal: move.startTimeLocal };
  });
}

/** The three assertions of §C1 13: the same count, every date in its month, no two on one day. */
function expectMonthKept(
  before: readonly PlannedSession[],
  after: readonly PlannedSession[],
  anchors: ReadonlyMap<number, LocalDate>,
): void {
  expect(after).toHaveLength(before.length);
  for (const session of after) {
    const anchor = anchors.get(session.programmeMonth ?? 0);
    if (anchor === undefined) throw new Error('no anchor');
    // Inside [anchor, anchor + 28 days): the hard guard answers the date itself on its own weekday.
    const day = dayOfWeekOfDate(session.dateLocal);
    expect(moveInMonthBlock({ anchor, date: session.dateLocal, dayOfWeek: day })).toEqual({
      kind: 'moved',
      date: session.dateLocal,
    });
  }
  expect(new Set(after.map(({ dateLocal }) => dateLocal)).size).toBe(after.length);
}

const generatedAt = new Date('2026-07-25T10:00:00Z');

describe('006:T041 swapPlan, the edge specs of §C1 13', () => {
  it('day 28: the last block’s last day moves inside the month, never past it', () => {
    // Saturday and Friday 18:00 from Saturday 2026-08-01: the anchor is Saturday 1 and Friday 28 is
    // the month's day 28; Friday swapped for Thursday goes to Thursday 27, inside the month.
    const sessions = month('2026-08-01', [time(6), time(5)], {
      month: 1,
      firstSequence: 2,
      createdAt: generatedAt,
    });
    const anchors = monthAnchorsOf(sessions, []);
    expect(anchors.get(1)).toBe('2026-08-01');
    const plan = swapPlan({
      sessions,
      anchors,
      from: time(5),
      to: { ...time(4), durationMinutes: LENGTH, timezone: ZONE },
      cutAt: new Date('2026-07-30T00:00:00Z'),
    });
    expect(plan.moves.map(({ fromDate, toDate }) => [fromDate, toDate])).toEqual([
      ['2026-08-07', '2026-08-06'],
      ['2026-08-14', '2026-08-13'],
      ['2026-08-21', '2026-08-20'],
      ['2026-08-28', '2026-08-27'],
    ]);
    expectMonthKept(sessions, applied(sessions, plan), anchors);
  });

  it('Tue → Sun: Tuesday 25 goes to Sunday 23, never Sunday 30 (the owner’s example)', () => {
    // Saturday and Tuesday 18:00: the month runs Saturday 1 to Friday 28 August.
    const sessions = month('2026-08-01', [time(6), time(2)], {
      month: 1,
      firstSequence: 2,
      createdAt: generatedAt,
    });
    const anchors = monthAnchorsOf(sessions, []);
    const plan = swapPlan({
      sessions,
      anchors,
      from: time(2),
      to: { ...time(0), durationMinutes: LENGTH, timezone: ZONE },
      cutAt: new Date('2026-07-30T00:00:00Z'),
    });
    expect(plan.moves.map(({ fromDate, toDate }) => [fromDate, toDate])).toEqual([
      ['2026-08-04', '2026-08-02'],
      ['2026-08-11', '2026-08-09'],
      ['2026-08-18', '2026-08-16'],
      ['2026-08-25', '2026-08-23'],
    ]);
    expectMonthKept(sessions, applied(sessions, plan), anchors);
  });

  it('a mid-week start: the blocks follow the anchor (Wednesday), not the calendar week', () => {
    // Wednesday 2026-09-16 to Tuesday 2026-10-13; Monday 18:00 swapped for Thursday 18:00.
    const sessions = month('2026-09-16', [time(1), time(3)], {
      month: 1,
      firstSequence: 2,
      createdAt: generatedAt,
    });
    const anchors = monthAnchorsOf(sessions, []);
    expect(anchors.get(1)).toBe('2026-09-16');
    const plan = swapPlan({
      sessions,
      anchors,
      from: time(1),
      to: { ...time(4), durationMinutes: LENGTH, timezone: ZONE },
      cutAt: new Date('2026-09-10T00:00:00Z'),
    });
    expect(plan.moves.map(({ fromDate, toDate }) => [fromDate, toDate])).toEqual([
      ['2026-09-21', '2026-09-17'],
      ['2026-09-28', '2026-09-24'],
      ['2026-10-05', '2026-10-01'],
      ['2026-10-12', '2026-10-08'],
    ]);
    expectMonthKept(sessions, applied(sessions, plan), anchors);
  });

  it('N > 1: three times, one swapped; the others stay; 12 sessions, no two on one day', () => {
    const sessions = month('2026-08-01', [time(0), time(2), time(4)], {
      month: 1,
      firstSequence: 2,
      createdAt: generatedAt,
    });
    expect(sessions).toHaveLength(12);
    const anchors = monthAnchorsOf(sessions, []);
    expect(anchors.get(1)).toBe('2026-08-02');
    const plan = swapPlan({
      sessions,
      anchors,
      from: time(2),
      to: { ...time(1), durationMinutes: LENGTH, timezone: ZONE },
      cutAt: new Date('2026-07-30T00:00:00Z'),
    });
    expect(plan.moves).toHaveLength(4);
    expect(plan.moves.every(({ toDate }) => dayOfWeekOfDate(toDate) === 1)).toBe(true);
    expectMonthKept(sessions, applied(sessions, plan), anchors);
  });

  it('DST: a move onto Cairo’s April gap keeps the asked date and resolves the instant forward', () => {
    // Anchor Friday 2026-04-10; Tuesday 00:30 swapped for Friday 00:30; Friday 24 April 00:30 does not
    // exist in Cairo and starts at 01:30 summer time (22:30Z the day before).
    const sessions = month('2026-04-10', [time(2, '00:30:00')], {
      month: 1,
      firstSequence: 2,
      createdAt: new Date('2026-04-01T00:00:00Z'),
    });
    const anchors = monthAnchorsOf(sessions, []);
    const plan = swapPlan({
      sessions,
      anchors,
      from: time(2, '00:30:00'),
      to: { ...time(5, '00:30:00'), durationMinutes: LENGTH, timezone: ZONE },
      cutAt: new Date('2026-04-05T00:00:00Z'),
    });
    const gap = plan.moves.find(({ toDate }) => toDate === '2026-04-24');
    expect(gap?.startsAt.toISOString()).toBe('2026-04-23T22:30:00.000Z');
    expect(gap?.startTimeLocal).toBe('00:30:00');
    expectMonthKept(sessions, applied(sessions, plan), anchors);
  });

  it('recitation: one month of 4 × N, the count unchanged and every session in the month', () => {
    const sessions = month('2026-08-02', [time(0), time(3)], {
      month: 1,
      firstSequence: 1,
      createdAt: generatedAt,
    });
    const anchors = monthAnchorsOf(sessions, []);
    const plan = swapPlan({
      sessions,
      anchors,
      from: time(3),
      to: { ...time(6), durationMinutes: LENGTH, timezone: ZONE },
      cutAt: new Date('2026-07-30T00:00:00Z'),
    });
    expect(plan.moves).toHaveLength(4);
    expectMonthKept(sessions, applied(sessions, plan), anchors);
  });

  it('ijazah by months: only the paid month moves, inside its own anchor, after a gap', () => {
    // Month 2 generated alone after a pause: its anchor is its own first session, never month 1's + 28.
    const monthOne = month('2026-08-01', [time(2)], {
      month: 1,
      firstSequence: 2,
      createdAt: generatedAt,
    });
    const monthTwo = month('2026-09-12', [time(2)], {
      month: 2,
      firstSequence: 6,
      createdAt: new Date('2026-09-05T10:00:00Z'),
    });
    const sessions = [...monthOne, ...monthTwo];
    const anchors = monthAnchorsOf(sessions, []);
    expect(anchors.get(2)).toBe('2026-09-15');
    const plan = swapPlan({
      sessions,
      anchors,
      from: time(2),
      to: { ...time(0), durationMinutes: LENGTH, timezone: ZONE },
      cutAt: new Date('2026-09-06T00:00:00Z'),
    });
    expect(plan.moves.map(({ toDate }) => toDate)).toEqual([
      '2026-09-20',
      '2026-09-27',
      '2026-10-04',
      '2026-10-11',
    ]);
    expectMonthKept(sessions, applied(sessions, plan), anchors);
  });

  it('ijazah in full: every month moves inside its own block, the count unchanged', () => {
    const at = { createdAt: generatedAt };
    const sessions = [
      ...month('2026-08-01', [time(1), time(4)], { month: 1, firstSequence: 2, ...at }),
      ...month('2026-08-29', [time(1), time(4)], { month: 2, firstSequence: 10, ...at }),
      ...month('2026-09-26', [time(1), time(4)], { month: 3, firstSequence: 18, ...at }),
    ];
    const anchors = monthAnchorsOf(sessions, []);
    expect([...anchors.values()]).toEqual(['2026-08-03', '2026-08-31', '2026-09-28']);
    const plan = swapPlan({
      sessions,
      anchors,
      from: time(4),
      to: { ...time(0), durationMinutes: LENGTH, timezone: ZONE },
      cutAt: new Date('2026-07-30T00:00:00Z'),
    });
    expect(plan.moves).toHaveLength(12);
    expectMonthKept(sessions, applied(sessions, plan), anchors);
  });

  it('the new occurrence past in its block while the old is ahead: that block keeps Thursday', () => {
    // Saturday and Thursday 18:00, the month from Saturday 2026-08-01; Thursday 18:00 swapped for Monday 18:00, accepted Wednesday 12
    // August 10:00 Cairo, applying 24 hours later: the block of 8 to 14 August keeps Thursday 13
    // (Monday 10 is past); every later block moves; earlier sessions are past and stay.
    const sessions = month('2026-08-01', [time(6), time(4)], {
      month: 1,
      firstSequence: 2,
      createdAt: generatedAt,
    });
    const anchors = monthAnchorsOf(sessions, []);
    const plan = swapPlan({
      sessions,
      anchors,
      from: time(4),
      to: { ...time(1), durationMinutes: LENGTH, timezone: ZONE },
      cutAt: new Date('2026-08-13T07:00:00Z'),
    });
    expect(plan.moves.map(({ fromDate, toDate }) => [fromDate, toDate])).toEqual([
      ['2026-08-20', '2026-08-17'],
      ['2026-08-27', '2026-08-24'],
    ]);
    expect(plan.kept).toEqual(
      expect.arrayContaining([
        { sessionId: 'm1-s2', reason: 'within_start' },
        { sessionId: 'm1-s4', reason: 'within_start' },
      ]),
    );
    // The old time stays held until Thursday 13 August's session ends.
    expect(plan.heldUntilAt?.toISOString()).toBe('2026-08-13T15:45:00.000Z');
    expectMonthKept(sessions, applied(sessions, plan), anchors);
  });
});

describe('006:T041 swapPlan, what stays', () => {
  const sessions = month('2026-08-01', [time(2)], {
    month: 1,
    firstSequence: 2,
    createdAt: generatedAt,
  });
  const anchors = monthAnchorsOf(sessions, []);
  const input = {
    anchors,
    from: time(2),
    to: { ...time(4), durationMinutes: LENGTH, timezone: ZONE },
    cutAt: new Date('2026-07-30T00:00:00Z'),
  };

  it('keeps a session with something open, a make-up and a session not scheduled', () => {
    const marked = sessions.map((session, index) =>
      index === 0
        ? { ...session, openMatter: true }
        : index === 1
          ? { ...session, isMakeup: true }
          : index === 2
            ? { ...session, status: 'postponed' }
            : session,
    );
    const plan = swapPlan({ ...input, sessions: marked });
    expect(plan.moves.map(({ sessionId }) => sessionId)).toEqual(['m1-s4']);
    expect(plan.kept).toContainEqual({ sessionId: 'm1-s1', reason: 'open_matter' });
  });

  it('refuses a move outside its month (the hard guard) and keeps the session there', () => {
    const plan = swapPlan({ ...input, sessions, anchors: new Map([[1, '2026-08-12']]) });
    expect(plan.kept).toContainEqual({ sessionId: 'm1-s1', reason: 'outside_month' });
    expect(plan.moves.some(({ sessionId }) => sessionId === 'm1-s1')).toBe(false);
  });

  it('keeps a session whose new date already holds another session of the enrollment', () => {
    const busy: PlannedSession = {
      ...sessions[0]!,
      id: 'other',
      dateLocal: '2026-08-06',
      isMakeup: true,
    };
    const plan = swapPlan({ ...input, sessions: [...sessions, busy] });
    expect(plan.kept).toContainEqual({ sessionId: 'm1-s1', reason: 'same_day' });
  });

  it('moves nothing of the assessment, which has no programme month', () => {
    const assessment: PlannedSession = { ...sessions[0]!, id: 'assessment', programmeMonth: null };
    const plan = swapPlan({ ...input, sessions: [assessment] });
    expect(plan.moves).toEqual([]);
  });
});

describe('006:T041 monthAnchorOf: the anchor never moves', () => {
  const swaps: AcceptedSwap[] = [
    { from: time(2), to: time(4), at: new Date('2026-07-27T00:00:00Z') },
    { from: time(4), to: time(0), at: new Date('2026-07-28T00:00:00Z') },
  ];

  it('walks the accepted swaps back to the month’s first time as generated', () => {
    // First session generated Tuesday 4 August, then moved to Thursday 6, then to Sunday 9.
    expect(
      monthAnchorOf(
        { dateLocal: '2026-08-09', startTimeLocal: '18:00:00', createdAt: generatedAt },
        swaps,
      ),
    ).toBe('2026-08-04');
  });

  it('ignores a swap accepted before the month was generated', () => {
    expect(
      monthAnchorOf(
        {
          dateLocal: '2026-08-02',
          startTimeLocal: '18:00:00',
          createdAt: new Date('2026-07-29T00:00:00Z'),
        },
        swaps,
      ),
    ).toBe('2026-08-02');
  });
});

describe('006:T041 nextAllowedAt: a party’s count and its wait (FR-783)', () => {
  const rule = { count: 2, waitDays: 7 };
  const now = new Date('2026-08-05T00:00:00Z');

  it('lets the first two through', () => {
    expect(nextAllowedAt([], rule, now)).toBeNull();
    expect(nextAllowedAt([new Date('2026-08-01T00:00:00Z')], rule, now)).toBeNull();
  });

  it('waits 7 days from the second counted request', () => {
    const counted = [new Date('2026-08-01T00:00:00Z'), new Date('2026-08-03T09:00:00Z')];
    expect(nextAllowedAt(counted, rule, now)?.toISOString()).toBe('2026-08-10T09:00:00.000Z');
  });

  it('opens again at the wait’s end, and a new cycle counts from there', () => {
    const counted = [new Date('2026-08-01T00:00:00Z'), new Date('2026-08-03T09:00:00Z')];
    expect(nextAllowedAt(counted, rule, new Date('2026-08-10T09:00:00Z'))).toBeNull();
    const third = [...counted, new Date('2026-08-11T00:00:00Z')];
    expect(nextAllowedAt(third, rule, new Date('2026-08-12T00:00:00Z'))).toBeNull();
    const fourth = [...third, new Date('2026-08-12T00:00:00Z')];
    expect(nextAllowedAt(fourth, rule, new Date('2026-08-13T00:00:00Z'))?.toISOString()).toBe(
      '2026-08-19T00:00:00.000Z',
    );
  });
});

// B-MW lane h, round 6 (the coordinator's item 1 after the return): the party's requests left in its
// cycle, for «المتبقي لك: {left} من {total}», by nextAllowedAt's walk.
describe('requestsLeftOf: the requests a party has left before the wait (FR-783)', () => {
  const rule = { count: 2, waitDays: 7 };
  const now = new Date('2026-08-05T00:00:00Z');

  it('counts down the cycle: 2, then 1, then 0 while waiting', () => {
    expect(requestsLeftOf([], rule, now)).toBe(2);
    expect(requestsLeftOf([new Date('2026-08-01T00:00:00Z')], rule, now)).toBe(1);
    const counted = [new Date('2026-08-01T00:00:00Z'), new Date('2026-08-03T09:00:00Z')];
    expect(requestsLeftOf(counted, rule, now)).toBe(0);
  });

  it('is the whole count again at the wait’s end, and counts the new cycle from there', () => {
    const counted = [new Date('2026-08-01T00:00:00Z'), new Date('2026-08-03T09:00:00Z')];
    expect(requestsLeftOf(counted, rule, new Date('2026-08-10T09:00:00Z'))).toBe(2);
    const third = [...counted, new Date('2026-08-11T00:00:00Z')];
    expect(requestsLeftOf(third, rule, new Date('2026-08-12T00:00:00Z'))).toBe(1);
  });

  it('follows a lowered count: none left once the cycle holds as many', () => {
    const counted = [new Date('2026-08-01T00:00:00Z'), new Date('2026-08-02T00:00:00Z')];
    expect(requestsLeftOf(counted, { count: 3, waitDays: 7 }, now)).toBe(1);
    expect(requestsLeftOf(counted.slice(0, 1), { count: 1, waitDays: 7 }, now)).toBe(0);
  });
});

// 006:T042 (B-MW lane e2; SRS DEC-124; FR-778, FR-780, FR-781; owner-decisions §C2, §D 26, §G 36).
describe('006:T042 nextMonthWindowOf: the section from 7 days before the month’s end, sends until 48 h before its last session', () => {
  /** Sundays 18:00 Cairo (16:00 UTC), 45 minutes: 6, 13, 20 and 27 December 2026. */
  const SUNDAYS: MonthSession[] = [
    ['2026-12-06T16:00:00Z', '2026-12-06T16:45:00Z'],
    ['2026-12-13T16:00:00Z', '2026-12-13T16:45:00Z'],
    ['2026-12-20T16:00:00Z', '2026-12-20T16:45:00Z'],
    ['2026-12-27T16:00:00Z', '2026-12-27T16:45:00Z'],
  ].map(([startsAt, endsAt], index) => ({
    sequenceNumber: index + 1,
    programmeMonth: 1,
    isMakeup: false,
    startsAt: new Date(startsAt!),
    endsAt: new Date(endsAt!),
  }));
  const RULE = { sectionDays: 7, cutoffHours: 48 };

  it('opens 7 days before the last session’s end and cuts sends 48 hours before its start', () => {
    expect(nextMonthWindowOf(SUNDAYS, RULE)).toEqual({
      lastSessionStartsAt: new Date('2026-12-27T16:00:00Z'),
      lastSessionEndsAt: new Date('2026-12-27T16:45:00Z'),
      opensAt: new Date('2026-12-20T16:45:00Z'),
      cutoffAt: new Date('2026-12-25T16:00:00Z'),
    });
  });

  // 006:T047 (rule d: it replaces «no cancelled, postponed or withdrawn session as the last one»):
  // the month ends at its last regular session's own time, the instant the renewal opens, whatever
  // became of that session, and never at a make-up's.
  it('counts from the last regular session, moved, postponed or cancelled too, never from a make-up', () => {
    const makeup: MonthSession = {
      sequenceNumber: 5,
      programmeMonth: 1,
      isMakeup: true,
      startsAt: new Date('2027-01-03T16:00:00Z'),
      endsAt: new Date('2027-01-03T16:45:00Z'),
    };
    for (const status of [
      'scheduled',
      'cancelled_by_agreement',
      'cancelled_by_admin',
      'postponed',
      'absent_teacher',
    ]) {
      const month = SUNDAYS.map((session, index) =>
        index === 3 ? { ...session, status } : { ...session, status: 'done' },
      );
      expect(
        nextMonthWindowOf([...month, { ...makeup, status: 'scheduled' }], RULE)?.lastSessionEndsAt,
      ).toEqual(new Date('2026-12-27T16:45:00Z'));
    }
  });

  it('is null with no session still held', () => {
    expect(nextMonthWindowOf([], RULE)).toBeNull();
  });

  it('before, open from opensAt, past the cut-off from cutoffAt (no request past the cut-off)', () => {
    const window = nextMonthWindowOf(SUNDAYS, RULE);
    if (window === null) throw new Error('no window');
    expect(nextMonthStateOf(window, new Date('2026-12-20T16:44:59Z'))).toBe('before');
    expect(nextMonthStateOf(window, new Date('2026-12-20T16:45:00Z'))).toBe('open');
    expect(nextMonthStateOf(window, new Date('2026-12-25T15:59:59Z'))).toBe('open');
    expect(nextMonthStateOf(window, new Date('2026-12-25T16:00:00Z'))).toBe('past_cutoff');
  });
});

describe('006:T042 nextMonthTimesOf: the current times with the accepted next-month changes', () => {
  const TUE: NextTime = { slotId: 'tue', dayOfWeek: 2, startTimeLocal: '18:00:00', position: 1 };
  const SAT: NextTime = { slotId: 'sat', dayOfWeek: 6, startTimeLocal: '18:00:00', position: 2 };

  it('a swap takes its replaced time’s place, an add goes after the others', () => {
    expect(
      nextMonthTimesOf(
        [SAT, TUE],
        [
          {
            kind: 'next_swap',
            replacedSlotId: 'tue',
            proposed: { slotId: 'thu', dayOfWeek: 4, startTimeLocal: '18:00:00' },
          },
          {
            kind: 'next_add',
            replacedSlotId: null,
            proposed: { slotId: 'mon', dayOfWeek: 1, startTimeLocal: '17:00:00' },
          },
        ],
      ),
    ).toEqual([
      { slotId: 'thu', dayOfWeek: 4, startTimeLocal: '18:00:00', position: 1 },
      SAT,
      { slotId: 'mon', dayOfWeek: 1, startTimeLocal: '17:00:00', position: 3 },
    ]);
  });

  it('no change leaves the times in the student’s order', () => {
    expect(nextMonthTimesOf([SAT, TUE], [])).toEqual([TUE, SAT]);
  });
});

describe('006:T042 capCutOf: the first X in week order from Saturday (§D 26, §G 36)', () => {
  const SUN: NextTime = { slotId: 'sun', dayOfWeek: 0, startTimeLocal: '18:00:00', position: 1 };
  const TUE: NextTime = { slotId: 'tue', dayOfWeek: 2, startTimeLocal: '18:00:00', position: 2 };
  const SAT: NextTime = { slotId: 'sat', dayOfWeek: 6, startTimeLocal: '20:00:00', position: 3 };
  const FRI: NextTime = { slotId: 'fri', dayOfWeek: 5, startTimeLocal: '10:00:00', position: 4 };

  it('a cap lowered to 2 keeps Saturday and Sunday, in the student’s order, and cuts Tuesday and Friday', () => {
    expect(capCutOf([SUN, TUE, SAT, FRI], 2)).toEqual({ kept: [SUN, SAT], cut: [TUE, FRI] });
  });

  it('a cap lowered to 1 keeps Saturday alone (no N above the cap)', () => {
    expect(capCutOf([SUN, TUE, SAT, FRI], 1)).toEqual({ kept: [SAT], cut: [SUN, TUE, FRI] });
  });

  it('within the cap nothing is cut', () => {
    expect(capCutOf([SUN, TUE], 2)).toEqual({ kept: [SUN, TUE], cut: [] });
  });
});

// 006:T042 (owner-decisions §H 54, settling Q-e2-2; red first): a recitation renewal is exactly 4 ×
// the next month's N, whatever the ended programme's count.
describe('006:T042 nextSessionCountOf: the renewal’s count, exactly 4 × N', () => {
  it('four sessions a time: N 2 → 8, N 3 → 12, N 1 → 4', () => {
    expect(nextSessionCountOf(2)).toBe(8);
    expect(nextSessionCountOf(3)).toBe(12);
    expect(nextSessionCountOf(1)).toBe(4);
  });
});
