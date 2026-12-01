// 006:T025 (B-FA; SRS DEC-115; FR-735 to FR-737, FR-759, FR-760): the administrator surface's
// `freeOffers` namespace as it is served. Every procedure is the administrator kind: each refuses
// an anonymous caller and an unverified second factor, reaching nothing and writing nothing. Each
// signed-in call writes exactly its one audit entry (`free_offers.listed`, `free_offer.started`,
// `free_offer.ended` on the `admin` target with the offer's id and numbers in `after`;
// `free_offer.allowance_returned` and `.allowance_counted_again` on the enrollment with the typed
// reason); a replay writes none. `start` and `end` are counted under `rate_limit_free_offer_switch`,
// 5 per 3600 s per administrator: the sixth call within the window is RATE_LIMITED before the
// transaction opens. What the services decide is `free-offers.service.spec.ts`'. Red first.
import { describe, expect, it } from 'vitest';

import type { AuditRecord } from '../../platform/audit/audit-writer.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { RateLimiter } from '../../platform/guards/rate-limit.guard.js';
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
import { freeOffersAdminRouter } from './free-offers.router.js';
import type { FreeOfferAdmin } from './free-offers.service.js';

const log = createLogger({ level: 'info', destination: { write: () => undefined } });
const router = createAdminRouter({ freeOffers: freeOffersAdminRouter });
const callerFor = createAdminCallerFactory(router);
type Caller = ReturnType<typeof callerFor>;

const ADMIN = '0199d0a0-0000-7000-8000-00000000ad01';
const OFFER = '0199d0a0-0000-7000-8000-0000000000f1';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';
const KEY = 'free-offer-key-0001';
const REASON = 'the teacher cancelled by phone';
const TX = { stand: 'in' };

const OFFER_ITEM = {
  offerId: OFFER,
  track: 'recitation',
  startedAt: '2026-12-01T08:00:00.000Z',
  startedBy: ADMIN,
  endsAt: null,
  endedAt: null,
  endedBy: null,
  endReason: null,
  periodMode: 'days_from_signup',
  periodDays: 7,
  startedWith: { count: 1, everyDays: 1, dailyCap: 20 },
} as const;
const IN_FORCE = { count: 1, everyDays: 1, dailyCap: 20 };
const ENDED = {
  ...OFFER_ITEM,
  endedAt: '2026-12-03T08:00:00.000Z',
  endedBy: ADMIN,
  endReason: 'admin',
} as const;
const CORRECTED = {
  answer: { returnedAt: '2026-12-02T08:00:00.000Z' },
  before: { freeReturnedAt: null, freeReturnReason: null },
  after: { freeReturnedAt: '2026-12-02T08:00:00.000Z', freeReturnReason: 'admin_returned' },
};

const START = {
  track: 'recitation',
  confirmation: 'تشغيل',
  period: { mode: 'days_from_signup', days: 7 },
  idempotencyKey: KEY,
} as const;
const END = { track: 'recitation', confirmation: 'إيقاف', idempotencyKey: KEY } as const;
const ALLOWANCE = { enrollmentId: ENROLLMENT, reason: REASON, idempotencyKey: KEY };

function servicesOver(reached: unknown[][], replayed: boolean): FreeOfferAdmin {
  return {
    list: async (tx, input) => {
      reached.push(['list', tx, input]);
      return { items: [{ ...OFFER_ITEM, extra: 'x' }] } as never;
    },
    start: async (tx, adminId, input) => {
      reached.push(['start', tx, adminId, input]);
      return { outcome: { offer: OFFER_ITEM, inForce: IN_FORCE }, replayed } as never;
    },
    end: async (tx, adminId, input) => {
      reached.push(['end', tx, adminId, input]);
      return { outcome: { offer: ENDED, inForce: IN_FORCE }, replayed } as never;
    },
    returnAllowance: async (tx, adminId, input) => {
      reached.push(['returnAllowance', tx, adminId, input]);
      return { outcome: CORRECTED, replayed } as never;
    },
    countAgain: async (tx, adminId, input) => {
      reached.push(['countAgain', tx, adminId, input]);
      return {
        outcome: { answer: { returnedAt: null }, before: CORRECTED.after, after: CORRECTED.before },
        replayed,
      } as never;
    },
  };
}

