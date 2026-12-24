// T037 — booking's reads for `checkout.current` and `checkout.status` (FR-358, FR-380 to FR-386,
// FR-BOOK-12 (c), M3), over fakes standing for booking's rows and catalog's, identity's and
// sessions' entries. What they hold: the current hold is the student's own unexpired one, its
// summary the package the hold names as the package is now; the status answers only the student's
// own enrollment, its summary the snapshot, its sessions once generated, and the first session's
// move when it differs from the date the checkout showed. T085: the current hold carries the first
// and last session the student would get if confirmed at the read's instant (FR-386, FR-368), as the
// booking sheet computes them for the held slot and the package's count. Over the real tables:
// `tests/db-integrity/checkout.spec.ts`.
import { money, piasters, rateOfText } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { BookablePackage, PackageRow, SlotRow } from '../catalog/index.js';
import type { EnrollmentSessionRow } from '../sessions/index.js';
import { type BookingSlotsStore, bookingSlotsOf } from './booking-slots.service.js';
import type { PricingCountryAnswer } from '../pricing/index.js';
import type { CheckoutEnrollmentRow } from './checkout-holds.repository.js';
import { checkoutPricesStandIn } from './checkout-prices.fixtures.js';
import {
  type CheckoutReadsStore,
  currentHoldOf,
  enrollmentStatusOf,
} from './checkout-reads.service.js';

const tx = {} as Transaction;
const female = 'female' as RequesterGender;
const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const STUDENT = id(10);
const TEACHER = id(90);
const PACKAGE = id(30);
const SLOT = id(40);
const HOLD = id(50);
const ENROLLMENT = id(60);
const SUBJECT = id(5);

/** Tuesday 2026-11-03, 10:00 in Cairo. */
const NOW = new Date('2026-11-03T08:00:00Z');
const LATER = new Date('2026-11-03T08:15:00Z');
/** FR-368's lead, `first_session_lead_hours`' default. */
const LEAD = 24;
const RULE = { now: NOW, leadHours: LEAD };

/** The held slot: Thursdays 09:00 to 10:00 in Cairo (UTC+2 in November). */
const slotRow = {
  id: SLOT,
  dayOfWeek: 4,
  startTimeLocal: '09:00:00',
  durationMinutes: 60,
  timezone: 'Africa/Cairo',
  isActive: true,
  createdAt: new Date('2026-10-01T00:00:00Z'),
} as SlotRow;

const subject = { id: SUBJECT, nameAr: 'تجويد', nameEn: 'Tajweed' };
const pkg: PackageRow = {
  id: PACKAGE,
  subject,
  track: 'recitation',
  sessionCount: 4,
  sessionDurationMinutes: 60,
  price_piasters: piasters(120_000),
  isActive: true,
  // 006:T002 (rule d): `PackageRow` names whether it is a programme package.
  isProgramme: false,
};
const enrollment: CheckoutEnrollmentRow = {
  id: ENROLLMENT,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
  packageId: PACKAGE,
  slotId: SLOT,
  status: 'pending_payment',
  cancellationReason: null,
  snapshotPricePiasters: 100_000n,
  snapshotSessionCount: 4,
  snapshotDurationMinutes: 60,
  snapshotSubjectId: SUBJECT,
  snapshotSlotTimezone: 'Africa/Cairo',
  snapshotTrack: 'recitation',
  quotedFirstSessionLocalDate: new Date('2026-11-05T00:00:00Z'),
};
/** A session on `localDate`, 09:00 to 10:00 in Cairo (UTC+2), its instants written out. */
const session = (
  sequenceNumber: number,
  localDate: string,
  startsAt: string,
  endsAt: string,
): EnrollmentSessionRow => ({
  id: `0199d0a0-0000-7000-8000-${String(sequenceNumber).padStart(12, '0')}`,
  sequenceNumber,
  localDate: localDate as EnrollmentSessionRow['localDate'],
  startTimeLocal: '09:00:00' as EnrollmentSessionRow['startTimeLocal'],
  timezone: 'Africa/Cairo',
  startsAt: new Date(startsAt),
  endsAt: new Date(endsAt),
  status: 'scheduled',
});

