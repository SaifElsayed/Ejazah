// 006:T005 (FR-701, R-504, R-507; U-1, N-12; Q-5 (a)) — the assessment's terms and the student's
// own programme's weekly time.
//
// A package with a count and a length is booked as today; a programme package is booked as its
// assessment: one session at `assessment_duration_minutes` on any weekly time at least that long,
// priced at the assessment's fee, or refused with the switch's or the fee's cause while the
// programme is closed. An active programme's weekly time is answered as its occurrences overlapping a
// window, each resolved on its own date by `packages/time` in the enrollment's zone, so every booking
// path can read it as occupied. Over fakes; the query is `programmes.repository.spec.ts`'s.
//
// 006:T007: the offer (its own section below).
import type { ProgrammeNotesUpdateInput, ProgrammeOfferInput } from '@ijazah/contracts';
import { piasters, programmeOfferAmounts, toPlainNumber } from '@ijazah/money';
import { addHours, addSeconds } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type {
  BookablePackage,
  PackageRow,
  ProgrammeAvailability,
  SlotRow,
} from '../catalog/index.js';
import type { AssessmentOutcome } from '../sessions/index.js';
import type { HeldRow } from './holds.repository.js';
import type { TeacherWeek } from './offer-stretch.service.js';
import { assessmentOutcomeHeld } from './programme-close.service.js';
import type {
  ActiveProgrammeSlot,
  FrozenOffer,
  OfferEnrollment,
  OfferSwap,
  PayEnrollment,
  ProgrammeFacts,
} from './programmes.repository.js';
import {
  bookingTermsOf,
  checkedProgrammePay,
  createProgrammeServices,
  createProgrammeWindows,
  fitsSlot,
  offerWindowOf,
  type PairNotes,
  type ProgrammeCancelStore,
  type ProgrammeOfferStore,
  type ProgrammePayOrders,
  type ProgrammePayStore,
  type ProgrammeServiceDependencies,
  type ProgrammeServices,
  type ProgrammeMonth,
  type ProgrammeTimesStore,
  type ProgrammeWindowStore,
  programmeTimesOf,
  purchaseTermsOf,
  refusedStart,
  startProgramme,
  withProgrammeTimes,
} from './programmes.service.js';

const TEACHER = '0199d0a0-0000-7000-8000-0000000005d1';
const STUDENT = '0199d0a0-0000-7000-8000-0000000005d2';
const PACKAGE = '0199d0a0-0000-7000-8000-0000000005d3';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000005e1';
const OTHER_ENROLLMENT = '0199d0a0-0000-7000-8000-0000000005e2';
const SLOT = '0199d0a0-0000-7000-8000-0000000005f1';
const CAIRO = 'Africa/Cairo';

const tx = {} as Transaction;

const fixed: BookablePackage = {
  id: PACKAGE,
  teacherUserId: TEACHER,
  isProgramme: false,
  sessionCount: 8,
  sessionDurationMinutes: 45,
};
const PRICES = {
  m30_piasters: piasters(20_000),
  m45_piasters: piasters(28_000),
  m60_piasters: piasters(35_000),
};
const programme: BookablePackage = {
  id: PACKAGE,
  teacherUserId: TEACHER,
  isProgramme: true,
  // 006:T028 (rule d): whose switch, fee and length the booking reads.
  track: 'ijazah_track',
  // 006:T058 (rule d): no price, which no booking reads from the package here.
};
const SUBJECT = { id: '0199d0a0-0000-7000-8000-000000000561', nameAr: 'القرآن', nameEn: "Qur'an" };
const fixedRow: PackageRow = {
  id: PACKAGE,
  subject: SUBJECT,
  isActive: true,
  track: 'recitation',
  isProgramme: false,
  sessionCount: 8,
  sessionDurationMinutes: 45,
  price_piasters: piasters(160_000),
};
const programmeRow: PackageRow = {
  id: PACKAGE,
  subject: SUBJECT,
  isActive: true,
  track: 'ijazah_track',
  isProgramme: true,
  prices: PRICES,
};

/** The fee 200 EGP = 20,000 piasters; the assessment 30 minutes (§3.14's default). */
const OPEN: ProgrammeAvailability = {
  open: true,
  assessmentPrice_piasters: piasters(20_000),
  assessmentDurationMinutes: 30,
};

function readerOf(availability: ProgrammeAvailability) {
  const calls: string[] = [];
  return {
    calls,
    read: async () => {
      calls.push('programme');
      return availability;
    },
  };
}

describe('the terms a package is booked on (FR-701, R-504)', () => {
  it('books a package with a count and a length as today, reading no programme setting', async () => {
    const { read, calls } = readerOf(OPEN);
    await expect(bookingTermsOf(fixed, read)).resolves.toStrictEqual({
      kind: 'package',
      sessionCount: 8,
      sessionDurationMinutes: 45,
    });
    expect(calls).toEqual([]);
  });

  it('books a programme package as its assessment: one session at the assessment’s length', async () => {
    await expect(bookingTermsOf(programme, readerOf(OPEN).read)).resolves.toStrictEqual({
      kind: 'assessment',
      sessionCount: 1,
      sessionDurationMinutes: 30,
    });
  });

  it('refuses a programme package while the switch is off or the fee is unset (Q-5 (a))', async () => {
    for (const refusal of ['programme_disabled', 'assessment_fee_unset'] as const) {
      await expect(
        bookingTermsOf(programme, readerOf({ open: false, refusal }).read),
      ).resolves.toStrictEqual({ refusal });
    }
  });

  it('prices a package at its total and an assessment at the fee (FR-701, FR-702)', async () => {
    await expect(purchaseTermsOf(fixedRow, readerOf(OPEN).read)).resolves.toStrictEqual({
      kind: 'package',
      sessionCount: 8,
      sessionDurationMinutes: 45,
      price_piasters: piasters(160_000),
    });
    await expect(purchaseTermsOf(programmeRow, readerOf(OPEN).read)).resolves.toStrictEqual({
      kind: 'assessment',
      sessionCount: 1,
      sessionDurationMinutes: 30,
      price_piasters: piasters(20_000),
    });
  });

  it('refuses to price a programme package while the programme is closed', async () => {
    await expect(
      purchaseTermsOf(
        programmeRow,
        readerOf({ open: false, refusal: 'assessment_fee_unset' }).read,
      ),
    ).resolves.toStrictEqual({ refusal: 'assessment_fee_unset' });
  });

  it('fits a package on a slot of exactly its length, an assessment on one at least as long (R-504)', () => {
    const pkg = { kind: 'package', sessionCount: 8, sessionDurationMinutes: 45 } as const;
    const assessment = { kind: 'assessment', sessionCount: 1, sessionDurationMinutes: 30 } as const;
    expect([30, 45, 60].map((minutes) => fitsSlot(pkg, minutes))).toEqual([false, true, false]);
    expect([30, 45, 60].map((minutes) => fitsSlot(assessment, minutes))).toEqual([
      true,
      true,
      true,
    ]);
    const longAssessment = { ...assessment, sessionDurationMinutes: 45 };
    expect([30, 45, 60].map((minutes) => fitsSlot(longAssessment, minutes))).toEqual([
      false,
      true,
      true,
    ]);
  });

  it('answers a closed programme as CONFLICT with the cause, as every programme refusal', () => {
    expect(refusedStart('programme_disabled')).toEqual(
      new DomainError('CONFLICT', undefined, {
        details: [{ path: 'cause', code: 'programme_disabled' }],
      }),
    );
  });
});

/** Thursday 09:00 for 60 minutes in Cairo, saved in Riyadh's zone to show the enrollment's zone wins. */
const thursdayNine: SlotRow = {
  id: SLOT,
  dayOfWeek: 4,
  startTimeLocal: '09:00:00',
  durationMinutes: 60,
  timezone: 'Asia/Riyadh',
  isActive: true,
  createdAt: new Date('2026-10-01T00:00:00Z'),
};

/** 006:T039: a second weekly time, Sunday 18:00 for 60 minutes. */
const SUNDAY_SLOT = '0199d0a0-0000-7000-8000-0000000005b9';
const sundayEighteen: SlotRow = {
  ...thursdayNine,
  id: SUNDAY_SLOT,
  dayOfWeek: 0,
  startTimeLocal: '18:00:00',
};

function timesStoreOf(
  rows: {
    enrollmentId: string;
    slotId: string;
    timezone: string;
    lessonMinutes?: number;
    acceptedNext?: ActiveProgrammeSlot['acceptedNext'];
  }[],
  weeklyTimes: ReadonlyMap<string, readonly string[]> = new Map(),
  months: ReadonlyMap<string, ProgrammeMonth> = new Map(),
) {
  const reads: unknown[][] = [];
  const store: ProgrammeTimesStore = {
    // 006:T039: an enrollment with no `enrollment_slots` row answers none (its one slot).
    currentSlotIdsOf: async (_tx, enrollmentId) => weeklyTimes.get(enrollmentId) ?? [],
    activeProgrammeSlotsOf: async (_tx, studentUserIds, exceptEnrollmentId) => {
      reads.push(['activeProgrammeSlotsOf', studentUserIds, exceptEnrollmentId]);
      // 006:T048: a lesson no longer than its time, unless told.
      return rows
        .filter(({ enrollmentId }) => enrollmentId !== exceptEnrollmentId)
        .map((row) => ({
          lessonMinutes: 30,
          studentUserId: STUDENT,
          packageId: PACKAGE,
          acceptedNext: [],
          ...row,
        }));
    },
    monthsOf: async (_tx, programmes) => {
      reads.push(['monthsOf', programmes.map(({ enrollmentId }) => enrollmentId)]);
      return months;
    },
    readSlot: async (_tx, slotId) => {
      reads.push(['readSlot', slotId]);
      return [thursdayNine, sundayEighteen].find(({ id }) => id === slotId) ?? null;
    },
  };
  return { store, reads };
}

const asText = (times: readonly { startsAt: Date; endsAt: Date }[]) =>
  times.map(({ startsAt, endsAt }) => [startsAt.toISOString(), endsAt.toISOString()]);

describe('the student’s own programme’s weekly time (U-1, N-12)', () => {
  const window = { from: new Date('2026-11-03T00:00:00Z'), to: new Date('2026-11-20T00:00:00Z') };

  it('answers each week’s occurrence inside the window, in the enrollment’s zone, for the slot’s length', async () => {
    const { store, reads } = timesStoreOf([
      { enrollmentId: ENROLLMENT, slotId: SLOT, timezone: CAIRO },
    ]);
    const times = await programmeTimesOf(tx, [STUDENT], window, { store });
    expect(asText(times)).toEqual([
      ['2026-11-05T07:00:00.000Z', '2026-11-05T08:00:00.000Z'],
      ['2026-11-12T07:00:00.000Z', '2026-11-12T08:00:00.000Z'],
      ['2026-11-19T07:00:00.000Z', '2026-11-19T08:00:00.000Z'],
    ]);
    expect(reads).toEqual([
      ['activeProgrammeSlotsOf', [STUDENT], undefined],
      ['readSlot', SLOT],
    ]);
  });

  it('answers an occurrence that only overlaps the window’s start, and none that only touches its end', async () => {
    const { store } = timesStoreOf([{ enrollmentId: ENROLLMENT, slotId: SLOT, timezone: CAIRO }]);
    const edges = {
      from: new Date('2026-11-05T07:30:00Z'),
      to: new Date('2026-11-12T07:00:00Z'),
    };
    expect(asText(await programmeTimesOf(tx, [STUDENT], edges, { store }))).toEqual([
      ['2026-11-05T07:00:00.000Z', '2026-11-05T08:00:00.000Z'],
    ]);
  });

  it('resolves each week on its own date across Cairo’s April 2026 change', async () => {
    const { store } = timesStoreOf([{ enrollmentId: ENROLLMENT, slotId: SLOT, timezone: CAIRO }]);
    const april = { from: new Date('2026-04-20T00:00:00Z'), to: new Date('2026-05-02T00:00:00Z') };
    expect(asText(await programmeTimesOf(tx, [STUDENT], april, { store }))).toEqual([
      ['2026-04-23T07:00:00.000Z', '2026-04-23T08:00:00.000Z'],
      ['2026-04-30T06:00:00.000Z', '2026-04-30T07:00:00.000Z'],
    ]);
  });

  it('leaves out the enrollment it is asked for (its own make-up, its own postponement)', async () => {
    const { store, reads } = timesStoreOf([
      { enrollmentId: ENROLLMENT, slotId: SLOT, timezone: CAIRO },
    ]);
    const times = await programmeTimesOf(tx, [STUDENT], window, {
      store,
      exceptEnrollmentId: ENROLLMENT,
    });
    expect(times).toEqual([]);
    expect(reads).toEqual([['activeProgrammeSlotsOf', [STUDENT], ENROLLMENT]]);
  });

  it('answers nothing, reading no slot, for a student with no active programme', async () => {
    const { store, reads } = timesStoreOf([]);
    expect(await programmeTimesOf(tx, [STUDENT], window, { store })).toEqual([]);
    expect(reads).toEqual([['activeProgrammeSlotsOf', [STUDENT], undefined]]);
  });

  it('adds the student’s programme times, and only the student’s, to the parties’ busy times', async () => {
    const asked: unknown[] = [];
    const base = async () => [
      { startsAt: new Date('2026-11-04T07:00:00Z'), endsAt: new Date('2026-11-04T08:00:00Z') },
    ];
    const read = withProgrammeTimes(base, async (_tx, studentUserIds, at) => {
      asked.push([studentUserIds, at]);
      return [
        { startsAt: new Date('2026-11-05T07:00:00Z'), endsAt: new Date('2026-11-05T08:00:00Z') },
      ];
    });
    const times = await read(tx, { studentUserId: STUDENT, teacherUserId: TEACHER }, window);
    expect(asText(times)).toEqual([
      ['2026-11-04T07:00:00.000Z', '2026-11-04T08:00:00.000Z'],
      ['2026-11-05T07:00:00.000Z', '2026-11-05T08:00:00.000Z'],
    ]);
    expect(asked).toEqual([[[STUDENT], window]]);
  });

  it('answers another programme of the student beside the one left out', async () => {
    const { store } = timesStoreOf([
      { enrollmentId: ENROLLMENT, slotId: SLOT, timezone: CAIRO },
      { enrollmentId: OTHER_ENROLLMENT, slotId: SLOT, timezone: CAIRO },
    ]);
    const times = await programmeTimesOf(tx, [STUDENT], window, {
      store,
      exceptEnrollmentId: ENROLLMENT,
    });
    expect(times).toHaveLength(3);
  });
});

