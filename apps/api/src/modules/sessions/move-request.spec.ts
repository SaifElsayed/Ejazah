// 004:T090 of specs/004-sessions/tasks.md (SRS DEC-132, FR-CANCEL-1 as amended; spec.md FR-456 and
// FR-515) — the move request's pure rules at their exact instants (Saif's full rigour): the notice
// (12 hours: 12 h before the session admitted, 11 h 59 min refused); the window its times are read
// in (from the moment the time is picked to the make-up horizon, as a make-up's: the lead plus
// `makeup_time_horizon_days`); an earlier time at least `move_request_earliest_lead_hours` after the
// picking (23 h refused, 24 h admitted) and not before the end of the enrollment's previous session; a
// later one bounded by the window only; and the rolling week a party's requests are counted over
// (R4 (a)). Written before the rules (a stub's run first, each case red on its own).
import { describe, expect, it } from 'vitest';

import { movable, moveWindowOf, sendableAt, weekOpensAt } from './move-request.js';

/** The session: Thursday 2026-12-17, 17:00 in Cairo (+02:00). */
const SESSION = new Date('2026-12-17T15:00:00.000Z');
/** When the request is sent: Monday 2026-12-14, 10:00 UTC. */
const SENT = new Date('2026-12-14T10:00:00.000Z');

describe('sendableAt (the notice, 12 hours)', () => {
  it('admits a request 12 hours before the session', () => {
    expect(sendableAt(SESSION, new Date('2026-12-17T03:00:00.000Z'), 12)).toBe(true);
  });

  it('refuses one 11 hours 59 minutes before it', () => {
    expect(sendableAt(SESSION, new Date('2026-12-17T03:01:00.000Z'), 12)).toBe(false);
  });

  it('refuses one a millisecond past the notice', () => {
    expect(sendableAt(SESSION, new Date('2026-12-17T03:00:00.001Z'), 12)).toBe(false);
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
