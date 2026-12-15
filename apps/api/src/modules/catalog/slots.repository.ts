// T019 (R-206, R-207, FR-313): the catalog module's `availability_slots` rows as a teacher's slots
// read and write them, each on the caller's transaction. Queries and locks only; the rules are
// `slots.service.ts`'s. A slot's local start is a `time` column, written and read through
// `packages/time` (R-TIME-1): wall-clock time beside its zone, never an instant (R-TIME-3).
//
// The two locks are the kernel's (`platform/db/row-lock.ts`), taken here because this module owns
// the table (R-API-6): the teacher's slots by the advisory key `teacher-slots`, and one slot's row.
// A caller takes them in T005's order: the account, then the key, then the row.
//
// T026: `offeredSlotsOf`, the slots booking's discovery read may offer, reached through the entry;
// read-only, no lock.
//
// 006:T048: `slotReachesInto`, which of a teacher's times a longer lesson on another would reach, for
// booking's occupancy; read-only, no lock, the rule `slots.service.ts`'s `reachesInto`.
import type { PackageTrack } from '@ijazah/contracts';
import { type LocalTime, localTimeOf, timeColumnOf } from '@ijazah/time';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockKey, lockRows } from '../../platform/db/row-lock.js';
import {
  type NewSlot,
  reachesInto,
  type SlotChange,
  type SlotReach,
  type SlotRow,
} from './slots.service.js';

type Client = Pick<Transaction, 'availabilitySlot'>;

interface SlotColumns {
  readonly id: string;
  readonly dayOfWeek: number;
  readonly startTimeLocal: Date;
  readonly durationMinutes: number;
  readonly timezone: string;
  readonly isActive: boolean;
  readonly createdAt: Date;
}

function rowOf({ startTimeLocal, ...row }: SlotColumns): SlotRow {
  return { ...row, startTimeLocal: localTimeOf(startTimeLocal) };
}

/** Takes the teacher's slots' advisory lock until the transaction ends (R-206). */
export function lockTeacherSlots(tx: Transaction, teacherUserId: string): Promise<void> {
  return lockKey(tx, 'teacher-slots', teacherUserId);
}

/** Locks the slot's row, FOR UPDATE, until the transaction ends (R-207). */
export function lockSlot(tx: Transaction, slotId: string): Promise<void> {
  return lockRows(tx, 'availability_slots', [slotId]);
}

/** Whether the slot is the teacher's; a slot's teacher never changes. */
export async function ownsSlot(
  tx: Client,
  slotId: string,
  teacherUserId: string,
): Promise<boolean> {
  const slot = await tx.availabilitySlot.findFirst({
    where: { id: slotId, teacherUserId },
    select: { id: true },
  });
  return slot !== null;
}

export async function readSlot(tx: Client, slotId: string): Promise<SlotRow | null> {
  const slot = await tx.availabilitySlot.findUnique({
    where: { id: slotId },
    select: {
      id: true,
      dayOfWeek: true,
      startTimeLocal: true,
      durationMinutes: true,
      timezone: true,
      isActive: true,
      createdAt: true,
    },
  });
  return slot === null ? null : rowOf(slot);
}

/**
 * Every slot of the teacher, by day, start and id. Bounded by the week: a teacher's active slots
 * never overlap, so they fit in it (R-206).
 */
export async function slotsOf(tx: Client, teacherUserId: string): Promise<SlotRow[]> {
  const slots = await tx.availabilitySlot.findMany({
    where: { teacherUserId },
    orderBy: [{ dayOfWeek: 'asc' }, { startTimeLocal: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      dayOfWeek: true,
      startTimeLocal: true,
      durationMinutes: true,
      timezone: true,
      isActive: true,
      createdAt: true,
    },
  });
  return slots.map(rowOf);
}

/** The teacher's active slots, what a save is checked against (R-206). */
export async function activeSlotsOf(tx: Client, teacherUserId: string): Promise<SlotRow[]> {
  const slots = await tx.availabilitySlot.findMany({
    where: { teacherUserId, isActive: true },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      dayOfWeek: true,
      startTimeLocal: true,
      durationMinutes: true,
      timezone: true,
      isActive: true,
      createdAt: true,
    },
  });
  return slots.map(rowOf);
}

/** A slot booking may offer, with its teacher (T026, R-205). */
export interface OfferedSlot {
  readonly id: string;
  readonly teacherUserId: string;
  readonly dayOfWeek: number;
  readonly startTimeLocal: LocalTime;
  readonly durationMinutes: number;
  readonly timezone: string;
}

/**
 * The shortest slot a programme package offers, its track's assessment's length: one number for a
 * single package's, or each open track's, a track left out offering nothing.
 */
export type ProgrammeFloors = number | Readonly<Partial<Record<PackageTrack, number>>>;

/**
 * Of `teacherIds` (a page of discovery, already visible), each teacher's active slots whose length
 * is the length of one of that teacher's active packages, by id (T026, R-205: booking decides which
 * are free). Bounded by the page and the week: a teacher's active slots never overlap (R-206).
 *
 * 006:T004 (R-504, FR-701, FR-PROFILE-8 as amended by DEC-94; Q-5 (a)): a programme package has no
 * length of its own; it offers each of its teacher's active slots at least `programmeMinMinutes`
 * long, the assessment's length (`assessment_duration_minutes`), which the caller names only while
 * the programme is open (`programmeAvailabilityOf`). With none named, a programme package offers
 * nothing, so a closed programme is never offered by default. Each track has its own assessment
 * (006:T028, FR-752): a page names both, and a teacher of both tracks offers from the shorter.
 */
