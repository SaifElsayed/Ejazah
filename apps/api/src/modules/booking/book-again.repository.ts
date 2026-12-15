// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-761; the conflict check's §2.2a):
// booking's query for `booking.programme.bookAgain`, on the caller's transaction. Queries only;
// `book-again.service.ts` holds the rule. 006:T046 (B-MW; SRS DEC-127, DEC-128; FR-791, FR-796): the
// pair's programmes on one track, and the pair's last notes on a track, on the same path.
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

/** 006:T046 (FR-796): the pair and the track whose last notes an offer booked again prefills. */
export interface NotesPair {
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly track: PackageTrack;
}

/**
 * 006:T046 (SRS DEC-128; FR-796; the owner's «موافق» on (a), owner-decisions §I 51): the notes of
 * the pair's programme on `track` with the latest offer whose notes are set, a soft-deleted
 * enrollment left out; null when there is none. Notes of the other track are never read.
 */
export async function pairLastNotesOf(
  tx: Pick<Transaction, 'programme'>,
  { studentUserId, teacherUserId, track }: NotesPair,
): Promise<string | null> {
  const row = await tx.programme.findFirst({
    where: {
      track,
      assessmentNotes: { not: null },
      offeredAt: { not: null },
      enrollment: { studentUserId, teacherUserId, deletedAt: null },
    },
    orderBy: [{ offeredAt: 'desc' }, { enrollmentId: 'desc' }],
    select: { assessmentNotes: true },
  });
  return row?.assessmentNotes ?? null;
}
