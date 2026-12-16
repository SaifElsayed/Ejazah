// 006:T055 (SRS DEC-149; FR-809; ADR 0031 D8): the exchange rates over the real table, as the
// application role: the daily fetch, the administrators' acts, the alerts, and the race of two fetches.
//
// A rate row can never be deleted, and the one in force is the latest, so a committed row would decide
// later runs. Every case but the race therefore runs in a transaction rolled back at its end, on a
// clock in 2199 no other spec reaches, after the rates already there are put out of force. The race
// commits: one Iranian rial row, a day after the last one it finds and in the past.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createExchangeRateFetch,
  createExchangeRatesAdmin,
  ratesInForce,
} from '../../apps/api/src/modules/pricing/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import type { JobRuns } from '../../apps/api/src/platform/idempotency/job-runs.repository.js';
import {
  type ExchangeRatePort,
  ExchangeRateSourceError,
} from '../../apps/api/src/platform/ports/exchange-rate/exchange-rate.port.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import { isIdempotentProcedure } from '../../packages/contracts/src/index.js';
import { type Currency, rateOfText, rateText } from '../../packages/money/src/index.js';
import { addHours, calendarDateOf } from '../../packages/time/src/index.js';

const REASON = 'probe reason';
const DAY_ONE = new Date('2199-03-01T06:15:00Z');

const settings: SettingsReader = {
  read: async (key, schema) =>
    schema.parse(
      (
        { exchange_rate_jump_percent: 20, exchange_rate_stale_hours: 48 } as Record<string, unknown>
      )[key],
    ),
};

let database: Database;
let adminId: string;

beforeAll(async () => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  ({ id: adminId } = await database.adminUser.create({
    data: {
      email: `probe-admin-${randomUUID()}@example.invalid`,
      passwordHash: 'probe-hash',
      mfaSecretEncrypted: Buffer.from('probe'),
      displayName: 'Probe administrator',
      isActive: true,
    },
    select: { id: true },
  }));
});

afterAll(async () => {
  await closeDatabase(database);
});

type Line = readonly [level: string, fields: unknown, message: string];

/** The kernel's record of the alerts, kept in memory (its own spec proves the table). */
function memoryRuns(): JobRuns {
  const kept = new Map<string, string>();
  return {
    lastKey: async (scope) => kept.get(scope) ?? null,
    record: async ({ scope, key }) => void kept.set(scope, key),
  };
}