export async function offeredSlotsOf(
  tx: Pick<Transaction, 'availabilitySlot' | 'package'>,
  teacherIds: readonly string[],
  programmeMinMinutes?: ProgrammeFloors,
): Promise<OfferedSlot[]> {
  if (teacherIds.length === 0) return [];
  const packages = await tx.package.findMany({
    where: {
      teacherUserId: { in: [...teacherIds] },
      isActive: true,
      ...(programmeMinMinutes === undefined ? { isProgramme: false } : {}),
    },
    distinct: ['teacherUserId', 'isProgramme', 'track', 'sessionDurationMinutes'],
    select: { teacherUserId: true, isProgramme: true, track: true, sessionDurationMinutes: true },
  });
  const lengths = new Set<number>();
  const offered = new Set<string>();
  const floors = new Map<string, number>();
  for (const { teacherUserId, isProgramme, track, sessionDurationMinutes } of packages) {
    if (isProgramme) {
      const floor =
        typeof programmeMinMinutes === 'number'
          ? programmeMinMinutes
          : programmeMinMinutes?.[track];
      if (floor === undefined) continue;
      floors.set(teacherUserId, Math.min(floor, floors.get(teacherUserId) ?? floor));
    } else if (sessionDurationMinutes !== null) {
      lengths.add(sessionDurationMinutes);
      offered.add(lengthKey(teacherUserId, sessionDurationMinutes));
    }
  }
  if (lengths.size === 0 && floors.size === 0) return [];
  const slots = await tx.availabilitySlot.findMany({
    where: {
      teacherUserId: { in: [...teacherIds] },
      isActive: true,
      OR: [
        { durationMinutes: { in: [...lengths] } },
        ...(floors.size === 0 ? [] : [{ durationMinutes: { gte: Math.min(...floors.values()) } }]),
      ],
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      teacherUserId: true,
      dayOfWeek: true,
      startTimeLocal: true,
      durationMinutes: true,
      timezone: true,
    },
  });
  return slots
    .filter(
      (row) =>
        offered.has(lengthKey(row.teacherUserId, row.durationMinutes)) ||
        row.durationMinutes >= (floors.get(row.teacherUserId) ?? Infinity),
    )
    .map(({ startTimeLocal, ...row }) => ({ ...row, startTimeLocal: localTimeOf(startTimeLocal) }));
}

/**
 * 006:T048 (SRS DEC-139; FR-799): every way a longer lesson on a teacher's weekly time reaches one of
 * `slotIds` (`reachesInto`), whatever that time's state: a deactivated time keeps its lessons. One
 * statement for all the slots asked, over `availability_slots.teacher_user_id`'s index, bounded by
 * their teachers' weekly times; the database's clock is read only for a teacher with times of two
 * zones, whose week the rule then needs.
 */
export async function slotReachesInto(
  tx: Transaction,
  slotIds: readonly string[],
): Promise<SlotReach[]> {
  if (slotIds.length === 0) return [];
  const rows = await tx.availabilitySlot.findMany({
    where: { teacher: { availabilitySlots: { some: { id: { in: [...slotIds] } } } } },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      teacherUserId: true,
      dayOfWeek: true,
      startTimeLocal: true,
      durationMinutes: true,
      timezone: true,
      isActive: true,
      createdAt: true,
    },
  });
  const asked = new Set(slotIds);
  const byTeacher = new Map<string, SlotRow[]>();
  for (const { teacherUserId, ...columns } of rows) {
    byTeacher.set(teacherUserId, [...(byTeacher.get(teacherUserId) ?? []), rowOf(columns)]);
  }
  const groups = [...byTeacher.values()];
  const mixed = groups.some((slots) => new Set(slots.map(({ timezone }) => timezone)).size > 1);
  const weekOf = mixed ? await clockTimestamp(tx) : new Date(0);
  return groups.flatMap((slots) =>
    reachesInto(
      slots,
      slots.filter(({ id }) => asked.has(id)),
      weekOf,
    ),
  );
}

/** A teacher's package length, as one key. */
function lengthKey(teacherUserId: string, minutes: number): string {
  return `${teacherUserId}:${String(minutes)}`;
}

export async function insertSlot(tx: Client, slot: NewSlot): Promise<SlotRow> {
  const { startTimeLocal, ...columns } = slot;
  return rowOf(
    await tx.availabilitySlot.create({
      data: { ...columns, startTimeLocal: timeColumnOf(startTimeLocal) },
      select: {
        id: true,
        dayOfWeek: true,
        startTimeLocal: true,
        durationMinutes: true,
        timezone: true,
        isActive: true,
        createdAt: true,
      },
    }),
  );
}

export async function updateSlot(tx: Client, slotId: string, change: SlotChange): Promise<SlotRow> {
  const { startTimeLocal, ...columns } = change;
  return rowOf(
    await tx.availabilitySlot.update({
      where: { id: slotId },
      data: {
        ...columns,
        ...(startTimeLocal === undefined ? {} : { startTimeLocal: timeColumnOf(startTimeLocal) }),
      },
      select: {
        id: true,
        dayOfWeek: true,
        startTimeLocal: true,
        durationMinutes: true,
        timezone: true,
        isActive: true,
        createdAt: true,
      },
    }),
  );
}