interface World {
  readonly hold?: {
    id: string;
    packageId: string;
    slotId: string;
    enrollmentId: string | null;
    expiresAt: Date;
    countryCode?: string | null;
  } | null;
  readonly visible?: boolean;
  readonly enrollment?: CheckoutEnrollmentRow | null;
  readonly sessions?: readonly EnrollmentSessionRow[];
  /** 006:T005: the package the hold names, as catalog now answers it. */
  readonly pkg?: PackageRow;
  /** 003:T135: the riwaya of the approved ijazah each package names, as catalog answers it. */
  readonly riwayas?: ReadonlyMap<string, { id: string; nameAr: string; nameEn: string }>;
  /** 003:T135: the package ids each riwaya read asked for, in order. */
  readonly asked?: (readonly string[])[];
}

function storeOf(world: World): CheckoutReadsStore {
  return {
    ownCurrentHold: async () =>
      world.hold === undefined
        ? { id: HOLD, packageId: PACKAGE, slotId: SLOT, enrollmentId: null, expiresAt: LATER }
        : world.hold,
    slotOf: async () => slotRow,
    packageOwnerOf: async () => TEACHER,
    teacherPackageOf: async () => world.pkg ?? pkg,
    visibleTeacherName: async () => (world.visible === false ? null : 'الشيخ'),
    teacherName: async () => 'الشيخ',
    studentEnrollment: async () => (world.enrollment === undefined ? enrollment : world.enrollment),
    subjectsOf: async () => new Map([[SUBJECT, subject]]),
    sessionsOf: async () => world.sessions ?? [],
    // 003:T135 (rule d): no package names a listed riwaya unless the case says so.
    packageRiwayasOf: async (_tx, ids) => {
      world.asked?.push([...ids]);
      return world.riwayas ?? new Map();
    },
  };
}

// 003:T135 (FR-358 as amended; the owner's «أ», 2026-12-14): the summary names the riwaya of the
// approved ijazah the package names, read once per summary in one batched read.
describe('the summary’s riwaya (003:T135)', () => {
  const HAFS = { id: id(210), nameAr: 'حفص عن عاصم', nameEn: 'Hafs from Asim' };

  it('answers the held package’s riwaya on the current hold, asked for that package once', async () => {
    const asked: (readonly string[])[] = [];
    const answer = await currentHoldOf(
      tx,
      student,
      RULE,
      storeOf({ riwayas: new Map([[PACKAGE, HAFS]]), asked }),
    );
    expect(answer?.summary.riwaya).toEqual(HAFS);
    expect(asked).toEqual([[PACKAGE]]);
  });

  it('answers the enrollment’s package riwaya on its status, asked for its package once', async () => {
    const asked: (readonly string[])[] = [];
    const answer = await enrollmentStatusOf(
      tx,
      STUDENT,
      ENROLLMENT,
      storeOf({ riwayas: new Map([[PACKAGE, HAFS]]), asked }),
    );
    expect(answer.summary.riwaya).toEqual(HAFS);
    expect(asked).toEqual([[PACKAGE]]);
  });

  it('answers no riwaya key when the package names none the read answers', async () => {
    const current = await currentHoldOf(tx, student, RULE, storeOf({}));
    const status = await enrollmentStatusOf(tx, STUDENT, ENROLLMENT, storeOf({}));
    expect(current === null ? null : 'riwaya' in current.summary).toBe(false);
    expect('riwaya' in status.summary).toBe(false);
  });
});

const student = { userId: STUDENT, gender: female };

