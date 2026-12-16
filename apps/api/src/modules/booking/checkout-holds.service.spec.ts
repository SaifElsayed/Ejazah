// T036 — booking's part of the checkout (FR-BOOK-12, FR-356; T005's lock rules), over fakes standing
// for booking's rows, catalog's and identity's entries, payments' orders and T033's placement and
// release. What the fakes show plainly: the order the locks are taken in, that the own hold is
// released before the placement and only when no order on it is payable, and what each branch
// throws. Over the real tables: `tests/db-integrity/checkout.spec.ts`.
import { piasters } from '@ijazah/money';
import type { Occurrence } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { BookablePackage, PackageRow, ProgrammeAvailability } from '../catalog/index.js';
import type { CountryClaim, PayableCountries } from '../pricing/index.js';
import type { CheckoutEnrollmentRow } from './checkout-holds.repository.js';
import { checkoutPricesStandIn } from './checkout-prices.fixtures.js';
import {
  type CheckoutPrices,
  type CheckoutHoldStore,
  type HeldOrders,
  lockOrderTarget,
  type OrderTargetStore,
  PayableCheckout,
  placeCheckoutHold,
  retryTargetOf,
} from './checkout-holds.service.js';
import type { HeldRow } from './holds.repository.js';
import type { HoldTerms, PlacedHold, placeHold, RefusalLog } from './holds.service.js';

const tx = {} as Transaction;
const female = 'female' as RequesterGender;
const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const STUDENT = id(10);
const TEACHER = id(90);
const PACKAGE = id(30);
const SLOT = id(40);
const OLD_SLOT = id(41);
const OWN_HOLD = id(50);
const NEW_HOLD = id(51);
const ENROLLMENT = id(60);
const PAYMENT = id(70);

/** Tuesday 2026-11-03, 10:00 in Cairo. */
const NOW = new Date('2026-11-03T08:00:00Z');
const PAST = new Date('2026-11-03T07:59:00Z');
const LATER = new Date('2026-11-03T08:10:00Z');

const terms: HoldTerms = {
  now: NOW,
  ttlMinutes: 10,
  graceMinutes: 5,
  leadHours: 24,
  bufferWeeks: async () => 0,
  // T070 (rule d): the windows a closing's hold reads.
  windowDays: async () => 14,
};

