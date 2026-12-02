// 006:T007 of specs/006-programme/tasks.md (FR-705; R-505, R-506; K-5; kernel.md's one order) — the
// offer over the real tables: the programme `offered` with the offer, `pay_by_at` 48 hours later and
// ⌈N ÷ 4⌉ months, and the enrollment's snapshot (N + 1, the length, N × the price for it) on one
// transaction; a replay of its key writes nothing more; a refusal writes nothing; two offers at once
// move the programme once (the second waits on the programme's row and reads `offered`); and a price
// edit holding the teacher's `users` row, the lock every price writer takes, makes the offer wait and
// price at the edited price.
//
// Committed worlds of their own (the offer runs its own keyed transaction), as
// `programme-months.spec.ts`' are. The database's clock decides the deadline and the offer's instant,
// so session 1 ends an hour before the run.
//
// Observed red: every case against T007's stubs (`offerEnrollmentOf` answering null, `writeOffer`
// writing nothing), and the price race under M-A7 (the teacher's lock removed from the offer),
// restored and `cmp`-checked.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  bookingSlotsStore,
  createProgrammeServices,
  type ProgrammeServices,
} from '../../apps/api/src/modules/booking/index';
import { lockAccount } from '../../apps/api/src/modules/identity/index';
import { programmeOfferAmountsOf } from '../../apps/api/src/modules/payments/index';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader';
import { addHours, addMinutes, wholeHoursSince } from '../../packages/time/src/index.js';
import { CAIRO, confirmationWorld, THURSDAY_0900 } from './confirmation-world';

let database: Database;
let services: ProgrammeServices;
const lines: string[] = [];

const HOURS: Record<string, number> = {
  programme_offer_hours: 24,
  programme_pay_rest_hours: 48,
  // 006:T029 (B-FA, Q-s10 (a)): every reader of session 1's outcome reads the answer hours.
  assessment_not_held_answer_hours: 48,
  idempotency_key_ttl_hours: 24,
};
const settings: SettingsReader = { read: async (key, schema) => schema.parse(HOURS[key]) };

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 6,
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
    log: { info: (fields) => lines.push(String(fields.reason)) },
  });
});

afterAll(async () => {
  await closeDatabase(database);
});

const { person } = confirmationWorld(() => database);
const noSignal = { afterCommit: () => undefined };

/**
 * A programme awaiting its offer: a programme package (30 / 45 / 60 minutes at 200 / 250 / 300 EGP)
 * on a 60-minute weekly time, the assessment confirmed, and session 1 settled `status`, ending
 * `endedHoursAgo` hours before the run.
 */
async function awaitingOffer(status: 'done' | 'scheduled' = 'done', endedHoursAgo = 1) {
  const teacherId = await person('male');
  await database.teacherProfile.create({
    data: {
      userId: teacherId,
      bio: 'Probe',
      qualificationSummary: 'Probe',
      verificationStatus: 'approved',
      payoutVerifiedAt: new Date('2026-10-01T00:00:00Z'),
    },
  });
  const { id: subjectId } = await database.subject.create({
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  const { id: packageId } = await database.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      track: 'ijazah_track',
      isProgramme: true,
      price30Piasters: 20_000n,
      price45Piasters: 25_000n,
      price60Piasters: 30_000n,
      isActive: true,
    },
    select: { id: true },
  });
  const { id: slotId } = await database.availabilitySlot.create({
    data: {
      teacherUserId: teacherId,
      dayOfWeek: 4,
      startTimeLocal: THURSDAY_0900,
      durationMinutes: 60,
      timezone: CAIRO,
      isActive: true,
    },
    select: { id: true },
  });
  const studentId = await person('male');
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: teacherId,
      packageId,
      slotId,
      snapshotPricePiasters: 50_000n,
      snapshotSessionCount: 1,
      snapshotDurationMinutes: 30,
      snapshotSubjectId: subjectId,
      snapshotSlotTimezone: CAIRO,
      snapshotTrack: 'ijazah_track',
      status: 'confirmed',
      confirmedAt: new Date('2026-11-01T07:01:00Z'),
      purchasedAt: new Date('2026-11-01T07:00:00Z'),
      quotedFirstSessionLocalDate: new Date('2026-11-05T00:00:00Z'),
    },
    select: { id: true },
  });
  await database.programme.create({
    data: {
      enrollmentId,
      state: 'awaiting_offer',
      // 006:T024 (rule d): the track and the rates every programme carries.
      track: 'ijazah_track',
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: 25,
    },
  });
  const endsAt = new Date(addHours(new Date(), -endedHoursAgo));
  await database.session.create({
    data: {
      enrollmentId,
      teacherUserId: teacherId,
      studentUserId: studentId,
      sequenceNumber: 1,
      scheduledDateLocal: new Date('2026-11-20T00:00:00Z'),
      scheduledStartTimeLocal: THURSDAY_0900,
      timezone: CAIRO,
      scheduledStartAt: new Date(addMinutes(endsAt, -30)),
      scheduledEndAt: endsAt,
      status,
    },
  });
  return { teacherId, studentId, packageId, enrollmentId, slotId };
}

