// 006:T073 (PR #176 r2; ADR 0032): a currency the gateway cannot charge. The sweep asks every minute for
// as long as the month is unpaid, so its line is written once for a programme and a process; a student's
// own payment refused is written each time; and a currency is chargeable in itself or in pounds.
import { describe, expect, it } from 'vitest';

import type { Currency } from '@ijazah/money';

import { chargeableCurrencyOf, isChargeable, requireChargeable } from './chargeable-currency.js';

const ONE = '0199d0a0-0000-7000-8000-000000000001';
const TWO = '0199d0a0-0000-7000-8000-000000000002';

const taking = (...currencies: readonly Currency[]) => ({
  canCharge: (currency: Currency) => currencies.includes(currency),
});

function logged() {
  const lines: unknown[] = [];
  return { lines, log: { info: (line: unknown) => void lines.push(line) } as never };
}
const lineOf = (enrollmentId: string) => ({ enrollmentId, cause: 'currency_not_chargeable' });

describe('006:T073 a currency the gateway cannot charge', () => {
  it('is logged once for a programme and a process, whatever the run', () => {
    const payment = taking();
    const { lines, log } = logged();
    for (const enrollmentId of [ONE, TWO, ONE, ONE, TWO]) {
      expect(isChargeable(payment, 'SAR', enrollmentId, log)).toBe(false);
    }
    expect(lines).toEqual([lineOf(ONE), lineOf(TWO)]);
    // Another process says it again.
    expect(isChargeable(taking(), 'SAR', ONE, log)).toBe(false);
    expect(lines).toHaveLength(3);
  });

  it('refuses a student’s payment each time, each with its line', () => {
    const payment = taking('EGP');
    const { lines, log } = logged();
    for (let time = 0; time < 2; time += 1) {
      expect(() => requireChargeable(payment, 'SAR', ONE, log)).toThrow();
    }
    expect(lines).toEqual([lineOf(ONE), lineOf(ONE)]);
    expect(() => requireChargeable(payment, 'EGP', ONE, log)).not.toThrow();
  });

  it('is chargeable in itself or in pounds, and not with neither', () => {
    expect(chargeableCurrencyOf(taking('SAR'))('SAR')).toBe(true);
    expect(chargeableCurrencyOf(taking('EGP'))('SAR')).toBe(true);
    expect(chargeableCurrencyOf(taking('AED'))('SAR')).toBe(false);
    expect(chargeableCurrencyOf({})('SAR')).toBe(true);
  });
});
