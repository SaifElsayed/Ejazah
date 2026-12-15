// 006:T057 (FR-810, FR-814, FR-817): the administrator surface's `discounts` namespace as it is
// served: the administrator kind on each call; each act counted under `rate_limit_pricing_action` and
// audited with its typed reason and the discount's terms; no count and no cost in an audit entry.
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
import { discountsAdminRouter } from './discounts-admin.router.js';

const log = createLogger({ level: 'info', destination: { write: () => undefined } });
const callerFor = createAdminCallerFactory(createAdminRouter({ discounts: discountsAdminRouter }));
type Caller = ReturnType<typeof callerFor>;

const ADMIN = '0199d0a0-0000-7000-8000-00000000ad01';
const DISCOUNT = '0199d0a0-0000-7000-8000-0000000000d1';
const REASON = 'بداية العام';
const TX = { stand: 'in' };

const ITEM = {
  discountId: DISCOUNT,
  countryCode: 'SD',
  percent: 50,
  bearer: 'platform',
  startsAt: '2026-12-15T10:00:00.000Z',
  endsAt: null,
  enabled: true,
  inForce: true,
  explanation: null,
  limits: {
    maxSubscriptions: 20,
    maxAddition_piasters: 700_000,
    most_piasters: 14_000_000,
    usesTaken: 3,
  },
  priced: { assessments: 3, packages: 1 },
  cost_piasters: 75_000,
  createdBy: { adminId: ADMIN, displayName: 'Admin' },
  createdAt: '2026-12-15T10:00:00.000Z',
  closedBy: null,
  closedAt: null,
} as const;
const KEPT = {
  discountId: DISCOUNT,
  countryCode: 'SD',
  percent: 50,
  bearer: 'platform',
  startsAt: ITEM.startsAt,
  endsAt: null,
  enabled: true,
  explained: false,
  maxSubscriptions: 20,
  maxAddition_piasters: 700_000,
  closedAt: null,
};
const TERMS = {
  bearer: 'teacher_and_platform',
  percent: 50,
  timezone: 'Africa/Cairo',
  enabled: true,
} as const;

function surfaceOver(session: AdminSession | null) {
  const reached: string[] = [];
  const limits: string[] = [];
  const written: AuditRecord[] = [];
  const answer =
    (name: string, value: unknown = ITEM) =>
    async () => {
      reached.push(name);
      return value;
    };
  const countryDiscounts = {
    list: answer('list', { items: [ITEM] }),
    preview: () => {
      reached.push('preview');
      return { most_piasters: 14_000_000 };
    },
    create: answer('create'),
    replace: answer('replace', { replaced: { ...ITEM, percent: 20 }, opened: ITEM }),
    end: answer('end'),
    switch: answer('switch'),
  };
  const services = new Proxy(unusedAdminServices, {
    get: (target, name, receiver) =>
      name === 'countryDiscounts' ? countryDiscounts : Reflect.get(target, name, receiver),
  }) as AdminSurfaceServices;
  const caller = callerFor(
    createAdminContext({
      session,
      log,
      administration: {
        transactions: { run: async <T>(work: (tx: typeof TX) => Promise<T>) => work(TX) },
        auditWriter: {
          write: async (_tx: typeof TX, record: AuditRecord) => void written.push(record),
        },
      } as never,
      services,
      rateLimiter: {
        check: async (...args: unknown[]) => void limits.push(JSON.stringify(args)),
      } as unknown as RateLimiter,
      clientAddress: '203.0.113.9',
    }),
  );
  return { caller, reached, written, limits };
}

const calls = {
  list: (caller: Caller) => caller.discounts.list({}),
  preview: (caller: Caller) =>
    caller.discounts.preview({ maxSubscriptions: 20, maxAddition_piasters: 700_000 }),
  create: (caller: Caller) =>
    caller.discounts.create({ countryCode: 'SD', terms: TERMS, reason: REASON }),
  replace: (caller: Caller) =>
    caller.discounts.replace({ discountId: DISCOUNT, terms: TERMS, reason: REASON }),
  end: (caller: Caller) => caller.discounts.end({ discountId: DISCOUNT, reason: REASON }),
  switch: (caller: Caller) =>
    caller.discounts.switch({ discountId: DISCOUNT, enabled: false, reason: REASON }),
} as const;
const names = Object.keys(calls) as (keyof typeof calls)[];
const verified = { adminId: ADMIN, sessionId: ADMIN, mfaVerified: true };

async function codeOf(call: Promise<unknown>): Promise<string> {
  const thrown: unknown = await call.then(
    () => 'answered',
    (error: unknown) => error,
  );
  if (thrown === 'answered') return thrown;
  return (toErrorShape(thrown as Parameters<typeof toErrorShape>[0]).body as { code: string }).code;
}

describe('the discounts namespace', () => {
  it.each(names)('%s is an administrator’s with a verified second factor', async (name) => {
    const anonymous = surfaceOver(null);
    const halfway = surfaceOver({ ...verified, mfaVerified: false });
    expect([
      await codeOf(calls[name](anonymous.caller)),
      await codeOf(calls[name](halfway.caller)),
    ]).toEqual(['UNAUTHENTICATED', 'MFA_REQUIRED']);
    expect([...anonymous.reached, ...halfway.reached]).toEqual([]);
  });

  it.each([
    ['create', 'discount.created', { after: KEPT }],
    ['replace', 'discount.replaced', { before: { ...KEPT, percent: 20 }, after: KEPT }],
    ['end', 'discount.ended', { after: KEPT }],
    ['switch', 'discount.turned_off', { after: KEPT }],
  ] as const)(
    '%s is counted and audited with its reason and the terms',
    async (name, action, kept) => {
      const { caller, written, limits } = surfaceOver(verified);
      await expect(calls[name](caller)).resolves.toEqual(ITEM);
      expect(written).toEqual([
        {
          adminId: ADMIN,
          action,
          targetType: 'admin',
          targetId: ADMIN,
          reason: REASON,
          ...kept,
        },
      ]);
      expect(limits.filter((one) => one.includes('rate_limit_pricing_action'))).toHaveLength(1);
    },
  );

  it.each([
    ['list', 'discounts.listed'],
    ['preview', 'discounts.previewed'],
  ] as const)('%s is a read: audited, not counted', async (name, action) => {
    const { caller, written, limits } = surfaceOver(verified);
    await calls[name](caller);
    expect(written).toEqual([{ adminId: ADMIN, action, targetType: 'admin', targetId: ADMIN }]);
    expect(limits.filter((one) => one.includes('rate_limit_pricing_action'))).toEqual([]);
  });
});