describe('the programme row (R-504)', () => {
  it('writes the confirmed assessment’s programme `awaiting_offer`, once whatever runs twice', async () => {
    const calls: unknown[] = [];
    const client = {
      programme: {
        createMany: async (query: unknown) => {
          calls.push(query);
          return { count: 1 };
        },
      },
      enrollment: { findUniqueOrThrow: async () => ({ snapshotTrack: 'recitation' }) },
      // 006:T040 (rule d; §H 52 (3)): no hold carries preferences.
      slotHold: { findFirst: async () => null },
    } as unknown as Transaction;
    // 006:T024 (the owner's Q-d1 and Q-d2 (b)): the order's rates and the enrollment's track.
    await startProgramme(client, ENROLLMENT, {
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: null,
    });
    expect(calls).toEqual([
      {
        data: [
          {
            enrollmentId: ENROLLMENT,
            state: 'awaiting_offer',
            track: 'recitation',
            teacherSharePercent: 70,
            assessmentTeacherPercent: 70,
            halfReleasePercent: null,
          },
        ],
        skipDuplicates: true,
      },
    ]);
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T007 (FR-705, FR-706a; R-505, R-506, R-507; K-5) — the offer. Over a recording store: the
// locks in kernel.md's order (the teacher's account, the programme, the enrollment), the offer and
// the snapshot written once on the keyed effect's transaction, the amounts from the function payments
// hands in, each refusal `CONFLICT` with its cause, nothing written and one line logged, and the
// live signal to both parties. The rows against Postgres are `tests/db-integrity/programme-offer.spec.ts`'.

/** The DEC-94 example: the 45-minute price 250 EGP, 40 sessions, 10,000 EGP in 10 months. */
const OFFER_PRICES = {
  m30_piasters: piasters(20_000),
  m45_piasters: piasters(25_000),
  m60_piasters: piasters(30_000),
};
const OFFER_PACKAGE: PackageRow = { ...programmeRow, prices: OFFER_PRICES };
const OTHER_TEACHER = '0199d0a0-0000-7000-8000-0000000005d9';
const KEY = '0199d0a0-0000-7000-8000-0000000005aa';

/** Session 1 done, Monday 18:00 Cairo (16:00Z): the offer is due Tuesday 16:00Z (24 h). */
const MONDAY_END = new Date('2026-11-23T16:00:00Z');
const TUESDAY_MORNING = new Date('2026-11-24T10:00:00Z');

// 006:T008 (rule d: T007's seam replaced, Q-3 (a) amended): session 1's outcome chain as sessions'
// entry answers it, in place of the sessions' rows.
const delivered = (endsAt: Date): AssessmentOutcome => ({ kind: 'delivered', endsAt });
const WAITING: AssessmentOutcome = { kind: 'waiting' };

/** 006:T046 (SRS DEC-128; FR-794): the teacher's «ملاحظات التقييم», two lines. */
const OFFER_NOTES = 'يحفظ جزء عم\nجاهز للإجازة بعد المراجعة';

const OFFER_INPUT: ProgrammeOfferInput = {
  enrollmentId: ENROLLMENT,
  // 006:T046 (FR-794, FR-797): the notes; the old three, sent by an old build, are ignored.
  assessmentNotes: OFFER_NOTES,
  level: 'يحفظ جزء عم',
  readiness: 'جاهز',
  expectedLength: 'عشرة أشهر',
  durationMinutes: 45,
  sessionCount: 40,
  idempotencyKey: KEY,
};

type Standing = Awaited<ReturnType<ProgrammeOfferStore['readStanding']>>;

interface OfferWorld {
  enrollment: OfferEnrollment | null;
  standing: Standing;
  outcome: AssessmentOutcome;
  /** 006:T029 (Q-s10 (a)): the outcome read through the shared reader, in place of `outcome`. */
  outcomeOf?: ProgrammeOfferStore['assessmentOutcome'];
  /** 006:T008: the latest `extended` `no_offer` item's decision instant. */
  extendedAt: Date | null;
  slotMinutes: number;
  pkg: PackageRow | null;
  now: Date;
  moved: boolean;
  /** 006:T040: the enrollment's current weekly times; SLOT alone unless a spec names more. */
  times: readonly string[];
  /** 006:T040: a time's own length, `slotMinutes` for any time not named. */
  minutesOf: Readonly<Record<string, number>>;
  /** 006:T040 (§H 45): a time's stored day, 1 (Monday) for any time not named. */
  daysOf: Readonly<Record<string, number>>;
  /** 006:T040 (§H 45): every slot of the teacher, active or not (catalog's `teacherSlotsOf`). */
  teacherSlots: readonly SlotRow[];
  /** 006:T040 (§H 45): the slots another hold or enrollment uses now. */
  inUse: readonly string[];
  /** 006:T040 (§H 52 (2), Q-d1 (a)): whether `enrollments.slot_id` still named the first time. */
  firstMoved: boolean;
  /** 006:T040 (the review of 2026-12-03): the parties' busy times the overlap check reads. */
  busy: readonly { readonly startsAt: Date; readonly endsAt: Date }[];
  /** 006:T049: the pair's notes on the programme's track as they stand; null before the first offer. */
  notes: PairNotes | null;
  /** 006:T048: `offer_stretch_enabled`, on unless a case says so. */
  stretch: 0 | 1;
  /** 005:T043: why the notes' edit is closed, none unless a case says so. */
  notesClosed?: 'gender_mismatch' | 'chat_blocked';
  /** 006:T048: the teacher's week, the enrollment's own uses left out; empty unless a case says so. */
  week: TeacherWeek;
}

const ACTIVE_TEACHER: Standing = {
  accountStatus: 'active',
  teacher: { verificationStatus: 'approved', applicationStatus: 'approved' },
};

function offerWorld({
  limitHours = 24,
  ...change
}: Partial<OfferWorld> & { readonly limitHours?: number } = {}) {
  const world: OfferWorld = {
    enrollment: {
      id: ENROLLMENT,
      studentUserId: STUDENT,
      teacherUserId: TEACHER,
      packageId: PACKAGE,
      slotId: SLOT,
      status: 'confirmed',
      state: 'awaiting_offer',
      // 006:T028 (rule d): an ijazah-track programme after a paid assessment.
      track: 'ijazah_track',
      assessmentKind: 'paid',
      bookedAt: null,
    },
    standing: ACTIVE_TEACHER,
    outcome: delivered(MONDAY_END),
    extendedAt: null,
    slotMinutes: 60,
    pkg: OFFER_PACKAGE,
    now: TUESDAY_MORNING,
    moved: true,
    times: [SLOT],
    minutesOf: {},
    daysOf: {},
    teacherSlots: [],
    inUse: [],
    firstMoved: true,
    busy: [],
    notes: null,
    stretch: 1,
    week: { slots: [], occupancy: new Map(), makeupTimes: [] },
    ...change,
  };
  const calls: string[] = [];
  /** 006:T049: the edits recorded, each with the text before and after. */
  const edits: unknown[] = [];
  const written: FrozenOffer[] = [];
  const events: [string, Date][] = [];
  const keyed: unknown[] = [];
  const signals: [readonly string[], unknown][] = [];
  const lines: [Readonly<Record<string, unknown>>, string][] = [];
  const priced: [number, number][] = [];
  const dues: (Date | null)[] = [];
  const closes: (Date | null)[] = [];
  const removed: [readonly string[], Date][] = [];
  const swapped: [readonly OfferSwap[], Date][] = [];
  const store: ProgrammeOfferStore = {
    offerEnrollmentOf: async (_tx, id) => {
      calls.push(`read ${id}`);
      return world.enrollment;
    },
    // 006:T040 (the review of 2026-12-03), 006:T049: both accounts, one call, ids sorted.
    lockAccounts: async (_tx, ids) => {
      calls.push(`lock users ${ids.join(',')}`);
    },
    readStanding: async (_tx, id) => {
      calls.push(`standing ${id}`);
      return world.standing;
    },
    lockProgramme: async (_tx, id) => {
      calls.push(`lock programmes ${id}`);
    },
    lockEnrollment: async (_tx, id) => {
      calls.push(`lock enrollments ${id}`);
    },
    assessmentOutcome: async (readTx, id, answerHours) => {
      calls.push(`outcome ${id}`);
      return world.outcomeOf === undefined
        ? world.outcome
        : world.outcomeOf(readTx, id, answerHours);
    },
    lastExtendedAt: async (_tx, id) => {
      calls.push(`extended ${id}`);
      return world.extendedAt;
    },
    writeOfferDue: async (_tx, id, offerDueAt, offerClosesAt) => {
      calls.push(`due ${id}`);
      dues.push(offerDueAt);
      closes.push(offerClosesAt);
    },
    // 006:T079 (SRS DEC-183): the late offer's item ends with the offer.
    withdrawItems: async (_tx, id) => {
      calls.push(`withdraw items ${id}`);
    },
    readSlot: async (_tx, id) => {
      calls.push(`slot ${id}`);
      return {
        id,
        dayOfWeek: world.daysOf[id] ?? 1,
        startTimeLocal: '17:30:00',
        durationMinutes: world.minutesOf[id] ?? world.slotMinutes,
        timezone: CAIRO,
        isActive: true,
        createdAt: new Date('2026-11-01T00:00:00Z'),
      } as unknown as SlotRow;
    },
    packageOf: async (_tx, teacherUserId, packageId) => {
      calls.push(`package ${teacherUserId} ${packageId}`);
      return world.pkg;
    },
    // 006:T040: the current times, and the removal that frees some.
    timesOf: async (_tx, id) => {
      calls.push(`times ${id}`);
      return world.times;
    },
    removeTimes: async (_tx, id, slotIds, at) => {
      calls.push(`remove ${id} ${slotIds.join(',')}`);
      removed.push([slotIds, at]);
      return slotIds.length;
    },
    // 006:T040 (§H 45): the swap's slot locks, the teacher's slots, their use and the swap.
    lockSlots: async (_tx, slotIds) => {
      calls.push(`lock availability_slots ${slotIds.join(',')}`);
    },
    teacherSlotsOf: async (_tx, teacherUserId) => {
      calls.push(`teacher slots ${teacherUserId}`);
      return world.teacherSlots;
    },
    slotInUse: async (_tx, slotId) => {
      calls.push(`in use ${slotId}`);
      return world.inUse.includes(slotId);
    },
    swapTimes: async (_tx, id, swaps, at) => {
      calls.push(
        `swap ${id} ${swaps.map(({ fromSlotId, toSlotId }) => `${fromSlotId}>${toSlotId}`).join(',')}`,
      );
      swapped.push([swaps, at]);
      return swaps.length;
    },
    // 006:T040 (the review of 2026-12-03): both parties' busy times, the enrollment's own left out.
    teacherWeekOf: async (_tx, teacherUserId, enrollmentId) => {
      calls.push(`week ${teacherUserId} except ${enrollmentId}`);
      return world.week;
    },
    busyTimesOf: async (_tx, parties, window, exceptEnrollmentId) => {
      calls.push(
        `busy ${parties.studentUserId},${parties.teacherUserId} except ${exceptEnrollmentId} ${window.from.toISOString()}..${window.to.toISOString()}`,
      );
      return world.busy;
    },
    // 006:T040 (§H 52 (2), Q-d1 (a)): `enrollments.slot_id` moved to the first kept time.
    moveFirstTime: async (_tx, id, fromSlotId, toSlotId) => {
      calls.push(`first ${id} ${fromSlotId}>${toSlotId}`);
      return world.firstMoved;
    },
    writeOffer: async (_tx, id, offer) => {
      calls.push(`write ${id}`);
      written.push(offer);
      return world.moved;
    },
    recordOffered: async (_tx, id, occurredAt) => {
      calls.push(`event ${id}`);
      events.push([id, occurredAt]);
    },
    // 006:T049 (FR-801): the pair's notes, read, locked, written, each change recorded.
    pairNotesOf: async (_tx, { studentUserId, teacherUserId, track }) => {
      calls.push(`notes ${studentUserId} ${teacherUserId} ${track}`);
      return world.notes;
    },
    lockNotes: async (_tx, id) => {
      calls.push(`lock assessment_notes ${id}`);
    },
    insertPairNotes: async (_tx, _pair, text, editedAt) => {
      calls.push('insert notes');
      world.notes = { id: NOTES_ROW, text, editedAt, hidden: null };
      return NOTES_ROW;
    },
    updatePairNotes: async (_tx, id, text, editedAt) => {
      calls.push(`update notes ${id}`);
      // A text put in its place clears the administration's hide.
      world.notes = { id, text, editedAt, hidden: null };
    },
    recordNotesEdit: async (_tx, edit) => {
      calls.push(`edit ${edit.notesId}`);
      edits.push(edit);
    },
  };
  const hours: Readonly<Record<string, number>> = {
    programme_offer_hours: 24,
    // 006:T079 (SRS DEC-183): a limit of 24 hours, unless a case opens it (0, the setting's value).
    programme_offer_limit_hours: limitHours,
    programme_offer_quiet_days: 7,
    programme_pay_rest_hours: 48,
    // 006:T040 (the review of 2026-12-03): the swap's first session at least this after the offer.
    first_session_lead_hours: 12,
    // 006:T029 (Q-s10 (a)): a claim holds the outcome for at most these hours.
    assessment_not_held_answer_hours: 48,
  };
  const services = createProgrammeServices({
    idempotency: {
      run: async (request, effect) => {
        keyed.push(request);
        return effect(tx);
      },
    } as ProgrammeServiceDependencies['idempotency'],
    settings: {
      read: async (key: string) => {
        if (key !== 'offer_stretch_enabled') return hours[key];
        calls.push(`setting ${key}`);
        return world.stretch;
      },
    } as unknown as ProgrammeServiceDependencies['settings'],
    amounts: (price_piasters, count) => {
      priced.push([toPlainNumber(price_piasters), count]);
      return programmeOfferAmounts(price_piasters, count);
    },
    log: { info: (fields, message) => lines.push([fields, message]) },
    clock: async () => world.now,
    store,
    notesClosed: async (_tx, { studentUserId, teacherUserId, track }) => {
      calls.push(`closed ${studentUserId} ${teacherUserId} ${track}`);
      return world.notesClosed ?? null;
    },
  });
  const live = {
    afterCommit: (to: readonly string[], event: unknown) => signals.push([to, event]),
  } as unknown as Parameters<ProgrammeServices['offer']>[2];
  const offer = (teacherUserId: string = TEACHER, input: ProgrammeOfferInput = OFFER_INPUT) =>
    services.offer(teacherUserId, input, live);
  const updateNotes = (
    teacherUserId: string = TEACHER,
    input: ProgrammeNotesUpdateInput = NOTES_INPUT,
  ) => services.updateNotes(teacherUserId, input, live);
  return {
    world,
    offer,
    updateNotes,
    edits,
    calls,
    written,
    events,
    keyed,
    signals,
    lines,
    priced,
    dues,
    closes,
    removed,
    swapped,
  };
}

// 006:T049: the pair's notes row, and the teacher's edit of it.
const NOTES_ROW = '0199d0a0-0000-7000-8000-0000000007a1';
const STANDING_NOTES = 'يحفظ جزء عم، من العرض السابق';
const STANDING_AT = new Date('2026-11-10T09:00:00Z');
/** The administration's hide of the standing text, with a reason no teacher or student reads. */
const HIDDEN = { at: new Date('2026-11-12T09:00:00Z'), reason: 'ألفاظ مسيئة' };
const NOTES_INPUT: ProgrammeNotesUpdateInput = {
  enrollmentId: ENROLLMENT,
  text: 'ثبت جزء عم، ونبدأ جزء تبارك',
  idempotencyKey: KEY,
};

/** The first notes' write on the ijazah track, as every offer of the pair's first programme makes it. */
const FIRST_NOTES = [
  `notes ${STUDENT} ${TEACHER} ijazah_track`,
  'insert notes',
  `edit ${NOTES_ROW}`,
];

/** The refusal's cause; a failure when the call was not refused `CONFLICT` with one. */
async function causeOf(call: Promise<unknown>): Promise<string> {
  const error: unknown = await call.then(
    () => new Error('answered instead of refused'),
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe('CONFLICT');
  const [detail] = (error as DomainError).details ?? [];
  expect(detail?.path).toBe('cause');
  return String(detail?.code);
}

describe('programme.offer (006:T007, FR-705, R-506)', () => {
  it('freezes the offer and the snapshot (N + 1, the length, N × its price) and answers the amounts', async () => {
    const { offer, written, priced } = offerWorld();
    await expect(offer()).resolves.toStrictEqual({
      total_piasters: 1_000_000,
      sessionPrice_piasters: 25_000,
      monthCount: 10,
    });
    expect(priced).toEqual([[25_000, 40]]);
    expect(written).toStrictEqual([
      {
        // 006:T046 (FR-794): the notes alone, never the old three.
        assessmentNotes: OFFER_NOTES,
        offeredAt: TUESDAY_MORNING,
        payByAt: new Date('2026-11-26T10:00:00Z'),
        monthCount: 10,
        snapshot: { sessionCount: 41, durationMinutes: 45, price_piasters: 1_000_000 },
      },
    ]);
  });

  // 006:T049: both accounts on every offer, since it may write the pair's first notes, a row that
  // references both (kernel.md's offer row); then the notes row, after the enrollment.
  it('takes both accounts, the programme, then the enrollment, before it reads the price or writes', async () => {
    const { offer, calls } = offerWorld();
    await offer();
    expect(calls).toEqual([
      `read ${ENROLLMENT}`,
      `lock users ${[STUDENT, TEACHER].sort().join(',')}`,
      `standing ${TEACHER}`,
      `lock programmes ${ENROLLMENT}`,
      `lock enrollments ${ENROLLMENT}`,
      `read ${ENROLLMENT}`,
      `outcome ${ENROLLMENT}`,
      `extended ${ENROLLMENT}`,
      `times ${ENROLLMENT}`,
      `slot ${SLOT}`,
      `package ${TEACHER} ${PACKAGE}`,
      `due ${ENROLLMENT}`,
      `write ${ENROLLMENT}`,
      // 006:T079: a late offer's item ends with it.
      `withdraw items ${ENROLLMENT}`,
      `notes ${STUDENT} ${TEACHER} ijazah_track`,
      'insert notes',
      `edit ${NOTES_ROW}`,
      `event ${ENROLLMENT}`,
    ]);
  });

  it('records one programme_offered event at the offer’s instant, on the offer’s transaction (FU-A1 (a))', async () => {
    const { offer, events } = offerWorld();
    await offer();
    expect(events).toStrictEqual([[ENROLLMENT, TUESDAY_MORNING]]);
  });

  it('is keyed on programme.offer by the teacher, and signals both parties after the commit', async () => {
    const { offer, keyed, signals, lines } = offerWorld();
    await offer();
    const { idempotencyKey, ...rest } = OFFER_INPUT;
    expect(keyed).toEqual([
      { scope: 'programme.offer', key: idempotencyKey, actorId: TEACHER, input: rest },
    ]);
    expect(signals).toEqual([
      [[TEACHER, STUDENT], { type: 'enrollment', enrollmentId: ENROLLMENT }],
    ]);
    expect(lines).toEqual([
      [
        { teacherUserId: TEACHER, enrollmentId: ENROLLMENT, reason: 'offered' },
        'A programme offer was sent',
      ],
    ]);
  });

  it('prices each length the reserved weekly time holds (60 → 30, 45 or 60)', async () => {
    for (const [durationMinutes, total] of [
      [30, 800_000],
      [60, 1_200_000],
    ] as const) {
      const { offer } = offerWorld();
      await expect(offer(TEACHER, { ...OFFER_INPUT, durationMinutes })).resolves.toMatchObject({
        total_piasters: total,
      });
    }
  });

  it('answers NOT_FOUND to anyone but the enrollment’s teacher, an unknown id included, with no lock', async () => {
    for (const [caller, unknown] of [
      [OTHER_TEACHER, false],
      [STUDENT, false],
      [TEACHER, true],
    ] as const) {
      const { offer, calls, written } = offerWorld(unknown ? { enrollment: null } : {});
      await expect(offer(caller)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(calls).toEqual([`read ${ENROLLMENT}`]);
      expect(written).toEqual([]);
    }
  });

  it('refuses teacher_not_active when the account is not active or not approved, read under its lock', async () => {
    for (const standing of [
      { ...ACTIVE_TEACHER, accountStatus: 'suspended' },
      {
        accountStatus: 'active',
        teacher: { verificationStatus: 'revoked', applicationStatus: 'rejected' },
      },
      null,
    ] as Standing[]) {
      const { offer, calls } = offerWorld({ standing });
      expect(await causeOf(offer())).toBe('teacher_not_active');
      expect(calls.slice(0, 3)).toEqual([
        `read ${ENROLLMENT}`,
        `lock users ${[STUDENT, TEACHER].sort().join(',')}`,
        `standing ${TEACHER}`,
      ]);
    }
  });

  it('refuses not_awaiting_offer past awaiting_offer, or once the enrollment is no longer confirmed', async () => {
    const base = offerWorld().world.enrollment!;
    for (const enrollment of [
      { ...base, state: 'offered' },
      { ...base, state: 'closed' },
      { ...base, status: 'cancelled' },
    ] as OfferEnrollment[]) {
      const { offer } = offerWorld({ enrollment });
      expect(await causeOf(offer())).toBe('not_awaiting_offer');
    }
  });

  it('refuses assessment_not_delivered before session 1 or its make-up is settled done or student_no_show', async () => {
    // 006:T008 (rule d): waiting for its make-up, or ended with no make-up pending (N-2).
    for (const outcome of [WAITING, { kind: 'ended', endsAt: MONDAY_END } as const]) {
      const { offer } = offerWorld({ outcome });
      expect(await causeOf(offer())).toBe('assessment_not_delivered');
    }
  });

  it('writes the derived deadline with the offer, never a refusal’s (006:T008, Q-3 (a) amended)', async () => {
    const { offer, dues } = offerWorld();
    await offer();
    expect(dues).toStrictEqual([new Date('2026-11-24T16:00:00Z')]);
    const refused = offerWorld({ outcome: WAITING });
    await causeOf(refused.offer());
    expect(refused.dues).toEqual([]);
  });

  it('accepts the offer past the delivered deadline within an administrator’s extension (006:T008, I-2 (a))', async () => {
    // Extended Wednesday 10:00 Cairo (08:00Z): 24 hours more, to Thursday 08:00Z.
    const extendedAt = new Date('2026-11-25T08:00:00Z');
    const within = offerWorld({ extendedAt, now: new Date('2026-11-26T07:59:00Z') });
    await expect(within.offer()).resolves.toMatchObject({ monthCount: 10 });
    expect(within.dues).toStrictEqual([new Date('2026-11-26T08:00:00Z')]);
    const past = offerWorld({ extendedAt, now: new Date('2026-11-26T08:00:01Z') });
    expect(await causeOf(past.offer())).toBe('offer_due_passed');
  });

  it('accepts the offer after a student_no_show, the fee kept and the window open', async () => {
    const { offer } = offerWorld({ outcome: delivered(MONDAY_END) });
    await expect(offer()).resolves.toMatchObject({ monthCount: 10 });
  });

  it('refuses offer_due_passed after the delivered end + programme_offer_hours', async () => {
    const { offer } = offerWorld({ now: new Date('2026-11-24T16:00:01Z') });
    expect(await causeOf(offer())).toBe('offer_due_passed');
  });

  // 006:T079 (the owner, 2026-12-23, «انا شايف ان العرض يبقى وقت ارساله مفتوح»; SRS DEC-183).
  it('takes a late offer while its time is open, and ends the item its lateness opened', async () => {
    const { offer, calls, dues, closes } = offerWorld({
      now: new Date('2026-12-03T16:00:00Z'),
      limitHours: 0,
    });
    await expect(offer()).resolves.toMatchObject({ monthCount: 10 });
    expect(dues).toStrictEqual([new Date('2026-11-24T16:00:00Z')]);
    expect(closes).toStrictEqual([null]);
    expect(calls).toContain(`withdraw items ${ENROLLMENT}`);
  });

  it('ends no item where the offer is refused', async () => {
    const { offer, calls } = offerWorld({ now: new Date('2026-11-24T16:00:01Z') });
    await causeOf(offer());
    expect(calls).not.toContain(`withdraw items ${ENROLLMENT}`);
  });

  it('accepts the offer at the deadline itself', async () => {
    const { offer } = offerWorld({ now: new Date('2026-11-24T16:00:00Z') });
    await expect(offer()).resolves.toMatchObject({ monthCount: 10 });
  });

  it('follows the make-up: re-resolved a teacher’s no-show, the make-up delivered Thursday 18:00, the offer is due Friday (Q-3 (a) amended)', async () => {
    // 006:T008 (rule d): sessions' outcome chain answers the delivered make-up.
    const outcome = delivered(new Date('2026-11-26T16:00:00Z'));
    const late = offerWorld({ outcome, now: new Date('2026-11-27T15:59:00Z') });
    await expect(late.offer()).resolves.toMatchObject({ monthCount: 10 });
    const past = offerWorld({ outcome, now: new Date('2026-11-27T16:00:01Z') });
    expect(await causeOf(past.offer())).toBe('offer_due_passed');
  });

  it('refuses count_out_of_bounds outside 1 to 200', async () => {
    for (const sessionCount of [0, 201]) {
      const { offer, written } = offerWorld();
      expect(await causeOf(offer(TEACHER, { ...OFFER_INPUT, sessionCount }))).toBe(
        'count_out_of_bounds',
      );
      expect(written).toEqual([]);
    }
  });

  // 006:T035 (B-FA lane k; FR-765; the owner's «التسميع بيبقى بالشهر …», 2026-12-01): a recitation offer is
  // one month, at most 4 sessions per weekly time of the enrollment (one today): 4 taken, 5 refused
  // `recitation_sessions_above_month` with nothing written; the ijazah track keeps its 200. Red first.
  it('takes a recitation offer of 4 sessions and refuses 5, recitation_sessions_above_month, nothing written (006:T035)', async () => {
    const recitation = (sessionCount: number) => {
      const world = offerWorld({
        enrollment: {
          id: ENROLLMENT,
          studentUserId: STUDENT,
          teacherUserId: TEACHER,
          packageId: PACKAGE,
          slotId: SLOT,
          status: 'confirmed',
          state: 'awaiting_offer',
          track: 'recitation',
          assessmentKind: 'paid',
          bookedAt: null,
        },
      });
      return { ...world, call: world.offer(TEACHER, { ...OFFER_INPUT, sessionCount }) };
    };
    await expect(recitation(4).call).resolves.toBeDefined();
    const five = recitation(5);
    expect(await causeOf(five.call)).toBe('recitation_sessions_above_month');
    expect(five.written).toEqual([]);
    // The ijazah track is not a month.
    const { offer } = offerWorld();
    await expect(offer(TEACHER, { ...OFFER_INPUT, sessionCount: 5 })).resolves.toBeDefined();
  });

  it('accepts a count of 1 and of 200', async () => {
    for (const [sessionCount, monthCount] of [
      [1, 1],
      [200, 50],
    ] as const) {
      const { offer } = offerWorld();
      await expect(offer(TEACHER, { ...OFFER_INPUT, sessionCount })).resolves.toMatchObject({
        monthCount,
      });
    }
  });

  it('refuses length_exceeds_slot for a length longer than the reserved weekly time (45 → 30 or 45), the stretch off (006:T048)', async () => {
    const refused = offerWorld({ slotMinutes: 45, stretch: 0 });
    expect(await causeOf(refused.offer(TEACHER, { ...OFFER_INPUT, durationMinutes: 60 }))).toBe(
      'length_exceeds_slot',
    );
    const fits = offerWorld({ slotMinutes: 45 });
    await expect(
      fits.offer(TEACHER, { ...OFFER_INPUT, durationMinutes: 45 }),
    ).resolves.toMatchObject({ monthCount: 10 });
  });

  it('writes nothing, signals no one and logs one line of ids and the reason on a refusal', async () => {
    const { offer, written, events, signals, lines } = offerWorld({ slotMinutes: 30, stretch: 0 });
    expect(await causeOf(offer())).toBe('length_exceeds_slot');
    expect(written).toEqual([]);
    expect(events).toEqual([]);
    expect(signals).toEqual([]);
    expect(lines).toEqual([
      [
        { teacherUserId: TEACHER, enrollmentId: ENROLLMENT, reason: 'length_exceeds_slot' },
        'A programme offer was refused',
      ],
    ]);
  });

  it('refuses not_awaiting_offer when the programme did not move from awaiting_offer', async () => {
    const { offer, signals, events } = offerWorld({ moved: false });
    expect(await causeOf(offer())).toBe('not_awaiting_offer');
    expect(signals).toEqual([]);
    expect(events).toEqual([]);
  });
});

// 006:T040 of specs/006-programme (B-MW lane d; SRS DEC-121, DEC-122; FR-BOOK-14's and FR-BOOK-16's
// notes of 2026-12-02; spec FR-771, FR-772, US10 scenarios 5 and 6; the owner's §A 2, §B 7, §B 8):
// the offer confirms the enrollment's times or removes some, each removed time freed at once, never
// adding or swapping one; the months and the recitation cap count the times it keeps.
describe('programme.offer over the weekly times (006:T040, FR-771, FR-772)', () => {
  const SUNDAY = '0199d0a0-0000-7000-8000-0000000005f2';
  const TUESDAY = '0199d0a0-0000-7000-8000-0000000005f3';
  const THREE = [SLOT, SUNDAY, TUESDAY];
  const recitationEnrollment: OfferEnrollment = {
    id: ENROLLMENT,
    studentUserId: STUDENT,
    teacherUserId: TEACHER,
    packageId: PACKAGE,
    slotId: SLOT,
    status: 'confirmed',
    state: 'awaiting_offer',
    track: 'recitation',
    assessmentKind: 'paid',
    bookedAt: null,
  };

  it('confirms three times: removes none, and counts 40 sessions as 4 months of 12', async () => {
    const { offer, written, removed, calls } = offerWorld({ times: THREE });
    await expect(offer()).resolves.toMatchObject({ monthCount: 4 });
    expect(written[0]?.monthCount).toBe(4);
    expect(removed).toEqual([]);
    expect(calls.some((call) => call.startsWith('remove'))).toBe(false);
  });

  it('removes one of three at the offer’s instant, once the offer is written: 40 sessions are 5 months of 8', async () => {
    const { offer, written, removed, calls, lines } = offerWorld({ times: THREE });
    await expect(
      offer(TEACHER, { ...OFFER_INPUT, removedSlotIds: [TUESDAY] }),
    ).resolves.toMatchObject({ monthCount: 5 });
    expect(written[0]?.monthCount).toBe(5);
    expect(removed).toEqual([[[TUESDAY], TUESDAY_MORNING]]);
    expect(calls.slice(-8)).toEqual([
      `due ${ENROLLMENT}`,
      `write ${ENROLLMENT}`,
      // 006:T079: a late offer's item ends with it.
      `withdraw items ${ENROLLMENT}`,
      `remove ${ENROLLMENT} ${TUESDAY}`,
      ...FIRST_NOTES,
      `event ${ENROLLMENT}`,
    ]);
    // An automatic-looking, irreversible act of the teacher: one line of ids and a reason.
    expect(lines).toContainEqual([
      {
        teacherUserId: TEACHER,
        enrollmentId: ENROLLMENT,
        slotIds: [TUESDAY],
        reason: 'times_removed',
      },
      'A programme offer removed weekly times',
    ]);
  });

  it('caps a recitation offer at 4 × N: 12 taken and 13 refused with three times, nothing written', async () => {
    const twelve = offerWorld({ enrollment: recitationEnrollment, times: THREE });
    await expect(
      twelve.offer(TEACHER, { ...OFFER_INPUT, sessionCount: 12 }),
    ).resolves.toBeDefined();
    const thirteen = offerWorld({ enrollment: recitationEnrollment, times: THREE });
    expect(await causeOf(thirteen.offer(TEACHER, { ...OFFER_INPUT, sessionCount: 13 }))).toBe(
      'recitation_sessions_above_month',
    );
    expect(thirteen.written).toEqual([]);
  });

  // 006:T042 (owner-decisions §H 54, «أيوه 4 بالظبط»; red first): a recitation offer is exactly 4 × N,
  // so fewer is refused too, with the same cause and nothing written.
  it('refuses a recitation offer below 4 × N: 11 on three times, 3 on one, nothing written', async () => {
    const eleven = offerWorld({ enrollment: recitationEnrollment, times: THREE });
    expect(await causeOf(eleven.offer(TEACHER, { ...OFFER_INPUT, sessionCount: 11 }))).toBe(
      'recitation_sessions_above_month',
    );
    expect(eleven.written).toEqual([]);
    const three = offerWorld({ enrollment: recitationEnrollment });
    expect(await causeOf(three.offer(TEACHER, { ...OFFER_INPUT, sessionCount: 3 }))).toBe(
      'recitation_sessions_above_month',
    );
    expect(three.written).toEqual([]);
  });

  it('caps a recitation offer at the times it keeps: one of three removed, 8 taken and 9 refused, nothing freed', async () => {
    const removing = { removedSlotIds: [TUESDAY] };
    const eight = offerWorld({ enrollment: recitationEnrollment, times: THREE });
    await expect(
      eight.offer(TEACHER, { ...OFFER_INPUT, ...removing, sessionCount: 8 }),
    ).resolves.toBeDefined();
    const nine = offerWorld({ enrollment: recitationEnrollment, times: THREE });
    expect(
      await causeOf(nine.offer(TEACHER, { ...OFFER_INPUT, ...removing, sessionCount: 9 })),
    ).toBe('recitation_sessions_above_month');
    expect([nine.written, nine.removed]).toEqual([[], []]);
  });

  it('refuses time_not_held for a time the enrollment does not hold: it never adds or swaps one', async () => {
    const OTHER = '0199d0a0-0000-7000-8000-0000000005f9';
    const { offer, written, removed, lines } = offerWorld({ times: [SLOT, SUNDAY] });
    expect(await causeOf(offer(TEACHER, { ...OFFER_INPUT, removedSlotIds: [OTHER] }))).toBe(
      'time_not_held',
    );
    expect([written, removed]).toEqual([[], []]);
    expect(lines).toEqual([
      [
        { teacherUserId: TEACHER, enrollmentId: ENROLLMENT, reason: 'time_not_held' },
        'A programme offer was refused',
      ],
    ]);
  });

  it('refuses times_all_removed when every time is removed, nothing written', async () => {
    const { offer, written, removed } = offerWorld({ times: [SLOT, SUNDAY] });
    expect(await causeOf(offer(TEACHER, { ...OFFER_INPUT, removedSlotIds: [SLOT, SUNDAY] }))).toBe(
      'times_all_removed',
    );
    expect([written, removed]).toEqual([[], []]);
  });

  it('006:T040 red first (§H 52 (2), Q-d1 (a)): removing the booking’s first time moves enrollments.slot_id to the first kept time, after the removal', async () => {
    const { offer, removed, calls, lines } = offerWorld({ times: [SLOT, SUNDAY] });
    await expect(offer(TEACHER, { ...OFFER_INPUT, removedSlotIds: [SLOT] })).resolves.toBeDefined();
    expect(removed.map(([slotIds]) => slotIds)).toEqual([[SLOT]]);
    expect(calls.slice(-6)).toEqual([
      `remove ${ENROLLMENT} ${SLOT}`,
      `first ${ENROLLMENT} ${SLOT}>${SUNDAY}`,
      ...FIRST_NOTES,
      `event ${ENROLLMENT}`,
    ]);
    expect(lines).toContainEqual([
      {
        teacherUserId: TEACHER,
        enrollmentId: ENROLLMENT,
        fromSlotId: SLOT,
        toSlotId: SUNDAY,
        reason: 'first_time_moved',
      },
      'A programme offer moved the first weekly time',
    ]);
  });

  it('006:T040 (§H 52 (2)): removing another time leaves enrollments.slot_id as it is', async () => {
    const { offer, calls } = offerWorld({ times: [SLOT, SUNDAY] });
    await offer(TEACHER, { ...OFFER_INPUT, removedSlotIds: [SUNDAY] });
    expect(calls.some((call) => call.startsWith('first '))).toBe(false);
  });

  it('006:T040 red first (§H 52 (2)): throws, keeping nothing, when enrollments.slot_id no longer named the first time read under the lock', async () => {
    const { offer, lines } = offerWorld({ times: [SLOT, SUNDAY], firstMoved: false });
    await expect(offer(TEACHER, { ...OFFER_INPUT, removedSlotIds: [SLOT] })).rejects.toThrow(
      'programme.offer: the first weekly time read under its lock did not move',
    );
    expect(lines.some(([fields]) => fields['reason'] === 'first_time_moved')).toBe(false);
  });

  it('fits the length inside every kept time, the stretch off: 60 refused beside a 45-minute time, taken once it is removed', async () => {
    const minutesOf = { [SUNDAY]: 45 };
    const refused = offerWorld({ times: [SLOT, SUNDAY], minutesOf, stretch: 0 });
    expect(await causeOf(refused.offer(TEACHER, { ...OFFER_INPUT, durationMinutes: 60 }))).toBe(
      'length_exceeds_slot',
    );
    const kept = offerWorld({ times: [SLOT, SUNDAY], minutesOf });
    await expect(
      kept.offer(TEACHER, { ...OFFER_INPUT, durationMinutes: 60, removedSlotIds: [SUNDAY] }),
    ).resolves.toMatchObject({ monthCount: 10 });
  });

  it('reads `enrollments.slot_id` as the one time of an enrollment with no `enrollment_slots` row', async () => {
    const { offer, calls } = offerWorld({ times: [] });
    await expect(offer()).resolves.toMatchObject({ monthCount: 10 });
    expect(calls).toContain(`slot ${SLOT}`);
  });
});

// 006:T040 (B-MW lane d; owner-decisions §H 45, the owner's «تمام موافق» of 2026-12-03): the offer
// swaps a chosen time for one of the teacher's own free regular times. The new times' slots are
// locked in one call in id order after the teacher's account and before the programme (kernel.md's
// offer row); each swap is checked against the teacher's slots, the kept times' days and zone, the
// slot's use and the offer's length; the count of times is unchanged, so the months are. Red first
// against the code before the swap.
describe('programme.offer’s swapped times (006:T040, §H 45)', () => {
  const SUNDAY = '0199d0a0-0000-7000-8000-0000000005f2';
  const TUESDAY = '0199d0a0-0000-7000-8000-0000000005f3';
  const MONDAY_FREE = '0199d0a0-0000-7000-8000-0000000005f4';
  const WEDNESDAY_FREE = '0199d0a0-0000-7000-8000-0000000005f0';
  const THREE = [SLOT, SUNDAY, TUESDAY];
  const daysOf = { [SLOT]: 4, [SUNDAY]: 0, [TUESDAY]: 2 };
  const teacherSlot = (id: string, dayOfWeek: number, change: Partial<SlotRow> = {}): SlotRow =>
    ({
      id,
      dayOfWeek,
      startTimeLocal: '18:00:00',
      durationMinutes: 60,
      timezone: CAIRO,
      isActive: true,
      createdAt: new Date('2026-11-01T00:00:00Z'),
      ...change,
    }) as unknown as SlotRow;
  const FREE_SLOTS = [teacherSlot(MONDAY_FREE, 1), teacherSlot(WEDNESDAY_FREE, 3)];
  const swapWorld = (change: Partial<OfferWorld> = {}) =>
    offerWorld({ times: THREE, daysOf, teacherSlots: FREE_SLOTS, ...change });
  const swap = (fromSlotId: string, toSlotId: string) => ({ fromSlotId, toSlotId });

  it('swaps Sunday for the free Monday: the new held and the old freed at once, the months unchanged (40 → 4 of 12)', async () => {
    const { offer, written, swapped, removed, calls, lines } = swapWorld();
    await expect(
      offer(TEACHER, { ...OFFER_INPUT, swappedTimes: [swap(SUNDAY, MONDAY_FREE)] }),
    ).resolves.toMatchObject({ monthCount: 4 });
    expect(written[0]?.monthCount).toBe(4);
    expect(removed).toEqual([]);
    expect(swapped).toEqual([
      [[{ fromSlotId: SUNDAY, toSlotId: MONDAY_FREE, dayOfWeek: 1 }], TUESDAY_MORNING],
    ]);
    expect(calls.slice(-8)).toEqual([
      `due ${ENROLLMENT}`,
      `write ${ENROLLMENT}`,
      // 006:T079: a late offer's item ends with it.
      `withdraw items ${ENROLLMENT}`,
      `swap ${ENROLLMENT} ${SUNDAY}>${MONDAY_FREE}`,
      ...FIRST_NOTES,
      `event ${ENROLLMENT}`,
    ]);
    expect(lines).toContainEqual([
      {
        teacherUserId: TEACHER,
        enrollmentId: ENROLLMENT,
        swaps: [{ fromSlotId: SUNDAY, toSlotId: MONDAY_FREE }],
        reason: 'times_swapped',
      },
      'A programme offer swapped weekly times',
    ]);
  });

  // 006:T040 (the review of 2026-12-03): both accounts, in one call in id order, as a hold takes them,
  // so the swap's overlap read is serialised with every path that places a party's session.
  it('red first: locks both accounts in one call, then the new times’ slots in id order, before the programme', async () => {
    const { offer, calls } = swapWorld();
    await offer(TEACHER, {
      ...OFFER_INPUT,
      swappedTimes: [swap(SUNDAY, MONDAY_FREE), swap(TUESDAY, WEDNESDAY_FREE)],
    });
    const locks = calls.filter((call) => call.startsWith('lock'));
    expect(locks).toEqual([
      `lock users ${[STUDENT, TEACHER].sort().join(',')}`,
      `lock availability_slots ${WEDNESDAY_FREE},${MONDAY_FREE}`,
      `lock programmes ${ENROLLMENT}`,
      `lock enrollments ${ENROLLMENT}`,
    ]);
  });

  // 006:T049: both accounts whatever it swaps (the pair's notes).
  it('takes no slot’s lock when nothing is swapped, and both accounts still', async () => {
    const { offer, calls } = swapWorld();
    await offer(TEACHER, { ...OFFER_INPUT, removedSlotIds: [TUESDAY] });
    expect(calls.some((call) => call.startsWith('lock availability_slots'))).toBe(false);
    expect(calls.filter((call) => call.startsWith('lock users'))).toEqual([
      `lock users ${[STUDENT, TEACHER].sort().join(',')}`,
    ]);
  });

  it('swaps and removes together, the removal first: 40 sessions over two times are 5 months of 8', async () => {
    const { offer, calls } = swapWorld();
    await expect(
      offer(TEACHER, {
        ...OFFER_INPUT,
        removedSlotIds: [TUESDAY],
        swappedTimes: [swap(SUNDAY, MONDAY_FREE)],
      }),
    ).resolves.toMatchObject({ monthCount: 5 });
    expect(calls.filter((call) => /^(remove|swap) /.test(call))).toEqual([
      `remove ${ENROLLMENT} ${TUESDAY}`,
      `swap ${ENROLLMENT} ${SUNDAY}>${MONDAY_FREE}`,
    ]);
  });

  it('006:T040 red first (§H 52 (2), Q-d1 (a)): swapping the booking’s first time moves enrollments.slot_id to its new time, after the swap', async () => {
    const { offer, calls } = swapWorld();
    await expect(
      offer(TEACHER, { ...OFFER_INPUT, swappedTimes: [swap(SLOT, MONDAY_FREE)] }),
    ).resolves.toBeDefined();
    expect(calls.slice(-6)).toEqual([
      `swap ${ENROLLMENT} ${SLOT}>${MONDAY_FREE}`,
      `first ${ENROLLMENT} ${SLOT}>${MONDAY_FREE}`,
      ...FIRST_NOTES,
      `event ${ENROLLMENT}`,
    ]);
  });

  it('006:T040 red first (§H 52 (2)): removing the first time and swapping the second moves enrollments.slot_id to the second’s new time, the first kept by position', async () => {
    const { offer, calls } = swapWorld();
    await expect(
      offer(TEACHER, {
        ...OFFER_INPUT,
        removedSlotIds: [SLOT],
        swappedTimes: [swap(SUNDAY, MONDAY_FREE)],
      }),
    ).resolves.toBeDefined();
    expect(calls.filter((call) => /^(remove|swap|first) /.test(call))).toEqual([
      `remove ${ENROLLMENT} ${SLOT}`,
      `swap ${ENROLLMENT} ${SUNDAY}>${MONDAY_FREE}`,
      `first ${ENROLLMENT} ${SLOT}>${MONDAY_FREE}`,
    ]);
  });

  it('keeps the recitation cap at 4 × N: a swap keeps N = 3, 12 taken', async () => {
    const { offer } = swapWorld({
      enrollment: {
        id: ENROLLMENT,
        studentUserId: STUDENT,
        teacherUserId: TEACHER,
        packageId: PACKAGE,
        slotId: SLOT,
        status: 'confirmed',
        state: 'awaiting_offer',
        track: 'recitation',
        assessmentKind: 'paid',
        bookedAt: null,
      },
    });
    await expect(
      offer(TEACHER, {
        ...OFFER_INPUT,
        sessionCount: 12,
        swappedTimes: [swap(SUNDAY, MONDAY_FREE)],
      }),
    ).resolves.toBeDefined();
  });

  const refusals: [string, Partial<OfferWorld>, ProgrammeOfferInput['swappedTimes'], string][] = [
    [
      'a time the enrollment does not hold',
      {},
      [swap(MONDAY_FREE, WEDNESDAY_FREE)],
      'time_not_held',
    ],
    [
      'a slot that is not the teacher’s',
      { teacherSlots: [teacherSlot(WEDNESDAY_FREE, 3)] },
      [swap(SUNDAY, MONDAY_FREE)],
      'swap_time_not_offered',
    ],
    [
      'a deactivated slot',
      { teacherSlots: [teacherSlot(MONDAY_FREE, 1, { isActive: false })] },
      [swap(SUNDAY, MONDAY_FREE)],
      'swap_time_not_offered',
    ],
    [
      'a day among the kept times (Tuesday kept)',
      { teacherSlots: [teacherSlot(MONDAY_FREE, 2)] },
      [swap(SUNDAY, MONDAY_FREE)],
      'weekly_times_same_day',
    ],
    [
      'two swaps to one day',
      { teacherSlots: [teacherSlot(MONDAY_FREE, 1), teacherSlot(WEDNESDAY_FREE, 1)] },
      [swap(SUNDAY, MONDAY_FREE), swap(TUESDAY, WEDNESDAY_FREE)],
      'weekly_times_same_day',
    ],
    [
      'a time in another zone',
      { teacherSlots: [teacherSlot(MONDAY_FREE, 1, { timezone: 'Asia/Riyadh' } as never)] },
      [swap(SUNDAY, MONDAY_FREE)],
      'weekly_times_mixed_zones',
    ],
    [
      'a time shorter than the offer’s length, the stretch off',
      { teacherSlots: [teacherSlot(MONDAY_FREE, 1, { durationMinutes: 30 })], stretch: 0 },
      [swap(SUNDAY, MONDAY_FREE)],
      'length_exceeds_slot',
    ],
  ];
  for (const [name, change, swappedTimes, cause] of refusals) {
    it(`refuses ${cause} for ${name}: nothing written, the refusal logged`, async () => {
      const { offer, written, swapped, removed, lines } = swapWorld(change);
      expect(await causeOf(offer(TEACHER, { ...OFFER_INPUT, swappedTimes }))).toBe(cause);
      expect([written, swapped, removed]).toEqual([[], [], []]);
      expect(lines).toContainEqual([
        { teacherUserId: TEACHER, enrollmentId: ENROLLMENT, reason: cause },
        'A programme offer was refused',
      ]);
    });
  }

  it('refuses SLOT_TAKEN naming the new time another hold or enrollment uses: nothing written, logged', async () => {
    const { offer, written, swapped, lines } = swapWorld({ inUse: [MONDAY_FREE] });
    const error: unknown = await offer(TEACHER, {
      ...OFFER_INPUT,
      swappedTimes: [swap(SUNDAY, MONDAY_FREE)],
    }).then(
      () => new Error('answered instead of refused'),
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe('SLOT_TAKEN');
    expect((error as DomainError).details).toEqual([{ path: 'slotId', code: MONDAY_FREE }]);
    expect([written, swapped]).toEqual([[], []]);
    expect(lines).toContainEqual([
      {
        teacherUserId: TEACHER,
        enrollmentId: ENROLLMENT,
        slotId: MONDAY_FREE,
        reason: 'slot_taken',
      },
      'A programme offer was refused',
    ]);
  });
});

// 006:T040 (the review of 2026-12-03, the coordinator's item 1): a swapped-in time is checked as a
// booking's is, against both parties' own sessions, reserved times and the student's other
// programmes (`session-overlap.service`), the enrollment's own left out. Its sessions: the offer's
// count over the kept times, ⌈40 ÷ 3⌉ = 14 on the new time, from its first occurrence 12 h after the
// offer (Tuesday 2026-11-24 12:00 Cairo) and after the pay-by 48 h on: both start Monday 2026-11-30
// 18:00 Cairo (16:00Z), the run's last 2027-03-01 (16:45Z). Refused `SLOT_TAKEN` naming the time.
describe('programme.offer’s swapped time against the parties’ sessions (006:T040)', () => {
  const SUNDAY = '0199d0a0-0000-7000-8000-0000000005f2';
  const TUESDAY = '0199d0a0-0000-7000-8000-0000000005f3';
  const MONDAY_FREE = '0199d0a0-0000-7000-8000-0000000005f4';
  const daysOf = { [SLOT]: 4, [SUNDAY]: 0, [TUESDAY]: 2 };
  const monday = {
    id: MONDAY_FREE,
    dayOfWeek: 1,
    startTimeLocal: '18:00:00',
    durationMinutes: 60,
    timezone: CAIRO,
    isActive: true,
    createdAt: new Date('2026-11-01T00:00:00Z'),
  } as unknown as SlotRow;
  const world = (busy: OfferWorld['busy']) =>
    offerWorld({ times: [SLOT, SUNDAY, TUESDAY], daysOf, teacherSlots: [monday], busy });
  const swapped = { ...OFFER_INPUT, swappedTimes: [{ fromSlotId: SUNDAY, toSlotId: MONDAY_FREE }] };

  it('red first: refuses SLOT_TAKEN naming the new time when a party has a session over its second Monday, nothing written, logged', async () => {
    const {
      offer,
      written,
      swapped: moved,
      lines,
    } = world([
      { startsAt: new Date('2026-12-07T16:15:00Z'), endsAt: new Date('2026-12-07T17:00:00Z') },
    ]);
    const error: unknown = await offer(TEACHER, swapped).then(
      () => new Error('answered instead of refused'),
      (thrown: unknown) => thrown,
    );
    expect((error as DomainError).code).toBe('SLOT_TAKEN');
    expect((error as DomainError).details).toEqual([{ path: 'slotId', code: MONDAY_FREE }]);
    expect([written, moved]).toEqual([[], []]);
    expect(lines).toContainEqual([
      {
        teacherUserId: TEACHER,
        enrollmentId: ENROLLMENT,
        slotId: MONDAY_FREE,
        reason: 'session_overlap',
      },
      'A programme offer was refused',
    ]);
  });

  it('red first: reads both parties’ busy times once over the new time’s 14 sessions, the enrollment left out', async () => {
    const { offer, calls } = world([]);
    await offer(TEACHER, swapped);
    expect(calls.filter((call) => call.startsWith('busy '))).toEqual([
      `busy ${STUDENT},${TEACHER} except ${ENROLLMENT} 2026-11-30T16:00:00.000Z..2027-03-01T16:45:00.000Z`,
    ]);
  });

  it('offers when a session only touches the new time (a range holds its start, not its end)', async () => {
    const { offer, written } = world([
      { startsAt: new Date('2026-11-30T15:00:00Z'), endsAt: new Date('2026-11-30T16:00:00Z') },
    ]);
    await expect(offer(TEACHER, swapped)).resolves.toBeDefined();
    expect(written).toHaveLength(1);
  });

  it('reads no busy time when nothing is swapped', async () => {
    const { offer, calls } = world([]);
    await offer(TEACHER, { ...OFFER_INPUT, removedSlotIds: [TUESDAY] });
    expect(calls.some((call) => call.startsWith('busy '))).toBe(false);
  });
});

describe('offerWindowOf (006:T008, the seam replaced; R-505, Q-3 (a) amended)', () => {
  const LIMITED = { offerHours: 24, limitHours: 24 };

  it('opens at the delivered end and closes programme_offer_hours later', () => {
    expect(offerWindowOf(delivered(MONDAY_END), null, LIMITED)).toStrictEqual({
      delivered: true,
      offerDueAt: new Date('2026-11-24T16:00:00Z'),
      offerClosesAt: new Date('2026-11-24T16:00:00Z'),
    });
  });

  it('closes never while its time is open, late programme_offer_hours after the end (006:T079)', () => {
    expect(
      offerWindowOf(delivered(MONDAY_END), null, { offerHours: 24, limitHours: 0 }),
    ).toStrictEqual({
      delivered: true,
      offerDueAt: new Date('2026-11-24T16:00:00Z'),
      offerClosesAt: null,
    });
  });

  it('has no window while session 1 waits for its make-up, or ended with none pending', () => {
    expect(offerWindowOf(WAITING, null, LIMITED)).toStrictEqual({ delivered: false });
    expect(offerWindowOf({ kind: 'ended', endsAt: MONDAY_END }, null, LIMITED)).toStrictEqual({
      delivered: false,
    });
  });

  it('closes at the later of the delivered end’s and an extension’s deadline', () => {
    expect(
      offerWindowOf(delivered(MONDAY_END), new Date('2026-11-25T08:00:00Z'), LIMITED),
    ).toStrictEqual({
      delivered: true,
      offerDueAt: new Date('2026-11-26T08:00:00Z'),
      offerClosesAt: new Date('2026-11-26T08:00:00Z'),
    });
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T009 (FR-710 to FR-713; R-509; FR-BOOK-12): programme.pay's check, before the gateway and
// again under the record's locks.

describe('programme.pay’s check (006:T009; FR-710, R-509, FR-BOOK-12)', () => {
  const PAY_BY = new Date('2026-11-26T10:00:00Z');
  const BEFORE = new Date('2026-11-25T10:00:00Z');
  const OWN_HOLD = '0199d0a0-0000-7000-8000-0000000005b1';
  /** The hold's enrollment: a checkout begun on another teacher's slot. */
  const HELD_ENROLLMENT = '0199d0a0-0000-7000-8000-0000000005e0';
  const ORDER_EXPIRES = new Date('2026-11-25T10:05:00Z');

  interface PayWorld {
    enrollment: PayEnrollment | null;
    now: Date;
    hold: HeldRow | null;
    suspension: string | null;
    orders: ReadonlyMap<string, ProgrammePayOrders>;
    /** 003:T144. */
    gendersDiffer?: boolean;
  }

  const offered: PayEnrollment = {
    id: ENROLLMENT,
    studentUserId: STUDENT,
    teacherUserId: TEACHER,
    status: 'confirmed',
    state: 'offered',
    payByAt: PAY_BY,
    offerSessionCount: 40,
    weeklyTimes: 2,
    total_piasters: piasters(1_000_000),
    track: 'ijazah_track',
    // 006:T026 (W-1 (b)): the programme's assessment kind and rates.
    assessmentKind: 'free',
    rates: { teacherSharePercent: 70, assessmentTeacherPercent: 70, halfReleasePercent: 25 },
  };

  function payWorld(change: Partial<PayWorld> = {}) {
    const world: PayWorld = {
      enrollment: offered,
      now: BEFORE,
      hold: null,
      suspension: null,
      orders: new Map(),
      ...change,
    };
    const calls: string[] = [];
    const lines: [Readonly<Record<string, unknown>>, string][] = [];
    const store: ProgrammePayStore = {
      writeOfferTotal: async () =>
        Promise.reject(new Error('no quote is priced again in this spec')),
      payEnrollmentOf: async (_tx, id) => {
        calls.push(`read ${id}`);
        return world.enrollment;
      },
      lockRows: async (_tx, table, ids) => {
        calls.push(`lock ${table} ${ids.join(',')}`);
      },
      ownActiveHold: async (_tx, studentUserId) => {
        expect(studentUserId).toBe(STUDENT);
        return world.hold;
      },
      activeHoldsByIds: async (_tx, ids) =>
        world.hold !== null && ids.includes(world.hold.id) ? [world.hold] : [],
      openCaseOf: async (_tx, enrollmentId, reason) => {
        expect(enrollmentId).toBe(ENROLLMENT);
        calls.push(`case ${reason}`);
        return world.suspension === reason ? 'case' : null;
      },
      gendersDiffer: async () => {
        calls.push('genders');
        return world.gendersDiffer ?? false;
      },
      clock: async () => world.now,
    };
    const check = () =>
      checkedProgrammePay(
        tx,
        { studentUserId: STUDENT, enrollmentId: ENROLLMENT },
        {
          orders: async (_tx, enrollmentIds, at) => {
            calls.push(`orders ${enrollmentIds.join(',')} at ${at.toISOString()}`);
            return world.orders;
          },
          log: { info: (fields, message) => void lines.push([fields, message]) },
          store,
        },
      );
    return { check, calls, lines };
  }

  const ownHold = (values: Partial<HeldRow> = {}): HeldRow => ({
    id: OWN_HOLD,
    slotId: SLOT,
    studentUserId: STUDENT,
    enrollmentId: HELD_ENROLLMENT,
    expiresAt: ORDER_EXPIRES,
    ...values,
  });

  it('answers the offer’s target after the accounts, the programme, the enrollment, then their orders', async () => {
    const { check, calls } = payWorld();
    await expect(check()).resolves.toStrictEqual({
      enrollmentId: ENROLLMENT,
      studentUserId: STUDENT,
      teacherUserId: TEACHER,
      track: 'ijazah_track',
      payByAt: PAY_BY,
      offerSessionCount: 40,
      weeklyTimes: 2,
      total_piasters: piasters(1_000_000),
      // 006:T026 (W-1 (b)): the target carries the programme's kind and rates (here a free one).
      assessmentKind: 'free',
      // 006:T080: no earlier assessment's fee is carried.
      feeFrom: null,
      rates: { teacherSharePercent: 70, assessmentTeacherPercent: 70, halfReleasePercent: 25 },
    });
    expect(calls).toEqual([
      `read ${ENROLLMENT}`,
      `lock users ${[STUDENT, TEACHER].sort().join(',')}`,
      'genders',
      `lock programmes ${ENROLLMENT}`,
      `lock enrollments ${ENROLLMENT}`,
      `read ${ENROLLMENT}`,
      'case teacher_suspended',
      'case student_suspended',
      `orders ${ENROLLMENT} at ${BEFORE.toISOString()}`,
    ]);
  });

  it('takes the student’s unexpired own hold after the accounts, and its enrollment with the programme’s', async () => {
    const { check, calls } = payWorld({ hold: ownHold() });
    await check();
    expect(calls.filter((call) => call.startsWith('lock') || call.startsWith('orders'))).toEqual([
      `lock users ${[STUDENT, TEACHER].sort().join(',')}`,
      `lock slot_holds ${OWN_HOLD}`,
      `lock programmes ${ENROLLMENT}`,
      `lock enrollments ${[ENROLLMENT, HELD_ENROLLMENT].sort().join(',')}`,
      `orders ${[ENROLLMENT, HELD_ENROLLMENT].sort().join(',')} at ${BEFORE.toISOString()}`,
    ]);
  });

  it('leaves an own hold that expired alone, locking none', async () => {
    const { check, calls } = payWorld({
      hold: ownHold({ expiresAt: new Date('2026-11-25T09:59:00Z') }),
    });
    await check();
    expect(calls.some((call) => call.startsWith('lock slot_holds'))).toBe(false);
  });

  it('answers NOT_FOUND to another student and to an enrollment that is no programme, with no lock', async () => {
    for (const enrollment of [{ ...offered, studentUserId: OTHER_TEACHER }, null]) {
      const { check, calls } = payWorld({ enrollment });
      await expect(check()).rejects.toEqual(new DomainError('NOT_FOUND'));
      expect(calls.some((call) => call.startsWith('lock'))).toBe(false);
    }
  });

  it('refuses not_offered before the offer, once paid on, and once the enrollment is no longer confirmed', async () => {
    for (const enrollment of [
      { ...offered, state: 'awaiting_offer' as const, payByAt: null },
      { ...offered, state: 'active' as const },
      { ...offered, status: 'cancelled' as const },
    ]) {
      expect(await causeOf(payWorld({ enrollment }).check())).toBe('not_offered');
    }
  });

  it('refuses gender_mismatch under both accounts’ locks, before any other row is locked (003:T144)', async () => {
    const { check, calls } = payWorld({ gendersDiffer: true });
    expect(await causeOf(check())).toBe('gender_mismatch');
    expect(calls).toEqual([
      `read ${ENROLLMENT}`,
      `lock users ${[STUDENT, TEACHER].sort().join(',')}`,
      'genders',
    ]);
  });

  it('refuses pay_by_passed after pay_by_at, read on the database’s clock under the locks', async () => {
    expect(await causeOf(payWorld({ now: new Date('2026-11-26T10:00:00.001Z') }).check())).toBe(
      'pay_by_passed',
    );
  });

  it('accepts the payment at pay_by_at itself', async () => {
    await expect(payWorld({ now: PAY_BY }).check()).resolves.toMatchObject({ payByAt: PAY_BY });
  });

  it('refuses party_suspended while a teacher_suspended or a student_suspended case is open', async () => {
    for (const suspension of ['teacher_suspended', 'student_suspended']) {
      expect(await causeOf(payWorld({ suspension }).check())).toBe('party_suspended');
    }
  });

  it('logs each refusal once, with ids and its reason, and marks it logged', async () => {
    const { check, lines } = payWorld({ suspension: 'student_suspended' });
    await check().catch(() => undefined);
    expect(lines).toEqual([
      [
        { studentUserId: STUDENT, enrollmentId: ENROLLMENT, reason: 'party_suspended' },
        'A programme payment was refused',
      ],
    ]);
  });

  it('refuses PREVIOUS_CHECKOUT while the own hold’s order is payable, naming it and its expiry', async () => {
    const order = { paymentId: 'p', gatewayOrderId: 'g', expiresAt: ORDER_EXPIRES };
    const { check } = payWorld({
      hold: ownHold(),
      orders: new Map([
        [HELD_ENROLLMENT, { payable: order, paid: false, programmeProcessing: false }],
      ]),
    });
    await expect(check()).rejects.toEqual(
      new DomainError('PREVIOUS_CHECKOUT', undefined, {
        details: [
          { path: 'enrollmentId', code: HELD_ENROLLMENT },
          { path: 'state', code: 'payable' },
          { path: 'expiresAt', code: ORDER_EXPIRES.toISOString() },
        ],
      }),
    );
  });

  it('refuses PREVIOUS_CHECKOUT as processing while the own hold’s order is paid', async () => {
    const { check } = payWorld({
      hold: ownHold(),
      orders: new Map([
        [HELD_ENROLLMENT, { payable: null, paid: true, programmeProcessing: false }],
      ]),
    });
    await expect(check()).rejects.toEqual(
      new DomainError('PREVIOUS_CHECKOUT', undefined, {
        details: [
          { path: 'enrollmentId', code: HELD_ENROLLMENT },
          { path: 'state', code: 'processing' },
        ],
      }),
    );
  });

  it('refuses PREVIOUS_CHECKOUT while an order of the programme itself is still payable', async () => {
    const order = { paymentId: 'p', gatewayOrderId: 'g', expiresAt: ORDER_EXPIRES };
    const { check } = payWorld({
      orders: new Map([[ENROLLMENT, { payable: order, paid: true, programmeProcessing: false }]]),
    });
    await expect(check()).rejects.toEqual(
      new DomainError('PREVIOUS_CHECKOUT', undefined, {
        details: [
          { path: 'enrollmentId', code: ENROLLMENT },
          { path: 'state', code: 'payable' },
          { path: 'expiresAt', code: ORDER_EXPIRES.toISOString() },
        ],
      }),
    );
  });

  // PR #158 r1 Major 1 (PROBE-S1; FR-BOOK-12): paid at the gateway, the confirm step not run yet.
  it('refuses PREVIOUS_CHECKOUT as processing while an order of the programme itself is paid and not yet confirmed', async () => {
    const { check, lines } = payWorld({
      orders: new Map([[ENROLLMENT, { payable: null, paid: true, programmeProcessing: true }]]),
    });
    await expect(check()).rejects.toEqual(
      new DomainError('PREVIOUS_CHECKOUT', undefined, {
        details: [
          { path: 'enrollmentId', code: ENROLLMENT },
          { path: 'state', code: 'processing' },
        ],
      }),
    );
    expect(lines).toEqual([
      [
        { studentUserId: STUDENT, enrollmentId: ENROLLMENT, reason: 'previous_checkout' },
        'A programme payment was refused',
      ],
    ]);
  });

  it('pays on beside an own hold with no order yet, and beside the programme’s paid assessment', async () => {
    const { check } = payWorld({
      hold: ownHold({ enrollmentId: null }),
      orders: new Map([[ENROLLMENT, { payable: null, paid: true, programmeProcessing: false }]]),
    });
    await expect(check()).resolves.toMatchObject({ enrollmentId: ENROLLMENT });
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T029 (B-FA; SRS DEC-118; FR-756; the owner's Q-13 (a); the coordinator's Q-s10 (a) of
// 2026-12-01): each reader of session 1's outcome in this file holds it `waiting` while a «did not
// happen» claim waits, for at most `assessment_not_held_answer_hours` (48) read at its own site. The
// example: session 1 delivered Monday 18:00 Cairo, the student's claim Tuesday 12:00 Cairo (10:00Z),
// unanswered. Thursday 11:59 (47 h 59 min on) the claim still holds; from Thursday 12:00 (48 h) it no
// longer does and the outcome reads as sessions answer it: delivered Monday, so the offer's 24 h have
// already passed (the teacher's offer is late at once, or the administrator's item opens).

/** 47 h 59 min after the claim: Thursday 11:59 Cairo. */
const CLAIM_HOLDS_AT = new Date('2026-11-26T09:59:00Z');
/** 48 h after the claim: Thursday 12:00 Cairo. */
const CLAIM_LAPSED_AT = new Date('2026-11-26T10:00:00Z');

/** The store's outcome read bound to the shared reader: the claim unanswered, its clock at `now`. */
function heldOutcomeAt(now: Date): ProgrammeOfferStore['assessmentOutcome'] {
  return (readTx, enrollmentId, answerHours) =>
    assessmentOutcomeHeld(readTx, enrollmentId, answerHours, {
      claimOf: async () => ({
        by: 'student',
        at: TUESDAY_MORNING,
        reason: 'لم تتم',
        sessionId: ENROLLMENT,
        answer: null,
        answeredAt: null,
      }),
      clock: async () => now,
      outcome: async (_tx, _id, context) =>
        context?.claimWaiting === true ? WAITING : delivered(MONDAY_END),
    });
}

/** The programme awaiting its offer after a paid assessment, no deadline written yet. */
const AWAITING: ProgrammeFacts = {
  enrollmentId: ENROLLMENT,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
  status: 'confirmed',
  state: 'awaiting_offer',
  offerDueAt: null,
  offerClosesAt: null,
  offerAskedAt: null,
  offerRemindedAt: null,
  payByAt: null,
  assessmentKind: 'paid',
  bookedAt: null,
};

/** The close hook's two writes, on a stand-in transaction. */
const hookTx = {
  programme: {
    findMany: async () => [{ enrollmentId: ENROLLMENT }],
    updateMany: async () => ({ count: 1 }),
  },
  programmeRequest: { updateMany: async () => ({ count: 0 }) },
  // 006:T057: the hook reads the programme's discount uses, none here.
  discountUse: { findMany: async () => [] },
} as unknown as Transaction;

describe('a claim holds the offer’s 24 h for at most the answer hours, per reader (006:T029, Q-s10 (a))', () => {
  describe('programme.offer', () => {
    it('refuses assessment_not_delivered 47 h 59 min after the claim', async () => {
      const { offer } = offerWorld({
        outcomeOf: heldOutcomeAt(CLAIM_HOLDS_AT),
        now: CLAIM_HOLDS_AT,
      });
      expect(await causeOf(offer())).toBe('assessment_not_delivered');
    });

    it('reads the delivered Monday from 48 h on: the 24 h already passed, offer_due_passed', async () => {
      const { offer } = offerWorld({
        outcomeOf: heldOutcomeAt(CLAIM_LAPSED_AT),
        now: CLAIM_LAPSED_AT,
      });
      expect(await causeOf(offer())).toBe('offer_due_passed');
    });
  });

  describe('programme.cancel', () => {
    function cancelWorld(
      now: Date,
      of: Partial<ProgrammeFacts> = {},
      extendedAt: Date | null = null,
      outcomeOf: ProgrammeCancelStore['assessmentOutcome'] = heldOutcomeAt(now),
    ) {
      const ended: string[] = [];
      const cancelStore: ProgrammeCancelStore = {
        programmeFactsOf: async () => ({ ...AWAITING, ...of }),
        lastExtendedAt: async () => extendedAt,
        lockProgramme: async () => undefined,
        lockEnrollment: async () => undefined,
        assessmentOutcome: outcomeOf,
      };
      const services = createProgrammeServices({
        idempotency: {
          run: async (_request, effect) => effect(hookTx),
        } as ProgrammeServiceDependencies['idempotency'],
        settings: {
          read: async (key: string, schema: { parse(value: unknown): unknown }) =>
            schema.parse(
              {
                assessment_not_held_answer_hours: 48,
                first_session_lead_hours: 12,
                programme_offer_hours: 24,
                programme_offer_limit_hours: 0,
                programme_offer_quiet_days: 3,
              }[key as string],
            ),
        } as unknown as ProgrammeServiceDependencies['settings'],
        amounts: programmeOfferAmounts,
        log: { info: () => undefined },
        clock: async () => now,
        cancelStore,
        end: {
          moveToCancelled: async (_tx, id, reason) => {
            ended.push(`cancelled ${id} ${reason}`);
            return true;
          },
          cancelRemainingSessions: async () => undefined,
          recordCancelled: async () => undefined,
        },
        deleteProgrammeCard: async () => undefined,
      });
      const live = { afterCommit: () => undefined } as unknown as Parameters<
        ProgrammeServices['cancel']
      >[2];
      const cancel = () =>
        services.cancel(STUDENT, { enrollmentId: ENROLLMENT, idempotencyKey: KEY }, live);
      return { cancel, ended };
    }

    it('refuses assessment_not_settled 47 h 59 min after the claim, ending nothing', async () => {
      const { cancel, ended } = cancelWorld(CLAIM_HOLDS_AT);
      expect(await causeOf(cancel())).toBe('assessment_not_settled');
      expect(ended).toEqual([]);
    });

    it('ends the programme offer_declined from 48 h on', async () => {
      // 006:T083: a free one, whose late offer is no bar.
      const { cancel, ended } = cancelWorld(CLAIM_LAPSED_AT, { assessmentKind: 'free' });
      await expect(cancel()).resolves.toEqual({ ok: true });
      expect(ended).toEqual([`cancelled ${ENROLLMENT} offer_declined`]);
    });

    // 006:T083 (SRS DEC-199, B-C5): the assessment ended Monday, the offer due 24 hours later.
    const DUE = new Date(addHours(MONDAY_END, 24));
    const LATE = new Date(addSeconds(DUE, 1));
    const world = (now: Date, of: Partial<ProgrammeFacts> = {}, extendedAt: Date | null = null) =>
      cancelWorld(now, of, extendedAt, async () => delivered(MONDAY_END));

    it('refuses offer_late to one who paid the fee, from the first instant the report is open', async () => {
      const { cancel, ended } = world(LATE);
      expect(await causeOf(cancel())).toBe('offer_late');
      expect(ended).toEqual([]);
      await expect(world(DUE).cancel()).resolves.toEqual({ ok: true });
    });

    it('counts the due instant from an administrator’s extension', async () => {
      const extended = world(LATE, {}, DUE);
      await expect(extended.cancel()).resolves.toEqual({ ok: true });
    });

    it('leaves an offer sent to be declined, whatever the hour', async () => {
      const sent = world(LATE, { state: 'offered' });
      await expect(sent.cancel()).resolves.toEqual({ ok: true });
    });
  });

  describe('the windows’ step (awaitingOffer)', () => {
    interface WindowWorld {
      readonly facts?: Partial<ProgrammeFacts>;
      readonly outcome?: AssessmentOutcome;
      readonly limitHours?: number;
      readonly openItem?: boolean;
      readonly heldAgain?: boolean;
    }
    function windowWorld(
      now: Date,
      { facts, outcome, limitHours = 0, openItem = false, heldAgain = true }: WindowWorld = {},
    ) {
      const dues: (Date | null)[] = [];
      const closes: (Date | null)[] = [];
      const raised: string[] = [];
      const told: unknown[] = [];
      const marked: unknown[] = [];
      const withdrawn: string[] = [];
      const store: ProgrammeWindowStore = {
        programmeFactsOf: async () => ({ ...AWAITING, ...facts }),
        keyShareTeacher: async () => undefined,
        lockProgramme: async () => undefined,
        lockEnrollment: async () => undefined,
        assessmentOutcome: outcome === undefined ? heldOutcomeAt(now) : async () => outcome,
        lastExtendedAt: async () => null,
        openRequestExists: async () => openItem,
        lastRequestAt: async () => null,
        writeOfferDue: async (_tx, _id, offerDueAt, offerClosesAt) => {
          dues.push(offerDueAt);
          closes.push(offerClosesAt);
        },
        // 006:T079 (SRS DEC-183).
        heldAgainPending: async () => heldAgain,
        withdrawItems: async (_tx, id) => {
          withdrawn.push(id);
        },
        markOfferPush: async (_tx, id, push, at) => {
          marked.push([id, push, at]);
        },
        insertItem: async (_tx, { kind }) => {
          raised.push(kind);
          return KEY;
        },
        openCaseOf: async () => null,
      };
      const settingValues: Readonly<Record<string, number>> = {
        programme_offer_hours: 24,
        programme_offer_limit_hours: limitHours,
        programme_offer_quiet_days: 7,
        assessment_not_held_answer_hours: 48,
        first_session_lead_hours: 12,
      };
      const windows = createProgrammeWindows({
        transactions: { run: async (effect) => effect(tx) } as Parameters<
          typeof createProgrammeWindows
        >[0]['transactions'],
        settings: { read: async (key, schema) => schema.parse(settingValues[key]) },
        payee: { unverifiedInLiveMode: async () => false },
        deleteProgrammeCard: async () => undefined,
        orders: async () => new Map(),
        log: { info: () => undefined },
        offerNotices: {
          record: async (_tx, notice) => {
            told.push(notice);
          },
        },
        clock: async () => now,
        store,
      });
      return {
        step: () => windows.step(ENROLLMENT),
        dues,
        closes,
        raised,
        told,
        marked,
        withdrawn,
      };
    }

    it('raises nothing and derives no deadline 47 h 59 min after the claim', async () => {
      const { step, dues, raised, told } = windowWorld(CLAIM_HOLDS_AT);
      expect(await step()).toBe('none');
      expect(dues).toEqual([]);
      expect(raised).toEqual([]);
      expect(told).toEqual([]);
    });

    it('writes the deadline from the delivered Monday and raises the no_offer item from 48 h on, under a limit of 24', async () => {
      const { step, dues, closes, raised, told } = windowWorld(CLAIM_LAPSED_AT, { limitHours: 24 });
      expect(await step()).toBe('no_offer_raised');
      expect(dues).toEqual([new Date('2026-11-24T16:00:00Z')]);
      expect(closes).toEqual([new Date('2026-11-24T16:00:00Z')]);
      expect(raised).toEqual(['no_offer']);
      // 006:T079: nothing to remind of, the offer refused by now.
      expect(told).toEqual([]);
    });

    // 006:T079 (the owner, 2026-12-23, «موافق على الكل»; SRS DEC-183). The assessment ended Monday 18:00
    // Cairo: the teacher is asked at the sweep after it, reminded after Tuesday 18:00 once, and the
    // administration's item waits for Monday 18:00 a week later, the offer still open to send.
    describe('the offer’s time open (006:T079)', () => {
      const ENDED = { outcome: delivered(MONDAY_END) };
      const DUE = new Date('2026-11-24T16:00:00Z');
      const written = { offerDueAt: DUE };
      const notice = (type: string) => ({
        userId: TEACHER,
        type,
        payload: { enrollmentId: ENROLLMENT },
      });

      it('asks the teacher for the offer once the assessment ended', async () => {
        const now = new Date('2026-11-23T16:02:00Z');
        const w = windowWorld(now, ENDED);
        expect(await w.step()).toBe('offer_requested');
        expect(w.told).toEqual([notice('programme_offer_requested')]);
        expect(w.marked).toEqual([[ENROLLMENT, 'ask', now]]);
        expect(w.dues).toEqual([DUE]);
        expect(w.closes).toEqual([null]);
        expect(w.raised).toEqual([]);
      });

      it('says nothing between the ask and the due instant', async () => {
        const w = windowWorld(DUE, {
          ...ENDED,
          facts: { ...written, offerAskedAt: new Date('2026-11-23T16:02:00Z') },
        });
        expect(await w.step()).toBe('none');
        expect(w.told).toEqual([]);
        expect(w.dues).toEqual([]);
      });

      it('reminds the teacher once past the due instant, raising no item', async () => {
        const now = new Date('2026-11-24T16:01:00Z');
        const asked = { ...written, offerAskedAt: new Date('2026-11-23T16:02:00Z') };
        const w = windowWorld(now, { ...ENDED, facts: asked });
        expect(await w.step()).toBe('offer_late');
        expect(w.told).toEqual([notice('programme_offer_late')]);
        expect(w.marked).toEqual([[ENROLLMENT, 'remind', now]]);
        expect(w.raised).toEqual([]);
        const again = windowWorld(new Date('2026-11-25T16:00:00Z'), {
          ...ENDED,
          facts: { ...asked, offerRemindedAt: now },
        });
        expect(await again.step()).toBe('none');
        expect(again.told).toEqual([]);
      });

      it('raises the item 7 days after the assessment with no offer, not a minute before', async () => {
        const told = {
          ...written,
          offerAskedAt: new Date('2026-11-23T16:02:00Z'),
          offerRemindedAt: new Date('2026-11-24T16:01:00Z'),
        };
        const before = windowWorld(new Date('2026-11-30T16:00:00Z'), { ...ENDED, facts: told });
        expect(await before.step()).toBe('none');
        const w = windowWorld(new Date('2026-11-30T16:00:01Z'), { ...ENDED, facts: told });
        expect(await w.step()).toBe('no_offer_raised');
        expect(w.raised).toEqual(['no_offer']);
      });

      it('ends the open item while the assessment is to be held again, not for a waiting claim alone', async () => {
        const now = new Date('2026-11-25T16:00:00Z');
        const pending = { outcome: WAITING, openItem: true, facts: written };
        const w = windowWorld(now, pending);
        expect(await w.step()).toBe('no_offer_withdrawn');
        expect(w.withdrawn).toEqual([ENROLLMENT]);
        expect(w.dues).toEqual([null]);
        const claimed = windowWorld(now, { ...pending, heldAgain: false });
        expect(await claimed.step()).toBe('none');
        expect(claimed.withdrawn).toEqual([]);
      });
    });
  });
});

// ---------------------------------------------------------------------------------------------
// 006:T049 (R4; SRS DEC-140; FR-796 as amended, FR-801; kernel.md's offer and notes rows): the notes
// the pair keeps on a track. Every offer writes them, and the teacher edits them at any time; each
// change of the text records the text before and after, and a text unchanged records nothing. Under
// both accounts, then the notes row, the old text read again under its lock. The rows against
// Postgres and the races are `tests/db-integrity/assessment-notes-pair.spec.ts`'.
describe('programme.offer writes the pair’s notes (006:T049, FR-796, FR-801)', () => {
  it('writes the pair’s first notes with the offer’s text and instant, and one edit with no text before', async () => {
    const { offer, world, edits } = offerWorld();
    await offer();
    expect(world.notes).toEqual({
      id: NOTES_ROW,
      text: OFFER_NOTES,
      editedAt: TUESDAY_MORNING,
      hidden: null,
    });
    expect(edits).toEqual([
      {
        notesId: NOTES_ROW,
        oldText: null,
        oldHiddenAt: null,
        newText: OFFER_NOTES,
        editedAt: TUESDAY_MORNING,
      },
    ]);
  });

  it('replaces a different text of the pair, read again under the row’s lock, and records both', async () => {
    const { offer, world, edits, calls } = offerWorld({
      notes: { id: NOTES_ROW, text: STANDING_NOTES, editedAt: STANDING_AT, hidden: null },
    });
    await offer();
    expect(world.notes).toEqual({
      id: NOTES_ROW,
      text: OFFER_NOTES,
      editedAt: TUESDAY_MORNING,
      hidden: null,
    });
    expect(edits).toEqual([
      {
        notesId: NOTES_ROW,
        oldText: STANDING_NOTES,
        oldHiddenAt: null,
        newText: OFFER_NOTES,
        editedAt: TUESDAY_MORNING,
      },
    ]);
    const notes = calls.filter((call) => /notes|edit/.test(call));
    expect(notes).toEqual([
      `notes ${STUDENT} ${TEACHER} ijazah_track`,
      `lock assessment_notes ${NOTES_ROW}`,
      `notes ${STUDENT} ${TEACHER} ijazah_track`,
      `update notes ${NOTES_ROW}`,
      `edit ${NOTES_ROW}`,
    ]);
  });

  it('writes nothing of the notes when the offer sends the text as it stands', async () => {
    const standing = { id: NOTES_ROW, text: OFFER_NOTES, editedAt: STANDING_AT, hidden: null };
    const { offer, world, edits } = offerWorld({ notes: standing });
    await offer();
    expect(world.notes).toEqual(standing);
    expect(edits).toEqual([]);
  });

  // The owner's «أ» of 2026-12-15: a new text shows at once; the hidden text sent again does not.
  it('clears the administration’s hide with a different text, its edit saying the old one was hidden', async () => {
    const { offer, world, edits } = offerWorld({
      notes: { id: NOTES_ROW, text: STANDING_NOTES, editedAt: STANDING_AT, hidden: HIDDEN },
    });
    await offer();
    expect(world.notes).toMatchObject({ text: OFFER_NOTES, hidden: null });
    expect(edits).toEqual([
      expect.objectContaining({ oldText: STANDING_NOTES, oldHiddenAt: HIDDEN.at }),
    ]);
  });

  it('keeps the hide when the offer sends the very text that is hidden', async () => {
    const standing = { id: NOTES_ROW, text: OFFER_NOTES, editedAt: STANDING_AT, hidden: HIDDEN };
    const { offer, world, edits } = offerWorld({ notes: standing });
    await offer();
    expect(world.notes).toEqual(standing);
    expect(edits).toEqual([]);
  });

  it('leaves the pair’s notes alone on a refused offer', async () => {
    const standing = { id: NOTES_ROW, text: STANDING_NOTES, editedAt: STANDING_AT, hidden: null };
    const { offer, world, edits, calls } = offerWorld({ notes: standing, moved: false });
    expect(await causeOf(offer())).toBe('not_awaiting_offer');
    expect(world.notes).toEqual(standing);
    expect(edits).toEqual([]);
    expect(calls.some((call) => call.startsWith('notes'))).toBe(false);
  });
});

describe('programme.notes.update (006:T049, FR-801)', () => {
  const standing = { id: NOTES_ROW, text: STANDING_NOTES, editedAt: STANDING_AT, hidden: null };

  it('writes the teacher’s text at the database’s instant, records both texts and answers the notes', async () => {
    const { updateNotes, world, edits } = offerWorld({ notes: standing });
    await expect(updateNotes()).resolves.toStrictEqual({
      text: NOTES_INPUT.text,
      track: 'ijazah_track',
      editedAt: TUESDAY_MORNING.toISOString(),
      canEdit: true,
      hidden: false,
    });
    expect(world.notes).toEqual({
      id: NOTES_ROW,
      text: NOTES_INPUT.text,
      editedAt: TUESDAY_MORNING,
      hidden: null,
    });
    expect(edits).toEqual([
      {
        notesId: NOTES_ROW,
        oldText: STANDING_NOTES,
        oldHiddenAt: null,
        newText: NOTES_INPUT.text,
        editedAt: TUESDAY_MORNING,
      },
    ]);
  });

  it('takes both accounts in one call, then the notes row, and reads the old text again under it', async () => {
    const { updateNotes, calls } = offerWorld({ notes: standing });
    await updateNotes();
    expect(calls).toEqual([
      `read ${ENROLLMENT}`,
      `lock users ${[STUDENT, TEACHER].sort().join(',')}`,
      // 005:T043: the pair's genders and the student's block, under both accounts.
      `closed ${STUDENT} ${TEACHER} ijazah_track`,
      `notes ${STUDENT} ${TEACHER} ijazah_track`,
      `lock assessment_notes ${NOTES_ROW}`,
      `notes ${STUDENT} ${TEACHER} ijazah_track`,
      `update notes ${NOTES_ROW}`,
      `edit ${NOTES_ROW}`,
    ]);
  });

  it('is keyed on programme.notes.update by the teacher, signals both parties and logs ids only', async () => {
    const { updateNotes, keyed, signals, lines } = offerWorld({ notes: standing });
    await updateNotes();
    const { idempotencyKey, ...rest } = NOTES_INPUT;
    expect(keyed).toEqual([
      { scope: 'programme.notes.update', key: idempotencyKey, actorId: TEACHER, input: rest },
    ]);
    expect(signals).toEqual([
      [[TEACHER, STUDENT], { type: 'enrollment', enrollmentId: ENROLLMENT }],
    ]);
    expect(lines).toEqual([
      [
        { teacherUserId: TEACHER, enrollmentId: ENROLLMENT, reason: 'notes_edited' },
        'The assessment notes were edited',
      ],
    ]);
  });

  it('takes an edit whatever the programme’s state: a closed one of an ended enrollment too', async () => {
    const base = offerWorld().world.enrollment!;
    for (const enrollment of [
      { ...base, state: 'active' },
      { ...base, state: 'closed', status: 'completed' },
      { ...base, state: 'closed', status: 'cancelled' },
    ] as OfferEnrollment[]) {
      const { updateNotes, world } = offerWorld({ enrollment, notes: standing });
      await updateNotes();
      expect(world.notes?.text).toBe(NOTES_INPUT.text);
    }
  });

  it('writes and signals nothing for the text as it stands, and answers its last edit', async () => {
    const { updateNotes, edits, signals, calls } = offerWorld({
      notes: { ...standing, text: NOTES_INPUT.text },
    });
    await expect(updateNotes()).resolves.toMatchObject({ editedAt: STANDING_AT.toISOString() });
    expect(edits).toEqual([]);
    expect(signals).toEqual([]);
    expect(calls.some((call) => call.startsWith('update'))).toBe(false);
  });

  it('shows another text at once after a hide, its edit saying the old one was hidden', async () => {
    const { updateNotes, world, edits } = offerWorld({ notes: { ...standing, hidden: HIDDEN } });
    await expect(updateNotes()).resolves.toMatchObject({ text: NOTES_INPUT.text, hidden: false });
    expect(world.notes?.hidden).toBeNull();
    expect(edits).toEqual([
      expect.objectContaining({ oldText: STANDING_NOTES, oldHiddenAt: HIDDEN.at }),
    ]);
  });

  it('keeps the hide for the very text that is hidden, and says so with no reason', async () => {
    const hidden = { ...standing, text: NOTES_INPUT.text, hidden: HIDDEN };
    const { updateNotes, world, edits } = offerWorld({ notes: hidden });
    const answer = await updateNotes();
    expect(answer).toStrictEqual({
      text: NOTES_INPUT.text,
      track: 'ijazah_track',
      editedAt: STANDING_AT.toISOString(),
      canEdit: true,
      hidden: true,
    });
    expect(world.notes).toEqual(hidden);
    expect(edits).toEqual([]);
  });

  it.each(['gender_mismatch', 'chat_blocked'] as const)(
    'refuses %s before the notes are read: nothing written, one line of ids (005:T043)',
    async (reason) => {
      const { updateNotes, edits, signals, calls, lines } = offerWorld({
        notes: standing,
        notesClosed: reason,
      });
      expect(await causeOf(updateNotes())).toBe(reason);
      expect([edits, signals]).toEqual([[], []]);
      expect(calls.some((call) => /^(notes|lock assessment_notes|update|edit)/.test(call))).toBe(
        false,
      );
      expect(lines).toEqual([
        [
          { teacherUserId: TEACHER, enrollmentId: ENROLLMENT, reason },
          'An edit of the assessment notes was refused',
        ],
      ]);
    },
  );

  it('refuses notes_not_written while the pair has none on the track: nothing written, one line of ids', async () => {
    const { updateNotes, edits, signals, calls, lines } = offerWorld();
    expect(await causeOf(updateNotes())).toBe('notes_not_written');
    expect(edits).toEqual([]);
    expect(signals).toEqual([]);
    expect(calls.some((call) => /^(insert|update|edit)/.test(call))).toBe(false);
    expect(lines).toEqual([
      [
        { teacherUserId: TEACHER, enrollmentId: ENROLLMENT, reason: 'notes_not_written' },
        'An edit of the assessment notes was refused',
      ],
    ]);
  });

  it('answers NOT_FOUND to anyone but the enrollment’s teacher, its student included, with no lock', async () => {
    for (const [caller, unknown] of [
      [OTHER_TEACHER, false],
      [STUDENT, false],
      [TEACHER, true],
    ] as const) {
      const { updateNotes, calls, edits } = offerWorld({
        notes: standing,
        ...(unknown ? { enrollment: null } : {}),
      });
      await expect(updateNotes(caller)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(calls).toEqual([`read ${ENROLLMENT}`]);
      expect(edits).toEqual([]);
    }
  });
});

describe('a programme’s N weekly times (006:T039 of specs/006-programme; ADR 0028 D1)', () => {
  const window = { from: new Date('2026-11-03T00:00:00Z'), to: new Date('2026-11-20T00:00:00Z') };

  it('answers every current time’s occurrences, merged by start', async () => {
    const { store, reads } = timesStoreOf(
      [{ enrollmentId: ENROLLMENT, slotId: SLOT, timezone: CAIRO }],
      new Map([[ENROLLMENT, [SUNDAY_SLOT, SLOT]]]),
    );
    const times = await programmeTimesOf(tx, [STUDENT], window, { store });
    expect(asText(times)).toEqual([
      ['2026-11-05T07:00:00.000Z', '2026-11-05T08:00:00.000Z'],
      ['2026-11-08T16:00:00.000Z', '2026-11-08T17:00:00.000Z'],
      ['2026-11-12T07:00:00.000Z', '2026-11-12T08:00:00.000Z'],
      ['2026-11-15T16:00:00.000Z', '2026-11-15T17:00:00.000Z'],
      ['2026-11-19T07:00:00.000Z', '2026-11-19T08:00:00.000Z'],
    ]);
    expect(reads.filter(([name]) => name === 'readSlot')).toHaveLength(2);
  });

  it('reads the current times, not `enrollments.slot_id`, when they name another slot', async () => {
    const { store } = timesStoreOf(
      [{ enrollmentId: ENROLLMENT, slotId: SLOT, timezone: CAIRO }],
      new Map([[ENROLLMENT, [SUNDAY_SLOT]]]),
    );
    expect(asText(await programmeTimesOf(tx, [STUDENT], window, { store }))).toEqual([
      ['2026-11-08T16:00:00.000Z', '2026-11-08T17:00:00.000Z'],
      ['2026-11-15T16:00:00.000Z', '2026-11-15T17:00:00.000Z'],
    ]);
  });
});

// 006:T042 (the owner's word of 2026-12-15): the next month's accepted times in the one read every
// other programme of the student goes through. The rows and the renewal are
// `tests/db-integrity/time-requests-other-programmes.spec.ts`'s.
describe('a programme’s accepted next-month changes (006:T042 of specs/006-programme)', () => {
  const window = { from: new Date('2026-11-03T00:00:00Z'), to: new Date('2026-11-20T00:00:00Z') };
  /** Thursday 12 November, after its lesson. */
  const endsAt = new Date('2026-11-12T08:00:00Z');
  const ADD = { proposedSlotId: SUNDAY_SLOT, replacedSlotId: null };
  const SWAP = { proposedSlotId: SUNDAY_SLOT, replacedSlotId: SLOT };
  const THURSDAYS = ['2026-11-05', '2026-11-12', '2026-11-19'];
  const SUNDAYS = ['2026-11-08', '2026-11-15'];

  async function daysOf(
    acceptedNext: ActiveProgrammeSlot['acceptedNext'],
    month: ProgrammeMonth | undefined,
    current: readonly string[] = [SLOT],
  ) {
    const { store, reads } = timesStoreOf(
      [{ enrollmentId: ENROLLMENT, slotId: SLOT, timezone: CAIRO, acceptedNext }],
      new Map([[ENROLLMENT, current]]),
      month === undefined ? new Map() : new Map([[ENROLLMENT, month]]),
    );
    const times = await programmeTimesOf(tx, [STUDENT], window, { store });
    return { days: times.map(({ startsAt }) => startsAt.toISOString().slice(0, 10)), reads };
  }

  it('an added time holds beside the current one, from its acceptance on', async () => {
    const { days } = await daysOf([ADD], { endsAt, renewed: false });
    expect(days).toEqual([...THURSDAYS, ...SUNDAYS].sort());
  });

  it('a swap’s new time holds from its acceptance, the one it replaces until the month’s end', async () => {
    const { days } = await daysOf([SWAP], { endsAt, renewed: false });
    expect(days).toEqual(['2026-11-05', '2026-11-08', '2026-11-12', '2026-11-15']);
  });

  it('once a renewal has opened the accepted time is the renewal’s, the replaced one still over', async () => {
    expect((await daysOf([ADD], { endsAt, renewed: true })).days).toEqual(THURSDAYS);
    expect((await daysOf([SWAP], { endsAt, renewed: true })).days).toEqual([
      '2026-11-05',
      '2026-11-12',
    ]);
  });

  it('counts a time once, current and accepted, and holds one a later change brings back', async () => {
    const back = { proposedSlotId: SLOT, replacedSlotId: SUNDAY_SLOT };
    const { days } = await daysOf([SWAP, back], { endsAt, renewed: false }, [SLOT, SUNDAY_SLOT]);
    expect(days).toEqual([...THURSDAYS, ...SUNDAYS].sort());
  });

  it('a month whose end is not known holds both times of a swap', async () => {
    expect((await daysOf([SWAP], undefined)).days).toEqual([...THURSDAYS, ...SUNDAYS].sort());
  });

  it('reads no month where no change was accepted', async () => {
    const { reads } = await daysOf([], undefined);
    expect(reads.map(([name]) => name)).not.toContain('monthsOf');
    expect((await daysOf([ADD], undefined)).reads).toContainEqual(['monthsOf', [ENROLLMENT]]);
  });
});

// 006:T048 (R4; SRS DEC-139, FR-BOOK-14's note; FR-799, FR-800): the offer stretches a held weekly time
// over the minutes after it. The check itself is `offer-stretch.service.spec.ts`'s, and the races are
// `tests/db-integrity/offer-stretch.spec.ts`'s; here what the offer does with its answers. The time is
// Monday 17:30 Cairo, so the first lesson after Tuesday 2026-11-24 is Monday 2026-11-30, 15:30Z.
describe('programme.offer stretches a held time (006:T048, FR-799)', () => {
  const NEIGHBOUR = '0199d0a0-0000-7000-8000-0000000005f8';
  const SIXTY = { ...OFFER_INPUT, durationMinutes: 60 as const };
  const weekly = (id: string, startTimeLocal: string): SlotRow => ({
    id,
    dayOfWeek: 1,
    startTimeLocal,
    durationMinutes: 30,
    timezone: CAIRO,
    isActive: true,
    createdAt: new Date('2026-11-01T00:00:00Z'),
  });
  const blockedWeek: TeacherWeek = {
    slots: [weekly(SLOT, '17:30:00'), weekly(NEIGHBOUR, '18:00:00')],
    occupancy: new Map([[NEIGHBOUR, { kind: 'taken' as const }]]),
    makeupTimes: [],
  };
  const busyAt = (startsAt: string, endsAt: string) => [
    { startsAt: new Date(startsAt), endsAt: new Date(endsAt) },
  ];

  /** The refusal's code, then its details as path=code. */
  const detailsOf = async (call: Promise<unknown>) => {
    const error: unknown = await call.then(
      () => new Error('answered instead of refused'),
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(DomainError);
    const { code, details = [] } = error as DomainError;
    return [code, ...details.map(({ path, code: value }) => `${path}=${value}`)];
  };

  it('takes an hour on a 30-minute time whose next minutes are free: the snapshot an hour, at its price', async () => {
    const { offer, written, priced, calls, lines } = offerWorld({ slotMinutes: 30 });
    await expect(offer(TEACHER, SIXTY)).resolves.toMatchObject({
      monthCount: written[0]?.monthCount ?? expect.any(Number),
    });
    expect(written[0]?.snapshot.durationMinutes).toBe(60);
    expect(priced).toEqual([[toPlainNumber(OFFER_PRICES.m60_piasters), OFFER_INPUT.sessionCount]]);
    expect(calls).toContain(`week ${TEACHER} except ${ENROLLMENT}`);
    expect(lines.at(-1)?.[0]).toMatchObject({ reason: 'offered' });
  });

  it('reads the switch and the week only for a time shorter than the length', async () => {
    const { offer, calls } = offerWorld({ slotMinutes: 60 });
    await offer(TEACHER, SIXTY);
    expect(calls.filter((call) => /^week|offer_stretch/.test(call))).toEqual([]);
  });

  it('refuses time_cannot_stretch with the time’s id when another booked time follows: nothing written, one line of ids', async () => {
    const { offer, written, events, signals, lines } = offerWorld({
      slotMinutes: 30,
      week: blockedWeek,
    });
    expect(await detailsOf(offer(TEACHER, SIXTY))).toEqual([
      'CONFLICT',
      'cause=time_cannot_stretch',
      `slotId=${SLOT}`,
    ]);
    expect([written, events, signals]).toEqual([[], [], []]);
    expect(lines).toEqual([
      [
        {
          teacherUserId: TEACHER,
          enrollmentId: ENROLLMENT,
          slotId: SLOT,
          reason: 'time_cannot_stretch',
        },
        'A programme offer was refused',
      ],
    ]);
  });

  it.each([
    // The first lesson, 15:30Z to 16:30Z, and one in Egypt's summer time (UTC+3), 14:30Z to 15:30Z.
    ['of the first week', '2026-11-30T16:00:00Z', '2026-11-30T16:30:00Z'],
    ['of a summer week', '2027-08-02T15:15:00Z', '2027-08-02T15:45:00Z'],
  ])(
    'refuses time_cannot_stretch when a party has a session in the added minutes %s',
    async (_name, startsAt, endsAt) => {
      const { offer, written } = offerWorld({ slotMinutes: 30, busy: busyAt(startsAt, endsAt) });
      expect(await causeOf(offer(TEACHER, SIXTY))).toBe('time_cannot_stretch');
      expect(written).toEqual([]);
    },
  );

  it('checks the held time’s own minutes no more than before: they are the student’s already', async () => {
    const { offer, written } = offerWorld({
      slotMinutes: 30,
      busy: busyAt('2026-11-30T15:30:00Z', '2026-11-30T16:00:00Z'),
    });
    await offer(TEACHER, SIXTY);
    expect(written).toHaveLength(1);
  });

  it('a time swapped in shorter than the length: its own minutes SLOT_TAKEN, the added ones time_cannot_stretch', async () => {
    const swappedTimes = [{ fromSlotId: SLOT, toSlotId: NEIGHBOUR }];
    const change = { teacherSlots: [weekly(NEIGHBOUR, '18:00:00')] };
    const own = offerWorld({
      ...change,
      busy: busyAt('2026-11-30T16:00:00Z', '2026-11-30T16:30:00Z'),
    });
    expect(await detailsOf(own.offer(TEACHER, { ...SIXTY, swappedTimes }))).toEqual([
      'SLOT_TAKEN',
      `slotId=${NEIGHBOUR}`,
    ]);
    const added = offerWorld({
      ...change,
      busy: busyAt('2026-11-30T16:30:00Z', '2026-11-30T17:00:00Z'),
    });
    expect(await detailsOf(added.offer(TEACHER, { ...SIXTY, swappedTimes }))).toEqual([
      'CONFLICT',
      'cause=time_cannot_stretch',
      `slotId=${NEIGHBOUR}`,
    ]);
    expect([own.written, own.swapped, added.written, added.swapped]).toEqual([[], [], [], []]);
    const free = offerWorld(change);
    await free.offer(TEACHER, { ...SIXTY, swappedTimes });
    expect(free.swapped).toHaveLength(1);
  });
});

// 006:T048: a stretched programme's weekly time is busy for the student at its lesson's length.
describe('programmeTimesOf at a stretched lesson’s length (006:T048)', () => {
  it('holds the hour a 30-minute time was stretched to', async () => {
    const times = await programmeTimesOf(
      {} as Transaction,
      [STUDENT],
      { from: new Date('2026-11-30T15:45:00Z'), to: new Date('2026-11-30T16:45:00Z') },
      {
        store: {
          activeProgrammeSlotsOf: async () => [
            {
              enrollmentId: ENROLLMENT,
              slotId: SLOT,
              timezone: CAIRO,
              lessonMinutes: 60,
              studentUserId: STUDENT,
              packageId: PACKAGE,
              acceptedNext: [],
            },
          ],
          monthsOf: async () => new Map(),
          currentSlotIdsOf: async () => [SLOT],
          readSlot: async () => ({
            id: SLOT,
            dayOfWeek: 1,
            startTimeLocal: '17:30:00',
            durationMinutes: 30,
            timezone: CAIRO,
            isActive: true,
            createdAt: new Date('2026-11-01T00:00:00Z'),
          }),
        },
      },
    );
    expect(times).toEqual([
      { startsAt: new Date('2026-11-30T15:30:00Z'), endsAt: new Date('2026-11-30T16:30:00Z') },
    ]);
  });
});