describe('currentHoldOf: what CheckoutPrevious shows (FR-BOOK-12 (c), T037)', () => {
  it('answers the student’s unexpired hold with the summary of the package the hold names, as it now is', async () => {
    await expect(currentHoldOf(tx, student, RULE, storeOf({}))).resolves.toEqual({
      holdId: HOLD,
      expiresAt: LATER,
      enrollmentId: null,
      summary: {
        teacher: { teacherId: TEACHER, displayName: 'الشيخ' },
        subject,
        track: 'recitation',
        sessionCount: 4,
        sessionDurationMinutes: 60,
        price_piasters: 120_000,
      },
      firstSession: { localDate: '2026-11-05', startsAt: '2026-11-05T07:00:00Z' },
      lastSession: { localDate: '2026-11-26', startsAt: '2026-11-26T07:00:00Z' },
    });
  });

  it('answers the first and last session as the booking sheet previews the held slot at the same instant (FR-386, T085)', async () => {
    const sheet: BookingSlotsStore = {
      packageOf: async () =>
        ({
          id: PACKAGE,
          teacherUserId: TEACHER,
          sessionCount: 4,
          sessionDurationMinutes: 60,
        }) as BookablePackage,
      bookable: async () => true,
      offeredSlotsOf: async () => [{ ...slotRow, teacherUserId: TEACHER }],
      occupancyOf: async () => new Map(),
      sessionsBetween: async () => [],
      teacherTimezone: async () => 'Africa/Cairo',
    };
    const { slots } = await bookingSlotsOf(
      tx,
      sheet,
      student,
      { packageId: PACKAGE },
      // T070 (rule d): the windows a closing's hold reads.
      { ...RULE, bufferWeeks: async () => 0, windowDays: async () => 14 },
    );
    const current = await currentHoldOf(tx, student, RULE, storeOf({}));
    expect(slots).toHaveLength(1);
    expect(current?.firstSession).toEqual(slots[0]?.firstSession);
    expect(current?.lastSession).toEqual(slots[0]?.lastSession);
  });

  it('answers the dates the student would get if confirmed at the read’s instant, not at the hold’s (FR-386)', async () => {
    // Wednesday 10:00 in Cairo: Thursday 09:00 is 23 hours on, inside the lead, so the run starts a
    // week later, and its last session with it.
    const wednesday = new Date('2026-11-04T08:00:00Z');
    const held = {
      id: HOLD,
      packageId: PACKAGE,
      slotId: SLOT,
      enrollmentId: null,
      expiresAt: new Date('2026-11-04T08:15:00Z'),
    };
    const later = await currentHoldOf(
      tx,
      student,
      { now: wednesday, leadHours: LEAD },
      storeOf({ hold: held }),
    );
    expect(later?.firstSession).toEqual({
      localDate: '2026-11-12',
      startsAt: '2026-11-12T07:00:00Z',
    });
    expect(later?.lastSession).toEqual({
      localDate: '2026-12-03',
      startsAt: '2026-12-03T07:00:00Z',
    });
  });

  it('answers nothing for no hold, an expired one, and one whose teacher the student may no longer see', async () => {
    for (const world of [
      { hold: null },
      { hold: { id: HOLD, packageId: PACKAGE, slotId: SLOT, enrollmentId: null, expiresAt: NOW } },
      { visible: false },
    ]) {
      await expect(currentHoldOf(tx, student, RULE, storeOf(world))).resolves.toBeNull();
    }
  });
});

// 006:T075 (the integration's word, 2026-12-18): a package of the shape before is charged in pounds
// alone; its summary carries that price in the student's currency where it is the pound (Egypt,
// payable), so Egypt's checkout draws its total as before; to any other country none, and no dollars.
describe('a package of the shape before priced in the hold’s country (006:T075)', () => {
  const summaryAt = async (country: PricingCountryAnswer) => {
    const prices = checkoutPricesStandIn({ ijazah_track: 500, recitation: 400 }, country);
    const hold = {
      id: HOLD,
      packageId: PACKAGE,
      slotId: SLOT,
      enrollmentId: null,
      expiresAt: LATER,
      countryCode: country.country,
    };
    const current = await currentHoldOf(tx, student, RULE, storeOf({ hold }), prices);
    return current?.summary;
  };

  it('reads Egypt its pounds as the price, the published pounds the same', async () => {
    const summary = await summaryAt({ payable: true, country: 'EG', currency: 'EGP' });
    expect(summary?.price).toEqual({ currency: 'EGP', amount_minor: 120_000 });
    expect(summary?.price_piasters).toBe(120_000);
    expect(summary).not.toHaveProperty('notPayable');
  });

  it.each<[string, PricingCountryAnswer]>([
    ['a Saudi hold', { payable: true, country: 'SA', currency: 'SAR' }],
    [
      'an Egyptian hold no longer payable',
      { payable: false, cause: 'country_off', country: 'EG', currency: 'EGP' },
    ],
  ])('reads %s no price and no dollars, the published pounds kept', async (_hold, country) => {
    const summary = await summaryAt(country);
    expect(summary).not.toHaveProperty('price');
    expect(summary).not.toHaveProperty('notPayable');
    expect(summary?.price_piasters).toBe(120_000);
  });
});

