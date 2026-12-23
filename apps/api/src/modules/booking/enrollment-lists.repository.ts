// T049 (FR-390, FR-391, FR-395): booking's queries for the lists, on the caller's transaction, each
// scoped by the caller's own id so a row of another student or another teacher is never read
// (FR-395, M3). Read-only, no lock: nothing is decided on what they read (T005's rule 1 binds a
// path that decides on a row's state; these answer what a person is shown). A soft-deleted
// enrollment is left out by the client's extension (T148).
//
// THE TABS. Active is an enrollment the student is awaiting or holds (`pending_payment`,
// `confirmed`); the teacher's active tab leaves out one awaiting payment, whose student has not yet
// booked (`TeacherStudentsEmpty`: «يظهر هنا كل طالب يحجز باقة منك»). Ended is one that ran and
// stopped: `completed`, `terminated_no_show`, or `cancelled` after it was confirmed. An enrollment
// cancelled before it was ever confirmed (a checkout abandoned, expired, failed, or refused at
// confirmation) is no one's enrollment: it is on neither tab and neither detail answers it; the
// student reads it through `checkout.status` (FR-380 to FR-386). Each clause is written inside its
// query's `where`, so the confirmation path's gate reads it as a read (R-HONEST-1, T042).
import type { EnrollmentStatus, PackageTrack } from '@ijazah/contracts';
import type { Prisma } from '@prisma/client';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { EnrollmentCancellationReason } from './enrollment-events.repository.js';
import type { AssessmentKind, ProgrammeState } from './programmes.repository.js';

/**
 * One enrollment as the lists read it: its parties, its status and its snapshot's package line; and
 * (004:T074, FR-506) its last cancellation's reason and its slot's release, which «paused» reads by
 * the one closing rule (`enrollment-lists.service.ts`, «PAUSED»), never shown; and (004:T082) a direct
 * end's reason, shown to both parties.
 */
export interface ListedEnrollmentRow {
  readonly id: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly status: EnrollmentStatus;
  /** 003:T135: the package bought, for the riwaya of the ijazah it names. */
  readonly packageId: string;
  readonly snapshotSubjectId: string;
  readonly snapshotTrack: PackageTrack;
  readonly snapshotSessionCount: number;
  readonly snapshotDurationMinutes: number;
  /** `enrollments.cancellation_reason`: the last cancellation's while `cancelled`, else null. */
  readonly cancellationReason: EnrollmentCancellationReason | null;
  /** `enrollments.slot_released_at` (T070): an administrator released the held slot. */
  readonly slotReleasedAt: Date | null;
  /**
   * 004:T082: `enrollments.admin_end_reason`, the reason both parties are shown of an administrator's
   * direct end, answered as `endedByAdmin`; null otherwise (rule 51).
   */
  readonly adminEndReason: string | null;
  /** 004:T098 (DEC-155): its `programmes` row, null for an enrollment that is no programme. */
  readonly programme: { readonly enrollmentId: string } | null;
}

/** Whose lists: the student's own or the teacher's own. */
export type ListParty = { readonly studentUserId: string } | { readonly teacherUserId: string };

function partyWhere(party: ListParty): Prisma.EnrollmentWhereInput {
  return 'studentUserId' in party
    ? { studentUserId: party.studentUserId }
    : { teacherUserId: party.teacherUserId };
}

/**
 * The student's active enrollments, in one statement over the `student_user_id` index. Not paged:
 * the tab is ordered by next session, which only the sessions know, so the order is made over the
 * whole tab. It stays small: at most one awaiting payment per active hold (§15 rule 18), and the
 * confirmed ones are the student's current packages, each on a weekly time no other of theirs
 * overlaps (§15 rule 19), until Phase 3 completes one after its final session.
 */
export function activeEnrollmentsOfStudent(
  tx: Pick<Transaction, 'enrollment'>,
  studentUserId: string,
): Promise<ListedEnrollmentRow[]> {
  return tx.enrollment.findMany({
    where: { studentUserId, status: { in: ['pending_payment', 'confirmed'] } },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      studentUserId: true,
      teacherUserId: true,
      status: true,
      packageId: true,
      snapshotSubjectId: true,
      snapshotTrack: true,
      snapshotSessionCount: true,
      snapshotDurationMinutes: true,
      cancellationReason: true,
      slotReleasedAt: true,
      adminEndReason: true,
      programme: { select: { enrollmentId: true } },
    },
  });
}

/**
 * The teacher's confirmed enrollments, in one statement over the `teacher_user_id` index. Not
 * paged, as the student's: each holds one of the teacher's weekly slots until its final week
 * (FR-394), and the slots never overlap (FR-317), until Phase 3 completes one after its final
 * session.
 */