const bookable: BookablePackage = {
  id: PACKAGE,
  teacherUserId: TEACHER,
  isProgramme: false,
  sessionCount: 4,
  sessionDurationMinutes: 60,
};
const row: PackageRow = {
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
/** 006:T005: a programme package, sold as its assessment (R-504). */
const programmeRow: PackageRow = {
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
/** The fee 200 EGP, the assessment 30 minutes. */
const OPEN = {
  open: true,
  assessmentPrice_piasters: piasters(20_000),
  assessmentDurationMinutes: 30,
} as const;
const occurrence = (date: string): Occurrence =>
  ({
    requestedLocalDate: date,
    requestedStartTimeLocal: '09:00',
    startsAt: `${date}T07:00:00.000Z`,
    endsAt: `${date}T08:00:00.000Z`,
  }) as unknown as Occurrence;

interface World {
  readonly pkg?: BookablePackage | null;
  readonly own?: HeldRow | null;
  readonly ownStillActive?: boolean;
  readonly orders?: HeldOrders;
  readonly name?: string | null;
  /** 005:T016: the active holds on the slot and of the student, beside the own one. */
  readonly around?: readonly HeldRow[];
  /** 006:T005: the package as catalog now answers it, and the programme's availability. */
  readonly row?: PackageRow;
  readonly programme?: ProgrammeAvailability;
  /** 006:T009: the student's active programmes, and payments' payable programme order among them. */
  readonly programmeEnrollments?: readonly string[];
  readonly programmeOrder?: { readonly enrollmentId: string; readonly expiresAt: Date } | null;
  /** 006:T039: the weekly times asked (one, SLOT, by default) and the own hold's group. */
  readonly slotIds?: readonly string[];
  readonly ownGroup?: readonly string[];
  /** 006:T039 (integration): the log the weekly times' refusals are written to. */
  readonly refusalLog?: RefusalLog;
  /** 006:T056: the check of the country, and the country the request claims. */
  readonly countries?: PayableCountries;
  readonly countryClaim?: CountryClaim;
  /** 006:T059: what the summary's price is read by. */
  readonly prices?: CheckoutPrices;
  /** 003:T135: the riwaya of the approved ijazah each package names. */
  readonly riwayas?: ReadonlyMap<string, { id: string; nameAr: string; nameEn: string }>;
}

function setUp(world: World = {}) {
  const log: unknown[][] = [];
  const placedWith: Parameters<typeof placeHold>[3][] = [];
  const asked: string[][] = [];
  const store: CheckoutHoldStore = {
    lockRows: async (_tx, table, ids) => void log.push(['lock', table, [...ids]]),
    packageOf: async () => (world.pkg === undefined ? bookable : world.pkg),
    ownActiveHold: async () => world.own ?? null,
    activeHoldsByIds: async () =>
      world.own === undefined || world.own === null || world.ownStillActive === false
        ? []
        : [world.own],
    // 006:T039 (rule d): the holds around every slot asked, and the own hold's group.
    activeHoldsOn: async (_tx, scope) => [
      ...(world.own === undefined || world.own === null ? [] : [world.own]),
      ...(world.around ?? []).filter(
        (hold) => scope.slotIds.includes(hold.slotId) || hold.studentUserId === scope.studentUserId,
      ),
    ],
    groupMemberIds: async (_tx, ids) => [...new Set([...ids, ...(world.ownGroup ?? [])])].sort(),
    teacherPackageOf: async () => world.row ?? row,
    teacherName: async () => (world.name === undefined ? 'الشيخ' : world.name),
    // 003:T135 (rule d): no listed riwaya unless the case says so; each read recorded.
    packageRiwayasOf: async (_tx, ids) => {
      asked.push([...ids]);
      return world.riwayas ?? new Map();
    },
    programmeEnrollmentsOf: async (_tx, studentUserId) => {
      expect(studentUserId).toBe(STUDENT);
      return world.programmeEnrollments ?? [];
    },
  };
  const placed: PlacedHold = {
    holdId: NEW_HOLD,
    expiresAt: new Date('2026-11-03T08:15:00Z'),
    package: bookable,
    slot: {
      id: SLOT,
      teacherUserId: TEACHER,
      dayOfWeek: 4,
      startTimeLocal: '09:00:00',
      durationMinutes: 60,
      timezone: 'Africa/Cairo',
    },
    slots: [],
    firstSession: occurrence('2026-11-05'),
    lastSession: occurrence('2026-11-26'),
  };
  const run = () =>
    placeCheckoutHold(
      tx,
      {
        userId: STUDENT,
        gender: female,
        ...(world.countryClaim === undefined ? {} : { countryClaim: world.countryClaim }),
      },
      { packageId: PACKAGE, slotIds: world.slotIds ?? [SLOT] },
      {
        terms:
          world.programme === undefined
            ? terms
            : { ...terms, programme: async () => world.programme ?? OPEN },
        orders: async () => new Map(),
        // 005:T016: the placement is a stand-in here, and records no push.
        notices: { record: () => Promise.reject(new Error('no push is recorded here')) },
        heldOrders: async (_tx, enrollmentId) => {
          log.push(['orders', enrollmentId]);
          return world.orders ?? { payable: null, paid: false };
        },
        // 006:T009: payments' read of the student's payable programme order.
        programmeOrders: async (_tx, enrollmentIds, at) => {
          log.push(['programme orders', [...enrollmentIds], at.toISOString()]);
          return world.programmeOrder ?? null;
        },
        store,
        ...(world.refusalLog === undefined ? {} : { log: world.refusalLog }),
        ...(world.countries === undefined ? {} : { countries: world.countries }),
        ...(world.prices === undefined ? {} : { prices: world.prices }),
        place: async (_tx, _student, _request, dependencies) => {
          placedWith.push(dependencies);
          log.push(['place']);
          return placed;
        },
        release: async (_tx, ids, reason) => {
          log.push(['release', [...ids], reason]);
          return { released: [...ids], cancelled: [], keptPending: [] };
        },
      },
    );
  return { asked, log, placedWith, run };
}

const ownHold = (values: Partial<HeldRow> = {}): HeldRow => ({
  id: OWN_HOLD,
  slotId: OLD_SLOT,
  studentUserId: STUDENT,
  enrollmentId: ENROLLMENT,
  expiresAt: LATER,
  ...values,
});

async function thrown(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a refusal');
    },
    (error: unknown) => error,
  );
}