describe('a programme package’s assessment (006:T005; FR-701, R-504, U-8)', () => {
  const programmePackage: PackageRow = {
    id: PACKAGE,
    subject,
    track: 'ijazah_track',
    isProgramme: true,
    isActive: true,
    prices: {
      m30_piasters: piasters(20_000),
      m45_piasters: piasters(28_000),
      m60_piasters: piasters(35_000),
    },
  };
  /** The fee 200 EGP, the assessment 30 minutes. */
  const programme = async () =>
    ({
      open: true,
      assessmentPrice_piasters: piasters(20_000),
      assessmentDurationMinutes: 30,
    }) as const;

  it('answers the held assessment’s summary and its one session as both previews', async () => {
    const held = await currentHoldOf(
      tx,
      student,
      { ...RULE, programme },
      storeOf({ pkg: programmePackage }),
    );
    expect(held).toMatchObject({
      summary: {
        track: 'ijazah_track',
        sessionCount: 1,
        sessionDurationMinutes: 30,
        price_piasters: 20_000,
      },
      firstSession: { localDate: '2026-11-05' },
      lastSession: { localDate: '2026-11-05' },
    });
  });

  // 006:T059 (FR-805, FR-807, FR-808).
  describe('priced in the hold’s country (006:T059)', () => {
    const FEES = { ijazah_track: 500, recitation: 400 };
    const held = (countryCode: string | null) => ({
      id: HOLD,
      packageId: PACKAGE,
      slotId: SLOT,
      enrollmentId: null,
      expiresAt: LATER,
      countryCode,
    });
    const summaryAt = async (
      countryCode: string | null,
      country: PricingCountryAnswer,
      egypt = FEES,
    ) => {
      const prices = checkoutPricesStandIn(FEES, country, egypt);
      const current = await currentHoldOf(
        tx,
        student,
        { ...RULE, programme },
        storeOf({ pkg: programmePackage, hold: held(countryCode) }),
        prices,
      );
      return { summary: current?.summary, asked: prices.asked };
    };

    it('reads the fee in its currency, and its worth in the published pounds', async () => {
      const { summary, asked } = await summaryAt('KW', {
        payable: true,
        country: 'KW',
        currency: 'KWD',
      });
      expect(summary?.price).toEqual({ currency: 'KWD', amount_minor: 1_600 });
      // 1.600 at 0.307 a dollar and 50 pounds: 260.59.
      expect(summary?.price_piasters).toBe(26_059);
      expect(asked).toEqual([{ userId: null, claim: { code: 'KW', source: 'play' } }]);
    });

    it('reads dollars and the cause where that country can no longer be paid from', async () => {
      const { summary } = await summaryAt('KW', {
        payable: false,
        cause: 'country_off',
        country: 'KW',
        currency: 'KWD',
      });
      expect(summary?.notPayable).toEqual({ cause: 'country_off', price_usd_cents: 500 });
      expect(summary).not.toHaveProperty('price');
    });

    // 006:T085 (SRS DEC-204): $3 in Egypt beside the others' $5.
    it.each([
      [
        { payable: true, country: 'EG', currency: 'EGP' },
        'price',
        { currency: 'EGP', amount_minor: 15_000 },
      ],
      [
        { payable: false, cause: 'country_off', country: 'EG', currency: 'EGP' },
        'notPayable',
        { cause: 'country_off', price_usd_cents: 300 },
      ],
    ] as const)('reads a hold in Egypt Egypt’s own fee: %j', async (country, field, expected) => {
      const { summary } = await summaryAt('EG', country, { ijazah_track: 300, recitation: 300 });
      expect(summary?.[field]).toEqual(expected);
    });

    it('stays in pounds for a hold with no country, and asks none', async () => {
      const { summary, asked } = await summaryAt(null, {
        payable: true,
        country: 'KW',
        currency: 'KWD',
      });
      expect(summary?.price_piasters).toBe(20_000);
      expect(asked).toEqual([]);
    });
  });

  it('answers a one-session enrollment’s status from its snapshot: the assessment at its length and fee', async () => {
    const assessment = {
      ...enrollment,
      snapshotPricePiasters: 20_000n,
      snapshotSessionCount: 1,
      snapshotDurationMinutes: 30,
      snapshotTrack: 'ijazah_track' as const,
    };
    await expect(
      enrollmentStatusOf(tx, STUDENT, ENROLLMENT, storeOf({ enrollment: assessment })),
    ).resolves.toMatchObject({
      summary: { sessionCount: 1, sessionDurationMinutes: 30, price_piasters: 20_000 },
    });
  });
});

