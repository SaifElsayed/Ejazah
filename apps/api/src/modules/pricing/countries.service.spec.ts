// 006:T065 (FR-817): the reason beside who changed a country last. The countries over the real tables
// are `tests/db-integrity/pricing-countries.spec.ts`'.
import { rateOfText } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { createPricingCountriesAdmin } from './countries.service.js';
import type { PricingReasonsPort } from './reasons.port.js';

const ADMIN = '0199d0a0-0000-7000-8000-00000000ad01';
const changed = {
  updatedAt: new Date('2026-12-15T10:00:00Z'),
  updatedByAdminId: ADMIN,
  updatedByAdmin: { displayName: 'سارة' },
};
const never = { updatedAt: new Date(0), updatedByAdminId: null, updatedByAdmin: null };

function countriesOver(reasons?: PricingReasonsPort) {
  const tx = {
    pricingCountry: {
      findMany: async () => [
        { code: 'EG', currency: 'EGP', enabled: true, ...never },
        { code: 'SA', currency: 'SAR', enabled: false, ...changed },
        { code: 'TR', currency: 'TRY', enabled: true, ...changed },
      ],
    },
  } as unknown as Transaction;
  const admin = createPricingCountriesAdmin({
    idempotency: {
      runOn: async (on, _claim, effect) => ({ outcome: await effect(on), replayed: false }),
    },
    gateway: { canCharge: () => true },
    log: { info: () => undefined },
    rates: {
      ratesInForce: async (_tx, asked) => new Map(asked.map((one) => [one, rateOfText('50')])),
    },
    ...(reasons === undefined ? {} : { reasons }),
  });
  return admin.list(tx);
}

describe('the reason of a country’s last change', () => {
  it('is that of the switch it now stands on, one read for the list', async () => {
    const asked: (readonly string[])[] = [];
    const { items } = await countriesOver({
      ofCountries: async (_tx, codes) => {
        asked.push(codes);
        return [
          { code: 'SA', enabled: true, reason: 'رجعت الخدمة' },
          { code: 'SA', enabled: false, reason: 'توقفت الخدمة' },
        ];
      },
      ofDiscounts: async () => [],
    });
    expect(asked).toEqual([['EG', 'SA', 'TR']]);
    const by = { adminId: ADMIN, adminName: 'سارة', changedAt: '2026-12-15T10:00:00.000Z' };
    expect(items.map(({ code, lastChange }) => [code, lastChange])).toEqual([
      ['EG', null],
      ['SA', { ...by, reason: 'توقفت الخدمة' }],
      // No entry answered for it: who and when stand alone.
      ['TR', by],
    ]);
  });

  it('is none where nothing is handed in', async () => {
    const { items } = await countriesOver();
    expect(items[1]?.lastChange).not.toHaveProperty('reason');
  });
});
