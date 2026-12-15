// T038 — the webhook's order branch (contracts/gateway.md "The webhook's order branch", R-214, FR-360,
// FR-365, FR-367, analysis G3; ARCHITECTURE §8.1 steps 2 to 4).
//
// Real HTTP to the real route: `createPaymentWebhookRoute`, the payments module's public entry, mounted
// under `PAYMENT_WEBHOOK_PATH` as the application mounts it, over the shared spec database. Every
// event comes from the harness, `tests/support/gateway-stand-in.ts`, for an order the stand-in
// created (SC-302); no case hands the service an event. The queue producer and the error reporting
// are recorders: `confirm-enrollment` is another task's job, so what is asserted is that it is
// enqueued by name with the job id `paymentId`, after the commit (the recorder reads the order's row
// over another connection, which sees committed rows only).
//
// The planted rows (an enrollment and its `payments` row, `created`, carrying an address) are written
// through the integrity harness's builders as the application role; the order's gross is the
// builder's 0, while the stand-in's event reports its own, so an amount the branch computed from the
// row rather than copied from the event differs from the event's. The gateway's amounts are compared
// with the event's body in SQL, and never named here (R-MONEY-6).
//
// The lock order (the note under T038, PR #114's review): the branch takes the enrollment's row before
// the payment's. With the enrollment held by another transaction, the webhook is seen waiting on it,
// and the payment's row can meanwhile be locked NOWAIT: the webhook holds no lock on it yet.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { piasters } from '../../packages/money/src/index';
import {
  createPaymentWebhookRoute,
  PAYMENT_WEBHOOK_PATH,
  refundedOf,
} from '../../apps/api/src/modules/payments/index';
import {
  closeDatabase,
  openDatabase,
  type Database,
} from '../../apps/api/src/platform/db/prisma.repository';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures';
import { createLogger } from '../../apps/api/src/platform/logging/logger';
import {
  createPaymentPort,
  type PaymentConfig,
} from '../../apps/api/src/platform/ports/payment/index';
import type { PaymentPort } from '../../apps/api/src/platform/ports/payment/payment.port';
import { connectAsApplication, type Db, insertRow, makeEnrollment } from '../db-integrity/harness';
import {
  gatewayStandIn,
  type GatewayStandIn,
  type StandInEvent,
  UNREPORTED_AMOUNTS,
} from '../support/gateway-stand-in';

// 005:T016 (rule d): the payment and cancellation pushes' port, which records nothing here.
const NO_PUSH = { record: async () => undefined };

const ENCRYPTION_KEY = randomBytes(32).toString('base64');
const PAY_BY = new Date('2099-01-01T00:00:00Z');
const ADDRESS = Buffer.from('an encrypted hosted-page address');

let db: Db;
let other: Db;
let database: Database;
let server: Server;
let payment: PaymentPort;
let stand: GatewayStandIn;
const lines: string[] = [];
const reported: Error[] = [];

/** One enqueue the branch made, with the order's status as committed when it was made. */
interface Enqueued {
  readonly paymentId: string;
  readonly committedStatus: string | undefined;
}
const enqueued: Enqueued[] = [];
let enqueueFails = false;
let reading: Promise<void> = Promise.resolve();

