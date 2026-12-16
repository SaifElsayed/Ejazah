// 006:T055 (FR-809; ADR 0031 D8): the `fetch-exchange-rates` sweep, every hour at :15, run with no
// payload; what a run does is pricing's fetch, proved over the real table by
// `tests/db-integrity/exchange-rates.spec.ts`.
import { describe, expect, it } from 'vitest';

import { FETCH_EXCHANGE_RATES, fetchExchangeRates } from './fetch-exchange-rates.js';
import { scheduleSweeps } from './queue.js';

describe('fetch-exchange-rates: the sweep (006:T055)', () => {
  it('is registered under its name, every hour at :15, and runs the fetch once a run', async () => {
    let runs = 0;
    const job = fetchExchangeRates({
      fetch: {
        run: async () => {
          runs += 1;
        },
      },
    });
    const registered: unknown[] = [];
    await scheduleSweeps(
      {
        upsertJobScheduler: async (id, repeat, template) => {
          registered.push({ id, pattern: repeat.pattern, data: template.data });
        },
      },
      [job],
    );
    expect(FETCH_EXCHANGE_RATES).toBe('fetch-exchange-rates');
    expect(registered).toEqual([{ id: 'fetch-exchange-rates', pattern: '15 * * * *', data: {} }]);
    await job.handle({});
    expect(runs).toBe(1);
  });
});
