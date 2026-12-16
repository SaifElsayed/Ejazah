// 006:T066 of specs/006-programme (the country batch; FR-805, FR-808, FR-809, FR-810, FR-817; ADR 0031
// D3, D4; R-SEC-8): what a caller cannot reach of the country batch, over the composed services.
//
// - EVERY PRICING ACT, read from `adminRouter` so a later one is attacked too: the rates, the
//   countries, a user's country, the discounts, and the pounds an order brought, recorded or corrected
//   (FR-813). A student's and a teacher's real bearer tokens name no administrator's session, and one
//   whose second factor has not passed is refused; a verified one is let in, so the refusals are not a
//   refusal of everything. None of them is on the user surface. (A signed-out, a lapsed or a disabled administrator's token resolves to no session:
//   `admin-session.service.spec.ts`.)
// - ANOTHER'S QUOTE, in both directions: a stranger's calls on a priced programme, of either role and
//   gender, answer as on one that never existed; its own teacher reads neither its country nor price.
// - A FORGED `x-pricing-country` after the price is frozen moves no amount, shown or charged; nor does
//   a country an administrator sets later. A forged `test` country is none to a server in `live` mode.
//
// `procedure-harness.ts` attacks each of these user procedures on programmes with no quote.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashLookupToken } from '../../apps/api/src/platform/crypto/hashing.js';
import type { RateLimiter } from '../../apps/api/src/platform/guards/rate-limit.guard.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import { adminRouter } from '../../apps/api/src/surfaces/admin.router.js';
import { appRouter } from '../../apps/api/src/surfaces/app.router.js';
import { type AdminSession, createAdminContext } from '../../apps/api/src/surfaces/context.js';
import { createAdminCallerFactory, toErrorShape } from '../../apps/api/src/surfaces/procedures.js';
import { unusedAdminServices } from '../../apps/api/src/surfaces/services.fixtures.js';
import type { Gender } from '../db-integrity/confirmation-world.js';
import { type PricingWorld, pricingWorld } from '../db-integrity/pricing-world.js';
import { discoverySurface } from './discovery-world.js';
import { directions, expectAnswersAsNonexistent } from './procedure-harness.js';

let world: PricingWorld;
beforeAll(async () => {
  world = await pricingWorld();
});
afterAll(() => world.close());

const key = () => `reach-${randomUUID()}`;

/** The refusal's code and first cause as the client receives them, or `answered`. */
async function refusalOf(call: Promise<unknown>): Promise<string> {
  const error: unknown = await call.then(
    () => undefined,
    (refused: unknown) => refused,
  );
  if (error === undefined) return 'answered';
  const { body } = toErrorShape(error as Parameters<typeof toErrorShape>[0]);
  return [body.code, body.details?.[0]?.code].filter((part) => part !== undefined).join(':');
}

/** An administrator of the spec's own. */
async function administrator(): Promise<string> {
  const at = new Date();
  const { id } = await world.database.adminUser.create({
    data: {
      email: `probe-admin-${randomUUID()}@example.invalid`,
      passwordHash: 'probe-hash',
      passwordSetAt: at,
      mfaSecretEncrypted: Buffer.from('probe'),
      mfaEnrolledAt: at,
      displayName: 'Probe administrator',
      isActive: true,
    },
    select: { id: true },
  });
  return id;
}

describe('every pricing act is an administrator’s with the right (FR-809, FR-810, FR-813, FR-817)', () => {
  const PRICING = /^((exchangeRates|pricingCountries|discounts)\.|payouts\.\w+Received$)/;
  const acts = Object.keys(adminRouter._def.procedures).filter((path) => PRICING.test(path));
  const callerOf = createAdminCallerFactory(adminRouter);

  /** The act at `path` as the panel's surface meets a request of `session`, with no input. */
  function call(path: string, session: AdminSession | null): Promise<string> {
    const caller = callerOf(
      createAdminContext({
        session,
        log: createLogger({ level: 'fatal' }),
        administration: {} as never,
        services: unusedAdminServices,
        rateLimiter: { check: async () => undefined } as unknown as RateLimiter,
        clientAddress: '203.0.113.66',
      }),
    );
    const procedure = path
      .split('.')
      .reduce<unknown>((at, name) => (at as Record<string, unknown>)[name], caller);
    return refusalOf((procedure as (input: unknown) => Promise<unknown>)(undefined));
  }

  it('they are the panel’s alone, the pounds received among them', () => {
    const namespaces = new Set(acts.map((path) => path.split('.')[0]));
    expect([...namespaces].sort()).toEqual([
      'discounts',
      'exchangeRates',
      'payouts',
      'pricingCountries',
    ]);
    expect(acts.filter((path) => path.startsWith('payouts.')).sort()).toEqual([
      'payouts.correctReceived',
      'payouts.recordReceived',
    ]);
    const shared = Object.keys(appRouter._def.procedures).filter((path) => PRICING.test(path));
    expect(shared).toEqual([]);
  });

  it('refuses a student’s and a teacher’s token, and an unverified second factor', async () => {
    const pair = await (await discoverySurface()).programmePair('female');
    const administratorOf = async (token: string) => {
      const found = await world.database.adminSession.findUnique({
        where: { tokenHash: hashLookupToken(token) },
        select: { id: true, adminId: true },
      });
      return found === null ? null : { ...found, sessionId: found.id, mfaVerified: true };
    };
    const own = { adminId: await administrator(), sessionId: randomUUID() };
    const callers = {
      student: [await administratorOf(pair.student.accessToken), 'UNAUTHENTICATED'],
      teacher: [await administratorOf(pair.teacher.accessToken), 'UNAUTHENTICATED'],
      'second factor not passed': [{ ...own, mfaVerified: false }, 'MFA_REQUIRED'],
      // Let in: refused for its empty input, or by the services this spec does not bind.
      verified: [{ ...own, mfaVerified: true }, 'let in'],
    } as const;
    const seen: Record<string, string> = {};
    const expected: Record<string, string> = {};
    for (const [who, [session, code]] of Object.entries(callers)) {
      for (const path of acts) {
        const answer = await call(path, session);
        const letIn = who === 'verified' && /^(VALIDATION_FAILED|INTERNAL)/.test(answer);
        seen[`${who}: ${path}`] = letIn ? 'let in' : answer;
        expected[`${who}: ${path}`] = code;
      }
    }
    expect(seen).toEqual(expected);
  });
});

