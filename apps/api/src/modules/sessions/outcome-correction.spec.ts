// T024 of specs/004-sessions/tasks.md (spec FR-439; research R-323 GAP-3; contracts/admin-surface.md,
// `sessions.monitor.get`'s `correctable`) — whether an administrator's correction of an outcome
// nobody disputed would be admitted now, the one function T059's `sessions.review.revise` answers:
// a settled `done` or no-show outcome, its dispute window open (the scheduled end plus
// `dispute_window_hours`, open until that instant), no remedy, never disputed. Each condition apart.
import { describe, expect, it } from 'vitest';

import { correctionRefusal, isCorrectable } from './outcome-correction.js';

const END = new Date('2026-11-08T10:00:00Z');
const WINDOW = { disputeWindowHours: 72 };
const OPEN = new Date('2026-11-09T10:00:00Z');
const CLOSES = new Date('2026-11-11T10:00:00Z');
/** 003:T131 (rule d: «a remedy» before it): a make-up that started before OPEN. */
const STARTED = new Date('2026-11-09T09:00:00Z');
const correctable = {
  status: 'done' as const,
  scheduledEndAt: END,
  makeupStartsAt: null,
  everDisputed: false,
};

// 004:T113 (SRS DEC-196): an outcome an administrator settled late, after a breakdown or by a correction.
describe('correctionRefusal: for 24 hours after an administrator settled it (004:T113)', () => {
  const settledAt = new Date('2026-11-12T12:00:00Z');
  const hours = { ...WINDOW, rulingRevisionHours: 24 };
  const settled = { ...correctable, enrollmentRunning: true, shareReleased: false };
  const inside = { ...hours, now: new Date('2026-11-13T11:59:59.999Z') };

  it('is corrected until then, and final from it', () => {
    expect(isCorrectable({ ...settled, ruledAt: settledAt }, inside)).toBe(true);
    const closed = { ...hours, now: new Date('2026-11-13T12:00:00Z') };
    expect(correctionRefusal({ ...settled, ruledAt: settledAt }, closed)).toEqual({
      code: 'RULING_FINAL',
      cause: 'window_closed',
    });
  });

  it('one no administrator settled keeps the dispute window', () => {
    expect(isCorrectable({ ...settled, ruledAt: null }, inside)).toBe(false);
    expect(isCorrectable({ ...settled, ruledAt: null }, { ...hours, now: OPEN })).toBe(true);
  });

  it('a later dispute’s ruling is still revised as a ruling', () => {
    expect(
      correctionRefusal({ ...settled, ruledAt: settledAt, everDisputed: true }, inside),
    ).toEqual({
      code: 'CONFLICT',
      cause: 'ruled',
    });
  });
});

describe('isCorrectable (FR-439)', () => {
  it.each(['done', 'student_no_show', 'teacher_no_show', 'both_no_show'] as const)(
    'admits a %s outcome inside its window, with no remedy, never disputed',
    (status) => {
      expect(isCorrectable({ ...correctable, status }, { ...WINDOW, now: OPEN })).toBe(true);
    },
  );

  it.each([
    'scheduled',
    'disputed',
    'under_threshold',
    'provider_outage',
    'cancelled_by_agreement',
    'cancelled_by_admin',
  ] as const)('refuses a %s session', (status) => {
    expect(isCorrectable({ ...correctable, status }, { ...WINDOW, now: OPEN })).toBe(false);
  });

  it('is open until the instant the dispute window closes, and closed from it', () => {
    expect(
      isCorrectable(correctable, { ...WINDOW, now: new Date('2026-11-11T09:59:59.999Z') }),
    ).toBe(true);
    expect(isCorrectable(correctable, { ...WINDOW, now: CLOSES })).toBe(false);
  });

  it('refuses a session whose make-up has started (003:T131, Q-8d)', () => {
    expect(
      isCorrectable({ ...correctable, makeupStartsAt: STARTED }, { ...WINDOW, now: OPEN }),
    ).toBe(false);
  });

  it('refuses a session ever disputed, its dispute resolved included', () => {
    expect(isCorrectable({ ...correctable, everDisputed: true }, { ...WINDOW, now: OPEN })).toBe(
      false,
    );
  });
});

