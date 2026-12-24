// T036 — booking's part of `checkout.pay` (FR-354, FR-358, FR-386, R-209; T005's lock rules; the
// owner's decisions of 2026-11-03), over fakes standing for booking's rows and catalog's and
// identity's entries. What the fakes show plainly: the locks' order, that a package no longer as the
// student saw it is refused `SUMMARY_CHANGED` with the package as it now is and nothing written,
// before the gateway and again under the locks, and that the enrollment is written with the id the
// caller drew and the hold linked to it only by the conditional update.
import { money, type Money, piasters, rateOfText, usdCents } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { FixedTerms, PackageRow, ProgrammeAvailability, SlotRow } from '../catalog/index.js';
import type { PricedAmounts, Quote } from '../pricing/index.js';
import type { NewEnrollment, PayHoldRow } from './pay.repository.js';
import {
  enrollOnHold,
  type PayStore,
  type PayTarget,
  payTargetOf,
  payTermsOf,
  type QuotedSummary,
  summaryChanges,
} from './pay.service.js';

const tx = {} as Transaction;
const female = 'female' as RequesterGender;
const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const STUDENT = id(10);
const TEACHER = id(90);
const PACKAGE = id(30);
const SLOT = id(40);
const HOLD = id(50);
const ENROLLMENT = id(60);

/** Tuesday 2026-11-03, 10:00 in Cairo. */
const NOW = new Date('2026-11-03T08:00:00Z');
const LATER = new Date('2026-11-03T08:15:00Z');

const pkg: PackageRow = {
  id: PACKAGE,
  subject: { id: id(5), nameAr: 'تجويد', nameEn: 'Tajweed' },
  track: 'recitation',
  sessionCount: 4,
  sessionDurationMinutes: 60,
  price_piasters: piasters(100_000),
  isActive: true,
  // 006:T002 (rule d): `PackageRow` names whether it is a programme package.
  isProgramme: false,
};
const slot = {
  id: SLOT,
  dayOfWeek: 4,
  startTimeLocal: '09:00:00',
  durationMinutes: 60,
  timezone: 'Africa/Cairo',
  isActive: true,
  createdAt: NOW,
} as unknown as SlotRow;
const openHold: PayHoldRow = {
  id: HOLD,
  slotId: SLOT,
  studentUserId: STUDENT,
  packageId: PACKAGE,
  sessionCount: 4,
  enrollmentId: null,
  expiresAt: LATER,
  releasedAt: null,
};
/** What the student saw: the package as it was when the hold was placed. */
const seen: QuotedSummary = {
  price_piasters: piasters(100_000),
  sessionCount: 4,
  sessionDurationMinutes: 60,
  track: 'recitation',
};
/** The hold's count and the slot's length. */
const held = { sessionCount: 4, slotLengthMinutes: 60 };

interface World {
  readonly hold?: PayHoldRow | null;
  readonly pkg?: PackageRow | null;
  readonly linked?: boolean;
  readonly visible?: boolean;
  readonly bookable?: boolean;
  readonly studentActive?: boolean;
  /** 002:T250 (DEC-165): the switch of new bookings; on by default. */
  readonly newBookings?: boolean;
  /** 006:T009 (Q-C5 (a)): the student's payable programme order; none by default. */
  readonly programmeOrder?: { readonly enrollmentId: string; readonly expiresAt: Date };
  /** 006:T039: the hold's group (the hold alone by default) and the slots by id. */
  readonly group?: readonly { readonly id: string; readonly slotId: string }[];
  readonly slots?: readonly SlotRow[];
  /** 006:T060: pricing's quotes; none bound by default. */
  readonly quotes?: PayStore['quotes'];
}

