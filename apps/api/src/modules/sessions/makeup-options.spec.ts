// 003:T130 of specs/003-booking (SRS DEC-111, FR-MAKEUP-3 and FR-POSTPONE-2 as amended; B-MK's
// conflict check §2.6; the owner's Q-2, Q-3, Q-5 and Q-6 (a) of 2026-11-29): the occurrences of a
// teacher's make-up-only times, over fakes. The worked example of the conflict check: a session Mon
// 11/30 18:00 Cairo, settled at 18:50; the teacher's make-up times Wed 20:00 (60 min) and Sat 16:00
// (45 min); the lead 24 hours, the horizon 14 days, the minimum 2.
import { addMinutes } from '@ijazah/time';
import { beforeEach, describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { MakeupTimeRow } from '../catalog/index.js';
import type { HeldMoveTime } from './cancellation.repository.js';
import type { EnrollmentSide, HeldTime } from './enrollment-side.port.js';
import type { PartiedSessionTime } from './makeup-options.repository.js';
import {
  createMakeupOccurrences,
  type MakeupReading,
  type MakeupSubject,
  nearestFree,
  placementOf,
  postponedAssessment,
} from './makeup-options.js';
import type { HeldRedoTime } from './assessment-not-held.port.js';
import type { ReservedTime } from './reservations.service.js';

const tx = {} as Transaction;
const CAIRO = 'Africa/Cairo';
const SESSION = '0199d0a0-0000-7000-8000-0000000000d1';
const OTHER_SESSION = '0199d0a0-0000-7000-8000-0000000000d2';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';
const STUDENT = '0199d0a0-0000-7000-8000-0000000000a1';
const TEACHER = '0199d0a0-0000-7000-8000-0000000000a2';
const OTHER_TEACHER = '0199d0a0-0000-7000-8000-0000000000a3';
const WEDNESDAY = '0199d0a0-0000-7000-8000-0000000000f1';
const SATURDAY = '0199d0a0-0000-7000-8000-0000000000f2';

const SETTINGS: Record<string, number> = {
  first_session_lead_hours: 24,
  makeup_time_horizon_days: 14,
  makeup_times_minimum: 2,
  // 006:T029 (SRS DEC-118): a postponed assessment's new time lies within 7 days.
  assessment_reschedule_days: 7,
  // 004:T090: a held time lapses 12 hours before the earlier of its two times.
  move_request_notice_hours: 12,
  // 004:T091: the placement at the package's end turned on, so today's cases read as before.
  makeup_end_placement_enabled: 1,
  // 004:T091 (B4 (a)): the days read past the horizon while the end placement is off.
  makeup_past_horizon_days: 14,
};

const created = new Date('2026-11-01T00:00:00Z');
const wednesday: MakeupTimeRow = {
  id: WEDNESDAY,
  dayOfWeek: 3,
  startTimeLocal: '20:00:00',
  durationMinutes: 60,
  timezone: CAIRO,
  createdAt: created,
};
const saturday: MakeupTimeRow = {
  id: SATURDAY,
  dayOfWeek: 6,
  startTimeLocal: '16:00:00',
  durationMinutes: 45,
  timezone: CAIRO,
  createdAt: created,
};

let kept: MakeupTimeRow[];
let sessions: PartiedSessionTime[];
let held: HeldTime[];
let programme: HeldTime[];
let reserved: ReservedTime[];
let postponedAt: Date | null;
/** 004:T090: the times pending move requests hold. */
let moves: HeldMoveTime[];
/** 002:T247: the new times waiting «did not happen» claims hold, and their sessions still claimed. */
let redos: HeldRedoTime[];
let claimed: Map<string, { startsAt: Date; endsAt: Date }>;
/** 006:T029: the enrollment's programme's state; null for an enrollment that is no programme. */
let programmeState: 'awaiting_offer' | 'offered' | null;
let subject: MakeupSubject;
let settings: Record<string, number>;

const overlapping = <T extends { startsAt: Date; endsAt: Date }>(
  rows: readonly T[],
  window: { from: Date; to: Date },
) => rows.filter(({ startsAt, endsAt }) => startsAt < window.to && window.from < endsAt);

function occurrences() {
  return createMakeupOccurrences({
    enrollments: {
      enrollmentFor: async () =>
        programmeState === null ? null : { programme: { state: programmeState } },
      heldTimesOf: async (
        _tx: Transaction,
        _users: readonly string[],
        window: { from: Date; to: Date },
      ) => overlapping(held, window),
      programmeTimesOf: async (
        _tx: Transaction,
        _students: readonly string[],
        window: { from: Date; to: Date },
      ) => overlapping(programme, window),
      heldRedoTimesAmong: async () => redos,
    } as unknown as Pick<
      EnrollmentSide,
      'enrollmentFor' | 'heldTimesOf' | 'programmeTimesOf' | 'heldRedoTimesAmong'
    >,
    settings: { read: async (key, schema) => schema.parse(settings[key]) },
    store: {
      keptMakeupTimesOf: async () => kept,
      partiedSessionsBetween: async (_tx, _parties, window) => overlapping(sessions, window),
      reservedTimesOf: async (_tx, _users, window) => overlapping(reserved, window),
      postponedAtOf: async () => postponedAt,
      heldMoveTimesAmong: async (_tx, _parties, _window, exceptRequestId) =>
        moves.filter(({ requestId }) => requestId !== exceptRequestId),
      claimedTimesOf: async () => claimed,
    },
  });
}

/** Mon 11/30 18:50 Cairo: the session settled (the example). */
const SETTLED = new Date('2026-11-30T16:50:00Z');

const at = (iso: string, minutes: number) => ({
  startsAt: new Date(iso),
  endsAt: new Date(addMinutes(new Date(iso), minutes)),
});

const shown = (reading: MakeupReading) =>
  reading.occurrences.map(({ makeupTimeId, localDate, state }) => [
    makeupTimeId === WEDNESDAY ? 'wed' : 'sat',
    localDate,
    state,
  ]);

beforeEach(() => {
  kept = [wednesday, saturday];
  sessions = [];
  held = [];
  programme = [];
  reserved = [];
  postponedAt = null;
  moves = [];
  redos = [];
  claimed = new Map();
  programmeState = null;
  settings = { ...SETTINGS };
  subject = {
    sessionId: SESSION,
    enrollmentId: ENROLLMENT,
    studentUserId: STUDENT,
    teacherUserId: TEACHER,
    lengthMinutes: 45,
  };
});

describe('the occurrences shown (Q-2, Q-3, Q-6 (a))', () => {
  it('lists every occurrence from the lead to the horizon, nearest first, each in its own zone', async () => {
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(shown(reading)).toEqual([
      ['wed', '2026-12-02', 'free'],
      ['sat', '2026-12-05', 'free'],
      ['wed', '2026-12-09', 'free'],
      ['sat', '2026-12-12', 'free'],
    ]);
    const [first] = reading.occurrences;
    expect(first?.startsAt.toISOString()).toBe('2026-12-02T18:00:00.000Z');
    // The make-up takes the session's length, not the time's.
    expect(first?.endsAt.toISOString()).toBe('2026-12-02T18:45:00.000Z');
    expect(first?.durationMinutes).toBe(60);
    expect(reading).toMatchObject({ kept: 2, minimum: 2 });
  });

  it('hides an occurrence inside the lead, read live from the setting', async () => {
    // Tue 12/1 21:00 Cairo: Wed 20:00 is 23 hours away.
    const reading = await occurrences().readingOf(tx, subject, new Date('2026-12-01T19:00:00Z'));
    expect(shown(reading)[0]).toEqual(['sat', '2026-12-05', 'free']);
    settings.first_session_lead_hours = 0;
    const unled = await occurrences().readingOf(tx, subject, new Date('2026-12-01T19:00:00Z'));
    expect(shown(unled)[0]).toEqual(['wed', '2026-12-02', 'free']);
  });

  it('offers only times at least the session’s length', async () => {
    const reading = await occurrences().readingOf(tx, { ...subject, lengthMinutes: 60 }, SETTLED);
    expect(shown(reading).map(([time]) => time)).toEqual(['wed', 'wed']);
  });

  it('counts a postponement’s fourteen days from its week’s end and hides the week', async () => {
    // Postponed Mon 11/30 18:00 Cairo: the week ends Mon 12/7 18:00, the horizon Mon 12/21 18:00.
    postponedAt = new Date('2026-11-30T16:00:00Z');
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(shown(reading)).toEqual([
      ['wed', '2026-12-09', 'free'],
      ['sat', '2026-12-12', 'free'],
      ['wed', '2026-12-16', 'free'],
      ['sat', '2026-12-19', 'free'],
    ]);
  });

  it('follows the horizon setting', async () => {
    settings.makeup_time_horizon_days = 7;
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(shown(reading)).toEqual([
      ['wed', '2026-12-02', 'free'],
      ['sat', '2026-12-05', 'free'],
    ]);
  });
});

describe('each occurrence’s state (decision 4)', () => {
  it('reads another make-up of the teacher there as taken', async () => {
    sessions = [
      { ...at('2026-12-02T18:00:00Z', 30), studentUserId: OTHER_TEACHER, teacherUserId: TEACHER },
    ];
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(shown(reading)[0]).toEqual(['wed', '2026-12-02', 'taken']);
    expect(reading.occurrences[0]?.withOtherTeacher).toBeUndefined();
  });

  it('reads the student’s session there as busy, with or without another teacher', async () => {
    sessions = [
      { ...at('2026-12-02T18:30:00Z', 60), studentUserId: STUDENT, teacherUserId: OTHER_TEACHER },
      { ...at('2026-12-05T14:00:00Z', 45), studentUserId: STUDENT, teacherUserId: TEACHER },
    ];
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(reading.occurrences[0]).toMatchObject({ state: 'busy', withOtherTeacher: true });
    expect(reading.occurrences[1]).toMatchObject({ state: 'busy', withOtherTeacher: false });
  });

  it('reads the student’s hold, programme time and other reservation as busy with another teacher', async () => {
    held = [at('2026-12-02T18:00:00Z', 60)];
    programme = [at('2026-12-05T14:00:00Z', 60)];
    reserved = [
      { remedyId: 'r1', sessionId: OTHER_SESSION, ...at('2026-12-09T18:00:00Z', 60) },
      // The remedy's own session is never its own obstacle.
      { remedyId: 'r2', sessionId: SESSION, ...at('2026-12-12T14:00:00Z', 60) },
    ];
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(
      reading.occurrences.map(({ state, withOtherTeacher }) => [state, withOtherTeacher]),
    ).toEqual([
      ['busy', true],
      ['busy', true],
      ['busy', true],
      ['free', undefined],
    ]);
  });

  it('never reads a session ending where the make-up starts as an overlap', async () => {
    sessions = [
      { ...at('2026-12-02T17:00:00Z', 60), studentUserId: STUDENT, teacherUserId: OTHER_TEACHER },
    ];
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(shown(reading)[0]).toEqual(['wed', '2026-12-02', 'free']);
  });
});

describe('the placement (decision 5)', () => {
  it('places on the make-up times with the minimum and one free occurrence', async () => {
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(placementOf(reading)).toEqual({ placement: 'makeup_times' });
    expect(nearestFree(reading)?.localDate).toBe('2026-12-02');
  });

  it('falls back too_few_times below the minimum, whatever is free', async () => {
    kept = [wednesday];
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(placementOf(reading)).toEqual({
      placement: 'proposal',
      fallbackReason: 'too_few_times',
    });
  });

  it('falls back no_free_occurrence when every occurrence is taken or busy', async () => {
    held = [at('2026-12-01T00:00:00Z', 60 * 24 * 14)];
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(placementOf(reading)).toEqual({
      placement: 'proposal',
      fallbackReason: 'no_free_occurrence',
    });
    expect(nearestFree(reading)).toBeUndefined();
  });

  it('falls back no_free_occurrence when no kept time is long enough', async () => {
    const reading = await occurrences().readingOf(tx, { ...subject, lengthMinutes: 60 }, SETTLED);
    kept = [saturday, { ...saturday, id: WEDNESDAY, dayOfWeek: 3 }];
    const short = await occurrences().readingOf(tx, { ...subject, lengthMinutes: 60 }, SETTLED);
    expect(placementOf(reading)).toEqual({ placement: 'makeup_times' });
    expect(placementOf(short)).toEqual({
      placement: 'proposal',
      fallbackReason: 'no_free_occurrence',
    });
  });
});

// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-755; the conflict check's §2.4): a postponed
// assessment (its programme awaiting the offer) is offered its make-up from now + the lead to the
// request + `assessment_reschedule_days` (7), the «after the week» floor lifted. Written before the
// window changed, run red first. (The free weekly times as a second source wait on lane s's Q-s3.)
describe('the postponed assessment’s window (006:T029, FR-755)', () => {
  // Postponed Mon 11/30 18:00 Cairo; read at the settlement's 18:50: the lead to Tue 12/1 18:50,
  // the request + 7 days Mon 12/7 18:00.
  beforeEach(() => {
    postponedAt = new Date('2026-11-30T16:00:00Z');
    programmeState = 'awaiting_offer';
  });

  it('shows the make-up times inside the postponement’s week, up to the request + 7 days', async () => {
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(shown(reading)).toEqual([
      ['wed', '2026-12-02', 'free'],
      ['sat', '2026-12-05', 'free'],
    ]);
  });

  it('follows assessment_reschedule_days: 3 days end before Saturday', async () => {
    settings = { ...SETTINGS, assessment_reschedule_days: 3 };
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(shown(reading)).toEqual([['wed', '2026-12-02', 'free']]);
  });

  it('keeps today’s window once the offer is sent (no assessment any more)', async () => {
    programmeState = 'offered';
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(shown(reading)[0]).toEqual(['wed', '2026-12-09', 'free']);
  });
});

// PR #165 r1, Saif's Major 2 (the owner's Q-s3 (b); SRS DEC-118's note, FR-755's note): a postponed
// assessment's new time comes from the make-up times only, within the 7 days. Whether a session is
// one is decided here once (`postponedAssessment`: moved by a postponement while its programme awaits
// its offer, the pair the window reads) and carried on the reading to the offer, the sweep's check
// and the deadline, which never fall back to the weekly time for it. Written before the field, run
// red first.
describe('the postponed assessment on the reading (PR #165 r1 Major 2)', () => {
  const REQUESTED = new Date('2026-11-30T16:00:00Z');
  it.each([
    ['postponed, the programme awaiting its offer: true', REQUESTED, 'awaiting_offer', true],
    ['postponed, the offer sent: false', REQUESTED, 'offered', false],
    ['postponed, no programme: false', REQUESTED, undefined, false],
    ['not postponed, the programme awaiting its offer: false', null, 'awaiting_offer', false],
    ['not postponed, no programme: false', null, undefined, false],
  ] as const)('postponedAssessment, %s', (_case, at, state, expected) => {
    expect(postponedAssessment(at, state)).toBe(expected);
  });

  it('marks the reading of a postponed session whose programme awaits its offer', async () => {
    postponedAt = new Date('2026-11-30T16:00:00Z');
    programmeState = 'awaiting_offer';
    expect((await occurrences().readingOf(tx, subject, SETTLED)).postponedAssessment).toBe(true);
  });

  it('marks it with no make-up time kept at all (nothing to resolve)', async () => {
    postponedAt = new Date('2026-11-30T16:00:00Z');
    programmeState = 'awaiting_offer';
    kept = [];
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(reading).toMatchObject({ kept: 0, occurrences: [], postponedAssessment: true });
  });

  it.each([
    ['a postponed session once the offer is sent', new Date('2026-11-30T16:00:00Z'), 'offered'],
    ['a postponed session of no programme', new Date('2026-11-30T16:00:00Z'), null],
    ['an assessment not postponed (the teacher absent)', null, 'awaiting_offer'],
  ] as const)('leaves it unmarked for %s', async (_case, at, state) => {
    postponedAt = at;
    programmeState = state;
    expect((await occurrences().readingOf(tx, subject, SETTLED)).postponedAssessment).toBe(false);
  });

  // Q2, answered (the owner's «س١ أ», 2026-12-02): `makeup_times_minimum` does not apply to a postponed
  // assessment, so one kept make-up time free inside the 7 days is offered; an ordinary remedy keeps
  // the minimum. Written before the condition, run red first.
  it('places a postponed assessment with 1 kept make-up time, free inside the 7 days, on the make-up times', async () => {
    postponedAt = new Date('2026-11-30T16:00:00Z');
    programmeState = 'awaiting_offer';
    kept = [wednesday];
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(shown(reading)).toEqual([['wed', '2026-12-02', 'free']]);
    expect(placementOf(reading)).toEqual({ placement: 'makeup_times' });
  });

  it('a postponed assessment with 1 kept time and none free is no_free_occurrence (its callers offer nothing)', async () => {
    postponedAt = new Date('2026-11-30T16:00:00Z');
    programmeState = 'awaiting_offer';
    kept = [wednesday];
    held = [at('2026-12-02T18:00:00Z', 60)];
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(placementOf(reading)).toEqual({
      placement: 'proposal',
      fallbackReason: 'no_free_occurrence',
    });
  });

  it.each([
    ['an ordinary remedy', null, null],
    ['a postponed session once the offer is sent', new Date('2026-11-30T16:00:00Z'), 'offered'],
  ] as const)(
    'guard: %s with 1 kept time, free, is still too_few_times',
    async (_case, at, state) => {
      postponedAt = at;
      programmeState = state;
      kept = [wednesday];
      const reading = await occurrences().readingOf(tx, subject, SETTLED);
      expect(reading.occurrences.some(({ state: one }) => one === 'free')).toBe(true);
      expect(placementOf(reading)).toEqual({
        placement: 'proposal',
        fallbackReason: 'too_few_times',
      });
    },
  );
});

// 004:T090 of specs/004-sessions (SRS DEC-132; FR-456 and FR-515 as amended): a pending move request
// holds its new time until its answer or lapse, so every other reading sees it the teacher's
// (`taken`) or, on the student's own side with another teacher, the student's (`busy`); a lapsed one
// holds nothing; the move request reads its own window with its own held time left out.
describe("a move request's held time (004:T090)", () => {
  const MOVE = '0199d0a0-0000-7000-8000-0000000000c1';
  const OTHER_STUDENT = '0199d0a0-0000-7000-8000-0000000000a4';
  const OTHER_TIME = '0199d0a0-0000-7000-8000-0000000000f3';
  /** Wed 12/02 20:00 Cairo, the first Wednesday shown. */
  const held = (overrides: Partial<HeldMoveTime> = {}): HeldMoveTime => ({
    requestId: MOVE,
    requested: {
      makeupTimeId: WEDNESDAY,
      localDate: '2026-12-02',
      startTimeLocal: '20:00:00',
      timezone: CAIRO,
    },
    sessionStartsAt: new Date('2026-12-05T10:00:00Z'),
    sessionEndsAt: new Date('2026-12-05T10:45:00Z'),
    studentUserId: OTHER_STUDENT,
    teacherUserId: TEACHER,
    ...overrides,
  });
  const wednesdayState = (reading: MakeupReading) =>
    reading.occurrences.find(
      ({ makeupTimeId, localDate }) => makeupTimeId === WEDNESDAY && localDate === '2026-12-02',
    );

  it("shows a time another student's pending request holds as taken", async () => {
    moves = [held()];
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(wednesdayState(reading)?.state).toBe('taken');
  });

  it("shows the student's own request with another teacher there as busy, with another teacher", async () => {
    moves = [
      held({
        requested: {
          makeupTimeId: OTHER_TIME,
          localDate: '2026-12-02',
          startTimeLocal: '20:00:00',
          timezone: CAIRO,
        },
        studentUserId: STUDENT,
        teacherUserId: OTHER_TEACHER,
      }),
    ];
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(wednesdayState(reading)).toMatchObject({ state: 'busy', withOtherTeacher: true });
  });

  it('leaves a held time lapsed at the reading free', async () => {
    // Its session starts Tue 12/01 06:00 Cairo: it lapsed at 11/30 16:00Z, before 16:50Z.
    moves = [held({ sessionStartsAt: new Date('2026-12-01T04:00:00Z') })];
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(wednesdayState(reading)?.state).toBe('free');
  });

  it("reads the move's own window, its own held time left out", async () => {
    moves = [held()];
    const reading = await occurrences().readingIn(
      tx,
      subject,
      { from: SETTLED, to: new Date('2026-12-03T00:00:00Z') },
      SETTLED,
      MOVE,
    );
    expect(shown(reading)).toEqual([['wed', '2026-12-02', 'free']]);
  });
});

// 002:T247 (batch DC-B; SRS DEC-118 as amended): the new time a waiting «did not happen» claim asks
// for is held as a move request's is, until the claim's close: 48 hours after it, or 12 before the
// time. The example: another student's claim holds the teacher's Wednesday 2 December 20:00 Cairo.
describe('the new time a waiting claim holds (002:T247)', () => {
  const OTHER_STUDENT = '0199d0a0-0000-7000-8000-0000000000a9';
  const redo = (overrides: Partial<HeldRedoTime> = {}): HeldRedoTime => ({
    sessionId: OTHER_SESSION,
    claimedAt: SETTLED,
    requested: {
      makeupTimeId: WEDNESDAY,
      localDate: '2026-12-02',
      startTimeLocal: '20:00:00',
      timezone: CAIRO,
    },
    studentUserId: OTHER_STUDENT,
    teacherUserId: TEACHER,
    ...overrides,
  });
  const stateAt = async (now: Date) => {
    const reading = await occurrences().readingIn(
      tx,
      subject,
      { from: SETTLED, to: new Date('2026-12-03T00:00:00Z') },
      now,
    );
    return reading.occurrences[0];
  };

  beforeEach(() => {
    settings.first_session_lead_hours = 12;
    settings.assessment_not_held_answer_hours = 48;
    claimed = new Map([[OTHER_SESSION, at('2026-11-30T15:00:00Z', 45)]]);
  });

  it('is taken to the teacher’s other students until 12 hours before it, free from then', async () => {
    redos = [redo()];
    expect((await stateAt(SETTLED))?.state).toBe('taken');
    expect((await stateAt(new Date('2026-12-02T05:59:59.999Z')))?.state).toBe('taken');
    expect((await stateAt(new Date('2026-12-02T06:00:00Z')))?.state).toBe('free');
  });

  it('is free from the claim’s 48 hours when they end first', async () => {
    redos = [redo({ claimedAt: new Date('2026-11-29T10:00:00Z') })];
    expect((await stateAt(new Date('2026-12-01T09:59:59Z')))?.state).toBe('taken');
    expect((await stateAt(new Date('2026-12-01T10:00:00Z')))?.state).toBe('free');
  });

  it('is busy to the claim’s student, with another teacher or this one', async () => {
    redos = [redo({ studentUserId: STUDENT, teacherUserId: OTHER_TEACHER })];
    expect(await stateAt(SETTLED)).toMatchObject({ state: 'busy', withOtherTeacher: true });
    redos = [redo({ studentUserId: STUDENT })];
    expect(await stateAt(SETTLED)).toMatchObject({ state: 'busy', withOtherTeacher: false });
  });

  it('is free once the claim’s session is no longer one an agreement could cancel', async () => {
    redos = [redo()];
    claimed = new Map();
    expect((await stateAt(SETTLED))?.state).toBe('free');
  });
});

// 004:T091 of specs/004-sessions (SRS DEC-111's fallback behind its switch; R6, R7 (a)): with
// `makeup_end_placement_enabled` off and no free occurrence within the horizon, the reading carries
// the nearest free occurrence past it, alone, read over one more horizon; the placement is then the
// make-up times, and with none free at all there is none (no proposal). On, nothing past is read.
describe('the placement at the package’s end behind its switch (004:T091)', () => {
  /** Every occurrence within the horizon (to Tue 12/15 16:50Z) busy with another teacher. */
  const busyToHorizon = () => {
    held = [at('2026-12-01T00:00:00Z', 60 * 24 * 14)];
  };

  it('off, none free within the horizon: the nearest free one past it is shown, alone, and placed on', async () => {
    settings.makeup_end_placement_enabled = 0;
    busyToHorizon();
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(shown(reading)).toEqual([
      ['wed', '2026-12-02', 'busy'],
      ['sat', '2026-12-05', 'busy'],
      ['wed', '2026-12-09', 'busy'],
      ['sat', '2026-12-12', 'busy'],
      ['wed', '2026-12-16', 'free'],
    ]);
    expect(placementOf(reading)).toEqual({ placement: 'makeup_times' });
    expect(nearestFree(reading)?.startsAt.toISOString()).toBe('2026-12-16T18:00:00.000Z');
  });

  it('on, none free within the horizon: nothing past it is read, the proposal as today', async () => {
    busyToHorizon();
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(shown(reading).map(([, , state]) => state)).toEqual(['busy', 'busy', 'busy', 'busy']);
    expect(placementOf(reading)).toEqual({
      placement: 'proposal',
      fallbackReason: 'no_free_occurrence',
    });
  });

  // B4 (a) (the owner's fourth round, 2026-12-14): how far past the horizon is a setting.
  it('off, reads past the horizon only makeup_past_horizon_days: one day finds nothing by Wed 12/16', async () => {
    settings.makeup_end_placement_enabled = 0;
    settings.makeup_past_horizon_days = 1;
    busyToHorizon();
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(nearestFree(reading)).toBeUndefined();
    expect(placementOf(reading)).toEqual({ placement: 'none' });
    settings.makeup_past_horizon_days = 2;
    const wider = await occurrences().readingOf(tx, subject, SETTLED);
    expect(nearestFree(wider)?.localDate).toBe('2026-12-16');
  });

  it('off, one free within the horizon: nothing past it is read', async () => {
    settings.makeup_end_placement_enabled = 0;
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(shown(reading)).toHaveLength(4);
    expect(placementOf(reading)).toEqual({ placement: 'makeup_times' });
  });

  it('off, fewer kept times than the minimum: placed on the free one, never the proposal', async () => {
    settings.makeup_end_placement_enabled = 0;
    kept = [wednesday];
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(placementOf(reading)).toEqual({ placement: 'makeup_times' });
    // One free within the horizon: nothing past it is read.
    expect(shown(reading)).toEqual([
      ['wed', '2026-12-02', 'free'],
      ['wed', '2026-12-09', 'free'],
    ]);
  });

  it('off, none free even past the horizon: no placement at all', async () => {
    settings.makeup_end_placement_enabled = 0;
    held = [at('2026-12-01T00:00:00Z', 60 * 24 * 30)];
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(nearestFree(reading)).toBeUndefined();
    expect(placementOf(reading)).toEqual({ placement: 'none' });
  });

  it('off, a postponed assessment: its own window only, nothing past it', async () => {
    settings.makeup_end_placement_enabled = 0;
    postponedAt = new Date('2026-11-30T16:00:00Z');
    programmeState = 'awaiting_offer';
    held = [at('2026-12-01T00:00:00Z', 60 * 24 * 14)];
    const reading = await occurrences().readingOf(tx, subject, SETTLED);
    expect(reading.occurrences.every(({ state }) => state !== 'free')).toBe(true);
  });
});
