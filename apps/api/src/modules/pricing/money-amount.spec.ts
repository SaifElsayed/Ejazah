// 006:T054: the contract's amount and `packages/money`'s `Money` are one shape and one list, so a
// currency added to one and not the other fails here.
import { describe, expect, it } from 'vitest';
import { moneyAmount, PAYMENT_CURRENCIES } from '@ijazah/contracts';
import { CURRENCIES, money } from '@ijazah/money';

describe('moneyAmount (006:T054, FR-807)', () => {
  it('names exactly the currencies packages/money knows', () => {
    expect([...PAYMENT_CURRENCIES].sort()).toEqual(Object.keys(CURRENCIES).sort());
  });

  it('takes an amount of packages/money as it is', () => {
    const amount = money('KWD', 6400);
    expect(moneyAmount.parse(amount)).toEqual(amount);
  });

  it.each([
    ['a fraction', { currency: 'KWD', amount_minor: 6.4 }],
    ['a negative', { currency: 'KWD', amount_minor: -1 }],
    ['an unknown currency', { currency: 'USD', amount_minor: 1 }],
    ['no currency', { amount_minor: 1 }],
  ])('refuses %s', (_, value) => {
    expect(moneyAmount.safeParse(value).success).toBe(false);
  });
});
