// 006:T048 (R4; SRS DEC-139, FR-BOOK-14's note; FR-799, FR-800): the offer stretches a held weekly time
// to a longer lesson, over the real tables through booking's entry:
//
//   - two 30-minute times, both free after them, take a 60-minute offer, and the minutes after each are
//     the student's from that commit: another student's booking no longer finds them;
//   - the price is the length's, and the total the one the checkout charges;
//   - a time that cannot stretch is refused `time_cannot_stretch` with its id, nothing written, and the
//     swap of it to a free time sends, its old time free again;
//   - the switch off refuses a longer lesson as before, and what was stretched stays;
//   - RACES, on the teacher's account's row, each with exactly one winner and the loser writing
//     nothing: the stretch against a booking of the time after it, a make-up time created there,
//     another of his students' offer swapping to it, another teacher's offer taking the same
//     student's same minutes, and another of his students' request to move to it;
//   - the teacher's week is read once for all of the offer's times.
//
// Red first against the code before 006:T048, which refuses every longer lesson `length_exceeds_slot`.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  bookingSlotsStore,
  checkedProgrammePay,
  createCatalogUse,
  createProgrammeServices,
  createTimeRequests,
  placeHold,
  type ProgrammeServices,
} from '../../apps/api/src/modules/booking/index';
import { createCatalogServices } from '../../apps/api/src/modules/catalog/index';
import {
  checkoutOrdersAmong,
  orderStandingsOf,
  programmeOfferAmountsOf,
} from '../../apps/api/src/modules/payments/index';
import { makeupTimeBookingsOf } from '../../apps/api/src/modules/sessions/index';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader';
import {
  addDays,
  addHours,
  addMinutes,
  dateColumnOf,
  localDateIn,
  resolveOccurrences,
  timeColumnOf,
} from '../../packages/time/src/index.js';
import { CAIRO, confirmationWorld } from './confirmation-world';
import { bindStandInEgpView } from './pricing.fixtures.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindStandInEgpView();

let database: Database;
let services: ProgrammeServices;
const lines: Record<string, unknown>[] = [];
let stretchSwitch = 1;
/** Hours since each assessment's end, an hour apart: no two of one person's meet. */
let heldHoursAgo = 0;
const HELD_HOURS = 12;

const VALUES: Record<string, unknown> = {
  programme_offer_hours: 24,
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 7,
  programme_pay_rest_hours: 48,
  assessment_not_held_answer_hours: 24,
  first_session_lead_hours: 12,
  slot_release_buffer_weeks: 0,
  idempotency_key_ttl_hours: 24,
  makeup_times_minimum: 0,
  time_change_swap_enabled: 1,
  time_request_answer_hours: 48,
  time_swap_start_hours: 24,
  time_request_count: 2,
  time_request_wait_days: 7,
  time_request_grace_minutes: 10,
};
const settings: SettingsReader = {
  read: async (key, schema) => {
    if (key === 'offer_stretch_enabled') return schema.parse(stretchSwitch);
    if (!(key in VALUES)) throw new Error(`offer-stretch spec: no value for ${key}`);
    return schema.parse(VALUES[key]);
  },
};
const log = { info: (fields: Readonly<Record<string, unknown>>) => void lines.push({ ...fields }) };

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 8,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  services = createProgrammeServices({
    idempotency: new IdempotencyService<Transaction>({
      store: new IdempotencyRepository(database),
      settings,
    }),
    settings,
    amounts: programmeOfferAmountsOf,
    log,
  });
});

afterAll(async () => {
  await closeDatabase(database);
});

const { person } = confirmationWorld(() => database);
const noSignal = { afterCommit: () => undefined };
const NO_PUSH = { record: async () => undefined };
const key = () => `offer-stretch-${randomUUID()}`;

interface Teacher {
  readonly teacherId: string;
  readonly subjectId: string;
  /** A programme package at 200, 250 and 300 EGP for 30, 45 and 60 minutes. */
  readonly programmeId: string;
  /** An ordinary package of four 30-minute lessons, what another student books. */
  readonly packageId: string;
}

