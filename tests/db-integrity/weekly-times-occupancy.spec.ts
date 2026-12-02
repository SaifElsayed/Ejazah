// 006:T039 of specs/006-programme (B-MW lane c1; SRS DEC-121; ADR 0028 D1; FR-767, FR-768): a slot's
// occupancy over the real tables reads an enrollment's every weekly time, not only its
// `enrollments.slot_id`. Through booking's public store (`bookingSlotsStore.occupancyOf`, the read
// `booking.slots` and the hold share), each case on one transaction rolled back:
//
//   - an enrollment awaiting payment or confirmed takes every current time of its
//     `enrollment_slots` rows, its second time included;
//   - a replaced time is taken while its `held_until_at` is after the database's clock, free after
//     it, free when it was replaced with nothing held;
//   - a cancelled or soft-deleted enrollment's times are free;
//   - an enrollment with no `enrollment_slots` rows (a renewal's, `renewals.repository.ts`) still
//     takes its `slot_id`;
//   - a make-up-only time (`makeup_times`) is never a slot `booking.slots` offers.
//
// Red first against the code before 006:T039, which read `enrollments.slot_id` alone.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bookingSlotsStore } from '../../apps/api/src/modules/booking/index.js';
import { offeredSlotsOf } from '../../apps/api/src/modules/catalog/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';