interface Surface {
  readonly written: AuditRecord[];
  readonly reached: unknown[][];
  readonly as: (session: AdminSession | null) => Caller;
  readonly verified: () => Caller;
}

function surfaceOver(replayed = false): Surface {
  const reached: unknown[][] = [];
  const freeOffers = servicesOver(reached, replayed);
  const services = new Proxy(unusedAdminServices, {
    get: (target, name, receiver) =>
      name === 'freeOffers' ? freeOffers : Reflect.get(target, name, receiver),
  }) as AdminSurfaceServices;
  const written: AuditRecord[] = [];
  const pending: AuditRecord[] = [];
  const administration = {
    transactions: {
      run: async <T>(work: (tx: typeof TX) => Promise<T>): Promise<T> => {
        pending.length = 0;
        const answer = await work(TX);
        written.push(...pending);
        return answer;
      },
    },
    auditWriter: {
      write: async (_tx: typeof TX, record: AuditRecord) => void pending.push(record),
    },
  };
  const rateLimiter = { check: async () => undefined } as unknown as RateLimiter;
  const as = (session: AdminSession | null) =>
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
    written,
    reached,
    as,
    verified: () => as({ adminId: ADMIN, sessionId: ADMIN, mfaVerified: true }),
  };
}

async function codeOf(call: Promise<unknown>): Promise<string> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (thrown === undefined) throw new Error('expected a refusal');
  return (toErrorShape(thrown as Parameters<typeof toErrorShape>[0]).body as { code: string }).code;
}

const calls = {
  'freeOffers.list': (caller: Caller) => caller.freeOffers.list({}),
  'freeOffers.start': (caller: Caller) => caller.freeOffers.start(START),
  'freeOffers.end': (caller: Caller) => caller.freeOffers.end(END),
  'freeOffers.returnAllowance': (caller: Caller) => caller.freeOffers.returnAllowance(ALLOWANCE),
  'freeOffers.countAgain': (caller: Caller) => caller.freeOffers.countAgain(ALLOWANCE),
} as const;

describe('the administrator kind', () => {
  it.each(Object.keys(calls) as (keyof typeof calls)[])(
    '%s refuses an anonymous caller and an unverified second factor, reaching nothing and writing nothing',
    async (path) => {
      const surface = surfaceOver();
      expect(await codeOf(calls[path](surface.as(null)))).toBe('UNAUTHENTICATED');
      expect(
        await codeOf(
          calls[path](surface.as({ adminId: ADMIN, sessionId: ADMIN, mfaVerified: false })),
        ),
      ).toBe('MFA_REQUIRED');
      expect(surface.reached).toEqual([]);
      expect(surface.written).toEqual([]);
    },
  );
});

describe('freeOffers.list', () => {
  it('reads on the call’s transaction, writes free_offers.listed naming the reader, strips what its schema does not name', async () => {
    const surface = surfaceOver();
    const page = await surface.verified().freeOffers.list({});
    expect(surface.reached).toEqual([['list', TX, {}]]);
    expect(surface.written).toEqual([
      { adminId: ADMIN, action: 'free_offers.listed', targetType: 'admin', targetId: ADMIN },
    ]);
    expect(page.items[0]).not.toHaveProperty('extra');
  });
});

