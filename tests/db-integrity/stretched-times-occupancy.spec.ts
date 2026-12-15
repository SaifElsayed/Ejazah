// 006:T048 (R4; SRS DEC-139; FR-799): a weekly time stretched by its offer holds the minutes after it.
// The stretch is derived, never stored: the enrollment's snapshot length less the weekly time's own,
// on a programme's enrollment alone. Over the real tables, through booking's public store
// (`bookingSlotsStore.occupancyOf`, the one read discovery, the booking sheet, the hold and the time
// requests share), each case on one transaction rolled back:
//
//   - another time inside the added minutes is taken, by the same rules as the time itself: while the
//     enrollment awaits payment or runs, until a completed one's release, through a closing's window,
//     and while an open or accepted time request proposes the stretched time;
//   - a time after them, and every time of an enrollment that is not stretched or no programme's, is
//     free;
//   - the week is a circle: 23:30 reaches the next day, Saturday night reaches Sunday;
//   - a paid renewal keeps its own stretch and frees that of a time it dropped (006:T042).
//
// Red first against the code before 006:T048, which read a time's own minutes alone.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bookingSlotsStore } from '../../apps/api/src/modules/booking/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import {
  addHours,
  dateColumnOf,
  localDateIn,
  timeColumnOf,
} from '../../packages/time/src/index.js';

