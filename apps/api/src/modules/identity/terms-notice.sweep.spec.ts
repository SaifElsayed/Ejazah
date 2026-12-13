// R1 T205 as amended (the owner's Q1 (a) of 2026-12-13; SRS FR-AUTH-11, DEC-143, §3.14 as amended; the
// reviewer's refinements of 2026-12-13): the notice sweep over a stand-in store. Which accounts are
// due (live, active, not in a deletion's grace, not on the version) is the store's, proved on the
// database in terms-notice.repository.spec.ts; here, what a run does with them: nothing while the
// switch is off; each due account claimed, then mailed once with the day in its own zone; never past
// the daily cap, counting today's earlier mails; a failed send given back and the run going on; the
// lines carry ids, the version and a reason only; run twice, it mails nothing more.
import { describe, expect, it } from 'vitest';

import type { Mail } from '../../platform/ports/email/email.port.js';
import { runOnceAndTwice } from '../../jobs/double-run.js';
import { SEEDED_SETTINGS, settingsOf } from './__fixtures__/identity.js';
import {
  createTermsNoticeSweep,
  type TermsNoticeCandidate,
  type TermsNoticeClaim,
  type TermsNoticeStore,
} from './terms-notice.sweep.js';

const VERSION = '2026-12';
const SETTINGS = {
  ...SEEDED_SETTINGS,
  terms_version: VERSION,
  terms_notice_days: 14,
  terms_notice_mail_enabled: 1,
  terms_notice_mail_daily_cap: 50,
};
const TERMS_URL = 'https://api.ijazah.test/terms';
const CLAIMED_AT = new Date('2026-10-20T08:00:00.000Z');

/** A stand-in table of accounts due, each with the version it was last mailed for. */
class MemoryStore implements TermsNoticeStore {
  readonly mailedVersion = new Map<string, string | null>();
  readonly reads: { after: string | null; take: number }[] = [];
  readonly releases: string[] = [];
  readonly accounts: TermsNoticeCandidate[];
  earlierToday: number;

  constructor(accounts: TermsNoticeCandidate[], earlierToday = 0) {
    this.accounts = accounts;
    this.earlierToday = earlierToday;
    for (const { userId } of accounts) this.mailedVersion.set(userId, null);
  }

  async duePage(version: string, page: { readonly after: string | null; readonly take: number }) {
    this.reads.push({ ...page });
    return this.accounts
      .filter(({ userId }) => this.mailedVersion.get(userId) !== version)
      .filter(({ userId }) => page.after === null || userId > page.after)
      .slice(0, page.take);
  }

  async mailedToday() {
    return this.earlierToday;
  }

  async claim(userId: string, version: string): Promise<TermsNoticeClaim | null> {
    const previous = this.mailedVersion.get(userId) ?? null;
    if (previous === version) return null;
    this.mailedVersion.set(userId, version);
    this.earlierToday += 1;
    return {
      userId,
      version,
      mailedAt: CLAIMED_AT,
      previous: { version: previous, mailedAt: null },
    };
  }

  async release(claim: TermsNoticeClaim) {
    this.releases.push(claim.userId);
    this.mailedVersion.set(claim.userId, claim.previous.version);
    this.earlierToday -= 1;
  }
}

const account = (n: number, timezone = 'Africa/Cairo'): TermsNoticeCandidate => ({
  userId: `0199d0a0-0000-7000-8000-00000000020${n}`,
  email: `person-${n}@ijazah.test`,
  timezone,
});

function world({
  accounts = [account(1), account(2), account(3)],
  settings = {},
  earlierToday = 0,
  failFor = new Set<string>(),
  termsUrl = TERMS_URL as string | null,
  pageSize = 2,
}: {
  readonly accounts?: TermsNoticeCandidate[];
  readonly settings?: Record<string, unknown>;
  readonly earlierToday?: number;
  readonly failFor?: ReadonlySet<string>;
  readonly termsUrl?: string | null;
  readonly pageSize?: number;
} = {}) {
  const store = new MemoryStore(accounts, earlierToday);
  const mails: Mail[] = [];
  const lines: { level: string; entry: unknown }[] = [];
  const reported: Error[] = [];
  const sweep = createTermsNoticeSweep({
    store,
    settings: settingsOf({ ...SETTINGS, ...settings }),
    email: {
      deliver: async (mail) => {
        if (failFor.has(mail.to)) throw new Error('provider refused');
        mails.push(mail);
      },
    },
    log: {
      info: (entry: unknown) => void lines.push({ level: 'info', entry }),
      warn: (entry: unknown) => void lines.push({ level: 'warn', entry }),
      error: (entry: unknown) => void lines.push({ level: 'error', entry }),
    } as never,
    termsUrl: termsUrl ?? undefined,
    pageSize,
    report: (error) => void reported.push(error),
  });
  return { store, mails, lines, reported, sweep };
}

