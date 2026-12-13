// R1 T205 as amended (the owner's Q1 (a) of 2026-12-13; SRS FR-AUTH-11, DEC-143): the job that runs
// identity's Terms notice sweep, hourly at minute 20, registered as every sweep is; what a run mails
// is terms-notice.sweep.spec.ts's and terms-notice.repository.spec.ts's.
import { describe, expect, it } from 'vitest';

import { TERMS_NOTICE_SCHEDULE, type TermsNoticeSweep } from '../modules/identity/index.js';
import { MAIL_TERMS_NOTICE, mailTermsNotice, TERMS_NOTICE_PAGE_SIZE } from './mail-terms-notice.js';
import { scheduleSweeps } from './queue.js';

function recorded(): { readonly calls: string[]; readonly sweep: TermsNoticeSweep } {
  const calls: string[] = [];
  return {
    calls,
    sweep: {
      run: async () => {
        calls.push('run');
        return { mailed: [], failed: [] };
      },
    },
  };
}

describe('mail-terms-notice: the sweep (R1 T205 as amended)', () => {
  it('is a sweep under its name, hourly at minute 20, run with no payload, reading in pages', () => {
    const job = mailTermsNotice({ sweep: recorded().sweep });
    expect(job.name).toBe('mail-terms-notice');
    expect(MAIL_TERMS_NOTICE).toBe('mail-terms-notice');
    expect(TERMS_NOTICE_SCHEDULE).toBe('20 * * * *');
    expect(job.schedule).toBe('20 * * * *');
    expect(TERMS_NOTICE_PAGE_SIZE).toBeGreaterThan(0);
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
      [mailTermsNotice({ sweep: recorded().sweep })],
    );
    expect(registered).toEqual([
      { id: 'mail-terms-notice', pattern: '20 * * * *', name: 'mail-terms-notice', data: {} },
    ]);
  });

  it('runs the sweep once per delivery', async () => {
    const { calls, sweep } = recorded();
    await mailTermsNotice({ sweep }).handle({});
    expect(calls).toEqual(['run']);
  });
});
