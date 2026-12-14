// 004:T090 of specs/004-sessions/tasks.md (SRS DEC-132, FR-CANCEL-4 as amended; spec.md FR-458 as
// amended, FR-515) — the move request's lapse, its one pure function, at its boundaries: a pending
// request lapses `move_request_notice_hours` before the earlier of the session's time and the
// requested time, so with a later new time it is the session's, with an earlier one the new time's,
// and with none yet (the teacher's request) the session's. Written before the function (a stub's run
// first, each case red on its own).
import { describe, expect, it } from 'vitest';

import { moveRequestLapsesAt } from './move-request-deadline.js';

/** The session: Thursday 2026-12-17, 17:00 in Cairo (+02:00). */
const SESSION = new Date('2026-12-17T15:00:00.000Z');

describe('moveRequestLapsesAt (FR-458 as amended)', () => {
  it('with a later new time is the notice before the session', () => {
    expect(moveRequestLapsesAt(SESSION, new Date('2026-12-19T15:00:00.000Z'), 12)).toEqual(
      new Date('2026-12-17T03:00:00.000Z'),
    );
  });

  it('with an earlier new time is the notice before the new time', () => {
    expect(moveRequestLapsesAt(SESSION, new Date('2026-12-16T09:00:00.000Z'), 12)).toEqual(
      new Date('2026-12-15T21:00:00.000Z'),
    );
  });

  it("with no new time yet (the teacher's request) is the notice before the session", () => {
    expect(moveRequestLapsesAt(SESSION, null, 12)).toEqual(new Date('2026-12-17T03:00:00.000Z'));
  });

  it('reads the notice it is handed, the setting the caller read', () => {
    expect(moveRequestLapsesAt(SESSION, null, 6)).toEqual(new Date('2026-12-17T09:00:00.000Z'));
  });
});
