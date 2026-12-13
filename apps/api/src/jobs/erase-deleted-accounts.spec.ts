// R1 T206 (SRS DEC-136; FR-AUTH-14, FR-AUTH-15 as amended; ADR 0015 as amended) — the
// `erase-deleted-accounts` sweep: a sweep under its name, daily at 04:55 (03:30, 03:40, 04:10, 04:25
// and 04:40 are other daily jobs'), run with no payload; each run is identity's deletion sweep
// (`modules/identity/deletion.sweep.ts`), whose rules and double run are its own spec's; over the
// real tables, `modules/identity/deletion-grace.spec.ts`. Written before the job, and run red first
// against a stub. ⚠️ Automatic and final.
import { describe, expect, it } from 'vitest';

import type { DeletionSweep } from '../modules/identity/index.js';
import {
  DAILY_AT_04_55,
  DELETED_ACCOUNTS_PAGE_SIZE,
  ERASE_DELETED_ACCOUNTS,
  eraseDeletedAccounts,
} from './erase-deleted-accounts.js';
import { scheduleSweeps } from './queue.js';

function recorded(): { readonly calls: string[]; readonly sweep: DeletionSweep } {
  const calls: string[] = [];
  return {
    calls,
    sweep: {
      run: async () => {
        calls.push('run');
        return { erased: [], refused: [], failed: [] };
      },
    },
  };
}

describe('erase-deleted-accounts: the sweep (R1 T206, DEC-136)', () => {
  it('is a sweep under its name, daily at 04:55, run with no payload, reading in pages', () => {
    const job = eraseDeletedAccounts({ sweep: recorded().sweep });
    expect(job.name).toBe(ERASE_DELETED_ACCOUNTS);
    expect(ERASE_DELETED_ACCOUNTS).toBe('erase-deleted-accounts');
    expect(DAILY_AT_04_55).toBe('55 4 * * *');
    expect(job.schedule).toBe('55 4 * * *');
    expect(DELETED_ACCOUNTS_PAGE_SIZE).toBeGreaterThan(0);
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
      [eraseDeletedAccounts({ sweep: recorded().sweep })],
    );
    expect(registered).toEqual([
      {
        id: 'erase-deleted-accounts',
        pattern: '55 4 * * *',
        name: 'erase-deleted-accounts',
        data: {},
      },
    ]);
  });

  it('runs the sweep once per run', async () => {
    const { calls, sweep } = recorded();
    const job = eraseDeletedAccounts({ sweep });
    await job.handle({});
    await job.handle({});
    expect(calls).toEqual(['run', 'run']);
  });
});
