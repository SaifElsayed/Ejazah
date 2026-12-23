// 006:T047 with 006:T048 (R4 lane B; SRS DEC-133, DEC-139; FR-BOOK-10 as amended 2026-12-12; FR-799,
// FR-802): a released recitation month that is still `confirmed` (a make-up left) holds no weekly
// time, and the minutes its offer stretched a time by go with it. One month of 60-minute lessons on
// two 30-minute times, read before and after `renewals.releaseEndedMonth` through every reader of the
// occupancy, each as its caller binds it:
//
//   - the hold (`placeHold`), the booking sheet (`bookingSlotsOf`), discovery (`nearestFreeSlots`);
//   - the offer form of another student (`programme.get`): the free times to swap to, and what his own
//     time can stretch to;
//   - the teacher's edit of a time and his new time over the added minutes (catalog's slots);
//   - the same for an open time request of the month, sent after its release: neither the time it
//     proposes nor the minutes its lessons would add are held.
//
// The whole world is one transaction rolled back; a call that writes runs in a savepoint undone.
// Red first against the code before 006:T047's second part, which read `confirmed` alone.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  bookingSlotsOf,
  bookingSlotsStore,
  createBookingServices,
  createCatalogUse,
  createRenewals,
  nearestFreeSlots,
  placeHold,
} from '../../apps/api/src/modules/booking/index.js';
import { createCatalogServices } from '../../apps/api/src/modules/catalog/index.js';
import {
  orderStandingsOf,
  programmeOfferAmountsOf,
} from '../../apps/api/src/modules/payments/index.js';
import { makeupTimeBookingsOf } from '../../apps/api/src/modules/sessions/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import {
  addDays,
  addHours,
  addMinutes,
  dateColumnOf,
  localDateIn,
  resolveOccurrences,
  timeColumnOf,
} from '../../packages/time/src/index.js';
import { bindStandInEgpView } from './pricing.fixtures.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindStandInEgpView();

const CAIRO = 'Africa/Cairo';
const MALE = 'male' as RequesterGender;
const SILENT = createLogger({ level: 'fatal' });
const [SUNDAY, MONDAY, TUESDAY, FRIDAY] = [0, 1, 2, 5] as const;

const VALUES: Record<string, unknown> = {
  programme_enabled: 1,
  programme_assessment_price: 50,
  programme_renew_early_days: 3,
  programme_stop_request_days: 7,
  programme_pay_reminder_hours: 24,
  programme_offer_hours: 24,
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 7,
  assessment_not_held_answer_hours: 24,
  offer_stretch_enabled: 1,
  first_session_lead_hours: 12,
  slot_release_buffer_weeks: 0,
  renewal_late_open_days: 7,
  renewal_pay_days: 5,
  makeup_times_minimum: 2,
  enrollment_restore_window_days: 14,
  ban_restore_window_days: 14,
};
const settings: SettingsReader = {
  read: async (key, schema) => {
    if (!(key in VALUES)) throw new Error(`released-month spec: no value for ${key}`);
    return schema.parse(VALUES[key]);
  },
};

let database: Database;

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 2,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  await closeDatabase(database);
});

class RolledBack extends Error {}

async function inRollback(probe: (tx: Transaction) => Promise<void>): Promise<void> {
  await database
    .$transaction(
      async (tx: Transaction) => {
        await probe(tx);
        throw new RolledBack();
      },
      { timeout: 30_000 },
    )
    .catch((error: unknown) => {
      if (!(error instanceof RolledBack)) throw error;
    });
}

/** The process's client whose every transaction is `tx`. */
const databaseOn = (tx: Transaction): Database =>
  new Proxy(database, {
    get: (target, member) =>
      member === '$transaction'
        ? (work: (inner: Transaction) => Promise<unknown>) => work(tx)
        : Reflect.get(target, member),
  }) as Database;

