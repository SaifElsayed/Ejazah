// 006:T025 of specs/006-programme (B-FA; SRS DEC-115; FR-737; the owner's change to lane f's Q-f4,
// 2026-12-01; the conflict check's §2.5): the `end-free-offers` sweep, every minute, registered by
// `worker.ts` through `scheduleSweeps` under its name, run with no payload; each run is booking's
// end-date step (`free-offers.service.ts`' `createFreeOfferEnds`), whose rules, audit row and double
// run are its own spec's; over the real tables, `tests/db-integrity/free-offers.spec.ts`. Written
// before the job, and run red first against a stub.
import { describe, expect, it } from 'vitest';

import type { FreeOfferEnds } from '../modules/booking/index.js';
import { END_FREE_OFFERS, endFreeOffers, EVERY_MINUTE } from './end-free-offers.js';
import { scheduleSweeps } from './queue.js';

function recorded(): { readonly calls: string[]; readonly ends: FreeOfferEnds } {
  const calls: string[] = [];
  return {
    calls,
    ends: {
      endDue: async () => {
        calls.push('endDue');
        return 0;
      },
    },
  };
}

describe('end-free-offers: the sweep (FR-737)', () => {
  it('is a sweep under its name, every minute, run with no payload', () => {
    const job = endFreeOffers({ ends: recorded().ends });
    expect(END_FREE_OFFERS).toBe('end-free-offers');
    expect(job.name).toBe('end-free-offers');
    expect(EVERY_MINUTE).toBe('* * * * *');
    expect(job.schedule).toBe('* * * * *');
  });

  it('is registered through upsertJobScheduler under its name, as every sweep is', async () => {
    const registered: unknown[] = [];
    await scheduleSweeps(
      {
        upsertJobScheduler: async (id, repeat, template) => {
          registered.push({
            id,
            pattern: repeat.pattern,
            name: template.name,
            data: template.data,
          });
        },
      },
      [endFreeOffers({ ends: recorded().ends })],
    );
    expect(registered).toEqual([
      { id: 'end-free-offers', pattern: '* * * * *', name: 'end-free-offers', data: {} },
    ]);
  });

  it('runs the end-date step once per run', async () => {
    const { calls, ends } = recorded();
    const job = endFreeOffers({ ends });
    await job.handle({});
    await job.handle({});
    expect(calls).toEqual(['endDue', 'endDue']);
  });
});
