// 006:T063 (DEC-151; FR-816): an order's refund read from its columns (`order-refund.ts`).
import { money, piasters } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import { orderMoneyOf, refundOf } from './order-refund.js';

const row = (overrides: Partial<Parameters<typeof orderMoneyOf>[0]> = {}) => ({
  currency: 'SAR',
  chargedMinor: 7_600n,
  instalmentFeeMinor: 120n,
  grossPiasters: 101_333n,
  refundedMinor: 0n,
  refundedPiasters: 0n,
  ...overrides,
});

describe('an order’s refund', () => {
  it('is none while nothing was refunded', () => {
    expect(refundOf(orderMoneyOf(row()), piasters(101_333))).toBeNull();
  });

  it('carries the whole refund in pounds, and the part of the price the share follows', () => {
    const order = orderMoneyOf(row({ refundedMinor: 7_600n }));
    expect(refundOf(order, piasters(101_333))).toEqual({
      refunded: money('SAR', 7_480),
      price: money('SAR', 7_480),
      refunded_piasters: 101_333,
    });
    expect(refundOf(order, null)).toMatchObject({ refunded_piasters: null });
  });

  it('in pounds, a total recorded before both columns moved together is read from either', () => {
    const old = row({ currency: 'EGP', refundedPiasters: 2_000n });
    expect(orderMoneyOf(old).refunded).toEqual(money('EGP', 2_000));
    // In another currency the pounds are no measure of it.
    expect(orderMoneyOf(row({ refundedPiasters: 2_000n })).refunded).toEqual(money('SAR', 0));
  });
});
