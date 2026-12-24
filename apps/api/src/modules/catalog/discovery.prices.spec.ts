// 006:T059 (FR-805, FR-807; ADR 0031 D2) — discovery's prices as the student reads them, over a
// store of two teachers and pricing's stand-ins at the worked rates (50 EGP, 3.75 SAR, 0.307 KWD):
// the student's own currency and no dollar where they can pay, dollars with the cause and no
// discount where they cannot, the price before the discount only where it is explained, one order
// and one cheapest package in every country, and each package's fee its own track's.
import type { Currency, RateE8 } from '@ijazah/money';
import { usdCents } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { VisibleTeacher } from '../identity/index.js';
import type { CountryDiscountInForce, PricingCountryAnswer } from '../pricing/index.js';
import { DiscoveryService } from './discovery.service.js';
import { discountStandIn, pricingStandIn, WORKED_RATES } from './pricing.fixtures.js';

const TX = {} as Transaction;
const MALE = 'male' as RequesterGender;
const CHEAP = '0199d0a0-0000-7000-8000-0000000000a1';
const DEAR = '0199d0a0-0000-7000-8000-0000000000a2';
const STUDENT = { userId: '0199d0a0-0000-7000-8000-0000000000b1', claim: null };
const SUBJECT = { id: '0199d0a0-0000-7000-8000-0000000000c1', nameAr: 'القرآن', nameEn: 'Quran' };

const usd = (m30: number, m45: number, m60: number) => ({
  m30_usd_cents: usdCents(m30),
  m45_usd_cents: usdCents(m45),
  m60_usd_cents: usdCents(m60),
});
const PACKAGES = [
  {
    id: `${CHEAP.slice(0, -2)}d1`,
    teacher: CHEAP,
    track: 'recitation',
    usdPrices: usd(500, 600, 900),
  },
  {
    id: `${CHEAP.slice(0, -2)}d2`,
    teacher: DEAR,
    track: 'ijazah_track',
    usdPrices: usd(700, 800, 1_000),
  },
] as const;

const payable = (country: string, currency: Currency): PricingCountryAnswer => ({
  payable: true,
  country,
  currency,
});
const EXPLAINED = { ar: 'خصم لأهل البلد', en: 'A discount for the country' };

function teacher(id: string): VisibleTeacher {
  return {
    id,
    displayName: 'أحمد',
    gender: 'male',
    photoKey: null,
    bio: 'نبذة',
    qualificationSummary: 'إجازة',
    yearsTeaching: null,
    averageRating: null,
    reviewCount: 0,
  };
}

function world({
  country,
  discounts = [],
  rates,
  fees = { ijazah_track: 300, recitation: 400 },
  egypt = fees,
}: {
  readonly country: PricingCountryAnswer;
  readonly discounts?: readonly CountryDiscountInForce[];
  readonly rates?: ReadonlyMap<Currency, RateE8>;
  readonly fees?: { readonly ijazah_track: number; readonly recitation: number };
  /** Egypt's own fees (006:T085), the same unless given. */
  readonly egypt?: { readonly ijazah_track: number; readonly recitation: number };
}) {
  const standIn = pricingStandIn({ country, discounts, ...(rates === undefined ? {} : { rates }) });
  const settings: Record<string, number> = {
    discovery_page_size: 20,
    assessment_price_egypt_usd_cents: egypt.ijazah_track,
    assessment_price_usd_cents: fees.ijazah_track,
    recitation_assessment_price_egypt_usd_cents: egypt.recitation,
    recitation_assessment_price_usd_cents: fees.recitation,
    assessment_teacher_share_percent: 70,
  };
  const service = new DiscoveryService({
    settings: { read: async (key, schema) => schema.parse(settings[key]) },
    storage: { temporaryLink: async () => 'https://files.invalid/x' },
    pricing: { ...standIn, usesTaken: async () => 0 },
    store: {
      offerings: async () =>
        PACKAGES.map(({ teacher: teacherUserId, track }) => ({
          teacherUserId,
          subjectId: SUBJECT.id,
          track,
          isProgramme: true,
        })),
      riwayas: async () => [],
      subjectsOf: async () => [],
      activeSubjects: async () => [],
      fold: async (_tx, texts) => [...texts],
      packagesOf: async () =>
        PACKAGES.map(({ teacher: teacherUserId, track, usdPrices }) => ({
          teacherUserId,
          track,
          isProgramme: true,
          usdPrices,
        })),
      profilePackagesOf: async (_tx, id) =>
        PACKAGES.filter((pkg) => pkg.teacher === id).map((pkg) => ({
          id: pkg.id,
          subject: SUBJECT,
          track: pkg.track,
          isProgramme: true,
          usdPrices: pkg.usdPrices,
        })),
      visibleTeachers: async (_tx, _requester, { teacherIds }) => teacherIds.map(teacher),
      visibleTeacherPage: async (_tx, _requester, { candidateIds }) => candidateIds.map(teacher),
      chosenTracksOf: async (_tx, ids) => new Map(ids.map((id) => [id, ['recitation'] as const])),
      approvedIjazahsOf: async (_tx, ids) =>
        ids.map((teacherUserId) => ({ teacherUserId, credentialId: teacherUserId, riwaya: null })),
      approvedChainsOf: async () => [],
    },
  });
  return { service, asked: standIn.asked };
}

