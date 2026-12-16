// 006:T056 (FR-805; ADR 0031 D3): what `x-pricing-country` is read as. Anything but one well-formed
// value is none, so a request is never refused for its header.
import { PRICING_COUNTRY_HEADER, PRICING_COUNTRY_REFUSALS } from '@ijazah/contracts';
import { describe, expect, it } from 'vitest';

import { readCountryClaim } from './countries.header.js';
import { COUNTRY_REFUSALS } from './pricing.ports.js';

const read = (value: string | string[] | undefined) =>
  readCountryClaim({ [PRICING_COUNTRY_HEADER]: value });

describe('readCountryClaim (006:T056)', () => {
  it('reads a country and its source', () => {
    expect(PRICING_COUNTRY_HEADER).toBe('x-pricing-country');
    expect(read('SA;play')).toEqual({ code: 'SA', source: 'play' });
    expect(read('KW;test')).toEqual({ code: 'KW', source: 'test' });
  });

  it.each([
    ['no header', undefined],
    ['an empty one', ''],
    ['no source', 'SA'],
    ['another source', 'SA;gps'],
    ['a small code', 'sa;play'],
    ['three letters', 'SAU;play'],
    ['two values joined', 'SA;play, EG;play'],
    ['a list', ['SA;play']],
    ['text around it', ' SA;play '],
  ])('reads none from %s', (_name, value) => {
    expect(read(value)).toBeNull();
  });

  it('names the same causes as the contract', () => {
    expect([...PRICING_COUNTRY_REFUSALS]).toEqual([...COUNTRY_REFUSALS]);
  });
});