describe('placeCheckoutHold: FR-BOOK-12 (a), the own hold with no payable order', () => {
  it('locks both accounts in one call, the slot, the own hold, its enrollment, asks its orders, releases it checkout_abandoned, then places', async () => {
    const { log, run } = setUp({ own: ownHold() });
    await run();
    expect(log).toEqual([
      ['lock', 'users', [STUDENT, TEACHER]],
      ['lock', 'availability_slots', [SLOT]],
      ['lock', 'slot_holds', [OWN_HOLD]],
      ['lock', 'enrollments', [ENROLLMENT]],
      ['orders', ENROLLMENT],
      ['release', [OWN_HOLD], 'checkout_abandoned'],
      ['place'],
    ]);
  });

  it('releases an own hold with no enrollment without asking for orders', async () => {
    const { log, run } = setUp({ own: ownHold({ enrollmentId: null }) });
    await run();
    expect(log.filter(([kind]) => kind !== 'lock')).toEqual([
      ['release', [OWN_HOLD], 'checkout_abandoned'],
      ['place'],
    ]);
  });

  it('leaves an expired own hold, and one released meanwhile, to the placement', async () => {
    for (const world of [
      { own: ownHold({ expiresAt: PAST }) },
      { own: ownHold(), ownStillActive: false },
    ]) {
      const { log, run } = setUp(world);
      await run();
      expect(log.some(([kind]) => kind === 'release')).toBe(false);
      expect(log.at(-1)).toEqual(['place']);
    }
  });

  it('answers the hold with the summary in FR-358’s order and the previews', async () => {
    const { run } = setUp();
    const answer = await run();
    expect(answer).toMatchObject({
      holdId: NEW_HOLD,
      summary: {
        teacher: { teacherId: TEACHER, displayName: 'الشيخ' },
        subject: row.subject,
        track: 'recitation',
        sessionCount: 4,
        sessionDurationMinutes: 60,
        price_piasters: 100_000,
      },
    });
    expect(answer.firstSession.requestedLocalDate).toBe('2026-11-05');
  });

  it('locks nothing before the placement for an unknown package and for the buyer who is the teacher', async () => {
    for (const pkg of [null, { ...bookable, teacherUserId: STUDENT }]) {
      const { log, run } = setUp({ pkg, own: ownHold() });
      await run();
      expect(log).toEqual([['place']]);
    }
  });
});

describe('placeCheckoutHold: a programme package’s assessment (006:T005; FR-701, R-504)', () => {
  it('answers the summary of the assessment: one session at its length, at the fee', async () => {
    const { run } = setUp({ row: programmeRow, programme: OPEN });
    await expect(run()).resolves.toMatchObject({
      summary: {
        subject: programmeRow.subject,
        track: 'ijazah_track',
        sessionCount: 1,
        sessionDurationMinutes: 30,
        price_piasters: 20_000,
      },
    });
  });

  it('refuses CONFLICT with the cause when the programme closed after the placement', async () => {
    const { run } = setUp({
      row: programmeRow,
      programme: { open: false, refusal: 'assessment_fee_unset' },
    });
    await expect(run()).rejects.toEqual(
      new DomainError('CONFLICT', undefined, {
        details: [{ path: 'cause', code: 'assessment_fee_unset' }],
      }),
    );
  });
});

// 003:T135 (FR-358 as amended; the owner's «أ», 2026-12-14): the hold's summary names the riwaya of
// the approved ijazah its package names, read once in one batched read.
describe('placeCheckoutHold: the summary’s riwaya (003:T135)', () => {
  const HAFS = {
    id: '01a1231c-0000-7000-8000-000000000210',
    nameAr: 'حفص عن عاصم',
    nameEn: 'Hafs from Asim',
  };

  it('answers the held package’s riwaya, asked for that package once', async () => {
    const { asked, run } = setUp({ riwayas: new Map([[PACKAGE, HAFS]]) });
    const answer = await run();
    expect(answer.summary.riwaya).toEqual(HAFS);
    expect(asked).toEqual([[PACKAGE]]);
  });

  it('answers no riwaya key when the package names none the read answers', async () => {
    const { run } = setUp();
    expect('riwaya' in (await run()).summary).toBe(false);
  });
});

