// 006:T055 (SRS DEC-149; FR-809): the administrator surface's `exchangeRates` namespace as it is
// served: the administrator kind, the pricing limit, the key and the typed reason, and one audit entry
// a call. What the service decides is `tests/db-integrity/exchange-rates.spec.ts`'.
import { describe, expect, it } from 'vitest';

import type { AuditRecord } from '../../platform/audit/audit-writer.js';
import type { RateLimiter } from '../../platform/guards/rate-limit.guard.js';
import { createLogger } from '../../platform/logging/logger.js';
import {
  type AdminSession,
  type AdminSurfaceServices,
  createAdminContext,
} from '../../surfaces/context.js';
import {
  createAdminCallerFactory,
  createAdminRouter,
  toErrorShape,
} from '../../surfaces/procedures.js';
import { unusedAdminServices } from '../../surfaces/services.fixtures.js';
import { exchangeRatesAdminRouter } from './rates-admin.router.js';
import type { ExchangeRatesAdmin } from './rates.service.js';

const log = createLogger({ level: 'info', destination: { write: () => undefined } });
const callerFor = createAdminCallerFactory(
  createAdminRouter({ exchangeRates: exchangeRatesAdminRouter }),
);
type Caller = ReturnType<typeof callerFor>;

const ADMIN = '0199d0a0-0000-7000-8000-00000000ad01';
const RATE = '0199d0a0-0000-7000-8000-00000000ae01';
const TX = { stand: 'in' };
const typed = { reason: 'probe reason', idempotencyKey: 'probe-key-0000001' } as const;

const IN_FORCE = {
  rateId: RATE,
  rate: '61',
  source: 'provider',
  sourceDate: '2026-12-15',
  fetchedAt: '2026-12-15T06:15:00.000Z',
  decision: null,
} as const;
const ITEM = {
  currency: 'EGP',
  inForce: IN_FORCE,
  fromSource: IN_FORCE,
  returnRate: '61',
  waiting: null,
  hoursSinceFetched: 1,
  stale: false,
} as const;
const BEFORE = { rate: '50', source: 'provider' } as const;

function surfaceOver({ replayed = false, bound = true } = {}) {
  const reached: unknown[][] = [];
  const written: AuditRecord[] = [];
  const limited: unknown[][] = [];
  const acted =
    (name: string) =>
    async (...args: unknown[]) => {
      reached.push([name, ...args]);
      // A field no schema names: stripped.
      return { outcome: { item: { ...ITEM, extra: 'x' }, before: BEFORE }, replayed };
    };
  const exchangeRates = {
    list: async (tx: unknown) => {
      reached.push(['list', tx]);
      return { items: [ITEM] };
    },
    accept: acted('accept'),
    refuse: acted('refuse'),
    setByHand: acted('setByHand'),
    returnToSource: acted('returnToSource'),
    home: async () => ({ waiting: 0, stale: 0 }),
  } as unknown as ExchangeRatesAdmin;
  const services = new Proxy(unusedAdminServices, {
    get: (target, name, receiver) =>
      name === 'exchangeRates'
        ? bound
          ? exchangeRates
          : undefined
        : Reflect.get(target, name, receiver),
  }) as AdminSurfaceServices;
  const administration = {
    transactions: { run: async <T>(work: (tx: typeof TX) => Promise<T>) => work(TX) },
    auditWriter: {
      write: async (_tx: typeof TX, record: AuditRecord) => void written.push(record),
    },
  };
  const rateLimiter = {
    check: async (...args: unknown[]) => void limited.push(args),
  } as unknown as RateLimiter;
  const as = (session: AdminSession | null): Caller =>
    callerFor(
      createAdminContext({
        session,
        log,
        administration: administration as never,
        services,
        rateLimiter,
        clientAddress: '203.0.113.9',
      }),
    );
  return {
    reached,
    written,
    limited,
    as,
    verified: () => as({ adminId: ADMIN, sessionId: ADMIN, mfaVerified: true }),
  };
}

async function codeOf(call: Promise<unknown>): Promise<string> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (thrown === undefined) return 'no refusal';
  return (toErrorShape(thrown as Parameters<typeof toErrorShape>[0]).body as { code: string }).code;
}

