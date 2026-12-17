// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-761; the conflict check's §2.2a):
// booking's query for `booking.programme.bookAgain`, on the caller's transaction. Queries only;
// `book-again.service.ts` holds the rule. 006:T046 (B-MW; SRS DEC-127, DEC-128; FR-791, FR-796): the
// pair's programmes on one track, on the same path.
//
// Bounded: a student's programmes with one teacher are few (one per package they booked with that
// teacher), read by the enrollments' `student_user_id` index and the programmes' primary key.
import type { PackageTrack } from '@ijazah/contracts';

import type { Transaction } from '../../platform/db/prisma.repository.js';

/**
 * The enrollment ids of the programmes, any kind and any state, of `studentUserId` with
 * `teacherUserId`, a soft-deleted enrollment left out, by id: the ones whose session 1 may have been
 * delivered (`assessment_needed`'s question). 006:T046 (FR-791, the owner's A1): on `track` only when
 * one is named (the ijazah track's question); none named, any track (FR-761's recitation rule,
 * unchanged).
 */
export async function pairProgrammesOf(
  tx: Pick<Transaction, 'programme'>,
  studentUserId: string,
  teacherUserId: string,
  track?: PackageTrack,
): Promise<string[]> {
  const rows = await tx.programme.findMany({
    where: {
      ...(track === undefined ? {} : { track }),
      enrollment: { studentUserId, teacherUserId, deletedAt: null },
    },
    orderBy: { enrollmentId: 'asc' },
    select: { enrollmentId: true },
  });
  return rows.map(({ enrollmentId }) => enrollmentId);
}

/** 006:T070: the reasons the approval of a teacher's wish cancels an enrollment with. */
const WISHED_REASONS = ['assessment_refused', 'programme_stopped'] as const;
/** 006:T070: the teacher's wishes; `pay_blocked` and `charge_unknown` are none of his. */
const WISHES = ['stop', 'refusal', 'no_offer'] as const;

/**
 * 006:T070 (SRS DEC-161; N4): when an administrator last closed, on his approval of the teacher's
 * wish, a programme of `studentUserId` with each of `teacherIds`, on any track; a teacher with none is
 * left out. One statement, over `pairProgrammesOf`'s indexes, read with no lock.
 */
export async function wishedClosesAmong(
  tx: Pick<Transaction, 'programme'>,
  studentUserId: string,
  teacherIds: readonly string[],
): Promise<ReadonlyMap<string, Date>> {
  if (teacherIds.length === 0) return new Map();
  const rows = await tx.programme.findMany({
    where: {
      closedAt: { not: null },
      enrollment: {
        studentUserId,
        teacherUserId: { in: [...teacherIds] },
        deletedAt: null,
        cancellationReason: { in: [...WISHED_REASONS] },
        programmeRequests: { some: { status: 'approved', kind: { in: [...WISHES] } } },
      },
    },
    orderBy: { closedAt: 'asc' },
    select: { closedAt: true, enrollment: { select: { teacherUserId: true } } },
  });
  // Ascending, so the latest stands.
  return new Map(
    rows.flatMap(({ closedAt, enrollment }) =>
      closedAt === null ? [] : [[enrollment.teacherUserId, closedAt] as const],
    ),
  );
}

/** 006:T052: one of the student's programmes with a teacher of the page. */
export interface PairProgramme {
  readonly enrollmentId: string;
  readonly teacherUserId: string;
  readonly track: PackageTrack;
}

/**
 * 006:T052 (FR-803): `pairProgrammesOf` for every teacher of a page in one statement, over the same
 * indexes: the student's programmes, any kind and any state, with one of `teacherIds`, each with its
 * teacher and its track, a soft-deleted enrollment left out, by id. Read with no lock.
 */
export async function pairProgrammesAmong(
  tx: Pick<Transaction, 'programme'>,
  studentUserId: string,
  teacherIds: readonly string[],
): Promise<PairProgramme[]> {
  if (teacherIds.length === 0) return [];
  const rows = await tx.programme.findMany({
    where: {
      enrollment: { studentUserId, teacherUserId: { in: [...teacherIds] }, deletedAt: null },
    },
    orderBy: { enrollmentId: 'asc' },
    select: { enrollmentId: true, track: true, enrollment: { select: { teacherUserId: true } } },
  });
  return rows.map(({ enrollmentId, track, enrollment }) => ({
    enrollmentId,
    teacherUserId: enrollment.teacherUserId,
    track,
  }));
}