describe.each(directions)('another’s quote: $name', ({ requester, other }) => {
  /** A programme of `gender` offered in Saudi Arabia, and its parties. */
  async function priced(gender: Gender) {
    const student = await world.student(gender);
    const teacher = await world.teacher(gender);
    const enrollmentId = await world.assessed(student, teacher, 'SA');
    await world.offer(teacher, enrollmentId);
    return { student, teacher: teacher.who, enrollmentId };
  }

  it('answers as one that never existed; its teacher reads neither the country nor the price', async () => {
    const theirs = await priced(other);
    const strangers = [
      await world.student(requester),
      await world.student(other),
      (await world.teacher(requester)).who,
      (await world.teacher(other)).who,
    ];
    for (const stranger of strangers) {
      const caller = world.as(stranger, 'SA;play');
      const reads = [
        (enrollmentId: string): Promise<unknown> => caller.programme.get({ enrollmentId }),
        (enrollmentId: string): Promise<unknown> =>
          caller.programme.timeRequests.nextMonth({ enrollmentId }),
      ];
      const payments = [
        (enrollmentId: string): Promise<unknown> =>
          caller.programme.pay({
            enrollmentId,
            plan: 'in_full',
            saveCard: false,
            idempotencyKey: key(),
          }),
        (enrollmentId: string): Promise<unknown> =>
          caller.programme.renew({ enrollmentId, saveCard: false, idempotencyKey: key() }),
      ];
      for (const call of stranger.role === 'student' ? [...reads, ...payments] : reads) {
        await expectAnswersAsNonexistent(
          () => call(theirs.enrollmentId),
          () => call(randomUUID()),
        );
      }
    }

    const { enrollmentId } = theirs;
    const own = await world.as(theirs.student, 'SA;play').programme.get({ enrollmentId });
    expect(own.offer?.price?.total).toEqual({ currency: 'SAR', amount_minor: 76_000 });
    const teacher = await world.as(theirs.teacher, 'SA;play').programme.get({ enrollmentId });
    expect(teacher.offer).toBeDefined();
    expect(teacher.offer?.price).toBeUndefined();
    const read = JSON.stringify(teacher);
    for (const word of ['SAR', '"SA"', '76000', '74800']) expect(read).not.toContain(word);
  });
});

describe('a forged country (FR-805, FR-808; ADR 0031 D3, D4)', () => {
  it('moves no amount held or frozen in Saudi Arabia, shown or charged', async () => {
    const student = await world.student();
    const teacher = await world.teacher();
    const { holdId, quoted } = await world.held(student, teacher, 'SA;play');
    // An administrator's country is for what is priced afterwards.
    await world.database.pricingCountryOverride.create({
      data: {
        userId: student.userId,
        countryCode: 'EG',
        reason: 'probe',
        setByAdminId: await administrator(),
        setAt: new Date(),
      },
    });
    const forged = world.as(student, 'EG;play');
    world.orders.length = 0;
    const { enrollmentId } = await forged.checkout.pay({ holdId, quoted, idempotencyKey: key() });
    expect(world.orders).toEqual([[1_200, 'SAR']]);
    await world.settle(enrollmentId);
    await world.deliver(enrollmentId);
    await world.offer(teacher, enrollmentId);

    const { offer } = await forged.programme.get({ enrollmentId });
    expect(offer?.price).toMatchObject({
      total: { currency: 'SAR', amount_minor: 76_000 },
      rest: { currency: 'SAR', amount_minor: 74_800 },
    });
    world.orders.length = 0;
    await forged.programme.pay({
      enrollmentId,
      plan: 'monthly',
      saveCard: false,
      idempotencyKey: key(),
    });
    await world.settle(enrollmentId);
    await forged.programme.renew({ enrollmentId, saveCard: false, idempotencyKey: key() });
    expect(world.orders).toEqual([
      [7_600, 'SAR'],
      [7_600, 'SAR'],
    ]);
    const quotes = await world.database.priceQuote.findMany({
      where: { enrollmentId },
      select: { countryCode: true },
    });
    expect(quotes).toEqual([{ countryCode: 'SA' }, { countryCode: 'SA' }]);
  });

  it('a `test` country holds nothing in live mode, and prices in test mode', async () => {
    const student = await world.student();
    const teacher = await world.teacher();
    const hold = (mode: 'test' | 'live') =>
      world.as(student, 'EG;test', mode).checkout.hold({
        packageId: teacher.packageId,
        slotId: teacher.slotId,
        idempotencyKey: key(),
      });
    const holds = () =>
      world.database.slotHold.findMany({
        where: { studentUserId: student.userId },
        select: { countryCode: true },
      });
    expect(await refusalOf(hold('live'))).toContain('country_unknown');
    expect(await holds()).toEqual([]);
    const { summary } = await hold('test');
    expect(summary.price).toEqual({ currency: 'EGP', amount_minor: 7_500 });
    expect(await holds()).toEqual([{ countryCode: 'EG' }]);
  });
});