function worldOn(tx: Transaction) {
  const lines: Line[] = [];
  const reports: string[] = [];
  let now = DAY_ONE;
  let asked = 0;
  let answer: Awaited<ReturnType<ExchangeRatePort['latest']>> | Error = { rates: [], refused: [] };
  const write = (level: string) => (fields: unknown, message: string) =>
    void lines.push([level, fields, message]);
  const log = { info: write('info'), warn: write('warn'), error: write('error') } as never;
  const clock = async () => now;
  const fetch = createExchangeRateFetch({
    transactions: { run: (work) => work(tx) },
    source: {
      latest: async () => {
        asked += 1;
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
    settings,
    runs: memoryRuns(),
    alertKeptHours: 24 * 365,
    log,
    report: (error) => void reports.push(error.message),
    clock,
  });
  const admin = createExchangeRatesAdmin({
    settings,
    log,
    clock,
    idempotency: {
      runOn: async (on, { scope }, effect) => {
        // As the service does: a scope the contracts do not name is refused.
        if (!isIdempotentProcedure(scope)) throw new Error(`not a keyed procedure: ${scope}`);
        return { outcome: await effect(on), replayed: false };
      },
    },
  });
  const item = async (currency: Currency) => {
    const { items } = await admin.list(tx);
    const found = items.find((one) => one.currency === currency);
    if (found === undefined) throw new Error(`no item for ${currency}`);
    return found;
  };
  return {
    admin,
    lines,
    reports,
    item,
    asked: () => asked,
    at: (hours: number) => void (now = new Date(addHours(DAY_ONE, hours))),
    failWith: (error: Error) => void (answer = error),
    /** The source's answer from now on. */
    give: (rates: Partial<Record<Currency, string>>, refused: Currency[] = []) => {
      answer = {
        rates: Object.entries(rates).map(([currency, rate]) => ({
          currency: currency as Currency,
          rate: rateOfText(rate),
          date: calendarDateOf(now),
        })),
        refused,
      };
    },
    run: () => fetch.run(),
    inForce: async (...currencies: Currency[]) =>
      Object.fromEntries(
        [...(await ratesInForce.ratesInForce(tx, currencies))].map(([currency, rate]) => [
          currency,
          rateText(rate),
        ]),
      ),
    states: async (currency: Currency) =>
      (
        await tx.exchangeRate.findMany({
          where: { currency, fetchedAt: { gte: DAY_ONE } },
          orderBy: [{ fetchedAt: 'asc' }, { id: 'asc' }],
          select: { state: true },
        })
      ).map(({ state }) => state),
  };
}
type World = ReturnType<typeof worldOn>;

const ROLL_BACK = new Error('rolled back');

/** Runs `work` with no rate in force, and leaves nothing behind. */
async function probe(work: (world: World, tx: Transaction) => Promise<void>): Promise<void> {
  await database
    .$transaction(
      async (tx) => {
        await tx.exchangeRate.updateMany({
          data: { state: 'refused', decidedByAdminId: adminId, decidedAt: DAY_ONE, reason: REASON },
        });
        await work(worldOn(tx), tx);
        throw ROLL_BACK;
      },
      { timeout: 30_000 },
    )
    .catch((error: unknown) => {
      if (error !== ROLL_BACK) throw error;
    });
}

async function causeOf(work: Promise<unknown>): Promise<string> {
  const error: unknown = await work.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof DomainError)) return `not a refusal: ${String(error)}`;
  return error.details?.find(({ path }) => path === 'cause')?.code ?? error.code;
}

const act = () => ({ reason: REASON, idempotencyKey: randomUUID() });

describe('the daily fetch (006:T055, FR-809)', () => {
  it('applies a first rate, and names the currencies the source did not give', () =>
    probe(async (world) => {
      world.give({ EGP: '50', SAR: '3.75' }, ['KWD']);
      await world.run();
      expect(await world.inForce('EGP', 'SAR', 'KWD')).toEqual({ EGP: '50', SAR: '3.75' });
      const warned = world.lines.find(([level]) => level === 'warn')?.[1];
      expect(warned).toMatchObject({ refused: ['KWD'] });
      const { missing } = warned as { missing: string[] };
      expect([missing.includes('KWD'), missing.includes('EGP')]).toEqual([true, false]);
      // Missing from a later answer, a currency keeps its rate.
      world.at(24);
      world.give({ EGP: '51' });
      await world.run();
      expect(await world.inForce('EGP', 'SAR')).toEqual({ EGP: '51', SAR: '3.75' });
    }));

  it('applies 50 → 55, and holds 55 → 67.1 with 55 still in force until it is decided', () =>
    probe(async (world) => {
      world.give({ EGP: '50' });
      await world.run();
      world.at(24);
      world.give({ EGP: '55' });
      await world.run();
      expect(await world.inForce('EGP')).toEqual({ EGP: '55' });

      world.at(48);
      world.give({ EGP: '67.1' });
      await world.run();
      expect(await world.inForce('EGP')).toEqual({ EGP: '55' });
      expect(await world.item('EGP')).toMatchObject({
        inForce: { rate: '55', source: 'provider', decision: null },
        waiting: { rate: '67.1', movedPercent: 22 },
      });
    }));

  it('asks once a UTC day, and again the next', () =>
    probe(async (world) => {
      world.give({ EGP: '50' });
      await world.run();
      world.at(1);
      await world.run();
      expect([world.asked(), await world.states('EGP')]).toEqual([1, ['applied']]);
      world.at(18); // 00:15 the next day
      await world.run();
      expect([world.asked(), await world.states('EGP')]).toEqual([2, ['applied', 'applied']]);
    }));

  it('keeps the last rate when the source fails, says why, and asks again at the next run', () =>
    probe(async (world) => {
      world.give({ EGP: '50' });
      await world.run();
      world.at(24);
      world.failWith(new ExchangeRateSourceError(503));
      await world.run();
      expect(await world.inForce('EGP')).toEqual({ EGP: '50' });
      expect(world.lines.filter(([level]) => level === 'warn').at(-1)?.[1]).toEqual({ cause: 503 });
      world.at(25);
      world.give({ EGP: '51' });
      await world.run();
      expect(await world.inForce('EGP')).toEqual({ EGP: '51' });
    }));

  it('a source down for 49 hours alerts once, and again only after a rate came and went stale', () =>
    probe(async (world) => {
      world.give({ EGP: '50', SAR: '3.75' });
      await world.run();
      // Whatever other runs left is said at once; only what follows is judged.
      world.reports.length = 0;
      world.lines.length = 0;
      world.failWith(new ExchangeRateSourceError('unreachable'));
      for (const hours of [24, 47, 48]) {
        world.at(hours);
        await world.run();
      }
      expect(world.reports).toEqual([]);
      for (const hours of [49, 50, 73]) {
        world.at(hours);
        await world.run();
      }
      expect(world.reports).toEqual(['Exchange rates are stale: EGP, SAR']);
      expect(world.lines.filter(([level]) => level === 'error')).toHaveLength(1);

      world.at(96);
      world.give({ EGP: '50', SAR: '3.75' });
      await world.run();
      world.failWith(new ExchangeRateSourceError('unreachable'));
      world.at(96 + 49);
      await world.run();
      expect(world.reports).toHaveLength(2);
    }));
});

