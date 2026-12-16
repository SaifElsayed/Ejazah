// 006:T051 (Batch R4; SRS DEC-145; FR-713 as amended): the automatic renewal's consent in two ticks,
// sent beside `saveCard` on `programme.pay` and `programme.renew`. Additive (R-API-9): `saveCard` stays
// required as published and `consents` is optional, so a build that does not know it still parses,
// and the server refuses it by name. Each tick is optional inside, so one tick alone reaches the
// server's own refusal and its log line.
// Red first: `z.object` strips an unknown key, so each case fails until the field exists.
import { describe, expect, it } from 'vitest';

import {
  laterMonthFollows,
  AUTO_RENEW_CONSENT_VERSION,
  AUTO_RENEW_CONSENT_VERSIONS,
  programmePayInput,
  programmePayRefusal,
  programmeRenewInput,
  programmeRenewRefusal,
} from './programme.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-000000003a02';
const KEY = '0199d0a0-0000-7000-8000-000000003a06';
const CONSENTS = {
  autoRenew: { textVersion: '2026-12-13', amount_piasters: 95_000 },
  terms: { termsVersion: '2026-12' },
};
const PAY = {
  enrollmentId: ENROLLMENT,
  plan: 'monthly',
  saveCard: true,
  idempotencyKey: KEY,
} as const;
const RENEW = { enrollmentId: ENROLLMENT, saveCard: true, idempotencyKey: KEY } as const;

describe('the two ticks on programme.pay and programme.renew (006:T051)', () => {
  it('keeps both ticks: the text’s version and its amount, and the Terms’ version', () => {
    expect(programmePayInput.parse({ ...PAY, consents: CONSENTS }).consents).toEqual(CONSENTS);
    expect(programmeRenewInput.parse({ ...RENEW, consents: CONSENTS }).consents).toEqual(CONSENTS);
  });

  it('lets one tick alone through to the server’s refusal', () => {
    const { autoRenew, terms } = CONSENTS;
    expect(programmePayInput.parse({ ...PAY, consents: { autoRenew } }).consents).toEqual({
      autoRenew,
    });
    expect(programmeRenewInput.parse({ ...RENEW, consents: { terms } }).consents).toEqual({
      terms,
    });
  });

  it('an older build that sends only `saveCard` still parses, with no consents', () => {
    expect(programmePayInput.parse(PAY)).toEqual(PAY);
    expect(programmeRenewInput.parse(RENEW)).toEqual(RENEW);
    expect(programmePayInput.safeParse({ ...PAY, saveCard: undefined }).success).toBe(false);
  });

  it.each([
    ['no amount', { autoRenew: { textVersion: '2026-12-13' } }],
    ['an amount of 0', { autoRenew: { textVersion: '2026-12-13', amount_piasters: 0 } }],
    ['a part of a piaster', { autoRenew: { textVersion: '2026-12-13', amount_piasters: 950.5 } }],
    ['an empty version', { terms: { termsVersion: '' } }],
    ['a version above 32 characters', { terms: { termsVersion: 'v'.repeat(33) } }],
    [
      'an amount in no currency sold',
      { autoRenew: { textVersion: '1', amount: { currency: 'XXX', amount_minor: 1 } } },
    ],
  ])('refuses a tick with %s', (_words, consents) => {
    expect(programmePayInput.safeParse({ ...PAY, consents }).success).toBe(false);
    expect(programmeRenewInput.safeParse({ ...RENEW, consents }).success).toBe(false);
  });

  it('006:T061: takes the amount in the student’s currency, with no pounds beside it', () => {
    const amount = { currency: 'SAR' as const, amount_minor: 7_600 };
    const consents = { autoRenew: { textVersion: '2026-12-16', amount } };
    expect(programmePayInput.parse({ ...PAY, consents }).consents).toEqual(consents);
    expect(programmeRenewInput.parse({ ...RENEW, consents }).consents).toEqual(consents);
  });

  it('drops a card’s number or token sent inside a consent: the consent holds neither', () => {
    const card = { pan: '4111111111111111', token: 'tok_1' };
    const sent = {
      ...card,
      autoRenew: { ...CONSENTS.autoRenew, ...card },
      terms: { ...CONSENTS.terms, ...card },
    };
    expect(programmePayInput.parse({ ...PAY, consents: sent }).consents).toEqual(CONSENTS);
  });

  it('names the three refusals on both procedures', () => {
    for (const cause of ['consent_required', 'consent_outdated', 'consent_not_asked']) {
      expect(programmePayRefusal.options).toContain(cause);
      expect(programmeRenewRefusal.options).toContain(cause);
    }
  });

  // The one rule of the server and the phone: a card is saved for the months after this payment.
  it('a later month follows every month but the last, and none a programme of one month', () => {
    expect(laterMonthFollows(1, 10)).toBe(true);
    expect(laterMonthFollows(9, 10)).toBe(true);
    expect(laterMonthFollows(10, 10)).toBe(false);
    expect(laterMonthFollows(11, 10)).toBe(false);
    expect(laterMonthFollows(1, 1)).toBe(false);
  });

  it('the text in force is one of the published versions', () => {
    // 006:T061 (FR-811): the currency's name; the text of before named pounds alone.
    expect(AUTO_RENEW_CONSENT_VERSION).toBe('2026-12-16');
    expect(AUTO_RENEW_CONSENT_VERSIONS).toEqual([AUTO_RENEW_CONSENT_VERSION]);
  });
});
