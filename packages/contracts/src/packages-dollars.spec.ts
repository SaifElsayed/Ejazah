// 006:T058 (FR-804; SRS DEC-148): a programme package is typed in US cents. The EGP shapes of before
// are published, so they stay (R-API-9): an EGP input passes here and the service refuses it by name.
import { describe, expect, it } from 'vitest';

import {
  packagesAveragePriceOutput,
  packagesCreateInput,
  packagesListOutput,
  packagesUpdateInput,
  teacherPackage,
} from './packages.js';

const CREATE = {
  track: 'recitation',
  isActive: true,
  idempotencyKey: 'package-0199d0a0-0000-7000',
} as const;
const USD = { m30_usd_cents: 400, m45_usd_cents: 500, m60_usd_cents: 600 };
const EGP = { m30_piasters: 20_000, m45_piasters: 25_000, m60_piasters: 30_000 };
const UPDATE = { packageId: '0199d0a0-0000-7000-8000-0000000000a1' };
const PACKAGE = {
  id: UPDATE.packageId,
  subject: { id: '0199d0a0-0000-7000-8000-000000000051', nameAr: 'القرآن', nameEn: 'Quran' },
  track: 'recitation',
  isProgramme: true,
  prices: EGP,
  isActive: true,
  activeEnrollmentCount: 0,
  frozen: false,
} as const;

describe('a package’s dollar prices (006:T058, FR-804)', () => {
  it('takes the three in US cents, on a create and on an edit', () => {
    expect(packagesCreateInput.parse({ ...CREATE, usdPrices: USD }).usdPrices).toEqual(USD);
    expect(packagesUpdateInput.parse({ ...UPDATE, usdPrices: USD }).usdPrices).toEqual(USD);
  });

  it.each([
    ['a part of a cent ($5.005)', 500.5],
    ['0', 0],
    ['a negative', -500],
    ['more than 100 dollars (PR #176 r1 Minor 6)', 10_001],
  ])('refuses %s', (_, m45_usd_cents) => {
    const usdPrices = { ...USD, m45_usd_cents };
    expect(packagesUpdateInput.safeParse({ ...UPDATE, usdPrices }).success).toBe(false);
  });

  it('takes 100 dollars, the most', () => {
    const usdPrices = { ...USD, m45_usd_cents: 10_000 };
    expect(packagesUpdateInput.safeParse({ ...UPDATE, usdPrices }).success).toBe(true);
  });

  it('answers a stored price above the cap: the cap is on what is typed alone (006:T073)', () => {
    const usdPrices = { ...USD, m60_usd_cents: 10_001 };
    expect(teacherPackage.parse({ ...PACKAGE, usdPrices })).toMatchObject({ usdPrices });
  });

  it('refuses one beside a count, a length or a total', () => {
    const named = packagesCreateInput.safeParse({ ...CREATE, usdPrices: USD, sessionCount: 4 });
    expect(named.success).toBe(false);
    expect(named.error?.issues.map(({ code }) => code)).toEqual(['custom']);
    expect(packagesCreateInput.safeParse({ ...CREATE, usdPrices: USD }).success).toBe(true);
  });

  it('answers them beside the EGP ones of before, with their equivalents', () => {
    const equivalents = {
      m30: { currency: 'SAR', amount_minor: 1_500 },
      m45: { currency: 'SAR', amount_minor: 1_875 },
      m60: { currency: 'SAR', amount_minor: 2_250 },
    };
    expect(teacherPackage.parse({ ...PACKAGE, usdPrices: USD, equivalents })).toMatchObject({
      prices: EGP,
      usdPrices: USD,
      equivalents,
    });
  });

  it('answers the rates and the shared discounts the editor computes with', () => {
    const pricing = {
      egp_rate_e8: 5_000_000_000,
      own: { currency: 'SAR', rate_e8: 375_000_000 },
      sharedDiscounts: [{ countryCode: 'EG', percent: 50 }],
    };
    expect(packagesListOutput.parse({ published: true, packages: [], pricing })).toEqual({
      published: true,
      packages: [],
      pricing,
    });
  });

  it('answers the average in US cents with its equivalent', () => {
    const answer = {
      averagePerSession_usd_cents: 500,
      averageEquivalent: { currency: 'EGP', amount_minor: 25_000 },
      averagePerSession_piasters: 25_000,
    };
    expect(packagesAveragePriceOutput.parse(answer)).toEqual(answer);
  });
});