async function profileOf(options: Parameters<typeof world>[0], id = CHEAP) {
  const answer = await world(options).service.teacher(TX, MALE, { teacherId: id }, STUDENT);
  const [pkg] = answer.packages;
  if (pkg?.isProgramme !== true) throw new Error('no programme package');
  return { answer, pkg };
}

describe('the student’s prices on discovery (006:T059)', () => {
  it.each([
    ['EG', 'EGP', [discountStandIn('EG', 50)], 12_500],
    ['SA', 'SAR', [], 1_900],
    ['KW', 'KWD', [], 1_600],
  ] as const)('reads $5 in %s in %s', async (code, currency, discounts, amount_minor) => {
    const { answer, pkg } = await profileOf({ country: payable(code, currency), discounts });
    expect(pkg.sessionPrices?.m30).toEqual({ price: { currency, amount_minor } });
    expect(answer.pricing).toEqual({ payable: true });
    // No dollar, and no word of the discount that nobody explained (FR-805).
    expect(JSON.stringify(answer)).not.toMatch(/usd_cents|before|explanation/);
  });

  it('reads $5 elsewhere, with the cause, and no discount', async () => {
    const { answer, pkg } = await profileOf({
      country: { payable: false, cause: 'country_off', country: 'EG', currency: 'EGP' },
      discounts: [{ ...discountStandIn('EG', 50), explanation: EXPLAINED }],
    });
    expect(pkg.sessionPrices).toEqual({
      m30: { price_usd_cents: 500 },
      m45: { price_usd_cents: 600 },
      m60: { price_usd_cents: 900 },
    });
    expect(pkg.assessmentPrice).toEqual({ price_usd_cents: 400 });
    expect(answer.pricing).toEqual({ payable: false, cause: 'country_off' });
    // The published pounds: the list price's worth at the pound's rate.
    expect(pkg.prices.m30_piasters).toBe(25_000);
  });

  it('serves the price before the discount and its text where it is explained', async () => {
    const { answer, pkg } = await profileOf({
      country: payable('EG', 'EGP'),
      discounts: [{ ...discountStandIn('EG', 50), explanation: EXPLAINED }],
    });
    expect(pkg.sessionPrices?.m30).toEqual({
      price: { currency: 'EGP', amount_minor: 12_500 },
      before: { currency: 'EGP', amount_minor: 25_000 },
    });
    expect(answer.pricing).toEqual({ payable: true, explanation: EXPLAINED });
  });

  it('prices each package’s assessment by its own track’s fee, and the pounds as its worth', async () => {
    const sa = { country: payable('SA', 'SAR') };
    const recitation = (await profileOf(sa, CHEAP)).pkg;
    const ijazah = (await profileOf(sa, DEAR)).pkg;
    // $4 is 15.00 SAR and $3 is 11.25, up to the next whole riyal.
    expect(recitation.assessmentPrice).toEqual({ price: { currency: 'SAR', amount_minor: 1_500 } });
    expect(ijazah.assessmentPrice).toEqual({ price: { currency: 'SAR', amount_minor: 1_200 } });
    expect(recitation.assessmentPrice_piasters).toBe(20_000);
    expect(recitation.sessionPriceRange).toEqual({
      lowest: { price: { currency: 'SAR', amount_minor: 1_900 } },
      highest: { price: { currency: 'SAR', amount_minor: 3_400 } },
    });
  });

  // 006:T085 (SRS DEC-204): $4 in Egypt and $10 elsewhere for the recitation assessment.
  it.each([
    ['Egypt', payable('EG', 'EGP'), [], { price: { currency: 'EGP', amount_minor: 20_000 } }],
    [
      'Egypt under its 50 %',
      payable('EG', 'EGP'),
      [discountStandIn('EG', 50)],
      { price: { currency: 'EGP', amount_minor: 10_000 } },
    ],
    ['Saudi Arabia', payable('SA', 'SAR'), [], { price: { currency: 'SAR', amount_minor: 3_800 } }],
    [
      'Egypt while it is off',
      { payable: false, cause: 'country_off', country: 'EG', currency: 'EGP' },
      [],
      { price_usd_cents: 400 },
    ],
    [
      'no known country',
      { payable: false, cause: 'country_unknown', country: null, currency: null },
      [],
      { price_usd_cents: 1_000 },
    ],
  ] as const)(
    'prices the assessment at the country’s own fee: %s',
    async (_name, country, discounts, price) => {
      const fees = { ijazah_track: 1_000, recitation: 1_000 };
      const egypt = { ijazah_track: 300, recitation: 400 };
      const { pkg } = await profileOf({ country, discounts, fees, egypt });
      expect(pkg.assessmentPrice).toEqual(price);
    },
  );

  it.each([
    ['both', 0, 0],
    ['Egypt’s alone', 0, 300],
    ['the other countries’ alone', 300, 0],
  ] as const)(
    'hides a programme package whose own track’s fee is unset, and only that one (%s), in every country',
    async (_name, inEgypt, abroad) => {
      for (const country of [payable('SA', 'SAR'), payable('EG', 'EGP')]) {
        const { service } = world({
          country,
          fees: { ijazah_track: abroad, recitation: 400 },
          egypt: { ijazah_track: inEgypt, recitation: 400 },
        });
        const { cards } = await service.browse(TX, MALE, {}, STUDENT);
        expect(cards.map(({ teacherId }) => teacherId)).toEqual([CHEAP]);
      }
    },
  );

  it('gives one order and one cheapest package in every country', async () => {
    const cardsOf = async (country: PricingCountryAnswer) =>
      (await world({ country }).service.browse(TX, MALE, {}, STUDENT)).cards;
    const [egypt, saudi, kuwait, dollars] = await Promise.all([
      cardsOf(payable('EG', 'EGP')),
      cardsOf(payable('SA', 'SAR')),
      cardsOf(payable('KW', 'KWD')),
      cardsOf({ payable: false, cause: 'country_unknown', country: null, currency: null }),
    ]);
    const ids = (cards: typeof egypt) => cards.map(({ teacherId }) => teacherId);
    for (const cards of [saudi, kuwait, dollars]) expect(ids(cards)).toEqual(ids(egypt));
    expect(saudi.map(({ lowestPerSession }) => lowestPerSession)).toEqual([
      { price: { currency: 'SAR', amount_minor: 1_900 } },
      { price: { currency: 'SAR', amount_minor: 2_700 } },
    ]);
    expect(dollars[0]?.lowestPerSession).toEqual({ price_usd_cents: 500 });
  });

  it('asks the country once, by the student and the request’s claim', async () => {
    const { service, asked } = world({ country: payable('SA', 'SAR') });
    const claim = { code: 'SA', source: 'play' } as const;
    await service.browse(TX, MALE, {}, { ...STUDENT, claim });
    expect(asked).toEqual([{ userId: STUDENT.userId, claim }]);
    // The teacher's page reads the prices for each package and for the answer, the country once.
    await service.teacher(TX, MALE, { teacherId: CHEAP }, { ...STUDENT, claim });
    expect(asked).toHaveLength(2);
  });

  it('keeps the published pounds above zero where the whole price is the discount', async () => {
    const { pkg } = await profileOf({
      country: payable('EG', 'EGP'),
      discounts: [discountStandIn('EG', 100)],
    });
    expect(pkg.sessionPrices?.m30).toEqual({ price: { currency: 'EGP', amount_minor: 0 } });
    expect(pkg.prices.m30_piasters).toBe(25_000);
  });

  it.each([
    ['payable', payable('SA', 'SAR')],
    ['not', { payable: false, cause: 'country_off', country: 'SA', currency: 'SAR' }],
  ] as const)('refuses by name while the pound has no rate (%s)', async (_name, country) => {
    const rates = new Map([...WORKED_RATES].filter(([currency]) => currency !== 'EGP'));
    const { service } = world({ country, rates });
    await expect(service.browse(TX, MALE, {}, STUDENT)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: [{ path: 'price', code: 'rate_missing' }],
    });
  });
});