describe('the administrators’ acts (006:T055, FR-809)', () => {
  /** 50 in force and 61 waiting, at hour 24. */
  async function waiting(world: World): Promise<string> {
    world.give({ EGP: '50' });
    await world.run();
    world.at(24);
    world.give({ EGP: '61' });
    await world.run();
    const rateId = (await world.item('EGP')).waiting?.rateId;
    if (rateId === undefined) throw new Error('61 does not wait');
    return rateId;
  }

  it('accepts a waiting rate with who, when and why', () =>
    probe(async (world, tx) => {
      const rateId = await waiting(world);
      const { outcome } = await world.admin.accept(tx, adminId, { rateId, ...act() });
      expect(outcome.before).toEqual({ rate: '50', source: 'provider' });
      expect(outcome.item).toMatchObject({
        inForce: {
          rate: '61',
          decision: {
            adminId,
            adminName: 'Probe administrator',
            decidedAt: new Date(addHours(DAY_ONE, 24)).toISOString(),
            reason: REASON,
          },
        },
        waiting: null,
      });
      expect(await world.inForce('EGP')).toEqual({ EGP: '61' });
    }));

  it('refuses a waiting rate: the last stands', () =>
    probe(async (world, tx) => {
      const rateId = await waiting(world);
      const { outcome } = await world.admin.refuse(tx, adminId, { rateId, ...act() });
      expect(outcome.item).toMatchObject({ inForce: { rate: '50' }, waiting: null });
      expect(await world.inForce('EGP')).toEqual({ EGP: '50' });
    }));

  it('decides only the source’s last rate', () =>
    probe(async (world, tx) => {
      const rateId = await waiting(world);
      expect(
        await causeOf(world.admin.accept(tx, adminId, { rateId: randomUUID(), ...act() })),
      ).toBe('NOT_FOUND');
      // A newer rate came, and the older no longer waits.
      world.at(48);
      world.give({ EGP: '52' });
      await world.run();
      for (const name of ['accept', 'refuse'] as const) {
        expect(await causeOf(world.admin[name](tx, adminId, { rateId, ...act() }))).toBe(
          'rate_not_waiting',
        );
      }
      expect(await world.inForce('EGP')).toEqual({ EGP: '52' });
    }));

  it('a waiting rate no longer waits once a rate is set by hand', () =>
    probe(async (world, tx) => {
      const rateId = await waiting(world);
      world.at(25);
      await world.admin.setByHand(tx, adminId, { currency: 'EGP', rate: '58', ...act() });
      expect((await world.item('EGP')).waiting).toBeNull();
      expect(await causeOf(world.admin.accept(tx, adminId, { rateId, ...act() }))).toBe(
        'rate_not_waiting',
      );
    }));

  it('a rate set by hand stands against the source until it is returned to it', () =>
    probe(async (world, tx) => {
      world.give({ EGP: '50' });
      await world.run();
      world.at(1);
      await world.admin.setByHand(tx, adminId, { currency: 'EGP', rate: '53', ...act() });
      world.at(24);
      world.give({ EGP: '90' });
      await world.run();
      expect(await world.inForce('EGP')).toEqual({ EGP: '53' });
      expect(await world.item('EGP')).toMatchObject({
        inForce: { source: 'admin', decision: { reason: REASON } },
        fromSource: { rate: '90' },
        waiting: null,
      });
      const { outcome } = await world.admin.returnToSource(tx, adminId, {
        currency: 'EGP',
        ...act(),
      });
      expect(outcome.before).toEqual({ rate: '53', source: 'admin' });
      expect(outcome.item.inForce).toMatchObject({ rate: '90', source: 'provider' });
      expect(await world.inForce('EGP')).toEqual({ EGP: '90' });
    }));

  it('returns to the source’s last rate though two hand-set ones came after it', () =>
    probe(async (world, tx) => {
      world.give({ EGP: '50' });
      await world.run();
      for (const [hours, rate] of [
        [1, '52'],
        [2, '53'],
      ] as const) {
        world.at(hours);
        await world.admin.setByHand(tx, adminId, { currency: 'EGP', rate, ...act() });
      }
      await world.admin.returnToSource(tx, adminId, { currency: 'EGP', ...act() });
      expect(await world.inForce('EGP')).toEqual({ EGP: '50' });
    }));

  // PR #176 r1 Minor 4: the panel shows the rate a return applies, not a refused one.
  it('names the rate a return would apply, past a refused one, and applies it', () =>
    probe(async (world, tx) => {
      expect(await world.item('EGP')).toMatchObject({ returnRate: null });
      world.give({ EGP: '50' });
      await world.run();
      world.at(24);
      world.give({ EGP: '61' });
      await world.run();
      const { waiting } = await world.item('EGP');
      await world.admin.refuse(tx, adminId, { rateId: waiting!.rateId, ...act() });
      await world.admin.setByHand(tx, adminId, { currency: 'EGP', rate: '52', ...act() });
      expect(await world.item('EGP')).toMatchObject({
        fromSource: { rate: '61' },
        returnRate: '50',
      });
      await world.admin.returnToSource(tx, adminId, { currency: 'EGP', ...act() });
      expect(await world.inForce('EGP')).toEqual({ EGP: '50' });
    }));

  it('returns nothing that is not hand-set, and nothing the source never gave', () =>
    probe(async (world, tx) => {
      world.give({ EGP: '50' });
      await world.run();
      const back = (currency: Currency) =>
        causeOf(world.admin.returnToSource(tx, adminId, { currency, ...act() }));
      expect(await back('EGP')).toBe('rate_not_set_by_hand');
      await world.admin.setByHand(tx, adminId, { currency: 'SYP', rate: '11000', ...act() });
      expect(await back('SYP')).toBe('no_source_rate');
      expect(await world.inForce('SYP')).toEqual({ SYP: '11000' });
    }));

  it('a rate by hand more than 20 % from the one in force is set only once confirmed (the owner, 2026-12-16)', () =>
    probe(async (world, tx) => {
      world.give({ EGP: '50' });
      await world.run();
      world.at(1);
      const far = { currency: 'EGP', rate: '5', ...act() } as const;
      expect(await causeOf(world.admin.setByHand(tx, adminId, far))).toBe('rate_far');
      expect(await world.inForce('EGP')).toEqual({ EGP: '50' });
      await world.admin.setByHand(tx, adminId, { ...far, farConfirmed: true });
      expect(await world.inForce('EGP')).toEqual({ EGP: '5' });
      // Measured from the rate in force, and 20 % itself is not past it.
      world.at(2);
      await world.admin.setByHand(tx, adminId, { currency: 'EGP', rate: '6', ...act() });
      expect(await world.inForce('EGP')).toEqual({ EGP: '6' });
    }));

  it('refuses a rate of zero', () =>
    probe(async (world, tx) => {
      const zero = { currency: 'EGP', rate: '0.00', ...act() } as const;
      expect(await causeOf(world.admin.setByHand(tx, adminId, zero))).toBe('VALIDATION_FAILED');
      expect(await world.inForce('EGP')).toEqual({});
    }));

  it('counts what waits and what is stale for the home, a hand-set rate never stale', () =>
    probe(async (world, tx) => {
      world.give({ EGP: '50', SAR: '3.75', KWD: '0.307' });
      await world.run();
      world.at(24);
      world.give({ SAR: '9' });
      await world.run();
      expect(await world.admin.home(tx)).toMatchObject({ waiting: 1 });
      world.at(49);
      await world.admin.setByHand(tx, adminId, { currency: 'KWD', rate: '0.31', ...act() });
      const [egp, sar, kwd] = [
        await world.item('EGP'),
        await world.item('SAR'),
        await world.item('KWD'),
      ];
      expect([egp.stale, sar.stale, kwd.stale]).toEqual([true, false, false]);
      expect(egp.hoursSinceFetched).toBe(49);
      const home = await world.admin.home(tx);
      expect(home.stale).toBeGreaterThanOrEqual(1);
      expect(home.oldestStaleHours).toBeGreaterThanOrEqual(49);
    }));
});