async function teacher(): Promise<Teacher> {
  const teacherId = await person('male');
  await database.teacherProfile.create({
    data: {
      chosenTracks: ['recitation', 'ijazah_track'],
      userId: teacherId,
      bio: 'Probe',
      qualificationSummary: 'Probe',
      verificationStatus: 'approved',
      applicationStatus: 'approved',
      payoutVerifiedAt: new Date('2026-10-01T00:00:00Z'),
    },
  });
  const { id: subjectId } = await database.subject.create({
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  const { id: programmeId } = await database.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      track: 'ijazah_track',
      isProgramme: true,
      price30UsdCents: 400n,
      price45UsdCents: 500n,
      price60UsdCents: 600n,
      isActive: true,
    },
    select: { id: true },
  });
  const { id: packageId } = await database.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      sessionCount: 4,
      sessionDurationMinutes: 30,
      pricePiasters: 40_000n,
      isActive: true,
    },
    select: { id: true },
  });
  return { teacherId, subjectId, programmeId, packageId };
}

async function slotAt(on: Teacher, dayOfWeek: number, hhmm: string, durationMinutes = 30) {
  const { id } = await database.availabilitySlot.create({
    data: {
      teacherUserId: on.teacherId,
      dayOfWeek,
      startTimeLocal: timeColumnOf(`${hhmm}:00`),
      durationMinutes,
      timezone: CAIRO,
      isActive: true,
    },
    select: { id: true },
  });
  return id;
}

/** A student's programme on `slotIds`, its 30-minute assessment held today, awaiting its offer. */
async function awaiting(
  on: Teacher,
  slots: readonly (readonly [slotId: string, dayOfWeek: number])[],
  student?: string,
) {
  const studentId = student ?? (await person('male'));
  const [first] = slots;
  if (first === undefined) throw new Error('no weekly time given');
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: on.teacherId,
      packageId: on.programmeId,
      slotId: first[0],
      snapshotPricePiasters: 50_000n,
      snapshotSessionCount: 1,
      snapshotDurationMinutes: 30,
      snapshotSubjectId: on.subjectId,
      snapshotSlotTimezone: CAIRO,
      snapshotTrack: 'ijazah_track',
      status: 'confirmed',
      confirmedAt: new Date('2026-11-01T07:01:00Z'),
      purchasedAt: new Date('2026-11-01T07:00:00Z'),
      quotedFirstSessionLocalDate: new Date('2026-11-05T00:00:00Z'),
    },
    select: { id: true },
  });
  await database.enrollmentSlot.createMany({
    data: slots.map(([slotId, dayOfWeek], index) => ({
      enrollmentId,
      slotId,
      dayOfWeek,
      position: index + 1,
    })),
  });
  await database.programme.create({
    data: {
      enrollmentId,
      state: 'awaiting_offer',
      track: 'ijazah_track',
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: 25,
    },
  });
  heldHoursAgo = (heldHoursAgo % HELD_HOURS) + 1;
  const endsAt = new Date(addHours(new Date(), -heldHoursAgo));
  await database.session.create({
    data: {
      enrollmentId,
      teacherUserId: on.teacherId,
      studentUserId: studentId,
      sequenceNumber: 1,
      scheduledDateLocal: new Date('2026-11-20T00:00:00Z'),
      scheduledStartTimeLocal: timeColumnOf('09:00:00'),
      timezone: CAIRO,
      scheduledStartAt: new Date(addMinutes(endsAt, -30)),
      scheduledEndAt: endsAt,
      status: 'done',
    },
  });
  return { studentId, enrollmentId };
}

/** A student's running programme of 30-minute sessions on one time, its month's four to come. */
async function running(on: Teacher, slotId: string, dayOfWeek: 3) {
  const booked = await awaiting(on, [[slotId, dayOfWeek]]);
  await database.programme.update({
    where: { enrollmentId: booked.enrollmentId },
    data: {
      state: 'active',
      offeredAt: new Date(addHours(new Date(), -HELD_HOURS)),
      monthCount: 2,
      monthsPaid: 1,
    },
  });
  const weeks = resolveOccurrences(
    { dayOfWeek, startTimeLocal: '17:00:00', durationMinutes: 30, timezone: CAIRO },
    { fromLocalDate: localDateIn(new Date(addDays(new Date(), 2)), CAIRO), count: 4 },
  );
  await database.session.createMany({
    data: weeks.map(({ requestedLocalDate, startsAt, endsAt }, index) => ({
      enrollmentId: booked.enrollmentId,
      teacherUserId: on.teacherId,
      studentUserId: booked.studentId,
      sequenceNumber: index + 2,
      programmeMonth: 1,
      scheduledDateLocal: dateColumnOf(requestedLocalDate),
      scheduledStartTimeLocal: timeColumnOf('17:00:00'),
      timezone: CAIRO,
      scheduledStartAt: new Date(startsAt),
      scheduledEndAt: new Date(endsAt),
      status: 'scheduled' as const,
    })),
  });
  return booked;
}