describe('placeCheckoutHold: FR-BOOK-12 (b), the own hold with a payable or paid order', () => {
  it('throws PayableCheckout with the order, releasing nothing and placing nothing', async () => {
    const order = { paymentId: PAYMENT, gatewayOrderId: 'fake_ord_1', expiresAt: LATER };
    const { log, run } = setUp({ own: ownHold(), orders: { payable: order, paid: false } });
    const error = await thrown(run());
    expect(error).toBeInstanceOf(PayableCheckout);
    expect((error as PayableCheckout).order).toEqual(order);
    expect((error as PayableCheckout).enrollmentId).toBe(ENROLLMENT);
    expect(log.some(([kind]) => kind === 'release' || kind === 'place')).toBe(false);
  });

  it('refuses PREVIOUS_CHECKOUT as processing when an order on it is paid', async () => {
    const { log, run } = setUp({ own: ownHold(), orders: { payable: null, paid: true } });
    const error = await thrown(run());
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe('PREVIOUS_CHECKOUT');
    expect((error as DomainError).details).toEqual([
      { path: 'enrollmentId', code: ENROLLMENT },
      { path: 'state', code: 'processing' },
    ]);
    expect(log.some(([kind]) => kind === 'release' || kind === 'place')).toBe(false);
  });
});

const enrollment = (values: Partial<CheckoutEnrollmentRow> = {}): CheckoutEnrollmentRow => ({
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
  snapshotSubjectId: id(5),
  snapshotSlotTimezone: 'Africa/Cairo',
  snapshotTrack: 'recitation',
  quotedFirstSessionLocalDate: new Date('2026-11-05T00:00:00Z'),
  ...values,
});

function targetStore(world: {
  enrollment?: CheckoutEnrollmentRow | null;
  hold?: HeldRow | null;
  status?: CheckoutEnrollmentRow['status'] | null;
  /** 006:T005: the enrollment's package as catalog answers it. */
  pkg?: PackageRow | null;
}) {
  const log: unknown[][] = [];
  const store: OrderTargetStore = {
    lockRows: async (_tx, table, ids) => void log.push(['lock', table, [...ids]]),
    studentEnrollment: async () =>
      world.enrollment === undefined ? enrollment() : world.enrollment,
    activeHoldOfEnrollment: async () => world.hold ?? null,
    activeHoldsByIds: async () =>
      world.hold === undefined || world.hold === null ? [] : [world.hold],
    enrollmentStatus: async () => (world.status === undefined ? 'pending_payment' : world.status),
    packageOf: async (_tx, teacherUserId, packageId) => {
      log.push(['packageOf', teacherUserId, packageId]);
      return world.pkg === undefined ? row : world.pkg;
    },
  };
  return { log, store };
}

describe('retryTargetOf: only the student’s own enrollment (M3)', () => {
  it('answers NOT_FOUND for another student’s enrollment and an unknown one', async () => {
    const { store } = targetStore({ enrollment: null });
    const error = await thrown(retryTargetOf(tx, STUDENT, ENROLLMENT, store));
    expect((error as DomainError).code).toBe('NOT_FOUND');
  });

  it('answers the enrollment and its active hold', async () => {
    const hold = ownHold();
    const { store } = targetStore({ hold });
    await expect(retryTargetOf(tx, STUDENT, ENROLLMENT, store)).resolves.toEqual({
      enrollment: enrollment(),
      hold,
      kind: 'package',
    });
  });

  it('answers an assessment for a programme package’s enrollment, reading its package (006:T005)', async () => {
    const { store, log } = targetStore({ pkg: programmeRow, hold: ownHold() });
    await expect(retryTargetOf(tx, STUDENT, ENROLLMENT, store)).resolves.toMatchObject({
      kind: 'assessment',
    });
    expect(log).toEqual([['packageOf', TEACHER, PACKAGE]]);
  });
});