describe('two fetches at once (006:T055)', () => {
  it('store the day’s rates once', async () => {
    const last = await database.exchangeRate.findFirst({
      where: { currency: 'IRR' },
      orderBy: { fetchedAt: 'desc' },
      select: { fetchedAt: true },
    });
    const now = new Date(addHours(last?.fetchedAt ?? new Date('2001-01-01T06:15:00Z'), 24));
    let arrived = 0;
    let open: () => void = () => undefined;
    const both = new Promise<void>((resolve) => {
      open = resolve;
    });
    const workers = [0, 1].map(() =>
      createExchangeRateFetch({
        transactions: { run: (work) => database.$transaction(work) },
        source: {
          latest: async () => {
            arrived += 1;
            if (arrived === 2) open();
            await both;
            return {
              rates: [{ currency: 'IRR', rate: rateOfText('1200000'), date: calendarDateOf(now) }],
              refused: [],
            };
          },
        },
        // Between the lock and the insert, long enough for an unlocked second fetch to read none.
        settings: {
          read: async (key, schema) => {
            await new Promise((resolve) => {
              setTimeout(resolve, 200);
            });
            return settings.read(key, schema);
          },
        },
        runs: { lastKey: async () => null, record: async () => undefined },
        alertKeptHours: 1,
        log: { info: () => undefined, warn: () => undefined, error: () => undefined } as never,
        report: () => undefined,
        clock: async () => now,
      }),
    );
    // PR #176 r1 Major 2: the rates' turn rests on no row of the settings, which a database with no seed
    // does not have: every one of them held by another here, the two still take turns.
    await database.$transaction(async (held) => {
      await held.$queryRaw`SELECT 1 FROM settings FOR UPDATE`;
      await Promise.all(workers.map((worker) => worker.run()));
    });
    expect(await database.exchangeRate.count({ where: { currency: 'IRR', fetchedAt: now } })).toBe(
      1,
    );
  });
});
