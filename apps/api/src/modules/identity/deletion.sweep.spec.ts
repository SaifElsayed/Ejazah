// R1 T206 (SRS DEC-136; FR-AUTH-14, FR-AUTH-15 as amended; ADR 0015 as amended) — what the daily
// `erase-deleted-accounts` runs, identity's, over a recorded world (the real tables are
// `deletion-grace.spec.ts`'s). Written before the sweep, and run red first on a stub.
//
// The candidates are the live accounts whose pending instant is at or before the database's clock
// less `account_deletion_grace_days`, read a page at a time with no lock; each is handed to
// `eraseDue`, which takes the account's lock in its own transaction and judges it again. A refusal
// already logged (an enrollment restored meanwhile) is counted and the run goes on; any other
// failure is caught on its own, logged by the id and reported. Run twice, it leaves what one run
// leaves (R-API-14). ⚠️ Automatic and final.
import { addDays } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import { runOnceAndTwice } from '../../jobs/double-run.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import { createDeletionSweep, type DueDeletionsPage } from './deletion.sweep.js';

const NOW = new Date('2027-01-12T04:55:00.000Z');
const user = (n: number) => `0199d0a0-0000-7000-8000-0000000002${String(n).padStart(2, '0')}`;

interface World {
  /** The pending instant by account; an erased account leaves the map. */
  readonly pending: Map<string, Date>;
  readonly erased: string[];
  readonly lines: { level: string; entry: object }[];
  readonly reported: Error[];
  readonly pages: { dueBefore: string; after: string | undefined; take: number }[];
  /** An account whose erasure throws an unexpected error. */
  failing?: string;
  /** An account whose erasure is refused, the refusal logged by the service. */
  refused?: string;
}

function worldOf(ages: readonly [number, number][]): World {
  const pending = new Map<string, Date>();
  for (const [n, ageDays] of ages) pending.set(user(n), new Date(addDays(NOW, -ageDays)));
  return { pending, erased: [], lines: [], reported: [], pages: [] };
}

const transactions: Transactions = {
  run: (work) => work({} as Transaction),
};

function sweepOver(world: World, pageSize = 2) {
  const duePage: DueDeletionsPage = async (_tx, { dueBefore, after, take }) => {
    world.pages.push({ dueBefore: dueBefore.toISOString(), after, take });
    return [...world.pending]
      .filter(([id, at]) => at <= dueBefore && (after === undefined || id > after))
      .map(([id]) => id)
      .sort()
      .slice(0, take);
  };
  return createDeletionSweep({
    transactions,
    deletion: {
      eraseDue: async (userId) => {
        if (userId === world.failing) throw new Error('storage unavailable');
        if (userId === world.refused) {
          throw markRefusalLogged(
            new DomainError('CONFLICT', undefined, {
              details: [{ path: 'cause', code: 'active_enrollments' }],
            }),
          );
        }
        const at = world.pending.get(userId);
        if (at === undefined || at > new Date(addDays(NOW, -30))) return false;
        world.pending.delete(userId);
        world.erased.push(userId);
        return true;
      },
    },
    graceDays: async () => 30,
    log: {
      info: (entry: object) => void world.lines.push({ level: 'info', entry }),
      error: (entry: object) => void world.lines.push({ level: 'error', entry }),
    },
    pageSize,
    report: (error) => void world.reported.push(error),
    clock: async () => NOW,
    duePage,
  });
}

describe('the deletion sweep (R1 T206) ⚠️ automatic and final', () => {
  it('reads the accounts due at the database’s clock less the grace, and erases each', async () => {
    const world = worldOf([
      [1, 30],
      [2, 45],
      [3, 29],
    ]);
    const run = await sweepOver(world).run();

    expect(run).toEqual({ erased: [user(1), user(2)], refused: [], failed: [] });
    expect(world.pending.has(user(3))).toBe(true);
    expect(world.pages[0]?.dueBefore).toBe(new Date(addDays(NOW, -30)).toISOString());
    expect(world.lines).toEqual([
      { level: 'info', entry: { userId: user(1), reason: 'deletion_grace_ended' } },
      { level: 'info', entry: { userId: user(2), reason: 'deletion_grace_ended' } },
    ]);
  });

  it('reads in pages after the last id, until a page comes back short', async () => {
    const world = worldOf([
      [1, 31],
      [2, 32],
      [3, 33],
      [4, 34],
      [5, 35],
    ]);
    const run = await sweepOver(world, 2).run();

    expect(run.erased).toEqual([user(1), user(2), user(3), user(4), user(5)]);
    expect(world.pages.map(({ after, take }) => ({ after, take }))).toEqual([
      { after: undefined, take: 2 },
      { after: user(2), take: 2 },
      { after: user(4), take: 2 },
    ]);
  });

  it('catches each account’s failure on its own: logged by its id, reported, the run going on', async () => {
    const world = worldOf([
      [1, 31],
      [2, 32],
      [3, 33],
    ]);
    world.failing = user(2);
    const run = await sweepOver(world).run();

    expect(run).toEqual({ erased: [user(1), user(3)], refused: [], failed: [user(2)] });
    expect(world.lines).toContainEqual({
      level: 'error',
      entry: { userId: user(2), reason: 'erasure_failed' },
    });
    expect(world.reported.map(({ message }) => message)).toEqual(['storage unavailable']);
  });

  it('counts a refusal the service logged, neither erased, failed, logged again nor reported', async () => {
    const world = worldOf([
      [1, 31],
      [2, 32],
    ]);
    world.refused = user(1);
    const run = await sweepOver(world).run();

    expect(run).toEqual({ erased: [user(2)], refused: [user(1)], failed: [] });
    expect(world.lines).toEqual([
      { level: 'info', entry: { userId: user(2), reason: 'deletion_grace_ended' } },
    ]);
    expect(world.reported).toEqual([]);
  });

  it('run twice, leaves what one run leaves (R-API-14)', async () => {
    const { once, twice } = await runOnceAndTwice({
      world: () =>
        worldOf([
          [1, 31],
          [2, 12],
          [3, 40],
        ]),
      run: async (world) => {
        await sweepOver(world).run();
      },
      observe: (world) => ({ pending: [...world.pending.keys()].sort(), erased: world.erased }),
    });
    expect(twice).toEqual(once);
  });
});
