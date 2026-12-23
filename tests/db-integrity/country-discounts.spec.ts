// 006:T057 of specs/006-programme (SRS DEC-150, DEC-153; FR-810, FR-814; ERD §15 rules 115 to 118;
// ADR 0031 D4, D7; kernel.md, the discount use's row): the country discounts over the real tables, as
// the application role: the one in force by the database's clock, a limited one's uses taken and given
// back, and the administrators' acts.
//
// Committed worlds of their own (a race needs two transactions), on countries no other spec names, and
// Egypt's row read only. Every discount, use and quote written here is deleted after the run by the
// owner role, which alone may, and before it where a stopped run left some.
//
// Observed red: every case on its own assertion against the stub of `discounts.service.ts` and
// `discounts-admin.service.ts` (wrong answers, nothing written) with booking's ends not calling it; the
// race under the named mutant that takes a use with no lock, restored and `cmp`-checked.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createProgrammeServices,
  createProgrammeWindows,
  type ProgrammeServices,
  releaseHolds,
} from '../../apps/api/src/modules/booking/index';
import {
  checkoutOrdersAmong,
  createProgrammePayee,
  orderStandingsOf,
  paidAdditionsOf,
  programmeOfferAmountsOf,
} from '../../apps/api/src/modules/payments/index';
import {
  createCountryDiscounts,
  createDiscountAdministration,
  type DiscountAdministration,
  giveBackDiscountUses,
  type PaidAdditions,
  takeDiscountUse,
} from '../../apps/api/src/modules/pricing/index';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository';
import { lockRows } from '../../apps/api/src/platform/db/row-lock';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader';
import { addHours, addMinutes } from '../../packages/time/src/index.js';
import { CAIRO, confirmationWorld, LATER, NOW } from './confirmation-world';

const COUNTRIES = ['SD', 'YE', 'DZ', 'LY', 'IQ', 'SY'];
const EGYPT = '01a1231c-0000-7000-8000-000000000301';
const OPTIONS = { maxWait: 5_000, timeout: 20_000 };

let database: Database;
let programmes: ProgrammeServices;
let discounts: DiscountAdministration;
let adminId: string;
const lines: Readonly<Record<string, unknown>>[] = [];
const log = {
  info: (fields: Readonly<Record<string, unknown>>) => lines.push(fields),
  warn: (fields: Readonly<Record<string, unknown>>) => lines.push(fields),
};

const SETTINGS: Record<string, number> = {
  programme_offer_hours: 24,
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 7,
  programme_pay_rest_hours: 48,
  assessment_not_held_answer_hours: 48,
  // 002:T247 (rule d): the hours before a claim's new time its answer closes.
  first_session_lead_hours: 12,
  idempotency_key_ttl_hours: 24,
  admin_list_page_size: 50,
};
const settings: SettingsReader = { read: async (key, schema) => schema.parse(SETTINGS[key]) };

/** Payments' own entry, as the composition roots bind it. */
const paidAdditions: PaidAdditions = paidAdditionsOf;

/** Deletes what this file writes on its countries; the application role may not. */
async function clean(): Promise<void> {
  const owner = new pg.Client({
    connectionString: specDatabaseUrl('DATABASE_URL_OWNER'),
    connectionTimeoutMillis: 5_000,
  });
  await owner.connect();
  try {
    const mine = 'SELECT id FROM country_discounts WHERE country_code = ANY($1)';
    await owner.query(`DELETE FROM price_quotes WHERE discount_id IN (${mine})`, [COUNTRIES]);
    await owner.query(`DELETE FROM discount_uses WHERE discount_id IN (${mine})`, [COUNTRIES]);
    await owner.query('DELETE FROM country_discounts WHERE country_code = ANY($1)', [COUNTRIES]);
  } finally {
    await owner.end();
  }
}

