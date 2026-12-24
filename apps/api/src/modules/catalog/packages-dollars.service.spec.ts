// 006:T058 (FR-804, FR-704a; SRS DEC-148; ERD section 15 rule 121): the teacher's packages in US cents.
// The worked numbers are ADR 0031's: $5 a session, 50 EGP, 3.75 SAR and 0.307 KWD to the dollar.
import type { PackagesCreateInput, PackagesUpdateInput } from '@ijazah/contracts';
import { money, piasters, rateOfText, usdCents } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { PricingCountryAnswer } from '../pricing/index.js';
import { MemoryPackages, OTHER_TEACHER, SUBJECT, TEACHER, TX } from './packages.fixtures.js';
import { PackagesService } from './packages.service.js';
import { discountStandIn, pricingStandIn, WORKED_RATES } from './pricing.fixtures.js';

const REQUESTER = 'male' as RequesterGender;
const USD = {
  m30_usd_cents: usdCents(400),
  m45_usd_cents: usdCents(500),
  m60_usd_cents: usdCents(600),
};
const EGP = { m30_piasters: 20_000, m45_piasters: 25_000, m60_piasters: 30_000 };
const OLD_EGP = {
  m30_piasters: piasters(15_000),
  m45_piasters: piasters(20_000),
  m60_piasters: piasters(25_000),
};
const SAUDI: PricingCountryAnswer = { payable: true, country: 'SA', currency: 'SAR' };

const DOLLARS = {
  subject: SUBJECT,
  track: 'recitation',
  isProgramme: true,
  usdPrices: USD,
  oldPrices: null,
  isActive: true,
} as const;
/** A package of before the dollars: its EGP prices alone, inactive (rule 121). */
const OLD = { ...DOLLARS, usdPrices: null, oldPrices: OLD_EGP, isActive: false } as const;

const CREATE: PackagesCreateInput = {
  track: 'recitation',
  usdPrices: USD,
  isActive: true,
  idempotencyKey: 'spec-packages-dollars',
};

const settings: SettingsReader = {
  read: async (key, schema) =>
    schema.parse(
      {
        recitation_programme_enabled: 1,
        programme_enabled: 1,
        recitation_assessment_price_egypt_usd_cents: 300,
        recitation_assessment_price_usd_cents: 300,
        price_average_min_teachers: 2,
      }[key],
    ),
};

function world(standIn: Parameters<typeof pricingStandIn>[0] = {}) {
  const memory = new MemoryPackages();
  memory.grant(TEACHER, SUBJECT);
  const pricing = pricingStandIn(standIn);
  const kept: unknown[] = [];
  const service = new PackagesService({
    settings,
    transactions: { run: (work) => work(TX) },
    store: memory,
    use: memory,
    idempotency: {
      run: async (_request, effect) => {
        const answer = await effect(TX);
        kept.push(answer);
        return answer;
      },
    },
    ...pricing,
  });
  return { memory, service, pricing, kept };
}

async function refusalOf(call: Promise<unknown>): Promise<unknown> {
  const thrown: unknown = await call.then(
    () => 'not refused',
    (error: unknown) => error,
  );
  return thrown instanceof DomainError ? { code: thrown.code, details: thrown.details } : thrown;
}
const refusal = (code: string, path: string, detail: string) => ({
  code,
  details: [{ path, code: detail }],
});

