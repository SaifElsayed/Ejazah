// T065 (FR-176): the admin home's two queue cards and its latest actions. The cards are the
// applications waiting for a decision (with the age of the oldest in whole hours, and how many wait
// on the applicant) and the credentials waiting for review (with how many are for a subject added
// after approval); 004:T102: the eight other queues, each with its count and its oldest's age. The latest actions are the
// newest `admin_home_latest_actions` entries, leaving out the reads (owner's decision 2026-10-21).
//
// The queues' numbers are read through the identity and catalog modules' entries, whose own probes
// are `tests/db-integrity/admin-home-queues.spec.ts`; here they are stand-ins, so this spec proves
// what the home makes of them. The latest actions are over the real database, written at instants
// no other spec's rows reach and rolled back.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { homeSummaryOutput } from '@ijazah/contracts/admin';
import { addMinutes } from '@ijazah/time';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDatabase } from '../../platform/db/prisma.repository.js';
import {
  type AdminWorld,
  buildAdmin,
  openSpecDatabase,
  rolledBack,
  SEEDED_ADMIN_SETTINGS,
  settingsOf,
} from './__fixtures__/admin.js';
import { readAdministratorNames } from './admin-users.repository.js';
import { AuditQueryService } from './audit-query.service.js';
import { type HomeDependencies, type HomeQueues, HomeService } from './home.service.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

const NOW = new Date('2026-10-21T12:00:00Z');

/** Instants in 2099, where no other spec writes, one month for each case that writes entries. */
const JUNE_2099 = new Date('2099-06-01T00:00:00Z');
const JULY_2099 = new Date('2099-07-01T00:00:00Z');

let world: AdminWorld;
beforeEach(() => {
  world = buildAdmin(database);
});

function home(
  queues: HomeQueues,
  latest = SEEDED_ADMIN_SETTINGS['admin_home_latest_actions'],
  paymentMode: 'test' | 'live' = 'test',
  exchangeRates?: HomeDependencies['exchangeRates'],
  paymentsAwaitingEgp?: HomeDependencies['paymentsAwaitingEgp'],
): HomeService {
  const settings = settingsOf({ ...SEEDED_ADMIN_SETTINGS, admin_home_latest_actions: latest });
  return new HomeService({
    settings,
    audit: new AuditQueryService({
      settings,
      names: {
        people: async () => new Map(),
        administrators: readAdministratorNames,
        owners: async () => new Map<string, string>(),
      },
    }),
    queues,
    // 003:T109.
    paymentMode,
    ...(exchangeRates === undefined ? {} : { exchangeRates }),
    ...(paymentsAwaitingEgp === undefined ? {} : { paymentsAwaitingEgp }),
    now: () => NOW,
  });
}

const quietQueues: HomeQueues = {
  applications: async () => ({ open: 0, oldestSubmittedAt: null, waitingOnApplicant: 0 }),
  credentials: async () => ({ open: 0, addedSubjects: 0, oldestSubmittedAt: null }),
};

