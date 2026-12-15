// 006:T055 (FR-809; ADR 0031 D8): how far a rate moved from the one in force.
import { rateOfText } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import { movedPast, movedPercent } from './rate-move.js';

const rate = rateOfText;

describe('a rate’s move (006:T055)', () => {
  it.each([
    ['50', '55', false],
    ['50', '60', false],
    ['50', '60.00000001', true],
    ['50', '61', true],
    ['50', '40', false],
    ['50', '39.99999999', true],
  ])('%s → %s passes 20 %%: %s', (from, to, past) => {
    expect(movedPast(rate(from), rate(to), 20)).toBe(past);
  });

  it.each([
    ['50', '61', 22],
    ['50', '44.8', -10.4],
    ['3', '3.1', 3.3],
    ['50', '50', 0],
    ['50', '49.99', 0],
  ])('%s → %s is %s percent', (from, to, percent) => {
    expect(movedPercent(rate(from), rate(to))).toBe(percent);
  });
});
