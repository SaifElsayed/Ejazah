// 006:T057 (SRS DEC-153; FR-810, FR-814; ERD §15 rules 115, 118): the discounts' inputs. One the
// platform bears needs both limits, one the teacher shares takes neither; an explanation is written in
// both languages; every act carries a reason.
import { describe, expect, it } from 'vitest';

import { discountsCreateInput, discountsPreviewInput } from './pricing.js';

const SHARED = {
  bearer: 'teacher_and_platform',
  percent: 50,
  timezone: 'Africa/Cairo',
  enabled: true,
} as const;
const PLATFORM = {
  ...SHARED,
  bearer: 'platform',
  maxSubscriptions: 20,
  maxAddition_piasters: 700_000,
} as const;

const accepts = (terms: object, rest: object = {}) =>
  discountsCreateInput.safeParse({ countryCode: 'SD', reason: 'probe', terms, ...rest }).success;

describe('discounts.create’s input', () => {
  it('takes a shared discount with no limit and a platform’s with both', () => {
    expect([accepts(SHARED), accepts(PLATFORM)]).toEqual([true, true]);
  });

  it('refuses the platform’s without either limit, and a limit of zero', () => {
    const { maxSubscriptions, ...noCount } = PLATFORM;
    const { maxAddition_piasters, ...noAddition } = PLATFORM;
    expect([
      accepts(noCount),
      accepts(noAddition),
      accepts({ ...PLATFORM, maxSubscriptions: 0 }),
      accepts({ ...PLATFORM, maxAddition_piasters: 0 }),
      accepts({ ...SHARED, maxSubscriptions }),
      accepts({ ...SHARED, maxAddition_piasters }),
    ]).toEqual([false, false, false, false, false, false]);
  });

  it('takes a percent from 1 to 100, an explanation in both languages, and needs a reason', () => {
    expect([
      accepts({ ...SHARED, percent: 1 }),
      accepts({ ...SHARED, percent: 100 }),
      accepts({ ...SHARED, explanation: { ar: 'بسبب اختلاف العملة', en: 'Currency' } }),
      accepts({ ...SHARED, percent: 0 }),
      accepts({ ...SHARED, percent: 101 }),
      accepts({ ...SHARED, explanation: { ar: 'بسبب اختلاف العملة' } }),
      accepts(SHARED, { reason: ' ' }),
    ]).toEqual([true, true, true, false, false, false, false]);
  });

  it('keeps the largest product a whole exact amount', () => {
    const most = { maxSubscriptions: 100_000, maxAddition_piasters: 1_000_000_000 };
    expect(discountsPreviewInput.safeParse(most).success).toBe(true);
    expect(Number.isSafeInteger(most.maxSubscriptions * most.maxAddition_piasters)).toBe(true);
    expect(discountsPreviewInput.safeParse({ ...most, maxSubscriptions: 100_001 }).success).toBe(
      false,
    );
  });
});