/** `work`'s answer or its refusal's code, whatever it wrote undone. */
async function undone(tx: Transaction, work: () => Promise<unknown>): Promise<string> {
  await tx.$executeRaw`SAVEPOINT probe`;
  try {
    await work();
    return 'answered';
  } catch (error: unknown) {
    const { code } = error as { code?: string };
    if (code === undefined) throw error;
    return code;
  } finally {
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT probe`;
  }
}

async function person(tx: Transaction): Promise<string> {
  const { id } = await tx.user.create({
    data: {
      email: `released-month-${randomUUID()}@example.invalid`,
      gender: 'male',
      dateOfBirth: new Date('1990-01-01T00:00:00Z'),
      displayName: 'Probe person',
      preferredLanguage: 'ar',
      timezone: CAIRO,
      accountStatus: 'active',
    },
    select: { id: true },
  });
  return id;
}

interface World {
  readonly teacherId: string;
  readonly programmeId: string;
  /** An ordinary package of four 30-minute lessons, what another student books. */
  readonly packageId: string;
  readonly subjectId: string;
}

async function worldOn(tx: Transaction): Promise<World> {
  const teacherId = await person(tx);
  await tx.teacherProfile.create({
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
  const { id: subjectId } = await tx.subject.create({
    data: { nameAr: 'تسميع', nameEn: 'Recitation', isActive: true },
    select: { id: true },
  });
  const { id: programmeId } = await tx.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      track: 'recitation',
      isProgramme: true,
      price30UsdCents: 400n,
      price45UsdCents: 500n,
      price60UsdCents: 600n,
      isActive: true,
    },
    select: { id: true },
  });
  const { id: packageId } = await tx.package.create({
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
  // A new weekly time needs two kept make-up times (003:T129).
  await tx.makeupTime.createMany({
    data: ['05:00:00', '06:00:00'].map((start) => ({
      teacherUserId: teacherId,
      dayOfWeek: FRIDAY,
      startTimeLocal: timeColumnOf(start),
      durationMinutes: 30,
      timezone: CAIRO,
    })),
  });
  return { teacherId, programmeId, packageId, subjectId };
}

async function slotAt(tx: Transaction, on: World, dayOfWeek: number, hhmm: string) {
  const { id } = await tx.availabilitySlot.create({
    data: {
      teacherUserId: on.teacherId,
      dayOfWeek,
      startTimeLocal: timeColumnOf(`${hhmm}:00`),
      durationMinutes: 30,
      timezone: CAIRO,
      isActive: true,
    },
    select: { id: true },
  });
  return id;
}

/** A confirmed recitation programme of `minutes` on `times`, in `state`; its student and id. */
async function programmeOn(
  tx: Transaction,
  on: World,
  times: readonly (readonly [slotId: string, dayOfWeek: number])[],
  { minutes, state }: { readonly minutes: 30 | 60; readonly state: 'active' | 'awaiting_offer' },
) {
  const studentId = await person(tx);
  const { id: enrollmentId } = await tx.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: on.teacherId,
      packageId: on.programmeId,
      slotId: times[0]![0],
      snapshotPricePiasters: 120_000n,
      snapshotSessionCount: 9,
      snapshotDurationMinutes: minutes,
      snapshotSubjectId: on.subjectId,
      snapshotSlotTimezone: CAIRO,
      snapshotTrack: 'recitation',
      status: 'confirmed',
      confirmedAt: new Date('2026-08-01T07:01:00Z'),
      purchasedAt: new Date('2026-08-01T07:00:00Z'),
      quotedFirstSessionLocalDate: new Date('2026-08-06T00:00:00Z'),
    },
    select: { id: true },
  });
  await tx.enrollmentSlot.createMany({
    data: times.map(([slotId, dayOfWeek], index) => ({
      enrollmentId,
      slotId,
      dayOfWeek,
      position: index + 1,
    })),
  });
  await tx.programme.create({
    data: {
      enrollmentId,
      track: 'recitation',
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: null,
      renewalEnabled: false,
      state,
      ...(state === 'active'
        ? {
            assessmentNotes: 'يحفظ جزء عم',
            offeredAt: new Date('2026-08-02T07:00:00Z'),
            payByAt: new Date('2026-08-05T07:00:00Z'),
            paymentPlan: 'in_full',
          }
        : {}),
    },
  });
  return { studentId, enrollmentId };
}

async function sessionOf(
  tx: Transaction,
  on: World,
  { studentId, enrollmentId }: { readonly studentId: string; readonly enrollmentId: string },
  startsAt: Date,
  over: {
    readonly sequenceNumber: number;
    readonly programmeMonth: number | null;
    readonly status: 'done' | 'scheduled';
    readonly makeupForSessionId?: string;
  },
): Promise<string> {
  const { id } = await tx.session.create({
    data: {
      enrollmentId,
      teacherUserId: on.teacherId,
      studentUserId: studentId,
      ...over,
      scheduledDateLocal: dateColumnOf(localDateIn(startsAt, CAIRO)),
      scheduledStartTimeLocal: timeColumnOf('10:00:00'),
      timezone: CAIRO,
      scheduledStartAt: startsAt,
      scheduledEndAt: new Date(addMinutes(startsAt, 30)),
    },
    select: { id: true },
  });
  return id;
}

/** Every reader's answer on `slotIds`, in their order (this file's head). */
async function readersOf(tx: Transaction, on: World, slotIds: readonly string[], asking: string) {
  const now = new Date();
  const windowDays = async () => 14;
  const bufferWeeks = async () => 0;
  const clock = { now, leadHours: 12, bufferWeeks, windowDays };
  const held: string[] = [];
  for (const slotId of slotIds) {
    held.push(
      await undone(tx, async () =>
        placeHold(
          tx,
          { userId: await person(tx), gender: MALE },
          { packageId: on.packageId, slotIds: [slotId] },
          {
            terms: { ...clock, ttlMinutes: 10, graceMinutes: 5 },
            orders: orderStandingsOf,
            notices: { record: async () => undefined },
          },
        ),
      ),
    );
  }
  const sheet = await bookingSlotsOf(
    tx,
    bookingSlotsStore,
    { userId: await person(tx), gender: MALE },
    { packageId: on.packageId },
    clock,
  );
  const discovery = await nearestFreeSlots(tx, MALE, [on.teacherId], clock);
  const offerTerms = await offerFormOf(tx, on, asking);
  const slots = createCatalogServices({
    database: databaseOn(tx),
    use: createCatalogUse({ settings }),
    idempotency: { run: (_request, effect) => effect(tx) },
    settings,
    makeupTimeBookings: { nextBookedOf: makeupTimeBookingsOf },
  }).slots;
  const edited: string[] = [];
  for (const slotId of slotIds) {
    edited.push(
      await undone(tx, () =>
        slots.update(on.teacherId, { slotId, startTimeLocal: '08:00' }, SILENT),
      ),
    );
  }
  return {
    held,
    sheet: slotIds.map((slotId) => sheet.slots.some((slot) => slot.slotId === slotId)),
    discovery: discovery.has(on.teacherId),
    free: slotIds.map((slotId) =>
      (offerTerms?.freeTimes ?? []).some((time) => time.slotId === slotId),
    ),
    // His own time, just before the month's first: whether each longer length holds.
    stretches: (offerTerms?.times ?? []).flatMap(({ stretches = [] }) =>
      stretches.map(({ free }) => free),
    ),
    edited,
    created: await undone(tx, () =>
      slots.create(
        on.teacherId,
        {
          dayOfWeek: MONDAY,
          startTimeLocal: '17:30',
          durationMinutes: 30,
          idempotencyKey: `released-month-${randomUUID()}`,
        },
        SILENT,
      ),
    ),
  };
}

/** A hold of `slotId` by `userId` on the teacher's ordinary package, undone after. */
const holdBy = (tx: Transaction, on: World, userId: string, slotId: string) =>
  undone(tx, () =>
    placeHold(
      tx,
      { userId, gender: MALE },
      { packageId: on.packageId, slotIds: [slotId] },
      {
        terms: {
          now: new Date(),
          leadHours: 12,
          bufferWeeks: async () => 0,
          windowDays: async () => 14,
          ttlMinutes: 10,
          graceMinutes: 5,
        },
        orders: orderStandingsOf,
        notices: { record: async () => undefined },
      },
    ),
  );

/** Neither time is another's to take. */
const HELD = {
  held: ['SLOT_TAKEN', 'SLOT_TAKEN', 'SLOT_TAKEN'],
  sheet: [false, false, false],
  discovery: false,
  free: [false, false, false],
  stretches: [false, false],
  edited: ['SLOT_IN_USE', 'SLOT_IN_USE', 'SLOT_IN_USE'],
  created: 'SLOT_OVERLAP',
};
const FREE = {
  held: ['answered', 'answered', 'answered'],
  sheet: [true, true, true],
  discovery: true,
  free: [true, true, true],
  stretches: [true, true],
  edited: ['answered', 'answered', 'answered'],
  created: 'answered',
};

/**
 * The month: 60-minute lessons on Sunday and Monday 17:00, times of 30 minutes, its last regular
 * session more than 7 days ago and a make-up on a Friday to come. Beside it Sunday 17:30, inside
 * its added minutes; and another student awaiting his offer on Sunday 16:30.
 */
async function stretchedMonth(tx: Transaction) {
  const on = await worldOn(tx);
  const sunday = await slotAt(tx, on, SUNDAY, '17:00');
  const beside = await slotAt(tx, on, SUNDAY, '17:30');
  const monday = await slotAt(tx, on, MONDAY, '17:00');
  const month = await programmeOn(
    tx,
    on,
    [
      [sunday, SUNDAY],
      [monday, MONDAY],
    ],
    { minutes: 60, state: 'active' },
  );
  const last = await sessionOf(tx, on, month, new Date(addDays(new Date(), -8)), {
    sequenceNumber: 9,
    programmeMonth: 1,
    status: 'done',
  });
  const [friday] = resolveOccurrences(
    { dayOfWeek: FRIDAY, startTimeLocal: '10:00:00', durationMinutes: 60, timezone: CAIRO },
    { fromLocalDate: localDateIn(new Date(addDays(new Date(), 2)), CAIRO), count: 1 },
  );
  await sessionOf(tx, on, month, new Date(friday!.startsAt), {
    sequenceNumber: 10,
    programmeMonth: 1,
    status: 'scheduled',
    makeupForSessionId: last,
  });
  const asking = await programmeOn(tx, on, [[await slotAt(tx, on, SUNDAY, '16:30'), SUNDAY]], {
    minutes: 30,
    state: 'awaiting_offer',
  });
  await sessionOf(tx, on, asking, new Date(addHours(new Date(), -2)), {
    sequenceNumber: 1,
    programmeMonth: null,
    status: 'done',
  });
  return { on, month, asking, slotIds: [sunday, beside, monday] };
}

/** `programme.get` as the teacher reads it for `enrollmentId`'s offer. */
const offerFormOf = async (tx: Transaction, on: World, enrollmentId: string) =>
  (
    await createBookingServices({
      database: databaseOn(tx),
      settings,
      ijazahRequests: { of: async () => new Map(), awaitingName: async () => null },
      log: { info: () => undefined },
      programmeAmounts: programmeOfferAmountsOf,
      programmeReads: {
        payee: { unverifiedInLiveMode: async () => false },
        monthOrders: async () => new Map(),
        cardOf: async () => null,
        assessmentPaidOf: async () => ({ unprocessed: [] }),
      },
    } as unknown as Parameters<typeof createBookingServices>[0]).programme.get(on.teacherId, {
      enrollmentId,
    })
  ).offerTerms;

const release = (tx: Transaction, enrollmentId: string) =>
  createRenewals({ settings }).releaseEndedMonth(tx, enrollmentId);

describe('a released month whose times were stretched, through every reader (006:T047, 006:T048)', () => {
  it('holds its times and their added minutes until the release, and neither after it, its make-up still to come', async () => {
    await inRollback(async (tx) => {
      const { on, month, asking, slotIds } = await stretchedMonth(tx);
      expect(await readersOf(tx, on, slotIds, asking.enrollmentId)).toEqual(HELD);
      expect(await release(tx, month.enrollmentId)).toBe('slot_released');
      const { status } = await tx.enrollment.findUniqueOrThrow({
        where: { id: month.enrollmentId },
        select: { status: true },
      });
      expect(status).toBe('confirmed');
      expect(await readersOf(tx, on, slotIds, asking.enrollmentId)).toEqual(FREE);
    });
  }, 60_000);

  it('holds neither the time its open request proposes nor the minutes after that, sent since the release', async () => {
    await inRollback(async (tx) => {
      const { on, month, slotIds } = await stretchedMonth(tx);
      const proposed = await slotAt(tx, on, TUESDAY, '17:00');
      const beside = await slotAt(tx, on, TUESDAY, '17:30');
      const taken = async () => {
        const occupancy = await bookingSlotsStore.occupancyOf(tx, [proposed, beside], {
          bufferWeeks: async () => 0,
          windowDays: async () => 14,
        });
        return [proposed, beside].map((slotId) => occupancy.get(slotId)?.kind);
      };
      const replaced = await tx.enrollmentSlot.findFirstOrThrow({
        where: { enrollmentId: month.enrollmentId, slotId: slotIds[0]! },
        select: { id: true },
      });
      const ask = () =>
        tx.enrollmentTimeRequest.create({
          data: {
            enrollmentId: month.enrollmentId,
            sentBy: 'student',
            kind: 'swap',
            replacedEnrollmentSlotId: replaced.id,
            proposedSlotId: proposed,
            state: 'open',
            answerDueAt: new Date(addHours(new Date(), 48)),
          },
          select: { id: true },
        });
      const before = await ask();
      expect(await taken()).toEqual(['taken', 'taken']);
      expect(await release(tx, month.enrollmentId)).toBe('slot_released');
      // The release closes the request it finds open.
      const { state } = await tx.enrollmentTimeRequest.findUniqueOrThrow({
        where: { id: before.id },
        select: { state: true },
      });
      expect(state).toBe('refused');
      await ask();
      expect(await taken()).toEqual([undefined, undefined]);
    });
  }, 60_000);

  // The owner's answer 10 (2026-12-15): the release frees the time for the month's own student too.
  it('is no longer the busy time of its own student: he books it again, as any other does', async () => {
    await inRollback(async (tx) => {
      const { on, month, slotIds } = await stretchedMonth(tx);
      const [sunday, beside] = [slotIds[0]!, slotIds[1]!];
      const asked = async () => ({
        time: await holdBy(tx, on, month.studentId, sunday),
        beside: await holdBy(tx, on, month.studentId, beside),
      });
      expect(await asked()).toEqual({ time: 'SLOT_TAKEN', beside: 'SLOT_TAKEN' });
      expect(await release(tx, month.enrollmentId)).toBe('slot_released');
      expect(await asked()).toEqual({ time: 'answered', beside: 'answered' });
    });
  }, 60_000);

  it('names on the offer form the student who booked the time since, not the released month’s', async () => {
    await inRollback(async (tx) => {
      const { on, month, asking, slotIds } = await stretchedMonth(tx);
      const rename = (id: string, displayName: string) =>
        tx.user.update({ where: { id }, data: { displayName } });
      await rename(month.studentId, 'Former student');
      const named = async () =>
        (await offerFormOf(tx, on, asking.enrollmentId))?.times
          ?.flatMap(({ stretches = [] }) => stretches)
          .map(({ blockedBy }) => blockedBy?.studentName);
      expect(await named()).toEqual(['Former student', 'Former student']);
      expect(await release(tx, month.enrollmentId)).toBe('slot_released');
      const studentId = await person(tx);
      await rename(studentId, 'New student');
      await tx.enrollment.create({
        data: {
          studentUserId: studentId,
          teacherUserId: on.teacherId,
          packageId: on.packageId,
          slotId: slotIds[0]!,
          snapshotPricePiasters: 40_000n,
          snapshotSessionCount: 4,
          snapshotDurationMinutes: 30,
          snapshotSubjectId: on.subjectId,
          snapshotSlotTimezone: CAIRO,
          status: 'confirmed',
          confirmedAt: new Date(),
          purchasedAt: new Date(),
          quotedFirstSessionLocalDate: dateColumnOf(localDateIn(new Date(), CAIRO)),
        },
      });
      expect(await named()).toEqual(['New student', 'New student']);
    });
  }, 60_000);
});