// 002:T236 (the owner's round 2, 1): the hold group's weekly times, each with its next start, and a
// programme package's assessment, for the checkout's rows «مواعيدك الأسبوعية» and «حلقة التقييم».
describe('the hold’s weekly times and its assessment (002:T236)', () => {
  const SLOT_2 = id(41);
  /** The second time: Saturdays 16:00 in Cairo. */
  const saturday = { ...slotRow, id: SLOT_2, dayOfWeek: 6, startTimeLocal: '16:00:00' } as SlotRow;
  const grouped = (world: World): CheckoutReadsStore => ({
    ...storeOf(world),
    groupSlotIdsOf: async (_tx, leadId) => (leadId === HOLD ? [SLOT, SLOT_2] : []),
    slotOf: async (_tx, slotId) => (slotId === SLOT_2 ? saturday : slotRow),
  });
  const programme = async () =>
    ({
      open: true,
      assessmentPrice_piasters: piasters(20_000),
      assessmentDurationMinutes: 30,
    }) as const;
  const programmePackage: PackageRow = {
    id: PACKAGE,
    subject,
    track: 'ijazah_track',
    isProgramme: true,
    isActive: true,
    prices: {
      m30_piasters: piasters(20_000),
      m45_piasters: piasters(28_000),
      m60_piasters: piasters(35_000),
    },
  };

  it('answers every weekly time of the group in its order, each with its next start', async () => {
    const held = await currentHoldOf(tx, student, RULE, grouped({}));
    expect(held?.weeklyTimes).toEqual([
      { slotId: SLOT, dayOfWeek: 4, startTimeLocal: '09:00', startsAt: '2026-11-05T07:00:00Z' },
      { slotId: SLOT_2, dayOfWeek: 6, startTimeLocal: '16:00', startsAt: '2026-11-07T14:00:00Z' },
    ]);
  });

  it('answers a programme package’s assessment, its one session; a package of sessions none', async () => {
    const assessed = await currentHoldOf(
      tx,
      student,
      { ...RULE, programme },
      grouped({ pkg: programmePackage }),
    );
    expect(assessed?.assessment).toEqual({
      localDate: '2026-11-05',
      startsAt: '2026-11-05T07:00:00Z',
    });
    expect(assessed?.assessment).toEqual(assessed?.firstSession);
    const plain = await currentHoldOf(tx, student, RULE, grouped({}));
    expect(plain).not.toHaveProperty('assessment');
  });
});