const CAIRO = 'Africa/Cairo';
const clock = {
  now: new Date('2026-11-03T08:00:00Z'),
  leadHours: 24,
  bufferWeeks: async () => 0,
  windowDays: async () => 14,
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

/** Thrown to roll a case's transaction back once it has read. */
class RolledBack extends Error {}

/** Runs `probe` on one transaction that is always rolled back; answers what it returned. */
async function inRollback<T>(probe: (tx: Transaction) => Promise<T>): Promise<T> {
  let answer: { value: T } | undefined;
  await database
    .$transaction(async (tx: Transaction) => {
      answer = { value: await probe(tx) };
      throw new RolledBack();
    })
    .catch((error: unknown) => {
      if (!(error instanceof RolledBack)) throw error;
    });
  if (answer === undefined) throw new Error('the probe answered nothing');
  return answer.value;
}

async function person(tx: Transaction): Promise<string> {
  const { id } = await tx.user.create({
    data: {
      email: `weekly-times-${randomUUID()}@example.invalid`,
      gender: 'female',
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
  readonly studentId: string;
  readonly packageId: string;
  readonly subjectId: string;
  /** Sunday, Tuesday and Thursday 09:00 Cairo, 60 minutes. */
  readonly slots: readonly [string, string, string];
}

async function worldOn(tx: Transaction): Promise<World> {
  const teacherId = await person(tx);
  const studentId = await person(tx);
  const { id: subjectId } = await tx.subject.create({
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  const { id: packageId } = await tx.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      sessionCount: 4,
      sessionDurationMinutes: 60,
      pricePiasters: 100_000n,
      isActive: true,
    },
    select: { id: true },
  });
  const slot = async (dayOfWeek: number) =>
    (
      await tx.availabilitySlot.create({
        data: {
          teacherUserId: teacherId,
          dayOfWeek,
          startTimeLocal: new Date('1970-01-01T09:00:00Z'),
          durationMinutes: 60,
          timezone: CAIRO,
          isActive: true,
        },
        select: { id: true },
      })
    ).id;
  return {
    teacherId,
    studentId,
    packageId,
    subjectId,
    slots: [await slot(0), await slot(2), await slot(4)],
  };
}

type Status = 'pending_payment' | 'confirmed' | 'cancelled';

/** An enrollment on the world's first slot in `status`, soft-deleted when `deleted`. */
async function enrollmentOn(
  tx: Transaction,
  world: World,
  status: Status,
  deleted = false,
): Promise<string> {
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO enrollments (student_user_id, teacher_user_id, package_id, slot_id,
      snapshot_price_piasters, snapshot_session_count, snapshot_duration_minutes,
      snapshot_subject_id, snapshot_slot_timezone, status, purchased_at,
      quoted_first_session_local_date, confirmed_at, cancellation_reason, deleted_at, updated_at)
    VALUES (${world.studentId}::uuid, ${world.teacherId}::uuid, ${world.packageId}::uuid,
      ${world.slots[0]}::uuid, 100000, 4, 60, ${world.subjectId}::uuid, ${CAIRO}, ${status}::enrollment_status,
      '2026-10-04T07:00:00Z', '2026-10-11',
      ${status === 'confirmed' ? new Date('2026-10-04T07:05:00Z') : null},
      ${status === 'cancelled' ? 'checkout_abandoned' : null}::cancellation_reason,
      ${deleted ? new Date('2026-10-05T07:00:00Z') : null}, now())
    RETURNING id`;
  if (row === undefined) throw new Error('no enrollment written');
  return row.id;
}

/** The enrollment's weekly times: Sunday (its `slot_id`, position 1), then Tuesday. */
async function twoTimes(tx: Transaction, world: World, enrollmentId: string): Promise<void> {
  await tx.enrollmentSlot.createMany({
    data: [
      { enrollmentId, slotId: world.slots[0], dayOfWeek: 0, position: 1 },
      { enrollmentId, slotId: world.slots[1], dayOfWeek: 2, position: 2 },
    ],
  });
}

async function takenOf(tx: Transaction, world: World): Promise<string[]> {
  const occupancy = await bookingSlotsStore.occupancyOf(tx, [...world.slots], clock);
  return world.slots.filter((slotId) => occupancy.get(slotId)?.kind === 'taken');
}

describe('a slot’s occupancy reads every weekly time of an enrollment (006:T039)', () => {
  for (const status of ['pending_payment', 'confirmed'] as const) {
    it(`an enrollment ${status} takes its second time too`, async () => {
      const taken = await inRollback(async (tx) => {
        const world = await worldOn(tx);
        await twoTimes(tx, world, await enrollmentOn(tx, world, status));
        return { taken: await takenOf(tx, world), world };
      });
      expect(taken.taken).toEqual([taken.world.slots[0], taken.world.slots[1]]);
    });
  }

  it('a replaced time is taken while it is held, free after, free when nothing was held', async () => {
    const answer = await inRollback(async (tx) => {
      const world = await worldOn(tx);
      const enrollmentId = await enrollmentOn(tx, world, 'confirmed');
      const [now] = await tx.$queryRaw<
        { at: Date; dayOn: Date; dayBefore: Date; twoDaysBefore: Date }[]
      >`SELECT clock_timestamp() AS at, clock_timestamp() + interval '1 day' AS "dayOn",
          clock_timestamp() - interval '1 day' AS "dayBefore",
          clock_timestamp() - interval '2 days' AS "twoDaysBefore"`;
      if (now === undefined) throw new Error('no clock');
      await tx.enrollmentSlot.createMany({
        data: [
          { enrollmentId, slotId: world.slots[0], dayOfWeek: 0, position: 1 },
          // Held a day on from the database's clock.
          {
            enrollmentId,
            slotId: world.slots[1],
            dayOfWeek: 2,
            position: 2,
            replacedAt: now.at,
            heldUntilAt: now.dayOn,
          },
          // Held until a day before it.
          {
            enrollmentId,
            slotId: world.slots[2],
            dayOfWeek: 4,
            position: 3,
            replacedAt: now.twoDaysBefore,
            heldUntilAt: now.dayBefore,
          },
        ],
      });
      return { taken: await takenOf(tx, world), world };
    });
    expect(answer.taken).toEqual([answer.world.slots[0], answer.world.slots[1]]);
  });

  it('a cancelled enrollment’s and a soft-deleted one’s times are free', async () => {
    const answer = await inRollback(async (tx) => {
      const world = await worldOn(tx);
      await twoTimes(tx, world, await enrollmentOn(tx, world, 'cancelled'));
      await twoTimes(tx, world, await enrollmentOn(tx, world, 'confirmed', true));
      return takenOf(tx, world);
    });
    expect(answer).toEqual([]);
  });

  it('an enrollment with no weekly-time rows (a renewal’s) still takes its slot_id', async () => {
    const answer = await inRollback(async (tx) => {
      const world = await worldOn(tx);
      await enrollmentOn(tx, world, 'confirmed');
      return { taken: await takenOf(tx, world), world };
    });
    expect(answer.taken).toEqual([answer.world.slots[0]]);
  });

  it('a make-up-only time is never offered as a weekly time', async () => {
    const answer = await inRollback(async (tx) => {
      const world = await worldOn(tx);
      const { id: makeupId } = await tx.makeupTime.create({
        data: {
          teacherUserId: world.teacherId,
          dayOfWeek: 1,
          startTimeLocal: new Date('1970-01-01T09:00:00Z'),
          durationMinutes: 60,
          timezone: CAIRO,
        },
        select: { id: true },
      });
      const offered = await offeredSlotsOf(tx, [world.teacherId]);
      return { offered: offered.map(({ id }) => id), makeupId, world };
    });
    expect(answer.offered).not.toContain(answer.makeupId);
    expect(answer.offered.toSorted()).toEqual([...answer.world.slots].toSorted());
  });
});
