// 002:T248 (SRS DEC-163, FR-NOTIF-2 as amended): the enrollments a page of the notification centre
// names, as `notification-details.service.ts` reads them: only those the viewer is the student or the
// teacher of, so another person's id answers as one that does not exist (R-GENDER-2). One bounded
// read over the primary key for the page's ids, its programme, its active hold and its weekly times
// joined; no lock.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { ProgrammeState } from './programmes.repository.js';

/** An enrollment as a row of the centre names it. */
export interface NotifiedEnrollmentRow {
  readonly id: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly status: string;
  readonly track: 'recitation' | 'ijazah_track';
  readonly subjectId: string;
  readonly sessionCount: number;
  /** Its programme's state and the rest's deadline; null when it is no programme. */
  readonly programme: { readonly state: ProgrammeState; readonly payByAt: Date | null } | null;
  /** When its hold not released ends, the group's holds ending together; null with none. */
  readonly heldUntil: Date | null;
  /** Its current weekly times; one for an enrollment of before `enrollment_slots`. */
  readonly weeklyTimes: number;
}

/** Of `enrollmentIds`, those `userId` is a party of. */
export async function notifiedEnrollmentsOf(
  tx: Pick<Transaction, 'enrollment'>,
  userId: string,
  enrollmentIds: readonly string[],
): Promise<readonly NotifiedEnrollmentRow[]> {
  if (enrollmentIds.length === 0) return [];
  const rows = await tx.enrollment.findMany({
    where: {
      id: { in: [...enrollmentIds] },
      OR: [{ studentUserId: userId }, { teacherUserId: userId }],
    },
    select: {
      id: true,
      studentUserId: true,
      teacherUserId: true,
      status: true,
      snapshotTrack: true,
      snapshotSubjectId: true,
      snapshotSessionCount: true,
      programme: { select: { state: true, payByAt: true } },
      slotHolds: {
        where: { releasedAt: null },
        orderBy: { expiresAt: 'asc' },
        take: 1,
        select: { expiresAt: true },
      },
      weeklyTimes: { where: { replacedAt: null }, select: { id: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    studentUserId: row.studentUserId,
    teacherUserId: row.teacherUserId,
    status: row.status,
    track: row.snapshotTrack,
    subjectId: row.snapshotSubjectId,
    sessionCount: row.snapshotSessionCount,
    programme: row.programme,
    heldUntil: row.slotHolds[0]?.expiresAt ?? null,
    weeklyTimes: Math.max(row.weeklyTimes.length, 1),
  }));
}