describe('lockOrderTarget: the hold, then the enrollment, read again under the locks (FR-356, T005)', () => {
  const target = { holdId: OWN_HOLD, enrollmentId: ENROLLMENT, studentUserId: STUDENT };
  const payable = () => true;

  it('locks the hold, then the enrollment, and passes while all holds', async () => {
    const { log, store } = targetStore({ hold: ownHold() });
    await lockOrderTarget(tx, target, payable, store);
    expect(log).toEqual([
      ['lock', 'slot_holds', [OWN_HOLD]],
      ['lock', 'enrollments', [ENROLLMENT]],
    ]);
  });

  it.each([
    ['the hold released meanwhile', { hold: null }],
    ['the hold linked to another enrollment', { hold: ownHold({ enrollmentId: id(61) }) }],
    ['the enrollment cancelled meanwhile', { hold: ownHold(), status: 'cancelled' as const }],
  ])('refuses ORDER_NOT_PAYABLE for %s', async (_name, world) => {
    const { store } = targetStore(world);
    const error = await thrown(lockOrderTarget(tx, target, payable, store));
    expect((error as DomainError).code).toBe('ORDER_NOT_PAYABLE');
  });

  it('refuses ORDER_NOT_PAYABLE past the last moment an order may be created on the hold', async () => {
    const { store } = targetStore({ hold: ownHold() });
    const error = await thrown(lockOrderTarget(tx, target, () => false, store));
    expect((error as DomainError).code).toBe('ORDER_NOT_PAYABLE');
  });
});

describe('placeCheckoutHold: the accounts first (005:T016, the follow-up under T016)', () => {
  it('locks, in its one users call, the students of the slot’s active holds beside both accounts', async () => {
    const OTHER = id(20);
    const { log, run } = setUp({
      around: [
        {
          id: id(52),
          slotId: SLOT,
          studentUserId: OTHER,
          enrollmentId: id(61),
          expiresAt: new Date('2026-11-03T07:00:00Z'),
        },
      ],
    });
    await run();
    expect(log.filter(([, table]) => table === 'users')).toEqual([
      ['lock', 'users', [STUDENT, OTHER, TEACHER].sort()],
    ]);
  });
});

describe('placeCheckoutHold: a payable programme order refuses a new hold (006:T009, FR-BOOK-12)', () => {
  const PROGRAMME = id(81);
  const PROGRAMME_ORDER_EXPIRES = new Date('2026-11-03T08:09:00Z');

  it('refuses PREVIOUS_CHECKOUT as payable after the accounts and the slot, releasing and placing nothing', async () => {
    const { log, run } = setUp({
      own: ownHold(),
      programmeEnrollments: [PROGRAMME],
      programmeOrder: { enrollmentId: PROGRAMME, expiresAt: PROGRAMME_ORDER_EXPIRES },
    });
    const error = await thrown(run());
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe('PREVIOUS_CHECKOUT');
    expect((error as DomainError).details).toEqual([
      { path: 'enrollmentId', code: PROGRAMME },
      { path: 'state', code: 'payable' },
      { path: 'expiresAt', code: PROGRAMME_ORDER_EXPIRES.toISOString() },
    ]);
    expect(log).toEqual([
      ['lock', 'users', [STUDENT, TEACHER]],
      ['lock', 'availability_slots', [SLOT]],
      ['programme orders', [PROGRAMME], terms.now.toISOString()],
    ]);
  });

  it('places the hold when the student’s programme has no payable order', async () => {
    const { log, run } = setUp({ programmeEnrollments: [PROGRAMME], programmeOrder: null });
    await run();
    expect(log).toContainEqual(['programme orders', [PROGRAMME], terms.now.toISOString()]);
    expect(log.at(-1)).toEqual(['place']);
  });

  it('asks payments nothing for a student with no active programme', async () => {
    const { log, run } = setUp();
    await run();
    expect(log.some(([kind]) => kind === 'programme orders')).toBe(false);
  });
});

