// 006:T008 of specs/006-programme (FR-706a; R-505; Q-3 (a) amended) — session 1's outcome chain:
// delivered at session 1's or its delivered make-up's scheduled end; waiting while a make-up is
// pending or to be offered; ended, with no make-up pending, at the last session's scheduled end. The
// read over the real tables is `tests/db-integrity/programme-windows.spec.ts`'.
import { describe, expect, it } from 'vitest';

import {
  type ChainSession,
  assessmentOutcomeOf,
  newTimeBookedAfterPostponement,
  teacherAbsentTwice,
} from './assessment-outcome.js';

const MONDAY_END = new Date('2026-11-23T16:00:00Z');
const THURSDAY_END = new Date('2026-11-26T16:00:00Z');
const SATURDAY_END = new Date('2026-11-28T16:00:00Z');

function session(
  sequenceNumber: number,
  status: ChainSession['status'],
  endsAt: Date,
  change: Partial<ChainSession> = {},
): ChainSession {
  return {
    id: `0199d0a0-0000-7000-8000-0000000009${String(sequenceNumber).padStart(2, '0')}`,
    sequenceNumber,
    status,
    endsAt,
    makeupForSessionId: null,
    remedyStatus: null,
    ...change,
  };
}

const first = (status: ChainSession['status'], change: Partial<ChainSession> = {}) =>
  session(1, status, MONDAY_END, change);
const makeupOf = (
  of: ChainSession,
  sequenceNumber: number,
  status: ChainSession['status'],
  endsAt: Date,
) => session(sequenceNumber, status, endsAt, { makeupForSessionId: of.id });

describe('session 1’s outcome chain (006:T008, R-505, Q-3 (a) amended)', () => {
  it('is delivered at session 1’s scheduled end when it is done or the student’s no-show', () => {
    for (const status of ['done', 'student_no_show'] as const) {
      expect(assessmentOutcomeOf([first(status)])).toStrictEqual({
        kind: 'delivered',
        endsAt: MONDAY_END,
      });
    }
  });

  it('waits while session 1 is scheduled, and while there is no session 1', () => {
    expect(assessmentOutcomeOf([first('scheduled')])).toStrictEqual({ kind: 'waiting' });
    expect(assessmentOutcomeOf([])).toStrictEqual({ kind: 'waiting' });
  });

  it('follows the make-up: re-resolved a teacher’s no-show, the make-up delivered Thursday (the owner’s example)', () => {
    const one = first('teacher_no_show', { remedyStatus: 'booked' });
    expect(assessmentOutcomeOf([one, makeupOf(one, 2, 'done', THURSDAY_END)])).toStrictEqual({
      kind: 'delivered',
      endsAt: THURSDAY_END,
    });
  });

  it('waits while the make-up is scheduled, its remedy open, or its remedy not yet offered', () => {
    const one = first('teacher_no_show', { remedyStatus: 'booked' });
    expect(assessmentOutcomeOf([one, makeupOf(one, 2, 'scheduled', THURSDAY_END)])).toStrictEqual({
      kind: 'waiting',
    });
    for (const remedyStatus of [
      'awaiting_choice',
      'proposed',
      'counter_proposed',
      'frozen',
    ] as const) {
      expect(assessmentOutcomeOf([first('teacher_no_show', { remedyStatus })])).toStrictEqual({
        kind: 'waiting',
      });
    }
    for (const status of [
      'teacher_no_show',
      'both_no_show',
      'cancelled_by_agreement',
      'postponed',
    ] as const) {
      expect(assessmentOutcomeOf([first(status)])).toStrictEqual({ kind: 'waiting' });
    }
  });

  // 003:T131 (SRS DEC-111, Q-8a): the teacher's dispute withdrew the make-up, its remedy held until
  // the ruling: the chain waits on the original's remedy, never on the withdrawn make-up.
  it('waits on a held remedy, its withdrawn make-up giving nothing (003:T131)', () => {
    const one = first('disputed', { remedyStatus: 'held' });
    expect(
      assessmentOutcomeOf([one, makeupOf(one, 2, 'makeup_withdrawn', THURSDAY_END)]),
    ).toStrictEqual({ kind: 'waiting' });
    expect(assessmentOutcomeOf([first('teacher_no_show', { remedyStatus: 'held' })])).toStrictEqual(
      {
        kind: 'waiting',
      },
    );
  });

  it('follows a chain of make-ups to the last, a make-up’s own no-show made up again', () => {
    const one = first('both_no_show', { remedyStatus: 'booked' });
    const two = makeupOf(one, 2, 'teacher_no_show', THURSDAY_END);
    const twoBooked = { ...two, remedyStatus: 'booked' as const };
    expect(
      assessmentOutcomeOf([
        one,
        twoBooked,
        makeupOf(twoBooked, 3, 'student_no_show', SATURDAY_END),
      ]),
    ).toStrictEqual({ kind: 'delivered', endsAt: SATURDAY_END });
  });

  it('ends with no make-up pending: a remedy lapsed or handed to a refund case, at its scheduled end (N-2)', () => {
    for (const remedyStatus of ['lapsed', 'refund_case'] as const) {
      expect(assessmentOutcomeOf([first('teacher_no_show', { remedyStatus })])).toStrictEqual({
        kind: 'ended',
        endsAt: MONDAY_END,
      });
    }
    const one = first('teacher_no_show', { remedyStatus: 'booked' });
    expect(
      assessmentOutcomeOf(
        [one, makeupOf(one, 2, 'both_no_show', THURSDAY_END)].map((row) =>
          row.sequenceNumber === 2 ? { ...row, remedyStatus: 'lapsed' as const } : row,
        ),
      ),
    ).toStrictEqual({ kind: 'ended', endsAt: THURSDAY_END });
  });

  it('ends at its scheduled end while unsettled: a dispute, a review or an outage (R-505)', () => {
    for (const status of ['disputed', 'under_threshold', 'provider_outage'] as const) {
      expect(assessmentOutcomeOf([first(status)])).toStrictEqual({
        kind: 'ended',
        endsAt: MONDAY_END,
      });
    }
  });

  it('ends at its scheduled end when cancelled by an administrator with no remedy', () => {
    expect(assessmentOutcomeOf([first('cancelled_by_admin')])).toStrictEqual({
      kind: 'ended',
      endsAt: MONDAY_END,
    });
  });

  it('reads no other session than session 1 and its make-ups', () => {
    const later = session(2, 'done', SATURDAY_END);
    expect(assessmentOutcomeOf([first('scheduled'), later])).toStrictEqual({ kind: 'waiting' });
  });
});

// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-756, FR-758; the owner's Q-11 (a) and Q-13
// (a) of 2026-12-01). Written before the walk changed, run red first.
describe('the assessment’s «did not happen» claim and second absences (006:T029)', () => {
  // 006:T029 amended (B-FA lane k, rule d; SRS DEC-118's note of 2026-12-01, the owner's «موافق على
  // كله»; FR-756's note): a claim on a `done` session (the room recorded both parties) holds nothing,
  // so the offer's 24 h and the release run; on `student_no_show` it holds as before. Red first.
  it('reads a claim on a done session as if none waited: delivered (the offer’s 24 h run)', () => {
    const done = first('done');
    expect(
      assessmentOutcomeOf([done], { claimWaiting: true, claimSessionId: done.id }),
    ).toStrictEqual({ kind: 'delivered', endsAt: MONDAY_END });
    expect(assessmentOutcomeOf([done], { claimWaiting: false })).toStrictEqual({
      kind: 'delivered',
      endsAt: MONDAY_END,
    });
  });

  it('waits while a claim on a student_no_show session waits (the offer’s 24 h and the release wait)', () => {
    const absent = first('student_no_show');
    expect(
      assessmentOutcomeOf([absent], { claimWaiting: true, claimSessionId: absent.id }),
    ).toStrictEqual({ kind: 'waiting' });
  });

  it('reads a claim on a done make-up as if none waited, the chain delivered at the make-up’s end', () => {
    const one = first('teacher_no_show', { remedyStatus: 'booked' });
    const makeup = makeupOf(one, 2, 'done', THURSDAY_END);
    expect(
      assessmentOutcomeOf([one, makeup], { claimWaiting: true, claimSessionId: makeup.id }),
    ).toStrictEqual({ kind: 'delivered', endsAt: THURSDAY_END });
  });

  it('reads both absent a second time as the student’s absence: delivered at the make-up’s end (Q-11 (a))', () => {
    const one = first('both_no_show');
    expect(
      assessmentOutcomeOf([one, makeupOf(one, 2, 'both_no_show', THURSDAY_END)]),
    ).toStrictEqual({ kind: 'delivered', endsAt: THURSDAY_END });
  });

  it('still waits on both absent the first time: a new time, once', () => {
    expect(assessmentOutcomeOf([first('both_no_show')])).toStrictEqual({ kind: 'waiting' });
  });

  it('tells the teacher absent twice: at the assessment and at its make-up (FR-758)', () => {
    const one = first('teacher_no_show');
    expect(teacherAbsentTwice([one, makeupOf(one, 2, 'teacher_no_show', THURSDAY_END)])).toBe(true);
    expect(teacherAbsentTwice([one])).toBe(false);
    expect(teacherAbsentTwice([one, makeupOf(one, 2, 'done', THURSDAY_END)])).toBe(false);
    const both = first('both_no_show');
    expect(teacherAbsentTwice([both, makeupOf(both, 2, 'teacher_no_show', SATURDAY_END)])).toBe(
      false,
    );
  });
});

// 006:T029 (Q-s8): whether a new time is booked after a postponement of the assessment: a make-up of
// a postponed session along the chain (a withdrawn one gives nothing). Written before the read, red
// first.
describe('a new time booked after the assessment’s postponement (006:T029, Q-s8)', () => {
  it('is booked once a make-up of the postponed session is on the chain', () => {
    const one = first('postponed');
    expect(newTimeBookedAfterPostponement([one])).toBe(false);
    expect(newTimeBookedAfterPostponement([one, makeupOf(one, 2, 'scheduled', THURSDAY_END)])).toBe(
      true,
    );
  });

  it('is not booked by a make-up of a session that was not postponed, nor a withdrawn one', () => {
    const absent = first('teacher_no_show');
    expect(
      newTimeBookedAfterPostponement([absent, makeupOf(absent, 2, 'scheduled', THURSDAY_END)]),
    ).toBe(false);
    const one = first('postponed');
    expect(
      newTimeBookedAfterPostponement([one, makeupOf(one, 2, 'makeup_withdrawn', THURSDAY_END)]),
    ).toBe(false);
  });
});
