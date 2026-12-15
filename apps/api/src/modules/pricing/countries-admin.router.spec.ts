// 006:T056 (SRS DEC-147; FR-805, FR-806): the administrator surface's `pricingCountries` namespace as
// it is served: the administrator kind, the pricing limit, the key and the typed reason, and one audit
// entry a call. What the service decides is `tests/db-integrity/pricing-countries.spec.ts`'.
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
import { pricingCountriesAdminRouter } from './countries-admin.router.js';
import type { PricingCountriesAdmin } from './countries.service.js';

const log = createLogger({ level: 'info', destination: { write: () => undefined } });
const callerFor = createAdminCallerFactory(
  createAdminRouter({ pricingCountries: pricingCountriesAdminRouter }),
);
type Caller = ReturnType<typeof callerFor>;

const ADMIN = '0199d0a0-0000-7000-8000-00000000ad01';
const USER = '0199d0a0-0000-7000-8000-00000000af01';
const TX = { stand: 'in' };
const typed = { reason: 'probe reason', idempotencyKey: 'probe-key-0000001' } as const;

const COUNTRY = {
  code: 'SA',
  currency: 'SAR',
  enabled: false,
  refusal: 'country_off',
  lastChange: { adminId: ADMIN, adminName: 'Probe', changedAt: '2026-12-15T06:15:00.000Z' },
} as const;
const OF_USER = { userId: USER, country: null } as const;

function surfaceOver({ replayed = false, bound = true } = {}) {
  const reached: unknown[][] = [];
  const written: AuditRecord[] = [];
  const limited: unknown[][] = [];
  const acted =
    (name: string, item: object) =>
    async (...args: unknown[]) => {
      reached.push([name, ...args]);
      // A field no schema names: stripped.
      return { outcome: { item: { ...item, extra: 'x' }, before: 'EG' }, replayed };
    };
  const pricingCountries = {
    list: async (tx: unknown) => {
      reached.push(['list', tx]);
      return { items: [COUNTRY] };
    },
    ofUser: async (tx: unknown, userId: string) => {
      reached.push(['ofUser', tx, userId]);
      return OF_USER;
    },
    setEnabled: acted('setEnabled', COUNTRY),
    setForUser: acted('setForUser', OF_USER),
    liftForUser: acted('liftForUser', OF_USER),
  } as unknown as PricingCountriesAdmin;
  const services = new Proxy(unusedAdminServices, {
    get: (target, name, receiver) =>
      name === 'pricingCountries'
        ? bound
          ? pricingCountries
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
  setEnabled: {
    input: { code: 'SA', enabled: false, ...typed },
    call: (caller: Caller, input: object) => caller.pricingCountries.setEnabled(input as never),
    answer: COUNTRY,
    entry: {
      action: 'pricing_country.turned_off',
      targetType: 'admin',
      targetId: ADMIN,
      before: { country: 'SA', enabled: true },
      after: { country: 'SA', enabled: false },
    },
  },
  setForUser: {
    input: { targetUserId: USER, code: 'SA', ...typed },
    call: (caller: Caller, input: object) => caller.pricingCountries.setForUser(input as never),
    answer: OF_USER,
    entry: {
      action: 'pricing_country.user_set',
      targetType: 'user',
      targetId: USER,
      before: { country: 'EG' },
      after: { country: 'SA' },
    },
  },
  liftForUser: {
    input: { targetUserId: USER, ...typed },
    call: (caller: Caller, input: object) => caller.pricingCountries.liftForUser(input as never),
    answer: OF_USER,
    entry: {
      action: 'pricing_country.user_lifted',
      targetType: 'user',
      targetId: USER,
      before: { country: 'EG' },
      after: { country: null },
    },
  },
} as const;
const names = Object.keys(acts) as (keyof typeof acts)[];
const calls: readonly (readonly [string, (caller: Caller) => Promise<unknown>])[] = [
  ['list', (caller) => caller.pricingCountries.list({})],
  ['ofUser', (caller) => caller.pricingCountries.ofUser({ targetUserId: USER })],
  ...names.map(
    (name) => [name, (caller: Caller) => acts[name].call(caller, acts[name].input)] as const,
  ),
];

describe('the administrator kind (006:T056)', () => {
  it.each(calls)(
    'pricingCountries.%s refuses an anonymous caller and an unverified second factor, and fails closed unwired',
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

describe('pricingCountries (006:T056)', () => {
  it('list and ofUser: one entry each, naming the reader or the user read', async () => {
    const surface = surfaceOver();
    expect(await surface.verified().pricingCountries.list({})).toEqual({ items: [COUNTRY] });
    expect(await surface.verified().pricingCountries.ofUser({ targetUserId: USER })).toEqual(
      OF_USER,
    );
    expect(surface.written).toEqual([
      { adminId: ADMIN, action: 'pricing_countries.listed', targetType: 'admin', targetId: ADMIN },
      { adminId: ADMIN, action: 'pricing_country.user_read', targetType: 'user', targetId: USER },
    ]);
  });

  it.each(names)(
    '%s: the session’s administrator, the pricing limit, one entry with the reason and what changed',
    async (name) => {
      const surface = surfaceOver();
      const { input, call, answer, entry } = acts[name];
      expect(await call(surface.verified(), input)).toEqual(answer);
      expect(surface.reached).toEqual([[name, TX, ADMIN, input]]);
      expect(JSON.stringify(surface.limited)).toContain('rate_limit_pricing_action');
      expect(surface.written).toEqual([{ adminId: ADMIN, reason: typed.reason, ...entry }]);
    },
  );

  it('setEnabled: turned on says so', async () => {
    const surface = surfaceOver();
    await acts.setEnabled.call(surface.verified(), { ...acts.setEnabled.input, enabled: true });
    expect(surface.written).toMatchObject([
      { action: 'pricing_country.turned_on', before: { enabled: false }, after: { enabled: true } },
    ]);
  });

  it.each(names)('%s: a replay answers the same and writes no second entry', async (name) => {
    const surface = surfaceOver({ replayed: true });
    expect(await acts[name].call(surface.verified(), acts[name].input)).toEqual(acts[name].answer);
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
});