function setUp(world: World = {}) {
  const log: unknown[][] = [];
  const written: NewEnrollment[] = [];
  /** 006:T009 (Q-C5 (a)): each read of the student's payable programme order, and its instant. */
  const asked: string[] = [];
  const current = world.pkg === undefined ? pkg : world.pkg;
  const store: PayStore = {
    ...(world.quotes === undefined ? {} : { quotes: world.quotes }),
    lockRows: async (_tx, table, ids) => void log.push(['lock', table, [...ids]]),
    studentHold: async () => (world.hold === undefined ? openHold : world.hold),
    packageTeacher: async () => (current?.isActive === true ? TEACHER : null),
    teacherPackageOf: async () => current,
    slotById: async (_tx, slotId) =>
      (world.slots ?? [slot]).find((one) => one.id === slotId) ?? null,
    // 006:T039 (rule d): the hold's group, linked and written as the enrollment's times.
    groupHoldsOf: async () => world.group ?? [{ id: HOLD, slotId: SLOT }],
    insertEnrollmentTimes: async (_tx, enrollmentId, times) =>
      void log.push(['times', enrollmentId, times.map((one) => ({ ...one }))]),
    visible: async (_tx, _requester, _teacher, purpose) =>
      purpose === 'discover' ? (world.visible ?? true) : (world.bookable ?? true),
    studentActive: async () => world.studentActive ?? true,
    newBookingsOn: async () => {
      if (world.newBookings === false) log.push(['switch read off']);
      return world.newBookings ?? true;
    },
    insertEnrollment: async (_tx, enrollment) => {
      log.push(['insert enrollment', enrollment.id]);
      written.push(enrollment);
    },
    linkActiveGroup: async (_tx, hold, enrollmentId) => {
      log.push(['link', hold.id, enrollmentId]);
      return world.linked ?? true;
    },
    programmeOrderOf: async (_tx, studentUserId, at) => {
      asked.push(`${studentUserId} at ${at.toISOString()} after ${String(log.length)} locks`);
      return world.programmeOrder ?? null;
    },
  };
  return { log, written, store, asked };
}

const target: PayTarget = {
  hold: openHold,
  packageId: PACKAGE,
  teacherUserId: TEACHER,
  // 006:T005 (rule d): the order's kind beside the package's price.
  kind: 'package',
  price_piasters: piasters(100_000),
};

const enrol = (
  store: PayStore,
  quoted: QuotedSummary = seen,
  programme?: () => Promise<ProgrammeAvailability>,
  payTarget: PayTarget = target,
) =>
  enrollOnHold(
    tx,
    payTarget,
    {
      student: { userId: STUDENT, gender: female },
      enrollmentId: ENROLLMENT,
      at: NOW,
      leadHours: 24,
      quoted,
      ...(programme === undefined ? {} : { programme }),
    },
    store,
  );

async function refusal(promise: Promise<unknown>): Promise<DomainError> {
  return promise.then(
    () => {
      throw new Error('expected a refusal');
    },
    (error: unknown) => {
      if (!(error instanceof DomainError)) throw error;
      return error;
    },
  );
}

// 006:T005 (rule d): the fields a package with a count and a length shows.
const asNow = (values: Partial<FixedTerms>) => [
  { path: 'summary.price_piasters', code: String(values.price_piasters ?? 100_000) },
  { path: 'summary.sessionCount', code: String(values.sessionCount ?? 4) },
  { path: 'summary.sessionDurationMinutes', code: String(values.sessionDurationMinutes ?? 60) },
  { path: 'summary.track', code: values.track ?? 'recitation' },
];

describe('SUMMARY_CHANGED: the package no longer as the student saw it (the owner’s decisions of 2026-11-03)', () => {
  it('passes the package as the student saw it and as the hold checked it', () => {
    expect(summaryChanges(pkg, seen, held)).toEqual([]);
  });

  it('the price changed: refused, the package as it now is in details', () => {
    expect(summaryChanges({ ...pkg, price_piasters: piasters(120_000) }, seen, held)).toEqual(
      asNow({ price_piasters: piasters(120_000) }),
    );
  });

  it('the session count changed: refused against the count the student saw', () => {
    expect(summaryChanges({ ...pkg, sessionCount: 8 }, seen, held)).toEqual(
      asNow({ sessionCount: 8 }),
    );
  });

  it('the teacher changed the count and the student sends the new summary (read again after a restart): refused against the count the hold checked', () => {
    const changed = { ...pkg, sessionCount: 8 };
    const readAgain = { ...seen, sessionCount: 8 };
    expect(summaryChanges(changed, readAgain, held)).toEqual(asNow({ sessionCount: 8 }));
  });

  it('the package deactivated: refused as inactive', () => {
    expect(summaryChanges({ ...pkg, isActive: false }, seen, held)).toEqual([
      { path: 'package', code: 'inactive' },
    ]);
    expect(summaryChanges(null, seen, held)).toEqual([{ path: 'package', code: 'inactive' }]);
  });

  it('the length changed: refused against the length the student saw and the held slot’s', () => {
    const shorter = { ...pkg, sessionDurationMinutes: 45 as const };
    expect(summaryChanges(shorter, seen, held)).toEqual(asNow({ sessionDurationMinutes: 45 }));
    expect(
      summaryChanges(shorter, { ...seen, sessionDurationMinutes: 45 }, held),
      'the new length sent still differs from the held slot’s',
    ).toEqual(asNow({ sessionDurationMinutes: 45 }));
  });

  it('the track changed: refused against the track the student saw', () => {
    const changed = { ...pkg, track: 'ijazah_track' as const };
    expect(summaryChanges(changed, seen, held)).toEqual(asNow({ track: 'ijazah_track' }));
  });

  it('a summary the student sent that differs from an unchanged package is refused too', () => {
    expect(summaryChanges(pkg, { ...seen, price_piasters: piasters(90_000) }, held)).toEqual(
      asNow({}),
    );
  });
});