describe('enrollmentStatusOf: the enrollment as the server holds it (FR-380 to FR-386, T037)', () => {
  it('answers NOT_FOUND for another student’s enrollment and an unknown one (M3)', async () => {
    const refused = await enrollmentStatusOf(
      tx,
      STUDENT,
      ENROLLMENT,
      storeOf({ enrollment: null }),
    ).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect((refused as DomainError).code).toBe('NOT_FOUND');
  });

  it('answers its status and the snapshot’s summary, with no sessions before the confirmation', async () => {
    await expect(enrollmentStatusOf(tx, STUDENT, ENROLLMENT, storeOf({}))).resolves.toEqual({
      enrollmentId: ENROLLMENT,
      status: 'pending_payment',
      summary: {
        teacher: { teacherId: TEACHER, displayName: 'الشيخ' },
        subject,
        track: 'recitation',
        sessionCount: 4,
        sessionDurationMinutes: 60,
        price_piasters: 100_000,
      },
    });
  });

  // 006:T061 (FR-807): the quote whose worth the snapshot is, the offer's before the assessment's.
  it('answers the price as it was frozen, in the student’s currency', async () => {
    const quoteOf = (totals: Partial<Record<'assessment' | 'offer', number>>) =>
      (async (_tx: Transaction, _enrollment: string, stage: 'assessment' | 'offer') =>
        totals[stage] === undefined
          ? null
          : {
              total: money('SAR', totals[stage]),
              rate: rateOfText('3.75'),
              egpRate: rateOfText('50'),
            }) as unknown as NonNullable<CheckoutReadsStore['quoteOf']>;
    const priceOf = async (totals: Parameters<typeof quoteOf>[0]) =>
      (
        await enrollmentStatusOf(tx, STUDENT, ENROLLMENT, {
          ...storeOf({}),
          quoteOf: quoteOf(totals),
        })
      ).summary.price;
    // 75 SAR at 3.75 and 50 is the snapshot's 1,000 EGP.
    expect(await priceOf({ offer: 7_500, assessment: 1_200 })).toEqual({
      currency: 'SAR',
      amount_minor: 7_500,
    });
    expect(await priceOf({ assessment: 7_500 })).toEqual({ currency: 'SAR', amount_minor: 7_500 });
    // An offer from before the quotes, in pounds: the assessment's is not its price.
    expect(await priceOf({ assessment: 1_200 })).toBeUndefined();
    expect(await priceOf({})).toBeUndefined();
  });

  // 006:T075 (the integration's word, 2026-12-18): an enrollment of a package of the shape before,
  // charged in pounds, has no quote; its status answers its pounds as the price where the hold it was
  // paid from was placed in a country of the pound (Egypt), as its checkout did; elsewhere none.
  describe('a package of the shape before’s price in the hold’s country (006:T075)', () => {
    const statusIn = async (
      holdCountry: string | null,
      country: PricingCountryAnswer,
      held: PackageRow = pkg,
    ) => {
      const prices = checkoutPricesStandIn({ ijazah_track: 500, recitation: 400 }, country);
      const status = await enrollmentStatusOf(
        tx,
        STUDENT,
        ENROLLMENT,
        { ...storeOf({ pkg: held }), holdCountryOf: async () => holdCountry },
        prices.countries,
      );
      return { price: status.summary.price, asked: prices.asked };
    };

    it('answers Egypt the snapshot’s pounds, read by the hold’s country', async () => {
      const { price, asked } = await statusIn('EG', {
        payable: true,
        country: 'EG',
        currency: 'EGP',
      });
      expect(price).toEqual({ currency: 'EGP', amount_minor: 100_000 });
      expect(asked).toEqual([{ userId: null, claim: { code: 'EG', source: 'play' } }]);
    });

    it('answers a Saudi hold, a hold with no country and a programme package none', async () => {
      expect(
        (await statusIn('SA', { payable: true, country: 'SA', currency: 'SAR' })).price,
      ).toBeUndefined();
      const none = await statusIn(null, { payable: true, country: 'EG', currency: 'EGP' });
      expect(none.price).toBeUndefined();
      expect(none.asked).toEqual([]);
      const programmePackage = { ...pkg, isProgramme: true } as unknown as PackageRow;
      expect(
        (await statusIn('EG', { payable: true, country: 'EG', currency: 'EGP' }, programmePackage))
          .price,
      ).toBeUndefined();
    });
  });

  it('answers a cancellation with its reason', async () => {
    const cancelled = {
      ...enrollment,
      status: 'cancelled' as const,
      cancellationReason: 'payment_expired' as const,
    };
    await expect(
      enrollmentStatusOf(tx, STUDENT, ENROLLMENT, storeOf({ enrollment: cancelled })),
    ).resolves.toMatchObject({ status: 'cancelled', cancellationReason: 'payment_expired' });
  });

  it('answers the sessions once generated, and the first session’s move when it is not the date shown (FR-386)', async () => {
    const confirmed = { ...enrollment, status: 'confirmed' as const };
    const moved = await enrollmentStatusOf(
      tx,
      STUDENT,
      ENROLLMENT,
      storeOf({
        enrollment: confirmed,
        sessions: [
          session(1, '2026-11-12', '2026-11-12T07:00:00Z', '2026-11-12T08:00:00Z'),
          session(2, '2026-11-19', '2026-11-19T07:00:00Z', '2026-11-19T08:00:00Z'),
        ],
      }),
    );
    expect(moved.sessions).toEqual([
      {
        sequenceNumber: 1,
        localDate: '2026-11-12',
        startTimeLocal: '09:00',
        timezone: 'Africa/Cairo',
        startsAt: '2026-11-12T07:00:00.000Z',
        endsAt: '2026-11-12T08:00:00.000Z',
      },
      {
        sequenceNumber: 2,
        localDate: '2026-11-19',
        startTimeLocal: '09:00',
        timezone: 'Africa/Cairo',
        startsAt: '2026-11-19T07:00:00.000Z',
        endsAt: '2026-11-19T08:00:00.000Z',
      },
    ]);
    expect(moved.firstSessionMoved).toEqual({ quoted: '2026-11-05', actual: '2026-11-12' });

    const kept = await enrollmentStatusOf(
      tx,
      STUDENT,
      ENROLLMENT,
      storeOf({
        enrollment: confirmed,
        sessions: [session(1, '2026-11-05', '2026-11-05T07:00:00Z', '2026-11-05T08:00:00Z')],
      }),
    );
    expect(kept.firstSessionMoved).toBeUndefined();
  });
});
