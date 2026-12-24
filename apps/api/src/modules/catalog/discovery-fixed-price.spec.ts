// 006:T075 (the integration's word, 2026-12-18; T067's app side): a package of the shape before is
// priced in pounds alone, and a hold of it is charged in pounds. The teacher's page answers its price
// and a session's in the student's currency where that currency is the pound (Egypt, payable), so
// Egypt's screen stays as it was; to any other student, or one who cannot pay, neither, and the app
// draws no price. The published `_piasters` fields stay.
import type { Currency } from '@ijazah/money';
import { piasters } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { VisibleTeacher } from '../identity/index.js';
import type { PricingCountryAnswer } from '../pricing/index.js';
import { DiscoveryService } from './discovery.service.js';
import { pricingStandIn } from './pricing.fixtures.js';

const TX = {} as Transaction;
const MALE = 'male' as RequesterGender;
const TEACHER = '0199d0a0-0000-7000-8000-0000000000a1';
const STUDENT = { userId: '0199d0a0-0000-7000-8000-0000000000b1', claim: null };
const SUBJECT = { id: '0199d0a0-0000-7000-8000-0000000000c1', nameAr: 'القرآن', nameEn: 'Quran' };
const FIXED = {
  id: '0199d0a0-0000-7000-8000-0000000000d1',
  subject: SUBJECT,
  track: 'recitation',
  isProgramme: false,
  sessionCount: 8,
  sessionDurationMinutes: 45,
  price_piasters: piasters(120_000),
} as const;

const payable = (country: string, currency: Currency): PricingCountryAnswer => ({
  payable: true,
  country,
  currency,
});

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

function serviceFor(country: PricingCountryAnswer) {
  const standIn = pricingStandIn({ country });
  const settings: Record<string, number> = {
    discovery_page_size: 20,
    assessment_price_egypt_usd_cents: 300,
    assessment_price_usd_cents: 300,
    recitation_assessment_price_egypt_usd_cents: 400,
    recitation_assessment_price_usd_cents: 400,
    assessment_teacher_share_percent: 70,
  };
  const service = new DiscoveryService({
    settings: { read: async (key, schema) => schema.parse(settings[key]) },
    storage: { temporaryLink: async () => 'https://files.invalid/x' },
    pricing: { ...standIn, usesTaken: async () => 0 },
    store: {
      offerings: async () => [
        { teacherUserId: TEACHER, subjectId: SUBJECT.id, track: 'recitation', isProgramme: false },
      ],
      riwayas: async () => [],
      subjectsOf: async () => [],
      activeSubjects: async () => [],
      fold: async (_tx, texts) => [...texts],
      packagesOf: async () => [{ teacherUserId: TEACHER, ...FIXED }],
      profilePackagesOf: async () => [FIXED],
      visibleTeachers: async (_tx, _requester, { teacherIds }) => teacherIds.map(teacher),
      visibleTeacherPage: async (_tx, _requester, { candidateIds }) => candidateIds.map(teacher),
      chosenTracksOf: async (_tx, ids) => new Map(ids.map((id) => [id, ['recitation'] as const])),
      approvedIjazahsOf: async () => [],
      approvedChainsOf: async () => [],
    },
  });
  return service;
}

async function fixedPackageFor(country: PricingCountryAnswer) {
  const answer = await serviceFor(country).teacher(TX, MALE, { teacherId: TEACHER }, STUDENT);
  const [pkg] = answer.packages;
  if (pkg === undefined || pkg.isProgramme === true) throw new Error('no fixed package');
  return { pkg, answer };
}

describe('a package of the shape before on the teacher’s page (006:T075)', () => {
  it('answers Egypt its price and a session’s in pounds, the published fields kept', async () => {
    const { pkg } = await fixedPackageFor(payable('EG', 'EGP'));
    expect(pkg.price).toEqual({ price: { currency: 'EGP', amount_minor: 120_000 } });
    expect(pkg.perSession).toEqual({ price: { currency: 'EGP', amount_minor: 15_000 } });
    expect(pkg.price_piasters).toBe(120_000);
    expect(pkg.perSession_piasters).toBe(15_000);
  });

  it.each<[string, PricingCountryAnswer]>([
    ['a Saudi student', payable('SA', 'SAR')],
    [
      'a student who cannot pay',
      { payable: false, cause: 'country_off', country: 'EG', currency: 'EGP' },
    ],
    [
      'a student of no known country',
      { payable: false, cause: 'country_unknown', country: null, currency: null },
    ],
  ])('answers %s neither', async (_who, country) => {
    const { pkg, answer } = await fixedPackageFor(country);
    expect(pkg).not.toHaveProperty('price');
    expect(pkg).not.toHaveProperty('perSession');
    // No programme package: the page answers no pricing, as before.
    expect(answer).not.toHaveProperty('pricing');
  });
});

// The integration's word (2026-12-18): discovery's card of a teacher with such packages alone, its
// cheapest session by the same rule.
describe('the card of a teacher with packages of the shape before alone (006:T075)', () => {
  const cardFor = async (country: PricingCountryAnswer) => {
    const { cards } = await serviceFor(country).browse(TX, MALE, {}, STUDENT);
    const [card] = cards;
    if (card === undefined) throw new Error('no card');
    return card;
  };

  it('answers Egypt its cheapest session in pounds, the published field kept', async () => {
    const card = await cardFor(payable('EG', 'EGP'));
    expect(card.lowestPerSession).toEqual({ price: { currency: 'EGP', amount_minor: 15_000 } });
    expect(card.lowestPerSession_piasters).toBe(15_000);
  });

  it.each<[string, PricingCountryAnswer]>([
    ['a Saudi student', payable('SA', 'SAR')],
    [
      'a student who cannot pay',
      { payable: false, cause: 'country_off', country: 'EG', currency: 'EGP' },
    ],
  ])('answers %s none', async (_who, country) => {
    const card = await cardFor(country);
    expect(card).not.toHaveProperty('lowestPerSession');
    expect(card.lowestPerSession_piasters).toBe(15_000);
  });
});