describe('payTargetOf: before the gateway, no lock', () => {
  it('answers the hold, its package, teacher and price', async () => {
    const { store, log } = setUp();
    await expect(
      payTargetOf(tx, { studentUserId: STUDENT, holdId: HOLD, at: NOW }, seen, store),
    ).resolves.toEqual(target);
    expect(log).toEqual([]);
  });

  it('answers NOT_FOUND for another student’s hold and an unknown one (M3)', async () => {
    const { store } = setUp({ hold: null });
    const error = await refusal(
      payTargetOf(tx, { studentUserId: STUDENT, holdId: HOLD, at: NOW }, seen, store),
    );
    expect(error.code).toBe('NOT_FOUND');
  });

  it.each([
    ['released', { ...openHold, releasedAt: NOW }],
    ['expired', { ...openHold, expiresAt: NOW }],
    ['already paid on', { ...openHold, enrollmentId: ENROLLMENT }],
  ])('answers HOLD_EXPIRED for a hold %s', async (_name, hold) => {
    const { store } = setUp({ hold });
    const error = await refusal(
      payTargetOf(tx, { studentUserId: STUDENT, holdId: HOLD, at: NOW }, seen, store),
    );
    expect(error.code).toBe('HOLD_EXPIRED');
  });

  it.each([
    ['the price changed', { pkg: { ...pkg, price_piasters: piasters(90_000) } }],
    ['the package deactivated', { pkg: { ...pkg, isActive: false } }],
  ])('refuses SUMMARY_CHANGED when %s, before any order', async (_name, world) => {
    const { store } = setUp(world);
    const error = await refusal(
      payTargetOf(tx, { studentUserId: STUDENT, holdId: HOLD, at: NOW }, seen, store),
    );
    expect(error.code).toBe('SUMMARY_CHANGED');
  });
});

describe('enrollOnHold: under the locks (FR-354, T005)', () => {
  it('locks both accounts in one call, the slot, the hold; writes the enrollment with the drawn id and its snapshot; links the hold', async () => {
    const { store, log, written } = setUp();
    await enrol(store);
    expect(log).toEqual([
      ['lock', 'users', [STUDENT, TEACHER]],
      ['lock', 'availability_slots', [SLOT]],
      ['lock', 'slot_holds', [HOLD]],
      ['insert enrollment', ENROLLMENT],
      ['link', HOLD, ENROLLMENT],
      // 006:T039 (rule d): the enrollment's one weekly time.
      ['times', ENROLLMENT, [{ slotId: SLOT, dayOfWeek: 4, position: 1 }]],
    ]);
    expect(written).toEqual([
      {
        id: ENROLLMENT,
        studentUserId: STUDENT,
        teacherUserId: TEACHER,
        packageId: PACKAGE,
        slotId: SLOT,
        price_piasters: 100_000,
        sessionCount: 4,
        sessionDurationMinutes: 60,
        subjectId: id(5),
        track: 'recitation',
        slotTimezone: 'Africa/Cairo',
        purchasedAt: NOW,
        // Thursday 09:00 in Cairo at least 24 hours after Tuesday 10:00 (FR-368, R-209).
        quotedFirstSessionLocalDate: '2026-11-05',
      },
    ]);
  });

  it.each([
    ['the price changed', { pkg: { ...pkg, price_piasters: piasters(120_000) } }, seen],
    ['the session count changed', { pkg: { ...pkg, sessionCount: 8 } }, seen],
    [
      'the count changed and the new summary was sent',
      { pkg: { ...pkg, sessionCount: 8 } },
      { ...seen, sessionCount: 8 },
    ],
    ['the package deactivated', { pkg: { ...pkg, isActive: false } }, seen],
    ['the length changed', { pkg: { ...pkg, sessionDurationMinutes: 45 as const } }, seen],
    ['the track changed', { pkg: { ...pkg, track: 'ijazah_track' as const } }, seen],
  ])('refuses SUMMARY_CHANGED when %s, writing nothing', async (_name, world, quoted) => {
    const { store, written, log } = setUp(world);
    const error = await refusal(enrol(store, quoted));
    expect(error.code).toBe('SUMMARY_CHANGED');
    expect(error.details?.length).toBeGreaterThan(0);
    expect(written).toEqual([]);
    expect(log.some(([kind]) => kind === 'link')).toBe(false);
  });

  it.each([
    ['NOT_FOUND', { visible: false }],
    ['NOT_BOOKABLE', { bookable: false }],
    ['ACCOUNT_NOT_ACTIVE', { studentActive: false }],
  ])('refuses %s read again under the locks, writing nothing (FR-353)', async (code, world) => {
    const { store, written } = setUp(world);
    const error = await refusal(enrol(store));
    expect(error.code).toBe(code);
    expect(written).toEqual([]);
  });

  // 002:T250 (SRS DEC-165): a switch turned off between the hold and Pay is honoured, read under the
  // accounts' locks and before any other.
  it('refuses feature_off, the switch new_bookings, while new bookings are off: read right after the accounts, nothing else locked or written', async () => {
    const { store, written, log } = setUp({ newBookings: false });
    const error = await refusal(enrol(store));
    expect(error.code).toBe('CONFLICT');
    expect(error.details).toEqual([
      { path: 'cause', code: 'feature_off' },
      { path: 'switch', code: 'new_bookings' },
    ]);
    expect(log).toEqual([['lock', 'users', [STUDENT, TEACHER]], ['switch read off']]);
    expect(written).toEqual([]);
  });

  it('refuses HOLD_EXPIRED when the conditional update finds the hold no longer open', async () => {
    const { store } = setUp({ linked: false });
    const error = await refusal(enrol(store));
    expect(error.code).toBe('HOLD_EXPIRED');
  });
});

