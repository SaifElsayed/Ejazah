// 006:T061 (ERD §15 rules 119 and 120; R-MONEY-8): every production writer of an order gives what it
// charges itself, its fee and its split. The trigger `payments_egp_charged` fills a missing charge for
// an order in pounds, for a build from before the column; here a writer that leaned on it would pass
// the database, so this file fails instead: on the columns each insert hands over, and on a third one.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { money, piasters } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { insertOrder, insertZeroOrder } from './checkout.repository.js';
import { insertAutomaticOrder } from './payments.repository.js';
import { orderAmountsOf, poundsOrder } from './programme-amounts.js';

const AT = new Date('2026-12-16T10:00:00Z');
const COMMON = {
  enrollmentId: 'e',
  gateway: 'fake',
  expiresAt: AT,
  teacherShareRatePercent: 70,
} as const;

/** The columns an insert hands Prisma. */
async function written(insert: (tx: Transaction) => Promise<unknown>) {
  const rows: Record<string, unknown>[] = [];
  const tx = {
    $queryRaw: async () => [{ now: AT, at: AT }],
    payment: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        rows.push(data);
        return { id: 'p' };
      },
    },
  } as unknown as Transaction;
  await insert(tx);
  expect(rows).toHaveLength(1);
  return rows[0];
}

const SAUDI_MONTH = orderAmountsOf(
  { charged: money('SAR', 7_600), instalmentFee: money('SAR', 120) },
  70,
);
const POUNDS = orderAmountsOf(poundsOrder(piasters(95_000)), 70);
/** 006:T067: the same month charged in pounds, the amount shown kept. */
const SHOWN = orderAmountsOf(
  {
    charged: money('EGP', 101_333),
    instalmentFee: money('EGP', 1_600),
    shown: money('SAR', 7_600),
  },
  70,
);

const inserts = {
  checkout: (amounts: typeof POUNDS) => (tx: Transaction) =>
    insertOrder(tx, {
      ...COMMON,
      ...amounts,
      id: 'p',
      gatewayOrderId: 'fake_1',
      checkoutUrlEncrypted: Uint8Array.from([1]),
      halfReleaseRatePercent: 25,
      kind: 'instalment',
      instalmentMonth: 2,
    }),
  automatic: (amounts: typeof POUNDS) => (tx: Transaction) =>
    insertAutomaticOrder(tx, {
      ...COMMON,
      ...amounts,
      halfReleaseRatePercent: 25,
      instalmentMonth: 2,
      attempt: 0,
      status: 'created',
    }),
};

describe('the writers of an order (006:T061)', () => {
  it.each(Object.entries(inserts))(
    '%s: gives its charge, its fee and its split',
    async (_, insert) => {
      expect(await written(insert(POUNDS))).toMatchObject({
        currency: 'EGP',
        chargedMinor: 95_000n,
        instalmentFeeMinor: 0n,
        teacherShareMinor: 66_500n,
        grossPiasters: 95_000n,
        teacherSharePiasters: 66_500n,
      });
      expect(await written(insert(SAUDI_MONTH))).toMatchObject({
        currency: 'SAR',
        chargedMinor: 7_600n,
        instalmentFeeMinor: 120n,
        teacherShareMinor: 5_236n,
        grossPiasters: null,
        teacherSharePiasters: null,
        shownCurrency: null,
        shownMinor: null,
      });
      expect(await written(insert(SHOWN))).toMatchObject({
        currency: 'EGP',
        grossPiasters: 101_333n,
        shownCurrency: 'SAR',
        shownMinor: 7_600n,
      });
    },
  );

  it('an order of 0 is written paid, of 0, naming no gateway order', async () => {
    const row = await written((tx) =>
      insertZeroOrder(tx, {
        ...COMMON,
        id: 'p',
        currency: 'SAR',
        shown: null,
        halfReleaseRatePercent: 25,
        teacherTopup_piasters: piasters(700_000),
        kind: 'rest_in_full',
      }),
    );
    expect(row).toMatchObject({ status: 'paid', currency: 'SAR', chargedMinor: 0n });
    // 006:T062 (FR-814): nothing is charged, so the platform's addition is all the teacher has of it.
    expect(row).toMatchObject({ teacherTopupPiasters: 700_000n });
    expect(row).not.toHaveProperty('gatewayOrderId');
  });

  it('are three, in the two repositories of payments, and no raw insert beside them', () => {
    const source = path.resolve(import.meta.dirname, '..', '..');
    const files = readdirSync(source, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !/\.(spec|test)\.ts$/.test(file))
      .map((file) => ({
        file: file.replaceAll('\\', '/'),
        text: readFileSync(path.join(source, file), 'utf8'),
      }));
    const writers = files.flatMap(({ file, text }) =>
      [
        ...text.matchAll(
          /\bpayment\s*\.\s*(?:create(?:Many\w*)?|upsert)\s*\(|INSERT\s+INTO\s+"?payments\b/gi,
        ),
      ].map(() => file),
    );
    expect(writers.toSorted()).toEqual([
      'modules/payments/checkout.repository.ts',
      'modules/payments/checkout.repository.ts',
      'modules/payments/payments.repository.ts',
    ]);
  });
});