beforeAll(async () => {
  await clean();
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 6,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  const { id } = await database.adminUser.create({
    data: {
      email: `probe-admin-${randomUUID()}@example.invalid`,
      passwordHash: 'probe-hash',
      mfaSecretEncrypted: Buffer.from('probe'),
      displayName: 'Probe administrator',
      isActive: true,
    },
    select: { id: true },
  });
  adminId = id;
  programmes = createProgrammeServices({
    idempotency: new IdempotencyService<Transaction>({
      store: new IdempotencyRepository(database),
      settings,
    }),
    settings,
    amounts: programmeOfferAmountsOf,
    log,
    paidAdditions,
  });
  discounts = createDiscountAdministration({ settings, paidAdditions, log });
});

afterAll(async () => {
  await closeDatabase(database);
  await clean();
});

const { world } = confirmationWorld(() => database);
const run = <T>(work: (tx: Transaction) => Promise<T>): Promise<T> =>
  database.$transaction((tx) => work(tx as Transaction), OPTIONS);

/** A discount the platform bears, written as a row: current in `country` unless closed. */
async function limited(
  countryCode: string,
  maxSubscriptions: number,
  fields: { readonly enabled?: boolean } = {},
): Promise<string> {
  await run(async (tx) => {
    await tx.countryDiscount.updateMany({
      where: { countryCode, closedAt: null },
      data: { closedAt: new Date(), closedByAdminId: adminId },
    });
  });
  const { id } = await database.countryDiscount.create({
    data: {
      countryCode,
      percent: 50,
      bearer: 'platform',
      startsAt: new Date('2026-12-01T00:00:00Z'),
      enabled: fields.enabled ?? true,
      maxSubscriptions,
      maxTopupPiasters: 700_000n,
      createdByAdminId: adminId,
    },
    select: { id: true },
  });
  return id;
}

const take = (enrollmentId: string, discountId: string) =>
  run(async (tx) => {
    await lockRows(tx, 'enrollments', [enrollmentId]);
    return takeDiscountUse(tx, { enrollmentId, discountId }, { paidAdditions, log });
  });

const usesOf = (enrollmentId: string) =>
  database.discountUse.findMany({
    where: { enrollmentId },
    orderBy: { id: 'asc' },
    select: { discountId: true, givenBackAt: true },
  });

const live = (discountId: string) => ({ discountId, givenBackAt: null });
const returned = (discountId: string) => ({ discountId, givenBackAt: expect.any(Date) as Date });

/** A paid order of the enrollment with the platform's addition, as T062 will write it. */
async function paidOrder(
  enrollmentId: string,
  kind: 'assessment' | 'package',
  added: number,
  refunded = false,
): Promise<void> {
  const orderId = `probe-order-${randomUUID()}`;
  await database.$executeRaw`
    INSERT INTO payments (enrollment_id, gateway, gateway_order_id, gross_piasters, currency, status,
                          expires_at, updated_at, kind, teacher_topup_piasters)
    VALUES (${enrollmentId}::uuid, 'fake', ${orderId}, 10000, 'EGP', 'paid',
            ${LATER}, now(), ${kind}::order_kind, ${added})`;
  if (!refunded) return;
  await database.payment.updateMany({
    where: { gatewayOrderId: orderId },
    data: { status: 'refunded', refundedPiasters: 10_000n, refundedMinor: 10_000n },
  });
}

/** An offered programme, its assessment held, whose student may still decline. */
async function offeredProgramme(payPassed = false) {
  const { studentId, teacherId, enrollmentId, holdId } = await world();
  await database.slotHold.update({ where: { id: holdId }, data: { releasedAt: new Date() } });
  await database.enrollment.update({
    where: { id: enrollmentId },
    data: { status: 'confirmed', confirmedAt: NOW, snapshotTrack: 'ijazah_track' },
  });
  const now = await database.$queryRaw<[{ now: Date }]>`SELECT clock_timestamp() AS now`;
  const at = now[0].now;
  const payByAt = new Date(addMinutes(at, payPassed ? -5 : 60));
  await database.programme.create({
    data: {
      enrollmentId,
      state: 'offered',
      track: 'ijazah_track',
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: 25,
      assessmentNotes: 'يحفظ جزء عم',
      offeredAt: new Date(addHours(payByAt, -48)),
      payByAt,
      monthCount: 10,
    },
  });
  await database.session.create({
    data: {
      enrollmentId,
      teacherUserId: teacherId,
      studentUserId: studentId,
      sequenceNumber: 1,
      scheduledDateLocal: new Date('2026-12-01T00:00:00Z'),
      scheduledStartTimeLocal: new Date('1970-01-01T09:00:00Z'),
      timezone: CAIRO,
      scheduledStartAt: new Date(addHours(at, -61)),
      scheduledEndAt: new Date(addHours(at, -60)),
      status: 'done',
    },
  });
  return { studentId, enrollmentId };
}