describe('a programme package’s assessment (006:T005; FR-701, FR-702, R-504)', () => {
  const programmePackage: PackageRow = {
    id: PACKAGE,
    subject: { id: id(5), nameAr: 'تجويد', nameEn: 'Tajweed' },
    track: 'ijazah_track',
    isProgramme: true,
    isActive: true,
    prices: {
      m30_piasters: piasters(20_000),
      m45_piasters: piasters(28_000),
      m60_piasters: piasters(35_000),
    },
  };
  /** The fee 200 EGP = 20,000 piasters, the assessment 30 minutes. */
  const OPEN: ProgrammeAvailability = {
    open: true,
    assessmentPrice_piasters: piasters(20_000),
    assessmentDurationMinutes: 30,
  };
  const assessment = {
    kind: 'assessment',
    sessionCount: 1,
    sessionDurationMinutes: 30,
    price_piasters: piasters(20_000),
  } as const;
  const seenAssessment: QuotedSummary = {
    price_piasters: piasters(20_000),
    sessionCount: 1,
    sessionDurationMinutes: 30,
    track: 'ijazah_track',
  };
  const heldAssessment = { sessionCount: 1, slotLengthMinutes: 60 };
  const assessmentHold: PayHoldRow = { ...openHold, sessionCount: 1 };
  const assessmentTarget: PayTarget = {
    hold: assessmentHold,
    packageId: PACKAGE,
    teacherUserId: TEACHER,
    kind: 'assessment',
    price_piasters: null,
  };

  it('passes the assessment as the student saw it, on a weekly time longer than it', () => {
    expect(summaryChanges(programmePackage, seenAssessment, heldAssessment, assessment)).toEqual(
      [],
    );
  });

  it('refuses a changed fee, a hold of another count and a weekly time shorter than the assessment', () => {
    const now = [
      { path: 'summary.price_piasters', code: '25000' },
      { path: 'summary.sessionCount', code: '1' },
      { path: 'summary.sessionDurationMinutes', code: '30' },
      { path: 'summary.track', code: 'ijazah_track' },
    ];
    expect(
      summaryChanges(programmePackage, seenAssessment, heldAssessment, {
        ...assessment,
        price_piasters: piasters(25_000),
      }),
    ).toEqual(now);
    const asNowOne = now.map((issue) =>
      issue.path === 'summary.price_piasters' ? { ...issue, code: '20000' } : issue,
    );
    expect(
      summaryChanges(
        programmePackage,
        seenAssessment,
        { ...heldAssessment, sessionCount: 4 },
        assessment,
      ),
    ).toEqual(asNowOne);
    expect(
      summaryChanges(
        programmePackage,
        { ...seenAssessment, sessionDurationMinutes: 45 },
        { ...heldAssessment, slotLengthMinutes: 30 },
        { ...assessment, sessionDurationMinutes: 45 },
      ).length,
    ).toBe(4);
  });

  it('answers the target as an assessment, priced by the fee later, before the gateway', async () => {
    const { store } = setUp({ pkg: programmePackage, hold: assessmentHold });
    await expect(
      payTargetOf(tx, { studentUserId: STUDENT, holdId: HOLD, at: NOW }, seenAssessment, store),
    ).resolves.toEqual(assessmentTarget);
  });

  it('answers the order: the package’s total, or the assessment at the fee', async () => {
    await expect(payTermsOf(target, seen, async () => OPEN)).resolves.toEqual({
      kind: 'package',
      price_piasters: piasters(100_000),
    });
    await expect(payTermsOf(assessmentTarget, seenAssessment, async () => OPEN)).resolves.toEqual({
      kind: 'assessment',
      price_piasters: piasters(20_000),
    });
  });

  it('refuses the assessment’s order before the gateway when the fee or the length is no longer as seen', async () => {
    for (const availability of [
      { ...OPEN, assessmentPrice_piasters: piasters(25_000) },
      { ...OPEN, assessmentDurationMinutes: 45 as const },
    ]) {
      const error = await refusal(
        payTermsOf(assessmentTarget, seenAssessment, async () => availability),
      );
      expect(error.code).toBe('SUMMARY_CHANGED');
    }
  });

  // A fault from before the batch: the track was not named, so a recitation package was checked and
  // charged at the ijazah track's fee and length.
  it.each([
    ['recitation', 12_000, 45],
    ['ijazah_track', 20_000, 30],
  ] as const)(
    'reads the fee and the length of the package’s own track: %s',
    async (track, charged_piasters, sessionDurationMinutes) => {
      const price_piasters = piasters(charged_piasters);
      const byTrack = async (asked?: string): Promise<ProgrammeAvailability> =>
        asked === 'recitation'
          ? {
              open: true,
              assessmentPrice_piasters: piasters(12_000),
              assessmentDurationMinutes: 45,
            }
          : OPEN;
      const quoted = { price_piasters, sessionCount: 1, sessionDurationMinutes, track };
      await expect(payTermsOf(assessmentTarget, quoted, byTrack)).resolves.toEqual({
        kind: 'assessment',
        price_piasters,
      });
      const { store, written } = setUp({
        pkg: { ...programmePackage, track },
        hold: assessmentHold,
      });
      await enrol(store, quoted, byTrack, assessmentTarget);
      expect(written).toEqual([
        expect.objectContaining({
          price_piasters: charged_piasters,
          sessionDurationMinutes,
          track,
        }),
      ]);
    },
  );

  it('refuses the assessment’s order while the programme is closed, CONFLICT with the cause', async () => {
    await expect(
      payTermsOf(assessmentTarget, seenAssessment, async () => ({
        open: false,
        refusal: 'programme_disabled',
      })),
    ).rejects.toEqual(
      new DomainError('CONFLICT', undefined, {
        details: [{ path: 'cause', code: 'programme_disabled' }],
      }),
    );
  });

  it('writes the enrollment with the assessment’s snapshot: one session, its length, the fee (R-504)', async () => {
    const { store, written } = setUp({ pkg: programmePackage, hold: assessmentHold });
    await enrol(store, seenAssessment, async () => OPEN, assessmentTarget);
    expect(written).toEqual([
      expect.objectContaining({
        price_piasters: 20_000,
        sessionCount: 1,
        sessionDurationMinutes: 30,
        track: 'ijazah_track',
      }),
    ]);
  });

  it('refuses under the locks while the programme is closed, writing nothing', async () => {
    const { store, written, log } = setUp({ pkg: programmePackage, hold: assessmentHold });
    const error = await refusal(
      enrol(
        store,
        seenAssessment,
        async () => ({ open: false, refusal: 'assessment_fee_unset' }),
        assessmentTarget,
      ),
    );
    expect(error.code).toBe('CONFLICT');
    expect(written).toEqual([]);
    expect(log.some(([kind]) => kind === 'link')).toBe(false);
  });
});

