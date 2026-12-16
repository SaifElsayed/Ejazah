// 006:T065: a discount's form and the terms the server takes of it. A replacement opens on the terms
// it replaces: a start only while it is to come, an end while it is to come, in the form's zone.
import type { DiscountItem } from '@ijazah/contracts/admin';
import { describe, expect, it } from 'vitest';

import { additionOf, draftOfDiscount, NEW_DISCOUNT, termsOf } from './discount-form';

const ZONE = 'Africa/Cairo';
const NOW = new Date('2026-12-16T10:00:00.000Z');
const item: DiscountItem = {
  discountId: '0193a6f0-0000-7000-8000-0000000000d1',
  countryCode: 'EG',
  percent: 50,
  bearer: 'teacher_and_platform',
  startsAt: '2026-12-20T22:30:00.000Z',
  endsAt: '2027-01-10T08:00:00.000Z',
  enabled: true,
  inForce: false,
  explanation: { ar: 'خصم', en: 'Discount' },
  limits: null,
  priced: { assessments: 0, packages: 0 },
  cost_piasters: 0,
  createdBy: null,
  createdAt: '2026-12-01T08:00:00.000Z',
  closedBy: null,
  closedAt: null,
};

describe('a discount’s form (T065)', () => {
  it('opens a replacement on the terms, the dates to come as local time, and sends them back whole', () => {
    expect(termsOf(draftOfDiscount(item, ZONE, NOW), ZONE)).toEqual({
      bearer: 'teacher_and_platform',
      percent: 50,
      timezone: ZONE,
      enabled: true,
      start: { localDate: '2026-12-21', localTime: '00:30' },
      end: { localDate: '2027-01-10', localTime: '10:00' },
      explanation: { ar: 'خصم', en: 'Discount' },
    });
  });

  it('drops a start that is past, so the new one starts when it is confirmed', () => {
    const started = { ...item, startsAt: '2026-12-01T08:00:00.000Z' };
    const terms = termsOf(draftOfDiscount(started, ZONE, NOW), ZONE);
    expect(terms?.end).toEqual({ localDate: '2027-01-10', localTime: '10:00' });
    expect(terms).not.toHaveProperty('start');
  });

  it('is no terms while an explanation, a limit or a date asked for is missing', () => {
    const draft = { ...NEW_DISCOUNT, percent: '10' };
    expect(termsOf(draft, ZONE)).toBeDefined();
    const missing = [
      { percent: '0' },
      { ends: true, endDay: '31/02/2027', endTime: '10:00' },
      { explained: true, explanationAr: 'نص' },
      { explained: true, explanationAr: 'نص', explanationEn: 'x'.repeat(301) },
      { bearer: 'platform', maxSubscriptions: '20' },
    ] as const;
    for (const part of missing) expect(termsOf({ ...draft, ...part }, ZONE)).toBeUndefined();
  });

  it('takes an addition in whole piasters, above zero and within the contract’s most', () => {
    const addition = (maxAddition: string) => additionOf({ ...NEW_DISCOUNT, maxAddition });
    expect(addition('7000')).toBe(700_000);
    expect(addition('0.5')).toBe(50);
    expect(addition('0')).toBeUndefined();
    expect(addition('1.234')).toBeUndefined();
    expect(addition('10000000')).toBe(1_000_000_000);
    expect(addition('10000001')).toBeUndefined();
  });
});
