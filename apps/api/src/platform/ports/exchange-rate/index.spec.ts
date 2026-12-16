// 006:T055 (FR-056): the exchange rates port's entry and its stand-in.
import { CURRENCIES, type Currency, rateOfText, rateText } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import { FakeExchangeRateAdapter } from './fake.adapter.js';
import { FrankfurterAdapter } from './frankfurter.adapter.js';
import { createExchangeRatePort } from './index.js';

describe('exchange rate selection (006:T055, FR-056)', () => {
  it('serves the stand-in for `fake` and Frankfurter for `frankfurter`', () => {
    expect(createExchangeRatePort({ EXCHANGE_RATE_PROVIDER: 'fake' })).toBeInstanceOf(
      FakeExchangeRateAdapter,
    );
    expect(createExchangeRatePort({ EXCHANGE_RATE_PROVIDER: 'frankfurter' })).toBeInstanceOf(
      FrankfurterAdapter,
    );
  });
});

describe('the stand-in (006:T055)', () => {
  it('answers every supported currency, or what a spec sets, and fails when told', async () => {
    const all = Object.keys(CURRENCIES) as Currency[];
    const port = new FakeExchangeRateAdapter();
    expect((await port.latest(all)).rates.map(({ currency }) => currency)).toEqual(all);
    port.answerWith({
      rates: [{ currency: 'EGP', rate: rateOfText('61'), date: '2026-12-15' }],
      refused: ['SAR'],
    });
    const set = await port.latest(all);
    expect(set.rates.map(({ rate }) => rateText(rate))).toEqual(['61']);
    expect(set.refused).toEqual(['SAR']);
    port.failNext('latest', new Error('down'));
    await expect(port.latest(all)).rejects.toThrow('down');
  });
});
