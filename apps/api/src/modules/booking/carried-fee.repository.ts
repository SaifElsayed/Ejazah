// 006:T080 of specs/006-programme (SRS DEC-186; FR-748, FR-761 as amended; ERD §15 rule 130): booking's
// queries for the assessment's fee a student left with a teacher and did not go on from, on the caller's
// transaction. Queries only; `carried-fee.service.ts` holds the rule.
//
// Bounded: a student's programmes with one teacher are few, read by the enrollments' `student_user_id`
// index and the programmes' primary key.
import type { PackageTrack } from '@ijazah/contracts';

import type { Prisma } from '@prisma/client';

import type { Transaction } from '../../platform/db/prisma.repository.js';

/** A student and a teacher on one track. */
export interface FeePair {
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly track: PackageTrack;
}

/** The student's own ways of not going on: the offer declined, or not paid in time. */
const NOT_GONE_ON = ['offer_declined', 'offer_lapsed'] as const;

/**
 * A programme that has taken the fee it carries: open, or paid, which is its plan, written with its
 * payment (a recitation programme counts no months). The unique index's own condition (rule 130).
 */
const TAKES: Prisma.ProgrammeWhereInput = {
  OR: [{ state: { not: 'closed' } }, { paymentPlan: { not: null } }],
};

/**
 * The pair's programmes on the track whose paid assessment no package took: closed by `NOT_GONE_ON`
 * before any payment of the offer, and carried by no open or paid programme; the last closed first.
 */
export async function unusedFeesOf(
  tx: Pick<Transaction, 'programme'>,
  { studentUserId, teacherUserId, track }: FeePair,
): Promise<readonly string[]> {
  const rows = await tx.programme.findMany({
    where: {
      track,
      assessmentKind: 'paid',
      state: 'closed',
      paymentPlan: null,
      enrollment: {
        studentUserId,
        teacherUserId,
        deletedAt: null,
        cancellationReason: { in: [...NOT_GONE_ON] },
      },
      feeCarriedBy: { none: TAKES },
    },
    orderBy: [{ closedAt: 'desc' }, { enrollmentId: 'desc' }],
    select: { enrollmentId: true },
  });
  return rows.map(({ enrollmentId }) => enrollmentId);
}

/**
 * The programme whose offer took `enrollmentId`'s assessment's fee off its price, or null; the
 * administration's read. One still awaiting its offer has taken nothing off yet.
 */
export async function feeTakenByOf(
  tx: Pick<Transaction, 'programme'>,
  enrollmentId: string,
): Promise<string | null> {
  const row = await tx.programme.findFirst({
    where: { feeFromEnrollmentId: enrollmentId, state: { not: 'awaiting_offer' }, ...TAKES },
    select: { enrollmentId: true },
  });
  return row?.enrollmentId ?? null;
}

/** The fee written on a programme that still awaits its offer, in place of the one it carries (`was`). */
export async function writeCarriedFee(
  tx: Pick<Transaction, 'programme'>,
  enrollmentId: string,
  was: string | null,
  feeFrom: string | null,
): Promise<void> {
  await tx.programme.updateMany({
    where: {
      enrollmentId,
      state: 'awaiting_offer',
      assessmentKind: 'none',
      feeFromEnrollmentId: was,
    },
    data: { feeFromEnrollmentId: feeFrom },
  });
}