function offerOf(enrollmentId: string, key: string = randomUUID()) {
  return {
    enrollmentId,
    level: 'يحفظ جزء عم',
    readiness: 'جاهز',
    expectedLength: 'عشرة أشهر',
    durationMinutes: 45 as const,
    sessionCount: 40,
    idempotencyKey: key,
  };
}

async function rowsOf(enrollmentId: string) {
  const programme = await database.programme.findUniqueOrThrow({
    where: { enrollmentId },
    select: {
      state: true,
      level: true,
      readiness: true,
      expectedLength: true,
      offeredAt: true,
      payByAt: true,
      monthCount: true,
    },
  });
  const enrollment = await database.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId },
    select: {
      snapshotSessionCount: true,
      snapshotDurationMinutes: true,
      snapshotPricePiasters: true,
    },
  });
  // FU-A1 (a): the offer's `programme_offered` rows, each at its instant.
  const offeredEvents = await database.enrollmentEvent.findMany({
    where: { enrollmentId, kind: 'programme_offered' },
    select: { occurredAt: true },
  });
  return { programme, enrollment, offeredEvents };
}

/** The refusal's cause, or the answer's text when it was not refused. */
async function causeOf(call: Promise<unknown>): Promise<string> {
  try {
    return `answered ${JSON.stringify(await call)}`;
  } catch (error: unknown) {
    const details = (error as { details?: readonly { code: string }[] }).details;
    return details?.[0]?.code ?? String(error);
  }
}

