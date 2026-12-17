// 006:T028 amended (B-FA lane r2; FR-754's note of 2026-12-01; the owner's Q-8 (b) modified and round
// 4 (a); his «موافق» on seeing the outcome before pressing): the late turn-on's one rule, used by
// `programme.get`'s `renewalLateOpen` and by `programme.setRenewal` alike. Within
// `renewal_late_open_days` (7) of the enrollment's end and with its weekly time free it can open;
// past the days `late_open_passed` (whatever the time); else `time_taken`. `until` is the end + the
// days, by `packages/time`. Red first against a stub that answers `can_open` with the end as `until`.
import { addDays, addSeconds } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import {
  lastRegularSessionOf,
  monthEndOf,
  type MonthRenewal,
  renewalLateOpenOf,
  weeklyTimeReleaseOf,
} from './renewal-late-open.rules.js';

/** Monday 30 November 2026, 18:00 in Cairo (16:00Z): the enrollment's `completed` event. */
const ENDED = new Date('2026-11-30T16:00:00Z');
const DAYS = 7;
const UNTIL = new Date(addDays(ENDED, DAYS));
const free = async () => false;
const taken = async () => true;
const none = async () => null;

describe('renewalLateOpenOf (FR-754)', () => {
  it('can open on day 7, to the end + 7 days exactly', async () => {
    expect(
      await renewalLateOpenOf({
        endedAt: ENDED,
        at: UNTIL,
        lateDays: DAYS,
        refusal: none,
        timeTaken: free,
      }),
    ).toStrictEqual({ state: 'can_open', endedAt: ENDED, until: UNTIL });
  });

  it('is late_open_passed on day 8, a second past the end + 7 days', async () => {
    const at = new Date(addSeconds(UNTIL, 1));
    expect(
      await renewalLateOpenOf({
        endedAt: ENDED,
        at,
        lateDays: DAYS,
        refusal: none,
        timeTaken: free,
      }),
    ).toStrictEqual({ state: 'late_open_passed', endedAt: ENDED, until: UNTIL });
    expect(
      (
        await renewalLateOpenOf({
          endedAt: ENDED,
          at: new Date(addDays(ENDED, DAYS + 1)),
          lateDays: DAYS,
          refusal: none,
          timeTaken: free,
        })
      ).state,
    ).toBe('late_open_passed');
  });

  it('is time_taken within the days while the weekly time is taken', async () => {
    const at = new Date(addDays(ENDED, 2));
    expect(
      await renewalLateOpenOf({
        endedAt: ENDED,
        at,
        lateDays: DAYS,
        refusal: none,
        timeTaken: taken,
      }),
    ).toStrictEqual({ state: 'time_taken', endedAt: ENDED, until: UNTIL });
  });

  it('answers the days passed before the time, and never reads the time once they have', async () => {
    let read = 0;
    const at = new Date(addDays(ENDED, DAYS + 1));
    const answer = await renewalLateOpenOf({
      endedAt: ENDED,
      at,
      lateDays: DAYS,
      refusal: none,
      timeTaken: async () => {
        read += 1;
        return true;
      },
    });
    expect(answer.state).toBe('late_open_passed');
    expect(read).toBe(0);
  });
});

// PR #165 r1, the owner's «موافق ب» (2026-12-02; his rule «يبان مقفول من الأول، مش يضغط ويترفض»): the
// late turn-on reads Follow-up 1's checks too, within the days and before the weekly time, so the
// teacher sees each before a press and `programme.setRenewal` refuses it under its locks.
describe('renewalLateOpenOf: Follow-up 1’s three states (the owner’s «موافق ب»)', () => {
  const at = new Date(addDays(ENDED, 2));

  // PR #165 r1, the review session (2026-12-02): `party_suspended` is answered on the wire as
  // `renewal_unavailable`, which names no party; the internal cause rides beside it for the log.
  for (const [refusal, state] of [
    ['package_inactive', 'package_inactive'],
    ['payee_unverified', 'payee_unverified'],
    ['party_suspended', 'renewal_unavailable'],
    // 003:T144: no party's gender is told.
    ['gender_mismatch', 'renewal_unavailable'],
  ] as const) {
    it(`is ${state} within the days (the check's ${refusal}), before the weekly time is read`, async () => {
      let timeRead = 0;
      const answer = await renewalLateOpenOf({
        endedAt: ENDED,
        at,
        lateDays: DAYS,
        refusal: async () => refusal,
        timeTaken: async () => {
          timeRead += 1;
          return true;
        },
      });
      expect(answer).toStrictEqual({ state, endedAt: ENDED, until: UNTIL, cause: refusal });
      expect(timeRead).toBe(0);
    });
  }

  it('answers the days passed first, and reads no check once they have', async () => {
    let read = 0;
    const answer = await renewalLateOpenOf({
      endedAt: ENDED,
      at: new Date(addDays(ENDED, DAYS + 1)),
      lateDays: DAYS,
      refusal: async () => {
        read += 1;
        return 'party_suspended';
      },
      timeTaken: taken,
    });
    expect(answer.state).toBe('late_open_passed');
    expect(read).toBe(0);
  });

  it('can open only with no refusal and the time free', async () => {
    expect(
      (
        await renewalLateOpenOf({
          endedAt: ENDED,
          at,
          lateDays: DAYS,
          refusal: async () => null,
          timeTaken: free,
        })
      ).state,
    ).toBe('can_open');
  });
});

