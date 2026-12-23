// 006:T062 — the pounds an order in another currency brought, over the real tables (SRS DEC-149; FR-812,
// FR-813; ADR 0031 D6; ERD §15 rule 119): said by the paid event, or recorded by an administrator and
// corrected. The order is 76.00 SAR with 1.20 of fee in it: 1,013.33 EGP make a share of 698.14, 900.00
// one of 620.06. Two administrators at once record one figure; no release is written before it is
// known; the correction rewrites the release not yet paid and is refused once one is.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomBytes, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createPayouts,
  createShareReleaseSweep,
  orderEventsOf,
  ordersAwaitingEgp,
  payoutsStoreOver,
  type ReleaseReads,
} from '../../apps/api/src/modules/payments/index.js';
import type { EnrollmentSessionRow } from '../../apps/api/src/modules/sessions/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import { createPaymentPort } from '../../apps/api/src/platform/ports/payment/index.js';
import {
  type ChargedMinor,
  chargedMinorOf,
  type PaymentPort,
} from '../../apps/api/src/platform/ports/payment/payment.port.js';
import { type Piasters, piasters } from '../../packages/money/src/index.js';
import { addDays } from '../../packages/time/src/index.js';
import { confirmationWorld } from './confirmation-world.js';

let database: Database;

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  await closeDatabase(database);
});

const { world } = confirmationWorld(() => database);
/** Long after the sessions' window. */
const NOW = new Date('2026-12-01T00:00:00Z');
const REASON = 'the gateway’s statement of the day';
const store = payoutsStoreOver({ decrypt: () => '' });
const lines: unknown[][] = [];
const log = { info: (...line: unknown[]) => void lines.push(line) };

async function admin(): Promise<string> {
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
  return id;
}

/** 003:T149 as amended: every month asked renewed, paid before its end was due; or none. */
const renewals =
  (renewed: boolean): ReleaseReads['renewedAmong'] =>
  async (_tx, ids) =>
    new Map(
      renewed
        ? ids.map((id) => [id, { renewedAt: new Date('2026-10-04T12:00:00Z') }] as const)
        : [],
    );

/** A completed package and its order of 76.00 in `currency`: the rows real, the rest handed in. */
async function sold({
  currency = 'SAR',
  status = 'paid',
  missedLast = false,
  renewed = false,
}: {
  readonly currency?: 'SAR' | 'EGP';
  readonly status?: 'created' | 'paid';
  /** The student missed the fourth session, the last. */
  readonly missedLast?: boolean;
  /** 003:T149 as amended: he went on with the same teacher, the next month paid. */
  readonly renewed?: boolean;
} = {}) {
  const w = await world();
  const gatewayOrderId = `probe-order-${randomUUID()}`;
  const gross = currency === 'EGP' ? 7_600 : null;
  const [row] = await database.$queryRaw<{ id: string }[]>`
    INSERT INTO payments (enrollment_id, gateway, gateway_order_id, currency, charged_minor,
                          instalment_fee_minor, gross_piasters, teacher_share_piasters,
                          teacher_share_rate_percent, status, expires_at, updated_at)
    VALUES (${w.enrollmentId}::uuid, 'fake', ${gatewayOrderId}, ${currency}, 7600,
            120, ${gross}, ${gross === null ? null : 5_236}, 70, ${status}::payment_status,
            ${NOW}, now())
    RETURNING id::text AS id`;
  if (row === undefined) throw new Error('no order written');
  const only = <T>(ids: readonly string[], value: T) =>
    new Map(ids.includes(w.enrollmentId) ? [[w.enrollmentId, value]] : []);
  const sessions = Array.from({ length: 4 }, (_, index) => ({
    sequenceNumber: index + 1,
    endsAt: new Date(addDays(new Date('2026-10-01T10:00:00Z'), index)),
    status: missedLast && index === 3 ? 'student_no_show' : 'done',
  })) as unknown as EnrollmentSessionRow[];
  const reads: ReleaseReads = {
    ...store.reads,
    enrollmentsAmong: async (_tx, ids) =>
      only(ids, {
        enrollmentId: w.enrollmentId,
        teacherUserId: w.teacherId,
        studentUserId: w.studentId,
        track: 'recitation' as const,
        status: 'completed' as const,
        sessionCount: 4,
        cancellationReason: null,
        programme: null,
      }),
    sessionsAmong: async (_tx, ids) => only(ids, sessions),
    casesAmong: async () => new Map(),
    openMattersAmong: async () => new Set(),
    makeupsAmong: async () => new Map(),
    renewedAmong: renewals(renewed),
  };
  return { ...w, reads, gatewayOrderId, paymentId: row.id };
}
type Sold = Awaited<ReturnType<typeof sold>>;