const timeRequests = () =>
  createTimeRequests({
    transactions: { run: (work) => database.$transaction((tx) => work(tx as Transaction)) },
    idempotency: new IdempotencyService<Transaction>({
      store: new IdempotencyRepository(database),
      settings,
    }),
    settings,
    log,
    clock: async () => new Date(),
  });

function offerOf(enrollmentId: string, durationMinutes: 30 | 45 | 60 = 60) {
  return {
    enrollmentId,
    assessmentNotes: 'يحفظ جزء عم',
    durationMinutes,
    sessionCount: 40,
    idempotencyKey: key(),
  };
}

const offer = (on: Teacher, input: Parameters<ProgrammeServices['offer']>[1]) =>
  services.offer(on.teacherId, input, noSignal);

/** The refusal's details as one text, or `answered`. */
async function causeOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
    return 'answered';
  } catch (error: unknown) {
    const { code, details } = error as {
      code?: string;
      details?: readonly { path: string; code: string }[];
    };
    if (code === undefined) throw error;
    return [code, ...(details ?? []).map(({ path, code: value }) => `${path}=${value}`)].join(' ');
  }
}

async function rowsOf(enrollmentId: string) {
  return {
    programme: await database.programme.findUniqueOrThrow({ where: { enrollmentId } }),
    enrollment: await database.enrollment.findUniqueOrThrow({ where: { id: enrollmentId } }),
    times: await database.enrollmentSlot.findMany({
      where: { enrollmentId },
      orderBy: { position: 'asc' },
    }),
  };
}

/** Of `slotIds`, those another student's booking finds taken. */
async function taken(slotIds: readonly string[]): Promise<string[]> {
  const occupancy = await database.$transaction((tx) =>
    bookingSlotsStore.occupancyOf(tx as Transaction, slotIds, {
      bufferWeeks: async () => 0,
      windowDays: async () => 14,
    }),
  );
  return slotIds.filter((slotId) => occupancy.get(slotId)?.kind === 'taken');
}

/** Another student's hold of `slotId` on the ordinary package. */
async function book(on: Teacher, slotId: string): Promise<string> {
  const studentId = await person('male');
  return causeOf(
    database.$transaction((tx) =>
      placeHold(
        tx as Transaction,
        { userId: studentId, gender: 'male' as RequesterGender },
        { packageId: on.packageId, slotIds: [slotId] },
        {
          terms: {
            now: new Date(),
            ttlMinutes: 10,
            graceMinutes: 5,
            leadHours: 24,
            bufferWeeks: async () => 0,
            windowDays: async () => 14,
          },
          orders: orderStandingsOf,
          notices: NO_PUSH,
        },
      ),
    ),
  );
}

const makeupTimes = () =>
  createCatalogServices({
    database,
    use: createCatalogUse({ settings }),
    idempotency: {
      run: (_request, effect) => database.$transaction((tx) => effect(tx as Transaction)),
    },
    settings,
    makeupTimeBookings: { nextBookedOf: makeupTimeBookingsOf },
  }).makeupTimes;

const SILENT = { info: () => undefined } as never;

const createMakeupTime = (on: Teacher, dayOfWeek: number, startTimeLocal: string) =>
  causeOf(
    makeupTimes().create(
      on.teacherId,
      { dayOfWeek, startTimeLocal, durationMinutes: 30, idempotencyKey: key() },
      SILENT,
    ),
  );

const linesOf = (enrollmentId: string) =>
  lines.filter((line) => line.enrollmentId === enrollmentId);

