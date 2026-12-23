// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-755, FR-756; ERD §15 rule 91; the owner's
// approval of lane s's Q-s1 (a), 2026-12-01): the programme's assessment columns sessions decides on,
// read and written over booking's `programmes` table (R-API-6), each on the caller's transaction. No
// lock: the caller holds the programme's row (`EnrollmentSide.lockEnrollments` takes `programmes`
// first) and reads it again under it. Each write is one conditional UPDATE on the state read, so a
// row that moved changes nothing and answers `false`.
import { addDays, calendarDateOf, dateColumnOf, localTimeOf, timeColumnOf } from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { AssessmentParty, HeldRedoTime, RedoTime } from '../sessions/index.js';

type Client = Pick<Transaction, 'programme'>;

/** 002:T247: the new time of the stored columns; null unless all four are set (their check). */
function requestedOf(row: {
  readonly notHeldRequestedMakeupTimeId: string | null;
  readonly notHeldRequestedDateLocal: Date | null;
  readonly notHeldRequestedStartTimeLocal: Date | null;
  readonly notHeldRequestedTimezone: string | null;
}): RedoTime | null {
  const {
    notHeldRequestedMakeupTimeId: makeupTimeId,
    notHeldRequestedDateLocal: date,
    notHeldRequestedStartTimeLocal: start,
    notHeldRequestedTimezone: timezone,
  } = row;
  if (makeupTimeId === null || date === null || start === null || timezone === null) return null;
  return {
    makeupTimeId,
    localDate: calendarDateOf(date),
    startTimeLocal: localTimeOf(start),
    timezone,
  };
}

/** A party, as `programmes.not_held_by` holds it. */
export type ClaimParty = 'student' | 'teacher';

/** The programme's assessment columns. */
export interface AssessmentRow {
  readonly state: 'awaiting_offer' | 'offered' | 'active' | 'paused' | 'closed';
  readonly kind: 'paid' | 'free' | 'none';
  readonly studentPostponedAt: Date | null;
  readonly teacherPostponedAt: Date | null;
  readonly claim: {
    readonly by: ClaimParty;
    readonly at: Date;
    readonly reason: string;
    readonly sessionId: string;
    readonly answer: 'agreed' | 'refused' | null;
    readonly answeredAt: Date | null;
    /** 002:T247: the new time it asks for; absent where a read needs none (an agreed claim's label). */
    readonly requested?: RedoTime | null;
  } | null;
}

/** The enrollment's programme's assessment, or null for none. Over the primary key. */
export async function assessmentRowOf(
  tx: Client,
  enrollmentId: string,
): Promise<AssessmentRow | null> {
  const row = await tx.programme.findUnique({
    where: { enrollmentId },
    select: {
      state: true,
      assessmentKind: true,
      studentPostponedAt: true,
      teacherPostponedAt: true,
      notHeldBy: true,
      notHeldAt: true,
      notHeldReason: true,
      notHeldSessionId: true,
      notHeldAnswer: true,
      notHeldAnsweredAt: true,
      notHeldRequestedMakeupTimeId: true,
      notHeldRequestedDateLocal: true,
      notHeldRequestedStartTimeLocal: true,
      notHeldRequestedTimezone: true,
    },
  });
  if (row === null) return null;
  const by = row.notHeldBy;
  const claim =
    (by === 'student' || by === 'teacher') &&
    row.notHeldAt !== null &&
    row.notHeldReason !== null &&
    row.notHeldSessionId !== null
      ? {
          by,
          at: row.notHeldAt,
          reason: row.notHeldReason,
          sessionId: row.notHeldSessionId,
          answer: row.notHeldAnswer,
          answeredAt: row.notHeldAnsweredAt,
          requested: requestedOf(row),
        }
      : null;
  return {
    state: row.state,
    kind: row.assessmentKind,
    studentPostponedAt: row.studentPostponedAt,
    teacherPostponedAt: row.teacherPostponedAt,
    claim,
  };
}

/** The party's one postponement at `at`, only where it has none (rule 91); whether it wrote. */
export async function markAssessmentPostponed(
  tx: Client,
  enrollmentId: string,
  party: ClaimParty,
  at: Date,
): Promise<boolean> {
  const { count } = await tx.programme.updateMany({
    where:
      party === 'student'
        ? { enrollmentId, studentPostponedAt: null }
        : { enrollmentId, teacherPostponedAt: null },
    data: party === 'student' ? { studentPostponedAt: at } : { teacherPostponedAt: at },
  });
  return count === 1;
}

/** The claim, only where the programme carries none (rule 91); whether it wrote. */
export async function recordNotHeldClaim(
  tx: Client,
  enrollmentId: string,
  claim: {
    readonly by: ClaimParty;
    readonly at: Date;
    readonly reason: string;
    readonly sessionId: string;
    /** 002:T247: the new time it holds until the answer. */
    readonly requested?: RedoTime | null | undefined;
  },
): Promise<boolean> {
  const { requested } = claim;
  const { count } = await tx.programme.updateMany({
    where: { enrollmentId, notHeldAt: null },
    data: {
      notHeldBy: claim.by,
      notHeldAt: claim.at,
      notHeldReason: claim.reason,
      notHeldSessionId: claim.sessionId,
      ...(requested === null || requested === undefined
        ? {}
        : {
            notHeldRequestedMakeupTimeId: requested.makeupTimeId,
            notHeldRequestedDateLocal: dateColumnOf(requested.localDate),
            notHeldRequestedStartTimeLocal: timeColumnOf(requested.startTimeLocal),
            notHeldRequestedTimezone: requested.timezone,
          }),
    },
  });
  return count === 1;
}