describe('programme.offer over the real tables (006:T007, FR-705, R-506)', () => {
  it('freezes the offer and the snapshot on one transaction, pay_by_at 48 hours after it', async () => {
    const { teacherId, enrollmentId } = await awaitingOffer();
    await expect(services.offer(teacherId, offerOf(enrollmentId), noSignal)).resolves.toStrictEqual(
      {
        total_piasters: 1_000_000,
        sessionPrice_piasters: 25_000,
        monthCount: 10,
      },
    );
    const { programme, enrollment, offeredEvents } = await rowsOf(enrollmentId);
    expect(offeredEvents).toStrictEqual([{ occurredAt: programme.offeredAt }]);
    expect(programme).toMatchObject({
      state: 'offered',
      level: 'يحفظ جزء عم',
      readiness: 'جاهز',
      expectedLength: 'عشرة أشهر',
      monthCount: 10,
    });
    // `packages/time` adds whole hours to the instant to the second, its fraction dropped.
    expect(programme.payByAt).toStrictEqual(new Date(addHours(programme.offeredAt!, 48)));
    expect(wholeHoursSince(programme.offeredAt!, new Date())).toBe(0);
    expect(enrollment).toStrictEqual({
      snapshotSessionCount: 41,
      snapshotDurationMinutes: 45,
      snapshotPricePiasters: 1_000_000n,
    });
  });

  it('answers a replay of its key from the key’s row and writes nothing more', async () => {
    const { teacherId, enrollmentId } = await awaitingOffer();
    const input = offerOf(enrollmentId);
    const first = await services.offer(teacherId, input, noSignal);
    const before = await rowsOf(enrollmentId);
    await expect(services.offer(teacherId, input, noSignal)).resolves.toStrictEqual(first);
    expect(await rowsOf(enrollmentId)).toStrictEqual(before);
  });

  it('writes nothing on a refusal: offer_due_passed, 25 hours after the delivered end', async () => {
    const { teacherId, enrollmentId } = await awaitingOffer('done', 25);
    const before = await rowsOf(enrollmentId);
    expect(await causeOf(services.offer(teacherId, offerOf(enrollmentId), noSignal))).toBe(
      'offer_due_passed',
    );
    expect(await rowsOf(enrollmentId)).toStrictEqual(before);
    expect(before.programme.state).toBe('awaiting_offer');
    expect(before.offeredEvents).toEqual([]);
  });

  it('refuses assessment_not_delivered while session 1 is scheduled', async () => {
    const { teacherId, enrollmentId } = await awaitingOffer('scheduled', -1);
    expect(await causeOf(services.offer(teacherId, offerOf(enrollmentId), noSignal))).toBe(
      'assessment_not_delivered',
    );
  });

  it('moves the programme once for two offers at once; the second reads it offered', async () => {
    const { teacherId, enrollmentId } = await awaitingOffer();
    const causes = await Promise.all([
      causeOf(services.offer(teacherId, offerOf(enrollmentId), noSignal)),
      causeOf(services.offer(teacherId, { ...offerOf(enrollmentId), sessionCount: 20 }, noSignal)),
    ]);
    expect(causes.filter((cause) => cause === 'not_awaiting_offer')).toHaveLength(1);
    const { programme, enrollment, offeredEvents } = await rowsOf(enrollmentId);
    expect(offeredEvents).toHaveLength(1);
    const won = causes.findIndex((cause) => cause.startsWith('answered'));
    expect(programme.monthCount).toBe(won === 0 ? 10 : 5);
    expect(enrollment.snapshotSessionCount).toBe(won === 0 ? 41 : 21);
  });

  it('waits on a price edit holding the teacher’s account, then prices at the edited price', async () => {
    const { teacherId, packageId, enrollmentId } = await awaitingOffer();
    let offered: Promise<string> | undefined;
    await database.$transaction(async (tx) => {
      await lockAccount(tx as Transaction, teacherId);
      await tx.package.update({ where: { id: packageId }, data: { price45Piasters: 30_000n } });
      offered = causeOf(services.offer(teacherId, offerOf(enrollmentId), noSignal));
      // The offer is now waiting on the teacher's `users` row this transaction holds.
      await new Promise((resolve) => setTimeout(resolve, 500));
      const { state } = await tx.programme.findUniqueOrThrow({
        where: { enrollmentId },
        select: { state: true },
      });
      expect(state).toBe('awaiting_offer');
    });
    expect(await offered).toBe(
      `answered ${JSON.stringify({ total_piasters: 1_200_000, sessionPrice_piasters: 30_000, monthCount: 10 })}`,
    );
    expect((await rowsOf(enrollmentId)).enrollment.snapshotPricePiasters).toBe(1_200_000n);
  });
});