export function activeEnrollmentsOfTeacher(
  tx: Pick<Transaction, 'enrollment'>,
  teacherUserId: string,
): Promise<ListedEnrollmentRow[]> {
  return tx.enrollment.findMany({
    where: { teacherUserId, status: 'confirmed' },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      studentUserId: true,
      teacherUserId: true,
      status: true,
      packageId: true,
      snapshotSubjectId: true,
      snapshotTrack: true,
      snapshotSessionCount: true,
      snapshotDurationMinutes: true,
      cancellationReason: true,
      slotReleasedAt: true,
      adminEndReason: true,
      programme: { select: { enrollmentId: true } },
    },
  });
}

/**
 * A page of the party's ended enrollments, newest first by id (a UUID v7, time-ordered), after the
 * enrollment `after` names; `studentUserIds` narrows a teacher's to those students. Keyset on the
 * primary key, `limit` rows at most.
 */
export function endedEnrollmentPage(
  tx: Pick<Transaction, 'enrollment'>,
  party: ListParty,
  page: {
    readonly after?: string;
    readonly limit: number;
    readonly studentUserIds?: readonly string[];
  },
): Promise<ListedEnrollmentRow[]> {
  return tx.enrollment.findMany({
    where: {
      AND: [
        partyWhere(party),
        {
          OR: [
            { status: { in: ['completed', 'terminated_no_show'] } },
            { status: 'cancelled', confirmedAt: { not: null } },
          ],
        },
        ...(page.after === undefined ? [] : [{ id: { lt: page.after } }]),
        ...(page.studentUserIds === undefined
          ? []
          : [{ studentUserId: { in: [...page.studentUserIds] } }]),
      ],
    },
    orderBy: { id: 'desc' },
    take: page.limit,
    select: {
      id: true,
      studentUserId: true,
      teacherUserId: true,
      status: true,
      packageId: true,
      snapshotSubjectId: true,
      snapshotTrack: true,
      snapshotSessionCount: true,
      snapshotDurationMinutes: true,
      cancellationReason: true,
      slotReleasedAt: true,
      adminEndReason: true,
      programme: { select: { enrollmentId: true } },
    },
  });
}

/**
 * The students of the teacher's ended enrollments, each once, for the name search of the ended tab
 * (FR-391): the kernel's fold narrows these and nothing wider. Over the `teacher_user_id` index;
 * bounded by the teacher's students.
 */
export async function endedStudentIdsOf(
  tx: Pick<Transaction, 'enrollment'>,
  teacherUserId: string,
): Promise<string[]> {
  const rows = await tx.enrollment.findMany({
    where: {
      teacherUserId,
      OR: [
        { status: { in: ['completed', 'terminated_no_show'] } },
        { status: 'cancelled', confirmedAt: { not: null } },
      ],
    },
    distinct: ['studentUserId'],
    orderBy: { studentUserId: 'asc' },
    select: { studentUserId: true },
  });
  return rows.map(({ studentUserId }) => studentUserId);
}

/**
 * The party's own enrollment of that id when it is on one of the party's tabs, else null (M3): the
 * student's active or ended, the teacher's confirmed or ended.
 */
export function listedEnrollmentOf(
  tx: Pick<Transaction, 'enrollment'>,
  enrollmentId: string,
  party: ListParty,
): Promise<ListedEnrollmentRow | null> {
  if ('studentUserId' in party) {
    return tx.enrollment.findFirst({
      where: {
        id: enrollmentId,
        studentUserId: party.studentUserId,
        OR: [
          { status: { in: ['pending_payment', 'confirmed', 'completed', 'terminated_no_show'] } },
          { status: 'cancelled', confirmedAt: { not: null } },
        ],
      },
      select: {
        id: true,
        studentUserId: true,
        teacherUserId: true,
        status: true,
        packageId: true,
        snapshotSubjectId: true,
        snapshotTrack: true,
        snapshotSessionCount: true,
        snapshotDurationMinutes: true,
        cancellationReason: true,
        slotReleasedAt: true,
        adminEndReason: true,
        programme: { select: { enrollmentId: true } },
      },
    });
  }
  return tx.enrollment.findFirst({
    where: {
      id: enrollmentId,
      teacherUserId: party.teacherUserId,
      OR: [
        { status: { in: ['confirmed', 'completed', 'terminated_no_show'] } },
        { status: 'cancelled', confirmedAt: { not: null } },
      ],
    },
    select: {
      id: true,
      studentUserId: true,
      teacherUserId: true,
      status: true,
      packageId: true,
      snapshotSubjectId: true,
      snapshotTrack: true,
      snapshotSessionCount: true,
      snapshotDurationMinutes: true,
      cancellationReason: true,
      slotReleasedAt: true,
      adminEndReason: true,
      programme: { select: { enrollmentId: true } },
    },
  });
}

/** 006:T019, T020: a programme as the enrollment reads mark it: its state and the rest's deadline. */
export interface ListedProgrammeRow {
  readonly state: ProgrammeState;
  readonly payByAt: Date | null;
}

/**
 * 006:T019, T020 (B-P4's conflict check, Q-3 (a)): of `enrollmentIds`, those that are programmes,
 * with their state and `pay_by_at`, in one statement over the primary key (`programmes.enrollment_id`),
 * bounded by the read's enrollments. The ids come from the caller's own reads (each scoped to its
 * party), so no other party's programme is read.
 */
