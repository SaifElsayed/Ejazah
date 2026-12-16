// 006:T066 of specs/006-programme (the country batch; FR-804, FR-807, FR-810, FR-812; ADR 0031 D2, D5,
// its worked table): $5 a session, a $3 fee, 40 sessions, 4 a month, at 50 EGP, 3.75 SAR and 0.307 KWD
// to the dollar, from the hold to the last month, through the user surface and the payment stand-in
// (`pricing-world.ts`). What is asserted is what the gateway was asked to charge and what the order
// records, each amount a whole number of its currency's smallest units.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type PricingWorld, pricingWorld } from './pricing-world.js';

let world: PricingWorld;
beforeAll(async () => {
  world = await pricingWorld();
});
afterAll(() => world.close());

/** The ADR's table, column by column. */
const TABLE = [
  {
    country: 'EG',
    currency: 'EGP',
    unit: { list: 25_000, paid: 12_500 },
    fee: { list: 15_000, paid: 7_500 },
    total: 500_000,
    rest: 492_500,
    instalmentFee: 900,
    month: { charged: 50_152, last: 50_132 },
    byMonths: 509_000,
  },
  {
    country: 'SA',
    currency: 'SAR',
    unit: { list: 1_900, paid: 1_900 },
    fee: { list: 1_200, paid: 1_200 },
    total: 76_000,
    rest: 74_800,
    instalmentFee: 120,
    month: { charged: 7_600, last: 7_600 },
    byMonths: 77_200,
  },
  {
    country: 'KW',
    currency: 'KWD',
    unit: { list: 1_600, paid: 1_600 },
    fee: { list: 1_000, paid: 1_000 },
    total: 64_000,
    rest: 63_000,
    instalmentFee: 100,
    month: { charged: 6_420, last: 6_220 },
    byMonths: 65_000,
  },
] as const;

/** The enrollment's frozen quote at `stage`: its list and paid amounts. */
const quoteOf = (enrollmentId: string, stage: 'assessment' | 'offer') =>
  world.database.priceQuote.findUniqueOrThrow({
    where: { enrollmentId_stage: { enrollmentId, stage } },
    select: {
      countryCode: true,
      currency: true,
      listUnitMinor: true,
      unitMinor: true,
      totalMinor: true,
    },
  });

/** The enrollment's orders, oldest first. */
const ordersOf = (enrollmentId: string) =>
  world.database.$queryRaw<Readonly<Record<string, unknown>>[]>`
    SELECT kind::text AS kind, status::text AS status, currency::text AS currency,
           charged_minor::int AS charged, instalment_fee_minor::int AS fee
      FROM payments
     WHERE enrollment_id = ${enrollmentId}::uuid
     ORDER BY id`;

const key = () => `worked-${randomUUID()}`;

describe.each(TABLE)('ADR 0031’s worked numbers in $country', (row) => {
  const { country, currency, unit, fee, total, rest, instalmentFee, month, byMonths } = row;
  const header = `${country};play`;
  const money = (units: number) => ({ currency, amount_minor: units });
  const order = (kind: string, charged: number, its = 0) => ({
    kind,
    status: 'paid',
    currency,
    charged,
    fee: its,
  });

  /** The assessment paid and delivered, and the offer of 40 sessions on it. */
  async function offered() {
    const student = await world.student();
    const teacher = await world.teacher();
    world.orders.length = 0;
    const enrollmentId = await world.assessed(student, teacher, country);
    await world.offer(teacher, enrollmentId);
    return { student, enrollmentId };
  }

  it('the assessment, the offer, and the ten months one after the other', async () => {
    const { student, enrollmentId } = await offered();
    expect(world.orders).toEqual([[fee.paid, currency]]);
    expect(await quoteOf(enrollmentId, 'assessment')).toEqual({
      countryCode: country,
      currency,
      listUnitMinor: BigInt(fee.list),
      unitMinor: BigInt(fee.paid),
      totalMinor: BigInt(fee.paid),
    });
    expect(await quoteOf(enrollmentId, 'offer')).toEqual({
      countryCode: country,
      currency,
      listUnitMinor: BigInt(unit.list),
      unitMinor: BigInt(unit.paid),
      totalMinor: BigInt(total),
    });

    const read = await world.as(student, header).programme.get({ enrollmentId });
    expect(read.offer?.price).toMatchObject({
      unit: money(unit.paid),
      total: money(total),
      assessmentPaid: money(fee.paid),
      rest: money(rest),
      months: {
        count: 10,
        month: money(month.charged),
        last: money(month.last),
        total: money(byMonths),
      },
    });

    world.orders.length = 0;
    await world
      .as(student, header)
      .programme.pay({ enrollmentId, plan: 'monthly', saveCard: false, idempotencyKey: key() });
    await world.settle(enrollmentId);
    for (let paid = 2; paid <= 10; paid += 1) {
      await world
        .as(student, header)
        .programme.renew({ enrollmentId, saveCard: false, idempotencyKey: key() });
      await world.settle(enrollmentId);
    }
    const charged = [...Array.from({ length: 9 }, () => month.charged), month.last];
    expect(world.orders).toEqual(charged.map((amount) => [amount, currency]));
    const written = await ordersOf(enrollmentId);
    expect(written).toEqual([
      order('assessment', fee.paid),
      ...charged.map((amount) => order('instalment', amount, instalmentFee)),
    ]);
    // The total by months the offer showed is what was charged.
    expect(written.reduce((sum, { charged: amount }) => sum + Number(amount), 0)).toBe(byMonths);
  });

  it('the rest in full', async () => {
    const { student, enrollmentId } = await offered();
    world.orders.length = 0;
    await world
      .as(student, header)
      .programme.pay({ enrollmentId, plan: 'in_full', saveCard: false, idempotencyKey: key() });
    await world.settle(enrollmentId);
    expect(world.orders).toEqual([[rest, currency]]);
    expect(await ordersOf(enrollmentId)).toEqual([
      order('assessment', fee.paid),
      order('rest_in_full', rest),
    ]);
    expect(fee.paid + rest).toBe(total);
  });
});
