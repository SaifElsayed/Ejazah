// 006:T026 (B-FA; SRS DEC-115; FR-738 to FR-742, FR-745; the conflict check's §2.2; the owner's
// Q-2 (c), Q-3 (a), Q-12 (a)): the free allowance, read in the conflict check's order, and the
// status the booking sheet shows. Worked example: an offer turned on Tuesday 2026-12-01 at 10:00
// Cairo (08:00Z) with 7 days; count 1, N days 1, daily cap 10; the ijazah fee 500 EGP. Each cause
// red first on its own assertion. The locks and the races are `tests/db-integrity/free-booking.spec.ts`'.
import { describe, expect, it } from 'vitest';

import type { FreeOfferRow } from './free-offers.repository.js';
import {
  type FreeAllowanceFacts,
  freeAllowanceOf,
  freeStatusOf,
} from './free-assessment.service.js';

const STARTED = new Date('2026-12-01T08:00:00Z');

function offer(fields: Partial<FreeOfferRow> = {}): FreeOfferRow {
  return {
    id: '0199d0a0-0000-7000-8000-0000000000f1',
    track: 'ijazah_track',
    startedAt: STARTED,
    startedBy: '0199d0a0-0000-7000-8000-00000000ad01',
    endsAt: null,
    endedAt: null,
    endedBy: null,
    endReason: null,
    periodMode: 'same_day_for_all',
    periodDays: 7,
    startedWith: { count: 1, everyDays: 1, dailyCap: 10 },
    ...fields,
  };
}

function facts(fields: Partial<FreeAllowanceFacts> = {}): FreeAllowanceFacts {
  return {
    at: new Date('2026-12-03T08:00:00Z'),
    offer: offer(),
    numbers: { count: 1, everyDays: 1, dailyCap: 10 },
    assessmentPriced: true,
    counted: { count: 0, lastBookedAt: null },
    accountCreatedAt: new Date('2026-11-01T08:00:00Z'),
    bookedToday: 0,
    ...fields,
  };
}

describe('freeAllowanceOf: open (FR-745)', () => {
  it('answers what is left and the period’s end, 7 days after the turn-on (8/12 at 10:00 Cairo)', () => {
    expect(freeAllowanceOf(facts())).toEqual({
      state: 'available',
      remaining: 1,
      until: new Date('2026-12-08T08:00:00Z'),
    });
  });

  it('days_from_signup: a student who signed up 3/12 has until 10/12 (the later of the start and the sign-up)', () => {
    expect(
      freeAllowanceOf(
        facts({
          at: new Date('2026-12-09T08:00:00Z'),
          offer: offer({ periodMode: 'days_from_signup' }),
          accountCreatedAt: new Date('2026-12-03T08:00:00Z'),
        }),
      ),
    ).toEqual({ state: 'available', remaining: 1, until: new Date('2026-12-10T08:00:00Z') });
  });

  it('none: no period; the offer’s end date is the end, the earlier of the two otherwise', () => {
    expect(
      freeAllowanceOf(facts({ offer: offer({ periodMode: 'none', periodDays: null }) })),
    ).toMatchObject({ state: 'available', until: null });
    const endsAt = new Date('2026-12-05T22:00:00Z');
    expect(freeAllowanceOf(facts({ offer: offer({ endsAt }) }))).toMatchObject({
      state: 'available',
      until: endsAt,
    });
  });
});

describe('freeAllowanceOf: closed, in the conflict check’s order (FR-738 to FR-742)', () => {
  it('off: no open offer of the track', () => {
    expect(freeAllowanceOf(facts({ offer: null }))).toEqual({ state: 'off' });
  });

  it('off: the offer’s end date passed', () => {
    expect(
      freeAllowanceOf(facts({ offer: offer({ endsAt: new Date('2026-12-02T22:00:00Z') }) })),
    ).toEqual({ state: 'off' });
  });

  it('used_up: the counted free assessments at the count', () => {
    expect(
      freeAllowanceOf(
        facts({ counted: { count: 1, lastBookedAt: new Date('2026-12-01T09:00:00Z') } }),
      ),
    ).toEqual({ state: 'used_up' });
  });

  it('period_ended: at the period’s end, 7 days after the turn-on', () => {
    expect(freeAllowanceOf(facts({ at: new Date('2026-12-08T08:00:00Z') }))).toEqual({
      state: 'period_ended',
    });
  });

  it('wait: count 2, every 2 days, the last booked 1/12 late at night Cairo: the next day is 3/12', () => {
    expect(
      freeAllowanceOf(
        facts({
          at: new Date('2026-12-02T21:59:00Z'),
          numbers: { count: 2, everyDays: 2, dailyCap: 10 },
          // 23:30 Cairo on 1/12, 21:30Z.
          counted: { count: 1, lastBookedAt: new Date('2026-12-01T21:30:00Z') },
        }),
      ),
    ).toEqual({ state: 'wait', nextDay: '2026-12-03' });
  });

  it('wait ends at the first instant of the next day in Cairo (3/12 00:00 Cairo is 2/12 22:00Z)', () => {
    expect(
      freeAllowanceOf(
        facts({
          at: new Date('2026-12-02T22:00:00Z'),
          numbers: { count: 2, everyDays: 2, dailyCap: 10 },
          counted: { count: 1, lastBookedAt: new Date('2026-12-01T21:30:00Z') },
        }),
      ),
    ).toMatchObject({ state: 'available', remaining: 1 });
  });

  it('cap_today: the track’s free bookings today at the cap; a cap of 0 is no cap', () => {
    expect(freeAllowanceOf(facts({ bookedToday: 10 }))).toEqual({ state: 'cap_today' });
    expect(
      freeAllowanceOf(
        facts({ bookedToday: 500, numbers: { count: 1, everyDays: 1, dailyCap: 0 } }),
      ),
    ).toMatchObject({ state: 'available' });
  });

  it('fee_unset: the track’s fee 0, after every other cause', () => {
    expect(freeAllowanceOf(facts({ assessmentPriced: false }))).toEqual({ state: 'fee_unset' });
  });
});

describe('freeStatusOf: the booking sheet’s line (FR-745)', () => {
  it('shows nothing while the fee is unset, as while no offer is open', () => {
    expect(freeStatusOf({ state: 'fee_unset' })).toEqual({ state: 'off' });
  });

  it('answers available with its end as an instant', () => {
    expect(
      freeStatusOf({ state: 'available', remaining: 1, until: new Date('2026-12-08T08:00:00Z') }),
    ).toEqual({ state: 'available', remaining: 1, until: '2026-12-08T08:00:00.000Z' });
  });
});