/** The payouts over the real store; `gate` runs inside each keyed effect, before it reads. */
function payoutsOver({ reads }: Sold, gate: () => Promise<void> = async () => {}) {
  return createPayouts({
    settings: { read: async (_key, schema) => schema.parse(72) },
    idempotency: {
      runOn: async <T>(
        tx: Transaction,
        _request: unknown,
        effect: (on: Transaction) => Promise<T>,
      ) => {
        await gate();
        return { outcome: await effect(tx), replayed: false };
      },
    } as never,
    store: { ...store, reads },
    log,
  });
}

/** The sweep over this one enrollment's orders. */
const sweep = ({ reads, enrollmentId }: Sold) =>
  createShareReleaseSweep({
    transactions: transactionsOver(database),
    settings: { read: async (_key, schema) => schema.parse(72) },
    log: { info: () => undefined, error: () => undefined, warn: () => undefined },
    pageSize: 10,
    report: (error) => {
      throw error;
    },
    clock: async () => NOW,
    reads,
    ordersAfter: async (tx, after) =>
      after === undefined
        ? ((await reads.shareOrdersOf(tx, [enrollmentId])).get(enrollmentId) ?? [])
        : [],
  }).run();

/** One call on a transaction of its own: 'done', or the refusal's code and cause. */
function settled(work: (tx: Transaction) => Promise<unknown>): Promise<string> {
  return database
    .$transaction((tx: Transaction) => work(tx), { timeout: 30_000 })
    .then(
      () => 'done',
      (error: unknown) =>
        error instanceof DomainError
          ? [error.code, error.details?.[0]?.code].filter(Boolean).join(' ')
          : `error ${(error as { code?: string }).code ?? String(error)}`,
    );
}

const record = (one: Sold, adminId: string, amount: number, payouts = payoutsOver(one)) =>
  settled((tx) =>
    payouts.recordReceived(tx, adminId, {
      paymentId: one.paymentId,
      received_piasters: amount,
      reason: REASON,
      idempotencyKey: randomUUID(),
    }),
  );

const correct = (one: Sold, adminId: string, current: number, amount: number) =>
  settled((tx) =>
    payoutsOver(one).correctReceived(tx, adminId, {
      paymentId: one.paymentId,
      current_piasters: current,
      received_piasters: amount,
      reason: REASON,
      idempotencyKey: randomUUID(),
    }),
  );

/** The order's status, the pounds it brought, the share of them, and who recorded them and why. */
async function orderOf({ paymentId }: Pick<Sold, 'paymentId'>) {
  const [row] = await database.$queryRaw<
    { status: string; pounds: bigint; share: bigint; admin: string; reason: string }[]
  >`
    SELECT status::text AS status, gross_piasters AS pounds, teacher_share_piasters AS share,
           gross_recorded_by_admin_id::text AS admin, gross_recorded_reason AS reason
    FROM payments WHERE id = ${paymentId}::uuid`;
  return row === undefined ? [] : [row.status, row.pounds, row.share, row.admin, row.reason];
}

const releasesOf = ({ enrollmentId }: Sold) =>
  database.teacherShareRelease.findMany({
    where: { enrollmentId },
    select: { id: true, milestone: true, amountPiasters: true },
  });