describe('freeOffers.start and .end', () => {
  it('start: the session’s administrator, one free_offer.started entry with the offer and the numbers', async () => {
    const surface = surfaceOver();
    const answer = await surface.verified().freeOffers.start(START);
    expect(surface.reached).toEqual([['start', TX, ADMIN, START]]);
    expect(answer).toEqual(OFFER_ITEM);
    expect(surface.written).toEqual([
      {
        adminId: ADMIN,
        action: 'free_offer.started',
        targetType: 'admin',
        targetId: ADMIN,
        after: {
          offerId: OFFER,
          track: 'recitation',
          periodMode: 'days_from_signup',
          periodDays: 7,
          endsAt: null,
          ...IN_FORCE,
        },
      },
    ]);
  });

  it('end: one free_offer.ended entry with the offer, its end, the numbers it started with and those in force', async () => {
    const surface = surfaceOver();
    await surface.verified().freeOffers.end(END);
    expect(surface.written).toEqual([
      {
        adminId: ADMIN,
        action: 'free_offer.ended',
        targetType: 'admin',
        targetId: ADMIN,
        after: {
          offerId: OFFER,
          track: 'recitation',
          endedAt: ENDED.endedAt,
          startedWith: OFFER_ITEM.startedWith,
          ...IN_FORCE,
        },
      },
    ]);
  });

  it('a replayed start or end writes no entry', async () => {
    const surface = surfaceOver(true);
    await surface.verified().freeOffers.start(START);
    await surface.verified().freeOffers.end(END);
    expect(surface.written).toEqual([]);
  });
});

describe('freeOffers.returnAllowance and .countAgain', () => {
  it('returnAllowance: one entry on the enrollment, the typed reason, the columns before and after', async () => {
    const surface = surfaceOver();
    const answer = await surface.verified().freeOffers.returnAllowance(ALLOWANCE);
    expect(answer).toEqual(CORRECTED.answer);
    expect(surface.written).toEqual([
      {
        adminId: ADMIN,
        action: 'free_offer.allowance_returned',
        targetType: 'enrollment',
        targetId: ENROLLMENT,
        reason: REASON,
        before: CORRECTED.before,
        after: CORRECTED.after,
      },
    ]);
  });

  it('countAgain: one free_offer.allowance_counted_again entry; a replay writes none', async () => {
    const surface = surfaceOver();
    await surface.verified().freeOffers.countAgain(ALLOWANCE);
    expect(surface.written.map(({ action }) => action)).toEqual([
      'free_offer.allowance_counted_again',
    ]);
    const replay = surfaceOver(true);
    await replay.verified().freeOffers.countAgain(ALLOWANCE);
    expect(replay.written).toEqual([]);
  });
});

describe('the switch’s own limit (rate_limit_free_offer_switch, 5 per 3600 s per administrator)', () => {
  it.each(['start', 'end'] as const)(
    '%s: the sixth call within the window is RATE_LIMITED before the transaction opens',
    async (procedure) => {
      const keysRead: string[] = [];
      const counts = new Map<string, number>();
      const rateLimiter = new RateLimiter({
        settings: {
          read: async (key, schema) => {
            keysRead.push(key);
            return schema.parse({ limit: 5, window_seconds: 3600 });
          },
        },
        counter: {
          hit: async (key) => {
            const count = (counts.get(key) ?? 0) + 1;
            counts.set(key, count);
            return count;
          },
        },
        subjectKey: Buffer.alloc(32, 3),
      });
      let transactions = 0;
      const reached: unknown[][] = [];
      const freeOffers = servicesOver(reached, false);
      const context = () =>
        createAdminContext({
          session: { adminId: ADMIN, sessionId: ADMIN, mfaVerified: true },
          log,
          administration: {
            transactions: {
              run: async <T>(work: (tx: Transaction) => Promise<T>): Promise<T> => {
                transactions += 1;
                return work({} as Transaction);
              },
            },
            auditWriter: { write: async () => undefined },
          },
          services: new Proxy(unusedAdminServices, {
            get: (target, name, receiver) =>
              name === 'freeOffers' ? freeOffers : Reflect.get(target, name, receiver),
          }),
          rateLimiter,
          clientAddress: '203.0.113.9',
        });
      const call = () =>
        procedure === 'start'
          ? callerFor(context()).freeOffers.start(START)
          : callerFor(context()).freeOffers.end(END);
      for (let n = 0; n < 5; n += 1) await call();
      expect(await codeOf(call())).toBe('RATE_LIMITED');
      expect(keysRead).toContain('rate_limit_free_offer_switch');
      expect(transactions).toBe(5);
      expect(reached).toHaveLength(5);
    },
  );
});