describe('programme.offer stretches a held weekly time (006:T048, FR-799)', () => {
  it('stretches two free 30-minute times to an hour, priced for it, the minutes after each held', async () => {
    const on = await teacher();
    const [sunday, sundayAfter] = [await slotAt(on, 0, '17:00'), await slotAt(on, 0, '17:30')];
    const [tuesday, tuesdayAfter] = [await slotAt(on, 2, '20:00'), await slotAt(on, 2, '20:30')];
    const later = await slotAt(on, 0, '18:00');
    const { studentId, enrollmentId } = await awaiting(on, [
      [sunday, 0],
      [tuesday, 2],
    ]);
    expect(await taken([sundayAfter, tuesdayAfter])).toEqual([]);
    await expect(offer(on, offerOf(enrollmentId))).resolves.toStrictEqual({
      // 40 lessons at the hour's 300 EGP: 12,000 EGP.
      total_piasters: 1_200_000,
      sessionPrice_piasters: 30_000,
      monthCount: 5,
    });
    expect(await taken([sunday, sundayAfter, later, tuesday, tuesdayAfter])).toEqual([
      sunday,
      sundayAfter,
      tuesday,
      tuesdayAfter,
    ]);
    expect((await rowsOf(enrollmentId)).enrollment.snapshotDurationMinutes).toBe(60);
    expect(await book(on, sundayAfter)).toBe(`SLOT_TAKEN slotId=${sundayAfter}`);
    const pay = await database.$transaction((tx) =>
      checkedProgrammePay(
        tx as Transaction,
        { studentUserId: studentId, enrollmentId, plan: 'in_full' },
        { orders: checkoutOrdersAmong, log: { info: () => undefined } },
      ),
    );
    expect(Number(pay.total_piasters)).toBe(1_200_000);
  });

  it('refuses a time another student’s booking follows, naming it, nothing written; the swap of it sends', async () => {
    const on = await teacher();
    const [sunday, sundayAfter] = [await slotAt(on, 0, '17:00'), await slotAt(on, 0, '17:30')];
    const [tuesday, tuesdayAfter] = [await slotAt(on, 2, '20:00'), await slotAt(on, 2, '20:30')];
    const [monday, mondayAfter] = [await slotAt(on, 1, '20:00'), await slotAt(on, 1, '20:30')];
    await awaiting(on, [[tuesdayAfter, 2]]);
    const { enrollmentId } = await awaiting(on, [
      [sunday, 0],
      [tuesday, 2],
    ]);
    const before = await rowsOf(enrollmentId);
    expect(await causeOf(offer(on, offerOf(enrollmentId)))).toBe(
      `CONFLICT cause=time_cannot_stretch slotId=${tuesday}`,
    );
    expect(await rowsOf(enrollmentId)).toEqual(before);
    expect(linesOf(enrollmentId)).toEqual([
      {
        teacherUserId: on.teacherId,
        enrollmentId,
        slotId: tuesday,
        reason: 'time_cannot_stretch',
      },
    ]);
    expect(await taken([sundayAfter])).toEqual([]);

    expect(
      await causeOf(
        offer(on, {
          ...offerOf(enrollmentId),
          swappedTimes: [{ fromSlotId: tuesday, toSlotId: monday }],
        }),
      ),
    ).toBe('answered');
    expect(await taken([sunday, sundayAfter, tuesday, monday, mondayAfter])).toEqual([
      sunday,
      sundayAfter,
      monday,
      mondayAfter,
    ]);
  });

  it('refuses a time a make-up time follows, and a swap to one that cannot stretch', async () => {
    const on = await teacher();
    const sunday = await slotAt(on, 0, '17:00');
    const monday = await slotAt(on, 1, '17:00');
    await database.makeupTime.createMany({
      data: [0, 1].map((dayOfWeek) => ({
        teacherUserId: on.teacherId,
        dayOfWeek,
        startTimeLocal: timeColumnOf('17:30:00'),
        durationMinutes: 30,
        timezone: CAIRO,
      })),
    });
    const { enrollmentId } = await awaiting(on, [[sunday, 0]]);
    expect(await causeOf(offer(on, offerOf(enrollmentId)))).toBe(
      `CONFLICT cause=time_cannot_stretch slotId=${sunday}`,
    );
    expect(
      await causeOf(
        offer(on, {
          ...offerOf(enrollmentId),
          swappedTimes: [{ fromSlotId: sunday, toSlotId: monday }],
        }),
      ),
    ).toBe(`CONFLICT cause=time_cannot_stretch slotId=${monday}`);
    // The time's own length is still the offer's to send.
    expect(await causeOf(offer(on, offerOf(enrollmentId, 30)))).toBe('answered');
  });

  it('the switch off refuses a longer lesson as before, and keeps what was stretched', async () => {
    const on = await teacher();
    const [sunday, sundayAfter] = [await slotAt(on, 0, '17:00'), await slotAt(on, 0, '17:30')];
    const [tuesday, tuesdayAfter] = [await slotAt(on, 2, '20:00'), await slotAt(on, 2, '20:30')];
    const sent = await awaiting(on, [[sunday, 0]]);
    expect(await causeOf(offer(on, offerOf(sent.enrollmentId)))).toBe('answered');
    const { enrollmentId } = await awaiting(on, [[tuesday, 2]]);
    const before = await rowsOf(enrollmentId);
    stretchSwitch = 0;
    try {
      expect(await causeOf(offer(on, offerOf(enrollmentId)))).toBe(
        'CONFLICT cause=length_exceeds_slot',
      );
      expect(await rowsOf(enrollmentId)).toEqual(before);
      expect(linesOf(enrollmentId)).toEqual([
        { teacherUserId: on.teacherId, enrollmentId, reason: 'length_exceeds_slot' },
      ]);
      expect(await taken([sundayAfter, tuesdayAfter])).toEqual([sundayAfter]);
    } finally {
      stretchSwitch = 1;
    }
  });

  it('a make-up time inside the added minutes is refused SLOT_OVERLAP; one after them is kept', async () => {
    const on = await teacher();
    const sunday = await slotAt(on, 0, '17:00');
    const { enrollmentId } = await awaiting(on, [[sunday, 0]]);
    expect(await causeOf(offer(on, offerOf(enrollmentId)))).toBe('answered');
    expect(await createMakeupTime(on, 0, '17:30')).toBe('SLOT_OVERLAP');
    expect(await createMakeupTime(on, 0, '18:00')).toBe('answered');
  });
});