// 006:T039 (B-MW lane c1; ADR 0028 D2; kernel.md): a new checkout of several weekly times locks the
// students around every time, all the times in one call, and the own checkout's whole group.
describe('placeCheckoutHold: the pricing country (006:T056, FR-805, FR-808)', () => {
  const asked: unknown[] = [];
  const payable = {
    ofRequest: async (_tx: Transaction, who: unknown) => {
      asked.push(who);
      return 'SA';
    },
    ofHold: async () => 'SA',
  };
  const claim = { code: 'SA', source: 'play' } as const;

  it('asks once for the student and the country claimed, and hands the country to the placement', async () => {
    const { run, placedWith } = setUp({ countries: payable, countryClaim: claim });
    await run();
    expect(asked).toEqual([{ userId: STUDENT, claim }]);
    expect(placedWith.map(({ countryCode }) => countryCode)).toEqual(['SA']);
  });

  it('refused: no lock taken, no earlier checkout ended, nothing placed', async () => {
    const refused = new DomainError('CONFLICT');
    const countries = { ...payable, ofRequest: () => Promise.reject(refused) };
    const { run, log, placedWith } = setUp({ countries, own: ownHold() });
    await expect(run()).rejects.toBe(refused);
    expect([log, placedWith]).toEqual([[], []]);
  });
});

// 006:T059 (FR-805, FR-807, FR-808): the summary's price in the currency of the hold's country, by the
// package's own track's fee, and the published pounds its worth.
describe('placeCheckoutHold: the summary’s price in the student’s currency (006:T059)', () => {
  const countries: PayableCountries = { ofRequest: async () => 'SA', ofHold: async () => 'SA' };
  const FEES = { ijazah_track: 300, recitation: 400 };
  const saudi = { payable: true, country: 'SA', currency: 'SAR' } as const;

  it.each([
    ['recitation', 1_500],
    ['ijazah_track', 1_200],
  ] as const)('prices a %s package’s assessment at its own track’s fee', async (track, minor) => {
    const prices = checkoutPricesStandIn(FEES, saudi);
    const { run } = setUp({
      row: { ...programmeRow, track },
      programme: OPEN,
      countries,
      prices,
    });
    const { summary } = await run();
    expect(summary.price).toEqual({ currency: 'SAR', amount_minor: minor });
    // 15 and 12 riyals at 3.75, at 50 pounds to the dollar.
    expect(summary.price_piasters).toBe((minor * 50) / 3.75);
    expect(summary).not.toHaveProperty('notPayable');
    // The hold's country, without the user (FR-808).
    expect(prices.asked).toEqual([{ userId: null, claim: { code: 'SA', source: 'play' } }]);
  });

  it('stays in pounds where no price is bound, and for a package of the shape before', async () => {
    const bare = await setUp({ row: programmeRow, programme: OPEN, countries }).run();
    expect(bare.summary).not.toHaveProperty('price');
    const prices = checkoutPricesStandIn(FEES, saudi);
    const before = await setUp({ countries, prices }).run();
    expect(before.summary).not.toHaveProperty('price');
    expect(before.summary.price_piasters).toBe(100_000);
  });
});

describe('placeCheckoutHold: the weekly times (006:T039)', () => {
  it('locks the students around every time in the users call, then every time in one call in id order', async () => {
    const OTHER = id(20);
    const SECOND = id(39);
    const { log, run } = setUp({
      slotIds: [SLOT, SECOND],
      around: [{ ...ownHold({ id: id(53), slotId: SECOND, studentUserId: OTHER }) }],
    });
    await run();
    expect(log.slice(0, 2)).toEqual([
      ['lock', 'users', [STUDENT, OTHER, TEACHER].sort()],
      ['lock', 'availability_slots', [SECOND, SLOT]],
    ]);
  });

  it('locks the own checkout’s whole group in one call before it is released', async () => {
    const { log, run } = setUp({ own: ownHold(), ownGroup: [OWN_HOLD, id(52)] });
    await run();
    expect(log).toContainEqual(['lock', 'slot_holds', [OWN_HOLD, id(52)]]);
    expect(log.filter(([kind, table]) => kind === 'lock' && table === 'slot_holds')).toHaveLength(
      1,
    );
  });

  it('hands the placement the log its refusals are written to (the integration, 006:T039)', async () => {
    const refusalLog: RefusalLog = { info: () => undefined };
    const { placedWith, run } = setUp({ refusalLog });
    await run();
    expect(placedWith).toHaveLength(1);
    expect(placedWith[0]?.log).toBe(refusalLog);
  });
});