describe('the pounds an administrator records (FR-813)', () => {
  it('no release falls due before it; 1,013.33 recorded writes a share of 698.14, and what was due goes', async () => {
    const one = await sold();
    const adminId = await admin();

    expect((await sweep(one)).written).toEqual([]);
    expect(await releasesOf(one)).toEqual([]);

    expect(await record(one, adminId, 101_333)).toBe('done');
    expect(await orderOf(one)).toEqual(['paid', 101_333n, 69_814n, adminId, REASON]);

    expect((await sweep(one)).written).toHaveLength(1);
    expect(await releasesOf(one)).toMatchObject([
      { milestone: 'recitation_end', amountPiasters: 69_814n },
    ]);
    expect((await sweep(one)).written).toEqual([]);
  });

  it('two administrators at once record one figure, whole, and the other is told', async () => {
    const one = await sold();
    const [first, second] = [await admin(), await admin()];
    let arrived = 0;
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const payouts = payoutsOver(one, async () => {
      arrived += 1;
      if (arrived === 2) open();
      await gate;
    });

    const answers = await Promise.all([
      record(one, first, 101_333, payouts),
      record(one, second, 90_000, payouts),
    ]);

    expect(answers.toSorted()).toEqual(['CONFLICT already_recorded', 'done']);
    const won = answers[0] === 'done';
    expect(await orderOf(one)).toEqual(
      won ? ['paid', 101_333n, 69_814n, first, REASON] : ['paid', 90_000n, 62_006n, second, REASON],
    );
  });

  it('refuses an order in pounds, one not paid, and one no order has', async () => {
    const adminId = await admin();
    expect(await record(await sold({ currency: 'EGP' }), adminId, 1)).toBe('CONFLICT in_pounds');
    expect(await record(await sold({ status: 'created' }), adminId, 1)).toBe('CONFLICT not_paid');
    const none = { ...(await sold()), paymentId: randomUUID() };
    expect(await record(none, adminId, 1)).toBe('NOT_FOUND');
  });
});

describe('the correction of that record', () => {
  it('rewrites the release not yet paid, 698.14 to 620.06, naming the figure it replaces', async () => {
    const one = await sold();
    const adminId = await admin();
    expect(await correct(one, adminId, 101_333, 90_000)).toBe('CONFLICT not_recorded');
    await record(one, adminId, 101_333);
    await sweep(one);

    expect(await correct(one, adminId, 100_000, 90_000)).toBe('CONFLICT changed_meanwhile');
    expect(await correct(one, adminId, 101_333, 90_000)).toBe('done');

    expect(await orderOf(one)).toEqual(['paid', 90_000n, 62_006n, adminId, REASON]);
    expect(await releasesOf(one)).toMatchObject([
      { milestone: 'recitation_end', amountPiasters: 62_006n },
    ]);
  });

  it('is refused once a release of the order is marked paid, and writes nothing', async () => {
    const one = await sold();
    const adminId = await admin();
    await record(one, adminId, 101_333);
    await sweep(one);
    const [release] = await releasesOf(one);
    await database.teacherShareRelease.update({
      where: { id: release?.id ?? '' },
      data: { markedAt: NOW, markedByAdminId: adminId },
    });

    expect(await correct(one, adminId, 101_333, 90_000)).toBe('CONFLICT release_paid');
    expect(await orderOf(one)).toEqual(['paid', 101_333n, 69_814n, adminId, REASON]);
  });
});

// 003:T149 as amended (the owner, 2026-12-23): the new pounds are computed on what was so when the end
// was released: a renewal paid since does not bring the missed lesson in, and one cancelled since
// does not take it out.
describe('the correction of a month whose last lesson was missed', () => {
  it.each([
    [false, 52_359, 46_503],
    [true, 69_814, 62_006],
  ])('renewed %s when released: %i to %i, whatever came since', async (renewed, before, after) => {
    const one = await sold({ missedLast: true, renewed });
    const adminId = await admin();
    await record(one, adminId, 101_333);
    await sweep(one);
    expect(await releasesOf(one)).toMatchObject([{ amountPiasters: BigInt(before) }]);

    const since: Sold = {
      ...one,
      reads: { ...one.reads, renewedAmong: renewals(!renewed) },
    };
    expect(await correct(since, adminId, 101_333, 90_000)).toBe('done');
    expect(await releasesOf(one)).toMatchObject([{ amountPiasters: BigInt(after) }]);
  });
});

