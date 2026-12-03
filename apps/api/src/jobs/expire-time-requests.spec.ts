// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-125; owner-decisions §C3 24): the
// `expire-time-requests` sweep, every minute, registered by `worker.ts` through `scheduleSweeps` under
// its name, run with no payload; each run is booking's sweep (`time-requests.service.ts`' `sweep`):
// an unanswered request expired at its window's end, a window paused while a party is suspended and
// restarted in full on the restore, a request closed as refused when its enrollment ends or its
// proposed time is deactivated. Its rules and its double run are the service's spec's; over the real
// tables, `tests/db-integrity/time-requests.spec.ts`. Written before the job, run red first.
import { describe, expect, it } from 'vitest';

import type { TimeRequestSweep } from '../modules/booking/index.js';
import {
  EVERY_MINUTE,
  EXPIRE_TIME_REQUESTS,
  expireTimeRequests,
  TIME_REQUEST_PAGE_SIZE,
} from './expire-time-requests.js';
import { scheduleSweeps } from './queue.js';

function recorded(): { readonly calls: string[]; readonly sweep: Pick<TimeRequestSweep, 'sweep'> } {
  const calls: string[] = [];
  return {
    calls,
    sweep: {
      sweep: async (pageSize) => {
        calls.push(`sweep ${pageSize}`);
        return {
          none: 0,
          paused: 0,
          restarted: 0,
          expired: 0,
          closed_enrollment_ended: 0,
          closed_time_inactive: 0,
          // 006:T042 (rule d): the renewal switch's closing.
          closed_renewal_off: 0,
        };
      },
    },
  };
}

describe('expire-time-requests: the sweep (DEC-125)', () => {
  it('is a sweep under its name, every minute, run with no payload', () => {
    const job = expireTimeRequests({ requests: recorded().sweep });
    expect(EXPIRE_TIME_REQUESTS).toBe('expire-time-requests');
    expect(job.name).toBe('expire-time-requests');
    expect(EVERY_MINUTE).toBe('* * * * *');
    expect(job.schedule).toBe('* * * * *');
  });

  it('is registered through upsertJobScheduler under its name, as every sweep is', async () => {
    const registered: unknown[] = [];
    await scheduleSweeps(
      {
        upsertJobScheduler: async (id, repeat, template) => {
          registered.push({ id, pattern: repeat.pattern, name: template.name, data: template.data });
        },
      },
      [expireTimeRequests({ requests: recorded().sweep })],
    );
    expect(registered).toEqual([
      { id: 'expire-time-requests', pattern: '* * * * *', name: 'expire-time-requests', data: {} },
    ]);
  });

  it('runs booking’s sweep once per run, a page of TIME_REQUEST_PAGE_SIZE at a time', async () => {
    const { calls, sweep } = recorded();
    const job = expireTimeRequests({ requests: sweep });
    await job.handle({});
    await job.handle({});
    expect(calls).toEqual([`sweep ${TIME_REQUEST_PAGE_SIZE}`, `sweep ${TIME_REQUEST_PAGE_SIZE}`]);
    expect(TIME_REQUEST_PAGE_SIZE).toBe(100);
  });
});
