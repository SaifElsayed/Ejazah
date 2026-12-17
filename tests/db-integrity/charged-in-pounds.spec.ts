// 006:T067 of specs/006-programme (batch A1; SRS DEC-154, FR-PRICE-13; ADR 0032; ERD §15 rule 124): a
// student abroad whose currency the gateway holds no integration for, the pound's alone being there
// (`pricing-world.ts`). ADR 0031's worked prices: 760.00 SAR and 64.000 KWD for forty sessions, at
// 50 EGP, 3.75 SAR and 0.307 KWD to the dollar. What the gateway is asked for, what its events say and
// what the orders keep is in pounds; what the student reads is in his currency. And what the database
// itself refuses of the amount shown.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createPaymentsMonitorService,
  createProgrammeCharges,
  orderEventsOf,
} from '../../apps/api/src/modules/payments/index.js';
import type { Transaction } from '../../apps/api/src/platform/db/prisma.repository.js';
import { type PricingWorld, pricingWorld } from './pricing-world.js';

let world: PricingWorld;
beforeAll(async () => {
  world = await pricingWorld({ charges: ['EGP'] });
});
afterAll(() => world.close());

const key = () => `pounds-${randomUUID()}`;

const ABROAD = [
  {
    country: 'SA',
    currency: 'SAR',
    total: 76_000,
    // 12.00 and 748.00 SAR; 76.00 a month, 1.20 of it the fee: 1,013.33 less the 997.33 of 74.80.
    assessment: { shown: 1_200, pounds: 16_000, fee: 0, share: 11_200 },
    month: { shown: 7_600, pounds: 101_333, fee: 1_600, share: 69_814 },
    rest: { shown: 74_800, pounds: 997_333, fee: 0, share: 698_134 },
    half: { pounds: 498_667, shown: 37_400 },
  },
  {
    country: 'KW',
    currency: 'KWD',
    total: 64_000,
    assessment: { shown: 1_000, pounds: 16_287, fee: 0, share: 11_401 },
    month: { shown: 6_420, pounds: 104_560, fee: 1_628, share: 72_053 },
    rest: { shown: 63_000, pounds: 1_026_059, fee: 0, share: 718_242 },
    half: { pounds: 513_030, shown: 31_500 },
  },
] as const;

/** The enrollment's orders, oldest first, as their rows keep them. */
const ordersOf = (enrollmentId: string) =>
  world.database.$queryRaw<
    {
      id: string;
      status: string;
      currency: string;
      charged: bigint;
      fee: bigint;
      brought: bigint | null;
      share: bigint | null;
      shownCurrency: string | null;
      shown: bigint | null;
    }[]
  >`SELECT id, status::text, currency, charged_minor AS charged, instalment_fee_minor AS fee,
            gross_piasters AS brought, teacher_share_piasters AS share,
            shown_currency AS "shownCurrency", shown_minor AS shown
       FROM payments WHERE enrollment_id = ${enrollmentId}::uuid ORDER BY id`;

const monitored = (paymentId: string) =>
  world.database.$transaction((tx) =>
    createPaymentsMonitorService({
      settings: { read: async () => 20 as never },
    }).get(tx as Transaction, paymentId),
  );

async function offered(country: string) {
  const student = await world.student();
  const teacher = await world.teacher();
  world.orders.length = 0;
  const enrollmentId = await world.assessed(student, teacher, country);
  await world.offer(teacher, enrollmentId);
  return { student, teacher, enrollmentId };
}