describe('a package priced in dollars (FR-804)', () => {
  it('is written in US cents and answered with the published EGP prices at the day’s rate', async () => {
    const { memory, service } = world();
    const answer = await service.create(TEACHER, CREATE);
    expect(memory.all()[0]).toMatchObject({ usdPrices: USD, oldPrices: null });
    expect(answer).toMatchObject({ usdPrices: USD, prices: EGP });
  });

  it('is re-priced in US cents', async () => {
    const { memory, service } = world();
    const id = memory.plant(TEACHER, DOLLARS);
    const usdPrices = { ...USD, m45_usd_cents: 550 };
    await expect(service.update(TEACHER, { packageId: id, usdPrices })).resolves.toMatchObject({
      usdPrices,
      prices: { ...EGP, m45_piasters: 27_500 },
    });
    expect(memory.held(id)).toMatchObject({ usdPrices });
  });

  it('refuses an old app’s EGP prices by name, before any lock, writing nothing', async () => {
    const { memory, service } = world();
    const id = memory.plant(TEACHER, DOLLARS);
    const { usdPrices: _usd, ...withNone } = CREATE;
    const create = { ...withNone, prices: EGP } satisfies PackagesCreateInput;
    const update = { packageId: id, prices: EGP } satisfies PackagesUpdateInput;
    const byName = refusal('VALIDATION_FAILED', 'prices', 'dollar_prices_required');
    expect(await refusalOf(service.create(TEACHER, create))).toEqual(byName);
    // Beside the dollar ones too: an amount is never read in the wrong unit.
    expect(await refusalOf(service.create(TEACHER, { ...CREATE, prices: EGP }))).toEqual(byName);
    expect(await refusalOf(service.update(TEACHER, update))).toEqual(byName);
    expect(memory.log).toEqual([]);
    expect(memory.all()).toHaveLength(1);
  });

  it('keeps nothing that tells the teacher’s country with the create’s answer (ADR 0031 D3)', async () => {
    const { service, kept, pricing } = world({ country: SAUDI });
    await service.create(TEACHER, CREATE);
    expect(kept).toHaveLength(1);
    expect(JSON.stringify(kept)).not.toMatch(/SAR|SA"|equivalents/);
    expect(pricing.asked).toEqual([]);
  });

  it('with no rate for the pound is refused rate_missing, never answered at a guess', async () => {
    const { memory, service } = world({ rates: new Map() });
    expect(await refusalOf(service.create(TEACHER, CREATE))).toEqual(
      refusal('CONFLICT', 'usdPrices', 'rate_missing'),
    );
    memory.plant(TEACHER, DOLLARS);
    expect(await refusalOf(service.list(TEACHER, REQUESTER))).toEqual(
      refusal('CONFLICT', 'usdPrices', 'rate_missing'),
    );
  });
});

describe('a package of before the dollars (FR-804, rule 121)', () => {
  it('is listed with no dollar prices, and with no rate needed', async () => {
    const { memory, service } = world({ rates: new Map() });
    memory.plant(TEACHER, OLD);
    const { packages, pricing } = await service.list(TEACHER, REQUESTER);
    expect(packages).toEqual([
      expect.objectContaining({ isActive: false, prices: { ...OLD_EGP } }),
    ]);
    expect(packages[0]).not.toHaveProperty('usdPrices');
    expect(packages[0]).not.toHaveProperty('equivalents');
    expect(pricing).toBeUndefined();
  });

  it('is not made active without dollar prices, writing nothing', async () => {
    const { memory, service } = world();
    const id = memory.plant(TEACHER, OLD);
    expect(await refusalOf(service.update(TEACHER, { packageId: id, isActive: true }))).toEqual(
      refusal('CONFLICT', 'isActive', 'dollar_prices_required'),
    );
    expect(memory.held(id).isActive).toBe(false);
    expect(memory.log).not.toContain('change');
  });

  it('is made active by the edit that types them, its EGP prices dropped', async () => {
    const { memory, service } = world();
    const id = memory.plant(TEACHER, OLD);
    await expect(
      service.update(TEACHER, { packageId: id, usdPrices: USD, isActive: true }),
    ).resolves.toMatchObject({ isActive: true, usdPrices: USD, prices: EGP });
    expect(memory.held(id)).toMatchObject({ usdPrices: USD, oldPrices: null });
  });
});

describe('the equivalent in the currency of the teacher’s own country (FR-804)', () => {
  it.each([
    ['Egypt', { payable: true, country: 'EG', currency: 'EGP' }, money('EGP', 25_000)],
    ['Saudi Arabia', SAUDI, money('SAR', 1_875)],
    ['Kuwait', { payable: true, country: 'KW', currency: 'KWD' }, money('KWD', 1_535)],
    [
      'Saudi Arabia, turned off',
      { payable: false, cause: 'country_off', country: 'SA', currency: 'SAR' },
      money('SAR', 1_875),
    ],
    [
      'none known',
      { payable: false, cause: 'country_unknown', country: null, currency: null },
      money('EGP', 25_000),
    ],
    [
      'one whose currency has no rate',
      { payable: true, country: 'QA', currency: 'QAR' },
      money('EGP', 25_000),
    ],
  ] as const)('a price of 500 cents for a teacher whose country is %s', async (_, country, m45) => {
    const { memory, service } = world({ country });
    memory.plant(TEACHER, DOLLARS);
    const { packages } = await service.list(TEACHER, REQUESTER);
    expect(packages[0]).toMatchObject({ equivalents: { m45 } });
  });

  it('asks the country of the teacher himself, with the request’s claim', async () => {
    const { service, pricing } = world();
    const claim = { code: 'SA', source: 'play' } as const;
    await service.list(TEACHER, REQUESTER, claim);
    await service.list(TEACHER, REQUESTER);
    expect(pricing.asked).toEqual([
      { userId: TEACHER, claim },
      { userId: TEACHER, claim: null },
    ]);
  });
});

describe('what the editor computes with (FR-804)', () => {
  it('is the pound’s rate, the own currency’s, and the discounts the teacher shares alone', async () => {
    const { service } = world({
      country: SAUDI,
      discounts: [discountStandIn('EG', 50), discountStandIn('SA', 20, 'platform')],
    });
    expect((await service.list(TEACHER, REQUESTER)).pricing).toEqual({
      egp_rate_e8: rateOfText('50'),
      own: { currency: 'SAR', rate_e8: rateOfText('3.75') },
      sharedDiscounts: [{ countryCode: 'EG', percent: 50 }],
    });
  });
});

describe('the average in dollars (FR-704a)', () => {
  const ASKED = { track: 'recitation', sessionDurationMinutes: 45 } as const;
  const THIRD = '0199d0a0-0000-7000-8000-0000000000d3';
  function peers(memory: MemoryPackages): void {
    for (const [teacher, cents] of [
      [OTHER_TEACHER, 400],
      [THIRD, 600],
    ] as const) {
      memory.publish(teacher, REQUESTER);
      memory.plant(teacher, { ...DOLLARS, usdPrices: { ...USD, m45_usd_cents: usdCents(cents) } });
    }
  }

  it('of $4 and $6 is $5, with its equivalent', async () => {
    const { memory, service } = world({ country: SAUDI });
    peers(memory);
    await expect(service.averagePrice(TEACHER, REQUESTER, ASKED)).resolves.toEqual({
      averagePerSession_usd_cents: 500,
      averageEquivalent: money('SAR', 1_875),
      averagePerSession_piasters: 25_000,
      minTeachers: 2,
    });
  });

  it('is in dollars alone while the pound has no rate', async () => {
    const { memory, service } = world({
      rates: new Map([...WORKED_RATES].filter(([currency]) => currency !== 'EGP')),
    });
    peers(memory);
    await expect(service.averagePrice(TEACHER, REQUESTER, ASKED)).resolves.toEqual({
      averagePerSession_usd_cents: 500,
      minTeachers: 2,
    });
  });
});