// T059 (B39's conflict check, F2): the refusal the correction answers, by the one function
// `isCorrectable` reads, in the note's order: `not_settled`, `SESSION_UNDER_REVIEW`,
// `DISPUTE_OPEN`, `RULING_FINAL` (`window_closed`, then `makeup_started`), then `ruled`.
describe('correctionRefusal (T059, F2)', () => {
  const at = { ...WINDOW, now: OPEN };

  it.each([
    ['scheduled', { code: 'CONFLICT', cause: 'not_settled' }],
    ['cancelled_by_agreement', { code: 'CONFLICT', cause: 'not_settled' }],
    ['cancelled_by_admin', { code: 'CONFLICT', cause: 'not_settled' }],
    ['under_threshold', { code: 'SESSION_UNDER_REVIEW' }],
    ['provider_outage', { code: 'SESSION_UNDER_REVIEW' }],
    ['disputed', { code: 'DISPUTE_OPEN' }],
  ] as const)('refuses a %s session %o, whatever else holds', (status, refusal) => {
    expect(
      correctionRefusal(
        { status, scheduledEndAt: END, makeupStartsAt: STARTED, everDisputed: true },
        { ...WINDOW, now: CLOSES },
      ),
    ).toEqual(refusal);
  });

  it('refuses RULING_FINAL window_closed before makeup_started, and both before ruled', () => {
    const closed = { ...WINDOW, now: CLOSES };
    expect(
      correctionRefusal({ ...correctable, makeupStartsAt: STARTED, everDisputed: true }, closed),
    ).toEqual({ code: 'RULING_FINAL', cause: 'window_closed' });
    expect(
      correctionRefusal({ ...correctable, makeupStartsAt: STARTED, everDisputed: true }, at),
    ).toEqual({
      code: 'RULING_FINAL',
      cause: 'makeup_started',
    });
    expect(correctionRefusal({ ...correctable, everDisputed: true }, at)).toEqual({
      code: 'CONFLICT',
      cause: 'ruled',
    });
  });

  it('answers null where isCorrectable admits, and a refusal wherever it does not', () => {
    const cases = [
      { ...correctable },
      { ...correctable, status: 'under_threshold' as const },
      { ...correctable, makeupStartsAt: STARTED },
      { ...correctable, everDisputed: true },
    ];
    for (const session of cases) {
      for (const now of [OPEN, CLOSES]) {
        const when = { ...WINDOW, now };
        expect(correctionRefusal(session, when) === null).toBe(isCorrectable(session, when));
      }
    }
  });
});

// 003:T131 of specs/003-booking (SRS DEC-111, FR-439's note; the owner's Q-8d (a) of 2026-11-29): a
// correction is admitted until the sooner of the window's end and the make-up's own start.
describe('isCorrectable: until the make-up starts (003:T131, Q-8d)', () => {
  const MONDAY_END = new Date('2026-11-30T16:45:00Z');
  const monday = { ...correctable, status: 'teacher_no_show' as const, scheduledEndAt: MONDAY_END };

  it('with the make-up Wed 20:00, until Wed 20:00; with it Fri, until Thu 18:45', () => {
    const wednesday = { ...monday, makeupStartsAt: new Date('2026-12-02T18:00:00Z') };
    const friday = { ...monday, makeupStartsAt: new Date('2026-12-04T18:00:00Z') };
    const at = (iso: string) => ({ ...WINDOW, now: new Date(iso) });
    expect(isCorrectable(wednesday, at('2026-12-02T17:59:59.999Z'))).toBe(true);
    expect(correctionRefusal(wednesday, at('2026-12-02T18:00:00Z'))).toEqual({
      code: 'RULING_FINAL',
      cause: 'makeup_started',
    });
    expect(isCorrectable(friday, at('2026-12-03T16:44:59.999Z'))).toBe(true);
    expect(correctionRefusal(friday, at('2026-12-03T16:45:00Z'))).toEqual({
      code: 'RULING_FINAL',
      cause: 'window_closed',
    });
  });
});