describe.each(ABROAD)(
  'a student of $country, the pound’s integration alone',
  ({ country, currency, total, assessment, month, rest, half }) => {
    const header = `${country};play`;
    const order = (one: typeof assessment | typeof month | typeof rest) => ({
      status: 'paid',
      currency: 'EGP',
      charged: BigInt(one.pounds),
      fee: BigInt(one.fee),
      brought: BigInt(one.pounds),
      share: BigInt(one.share),
      shownCurrency: currency,
      shown: BigInt(one.shown),
    });

    it('the assessment and a month are asked for in pounds, their share known at once, his history in his currency', async () => {
      const { student, enrollmentId } = await offered(country);
      expect(world.orders).toEqual([[assessment.pounds, 'EGP']]);
      const asked = world.as(student, header);
      await asked.programme.pay({
        enrollmentId,
        plan: 'monthly',
        saveCard: false,
        quotedTotal: { currency, amount_minor: total },
        idempotencyKey: key(),
      });
      await world.settle(enrollmentId);
      await asked.programme.renew({ enrollmentId, saveCard: false, idempotencyKey: key() });
      await world.settle(enrollmentId);

      expect(world.orders).toEqual([
        [assessment.pounds, 'EGP'],
        [month.pounds, 'EGP'],
        [month.pounds, 'EGP'],
      ]);
      expect(await ordersOf(enrollmentId)).toMatchObject([
        order(assessment),
        order(month),
        order(month),
      ]);

      const { summary } = await asked.checkout.status({ enrollmentId });
      expect(summary.price).toEqual({ currency, amount_minor: total });
      const { offer } = await asked.programme.get({ enrollmentId });
      expect(offer?.price).toMatchObject({
        total: { currency, amount_minor: total },
        assessmentPaid: { currency, amount_minor: assessment.shown },
        rest: { currency, amount_minor: rest.shown },
        months: { month: { currency, amount_minor: month.shown } },
      });
      // No amount named in pounds beside the `_piasters` fields an app of before reads.
      expect(JSON.stringify([summary.price, offer?.price])).not.toContain('EGP');
    });

    it('the rest in full, and half of it refunded: the administrator reads both, the same half of each', async () => {
      const { student, enrollmentId } = await offered(country);
      await world.as(student, header).programme.pay({
        enrollmentId,
        plan: 'in_full',
        saveCard: false,
        idempotencyKey: key(),
      });
      await world.settle(enrollmentId);
      const [, paid] = await ordersOf(enrollmentId);
      expect(paid).toMatchObject(order(rest));

      await world.refunded(paid!.id, half.pounds);
      expect(await monitored(paid!.id)).toMatchObject({
        charged: { currency: 'EGP', amount_minor: rest.pounds },
        refunded_piasters: half.pounds,
        shown: { currency, amount_minor: rest.shown },
        shownRefunded: { currency, amount_minor: half.shown },
      });
      expect(await monitored(paid!.id)).not.toHaveProperty('egpAwaited');
    });

    it('a saved card is charged the same pounds, and keeps the amount shown', async () => {
      const { student, teacher, enrollmentId } = await offered(country);
      await world
        .as(student, header)
        .programme.pay({ enrollmentId, plan: 'monthly', saveCard: false, idempotencyKey: key() });
      await world.settle(enrollmentId);
      await world.database.programmeCard.create({
        data: {
          enrollmentId,
          tokenEncrypted: Buffer.from('probe'),
          last4: '4242',
          brand: 'Visa',
          consentedAt: new Date(),
        },
      });
      const charges = createProgrammeCharges({
        database: world.database,
        payment: world.gateway,
        cipher: { decrypt: () => 'token' },
        gateway: 'fake',
        paymentMode: 'test',
        settings: { read: async () => 10 as never },
        confirmations: { enqueue: async () => undefined },
        notices: { record: async () => undefined },
        log: { info: () => undefined } as never,
      });
      const recorded = await world.database.$transaction((tx) =>
        charges.record(tx as Transaction, {
          enrollmentId,
          teacherUserId: teacher.who.userId,
          instalmentMonth: 2,
          attempt: 0,
          offerTotal_piasters: 0 as never,
          offerSessionCount: 40,
          weeklyTimes: 1,
          assessmentKind: 'paid',
          rates: { teacherSharePercent: 70, assessmentTeacherPercent: 70, halfReleasePercent: 25 },
        }),
      );
      expect(recorded.outcome).toBe('recorded');
      expect((await ordersOf(enrollmentId)).at(-1)).toMatchObject({
        ...order(month),
        status: 'created',
      });
    });

    it('a callback in the currency shown is refused, and nothing of it is recorded', async () => {
      const { student, enrollmentId } = await offered(country);
      await world
        .as(student, header)
        .programme.pay({ enrollmentId, plan: 'in_full', saveCard: false, idempotencyKey: key() });
      const { gatewayOrderId } = await world.database.payment.findFirstOrThrow({
        where: { enrollmentId, status: 'created' },
        select: { gatewayOrderId: true },
      });
      const events = orderEventsOf({
        database: world.database,
        notices: { record: async () => undefined },
        confirmations: { enqueue: async () => undefined },
        log: { info: () => undefined, warn: () => undefined } as never,
        report: () => undefined,
      });
      const at = new Date();
      await expect(
        events.record(
          {
            type: 'paid',
            providerEventId: `probe-${randomUUID()}`,
            gatewayOrderId: gatewayOrderId!,
            charged_minor: rest.shown,
            currency,
          } as never,
          { rawBody: Buffer.from('{}'), signatureVerifiedAt: at, receivedAt: at },
        ),
      ).rejects.toThrow(/does not match its order/);
      expect((await ordersOf(enrollmentId)).at(-1)).toMatchObject({ status: 'created' });
    });
  },
);

