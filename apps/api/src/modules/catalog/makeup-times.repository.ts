// 003:T129 (SRS DEC-111, FR-PROFILE-4 and FR-PROFILE-9 as amended; ERD changelog row 82): the catalog
// module's `makeup_times` rows as a teacher's make-up times read and write them, each on the caller's
// transaction. Queries and locks only; the rules are `makeup-times.service.ts`'s. A time's local
// start is a `time` column, written and read through `packages/time` (R-TIME-1): wall-clock time
// beside its zone, never an instant (R-TIME-3). Removal is a soft deletion: DELETE is revoked (ERD
// §15 rule 85).
//
// The lock is the kernel's (`platform/db/row-lock.ts`), taken here because this module owns the
// table (R-API-6): the teacher's kept times' rows, in id order, after the teacher's account and
// `lockKey('teacher-slots', teacherId)` (kernel.md, the make-up time's row).
import { localTimeOf, timeColumnOf } from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockRows } from '../../platform/db/row-lock.js';
import type { MakeupTimeRow, NewMakeupTime } from './makeup-times.service.js';

type Client = Pick<Transaction, 'makeupTime'>;

interface MakeupTimeColumns {
  readonly id: string;
  readonly dayOfWeek: number;
  readonly startTimeLocal: Date;
  readonly durationMinutes: number;
  readonly timezone: string;
  readonly createdAt: Date;
}

function rowOf({ startTimeLocal, ...row }: MakeupTimeColumns): MakeupTimeRow {
  return { ...row, startTimeLocal: localTimeOf(startTimeLocal) };
}

/** Locks the make-up times' rows, FOR UPDATE, in id order, until the transaction ends. */
export function lockMakeupTimes(tx: Transaction, ids: readonly string[]): Promise<void> {
  return lockRows(tx, 'makeup_times', ids);
}

/**
 * The teacher's kept make-up times, by day, start and id. Bounded by the week: a teacher's kept times
 * never overlap one another, so they fit in it.
 */
export async function keptMakeupTimesOf(
  tx: Client,
  teacherUserId: string,
): Promise<MakeupTimeRow[]> {
  const times = await tx.makeupTime.findMany({
    where: { teacherUserId, deletedAt: null },
    orderBy: [{ dayOfWeek: 'asc' }, { startTimeLocal: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      dayOfWeek: true,
      startTimeLocal: true,
      durationMinutes: true,
      timezone: true,
      createdAt: true,
    },
  });
  return times.map(rowOf);
}

/** Whether the kept make-up time is the teacher's; a time's teacher never changes. */
export async function ownsKeptMakeupTime(
  tx: Client,
  makeupTimeId: string,
  teacherUserId: string,
): Promise<boolean> {
  const time = await tx.makeupTime.findFirst({
    where: { id: makeupTimeId, teacherUserId, deletedAt: null },
    select: { id: true },
  });
  return time !== null;
}

export async function insertMakeupTime(tx: Client, time: NewMakeupTime): Promise<MakeupTimeRow> {
  const { startTimeLocal, ...columns } = time;
  return rowOf(
    await tx.makeupTime.create({
      data: { ...columns, startTimeLocal: timeColumnOf(startTimeLocal) },
      select: {
        id: true,
        dayOfWeek: true,
        startTimeLocal: true,
        durationMinutes: true,
        timezone: true,
        createdAt: true,
      },
    }),
  );
}

/**
 * Soft-deletes the kept make-up time at `at`, the database's clock under the locks; answers whether
 * a kept row was written (the caller read it kept under its lock, so false is a broken invariant).
 */
export async function softDeleteMakeupTime(
  tx: Client,
  makeupTimeId: string,
  at: Date,
): Promise<boolean> {
  const { count } = await tx.makeupTime.updateMany({
    where: { id: makeupTimeId, deletedAt: null },
    data: { deletedAt: at },
  });
  return count === 1;
}