beforeAll(async () => {
  [db, other] = await Promise.all([connectAsApplication(), connectAsApplication()]);
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 30_000,
  });
  const log = createLogger({
    level: 'info',
    destination: { write: (line) => void lines.push(line) },
  });
  let route: ReturnType<typeof createPaymentWebhookRoute> | undefined;
  server = createServer((request, response) => {
    const url = request.url ?? '/';
    if (route === undefined || !url.startsWith(PAYMENT_WEBHOOK_PATH)) {
      response.statusCode = 404;
      response.end();
      return;
    }
    request.url = url.slice(PAYMENT_WEBHOOK_PATH.length) || '/';
    route(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const config: PaymentConfig = {
    PAYMENT_GATEWAY: 'fake',
    PAYMENT_MODE: 'test',
    ENCRYPTION_KEY,
    API_PUBLIC_ORIGIN: origin,
  };
  payment = createPaymentPort(config);
  route = createPaymentWebhookRoute({
    notices: NO_PUSH,
    database,
    payment,
    log,
    maxBodyBytes: 1_048_576,
    confirmations: {
      enqueue: (paymentId) => {
        if (enqueueFails) return Promise.reject(new Error('the queue is unavailable'));
        // One read at a time on the one connection, as racing deliveries enqueue together.
        const read = reading.then(async () => {
          const { rows } = await other.query<{ status: string }>(
            'SELECT status::text AS status FROM payments WHERE id = $1',
            [paymentId],
          );
          enqueued.push({ paymentId, committedStatus: rows[0]?.status });
        });
        reading = read.catch(() => undefined);
        return read;
      },
    },
    report: (error) => void reported.push(error),
  });
  stand = gatewayStandIn({ origin, config, payment });
}, 60_000);

afterAll(async () => {
  await new Promise((resolve) =>
    server === undefined ? resolve(undefined) : server.close(resolve),
  );
  if (database !== undefined) await closeDatabase(database);
  await Promise.all([db?.end(), other?.end()]);
});

beforeEach(() => {
  enqueued.length = 0;
  reported.length = 0;
  lines.length = 0;
  enqueueFails = false;
});

interface Order {
  readonly gatewayOrderId: string;
  readonly paymentId: string;
  readonly enrollmentId: string;
  readonly holdId: string;
}

/**
 * The order's amount: the one the stand-in's order is created for and the one its `payments` row
 * holds, so the paid event the stand-in reports always matches the row (T056).
 */
const order_piasters = piasters(25_000);

/** An order the stand-in created, its `payments` row `created` with an address, and its active hold. */
async function plantOrder(): Promise<Order> {
  const { gatewayOrderId } = await payment.createCheckout(
    randomUUID(),
    order_piasters,
    'EGP',
    PAY_BY,
  );
  const { enrollmentId, studentId } = await makeEnrollment(db);
  const { rows } = await db.query<{
    slot_id: string;
    package_id: string;
    snapshot_session_count: number;
  }>('SELECT slot_id, package_id, snapshot_session_count FROM enrollments WHERE id = $1', [
    enrollmentId,
  ]);
  const holdId = await insertRow(db, 'slot_holds', {
    slot_id: rows[0]?.slot_id,
    // B29: a hold records the package it is for and that package's session count.
    package_id: rows[0]?.package_id,
    session_count: rows[0]?.snapshot_session_count,
    student_user_id: studentId,
    enrollment_id: enrollmentId,
    expires_at: PAY_BY,
  });
  // Written by SQL, as `confirmation-world.ts` writes it: the amount column is named only in
  // payments (R-MONEY-6).
  const { rows: written } = await db.query<{ id: string }>(
    `INSERT INTO payments (enrollment_id, gateway, gateway_order_id, gross_piasters, currency,
                           status, expires_at, checkout_url_encrypted, updated_at)
     VALUES ($1, 'fake', $2, $3, 'EGP', 'created', $4, $5, now())
     RETURNING id::text AS id`,
    [enrollmentId, gatewayOrderId, order_piasters, PAY_BY, ADDRESS],
  );
  const paymentId = written[0]?.id;
  if (paymentId === undefined) throw new Error('no order written');
  return { gatewayOrderId, paymentId, enrollmentId, holdId };
}

interface OrderRow {
  readonly status: string;
  readonly transaction: string | null;
  readonly address: Buffer | null;
  /** The gateway's transaction id, fee and net equal the paid event's body, compared in SQL. */
  readonly as_reported: boolean | null;
}

/** The order's row; `paid` is the event whose reported values the row is compared with. */
async function orderOf(paymentId: string, paid?: StandInEvent): Promise<OrderRow | undefined> {
  const { rows } = await db.query<OrderRow>(
    `SELECT status::text AS status, gateway_transaction_id AS transaction,
            checkout_url_encrypted AS address,
            CASE WHEN $2::jsonb IS NULL THEN NULL ELSE
              gateway_transaction_id = $2::jsonb ->> 'transaction'
              AND gateway_fee_piasters = ($2::jsonb ->> 'gateway_fee_piasters')::bigint
              AND net_piasters = ($2::jsonb ->> 'net_piasters')::bigint END AS as_reported
       FROM payments WHERE id = $1`,
    [paymentId, paid === undefined ? null : paid.rawBody.toString('utf8')],
  );
  return rows[0];
}

/** Every `payment_events` row of the order, every column. */
async function eventsOf(paymentId: string): Promise<Record<string, unknown>[]> {
  const { rows } = await db.query(
    'SELECT * FROM payment_events WHERE payment_id = $1 ORDER BY created_at, id',
    [paymentId],
  );
  return rows;
}

async function outcomesOf(enrollmentId: string) {
  const { rows } = await db.query<{
    kind: string;
    payment_id: string | null;
    cancellation_reason: string | null;
  }>(
    `SELECT kind::text AS kind, payment_id, cancellation_reason::text AS cancellation_reason
       FROM enrollment_events WHERE enrollment_id = $1 ORDER BY id`,
    [enrollmentId],
  );
  return rows;
}

async function enrollmentAndHold(order: Order) {
  const [enrollment, hold] = await Promise.all([
    db.query<{ status: string; confirmed_at: Date | null }>(
      'SELECT status::text AS status, confirmed_at FROM enrollments WHERE id = $1',
      [order.enrollmentId],
    ),
    db.query<{ released_at: Date | null }>('SELECT released_at FROM slot_holds WHERE id = $1', [
      order.holdId,
    ]),
  ]);
  return { enrollment: enrollment.rows[0], hold: hold.rows[0] };
}

const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

describe('a paid event (FR-360, FR-367, R-214)', () => {
  it('records the event with the hash of its body and no body, moves the order to paid as reported, clears the address, and enqueues confirmation after commit', async () => {
    const order = await plantOrder();
    const event = stand.paid(order.gatewayOrderId);

    expect(await stand.deliver(event)).toBe(200);

    const events = await eventsOf(order.paymentId);
    expect(events).toHaveLength(1);
    // Analysis G3: the row holds the body's hash and no column of it holds the body.
    expect(Object.keys(events[0] ?? {}).sort()).toEqual(
      [
        'created_at',
        'event_type',
        'id',
        'payload_hash',
        'payment_id',
        'provider_event_id',
        'received_at',
        'signature_verified_at',
      ].sort(),
    );
    expect(events[0]).toMatchObject({
      payment_id: order.paymentId,
      provider_event_id: event.providerEventId,
      event_type: 'paid',
      payload_hash: sha256(event.rawBody),
    });
    const body = event.rawBody.toString('utf8');
    for (const value of Object.values(events[0] ?? {})) expect(String(value)).not.toContain(body);

    expect(await orderOf(order.paymentId, event)).toEqual({
      status: 'paid',
      transaction: expect.stringMatching(/^fake_txn_/) as unknown,
      address: null,
      as_reported: true,
    });
    expect(enqueued).toEqual([{ paymentId: order.paymentId, committedStatus: 'paid' }]);
    // The webhook confirms nothing itself: the job does (R-HONEST-1).
    expect(await enrollmentAndHold(order)).toEqual({
      enrollment: { status: 'pending_payment', confirmed_at: null },
      hold: { released_at: null },
    });
    expect(await outcomesOf(order.enrollmentId)).toEqual([]);
    expect(reported).toEqual([]);
  });

  it('reporting no fee and no net, as Paymob’s callback does, records both as NULL and still enqueues confirmation (T056, R-MONEY-5)', async () => {
    const order = await plantOrder();
    const event = stand.paid(order.gatewayOrderId, UNREPORTED_AMOUNTS);

    expect(await stand.deliver(event)).toBe(200);

    const { rows } = await db.query<{ status: string; fee: string | null; net: string | null }>(
      `SELECT status::text AS status, gateway_fee_piasters AS fee, net_piasters AS net
         FROM payments WHERE id = $1`,
      [order.paymentId],
    );
    expect(rows).toEqual([{ status: 'paid', fee: null, net: null }]);
    expect(enqueued).toEqual([{ paymentId: order.paymentId, committedStatus: 'paid' }]);
  });

  it('delivered twice: one row and nothing changed by the second, but confirmation enqueued again (M2)', async () => {
    const order = await plantOrder();
    const event = stand.paid(order.gatewayOrderId);

    expect(await stand.deliverTwice(event)).toEqual([200, 200]);

    expect(await eventsOf(order.paymentId)).toHaveLength(1);
    expect(await orderOf(order.paymentId, event)).toMatchObject({
      status: 'paid',
      as_reported: true,
    });
    expect(enqueued).toEqual([
      { paymentId: order.paymentId, committedStatus: 'paid' },
      { paymentId: order.paymentId, committedStatus: 'paid' },
    ]);
  });

  it('two deliveries racing leave one row and one move', async () => {
    const order = await plantOrder();
    const event = stand.paid(order.gatewayOrderId);

    expect(await Promise.all([stand.deliver(event), stand.deliver(event)])).toEqual([200, 200]);

    expect(await eventsOf(order.paymentId)).toHaveLength(1);
    expect(await orderOf(order.paymentId, event)).toMatchObject({ status: 'paid' });
  });

  it('after a failure or an expiry the gateway reported, still moves the order to paid: the paid event is the gateway’s word', async () => {
    const failedOrder = await plantOrder();
    const expiredOrder = await plantOrder();
    const failed = stand.failed(failedOrder.gatewayOrderId);
    const expired = stand.expired(expiredOrder.gatewayOrderId);
    const paidAfterFailure = stand.paid(failedOrder.gatewayOrderId);
    const paidAfterExpiry = stand.paid(expiredOrder.gatewayOrderId);

    expect(
      await stand.deliverInOrder([failed, paidAfterFailure, expired, paidAfterExpiry]),
    ).toEqual([200, 200, 200, 200]);

    expect(await orderOf(failedOrder.paymentId, paidAfterFailure)).toMatchObject({
      status: 'paid',
      as_reported: true,
    });
    expect(await orderOf(expiredOrder.paymentId, paidAfterExpiry)).toMatchObject({
      status: 'paid',
      as_reported: true,
    });
    expect(enqueued.map(({ paymentId }) => paymentId)).toEqual([
      failedOrder.paymentId,
      expiredOrder.paymentId,
    ]);
  });

  it('enqueues nothing when the queue fails, answers 500, and the gateway’s retry enqueues it (M2)', async () => {
    const order = await plantOrder();
    const event = stand.paid(order.gatewayOrderId);
    enqueueFails = true;

    expect(await stand.deliver(event)).toBe(500);

    // The event and the move were committed before the enqueue was tried.
    expect(await eventsOf(order.paymentId)).toHaveLength(1);
    expect(await orderOf(order.paymentId)).toMatchObject({ status: 'paid' });
    expect(enqueued).toEqual([]);

    enqueueFails = false;
    expect(await stand.deliver(event)).toBe(200);

    expect(await eventsOf(order.paymentId)).toHaveLength(1);
    expect(enqueued).toEqual([{ paymentId: order.paymentId, committedStatus: 'paid' }]);
  });
});

// T056 (the owner's decision of 2026-11-04): a paid event whose amount or currency is not its
// order's moves nothing and is refused, and the difference is reported for a refund from the
// gateway's dashboard, with no personal data.
describe('a paid event that does not match its order (T056)', () => {
  /** Plants an order, then changes its row's amount or currency by SQL, the stand-in's left as created. */
  async function mismatchedOrder(change: 'amount' | 'currency'): Promise<Order> {
    const order = await plantOrder();
    await db.query(
      change === 'amount'
        ? 'UPDATE payments SET gross_piasters = gross_piasters + 1, charged_minor = charged_minor + 1 WHERE id = $1'
        : "UPDATE payments SET currency = 'USD' WHERE id = $1",
      [order.paymentId],
    );
    return order;
  }

  it.each([
    ['amount', { order: 25_001, currency: 'EGP' }],
    ['currency', { order: 25_000, currency: 'USD' }],
  ] as const)(
    'whose %s differs: refused, the order unchanged and nothing recorded or enqueued, the difference reported',
    async (change, ours) => {
      const order = await mismatchedOrder(change);
      const event = stand.paid(order.gatewayOrderId);
      const sent = JSON.parse(event.rawBody.toString('utf8')) as { transaction: string };

      expect(await stand.deliver(event)).toBe(400);

      expect(await orderOf(order.paymentId)).toEqual({
        status: 'created',
        transaction: null,
        address: ADDRESS,
        as_reported: null,
      });
      expect(await eventsOf(order.paymentId)).toEqual([]);
      expect(enqueued).toEqual([]);
      expect(reported).toHaveLength(1);
      expect(reported[0]?.name).toBe('PaidAmountMismatchError');
      expect((reported[0] as Error & { details?: unknown }).details).toEqual({
        gatewayOrderId: order.gatewayOrderId,
        gatewayTransactionId: sent.transaction,
        callback: { amount: 25_000, currency: 'EGP' },
        order: { amount: ours.order, currency: ours.currency },
      });
    },
  );
});

describe('a failed event (FR-365, R-214)', () => {
  it('moves the order to failed, clears the address, appends order_failed with the order, and leaves the hold and the enrollment', async () => {
    const order = await plantOrder();
    const event = stand.failed(order.gatewayOrderId);

    expect(await stand.deliver(event)).toBe(200);

    expect(await eventsOf(order.paymentId)).toMatchObject([
      { event_type: 'failed', payload_hash: sha256(event.rawBody) },
    ]);
    expect(await orderOf(order.paymentId)).toEqual({
      status: 'failed',
      transaction: null,
      address: null,
      as_reported: null,
    });
    expect(await outcomesOf(order.enrollmentId)).toEqual([
      { kind: 'order_failed', payment_id: order.paymentId, cancellation_reason: null },
    ]);
    expect(await enrollmentAndHold(order)).toEqual({
      enrollment: { status: 'pending_payment', confirmed_at: null },
      hold: { released_at: null },
    });
    expect(enqueued).toEqual([]);
  });

  it('delivered twice appends one outcome', async () => {
    const order = await plantOrder();

    expect(await stand.deliverTwice(stand.failed(order.gatewayOrderId))).toEqual([200, 200]);

    expect(await eventsOf(order.paymentId)).toHaveLength(1);
    expect(await outcomesOf(order.enrollmentId)).toHaveLength(1);
  });
});

describe('an expired event (R-214)', () => {
  it('moves the order to expired and clears the address, with no outcome and nothing enqueued', async () => {
    const order = await plantOrder();

    expect(await stand.deliver(stand.expired(order.gatewayOrderId))).toBe(200);

    expect(await orderOf(order.paymentId)).toMatchObject({ status: 'expired', address: null });
    expect(await eventsOf(order.paymentId)).toMatchObject([{ event_type: 'expired' }]);
    expect(await outcomesOf(order.enrollmentId)).toEqual([]);
    expect(enqueued).toEqual([]);
  });
});

describe('monotonic: a paid order moves only to refunded (data-model §3, FR-373)', () => {
  it.each(['failed', 'expired'] as const)(
    'a %s event after paid is recorded and changes nothing',
    async (late) => {
      const order = await plantOrder();
      const paid = stand.paid(order.gatewayOrderId);
      await stand.deliver(paid);
      enqueued.length = 0;

      expect(await stand.deliver(stand[late](order.gatewayOrderId))).toBe(200);

      expect(await orderOf(order.paymentId, paid)).toMatchObject({
        status: 'paid',
        as_reported: true,
      });
      expect((await eventsOf(order.paymentId)).map((row) => row['event_type'])).toEqual([
        'paid',
        late,
      ]);
      expect(await outcomesOf(order.enrollmentId)).toEqual([]);
      expect(enqueued).toEqual([]);
    },
  );

  it('an expired event after failed changes nothing', async () => {
    const order = await plantOrder();

    await stand.deliverInOrder([
      stand.failed(order.gatewayOrderId),
      stand.expired(order.gatewayOrderId),
    ]);

    expect(await orderOf(order.paymentId)).toMatchObject({ status: 'failed' });
    expect(await eventsOf(order.paymentId)).toHaveLength(2);
    expect(await outcomesOf(order.enrollmentId)).toHaveLength(1);
  });
});

// 003:T102 (ADR 0025 D3, SRS DEC-82; Q-2 (a) with its safety net, Q-3 (a)): a refund child adds
// its signed amount to the order's refunded total under the order's lock, only while the order is
// `paid`; the order becomes `refunded` when the total reaches its gross; a total past the gross is
// refused and reported, nothing recorded (T056's precedent). A parent's flag, `refund_reported`,
// adds no money, moves nothing and sets `refund_reported_at` once, with one log line.
describe('a refund (003:T102, DEC-82)', () => {
  interface Refunds {
    readonly status: string;
    readonly refunded: string;
    readonly reported: boolean;
  }

  /** The order's status, its refunded total (as text, a bigint) and whether a flag was reported. */
  async function refundsOf(paymentId: string): Promise<Refunds | undefined> {
    const { rows } = await db.query<Refunds>(
      `SELECT status::text AS status, refunded_piasters::text AS refunded,
              refund_reported_at IS NOT NULL AS reported
         FROM payments WHERE id = $1`,
      [paymentId],
    );
    return rows[0];
  }

  async function reportedAt(paymentId: string): Promise<Date | null | undefined> {
    const { rows } = await db.query<{ at: Date | null }>(
      'SELECT refund_reported_at AS at FROM payments WHERE id = $1',
      [paymentId],
    );
    return rows[0]?.at;
  }

  const typesOf = async (paymentId: string): Promise<unknown[]> =>
    (await eventsOf(paymentId)).map((row) => row['event_type']);

  /** The webhook's log lines with `reason`, parsed. */
  const linesWith = (reason: string): Record<string, unknown>[] =>
    lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line['reason'] === reason);

  /** A planted order the gateway reported paid, the queue's record of it cleared. */
  async function paidOrder(): Promise<Order> {
    const order = await plantOrder();
    expect(await stand.deliver(stand.paid(order.gatewayOrderId))).toBe(200);
    enqueued.length = 0;
    return order;
  }

  it('a partial refund leaves the order paid with its total, and the enrollment counts as refunded (Q-3 (a))', async () => {
    const order = await paidOrder();
    const refund = stand.refunded(order.gatewayOrderId, piasters(7_500));

    expect(await stand.deliver(refund)).toBe(200);

    expect(await refundsOf(order.paymentId)).toEqual({
      status: 'paid',
      refunded: '7500',
      reported: false,
    });
    expect(await typesOf(order.paymentId)).toEqual(['paid', 'refunded']);
    expect(await refundedOf(database, order.enrollmentId)).toBe(true);
    expect(enqueued).toEqual([]);
    expect(reported).toEqual([]);
  });

  it('two partial refunds reaching the gross make the order refunded', async () => {
    const order = await paidOrder();

    expect(
      await stand.deliverInOrder([
        stand.refunded(order.gatewayOrderId, piasters(10_000)),
        stand.refunded(order.gatewayOrderId, piasters(15_000)),
      ]),
    ).toEqual([200, 200]);

    expect(await refundsOf(order.paymentId)).toEqual({
      status: 'refunded',
      refunded: '25000',
      reported: false,
    });
    expect(await typesOf(order.paymentId)).toEqual(['paid', 'refunded', 'refunded']);
  });

  it('a void, the whole order, makes the order refunded with the gross as its total', async () => {
    const order = await paidOrder();

    expect(await stand.deliver(stand.refunded(order.gatewayOrderId, 'whole_order'))).toBe(200);

    expect(await refundsOf(order.paymentId)).toEqual({
      status: 'refunded',
      refunded: '25000',
      reported: false,
    });
  });

  it('a replay adds nothing', async () => {
    const order = await paidOrder();
    const refund = stand.refunded(order.gatewayOrderId, piasters(7_500));

    expect(await stand.deliverTwice(refund)).toEqual([200, 200]);

    expect(await refundsOf(order.paymentId)).toMatchObject({ status: 'paid', refunded: '7500' });
    expect(await typesOf(order.paymentId)).toEqual(['paid', 'refunded']);
  });

  it('a total past the gross is refused and reported, with nothing recorded', async () => {
    const order = await paidOrder();
    await stand.deliver(stand.refunded(order.gatewayOrderId, piasters(20_000)));
    const past = stand.refunded(order.gatewayOrderId, piasters(5_001));

    expect(await stand.deliver(past)).toBe(400);

    expect(await refundsOf(order.paymentId)).toMatchObject({ status: 'paid', refunded: '20000' });
    expect(await typesOf(order.paymentId)).toEqual(['paid', 'refunded']);
    expect(reported).toHaveLength(1);
    expect(reported[0]?.name).toBe('RefundPastOrderError');
    expect((reported[0] as Error & { details?: unknown }).details).toEqual({
      gatewayOrderId: order.gatewayOrderId,
      providerEventId: past.providerEventId,
      refund: 5_001,
      refunded: 20_000,
      order: 25_000,
    });
    expect(linesWith('refund_past_gross')).toEqual([
      expect.objectContaining({
        level: 'warn',
        paymentId: order.paymentId,
        providerEventId: past.providerEventId,
      }),
    ]);
  });

  it('a refund of an order that is not paid is recorded and adds nothing', async () => {
    const order = await plantOrder();

    expect(await stand.deliver(stand.refunded(order.gatewayOrderId, piasters(7_500)))).toBe(200);

    expect(await refundsOf(order.paymentId)).toEqual({
      status: 'created',
      refunded: '0',
      reported: false,
    });
    expect(await typesOf(order.paymentId)).toEqual(['refunded']);
  });

  it('a parent flag after a partial child leaves the order paid, with no second «refunded» on its timeline', async () => {
    const order = await paidOrder();
    await stand.deliver(stand.refunded(order.gatewayOrderId, piasters(7_500)));

    expect(await stand.deliver(stand.refundReported(order.gatewayOrderId))).toBe(200);

    expect(await refundsOf(order.paymentId)).toEqual({
      status: 'paid',
      refunded: '7500',
      reported: true,
    });
    expect(await typesOf(order.paymentId)).toEqual(['paid', 'refunded', 'refund_reported']);
    expect(enqueued).toEqual([]);
  });

  it('the flag sets refund_reported_at once and logs one line of ids and a reason', async () => {
    const order = await paidOrder();
    const first = stand.refundReported(order.gatewayOrderId);

    expect(await stand.deliver(first)).toBe(200);
    const at = await reportedAt(order.paymentId);
    expect(at).toBeInstanceOf(Date);
    expect(await stand.deliverInOrder([first, stand.refundReported(order.gatewayOrderId)])).toEqual(
      [200, 200],
    );

    expect(await reportedAt(order.paymentId)).toEqual(at);
    expect(await refundsOf(order.paymentId)).toMatchObject({ status: 'paid', refunded: '0' });
    expect(await typesOf(order.paymentId)).toEqual(['paid', 'refund_reported', 'refund_reported']);
    const flagged = linesWith('refund_flag_without_amount');
    expect(flagged).toEqual([
      expect.objectContaining({
        level: 'warn',
        paymentId: order.paymentId,
        providerEventId: first.providerEventId,
      }),
    ]);
    expect(Object.keys(flagged[0] ?? {})).not.toContain('gatewayOrderId');
  });

  // The lock claim, red first with the order's lock dropped (mutant M-A7): another transaction holds
  // the order's row FOR NO KEY UPDATE, which lets an event's foreign-key check through but stops
  // FOR UPDATE and the row's update, so both deliveries are seen waiting before either writes.
  it('two refunds of one order at once add both, under the order’s lock', async () => {
    const order = await paidOrder();
    const holder = await connectAsApplication();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM payments WHERE id = $1 FOR NO KEY UPDATE', [
        order.paymentId,
      ]);
      const { rows: holderRows } = await holder.query<{ pid: number }>(
        'SELECT pg_backend_pid() AS pid',
      );
      const deliveries = Promise.all([
        stand.deliver(stand.refunded(order.gatewayOrderId, piasters(7_500))),
        stand.deliver(stand.refunded(order.gatewayOrderId, piasters(5_000))),
      ]);

      await waitersBehind(holderRows[0]?.pid ?? 0, 2);
      await holder.query('COMMIT');

      expect(await deliveries).toEqual([200, 200]);
      expect(await refundsOf(order.paymentId)).toMatchObject({ status: 'paid', refunded: '12500' });
      expect(await typesOf(order.paymentId)).toEqual(['paid', 'refunded', 'refunded']);
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      await holder.end();
    }
  });
});