describe('a student in Egypt', () => {
  it('pays as before: the order holds no amount shown apart', async () => {
    const { student, enrollmentId } = await offered('EG');
    await world
      .as(student, 'EG;play')
      .programme.pay({ enrollmentId, plan: 'in_full', saveCard: false, idempotencyKey: key() });
    await world.settle(enrollmentId);
    expect(world.orders).toEqual([
      [7_500, 'EGP'],
      [492_500, 'EGP'],
    ]);
    const orders = await ordersOf(enrollmentId);
    expect(orders.map(({ shownCurrency, shown }) => [shownCurrency, shown])).toEqual([
      [null, null],
      [null, null],
    ]);
    expect(await monitored(orders[1]!.id)).not.toHaveProperty('shown');
  });
});

// ERD §15 rule 124, the check `payments_shown_amount_check`.
describe('the amount shown, as the database keeps it', () => {
  const REFUSED = /payments_shown_amount_check/;
  async function anOrder(currency: 'EGP' | 'SAR') {
    const { enrollmentId } = await offered('SA');
    const inPounds = currency === 'EGP';
    const [charged, share] = inPounds ? [101_333, 70_934] : [7_600, 5_320];
    return (shownCurrency: string | null, shown: number | null) =>
      world.database.$executeRaw`
        INSERT INTO payments (enrollment_id, gateway, gateway_order_id, currency, charged_minor,
                              instalment_fee_minor, teacher_share_minor, gross_piasters,
                              teacher_share_piasters, teacher_share_rate_percent,
                              half_release_rate_percent, kind, instalment_month, status, expires_at,
                              shown_currency, shown_minor, updated_at)
        VALUES (${enrollmentId}::uuid, 'fake', ${`probe_${randomUUID()}`}, ${currency}, ${charged}, 0,
                ${share}, ${inPounds ? charged : null}::bigint, ${inPounds ? share : null}::bigint, 70, 25,
                'instalment', 1, 'created', now(), ${shownCurrency}, ${shown}::bigint, now())`;
  }

  it('refuses it on an order that is not in pounds', async () => {
    const write = await anOrder('SAR');
    await expect(write('SAR', 7_600)).rejects.toThrow(REFUSED);
    await expect(write(null, null)).resolves.toBe(1);
  });

  it('refuses half a pair, the pound itself, and less than nothing', async () => {
    const write = await anOrder('EGP');
    await expect(write('SAR', null)).rejects.toThrow(REFUSED);
    await expect(write(null, 7_600)).rejects.toThrow(REFUSED);
    await expect(write('EGP', 101_333)).rejects.toThrow(REFUSED);
    await expect(write('SAR', -1)).rejects.toThrow(REFUSED);
    await expect(write('SAR', 7_600)).resolves.toBe(1);
  });
});