describe('home.summary', () => {
  it('answers the payment mode the server runs in, so the console shows «نسخة تجريبية» in test (003:T109)', async () => {
    const queues: HomeQueues = {
      applications: async () => ({ open: 0, oldestSubmittedAt: null, waitingOnApplicant: 0 }),
      credentials: async () => ({ open: 0, addedSubjects: 0, oldestSubmittedAt: null }),
    };
    for (const mode of ['test', 'live'] as const) {
      const summary = await database.$transaction((tx) =>
        home(queues, undefined, mode).summary(tx),
      );
      expect(summary.paymentMode).toBe(mode);
    }
  });

  it('shows the two queue cards: open applications with the oldest’s age in whole hours, and credentials', async () => {
    const summary = await rolledBack(database, (tx) =>
      home({
        applications: async () => ({
          open: 3,
          oldestSubmittedAt: new Date('2026-10-18T09:30:00Z'),
          waitingOnApplicant: 2,
        }),
        credentials: async () => ({
          open: 4,
          addedSubjects: 1,
          oldestSubmittedAt: new Date('2026-10-20T11:30:00Z'),
        }),
      }).summary(tx),
    );
    expect(summary.queues).toEqual({
      applications: { open: 3, oldestAgeHours: 74, waitingOnApplicant: 2 },
      // The credentials card says its oldest's age as the applications card does (B14d).
      credentials: { open: 4, oldestAgeHours: 24, addedSubjects: 1 },
    });
  });

  // 002:T284 (SRS DEC-188).
  it('says whether one device at a time is on, as its switch stands', async () => {
    await rolledBack(database, async (tx) => {
      expect((await home(quietQueues).summary(tx)).oneDevice).toBe(false);
      const on = new HomeService({
        settings: settingsOf({ ...SEEDED_ADMIN_SETTINGS, one_device_enabled: 1 }),
        audit: { latest: async () => [] },
        queues: quietQueues,
        paymentMode: 'test',
      });
      expect((await on.summary(tx)).oneDevice).toBe(true);
    });
  });

  // 006:T055 (SRS DEC-149).
  it('shows the exchange rates’ counts read on the call’s transaction, and none when unwired', async () => {
    const counts = { waiting: 1, stale: 2, oldestStaleHours: 49 };
    await rolledBack(database, async (tx) => {
      const asked: unknown[] = [];
      const summary = await home(quietQueues, undefined, 'test', async (on) => {
        asked.push(on);
        return counts;
      }).summary(tx);
      expect(summary.exchangeRates).toEqual(counts);
      expect(asked).toEqual([tx]);
      expect(await home(quietQueues).summary(tx)).not.toHaveProperty('exchangeRates');
    });
  });

  // 006:T065 (FR-813).
  it('counts the paid orders whose pounds an administrator has to record, and says none when unwired', async () => {
    await rolledBack(database, async (tx) => {
      const asked: unknown[] = [];
      const summary = await home(quietQueues, undefined, 'test', undefined, async (on) => {
        asked.push(on);
        return 0;
      }).summary(tx);
      expect(summary.paymentsAwaitingEgp).toBe(0);
      expect(asked).toEqual([tx]);
      expect(await home(quietQueues).summary(tx)).not.toHaveProperty('paymentsAwaitingEgp');
    });
  });

  // 004:T102 (decision 14; M15).
  describe('every queue that waits', () => {
    const at = (iso: string) => ({ open: 2, oldestAt: new Date(iso) });
    const none = { open: 0, oldestAt: null } as const;
    type Waiting = NonNullable<HomeDependencies['waiting']>;
    const waitingOf = (read: (queue: keyof Waiting, tx: unknown) => void, empty = false) => {
      const queue = (name: keyof Waiting, iso: string) => async (tx: unknown) => {
        read(name, tx);
        return empty ? none : at(iso);
      };
      return {
        cases: queue('cases', '2026-10-21T11:00:00Z'),
        disputes: queue('disputes', '2026-10-21T10:00:00Z'),
        reviews: queue('reviews', '2026-10-21T09:00:00Z'),
        reports: queue('reports', '2026-10-21T08:00:00Z'),
        genderFlags: queue('genderFlags', '2026-10-21T07:00:00Z'),
        ijazahRequests: queue('ijazahRequests', '2026-10-21T06:00:00Z'),
        payouts: queue('payouts', '2026-10-21T05:00:00Z'),
        programmes: async (tx: unknown) => {
          read('programmes', tx);
          return empty ? none : { ...at('2026-10-21T04:00:00Z'), oldestKind: 'no_offer' as const };
        },
      } satisfies Waiting;
    };
    const homeOver = (waiting?: Waiting) =>
      new HomeService({
        settings: settingsOf(SEEDED_ADMIN_SETTINGS),
        audit: { latest: async () => [] },
        queues: quietQueues,
        paymentMode: 'test',
        ...(waiting === undefined ? {} : { waiting }),
        now: () => NOW,
      });

    it('answers each queue’s count and its oldest’s age in whole hours, one read after another on the call’s transaction', async () => {
      await rolledBack(database, async (tx) => {
        const read: string[] = [];
        const summary = await homeOver(
          waitingOf((queue, on) => {
            expect(on).toBe(tx);
            read.push(queue);
          }),
        ).summary(tx);
        expect(summary.waiting).toEqual({
          cases: { open: 2, oldestAgeHours: 1 },
          disputes: { open: 2, oldestAgeHours: 2 },
          reviews: { open: 2, oldestAgeHours: 3 },
          reports: { open: 2, oldestAgeHours: 4 },
          genderFlags: { open: 2, oldestAgeHours: 5 },
          ijazahRequests: { open: 2, oldestAgeHours: 6 },
          payouts: { open: 2, oldestAgeHours: 7 },
          programmes: { open: 2, oldestAgeHours: 8, oldestKind: 'no_offer' },
        });
        expect(read).toHaveLength(8);
        expect(homeSummaryOutput.shape.waiting.parse(summary.waiting)).toEqual(summary.waiting);
      });
    });

    it('answers an empty queue as 0 alone, and none of them when unwired', async () => {
      await rolledBack(database, async (tx) => {
        const summary = await homeOver(waitingOf(() => {}, true)).summary(tx);
        expect(Object.values(summary.waiting ?? {})).toEqual(Array(8).fill({ open: 0 }));
        expect(await homeOver().summary(tx)).not.toHaveProperty('waiting');
      });
    });
  });

  it('leaves the oldest’s age out when no application is open', async () => {
    const summary = await rolledBack(database, (tx) => home(quietQueues).summary(tx));
    expect(summary.queues.applications).toEqual({ open: 0, waitingOnApplicant: 0 });
    expect(summary.queues.credentials).toEqual({ open: 0, addedSubjects: 0 });
  });

  it('shows the newest admin_home_latest_actions entries, newest first, leaving out the reads', async () => {
    const { adminId } = await world.createAdministrator({ displayName: 'عمر فاروق' });
    const summary = await rolledBack(database, async (tx) => {
      // Eight actions in the year 2099, where no other spec writes, and a read newer than all of them.
      for (const minute of [1, 2, 3, 4, 5, 6, 7, 8]) {
        await world.rows.auditEntry(tx, {
          adminId,
          action: `probe.step${minute}`,
          targetType: 'user',
          targetId: randomUUID(),
          occurredAt: new Date(addMinutes(JUNE_2099, minute)),
        });
      }
      await world.rows.auditEntry(tx, {
        adminId,
        action: 'home.read',
        targetType: 'admin',
        targetId: adminId,
        occurredAt: new Date(addMinutes(JUNE_2099, 9)),
      });
      return home(quietQueues).summary(tx);
    });
    expect(summary.latestActions.map((row) => row.action)).toEqual([
      'probe.step8',
      'probe.step7',
      'probe.step6',
      'probe.step5',
      'probe.step4',
      'probe.step3',
      'probe.step2',
    ]);
    expect(summary.latestActions[0]).toMatchObject({ adminName: 'عمر فاروق', targetType: 'user' });
  });

  it('reads how many latest actions to show from settings', async () => {
    const { adminId } = await world.createAdministrator();
    const summary = await rolledBack(database, async (tx) => {
      for (const minute of [1, 2, 3]) {
        await world.rows.auditEntry(tx, {
          adminId,
          action: `probe.step${minute}`,
          targetType: 'user',
          targetId: randomUUID(),
          occurredAt: new Date(addMinutes(JULY_2099, minute)),
        });
      }
      return home(quietQueues, 2).summary(tx);
    });
    expect(summary.latestActions.map((row) => row.action)).toEqual(['probe.step3', 'probe.step2']);
  });
});