// 006:T040 (B-MW lane d; SRS DEC-121, DEC-122; FR-771; the owner's §A 2, «يشيل بس»): the offer keeps
// the enrollment's weekly times or removes some, each removed time freed at once (`replaced_at` at
// the offer's instant, no `held_until_at`), the months ⌈count ÷ 4N⌉ over the kept times; a refusal
// writes nothing; and the removal takes no slot's lock, so a placement holding the removed slot's
// row does not hold the offer back, and its next read finds the time free.
//
// Observed red: the removal and the race under M3 (`#removeTimes` writing nothing), the refusal
// under M4 (`time_not_held`'s check removed), each restored and `cmp`-checked.
describe('programme.offer over the weekly times (006:T040, FR-771)', () => {
  /** The world with three weekly times: Thursday (the booking's), Sunday and Tuesday, 09:00. */
  async function threeTimes() {
    const world = await awaitingOffer();
    const slot = async (dayOfWeek: number) =>
      (
        await database.availabilitySlot.create({
          data: {
            teacherUserId: world.teacherId,
            dayOfWeek,
            startTimeLocal: THURSDAY_0900,
            durationMinutes: 60,
            timezone: CAIRO,
            isActive: true,
          },
          select: { id: true },
        })
      ).id;
    const sundayId = await slot(0);
    const tuesdayId = await slot(2);
    await database.enrollmentSlot.createMany({
      data: [
        { enrollmentId: world.enrollmentId, slotId: world.slotId, dayOfWeek: 4, position: 1 },
        { enrollmentId: world.enrollmentId, slotId: sundayId, dayOfWeek: 0, position: 2 },
        { enrollmentId: world.enrollmentId, slotId: tuesdayId, dayOfWeek: 2, position: 3 },
      ],
    });
    return { ...world, sundayId, tuesdayId };
  }

  const clock = {
    now: new Date(),
    leadHours: 24,
    bufferWeeks: async () => 0,
    windowDays: async () => 14,
  };

  /** Of the three times, those a slot's occupancy reads taken, on `tx`. */
  async function takenOf(
    tx: Transaction,
    world: { slotId: string; sundayId: string; tuesdayId: string },
  ): Promise<string[]> {
    const slots = [world.slotId, world.sundayId, world.tuesdayId];
    const occupancy = await bookingSlotsStore.occupancyOf(tx, slots, clock);
    return slots.filter((slotId) => occupancy.get(slotId)?.kind === 'taken');
  }

  async function timesRows(enrollmentId: string) {
    return database.enrollmentSlot.findMany({
      where: { enrollmentId },
      orderBy: { position: 'asc' },
      select: { slotId: true, replacedAt: true, heldUntilAt: true },
    });
  }

  it('removes the Tuesday time, freed at once; the months over the two kept, ⌈40 ÷ 8⌉ = 5', async () => {
    const world = await threeTimes();
    await expect(
      services.offer(
        world.teacherId,
        { ...offerOf(world.enrollmentId), removedSlotIds: [world.tuesdayId] },
        noSignal,
      ),
    ).resolves.toStrictEqual({
      total_piasters: 1_000_000,
      sessionPrice_piasters: 25_000,
      monthCount: 5,
    });
    const { programme } = await rowsOf(world.enrollmentId);
    expect(programme.monthCount).toBe(5);
    expect(await timesRows(world.enrollmentId)).toStrictEqual([
      { slotId: world.slotId, replacedAt: null, heldUntilAt: null },
      { slotId: world.sundayId, replacedAt: null, heldUntilAt: null },
      { slotId: world.tuesdayId, replacedAt: programme.offeredAt, heldUntilAt: null },
    ]);
    expect(await database.$transaction((tx) => takenOf(tx as Transaction, world))).toStrictEqual([
      world.slotId,
      world.sundayId,
    ]);
    expect(lines).toContain('times_removed');
  });

  it('writes nothing on time_not_held: a slot the enrollment does not hold', async () => {
    const world = await threeTimes();
    const other = await threeTimes();
    const before = [await rowsOf(world.enrollmentId), await timesRows(world.enrollmentId)];
    expect(
      await causeOf(
        services.offer(
          world.teacherId,
          { ...offerOf(world.enrollmentId), removedSlotIds: [other.tuesdayId] },
          noSignal,
        ),
      ),
    ).toBe('time_not_held');
    expect([await rowsOf(world.enrollmentId), await timesRows(world.enrollmentId)]).toStrictEqual(
      before,
    );
  });

  it('takes no slot’s lock: a placement holding the Tuesday row waits on nothing, then reads it free', async () => {
    const world = await threeTimes();
    let offered: string | undefined;
    await database.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "availability_slots" WHERE id = ${world.tuesdayId}::uuid FOR UPDATE`;
      expect(await takenOf(tx as Transaction, world)).toContain(world.tuesdayId);
      offered = await causeOf(
        services.offer(
          world.teacherId,
          { ...offerOf(world.enrollmentId), removedSlotIds: [world.tuesdayId] },
          noSignal,
        ),
      );
      // The offer committed while this transaction still holds the slot's row; the next statement
      // reads the committed removal (READ COMMITTED).
      expect(await takenOf(tx as Transaction, world)).toStrictEqual([world.slotId, world.sundayId]);
    });
    expect(offered).toBe(
      `answered ${JSON.stringify({ total_piasters: 1_000_000, sessionPrice_piasters: 25_000, monthCount: 5 })}`,
    );
  });
});