const decline = (studentId: string, enrollmentId: string) =>
  programmes.cancel(
    studentId,
    { enrollmentId, idempotencyKey: randomUUID() },
    { afterCommit: () => undefined },
  );

async function quote(
  enrollmentId: string,
  stage: 'assessment' | 'offer',
  discountId: string,
  countryCode: string,
): Promise<string> {
  const { id } = await database.priceQuote.create({
    data: {
      enrollmentId,
      stage,
      countryCode,
      currency: 'USD',
      rateE8: 100_000_000n,
      egpRateE8: 5_000_000_000n,
      unitUsdCents: 1_000n,
      unitCount: 1,
      listUnitMinor: 1_000n,
      unitMinor: 500n,
      listTotalMinor: 1_000n,
      totalMinor: 500n,
      discountId,
      discountPercent: 50,
      discountBearer: 'platform',
      frozenAt: new Date(),
    },
    select: { id: true },
  });
  return id;
}

/** The refusal's cause, or the answer's text when it was not refused. */
async function causeOf(call: Promise<unknown>): Promise<string> {
  try {
    return `answered ${JSON.stringify(await call)}`;
  } catch (error: unknown) {
    const details = (error as { details?: readonly { code: string }[] }).details;
    return details?.[0]?.code ?? (error as { code?: string }).code ?? String(error);
  }
}

const { discountOf, sharedDiscounts } = createCountryDiscounts();
const SHARED = {
  percent: 20,
  bearer: 'teacher_and_platform',
  timezone: CAIRO,
  enabled: true,
} as const;
const PLATFORM = {
  percent: 50,
  bearer: 'platform',
  timezone: CAIRO,
  enabled: true,
  maxSubscriptions: 20,
  maxAddition_piasters: 700_000,
  shownMost_piasters: 14_000_000,
} as const;
const reason = 'تجربة الخصم';

describe('the discount in force (FR-810)', () => {
  it('reads Egypt at 50 %, permanent, the teacher sharing it, with no explanation', async () => {
    await expect(run((tx) => discountOf(tx, 'EG'))).resolves.toEqual({
      discountId: EGYPT,
      countryCode: 'EG',
      percent: 50,
      bearer: 'teacher_and_platform',
      explanation: null,
      maxSubscriptions: null,
      maxTopupPiasters: null,
    });
    const shared = await run((tx) => sharedDiscounts(tx));
    expect(shared.map(({ countryCode }) => countryCode)).toContain('EG');
  });

  it('starts and ends a dated discount at its instants', async () => {
    const start = new Date('2027-03-01T00:00:00Z');
    const end = new Date('2027-03-03T00:00:00Z');
    const { id } = await database.countryDiscount.create({
      data: {
        countryCode: 'DZ',
        percent: 10,
        bearer: 'teacher_and_platform',
        startsAt: start,
        endsAt: end,
        enabled: true,
        createdByAdminId: adminId,
      },
      select: { id: true },
    });
    const inForceAt = async (at: Date) => {
      const reads = createCountryDiscounts(() => Promise.resolve(at));
      return {
        one: (await run((tx) => reads.discountOf(tx, 'DZ')))?.discountId ?? null,
        listed: (await run((tx) => reads.sharedDiscounts(tx))).some(
          ({ countryCode }) => countryCode === 'DZ',
        ),
      };
    };
    const on = { one: id, listed: true };
    const off = { one: null, listed: false };
    expect([
      await inForceAt(new Date('2027-02-28T23:59:59.999Z')),
      await inForceAt(start),
      await inForceAt(new Date('2027-03-02T23:59:59.999Z')),
      await inForceAt(end),
    ]).toEqual([off, on, on, off]);
    await database.countryDiscount.update({ where: { id }, data: { enabled: false } });
    await expect(inForceAt(start)).resolves.toEqual(off);
  });
});