/** «تم الصرف» on one release, naming the amount seen. */
const mark = (one: Sold, adminId: string, releaseId: string, seen: number) =>
  settled(async (tx) => {
    await payoutsOver(one).mark(tx, adminId, {
      releaseId,
      amount_piasters: seen,
      idempotencyKey: randomUUID(),
    });
  });

/** The order's one release once its pounds were recorded and the sweep wrote it: 698.14. */
async function written698(): Promise<{
  readonly one: Sold;
  readonly adminId: string;
  readonly releaseId: string;
}> {
  const one = await sold();
  const adminId = await admin();
  await record(one, adminId, 101_333);
  await sweep(one);
  const [release] = await releasesOf(one);
  return { one, adminId, releaseId: release?.id ?? '' };
}
const markedOf = (releaseId: string) =>
  database.teacherShareRelease.findUniqueOrThrow({
    where: { id: releaseId },
    select: { amountPiasters: true, markedByAdminId: true },
  });
/** Until the database holds `waiters` transactions waiting on another's row. */
async function untilBlocked(waiters = 1n): Promise<void> {
  for (let asked = 0; asked < 100; asked += 1) {
    const [row] = await database.$queryRaw<{ waiting: bigint }[]>`
      SELECT count(*) AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0`;
    if ((row?.waiting ?? 0n) >= waiters) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('nothing waited');
}

describe('006:T065 what the panel reads of it (FR-817)', () => {
  it('a release’s order carries its charge, 698.14 EGP beside 76.00 SAR, and the teacher never reads it', async () => {
    const { one, adminId } = await written698();
    const read = <T>(work: (tx: Transaction) => Promise<T>) => database.$transaction(work);
    const { releases } = await read((tx) => payoutsOver(one).get(tx, adminId, one.teacherId));
    expect(releases.map(({ orders }) => orders)).toEqual([
      [
        {
          paymentId: one.paymentId,
          amount_piasters: 69_814,
          charged: { currency: 'SAR', amount_minor: 7_600 },
        },
      ],
    ]);
    const dues = await read((tx) => payoutsOver(one).teacherDues(tx, one.teacherId));
    expect(dues.releases).toHaveLength(1);
    expect(JSON.stringify(dues)).not.toMatch(/SAR|charged/);
  });

  it('counts the paid orders whose pounds are not recorded, for the home', async () => {
    const count = () => ordersAwaitingEgp(database);
    const before = await count();
    const one = await sold();
    await sold({ status: 'created' });
    await sold({ currency: 'EGP' });
    expect((await count()) - before).toBe(1);
    await record(one, await admin(), 101_333);
    expect((await count()) - before).toBe(0);
  });
});

describe('006:T065 «تم الصرف» names the amount the administrator saw', () => {
  it('after a correction, 698.14 is refused and marks nothing, and 620.06 marks', async () => {
    const { one, adminId, releaseId } = await written698();
    expect(await correct(one, adminId, 101_333, 90_000)).toBe('done');

    expect(await mark(one, adminId, releaseId, 69_814)).toBe('CONFLICT amount_changed');
    expect(await markedOf(releaseId)).toEqual({ amountPiasters: 62_006n, markedByAdminId: null });

    expect(await mark(one, adminId, releaseId, 62_006)).toBe('done');
    expect(await markedOf(releaseId)).toEqual({
      amountPiasters: 62_006n,
      markedByAdminId: adminId,
    });
  });

  it('a mark that waits on a correction finds the amount changed; a correction that waits on a mark is refused whole', async () => {
    const first = await written698();
    let marking: Promise<string> | undefined;
    const corrected = await settled(async (tx) => {
      await payoutsOver(first.one).correctReceived(tx, first.adminId, {
        paymentId: first.one.paymentId,
        current_piasters: 101_333,
        received_piasters: 90_000,
        reason: REASON,
        idempotencyKey: randomUUID(),
      });
      marking = mark(first.one, first.adminId, first.releaseId, 69_814);
      await untilBlocked();
    });
    expect([corrected, await marking]).toEqual(['done', 'CONFLICT amount_changed']);
    expect(await markedOf(first.releaseId)).toEqual({
      amountPiasters: 62_006n,
      markedByAdminId: null,
    });

    const second = await written698();
    let correcting: Promise<string> | undefined;
    const marked = await settled(async (tx) => {
      await payoutsOver(second.one).mark(tx, second.adminId, {
        releaseId: second.releaseId,
        amount_piasters: 69_814,
        idempotencyKey: randomUUID(),
      });
      correcting = correct(second.one, second.adminId, 101_333, 90_000);
      await untilBlocked();
    });
    expect([marked, await correcting]).toEqual(['done', 'CONFLICT release_paid']);
    expect(await markedOf(second.releaseId)).toEqual({
      amountPiasters: 69_814n,
      markedByAdminId: second.adminId,
    });
    expect((await orderOf(second.one)).slice(0, 3)).toEqual(['paid', 101_333n, 69_814n]);
  });

  it('a mark and a correction at once end in one of the two whole states', async () => {
    const { one, adminId, releaseId } = await written698();
    const answers = await Promise.all([
      mark(one, adminId, releaseId, 69_814),
      correct(one, adminId, 101_333, 90_000),
    ]);
    const [, pounds] = await orderOf(one);
    expect([answers, pounds, await markedOf(releaseId)]).toEqual(
      answers[0] === 'done'
        ? [
            ['done', 'CONFLICT release_paid'],
            101_333n,
            { amountPiasters: 69_814n, markedByAdminId: adminId },
          ]
        : [
            ['CONFLICT amount_changed', 'done'],
            90_000n,
            { amountPiasters: 62_006n, markedByAdminId: null },
          ],
    );
  });
});

describe('the pounds the paid event says (FR-812)', () => {
  const gateway = createPaymentPort({
    PAYMENT_GATEWAY: 'fake',
    PAYMENT_MODE: 'test',
    ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  }) as PaymentPort & {
    orderEvent(
      id: string,
      type: 'paid',
      options: { readonly received_piasters?: Piasters },
    ): { rawBody: Buffer; headers: Record<string, string> };
  };
  const paidWith = async (one: Sold, received?: number, reported: Error[] = []) => {
    const warned: unknown[][] = [];
    const events = orderEventsOf({
      database,
      confirmations: { enqueue: async () => undefined },
      notices: {} as never,
      log: { warn: (...line: unknown[]) => void warned.push(line) } as never,
      report: (error) => void reported.push(error),
    });
    // The stand-in's own signed event of an order of this amount, told of the one sold.
    const made = await gateway.createCheckout(
      one.enrollmentId,
      chargedMinorOf('SAR', 7_600),
      'SAR',
      new Date(addDays(new Date(), 1)),
    );
    const { rawBody, headers } = gateway.orderEvent(
      made.gatewayOrderId,
      'paid',
      received === undefined ? {} : { received_piasters: piasters(received) },
    );
    const event = await gateway.verifyAndParseEvent(rawBody, headers);
    if (event?.type !== 'paid') throw new Error('not a paid event');
    await events.record(
      { ...event, gatewayOrderId: one.gatewayOrderId },
      { rawBody, signatureVerifiedAt: NOW, receivedAt: NOW },
    );
    return warned;
  };

  it('writes the share with the payment; with none said the order is paid and its pounds stay unknown', async () => {
    const told = await sold({ status: 'created' });
    await paidWith(told, 90_000);
    expect(await orderOf(told)).toEqual(['paid', 90_000n, 62_006n, null, null]);

    const untold = await sold({ status: 'created' });
    await paidWith(untold);
    expect(await orderOf(untold)).toEqual(['paid', null, null, null, null]);
  });

  /** The gateway's later figure as the order's row keeps it. */
  const gatewayFigure = async ({ paymentId }: Sold) => {
    const [row] = await database.$queryRaw<{ figure: bigint | null }[]>`
      SELECT gateway_gross_piasters AS figure FROM payments WHERE id = ${paymentId}::uuid`;
    return row?.figure;
  };

  it('keeps the gateway’s figure beside the record only where it is another one (FR-813)', async () => {
    const adminId = await admin();
    const [other, same] = [await sold(), await sold()];
    for (const one of [other, same]) await record(one, adminId, 101_333);
    await paidWith(other, 90_000);
    await paidWith(same, 101_333);
    expect([await gatewayFigure(other), await gatewayFigure(same)]).toEqual([90_000n, null]);
    // An administrator takes it: the record is theirs to correct, and the two agree.
    expect(await correct(other, adminId, 101_333, 90_000)).toBe('done');
    expect(await orderOf(other)).toEqual(['paid', 90_000n, 62_006n, adminId, REASON]);
  });

  it('the database refuses the gateway’s figure beside no record, and one of nothing (ERD §15 rule 122)', async () => {
    const write = ({ paymentId }: Sold, figure: number) =>
      database.$executeRaw`
        UPDATE payments SET gateway_gross_piasters = ${figure} WHERE id = ${paymentId}::uuid`;
    const one = await sold();
    await expect(write(one, 90_000)).rejects.toThrow(/payments_gateway_gross_check/);
    await record(one, await admin(), 101_333);
    await expect(write(one, 0)).rejects.toThrow(/payments_gateway_gross_check/);
  });

  it('never overwrites a figure recorded: another one is reported, ids alone, and the record stands', async () => {
    const one = await sold();
    const adminId = await admin();
    await record(one, adminId, 101_333);
    const reported: Error[] = [];

    const warned = await paidWith(one, 90_000, reported);

    expect(await orderOf(one)).toEqual(['paid', 101_333n, 69_814n, adminId, REASON]);
    expect(reported.map(({ name }) => name)).toEqual(['ReceivedAmountDiffersError']);
    expect(JSON.stringify(warned)).not.toMatch(/90000|101333/);
    // A figure the gateway said itself is not an administrator's to correct.
    const told = await sold({ status: 'created' });
    await paidWith(told, 90_000);
    expect(await correct(told, adminId, 90_000, 101_333)).toBe('CONFLICT reported_by_gateway');
  });
});

describe('006:T063 a refund moves both totals, in the order’s currency and in pounds (DEC-151)', () => {
  const gateway = createPaymentPort({
    PAYMENT_GATEWAY: 'fake',
    PAYMENT_MODE: 'test',
    ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  } as Parameters<typeof createPaymentPort>[0]) as PaymentPort & {
    orderEvent(
      gatewayOrderId: string,
      type: 'refunded',
      options: { readonly refunded_minor?: ChargedMinor },
    ): { rawBody: Buffer; headers: Record<string, string> };
  };

  /** The stand-in's signed refund of `minor` (the whole order for none), told of the one sold. */
  const refund = async (one: Sold, minor?: number, currency: 'SAR' | 'EGP' = 'SAR') => {
    const events = orderEventsOf({
      database,
      confirmations: { enqueue: async () => undefined },
      notices: {} as never,
      log: { warn: () => undefined } as never,
      report: () => undefined,
    });
    const made = await gateway.createCheckout(
      one.enrollmentId,
      chargedMinorOf(currency, 7_600),
      currency,
      new Date(addDays(new Date(), 1)),
    );
    const { rawBody, headers } = gateway.orderEvent(
      made.gatewayOrderId,
      'refunded',
      minor === undefined ? {} : { refunded_minor: chargedMinorOf(currency, minor) },
    );
    const event = await gateway.verifyAndParseEvent(rawBody, headers);
    if (event?.type !== 'refunded') throw new Error('not a refund');
    return events
      .record(
        { ...event, gatewayOrderId: one.gatewayOrderId },
        { rawBody, signatureVerifiedAt: NOW, receivedAt: NOW },
      )
      .then(
        () => 'done',
        (error: unknown) => (error instanceof DomainError ? error.code : String(error)),
      );
  };
  const totalsOf = async ({ paymentId }: Sold) => {
    const row = await database.payment.findUniqueOrThrow({
      where: { id: paymentId },
      select: { status: true, refundedMinor: true, refundedPiasters: true },
    });
    return [row.status, row.refundedMinor, row.refundedPiasters];
  };
  const endOf = ({ enrollmentId }: Sold) =>
    database.teacherShareRelease.findMany({
      where: { enrollmentId },
      select: { amountPiasters: true, refundTakenOffPiasters: true },
    });

  it('37.40 of 76.00 SAR: 498.67 of the 1,013.33 EGP, and the end releases 349.07 of 698.14', async () => {
    const one = await sold();
    await record(one, await admin(), 101_333);

    expect(await refund(one, 3_740)).toBe('done');
    expect(await totalsOf(one)).toEqual(['paid', 3_740n, 49_867n]);
    await sweep(one);
    expect(await endOf(one)).toEqual([
      { amountPiasters: 34_907n, refundTakenOffPiasters: 34_907n },
    ]);

    expect(await refund(one, 3_860)).toBe('done');
    expect(await totalsOf(one)).toEqual(['refunded', 7_600n, 101_333n]);
  });

  // 006:T066: each reads the refunds so far under the order's lock, so neither is lost.
  it('two refunds of one order at once are both counted, and the two never pass what was charged', async () => {
    /** Both refunds held at the order's row, then let go together. */
    const both = async (one: Sold, first: number, second: number) => {
      let refunds: Promise<string[]> = Promise.resolve([]);
      await database.$transaction(
        async (tx: Transaction) => {
          await tx.$queryRaw`SELECT id FROM payments WHERE id = ${one.paymentId}::uuid FOR UPDATE`;
          refunds = Promise.all([refund(one, first), refund(one, second)]);
          await untilBlocked(2n);
        },
        { timeout: 30_000 },
      );
      return (await refunds).toSorted();
    };
    const whole = await sold();
    await record(whole, await admin(), 101_333);
    expect(await both(whole, 3_740, 3_860)).toEqual(['done', 'done']);
    expect(await totalsOf(whole)).toEqual(['refunded', 7_600n, 101_333n]);

    const past = await sold();
    await record(past, await admin(), 101_333);
    expect(await both(past, 3_801, 3_801)).toEqual(['VALIDATION_FAILED', 'done']);
    expect((await totalsOf(past)).slice(0, 2)).toEqual(['paid', 3_801n]);
  });

  it('the whole order while its pounds are unknown: refunded, and level once they are recorded', async () => {
    const one = await sold();
    expect(await refund(one)).toBe('done');
    expect(await totalsOf(one)).toEqual(['refunded', 7_600n, 0n]);

    expect(await record(one, await admin(), 101_333)).toBe('done');
    expect(await totalsOf(one)).toEqual(['refunded', 7_600n, 101_333n]);
    expect((await sweep(one)).written).toEqual([]);
  });

  it('an order in pounds refunded before, its total in the pounds’ column alone, is brought level', async () => {
    const one = await sold({ currency: 'EGP' });
    await database.payment.update({
      where: { id: one.paymentId },
      data: { refundedPiasters: 2_000n },
    });
    expect(await refund(one, 1_000, 'EGP')).toBe('done');
    expect(await totalsOf(one)).toEqual(['paid', 3_000n, 3_000n]);
  });

  it('refuses a refund of another currency, and one past what was charged, writing nothing', async () => {
    const one = await sold();
    expect(await refund(one, 1_000, 'EGP')).toBe('VALIDATION_FAILED');
    expect(await refund(one, 3_740)).toBe('done');
    expect(await refund(one, 3_861)).toBe('VALIDATION_FAILED');
    expect(await totalsOf(one)).toEqual(['paid', 3_740n, 0n]);
  });
});