/** The UTC date column `days` from `at`'s: every zone's local date of `at` lies within a day of it. */
function dateColumnAround(at: Date, days: number): Date {
  return new Date(addDays(dateColumnOf(calendarDateOf(at)), days));
}

/**
 * 002:T247 (batch DC-B; SRS DEC-118 as amended): the new times the unanswered claims of either
 * party's programmes ask for (sessions' `heldRedoTimesAmong`), as `heldMoveTimesAmong` reads the move
 * requests'; no lock. Over the `not_held_requested_makeup_time_id` index's rows and the enrollments'
 * parties, bounded by the window's dates.
 */
export async function heldRedoTimesAmong(
  tx: Client,
  parties: { readonly studentUserId: string; readonly teacherUserId: string },
  window: { readonly from: Date; readonly to: Date },
): Promise<readonly HeldRedoTime[]> {
  const rows = await tx.programme.findMany({
    where: {
      state: 'awaiting_offer',
      notHeldAnswer: null,
      notHeldRequestedMakeupTimeId: { not: null },
      notHeldRequestedDateLocal: {
        gte: dateColumnAround(window.from, -1),
        lte: dateColumnAround(window.to, 1),
      },
      enrollment: {
        deletedAt: null,
        status: 'confirmed',
        OR: [{ studentUserId: parties.studentUserId }, { teacherUserId: parties.teacherUserId }],
      },
    },
    orderBy: { enrollmentId: 'asc' },
    select: {
      notHeldAt: true,
      notHeldSessionId: true,
      notHeldRequestedMakeupTimeId: true,
      notHeldRequestedDateLocal: true,
      notHeldRequestedStartTimeLocal: true,
      notHeldRequestedTimezone: true,
      enrollment: { select: { studentUserId: true, teacherUserId: true } },
    },
  });
  return rows.flatMap((row) => {
    const requested = requestedOf(row);
    return requested === null || row.notHeldAt === null || row.notHeldSessionId === null
      ? []
      : [
          {
            sessionId: row.notHeldSessionId,
            claimedAt: row.notHeldAt,
            requested,
            ...row.enrollment,
          },
        ];
  });
}

/** The answer at `at`, only where a claim waits; whether it wrote. */
export async function recordNotHeldAnswer(
  tx: Client,
  enrollmentId: string,
  answer: 'agreed' | 'refused',
  at: Date,
): Promise<boolean> {
  const { count } = await tx.programme.updateMany({
    where: { enrollmentId, notHeldAt: { not: null }, notHeldAnswer: null },
    data: { notHeldAnswer: answer, notHeldAnsweredAt: at },
  });
  return count === 1;
}

/**
 * 006:T029 (B-FA lane k; the owner's Q-p9 (a), «موافق», 2026-12-01): the agreed «did not happen»
 * claims of `enrollmentIds`' programmes, for the lists' `notHeldAgreed`; one statement over the
 * programmes' primary key, bounded by the ids the list answers. No lock (a read of history the answer
 * wrote once). A soft-deleted enrollment's is never asked: the lists answer none.
 */
export async function agreedClaimsAmong(
  tx: Client,
  enrollmentIds: readonly string[],
): Promise<NonNullable<AssessmentRow['claim']>[]> {
  if (enrollmentIds.length === 0) return [];
  const rows = await tx.programme.findMany({
    where: { enrollmentId: { in: [...enrollmentIds] }, notHeldAnswer: 'agreed' },
    select: {
      notHeldBy: true,
      notHeldAt: true,
      notHeldReason: true,
      notHeldSessionId: true,
      notHeldAnswer: true,
      notHeldAnsweredAt: true,
    },
  });
  return rows.flatMap((row) => {
    const by = row.notHeldBy;
    if (
      (by !== 'student' && by !== 'teacher') ||
      row.notHeldAt === null ||
      row.notHeldReason === null ||
      row.notHeldSessionId === null
    ) {
      return [];
    }
    return [
      {
        by,
        at: row.notHeldAt,
        reason: row.notHeldReason,
        sessionId: row.notHeldSessionId,
        answer: row.notHeldAnswer,
        answeredAt: row.notHeldAnsweredAt,
      },
    ];
  });
}

/**
 * 004:T106 (decision 7; M7; review 3, L2-1): the «did not happen» claims `by` made on
 * `enrollmentIds`' programmes, not yet answered, for the other party's home; one statement over the programmes' primary key, bounded by
 * the ids the home answers, as `agreedClaimsAmong`. No lock (a read for display; the answer's own
 * path reads it again under its locks).
 */
export async function claimsWaitingAmong(
  tx: Client,
  enrollmentIds: readonly string[],
  by: AssessmentParty,
): Promise<
  { readonly enrollmentId: string; readonly claim: NonNullable<AssessmentRow['claim']> }[]
> {
  if (enrollmentIds.length === 0) return [];
  const rows = await tx.programme.findMany({
    where: { enrollmentId: { in: [...enrollmentIds] }, notHeldBy: by, notHeldAnswer: null },
    select: {
      enrollmentId: true,
      notHeldAt: true,
      notHeldReason: true,
      notHeldSessionId: true,
      // 002:T247: the new time, which the answer's close reads.
      notHeldRequestedMakeupTimeId: true,
      notHeldRequestedDateLocal: true,
      notHeldRequestedStartTimeLocal: true,
      notHeldRequestedTimezone: true,
    },
  });
  return rows.flatMap((row) =>
    row.notHeldAt === null || row.notHeldReason === null || row.notHeldSessionId === null
      ? []
      : [
          {
            enrollmentId: row.enrollmentId,
            claim: {
              by,
              at: row.notHeldAt,
              reason: row.notHeldReason,
              sessionId: row.notHeldSessionId,
              answer: null,
              answeredAt: null,
              requested: requestedOf(row),
            },
          },
        ],
  );
}
