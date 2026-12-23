// 003:T149 as amended (SRS DEC-162; the owner, 2026-12-23): whether a Student went on with the same
// Teacher after a recitation month, which payments asks before an end's release: nothing is then taken
// off for the absences after the last lesson delivered.
//
// THE RULE. Another enrollment of the same Student on the same package (a package is one Teacher's),
// written at or after the month's end (`monthEndsAmong`, 006:T047's one rule), as `renewedAfter` and
// `notRenewedAmong` tell a renewal, a new booking of the pair included; and, beyond them, its month
// paid, and not cancelled before it began. Offered and unpaid, lapsed, or an assessment alone: none.
// Cancelled before it began: ended as cancelled or for absences, its programme closed before its first
// session's scheduled start.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { sessionsOfEnrollments } from '../sessions/index.js';
import { monthEndsAmong } from './renewals.service.js';
import { type PaidMonth, paidMonthsSince, recitationMonthsAmong } from './went-on.repository.js';

/** Of `months`, the ids of those that did not end before their first session began. */
async function begunOrRunning(
  tx: Transaction,
  months: readonly PaidMonth[],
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
 * Of `enrollmentIds`, the recitation months whose Student went on with the same Teacher (this file's
 * head), as it stands on the caller's transaction; no lock.
 */
export async function wentOnWithTeacherAmong(
  tx: Transaction,
  enrollmentIds: readonly string[],
): Promise<ReadonlySet<string>> {
  const months = await recitationMonthsAmong(tx, enrollmentIds);
  const ends = await monthEndsAmong(
    tx,
    months.map(({ enrollmentId }) => enrollmentId),
  );
  const ended = months.flatMap((month) => {
    const endedAt = ends.get(month.enrollmentId);
    return endedAt === undefined ? [] : [{ ...month, endedAt }];
  });
  if (ended.length === 0) return new Set();
  const since = new Date(Math.min(...ended.map(({ endedAt }) => endedAt.getTime())));
  const paid = await paidMonthsSince(tx, ended, since);
  const standing = await begunOrRunning(tx, paid);
  return new Set(
    ended
      .filter((month) =>
        paid.some(
          (next) =>
            standing.has(next.id) &&
            next.id !== month.enrollmentId &&
            next.studentUserId === month.studentUserId &&
            next.packageId === month.packageId &&
            next.createdAt.getTime() >= month.endedAt.getTime(),
        ),
      )
      .map(({ enrollmentId }) => enrollmentId),
  );
}