// 006:T060 (FR-807, FR-808; ADR 0031 D4): an assessment held in a country, priced and frozen in it.
describe('an assessment priced in the hold’s country (006:T060)', () => {
  const programmePackage: PackageRow = {
    id: PACKAGE,
    subject: { id: id(5), nameAr: 'تجويد', nameEn: 'Tajweed' },
    track: 'ijazah_track',
    isProgramme: true,
    isActive: true,
    prices: {
      m30_piasters: piasters(20_000),
      m45_piasters: piasters(28_000),
      m60_piasters: piasters(35_000),
    },
  };
  /** A $3 fee, 12.00 SAR whose worth is 160 EGP; and $2 in Egypt, 100 EGP. */
  const OPEN: ProgrammeAvailability = {
    open: true,
    assessmentPrice_piasters: piasters(10_000),
    assessmentFees: { egypt_usd_cents: usdCents(200), abroad_usd_cents: usdCents(300) },
    assessmentDurationMinutes: 30,
  };
  const inSaudi = (halalas: number): PricedAmounts => ({
    country: 'SA',
    currency: 'SAR',
    rate: rateOfText('3.75'),
    egpRate: rateOfText('50'),
    discount: null,
    listUnit: money('SAR', 1_200),
    unit: money('SAR', halalas),
    listTotal: money('SAR', 1_200),
    total: money('SAR', halalas),
  });
  const quotedAt = (price?: Money): QuotedSummary => ({
    price_piasters: piasters(16_000),
    ...(price === undefined ? {} : { price }),
    sessionCount: 1,
    sessionDurationMinutes: 30,
    track: 'ijazah_track',
  });
  const hold: PayHoldRow = { ...openHold, sessionCount: 1, countryCode: 'SA' };
  const payTarget: PayTarget = {
    hold,
    packageId: PACKAGE,
    teacherUserId: TEACHER,
    kind: 'assessment',
    price_piasters: null,
  };
  const SEEN = money('SAR', 1_200);

  function quotes(now: PricedAmounts, frozen: PricedAmounts = now) {
    const asked: unknown[] = [];
    const freezes: unknown[] = [];
    const port: NonNullable<PayStore['quotes']> = {
      feeNow: async (_tx, request) => {
        asked.push(request);
        return now;
      },
      freezeFee: async (_tx, request) => {
        freezes.push(request);
        return frozen as Quote;
      },
    };
    return { port, asked, freezes };
  }

  it('writes the fee’s worth in pounds and freezes the fee beside it', async () => {
    const { port, asked, freezes } = quotes(inSaudi(1_200));
    const { store, written } = setUp({ pkg: programmePackage, hold, quotes: port });
    await enrol(store, quotedAt(SEEN), async () => OPEN, payTarget);
    expect(written).toEqual([expect.objectContaining({ price_piasters: 16_000 })]);
    expect(asked).toEqual([{ country: 'SA', unit_usd_cents: 300 }]);
    expect(freezes).toEqual([
      { enrollmentId: ENROLLMENT, country: 'SA', unit_usd_cents: 300, at: NOW },
    ]);
  });

  it('a hold in Egypt is priced and frozen at Egypt’s own fee (006:T085)', async () => {
    const pounds = money('EGP', 10_000);
    const inEgypt: PricedAmounts = {
      ...inSaudi(1_200),
      country: 'EG',
      currency: 'EGP',
      rate: rateOfText('50'),
      listUnit: pounds,
      unit: pounds,
      listTotal: pounds,
      total: pounds,
    };
    const { port, asked, freezes } = quotes(inEgypt);
    const held = { ...hold, countryCode: 'EG' };
    const { store, written } = setUp({ pkg: programmePackage, hold: held, quotes: port });
    const quoted = { ...quotedAt(pounds), price_piasters: piasters(10_000) };
    await enrol(store, quoted, async () => OPEN, { ...payTarget, hold: held });
    expect(written).toEqual([expect.objectContaining({ price_piasters: 10_000 })]);
    expect(asked).toEqual([{ country: 'EG', unit_usd_cents: 200 }]);
    expect(freezes).toEqual([
      { enrollmentId: ENROLLMENT, country: 'EG', unit_usd_cents: 200, at: NOW },
    ]);
  });

  it('a rate that moved since the summary shows the new amount first, nothing written', async () => {
    const { port, freezes } = quotes(inSaudi(1_300));
    const { store, written } = setUp({ pkg: programmePackage, hold, quotes: port });
    const error = await refusal(enrol(store, quotedAt(SEEN), async () => OPEN, payTarget));
    expect(error.code).toBe('SUMMARY_CHANGED');
    expect(error.details).toContainEqual({ path: 'summary.price', code: 'SAR 1300' });
    expect([written, freezes]).toEqual([[], []]);
  });

  it('is compared by its worth in pounds when the app sends no amount of its own', async () => {
    const { port } = quotes(inSaudi(1_200));
    const { store, written } = setUp({ pkg: programmePackage, hold, quotes: port });
    await enrol(store, quotedAt(), async () => OPEN, payTarget);
    expect(written).toHaveLength(1);
    const moved = setUp({ pkg: programmePackage, hold, quotes: quotes(inSaudi(1_300)).port });
    const error = await refusal(enrol(moved.store, quotedAt(), async () => OPEN, payTarget));
    expect(error.code).toBe('SUMMARY_CHANGED');
  });

  it('the discount’s last use gone to another meanwhile refuses with the full fee', async () => {
    const { port } = quotes(inSaudi(600), inSaudi(1_200));
    const { store } = setUp({ pkg: programmePackage, hold, quotes: port });
    const seenHalf = { ...quotedAt(money('SAR', 600)) };
    const error = await refusal(enrol(store, seenHalf, async () => OPEN, payTarget));
    expect(error.code).toBe('SUMMARY_CHANGED');
    expect(error.details).toContainEqual({ path: 'summary.price', code: 'SAR 1200' });
  });

  it('a hold with no country is paid as before, with no quote', async () => {
    const { port, asked, freezes } = quotes(inSaudi(1_200));
    const bare = { ...hold, countryCode: null };
    const { store, written } = setUp({ pkg: programmePackage, hold: bare, quotes: port });
    const quoted = { ...quotedAt(), price_piasters: piasters(10_000) };
    await enrol(store, quoted, async () => OPEN, { ...payTarget, hold: bare });
    expect(written).toEqual([expect.objectContaining({ price_piasters: 10_000 })]);
    expect([asked, freezes]).toEqual([[], []]);
  });

  it('a package booked again freezes no fee: its offer is frozen', async () => {
    const { port, freezes } = quotes(inSaudi(1_200));
    const { store } = setUp({ pkg: programmePackage, hold, quotes: port });
    await enrollOnHold(
      tx,
      payTarget,
      {
        student: { userId: STUDENT, gender: female },
        enrollmentId: ENROLLMENT,
        at: NOW,
        leadHours: 24,
        quoted: quotedAt(SEEN),
        programme: async () => OPEN,
        noAssessment: true,
      },
      store,
    );
    expect(freezes).toEqual([]);
  });

  it('answers the order’s terms with the fee in the country, checked before the gateway', async () => {
    const priced = inSaudi(1_200);
    const terms = (seenNow: QuotedSummary) =>
      payTermsOf(
        payTarget,
        seenNow,
        async () => OPEN,
        async () => priced,
      );
    await expect(terms(quotedAt(SEEN))).resolves.toEqual({
      kind: 'assessment',
      price_piasters: 16_000,
      priced,
    });
    expect((await refusal(terms(quotedAt(money('SAR', 1_100))))).code).toBe('SUMMARY_CHANGED');
  });
});