const acts = {
  accept: {
    action: 'exchange_rate.accepted',
    input: { rateId: RATE, ...typed },
    call: (caller: Caller, input: object) => caller.exchangeRates.accept(input as never),
  },
  refuse: {
    action: 'exchange_rate.refused',
    input: { rateId: RATE, ...typed },
    call: (caller: Caller, input: object) => caller.exchangeRates.refuse(input as never),
  },
  setByHand: {
    action: 'exchange_rate.set_by_hand',
    input: { currency: 'EGP', rate: '61', ...typed },
    call: (caller: Caller, input: object) => caller.exchangeRates.setByHand(input as never),
  },
  returnToSource: {
    action: 'exchange_rate.returned_to_source',
    input: { currency: 'EGP', ...typed },
    call: (caller: Caller, input: object) => caller.exchangeRates.returnToSource(input as never),
  },
} as const;
const names = Object.keys(acts) as (keyof typeof acts)[];
const calls: readonly (readonly [string, (caller: Caller) => Promise<unknown>])[] = [
  ['list', (caller) => caller.exchangeRates.list({})],
  ...names.map(
    (name) => [name, (caller: Caller) => acts[name].call(caller, acts[name].input)] as const,
  ),
];

describe('the administrator kind (006:T055)', () => {
  it.each(calls)(
    'exchangeRates.%s refuses an anonymous caller and an unverified second factor, and fails closed unwired',
    async (_name, call) => {
      const surface = surfaceOver();
      expect(await codeOf(call(surface.as(null)))).toBe('UNAUTHENTICATED');
      const unverified = surface.as({ adminId: ADMIN, sessionId: ADMIN, mfaVerified: false });
      expect(await codeOf(call(unverified))).toBe('MFA_REQUIRED');
      expect([surface.reached, surface.written]).toEqual([[], []]);
      expect(await codeOf(call(surfaceOver({ bound: false }).verified()))).toBe('INTERNAL');
    },
  );
});

describe('exchangeRates (006:T055)', () => {
  it('list: every currency, one entry naming the reader', async () => {
    const surface = surfaceOver();
    expect(await surface.verified().exchangeRates.list({})).toEqual({ items: [ITEM] });
    expect(surface.written).toEqual([
      { adminId: ADMIN, action: 'exchange_rates.listed', targetType: 'admin', targetId: ADMIN },
    ]);
  });

  it.each(names)(
    '%s: the session’s administrator, the pricing limit, one entry with the reason and both rates',
    async (name) => {
      const surface = surfaceOver();
      const { action, input, call } = acts[name];
      expect(await call(surface.verified(), input)).toEqual(ITEM);
      expect(surface.reached).toEqual([[name, TX, ADMIN, input]]);
      expect(JSON.stringify(surface.limited)).toContain('rate_limit_pricing_action');
      expect(surface.written).toEqual([
        {
          adminId: ADMIN,
          action,
          targetType: 'admin',
          targetId: ADMIN,
          reason: typed.reason,
          before: { currency: 'EGP', ...BEFORE },
          after: { currency: 'EGP', rate: '61', source: 'provider', rateId: RATE },
        },
      ]);
    },
  );

  it.each(names)('%s: a replay answers the same and writes no second entry', async (name) => {
    const surface = surfaceOver({ replayed: true });
    expect(await acts[name].call(surface.verified(), acts[name].input)).toEqual(ITEM);
    expect(surface.written).toEqual([]);
  });

  it.each(names)(
    '%s: refuses no reason, a blank or long one, no key, and any other field',
    async (name) => {
      const surface = surfaceOver();
      const { input, call } = acts[name];
      for (const bad of [
        { ...input, reason: undefined },
        { ...input, reason: '   ' },
        { ...input, reason: 'x'.repeat(501) },
        { ...input, idempotencyKey: undefined },
        { ...input, adminId: ADMIN },
      ]) {
        expect(await codeOf(call(surface.verified(), bad))).toBe('VALIDATION_FAILED');
      }
      expect(surface.reached).toEqual([]);
    },
  );

  it('setByHand: refuses a rate that is not plain digits, and a currency not supported', async () => {
    const surface = surfaceOver();
    const { input, call } = acts.setByHand;
    for (const bad of [
      { ...input, rate: '-5' },
      { ...input, rate: '5e1' },
      { ...input, rate: '1.123456789' },
      { ...input, rate: 50 },
      { ...input, currency: 'EUR' },
    ]) {
      expect(await codeOf(call(surface.verified(), bad))).toBe('VALIDATION_FAILED');
    }
    expect(surface.reached).toEqual([]);
  });
});
