// T060 of specs/004-sessions/tasks.md (FR-452; research R-322, «The complaint»; data-model.md §2.7;
// ERD §15 rule 46): the `disputes` rows of `kind = absence_complaint`, each on the caller's
// transaction. Queries only: the rule (the caller the enrollment's student, the enrollment
// `confirmed`) is sessions' (`absence-complaint.service.ts` there), and the one-open rule is the
// database's (`disputes_one_open_complaint_per_enrollment_key`).
//
// No lock here: the raising holds the student's `users` row and the enrollment (kernel.md, the
// complaint row) before the insert, whose foreign keys reference the two. The read of the open
// complaint takes none: `enrollments.get` shows it, and the raising reads it in a new transaction
// after the one-open rule refused its insert, to name it in the refusal.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { isUniqueViolation } from '../../platform/db/db-errors.js';

type Client = Pick<Transaction, 'dispute'>;

/**
 * Inserts the enrollment's open complaint, raised by the student with their text and no session;
 * its id, or null when the database refuses it because one is already open. Any other refusal is
 * thrown as it is. A null leaves the transaction aborted: the caller refuses and rolls it back.
 */
export async function insertAbsenceComplaint(
  tx: Client,
  enrollmentId: string,
  studentUserId: string,
  reason: string,
): Promise<string | null> {
  try {
    const { id } = await tx.dispute.create({
      data: {
        enrollmentId,
        raisedByUserId: studentUserId,
        reason,
        kind: 'absence_complaint',
        status: 'open',
      },
      select: { id: true },
    });
    return id;
  } catch (error: unknown) {
    if (isUniqueViolation(error, 'disputes_one_open_complaint_per_enrollment_key')) return null;
    throw error;
  }
}

/**
 * The enrollment's open complaint's id, or null for none, with no lock; at most one is open
 * (rule 46). Over `disputes_one_open_complaint_per_enrollment_key`.
 */
export async function openComplaintOf(tx: Client, enrollmentId: string): Promise<string | null> {
  const row = await tx.dispute.findFirst({
    where: { enrollmentId, kind: 'absence_complaint', status: 'open' },
    select: { id: true },
  });
  return row?.id ?? null;
}

// ---------------------------------------------------------------------------------------------
// R3 004:T095 (SRS DEC-146; FR-453 as amended; the owner's Q-E1 (a) of 2026-12-14): the decided
// complaints the two parties' screens read, the administrator's note shown to both with the outcome.
// ---------------------------------------------------------------------------------------------

/** A complaint's closing: `dismissed` (the enrollment goes on) or `resolved` with its resolution. */
export interface DecidedComplaint {
  readonly complaintId: string;
  readonly status: 'resolved' | 'dismissed';
  /** `enrollment_ended` or `party_suspended` on a `resolved` one; absent on a dismissal. */
  readonly resolution?: 'enrollment_ended' | 'party_suspended' | 'compensation_ordered';
  /** The administrator's mandatory note (T060's decision). */
  readonly note: string;
  readonly decidedAt: Date;
}

/**
 * Of `enrollmentIds`, each enrollment's latest closed complaint (the greatest id, uuidv7); an
 * enrollment with none closed is absent. One read over `disputes_enrollment_id_idx`, bounded by the
 * ids asked; no lock: nothing is decided on it. A closed complaint with no note or no closing instant
 * breaks T060's closing, which writes both, and is thrown.
 */
export async function decidedComplaintsOf(
  tx: Client,
  enrollmentIds: readonly string[],
): Promise<ReadonlyMap<string, DecidedComplaint>> {
  const decided = new Map<string, DecidedComplaint>();
  if (enrollmentIds.length === 0) return decided;
  const rows = await tx.dispute.findMany({
    where: {
      enrollmentId: { in: [...new Set(enrollmentIds)] },
      kind: 'absence_complaint',
      status: { in: ['resolved', 'dismissed'] },
    },
    orderBy: [{ enrollmentId: 'asc' }, { id: 'desc' }],
    select: {
      id: true,
      enrollmentId: true,
      status: true,
      resolution: true,
      resolutionNotes: true,
      resolvedAt: true,
    },
  });
  for (const { id, enrollmentId, status, resolution, resolutionNotes, resolvedAt } of rows) {
    if (decided.has(enrollmentId)) continue;
    if (resolutionNotes === null || resolvedAt === null || status === 'open') {
      throw new Error('moderation: a closed complaint without its note or its closing instant');
    }
    decided.set(enrollmentId, {
      complaintId: id,
      status,
      ...(resolution === 'enrollment_ended' ||
      resolution === 'party_suspended' ||
      resolution === 'compensation_ordered'
        ? { resolution }
        : {}),
      note: resolutionNotes,
      decidedAt: resolvedAt,
    });
  }
  return decided;
}