// 006:T009 (the owner's Q-C5 (a), SRS DEC-112; FR-BOOK-12 with a bare hold): Pay on the student's
// own hold is refused PREVIOUS_CHECKOUT while a programme order of the student is still payable, as
// a payable checkout refuses programme.pay: before the gateway, and again under the student's
// account, the lock programme.pay and a new hold take first.
describe('checkout.pay while a programme order is payable (006:T009, Q-C5 (a))', () => {
  const PROGRAMME = id(81);
  const ORDER_EXPIRES = new Date('2026-11-03T08:07:00Z');
  const programmeOrder = { enrollmentId: PROGRAMME, expiresAt: ORDER_EXPIRES };
  const payable = [
    { path: 'enrollmentId', code: PROGRAMME },
    { path: 'state', code: 'payable' },
    { path: 'expiresAt', code: ORDER_EXPIRES.toISOString() },
  ];

  it('refuses PREVIOUS_CHECKOUT before the gateway on a bare own hold, naming the order and its expiry', async () => {
    const { store, asked } = setUp({ programmeOrder });
    const error = await refusal(
      payTargetOf(tx, { studentUserId: STUDENT, holdId: HOLD, at: NOW }, seen, store),
    );
    expect([error.code, error.details]).toEqual(['PREVIOUS_CHECKOUT', payable]);
    expect(asked).toEqual([`${STUDENT} at ${NOW.toISOString()} after 0 locks`]);
  });

  it('refuses it again under the student’s account, before the slot, writing nothing', async () => {
    const { store, log, written, asked } = setUp({ programmeOrder });
    const error = await refusal(enrol(store));
    expect([error.code, error.details]).toEqual(['PREVIOUS_CHECKOUT', payable]);
    expect(log).toEqual([['lock', 'users', [STUDENT, TEACHER]]]);
    expect(asked).toEqual([`${STUDENT} at ${NOW.toISOString()} after 1 locks`]);
    expect(written).toEqual([]);
  });

  it('pays on when no programme order of the student is payable', async () => {
    const { store, written } = setUp();
    await expect(
      payTargetOf(tx, { studentUserId: STUDENT, holdId: HOLD, at: NOW }, seen, store),
    ).resolves.toMatchObject({ kind: 'package' });
    await enrol(store);
    expect(written).toHaveLength(1);
  });
});

