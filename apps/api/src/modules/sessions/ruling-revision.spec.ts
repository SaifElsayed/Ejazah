// T059 of specs/004-sessions/tasks.md (SRS FR-DISPUTE-7; FR-472; research R-308, «A ruling's
// revision») — whether a session dispute's ruling may be revised now, the one rule `disputes.revise`
// and `disputes.get`'s `revisable` read: refused `SESSION_UNDER_REVIEW` (an outage reclassified the
// session), `DISPUTE_OPEN` (this dispute or another of the session open), `RULING_FINAL`
// (`window_closed`, open until the scheduled end plus `dispute_window_hours` and closed from it,
// then `makeup_started`), `RULING_SUPERSEDED` (a later dispute of the session resolved), in that
// order; admitted otherwise.
import { describe, expect, it } from 'vitest';

import { type RevisableRuling, revisionRefusal } from './ruling-revision.js';

const END = new Date('2026-11-08T10:00:00Z');
const OPEN = { disputeWindowHours: 72, now: new Date('2026-11-09T10:00:00Z') };
/** 003:T131 (rule d: «a remedy exists» before it): a make-up that started before OPEN. */
const STARTED = new Date('2026-11-09T09:00:00Z');
const CLOSED = { disputeWindowHours: 72, now: new Date('2026-11-11T10:00:00Z') };
const FIRST = { id: '0199d0a0-0000-7000-8000-0000000000d1', status: 'resolved' as const };
const LATER = { id: '0199d0a0-0000-7000-8000-0000000000d2', status: 'resolved' as const };
const ruling: RevisableRuling = {
  dispute: FIRST,
  disputes: [FIRST],
  status: 'teacher_no_show',
  scheduledEndAt: END,
  makeupStartsAt: null,
};

describe('revisionRefusal (FR-472)', () => {
  it.each(['done', 'student_no_show', 'teacher_no_show', 'both_no_show'])(
    'admits a %s ruling inside its window, with no remedy, the session’s last ruling',
    (status) => {
      expect(revisionRefusal({ ...ruling, status }, OPEN)).toBeNull();
    },
  );

  it('admits a revised ruling again (the earlier revision changed the outcome only)', () => {
    expect(revisionRefusal({ ...ruling, status: 'done' }, OPEN)).toBeNull();
  });

  it.each(['under_threshold', 'provider_outage'])(
    'refuses a session reclassified %s SESSION_UNDER_REVIEW, before anything else',
    (status) => {
      expect(
        revisionRefusal(
          { ...ruling, status, makeupStartsAt: STARTED, disputes: [FIRST, LATER] },
          CLOSED,
        ),
      ).toEqual({ code: 'SESSION_UNDER_REVIEW' });
    },
  );

  it('refuses DISPUTE_OPEN while this dispute is open, or another of the session, even past the window', () => {
    const open = { ...FIRST, status: 'open' as const };
    expect(
      revisionRefusal({ ...ruling, dispute: open, disputes: [open], status: 'disputed' }, CLOSED),
    ).toEqual({ code: 'DISPUTE_OPEN' });
    const second = { ...LATER, status: 'open' as const };
    expect(
      revisionRefusal({ ...ruling, disputes: [FIRST, second], status: 'disputed' }, OPEN),
    ).toEqual({ code: 'DISPUTE_OPEN' });
  });

  it('refuses RULING_FINAL window_closed from the window’s close, before makeup_started, and both before a later ruling (003:T131)', () => {
    const atClose = { disputeWindowHours: 72, now: new Date('2026-11-11T10:00:00Z') };
    const justBefore = { disputeWindowHours: 72, now: new Date('2026-11-11T09:59:59.999Z') };
    expect(revisionRefusal(ruling, justBefore)).toBeNull();
    expect(
      revisionRefusal({ ...ruling, makeupStartsAt: STARTED, disputes: [FIRST, LATER] }, atClose),
    ).toEqual({ code: 'RULING_FINAL', cause: 'window_closed' });
    expect(
      revisionRefusal({ ...ruling, makeupStartsAt: STARTED, disputes: [FIRST, LATER] }, OPEN),
    ).toEqual({ code: 'RULING_FINAL', cause: 'makeup_started' });
  });

  it('refuses RULING_SUPERSEDED when a later dispute of the session was resolved, and admits the later one', () => {
    expect(revisionRefusal({ ...ruling, disputes: [FIRST, LATER] }, OPEN)).toEqual({
      code: 'RULING_SUPERSEDED',
    });
    expect(
      revisionRefusal({ ...ruling, dispute: LATER, disputes: [FIRST, LATER] }, OPEN),
    ).toBeNull();
  });
});

