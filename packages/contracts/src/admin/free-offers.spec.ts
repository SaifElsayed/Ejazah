// 006:T025 (B-FA; SRS DEC-115; FR-735, FR-736; the owner's Q-1 (a), Q-2 (c)): the `freeOffers`
// namespace's inputs. The typed word is checked by the schema (FR-736: «تشغيل» / «إيقاف», nothing
// else); the period is `none` with no days, or a mode with 1 to 365 days (ERD §15 rule 88); the end
// date is optional. Red first, each case on its own assertion.
import { describe, expect, it } from 'vitest';

import { freeOffersEndInput, freeOffersStartInput } from './free-offers.js';

const KEY = 'free-offer-key-0001';
const START = {
  track: 'recitation',
  confirmation: 'تشغيل',
  period: { mode: 'days_from_signup', days: 7 },
  idempotencyKey: KEY,
} as const;

describe('freeOffers.start’s input', () => {
  it('takes the typed word «تشغيل», a period with its days, and an optional end date', () => {
    expect(freeOffersStartInput.safeParse(START).success).toBe(true);
    expect(freeOffersStartInput.safeParse({ ...START, endsOn: '2026-12-20' }).success).toBe(true);
  });

  it('refuses any other word, the turn-off’s included', () => {
    expect(freeOffersStartInput.safeParse({ ...START, confirmation: 'إيقاف' }).success).toBe(false);
    expect(freeOffersStartInput.safeParse({ ...START, confirmation: 'yes' }).success).toBe(false);
  });

  it('takes `none` with no days, and refuses a mode with no days or days out of 1 to 365', () => {
    expect(freeOffersStartInput.safeParse({ ...START, period: { mode: 'none' } }).success).toBe(
      true,
    );
    expect(
      freeOffersStartInput.safeParse({ ...START, period: { mode: 'same_day_for_all' } }).success,
    ).toBe(false);
    expect(
      freeOffersStartInput.safeParse({ ...START, period: { mode: 'same_day_for_all', days: 0 } })
        .success,
    ).toBe(false);
    expect(
      freeOffersStartInput.safeParse({ ...START, period: { mode: 'days_from_signup', days: 366 } })
        .success,
    ).toBe(false);
  });
});

// Q-f6, the owner's follow-up (2026-12-01): the word follows the panel's language; the server takes
// the matching action's word in either language and nothing else.
describe('the typed word in either language (Q-f6)', () => {
  it('takes «turn on» for the turn-on and «turn off» for the turn-off', () => {
    expect(freeOffersStartInput.safeParse({ ...START, confirmation: 'turn on' }).success).toBe(
      true,
    );
    expect(
      freeOffersEndInput.safeParse({
        track: 'recitation',
        confirmation: 'turn off',
        idempotencyKey: KEY,
      }).success,
    ).toBe(true);
  });

  it('refuses the other action’s English word', () => {
    expect(freeOffersStartInput.safeParse({ ...START, confirmation: 'turn off' }).success).toBe(
      false,
    );
    expect(
      freeOffersEndInput.safeParse({
        track: 'recitation',
        confirmation: 'turn on',
        idempotencyKey: KEY,
      }).success,
    ).toBe(false);
  });
});

describe('freeOffers.end’s input', () => {
  it('takes «إيقاف» only', () => {
    const end = { track: 'ijazah_track', confirmation: 'إيقاف', idempotencyKey: KEY };
    expect(freeOffersEndInput.safeParse(end).success).toBe(true);
    expect(freeOffersEndInput.safeParse({ ...end, confirmation: 'تشغيل' }).success).toBe(false);
  });
});