// Each race is run both ways round: the first call started is given time to take the account's row,
// and the second waits on it. Whoever loses has written nothing.
describe('the stretch racing what else wants its minutes (006:T048, T005’s rule 2)', () => {
  const HEAD_START_MS = 15;

  async function race(first: () => Promise<string>, second: () => Promise<string>) {
    const one = first();
    await new Promise((resolve) => setTimeout(resolve, HEAD_START_MS));
    return Promise.all([one, second()]);
  }

  describe.each(['the offer', 'the other'])('%s first', (who) => {
    const run = async (stretch: () => Promise<string>, other: () => Promise<string>) => {
      const [one, two] = await (who === 'the offer' ? race(stretch, other) : race(other, stretch));
      return who === 'the offer' ? [one, two] : [two, one];
    };

    it('a booking of the time after it: one of them has it', async () => {
      const on = await teacher();
      const [sunday, after] = [await slotAt(on, 0, '17:00'), await slotAt(on, 0, '17:30')];
      const { enrollmentId } = await awaiting(on, [[sunday, 0]]);
      const [stretched, booked] = await run(
        () => causeOf(offer(on, offerOf(enrollmentId))),
        () => book(on, after),
      );
      const holds = await database.slotHold.count({ where: { slotId: after, releasedAt: null } });
      const { programme } = await rowsOf(enrollmentId);
      if (stretched === 'answered') {
        expect(booked).toBe(`SLOT_TAKEN slotId=${after}`);
        expect([holds, programme.state]).toEqual([0, 'offered']);
      } else {
        expect(stretched).toBe(`CONFLICT cause=time_cannot_stretch slotId=${sunday}`);
        expect(booked).toBe('answered');
        expect([holds, programme.state]).toEqual([1, 'awaiting_offer']);
      }
    });

    it('a make-up time created there: one of them has it', async () => {
      const on = await teacher();
      const sunday = await slotAt(on, 0, '17:00');
      const { enrollmentId } = await awaiting(on, [[sunday, 0]]);
      const [stretched, created] = await run(
        () => causeOf(offer(on, offerOf(enrollmentId))),
        () => createMakeupTime(on, 0, '17:30'),
      );
      const kept = await database.makeupTime.count({ where: { teacherUserId: on.teacherId } });
      const { programme } = await rowsOf(enrollmentId);
      expect([
        ['answered', 'SLOT_OVERLAP', 0, 'offered'],
        [`CONFLICT cause=time_cannot_stretch slotId=${sunday}`, 'answered', 1, 'awaiting_offer'],
      ]).toContainEqual([stretched, created, kept, programme.state]);
    });

    it('another student’s offer swapping to it: one of them has it', async () => {
      const on = await teacher();
      const [sunday, after] = [await slotAt(on, 0, '17:00'), await slotAt(on, 0, '17:30')];
      const wednesday = await slotAt(on, 3, '17:00');
      const mine = await awaiting(on, [[sunday, 0]]);
      const theirs = await awaiting(on, [[wednesday, 3]]);
      const [stretched, swapped] = await run(
        () => causeOf(offer(on, offerOf(mine.enrollmentId))),
        () =>
          causeOf(
            offer(on, {
              ...offerOf(theirs.enrollmentId, 30),
              swappedTimes: [{ fromSlotId: wednesday, toSlotId: after }],
            }),
          ),
      );
      const states = [
        (await rowsOf(mine.enrollmentId)).programme.state,
        (await rowsOf(theirs.enrollmentId)).programme.state,
      ];
      expect([
        ['answered', `SLOT_TAKEN slotId=${after}`, 'offered', 'awaiting_offer'],
        [
          `CONFLICT cause=time_cannot_stretch slotId=${sunday}`,
          'answered',
          'awaiting_offer',
          'offered',
        ],
      ]).toContainEqual([stretched, swapped, ...states]);
      expect(await taken([after])).toEqual([after]);
    });

    it('another student’s request to move to it: one of them has it', async () => {
      const on = await teacher();
      const [sunday, after] = [await slotAt(on, 0, '17:00'), await slotAt(on, 0, '17:30')];
      const wednesday = await slotAt(on, 3, '17:00');
      const mine = await awaiting(on, [[sunday, 0]]);
      const theirs = await running(on, wednesday, 3);
      const [stretched, asked] = await run(
        () => causeOf(offer(on, offerOf(mine.enrollmentId))),
        () =>
          causeOf(
            timeRequests().send(
              theirs.studentId,
              {
                enrollmentId: theirs.enrollmentId,
                replacedSlotId: wednesday,
                proposedSlotId: after,
                idempotencyKey: key(),
              },
              noSignal,
            ),
          ),
      );
      const open = await database.enrollmentTimeRequest.count({
        where: { enrollmentId: theirs.enrollmentId },
      });
      const { programme } = await rowsOf(mine.enrollmentId);
      expect([
        ['answered', `SLOT_TAKEN slotId=${after}`, 0, 'offered'],
        [`CONFLICT cause=time_cannot_stretch slotId=${sunday}`, 'answered', 1, 'awaiting_offer'],
      ]).toContainEqual([stretched, asked, open, programme.state]);
    });

    it('another teacher’s offer taking the same student’s minutes: one of them has them', async () => {
      const [on, another] = [await teacher(), await teacher()];
      const sunday = await slotAt(on, 0, '17:00');
      const [wednesday, theirSunday] = [
        await slotAt(another, 3, '17:00'),
        await slotAt(another, 0, '17:30'),
      ];
      const mine = await awaiting(on, [[sunday, 0]]);
      const theirs = await awaiting(another, [[wednesday, 3]], mine.studentId);
      const [stretched, swapped] = await run(
        () => causeOf(offer(on, offerOf(mine.enrollmentId))),
        () =>
          causeOf(
            offer(another, {
              ...offerOf(theirs.enrollmentId, 30),
              swappedTimes: [{ fromSlotId: wednesday, toSlotId: theirSunday }],
            }),
          ),
      );
      const states = [
        (await rowsOf(mine.enrollmentId)).programme.state,
        (await rowsOf(theirs.enrollmentId)).programme.state,
      ];
      expect([
        ['answered', `SLOT_TAKEN slotId=${theirSunday}`, 'offered', 'awaiting_offer'],
        [
          `CONFLICT cause=time_cannot_stretch slotId=${sunday}`,
          'answered',
          'awaiting_offer',
          'offered',
        ],
      ]).toContainEqual([stretched, swapped, ...states]);
    });
  });
});