// 006:T039 (B-MW lane c1; ADR 0028 D1, D2; SRS DEC-121; FR-768, FR-770; kernel.md): Pay on a
// checkout of several weekly times locks all its times and all its holds, each table in one call,
// writes the enrollment on the earliest time after the lead (the assessment's), its times in the
// order their first sessions fall, and links the whole group, or nothing.
describe('enrollOnHold: a checkout of several weekly times (006:T039)', () => {
  const SUNDAY = id(42);
  const TUESDAY = id(43);
  const timeOf = (slotId: string, dayOfWeek: number, durationMinutes = 60) =>
    ({ ...slot, id: slotId, dayOfWeek, durationMinutes }) as unknown as SlotRow;
  const slots = [timeOf(SUNDAY, 0), timeOf(TUESDAY, 2), slot];
  const group = [
    { id: HOLD, slotId: SUNDAY },
    { id: id(51), slotId: TUESDAY },
    { id: id(52), slotId: SLOT },
  ];
  const programmePackage: PackageRow = {
    id: PACKAGE,
    subject: { id: id(5), nameAr: 'تجويد', nameEn: 'Tajweed' },
    track: 'ijazah_track',
    isProgramme: true,
    isActive: true,
    prices: {
      m30_piasters: piasters(20_000),
      m45_piasters: piasters(28_000),
      m60_piasters: piasters(35_000),
    },
  };
  const OPEN: ProgrammeAvailability = {
    open: true,
    assessmentPrice_piasters: piasters(20_000),
    assessmentDurationMinutes: 30,
  };
  const seenAssessment: QuotedSummary = {
    price_piasters: piasters(20_000),
    sessionCount: 1,
    sessionDurationMinutes: 30,
    track: 'ijazah_track',
  };
  const hold: PayHoldRow = { ...openHold, slotId: SUNDAY, sessionCount: 1 };
  const payTarget: PayTarget = {
    hold,
    packageId: PACKAGE,
    teacherUserId: TEACHER,
    kind: 'assessment',
    price_piasters: null,
  };
  const world: World = { pkg: programmePackage, hold, group, slots };

  it('locks every time in one call and every hold of the group in one call, each in id order', async () => {
    const { store, log } = setUp(world);
    await enrol(store, seenAssessment, async () => OPEN, payTarget);
    expect(log.slice(0, 3)).toEqual([
      ['lock', 'users', [STUDENT, TEACHER]],
      ['lock', 'availability_slots', [SLOT, SUNDAY, TUESDAY].toSorted()],
      ['lock', 'slot_holds', [HOLD, id(51), id(52)]],
    ]);
  });

  it('writes the enrollment on the earliest time after the lead and its times in that order', async () => {
    // Tuesday 2026-11-03 10:00 Cairo, lead 24 hours: Thursday 5th, Sunday 8th, Tuesday 10th.
    const { store, log, written } = setUp(world);
    await enrol(store, seenAssessment, async () => OPEN, payTarget);
    expect(written).toEqual([
      expect.objectContaining({ slotId: SLOT, quotedFirstSessionLocalDate: '2026-11-05' }),
    ]);
    expect(log.slice(3)).toEqual([
      ['insert enrollment', ENROLLMENT],
      ['link', HOLD, ENROLLMENT],
      [
        'times',
        ENROLLMENT,
        [
          { slotId: SLOT, dayOfWeek: 4, position: 1 },
          { slotId: SUNDAY, dayOfWeek: 0, position: 2 },
          { slotId: TUESDAY, dayOfWeek: 2, position: 3 },
        ],
      ],
    ]);
  });

  it('refuses HOLD_EXPIRED when the group is no longer whole and open, writing no time', async () => {
    const { store, log } = setUp({ ...world, linked: false });
    const error = await refusal(enrol(store, seenAssessment, async () => OPEN, payTarget));
    expect(error.code).toBe('HOLD_EXPIRED');
    expect(log.some(([kind]) => kind === 'times')).toBe(false);
  });

  it('refuses SUMMARY_CHANGED when one of the times is now shorter than the assessment', async () => {
    const short = [timeOf(SUNDAY, 0), timeOf(TUESDAY, 2, 30), slot];
    const { store, written } = setUp({ ...world, slots: short });
    const error = await refusal(
      enrol(
        store,
        { ...seenAssessment, sessionDurationMinutes: 45 },
        async () => ({
          ...OPEN,
          assessmentDurationMinutes: 45,
        }),
        payTarget,
      ),
    );
    expect(error.code).toBe('SUMMARY_CHANGED');
    expect(written).toEqual([]);
  });
});