const CAIRO = 'Africa/Cairo';
const BUFFER_WEEKS = 1;
const reads = {
  now: new Date('2026-11-03T08:00:00Z'),
  leadHours: 24,
  bufferWeeks: async () => BUFFER_WEEKS,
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

class RolledBack extends Error {}

/** Runs `probe` on one transaction that is always rolled back. */
async function inRollback(probe: (tx: Transaction, world: World) => Promise<void>): Promise<void> {
  await database
    .$transaction(async (tx: Transaction) => {
      await probe(tx, await worldOn(tx));
      throw new RolledBack();
    })
    .catch((error: unknown) => {
      if (!(error instanceof RolledBack)) throw error;
    });
}

async function person(tx: Transaction): Promise<string> {
  const { id } = await tx.user.create({
    data: {
      email: `stretched-times-${randomUUID()}@example.invalid`,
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
      sessionDurationMinutes: 30,
      pricePiasters: 100_000n,
      isActive: true,
    },
    select: { id: true },
  });
  return { teacherId, studentId, packageId, subjectId };
}

/** One of the teacher's weekly times, 30 minutes unless told. */
async function slotAt(
  tx: Transaction,
  world: World,
  dayOfWeek: number,
  start: string,
  durationMinutes = 30,
): Promise<string> {
  const { id } = await tx.availabilitySlot.create({
    data: {
      teacherUserId: world.teacherId,
      dayOfWeek,
      startTimeLocal: timeColumnOf(`${start}:00`),
      durationMinutes,
      timezone: CAIRO,
      isActive: true,
    },
    select: { id: true },
  });
  return id;
}

type Status = 'pending_payment' | 'confirmed' | 'completed' | 'cancelled';

interface Booked {
  readonly status?: Status;
  /** The enrollment's lesson length: the offer's, longer than the time when it stretched it. */
  readonly minutes?: number;
  readonly programme?: boolean;
  readonly deleted?: boolean;
  readonly createdAt?: string;
  /** Cancelled by the administration with its case open: restorable (T070 of 004). */
  readonly closedByAdmin?: boolean;
}

/** An enrollment on `slotIds`, the first its `slot_id`, with a running programme unless told. */
async function enrolled(
  tx: Transaction,
  world: World,
  slotIds: readonly string[],
  {
    status = 'confirmed',
    minutes = 60,
    programme = true,
    deleted = false,
    createdAt = '2026-10-04T07:00:00Z',
    closedByAdmin = false,
  }: Booked = {},
): Promise<string> {
  const confirmedAt =
    status === 'confirmed' || status === 'completed' || closedByAdmin
      ? new Date('2026-10-04T07:05:00Z')
      : null;
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO enrollments (student_user_id, teacher_user_id, package_id, slot_id,
      snapshot_price_piasters, snapshot_session_count, snapshot_duration_minutes,
      snapshot_subject_id, snapshot_slot_timezone, status, purchased_at,
      quoted_first_session_local_date, confirmed_at, cancellation_reason, deleted_at,
      created_at, updated_at)
    VALUES (${world.studentId}::uuid, ${world.teacherId}::uuid, ${world.packageId}::uuid,
      ${slotIds[0]}::uuid, 100000, 4, ${minutes}, ${world.subjectId}::uuid, ${CAIRO},
      ${status}::enrollment_status, '2026-10-04T07:00:00Z', '2026-10-11', ${confirmedAt},
      ${status === 'cancelled' ? (closedByAdmin ? 'admin' : 'checkout_abandoned') : null}::cancellation_reason,
      ${deleted ? new Date('2026-10-05T07:00:00Z') : null}, ${new Date(createdAt)}, now())
    RETURNING id`;
  if (row === undefined) throw new Error('no enrollment written');
  const days = await tx.availabilitySlot.findMany({
    where: { id: { in: [...slotIds] } },
    select: { id: true, dayOfWeek: true },
  });
  await tx.enrollmentSlot.createMany({
    data: slotIds.map((slotId, index) => ({
      enrollmentId: row.id,
      slotId,
      dayOfWeek: days.find(({ id }) => id === slotId)!.dayOfWeek,
      position: index + 1,
    })),
  });
  if (programme) {
    await tx.programme.create({
      data: {
        enrollmentId: row.id,
        track: 'recitation',
        teacherSharePercent: 70,
        assessmentTeacherPercent: 70,
        halfReleasePercent: null,
        assessmentNotes: 'يحفظ جزء عم',
        offeredAt: new Date('2026-10-05T07:00:00Z'),
        payByAt: new Date('2026-10-08T07:00:00Z'),
        paymentPlan: 'in_full',
        renewalEnabled: true,
        ...(status === 'completed' || status === 'cancelled'
          ? { state: 'closed', closedAt: new Date('2026-11-01T07:00:00Z') }
          : { state: 'active' }),
      },
    });
  }
  return row.id;
}

/** A completed enrollment's last session, whose date its release counts from. */
async function lastSession(
  tx: Transaction,
  world: World,
  enrollmentId: string,
  startsAt: string,
): Promise<void> {
  const starts = new Date(startsAt);
  await tx.session.create({
    data: {
      enrollmentId,
      teacherUserId: world.teacherId,
      studentUserId: world.studentId,
      sequenceNumber: 1,
      scheduledDateLocal: dateColumnOf(localDateIn(starts, CAIRO)),
      scheduledStartTimeLocal: new Date('1970-01-01T17:00:00Z'),
      timezone: CAIRO,
      scheduledStartAt: starts,
      scheduledEndAt: new Date(addHours(starts, 1)),
      status: 'done',
    },
  });
}

/** The store’s member is the one read itself, which also takes an enrollment to leave out. */
const occupancyOf: (
  ...read: [...Parameters<typeof bookingSlotsStore.occupancyOf>, exceptEnrollmentId?: string]
) => ReturnType<typeof bookingSlotsStore.occupancyOf> = bookingSlotsStore.occupancyOf;

async function occupied(
  tx: Transaction,
  slotIds: readonly string[],
  exceptEnrollmentId?: string,
): Promise<(string | undefined)[]> {
  const occupancy = await occupancyOf(tx, slotIds, reads, exceptEnrollmentId);
  return slotIds.map((slotId) => occupancy.get(slotId)?.kind);
}

/** `tx` with every read through it named, in order. */
function countedReads(tx: Transaction): {
  readonly counted: Transaction;
  readonly names: string[];
} {
  const names: string[] = [];
  const counted = new Proxy(tx, {
    get(target, model) {
      const own: unknown = Reflect.get(target, model);
      if (typeof own === 'function') {
        return (...args: unknown[]) => {
          names.push(String(model));
          return (own as (...inputs: unknown[]) => unknown).apply(target, args);
        };
      }
      if (typeof own !== 'object' || own === null) return own;
      return new Proxy(own, {
        get(delegate, method) {
          const call: unknown = Reflect.get(delegate, method);
          if (typeof call !== 'function') return call;
          return (...args: unknown[]) => {
            names.push(`${String(model)}.${String(method)}`);
            return (call as (...inputs: unknown[]) => unknown).apply(delegate, args);
          };
        },
      });
    },
  });
  return { counted, names };
}

describe('the minutes a weekly time was stretched by are held with it (006:T048)', () => {
  it.each([
    [60, ['taken', 'taken', undefined]],
    [45, ['taken', 'taken', undefined]],
    [30, ['taken', undefined, undefined]],
  ] as const)(
    'a length of %i on a 30-minute time holds the times its minutes reach',
    async (minutes, expected) => {
      await inRollback(async (tx, world) => {
        const held = await slotAt(tx, world, 0, '17:00');
        const beside = await slotAt(tx, world, 0, '17:30');
        const after = await slotAt(tx, world, 0, '18:00');
        await enrolled(tx, world, [held], { minutes });
        expect(await occupied(tx, [held, beside, after])).toEqual(expected);
        // Asked alone, without the stretched time beside it.
        expect(await occupied(tx, [beside])).toEqual([expected[1]]);
      });
    },
  );

  it('holds them after every weekly time, and the same on another day stays free', async () => {
    await inRollback(async (tx, world) => {
      const first = await slotAt(tx, world, 0, '17:00');
      const second = await slotAt(tx, world, 2, '20:00');
      const afterSecond = await slotAt(tx, world, 2, '20:30', 45);
      const otherDay = await slotAt(tx, world, 3, '20:30');
      await enrolled(tx, world, [first, second]);
      expect(await occupied(tx, [afterSecond, otherDay])).toEqual(['taken', undefined]);
    });
  });

  it('reaches the next day past midnight, and Sunday from Saturday night', async () => {
    await inRollback(async (tx, world) => {
      const monday = await slotAt(tx, world, 1, '23:30');
      const tuesday = await slotAt(tx, world, 2, '00:00');
      const saturday = await slotAt(tx, world, 6, '23:30');
      const sunday = await slotAt(tx, world, 0, '00:00');
      const sundayLater = await slotAt(tx, world, 0, '00:30');
      await enrolled(tx, world, [monday, saturday]);
      expect(await occupied(tx, [tuesday, sunday, sundayLater])).toEqual([
        'taken',
        'taken',
        undefined,
      ]);
    });
  });

  it('a pending renewal holds them; a cancelled or soft-deleted enrollment does not', async () => {
    await inRollback(async (tx, world) => {
      const held = await slotAt(tx, world, 0, '17:00');
      const beside = await slotAt(tx, world, 0, '17:30');
      await enrolled(tx, world, [held], { status: 'cancelled' });
      await enrolled(tx, world, [held], { deleted: true });
      expect(await occupied(tx, [held, beside])).toEqual([undefined, undefined]);
      await enrolled(tx, world, [held], { status: 'pending_payment' });
      expect(await occupied(tx, [held, beside])).toEqual(['taken', 'taken']);
    });
  });

  it('an enrollment that is no programme’s holds its own time alone, whatever its length', async () => {
    await inRollback(async (tx, world) => {
      const held = await slotAt(tx, world, 0, '17:00');
      const beside = await slotAt(tx, world, 0, '17:30');
      await enrolled(tx, world, [held], { programme: false });
      expect(await occupied(tx, [held, beside])).toEqual(['taken', undefined]);
    });
  });

  it('its own enrollment is left out when asked so', async () => {
    await inRollback(async (tx, world) => {
      const held = await slotAt(tx, world, 0, '17:00');
      const beside = await slotAt(tx, world, 0, '17:30');
      const enrollmentId = await enrolled(tx, world, [held]);
      expect(await occupied(tx, [beside], enrollmentId)).toEqual([undefined]);
      expect(await occupied(tx, [beside])).toEqual(['taken']);
    });
  });

  it('a completed enrollment frees them on its time’s own release date', async () => {
    await inRollback(async (tx, world) => {
      const held = await slotAt(tx, world, 0, '17:00');
      const beside = await slotAt(tx, world, 0, '17:30');
      const enrollmentId = await enrolled(tx, world, [held], { status: 'completed' });
      await lastSession(tx, world, enrollmentId, '2026-11-01T15:00:00Z');
      const occupancy = await bookingSlotsStore.occupancyOf(tx, [held, beside], reads);
      expect(occupancy.get(beside)).toMatchObject({ kind: 'until' });
      expect(occupancy.get(beside)).toEqual(occupancy.get(held));
    });
  });

  it('a closing’s window holds them while the enrollment may be restored', async () => {
    await inRollback(async (tx, world) => {
      const held = await slotAt(tx, world, 0, '17:00');
      const beside = await slotAt(tx, world, 0, '17:30');
      const enrollmentId = await enrolled(tx, world, [held], {
        status: 'cancelled',
        closedByAdmin: true,
      });
      expect(await occupied(tx, [held, beside])).toEqual([undefined, undefined]);
      await tx.dispute.create({
        data: { enrollmentId, kind: 'compensation_case', reason: 'admin_ended', status: 'open' },
      });
      expect(await occupied(tx, [held, beside])).toEqual(['taken', 'taken']);
    });
  });

  it('an open time request holds the proposed time’s stretch, an answered one only if accepted', async () => {
    await inRollback(async (tx, world) => {
      const held = await slotAt(tx, world, 0, '17:00', 60);
      const proposed = await slotAt(tx, world, 2, '17:00');
      const beside = await slotAt(tx, world, 2, '17:30');
      const enrollmentId = await enrolled(tx, world, [held]);
      const { id } = await tx.enrollmentTimeRequest.create({
        data: {
          enrollmentId,
          sentBy: 'student',
          kind: 'next_add',
          proposedSlotId: proposed,
          state: 'open',
        },
        select: { id: true },
      });
      expect(await occupied(tx, [beside])).toEqual(['taken']);
      expect(await occupied(tx, [beside], enrollmentId)).toEqual([undefined]);
      await tx.enrollmentTimeRequest.update({
        where: { id },
        data: { state: 'accepted', closedAt: new Date('2026-11-02T00:00:00Z') },
      });
      expect(await occupied(tx, [beside])).toEqual(['taken']);
      await tx.enrollmentTimeRequest.update({
        where: { id },
        data: { undoneAt: new Date('2026-11-03T00:00:00Z'), undoCause: 'removed_by_student' },
      });
      expect(await occupied(tx, [beside])).toEqual([undefined]);
      await tx.enrollmentTimeRequest.create({
        data: {
          enrollmentId,
          sentBy: 'student',
          kind: 'next_add',
          proposedSlotId: proposed,
          state: 'refused',
          closedAt: new Date('2026-11-03T00:00:00Z'),
        },
      });
      expect(await occupied(tx, [beside])).toEqual([undefined]);
    });
  });

  it('a paid renewal keeps its own stretch, and the one of a time it dropped is free', async () => {
    await inRollback(async (tx, world) => {
      const kept = await slotAt(tx, world, 0, '17:00');
      const besideKept = await slotAt(tx, world, 0, '17:30');
      const dropped = await slotAt(tx, world, 2, '17:00');
      const besideDropped = await slotAt(tx, world, 2, '17:30');
      const ended = await enrolled(tx, world, [kept, dropped], { status: 'completed' });
      await lastSession(tx, world, ended, '2026-11-01T15:00:00Z');
      const asked = [besideKept, besideDropped];
      expect(await occupied(tx, asked)).toEqual(['until', 'until']);
      await enrolled(tx, world, [kept], { createdAt: '2026-11-01T07:00:00Z' });
      expect(await occupied(tx, asked)).toEqual(['taken', undefined]);
    });
  });

  // Discovery reads a page's weekly times through this one call: the stretch costs it one more read
  // (seven before 006:T048), the same for one time or for seven.
  it('reads the stretches of all the times asked in one statement more', async () => {
    await inRollback(async (tx, world) => {
      const asked = [];
      for (const day of [0, 1, 2, 3, 4, 5, 6]) asked.push(await slotAt(tx, world, day, '17:00'));
      const reading = async (slotIds: readonly string[]) => {
        const { counted, names } = countedReads(tx);
        await bookingSlotsStore.occupancyOf(counted, slotIds, reads);
        return names;
      };
      const one = await reading(asked.slice(0, 1));
      expect(one.filter((name) => name.startsWith('availabilitySlot.'))).toEqual([
        'availabilitySlot.findMany',
      ]);
      expect(one).toHaveLength(8);
      expect(await reading(asked)).toEqual(one);
    });
  });
});