// 003:T131 of specs/003-booking (SRS DEC-111, FR-DISPUTE-7 as amended; the owner's Q-8d (a) of
// 2026-11-29): admitted until the sooner of the window's end and the make-up session's own
// scheduled_start_at, never counted from the remedy's offer. The task line's example: a session Mon
// 11/30 18:00–18:45 Cairo (16:45Z), its window to Thu 12/3 18:45 (16:45Z).
describe('revisionRefusal: until the make-up starts (003:T131, Q-8d)', () => {
  const MONDAY_END = new Date('2026-11-30T16:45:00Z');
  const at = (iso: string) => ({ disputeWindowHours: 72, now: new Date(iso) });
  const monday = { ...ruling, scheduledEndAt: MONDAY_END };

  it('with the make-up Wed 20:00, is revisable until Wed 20:00 and final from it, makeup_started', () => {
    const wednesday = { ...monday, makeupStartsAt: new Date('2026-12-02T18:00:00Z') };
    expect(revisionRefusal(wednesday, at('2026-12-02T17:59:59.999Z'))).toBeNull();
    expect(revisionRefusal(wednesday, at('2026-12-02T18:00:00Z'))).toEqual({
      code: 'RULING_FINAL',
      cause: 'makeup_started',
    });
  });

  it('with the make-up Fri 20:00, is revisable until Thu 18:45 and final from it, window_closed', () => {
    const friday = { ...monday, makeupStartsAt: new Date('2026-12-04T18:00:00Z') };
    expect(revisionRefusal(friday, at('2026-12-03T16:44:59.999Z'))).toBeNull();
    expect(revisionRefusal(friday, at('2026-12-03T16:45:00Z'))).toEqual({
      code: 'RULING_FINAL',
      cause: 'window_closed',
    });
  });

  it('admits a revision with a remedy offered and no make-up booked, inside the window', () => {
    expect(revisionRefusal(monday, at('2026-12-01T10:00:00Z'))).toBeNull();
  });
});

// 004:T113 (SRS DEC-196; the review of every case, A-C4): the session ends Monday 16:45Z, its window
// closes Thursday 16:45Z; the objection came on Thursday and is ruled on Friday 10:00Z.
describe('revisionRefusal: for 24 hours after the ruling (004:T113)', () => {
  const MONDAY_END = new Date('2026-11-30T16:45:00Z');
  const RULED = new Date('2026-12-04T10:00:00Z');
  const hours = { disputeWindowHours: 72, rulingRevisionHours: 24 };
  const at = (iso: string) => ({ ...hours, now: new Date(iso) });
  const ruled = (resolvedAt: Date): RevisableRuling => ({
    ...ruling,
    dispute: { ...FIRST, resolvedAt },
    scheduledEndAt: MONDAY_END,
    enrollmentRunning: true,
    shareReleased: false,
  });
  const late = ruled(RULED);
  const final = (cause: string) => ({ code: 'RULING_FINAL', cause });

  it('a ruling given after the dispute window is revisable until 24 hours after it, and final from it', () => {
    expect(revisionRefusal(late, at('2026-12-04T10:01:00Z'))).toBeNull();
    expect(revisionRefusal(late, at('2026-12-05T09:59:59.999Z'))).toBeNull();
    expect(revisionRefusal(late, at('2026-12-05T10:00:00Z'))).toEqual(final('window_closed'));
  });

  it('an early ruling keeps the dispute window, the later of the two', () => {
    const early = ruled(new Date('2026-12-01T10:00:00Z'));
    expect(revisionRefusal(early, at('2026-12-03T16:44:59.999Z'))).toBeNull();
    expect(revisionRefusal(early, at('2026-12-03T16:45:00Z'))).toEqual(final('window_closed'));
  });

  it('with the setting at 0, the dispute window alone', () => {
    const off = { ...at('2026-12-04T10:01:00Z'), rulingRevisionHours: 0 };
    expect(revisionRefusal(late, off)).toEqual(final('window_closed'));
  });

  it('is never revisable from the make-up’s start', () => {
    const made = { ...late, makeupStartsAt: new Date('2026-12-04T18:00:00Z') };
    expect(revisionRefusal(made, at('2026-12-04T17:59:59.999Z'))).toBeNull();
    expect(revisionRefusal(made, at('2026-12-04T18:00:00Z'))).toEqual(final('makeup_started'));
  });

  it('past the dispute window, not once the enrollment runs no longer nor its share was released', () => {
    const now = at('2026-12-04T10:01:00Z');
    expect(revisionRefusal({ ...late, enrollmentRunning: false }, now)).toEqual(
      final('enrollment_ended'),
    );
    expect(revisionRefusal({ ...late, shareReleased: true }, now)).toEqual(final('share_released'));
  });

  it('inside the dispute window neither is asked: a ruling that ended its enrollment is revised', () => {
    const early = { ...ruled(new Date('2026-12-01T10:00:00Z')), enrollmentRunning: false };
    expect(
      revisionRefusal({ ...early, shareReleased: true }, at('2026-12-02T10:00:00Z')),
    ).toBeNull();
  });

  it('keeps the dispute window alone where either is not known', () => {
    const { enrollmentRunning: _running, ...unknown } = late;
    expect(revisionRefusal(unknown, at('2026-12-04T10:01:00Z'))).toEqual(final('window_closed'));
  });
});
