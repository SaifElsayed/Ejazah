// 004:T090 of specs/004-sessions/tasks.md (SRS DEC-132, FR-CANCEL-1 as amended; spec.md FR-456 and
// FR-515) — the move request's pure rules at their exact instants (Saif's full rigour): the notice
// (12 hours: 12 h before the session admitted, 11 h 59 min refused); the window its times are read
// in (from the moment the time is picked to the make-up horizon, as a make-up's: the lead plus
// `makeup_time_horizon_days`); an earlier time at least `move_request_earliest_lead_hours` after the
// picking (23 h refused, 24 h admitted) and not before the end of the enrollment's previous session; a
// later one bounded by the window only; and the rolling week a party's requests are counted over
// (R4 (a)). 004:T114 (SRS DEC-197): the time to answer (6 hours) taken on top of the notice at the
// sending, by an earlier new time too, and a lapse without an answer left out of the week. Written before the rules (a stub's run first, each case red on its own).
import { describe, expect, it } from 'vitest';

import {
  movable,
  moveWindowOf,
  nextRequestAt,
  sendableAt,
  sendingLeadHours,
  type WeekRequest,
  weekOpensAt,
} from './move-request.js';

/** The session: Thursday 2026-12-17, 17:00 in Cairo (+02:00). */
const SESSION = new Date('2026-12-17T15:00:00.000Z');
/** When the request is sent: Monday 2026-12-14, 10:00 UTC. */
const SENT = new Date('2026-12-14T10:00:00.000Z');

describe('sendableAt (the notice, 12 hours, and the 6 to answer; T114)', () => {
  const hours = { noticeHours: 12, answerHours: 6 };

  it('admits a request 18 hours before the session', () => {
    expect(sendableAt(SESSION, new Date('2026-12-16T21:00:00.000Z'), hours)).toBe(true);
  });

  it('refuses one a millisecond later, and one 12 hours before', () => {
    expect(sendableAt(SESSION, new Date('2026-12-16T21:00:00.001Z'), hours)).toBe(false);
    expect(sendableAt(SESSION, new Date('2026-12-17T03:00:00.000Z'), hours)).toBe(false);
  });

  it('with no time to answer, admits until the notice itself', () => {
    const none = { ...hours, answerHours: 0 };
    expect(sendableAt(SESSION, new Date('2026-12-17T03:00:00.000Z'), none)).toBe(true);
    expect(sendableAt(SESSION, new Date('2026-12-17T03:00:00.001Z'), none)).toBe(false);
  });
});

describe('sendingLeadHours (an earlier new time on the sending, T114)', () => {
  it.each([
    [24, 12, 6, 24],
    [12, 12, 6, 18],
    [18, 12, 6, 18],
    [12, 12, 0, 12],
  ] as const)(
    'a lead of %i with a notice of %i and %i to answer is %i',
    (earliestLeadHours, noticeHours, answerHours, lead) => {
      expect(sendingLeadHours({ earliestLeadHours, noticeHours, answerHours })).toBe(lead);
    },
  );
});

describe('nextRequestAt (the week, a lapse without an answer left out; T114)', () => {
  const sent = (createdAt: string, overrides: Partial<WeekRequest> = {}): WeekRequest => ({
    status: 'declined',
    createdAt: new Date(createdAt),
    lapsesAt: new Date('2026-12-20T10:00:00.000Z'),
    ...overrides,
  });

  it('is null under the count, and seven days after the counted request at it', () => {
    expect(nextRequestAt([], SENT, 1)).toBeNull();
    const one = sent('2026-12-10T09:00:00.000Z');
    expect(nextRequestAt([one], SENT, 2)).toBeNull();
    expect(nextRequestAt([one], SENT, 1)).toEqual(new Date('2026-12-17T09:00:00.000Z'));
  });

  it('at two a week, waits for the older of the two to leave', () => {
    const two = [sent('2026-12-12T09:00:00.000Z'), sent('2026-12-10T09:00:00.000Z')];
    expect(nextRequestAt(two, SENT, 2)).toEqual(new Date('2026-12-17T09:00:00.000Z'));
  });

  it('counts an accepted, a declined, a withdrawn and a standing one, never an unanswered lapse', () => {
    const at = '2026-12-10T09:00:00.000Z';
    for (const status of ['accepted', 'declined', 'withdrawn', 'pending'] as const) {
      expect(nextRequestAt([sent(at, { status })], SENT, 1)).not.toBeNull();
    }
    expect(nextRequestAt([sent(at, { status: 'expired' })], SENT, 1)).toBeNull();
    // Lapsed, the sweep not yet over it.
    expect(nextRequestAt([sent(at, { status: 'pending', lapsesAt: SENT })], SENT, 1)).toBeNull();
  });
});

describe('moveWindowOf (as a make-up horizon)', () => {
  it('runs from the picking to the lead plus the horizon after it', () => {
    expect(moveWindowOf(SENT, { makeupLeadHours: 24, horizonDays: 14 })).toEqual({
      from: SENT,
      to: new Date('2026-12-29T10:00:00.000Z'),
    });
  });
});

describe('movable (earlier and later new times)', () => {
  const bounds = {
    pickedAt: SENT,
    sessionStartsAt: SESSION,
    previousEndsAt: null,
    earliestLeadHours: 24,
  };

  it('refuses an earlier time 23 hours after the request', () => {
    expect(movable(new Date('2026-12-15T09:00:00.000Z'), bounds)).toBe(false);
  });

  it('admits an earlier time 24 hours after the request', () => {
    expect(movable(new Date('2026-12-15T10:00:00.000Z'), bounds)).toBe(true);
  });

  it("refuses an earlier time before the end of the enrollment's previous session", () => {
    const previous = { ...bounds, previousEndsAt: new Date('2026-12-16T15:45:00.000Z') };
    expect(movable(new Date('2026-12-16T15:00:00.000Z'), previous)).toBe(false);
    expect(movable(new Date('2026-12-16T15:45:00.000Z'), previous)).toBe(true);
  });

  it('admits a later time with no lead of its own', () => {
    const near = { ...bounds, sessionStartsAt: new Date('2026-12-14T23:00:00.000Z') };
    expect(movable(new Date('2026-12-15T06:00:00.000Z'), near)).toBe(true);
  });
});

describe('weekOpensAt (a rolling 7 days, R4 (a))', () => {
  it('is seven days before the instant', () => {
    expect(weekOpensAt(SENT)).toEqual(new Date('2026-12-07T10:00:00.000Z'));
  });
});