// 006:T047 (R4 lane B; SRS DEC-133; FR-754 as amended, FR-802): the month's end, the one instant the
// renewal opens at, the late turn-on and the release count from, and the next month's section reads:
// the scheduled end of the last regular session, never a make-up's, and the session's own time when
// it was moved (004:T090 leaves the original row, and writes the moved one as its make-up).
describe('006:T047 the month’s end: its last regular session’s scheduled end', () => {
  const session = (
    sequenceNumber: number,
    endsAt: string,
    over: { readonly isMakeup?: boolean; readonly programmeMonth?: number | null } = {},
  ) => ({
    sequenceNumber,
    endsAt: new Date(endsAt),
    isMakeup: false,
    programmeMonth: 1 as number | null,
    ...over,
  });
  const FOURTH = '2026-11-26T16:45:00Z';
  const month = [
    session(1, '2026-10-29T16:45:00Z', { programmeMonth: null }),
    session(2, '2026-11-05T16:45:00Z'),
    session(3, '2026-11-12T16:45:00Z'),
    session(5, FOURTH),
    session(4, '2026-11-19T16:45:00Z'),
  ];

  it('is the latest regular session’s end, whatever the order read', () => {
    expect(monthEndOf(month)).toEqual(new Date(FOURTH));
    expect(lastRegularSessionOf(month)?.sequenceNumber).toBe(5);
  });

  it('a make-up after it never moves it', () => {
    const makeup = session(6, '2026-12-03T16:45:00Z', { isMakeup: true });
    expect(monthEndOf([...month, makeup])).toEqual(new Date(FOURTH));
  });

  it('a moved last session: its own time stands, not the time it moved to, later or earlier', () => {
    for (const movedTo of ['2026-12-01T16:45:00Z', '2026-11-25T16:45:00Z']) {
      const moved = session(6, movedTo, { isMakeup: true });
      expect(monthEndOf([...month, moved])).toEqual(new Date(FOURTH));
    }
  });

  it('a restored enrollment’s added weeks count, though they carry no month', () => {
    const added = session(6, '2026-12-10T16:45:00Z', { programmeMonth: null });
    expect(monthEndOf([...month, added])).toEqual(new Date('2026-12-10T16:45:00Z'));
  });

  it('the assessment alone, or no session, ends no month', () => {
    expect(monthEndOf([session(1, FOURTH, { programmeMonth: null })])).toBeNull();
    expect(monthEndOf([])).toBeNull();
  });

  it('a renewal’s first session, with a month, is a regular one', () => {
    expect(monthEndOf([session(1, FOURTH)])).toEqual(new Date(FOURTH));
  });
});

// 006:T047 (14) (SRS FR-BOOK-10 as amended 2026-12-12): when an ended month gives its weekly time
// back, whatever make-ups it still has.
describe('006:T047 the weekly time’s release after the month’s end', () => {
  const LAST_OPENING = new Date(addDays(ENDED, DAYS));
  /** One and two milliseconds after it: `addDays` counts whole seconds. */
  const JUST_AFTER = new Date('2026-12-07T16:00:00.001Z');
  const LATER_STILL = new Date('2026-12-07T16:00:00.002Z');
  const release = (
    renewal: MonthRenewal,
    over: Partial<Parameters<typeof weeklyTimeReleaseOf>[0]> = {},
  ) =>
    weeklyTimeReleaseOf({
      endedAt: ENDED,
      at: JUST_AFTER,
      // Monday 30 November 2026 and a week, the buffer 0.
      today: '2026-12-07',
      releasedOn: '2026-12-07',
      lateDays: DAYS,
      renewal,
      ...over,
    });

  it('not renewed: at the end + 7 days the renewal may still open; a millisecond later it is released', () => {
    expect(release('none', { at: LAST_OPENING })).toEqual({ due: false, reason: 'may_still_open' });
    expect(release('none')).toEqual({ due: true, cause: 'not_renewed' });
  });

  it('a buffer of one week: not before FR-BOOK-10’s date, though the 7 days have passed', () => {
    const buffered = { releasedOn: '2026-12-14' } as const;
    expect(release('none', { ...buffered, today: '2026-12-13' })).toEqual({
      due: false,
      reason: 'before_date',
    });
    expect(release('none', { ...buffered, today: '2026-12-14' }).due).toBe(true);
  });

  it('a renewal that lapsed unpaid: on FR-BOOK-10’s date, the late-open days read no more', () => {
    const at = new Date(addDays(ENDED, 6));
    expect(release('lapsed', { at, today: '2026-12-06' })).toEqual({
      due: false,
      reason: 'before_date',
    });
    expect(release('lapsed', { at, today: '2026-12-07' })).toEqual({
      due: true,
      cause: 'renewal_lapsed',
    });
  });

  it('never while a renewal is open, whatever the date', () => {
    expect(release('open', { today: '2027-01-04' })).toEqual({
      due: false,
      reason: 'renewal_open',
    });
  });

  it('a paid renewal that carries every time: nothing to release; one that dropped a time: at once', () => {
    expect(release('carries_all', { today: '2027-01-04' })).toEqual({
      due: false,
      reason: 'renewed',
    });
    expect(
      release('dropped_a_time', { at: new Date(addDays(ENDED, 1)), today: '2026-12-01' }),
    ).toEqual({ due: true, cause: 'time_not_carried' });
  });

  it('no release before the month’s end, nor with none', () => {
    for (const endedAt of [null, LATER_STILL]) {
      expect(release('none', { endedAt })).toEqual({ due: false, reason: 'month_not_ended' });
    }
  });
});
