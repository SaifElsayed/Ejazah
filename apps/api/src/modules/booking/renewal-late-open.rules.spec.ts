// 006:T028 amended (B-FA lane r2; FR-754's note of 2026-12-01; the owner's Q-8 (b) modified and round
// 4 (a); his «موافق» on seeing the outcome before pressing): the late turn-on's one rule, used by
// `programme.get`'s `renewalLateOpen` and by `programme.setRenewal` alike. Within
// `renewal_late_open_days` (7) of the enrollment's end and with its weekly time free it can open;
// past the days `late_open_passed` (whatever the time); else `time_taken`. `until` is the end + the
// days, by `packages/time`. Red first against a stub that answers `can_open` with the end as `until`.
import { addDays, addSeconds } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import { renewalLateOpenOf } from './renewal-late-open.rules.js';

/** Monday 30 November 2026, 18:00 in Cairo (16:00Z): the enrollment's `completed` event. */
const ENDED = new Date('2026-11-30T16:00:00Z');
const DAYS = 7;
const UNTIL = new Date(addDays(ENDED, DAYS));
const free = async () => false;
const taken = async () => true;

describe('renewalLateOpenOf (FR-754)', () => {
  it('can open on day 7, to the end + 7 days exactly', async () => {
    expect(
      await renewalLateOpenOf({ endedAt: ENDED, at: UNTIL, lateDays: DAYS, timeTaken: free }),
    ).toStrictEqual({ state: 'can_open', endedAt: ENDED, until: UNTIL });
  });

  it('is late_open_passed on day 8, a second past the end + 7 days', async () => {
    const at = new Date(addSeconds(UNTIL, 1));
    expect(
      await renewalLateOpenOf({ endedAt: ENDED, at, lateDays: DAYS, timeTaken: free }),
    ).toStrictEqual({ state: 'late_open_passed', endedAt: ENDED, until: UNTIL });
    expect(
      (
        await renewalLateOpenOf({
          endedAt: ENDED,
          at: new Date(addDays(ENDED, DAYS + 1)),
          lateDays: DAYS,
          timeTaken: free,
        })
      ).state,
    ).toBe('late_open_passed');
  });

  it('is time_taken within the days while the weekly time is taken', async () => {
    const at = new Date(addDays(ENDED, 2));
    expect(
      await renewalLateOpenOf({ endedAt: ENDED, at, lateDays: DAYS, timeTaken: taken }),
    ).toStrictEqual({ state: 'time_taken', endedAt: ENDED, until: UNTIL });
  });

  it('answers the days passed before the time, and never reads the time once they have', async () => {
    let read = 0;
    const at = new Date(addDays(ENDED, DAYS + 1));
    const answer = await renewalLateOpenOf({
      endedAt: ENDED,
      at,
      lateDays: DAYS,
      timeTaken: async () => {
        read += 1;
        return true;
      },
    });
    expect(answer.state).toBe('late_open_passed');
    expect(read).toBe(0);
  });
});