describe('a use of a limited discount (FR-814)', () => {
  it('takes one use an enrollment, its package finding its assessment’s', async () => {
    const discountId = await limited('SD', 1);
    const { enrollmentId } = await world();
    await expect(take(enrollmentId, discountId)).resolves.toEqual({ applies: true });
    await expect(take(enrollmentId, discountId)).resolves.toEqual({ applies: true });
    await expect(usesOf(enrollmentId)).resolves.toEqual([live(discountId)]);
  });

  it('writes no use of a discount the teacher shares', async () => {
    const { enrollmentId } = await world();
    await expect(take(enrollmentId, EGYPT)).resolves.toEqual({ applies: true });
    await expect(usesOf(enrollmentId)).resolves.toEqual([]);
  });

  it('gives the last use to one of two transactions; the other waits, then is priced without it', async () => {
    const discountId = await limited('SD', 1);
    const [one, two] = [await world(), await world()];
    let release = (): void => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let taken = (): void => undefined;
    const holding = new Promise<void>((resolve) => {
      taken = resolve;
    });
    const first = run(async (tx) => {
      await lockRows(tx, 'enrollments', [one.enrollmentId]);
      const answer = await takeDiscountUse(
        tx,
        { enrollmentId: one.enrollmentId, discountId },
        { paidAdditions, log },
      );
      taken();
      await released;
      return answer;
    });
    await Promise.race([holding, first]);
    let backend = 0;
    const second = run(async (tx) => {
      const [{ pid }] = await tx.$queryRaw<[{ pid: number }]>`SELECT pg_backend_pid() AS pid`;
      backend = pid;
      await lockRows(tx, 'enrollments', [two.enrollmentId]);
      return takeDiscountUse(
        tx,
        { enrollmentId: two.enrollmentId, discountId },
        { paidAdditions, log },
      );
    });
    let waited = false;
    for (let look = 0; look < 50 && !waited; look += 1) {
      const [row] = await database.$queryRaw<{ waiting: boolean }[]>`
        SELECT coalesce(wait_event_type = 'Lock', false) AS waiting
          FROM pg_stat_activity WHERE pid = ${backend}`;
      waited = row?.waiting === true;
      if (!waited) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    release();
    const answers = await Promise.all([first, second]);
    expect({ waited, answers }).toEqual({
      waited: true,
      answers: [{ applies: true }, { applies: false, cause: 'none_left' }],
    });
    await expect(usesOf(two.enrollmentId)).resolves.toEqual([]);
    expect(lines).toContainEqual({
      enrollmentId: two.enrollmentId,
      discountId,
      reason: 'none_left',
    });
  });

  it('is refused by a discount replaced, ended or turned off since it was read', async () => {
    const discountId = await limited('SD', 5, { enabled: false });
    const { enrollmentId } = await world();
    await expect(take(enrollmentId, discountId)).resolves.toEqual({
      applies: false,
      cause: 'not_in_force',
    });
  });

  it('priced again under another discount, gives the first use back and takes the other', async () => {
    const [first, second] = [await limited('SD', 1), await limited('YE', 1)];
    const { enrollmentId } = await world();
    await take(enrollmentId, first);
    await expect(take(enrollmentId, second)).resolves.toEqual({ applies: true });
    await expect(usesOf(enrollmentId)).resolves.toEqual([returned(first), live(second)]);
  });
});

describe('the unpaid ends give the use back (FR-814)', () => {
  it('once, at the end of an unpaid checkout; a second release gives nothing back', async () => {
    const discountId = await limited('SD', 1);
    const { enrollmentId, holdId } = await world();
    await take(enrollmentId, discountId);
    const release = () =>
      run((tx) =>
        releaseHolds(tx, [holdId], 'expired', {
          at: new Date(addMinutes(LATER, 1)),
          orders: orderStandingsOf,
          notices: { record: () => Promise.resolve() },
        }),
      );
    await release();
    const after = await usesOf(enrollmentId);
    expect(after).toEqual([returned(discountId)]);
    await release();
    await expect(usesOf(enrollmentId)).resolves.toEqual(after);
    const next = await world();
    await expect(take(next.enrollmentId, discountId)).resolves.toEqual({ applies: true });
  });

  it('keeps it where a paid checkout is refused its time', async () => {
    const discountId = await limited('SD', 1);
    const { enrollmentId, holdId } = await world();
    await take(enrollmentId, discountId);
    await paidOrder(enrollmentId, 'package', 5_000);
    const { cancelled } = await run((tx) =>
      releaseHolds(tx, [holdId], 'slot_unavailable', { at: NOW, orders: orderStandingsOf }),
    );
    expect(cancelled).toEqual([{ enrollmentId, reason: 'slot_unavailable' }]);
    await expect(usesOf(enrollmentId)).resolves.toEqual([live(discountId)]);
  });

  it('limit 1, a free assessment, the offer declined: the use is given back', async () => {
    const discountId = await limited('SD', 1);
    const { studentId, enrollmentId } = await offeredProgramme();
    await take(enrollmentId, discountId);
    await decline(studentId, enrollmentId);
    await expect(usesOf(enrollmentId)).resolves.toEqual([returned(discountId)]);
    expect(lines).toContainEqual({ enrollmentId, discountId, reason: 'offer_declined' });
    const next = await world();
    await expect(take(next.enrollmentId, discountId)).resolves.toEqual({ applies: true });
  });

  it('limit 1, a paid assessment, the offer declined: the next student is priced without it', async () => {
    const discountId = await limited('SD', 1);
    const { studentId, enrollmentId } = await offeredProgramme();
    await take(enrollmentId, discountId);
    await paidOrder(enrollmentId, 'assessment', 5_000);
    await decline(studentId, enrollmentId);
    await expect(usesOf(enrollmentId)).resolves.toEqual([live(discountId)]);
    const next = await world();
    await expect(take(next.enrollmentId, discountId)).resolves.toEqual({
      applies: false,
      cause: 'none_left',
    });
  });

  it('limit 1, a refunded assessment, the offer declined: its use stays spent', async () => {
    const discountId = await limited('SD', 1);
    const { studentId, enrollmentId } = await offeredProgramme();
    await take(enrollmentId, discountId);
    await paidOrder(enrollmentId, 'assessment', 5_000, true);
    await decline(studentId, enrollmentId);
    await expect(usesOf(enrollmentId)).resolves.toEqual([live(discountId)]);
    const next = await world();
    await expect(take(next.enrollmentId, discountId)).resolves.toEqual({
      applies: false,
      cause: 'none_left',
    });
  });

  it('an offer expired unpaid gives the use back', async () => {
    const discountId = await limited('SD', 1);
    const { enrollmentId } = await offeredProgramme(true);
    await take(enrollmentId, discountId);
    const windows = createProgrammeWindows({
      transactions: transactionsOver(database),
      settings,
      payee: createProgrammePayee({ paymentMode: 'test', cipher: { decrypt: () => 'rcpt_probe' } }),
      deleteProgrammeCard: () => Promise.resolve(),
      paidAdditions,
      orders: checkoutOrdersAmong,
      log,
    });
    await expect(windows.step(enrollmentId)).resolves.toBe('lapsed');
    await expect(usesOf(enrollmentId)).resolves.toEqual([returned(discountId)]);
  });

  it('keeps the use, and warns, where payments’ entry is not bound', async () => {
    const discountId = await limited('SD', 1);
    const { enrollmentId } = await world();
    await take(enrollmentId, discountId);
    await run((tx) => giveBackDiscountUses(tx, [enrollmentId], 'probe', { log }));
    await expect(usesOf(enrollmentId)).resolves.toEqual([live(discountId)]);
    expect(lines).toContainEqual({ enrollmentIds: [enrollmentId], reason: 'payments_unread' });
  });
});

describe('the administrators’ discounts (FR-810, FR-814)', () => {
  it('creates one with its maker and its product, and reads it in force', async () => {
    const made = await run((tx) =>
      discounts.create(tx, adminId, { countryCode: 'LY', terms: PLATFORM, reason }),
    );
    expect(made).toMatchObject({
      countryCode: 'LY',
      inForce: true,
      limits: { maxSubscriptions: 20, most_piasters: 14_000_000, usesTaken: 0 },
      createdBy: { adminId, displayName: 'Probe administrator' },
      closedAt: null,
    });
    const read = await run((tx) => discountOf(tx, 'LY'));
    expect(read?.discountId).toBe(made.discountId);
  });

  it('leaves one current discount when two administrators create at once', async () => {
    const create = () =>
      causeOf(
        run((tx) => discounts.create(tx, adminId, { countryCode: 'IQ', terms: SHARED, reason })),
      );
    const answers = await Promise.all([create(), create()]);
    expect(answers.filter((answer) => answer === 'discount_exists')).toHaveLength(1);
    expect(
      await database.countryDiscount.count({ where: { countryCode: 'IQ', closedAt: null } }),
    ).toBe(1);
  });

  it('replaces it by a new row, its quotes left as they were', async () => {
    const old = await limited('SY', 5);
    const { enrollmentId } = await world();
    await take(enrollmentId, old);
    const quoteId = await quote(enrollmentId, 'assessment', old, 'SY');
    const before = await database.priceQuote.findUniqueOrThrow({ where: { id: quoteId } });
    const { replaced, opened } = await run((tx) =>
      discounts.replace(tx, adminId, { discountId: old, terms: SHARED, reason }),
    );
    expect(replaced).toMatchObject({ discountId: old, percent: 50, closedBy: { adminId } });
    expect(opened).toMatchObject({ countryCode: 'SY', percent: 20, closedAt: null });
    expect(opened.discountId).not.toBe(old);
    await expect(
      database.priceQuote.findUniqueOrThrow({ where: { id: quoteId } }),
    ).resolves.toEqual(before);
    // The second administrator's replacement of the same discount.
    expect(
      await causeOf(
        run((tx) => discounts.replace(tx, adminId, { discountId: old, terms: SHARED, reason })),
      ),
    ).toBe('discount_closed');
  });

  it('lists its uses, what it priced and its cost: each stage’s additions on paid orders', async () => {
    const discountId = await limited('SY', 5);
    const [one, two] = [await world(), await world()];
    for (const { enrollmentId } of [one, two]) await take(enrollmentId, discountId);
    await quote(one.enrollmentId, 'assessment', discountId, 'SY');
    await quote(one.enrollmentId, 'offer', discountId, 'SY');
    await quote(two.enrollmentId, 'assessment', discountId, 'SY');
    await paidOrder(one.enrollmentId, 'assessment', 5_000);
    await paidOrder(one.enrollmentId, 'package', 70_000);
    // Its package was priced without the discount: that addition is none of this one's.
    await paidOrder(two.enrollmentId, 'assessment', 3_000);
    await paidOrder(two.enrollmentId, 'package', 9_000);
    const { items } = await run((tx) => discounts.list(tx, { countryCode: 'SY' }));
    expect(items[0]).toMatchObject({
      discountId,
      limits: { usesTaken: 2 },
      priced: { assessments: 2, packages: 1 },
      cost_piasters: 78_000,
    });
  });

  it('turns it off, on with its product shown, and ends it', async () => {
    const discountId = await limited('SY', 20);
    const turn = (enabled: boolean, shown?: number) =>
      causeOf(
        run((tx) =>
          discounts.switch(tx, adminId, {
            discountId,
            enabled,
            reason,
            ...(shown === undefined ? {} : { shownMost_piasters: shown }),
          }),
        ),
      );
    expect(await turn(false)).toContain('"enabled":false');
    expect(await turn(false)).toBe('already_off');
    expect(await turn(true)).toBe('most_not_shown');
    expect(await turn(true, 14_000_000)).toContain('"enabled":true');
    const ended = await run((tx) => discounts.end(tx, adminId, { discountId, reason }));
    expect(ended).toMatchObject({ inForce: false, closedBy: { adminId } });
    expect(await turn(false)).toBe('discount_closed');
    await expect(run((tx) => discountOf(tx, 'SY'))).resolves.toBeNull();
  });
});
