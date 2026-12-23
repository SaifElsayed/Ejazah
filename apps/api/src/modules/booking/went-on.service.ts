// 003:T149 as amended (SRS DEC-162, DEC-182; the owner, 2026-12-23): the later months a Student went on
// to with the same Teacher after a recitation month, which payments asks before an end's release:
// where one was paid in time, nothing is taken off for the absences after the last lesson delivered.
//
// THE RULE. Another recitation enrollment of the same Student with the same Teacher, on any of his
// packages, written after this month's own, a renewal or a new booking of the pair, that was not over
// by the month's end (`monthEndsAmong`, 006:T047's one rule) and not cancelled before it began. One
// booked before the last lesson counts as one booked after it does (PR #186 r2 M1): he stayed. The
// Teacher's ijazah track is another subscription with an account of its own and is none (the owner,
// 2026-12-23). Whether its month was paid, and when, is payments' to say (`renewalsPaidAmong`).
// Cancelled before it began: ended as cancelled or for absences, its programme closed before its first
// session's scheduled start.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { sessionsOfEnrollments } from '../sessions/index.js';
import { monthEndsAmong } from './renewals.service.js';
import { type LaterMonth, laterMonthsOf, recitationMonthsAmong } from './went-on.repository.js';

/** Of `months`, the ids of those that did not end before their first session began. */
async function begunOrRunning(
  tx: Transaction,
  months: readonly LaterMonth[],
): Promise<ReadonlySet<string>> {
  const ended = months.filter(
    ({ status }) => status === 'cancelled' || status === 'terminated_no_show',
  );
  const sessions =
    ended.length === 0
      ? new Map<string, never[]>()
      : await sessionsOfEnrollments(
          tx,
          ended.map(({ id }) => id),
        );
  const neverBegan = new Set(
    ended
      .filter(
        ({ id, closedAt }) =>
          closedAt === null ||
          !(sessions.get(id) ?? []).some(
            ({ startsAt }) => startsAt.getTime() <= closedAt.getTime(),
          ),
      )
      .map(({ id }) => id),
  );
  return new Set(months.map(({ id }) => id).filter((id) => !neverBegan.has(id)));
}

/**
 * Of `enrollmentIds`, each recitation month whose Student went on with the same Teacher (this file's
 * head), with the ids of the later ones, as it stands on the caller's transaction; no lock.
 */
export async function laterMonthsWithTeacherAmong(
  tx: Transaction,
  enrollmentIds: readonly string[],
): Promise<ReadonlyMap<string, readonly string[]>> {
  const months = await recitationMonthsAmong(tx, enrollmentIds);
  const ends = await monthEndsAmong(
    tx,
    months.map(({ enrollmentId }) => enrollmentId),
  );
  const ended = months.flatMap((month) => {
    const endedAt = ends.get(month.enrollmentId);
    return endedAt === undefined ? [] : [{ ...month, endedAt }];
  });
  const found = await laterMonthsOf(tx, ended);
  const standing = await begunOrRunning(tx, found);
  return new Map(
    ended.flatMap((month) => {
      const later = found.filter(
        (next) =>
          standing.has(next.id) &&
          next.id !== month.enrollmentId &&
          next.studentUserId === month.studentUserId &&
          next.teacherUserId === month.teacherUserId &&
          next.createdAt.getTime() > month.createdAt.getTime() &&
          (next.closedAt === null || next.closedAt.getTime() >= month.endedAt.getTime()),
      );
      return later.length === 0 ? [] : [[month.enrollmentId, later.map(({ id }) => id)] as const];
    }),
  );
}