describe('the Terms notice sweep (R1 T205 as amended)', () => {
  it('mails each account due once, in pages, with the day the version takes effect in its zone', async () => {
    const { mails, sweep, store } = world({
      accounts: [account(1), account(2, 'America/Los_Angeles'), account(3)],
    });
    const run = await sweep.run();
    expect(run.mailed).toEqual([account(1).userId, account(2).userId, account(3).userId]);
    expect(mails.map(({ to }) => to)).toEqual([
      'person-1@ijazah.test',
      'person-2@ijazah.test',
      'person-3@ijazah.test',
    ]);
    // The raise (the fixture's 2026-10-18 06:00 UTC) plus 14 days: 2026-11-01 06:00 UTC, which is
    // 2026-11-01 in Cairo and 2026-10-31 in Los Angeles.
    expect(mails[0]?.text).toContain('2026-11-01');
    expect(mails[1]?.text).toContain('2026-10-31');
    expect(mails[1]?.text).not.toContain('2026-11-01');
    expect(mails[0]?.text).toContain(TERMS_URL);
    expect(store.reads.map(({ take }) => take).every((take) => take <= 2)).toBe(true);
  });

  it('sends nothing while the switch is off', async () => {
    const { mails, sweep, store, lines } = world({ settings: { terms_notice_mail_enabled: 0 } });
    expect(await sweep.run()).toEqual({ mailed: [], failed: [], stopped: 'mail_off' });
    expect(mails).toEqual([]);
    expect(store.reads).toEqual([]);
    expect(lines).toEqual([
      { level: 'info', entry: { version: VERSION, reason: 'terms_notice_mail_off' } },
    ]);
  });

  it('stops at the daily cap, counting today’s earlier mails, and reads no further', async () => {
    const { mails, sweep, lines } = world({
      accounts: [account(1), account(2), account(3), account(4)],
      settings: { terms_notice_mail_daily_cap: 3 },
      earlierToday: 1,
    });
    const run = await sweep.run();
    expect(run).toEqual({
      mailed: [account(1).userId, account(2).userId],
      failed: [],
      stopped: 'daily_cap',
    });
    expect(mails).toHaveLength(2);
    expect(lines.at(-1)).toEqual({
      level: 'info',
      entry: { version: VERSION, cap: 3, reason: 'terms_notice_daily_cap' },
    });
  });

  it('sends nothing at all once today’s mails reached the cap', async () => {
    const { mails, sweep, store } = world({
      settings: { terms_notice_mail_daily_cap: 3 },
      earlierToday: 3,
    });
    expect((await sweep.run()).stopped).toBe('daily_cap');
    expect(mails).toEqual([]);
    expect(store.reads).toEqual([]);
  });

  it('logs each mail sent by the account’s id and the version, and nothing of the person', async () => {
    const { sweep, lines } = world({ accounts: [account(1)] });
    await sweep.run();
    expect(lines).toEqual([
      {
        level: 'info',
        entry: { userId: account(1).userId, version: VERSION, reason: 'terms_notice_mailed' },
      },
    ]);
  });

  it('gives a failed send’s claim back, logs and reports it, and goes on with the next account', async () => {
    const { mails, sweep, store, lines, reported } = world({
      failFor: new Set(['person-2@ijazah.test']),
    });
    const run = await sweep.run();
    expect(run.mailed).toEqual([account(1).userId, account(3).userId]);
    expect(run.failed).toEqual([account(2).userId]);
    expect(mails.map(({ to }) => to)).toEqual(['person-1@ijazah.test', 'person-3@ijazah.test']);
    expect(store.releases).toEqual([account(2).userId]);
    expect(store.mailedVersion.get(account(2).userId)).toBeNull();
    expect(lines).toContainEqual({
      level: 'error',
      entry: { userId: account(2).userId, version: VERSION, reason: 'terms_notice_failed' },
    });
    expect(reported).toHaveLength(1);
  });

  it('mails nothing it could not claim (another run took it first)', async () => {
    const { mails, sweep, store } = world({ accounts: [account(1)] });
    store.claim = async () => null;
    expect((await sweep.run()).mailed).toEqual([]);
    expect(mails).toEqual([]);
  });

  it('sends nothing without the page’s address, and says so', async () => {
    const { mails, sweep, lines } = world({ termsUrl: null });
    expect((await sweep.run()).stopped).toBe('no_link');
    expect(mails).toEqual([]);
    expect(lines).toEqual([
      { level: 'warn', entry: { version: VERSION, reason: 'terms_notice_no_link' } },
    ]);
  });

  it('run twice, mails what one run mails (R-API-14)', async () => {
    const { once, twice } = await runOnceAndTwice({
      world: () => world(),
      run: async ({ sweep }) => {
        await sweep.run();
      },
      observe: ({ mails }) => mails.map(({ to }) => to),
    });
    expect(once).toEqual(['person-1@ijazah.test', 'person-2@ijazah.test', 'person-3@ijazah.test']);
    expect(twice).toEqual(once);
  });
});
