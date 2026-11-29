// 003:T130 of specs/003-booking (SRS DEC-111, FR-MAKEUP-3 as amended; B-MK's conflict check §2.3 and
// §2.6): the queries a remedy placed on the teacher's make-up-only times reads on sessions' own
// tables, each on the caller's transaction with no lock (the caller takes its locks first, kernel.md's
// offer and booking rows). The rules (which occurrence is free, taken or busy) are
// `makeup-options.ts`'.
//
// The parties' sessions are read with both parties' ids, so the rules can tell the teacher's from the
// student's and the student's with another teacher (`withOtherTeacher`), over the `student_user_id`
// and `teacher_user_id` indexes, bounded by the window (the overlap constraints keep each party's
// sessions from overlapping one another). A session whose time is freed (ERD §15 rule 19:
// `TIME_FREEING_STATUSES`, `makeup_withdrawn` among them) and a soft-deleted one hold nothing.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { TIME_FREEING_STATUSES } from './sessions.repository.js';

type Client = Pick<Transaction, 'session'>;

/** A session holding time, with its two parties. */
export interface PartiedSessionTime {
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly studentUserId: string;
  readonly teacherUserId: string;
}

/**
 * The student's and the teacher's sessions that hold time in `[from, to)`, every status but those
 * that free their time, a soft-deleted one left out.
 */
export async function partiedSessionsBetween(
  tx: Client,
  parties: { readonly studentUserId: string; readonly teacherUserId: string },
  window: { readonly from: Date; readonly to: Date },
): Promise<readonly PartiedSessionTime[]> {
  const rows = await tx.session.findMany({
    where: {
      OR: [{ studentUserId: parties.studentUserId }, { teacherUserId: parties.teacherUserId }],
      deletedAt: null,
      status: { notIn: [...TIME_FREEING_STATUSES] },
      scheduledStartAt: { lt: window.to },
      scheduledEndAt: { gt: window.from },
    },
    orderBy: { scheduledStartAt: 'asc' },
    select: {
      scheduledStartAt: true,
      scheduledEndAt: true,
      studentUserId: true,
      teacherUserId: true,
    },
  });
  return rows.map(({ scheduledStartAt, scheduledEndAt, studentUserId, teacherUserId }) => ({
    startsAt: scheduledStartAt,
    endsAt: scheduledEndAt,
    studentUserId,
    teacherUserId,
  }));
}

/**
 * When the postponement that moved the session was requested (`session_postponements.created_at`),
 * or null for a session no postponement moved (003:T112).
 */
export async function postponedAtOf(
  tx: Pick<Transaction, 'session'>,
  sessionId: string,
): Promise<Date | null> {
  const row = await tx.session.findUnique({
    where: { id: sessionId },
    select: { postponement: { select: { createdAt: true } } },
  });
  return row?.postponement?.createdAt ?? null;
}