/** Waits until `count` backends wait on `pid`'s lock, directly or behind one that does. */
async function waitersBehind(pid: number, count: number): Promise<void> {
  for (let look = 0; look < 250; look += 1) {
    const { rows } = await other.query<{ waiting: number }>(
      `WITH direct AS (
         SELECT pid FROM pg_stat_activity
          WHERE $1 = ANY(pg_blocking_pids(pid)) AND wait_event_type = 'Lock')
       SELECT count(*)::int AS waiting FROM pg_stat_activity a
        WHERE a.wait_event_type = 'Lock'
          AND (a.pid IN (SELECT pid FROM direct)
               OR pg_blocking_pids(a.pid) && ARRAY(SELECT pid FROM direct))`,
      [pid],
    );
    if ((rows[0]?.waiting ?? 0) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`fewer than ${String(count)} backends waited behind ${String(pid)}'s lock`);
}

describe('an order no payment row holds (contracts/gateway.md, ERD rule 20)', () => {
  it('is answered 200, written nowhere, enqueues nothing, and is reported without its body', async () => {
    const { gatewayOrderId } = await payment.createCheckout(
      randomUUID(),
      piasters(25_000),
      'EGP',
      PAY_BY,
    );
    const event = stand.paid(gatewayOrderId);

    expect(await stand.deliver(event)).toBe(200);

    const { rows } = await db.query('SELECT 1 FROM payment_events WHERE provider_event_id = $1', [
      event.providerEventId,
    ]);
    expect(rows).toEqual([]);
    expect(enqueued).toEqual([]);
    expect(reported).toHaveLength(1);
    expect(reported[0]?.message).toContain(event.providerEventId);
    expect(lines.map((line) => JSON.parse(line) as Record<string, unknown>)).toContainEqual(
      expect.objectContaining({
        level: 'warn',
        providerEventId: event.providerEventId,
        eventType: 'paid',
      }),
    );
    const body = event.rawBody.toString('utf8');
    for (const text of [...lines, ...reported.map((error) => `${error.message}\n${error.stack}`)]) {
      expect(text).not.toContain(body);
      expect(text).not.toContain(gatewayOrderId);
    }
  });
});

describe('the lock order: the enrollment before the payment (note under T038)', () => {
  it('waits on a held enrollment while holding no lock on the payment, then applies the event', async () => {
    const order = await plantOrder();
    const event = stand.failed(order.gatewayOrderId);
    const holder = await connectAsApplication();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM enrollments WHERE id = $1 FOR UPDATE', [
        order.enrollmentId,
      ]);
      const { rows: holderRows } = await holder.query<{ pid: number }>(
        'SELECT pg_backend_pid() AS pid',
      );
      const delivery = stand.deliver(event);

      const blocked = await blockedBy(holderRows[0]?.pid ?? 0);
      expect(blocked.query).toContain('enrollments');
      await other.query('BEGIN');
      // NOWAIT: refused at once (55P03) if the webhook already held the payment's row.
      await expect(
        other.query('SELECT 1 FROM payments WHERE id = $1 FOR UPDATE NOWAIT', [order.paymentId]),
      ).resolves.toMatchObject({ rowCount: 1 });
      await other.query('ROLLBACK');
      expect(await eventsOf(order.paymentId)).toEqual([]);

      await holder.query('COMMIT');
      expect(await delivery).toBe(200);
      expect(await orderOf(order.paymentId)).toMatchObject({ status: 'failed' });
      expect(await outcomesOf(order.enrollmentId)).toHaveLength(1);
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      await holder.end();
    }
  });
});

/** The backend `pid` blocks, once it is seen waiting on a lock; its query. */
async function blockedBy(pid: number): Promise<{ readonly query: string }> {
  for (let look = 0; look < 250; look += 1) {
    const { rows } = await other.query<{ query: string }>(
      `SELECT query FROM pg_stat_activity
        WHERE $1 = ANY(pg_blocking_pids(pid)) AND wait_event_type = 'Lock'`,
      [pid],
    );
    if (rows[0] !== undefined) return rows[0];
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`no backend waited on ${String(pid)}'s lock`);
}