export async function programmesAmong(
  tx: Pick<Transaction, 'programme'>,
  enrollmentIds: readonly string[],
): Promise<ReadonlyMap<string, ListedProgrammeRow>> {
  if (enrollmentIds.length === 0) return new Map();
  const rows = await tx.programme.findMany({
    where: { enrollmentId: { in: [...enrollmentIds] } },
    select: { enrollmentId: true, state: true, payByAt: true },
  });
  return new Map(
    rows.map(({ enrollmentId, state, payByAt }) => [enrollmentId, { state, payByAt }]),
  );
}

/** Of `enrollmentIds`, the teacher's own, for the sessions of the teacher's day. */
export function teacherEnrollmentsAmong(
  tx: Pick<Transaction, 'enrollment'>,
  teacherUserId: string,
  enrollmentIds: readonly string[],
): Promise<ListedEnrollmentRow[]> {
  if (enrollmentIds.length === 0) return Promise.resolve([]);
  return tx.enrollment.findMany({
    where: { teacherUserId, id: { in: [...enrollmentIds] } },
    select: {
      id: true,
      studentUserId: true,
      teacherUserId: true,
      status: true,
      packageId: true,
      snapshotSubjectId: true,
      snapshotTrack: true,
      snapshotSessionCount: true,
      snapshotDurationMinutes: true,
      cancellationReason: true,
      slotReleasedAt: true,
      adminEndReason: true,
      programme: { select: { enrollmentId: true } },
    },
  });
}

/**
 * 003:T137, T139 (FR-415): what «مطلوب منك» reads of a programme: its state, the student's `pay_by_at`
 * (the rest after the assessment, a renewal), the teacher's stored `offer_due_at` (`programme.get`
 * answers the same column) and whether it has an assessment (renewals' open renewal: `none`).
 * 006:T079 (SRS DEC-183): with `offer_closes_at`, null while the offer's time is open, and the open
 * `no_offer` item's report by the student, null for none.
 */
export interface HomeProgrammeRow {
  readonly state: ProgrammeState;
  readonly payByAt: Date | null;
  readonly offerDueAt: Date | null;
  readonly offerClosesAt: Date | null;
  readonly offerReportedAt: Date | null;
  readonly assessmentKind: AssessmentKind;
}

/** Of `enrollmentIds`, each programme's row, in one statement over the primary key. */
export async function homeProgrammesAmong(
  tx: Pick<Transaction, 'programme'>,
  enrollmentIds: readonly string[],
): Promise<ReadonlyMap<string, HomeProgrammeRow>> {
  if (enrollmentIds.length === 0) return new Map();
  const rows = await tx.programme.findMany({
    where: { enrollmentId: { in: [...enrollmentIds] }, enrollment: { deletedAt: null } },
    select: {
      enrollmentId: true,
      state: true,
      payByAt: true,
      offerDueAt: true,
      offerClosesAt: true,
      assessmentKind: true,
      enrollment: {
        select: {
          programmeRequests: {
            where: { kind: 'no_offer', status: 'open' },
            select: { reportedAt: true },
          },
        },
      },
    },
  });
  return new Map(
    rows.map(({ enrollmentId, enrollment, ...row }) => [
      enrollmentId,
      { ...row, offerReportedAt: enrollment.programmeRequests[0]?.reportedAt ?? null },
    ]),
  );
}

/** 003:T137, T139 (FR-415): an open weekly-time change waiting on the other party's answer. */
export interface OpenTimeRequestRow {
  readonly id: string;
  readonly enrollmentId: string;
  readonly answerDueAt: Date;
}

/**
 * Of `enrollmentIds`, the open requests `sentBy` sent that wait on an answer: not paused (a paused
 * request's window is stopped, `answer_due_at` empty), over `enrollment_id`'s index. A request about
 * the next month has no answer time of its own (DEC-124): its `answerDueAt` is null. At most one
 * open per enrollment (`enrollment_time_requests_one_open_key`), so bounded by the caller's own enrollments.
 */
export async function openTimeRequestsAmong(
  tx: Pick<Transaction, 'enrollmentTimeRequest'>,
  enrollmentIds: readonly string[],
  sentBy: 'student' | 'teacher',
): Promise<
  readonly (Omit<OpenTimeRequestRow, 'answerDueAt'> & { readonly answerDueAt: Date | null })[]
> {
  if (enrollmentIds.length === 0) return [];
  return tx.enrollmentTimeRequest.findMany({
    where: {
      enrollmentId: { in: [...enrollmentIds] },
      sentBy,
      state: 'open',
      pausedAt: null,
      OR: [{ answerDueAt: { not: null } }, { kind: { not: 'swap' } }],
    },
    orderBy: { id: 'asc' },
    select: { id: true, enrollmentId: true, answerDueAt: true },
  });
}
