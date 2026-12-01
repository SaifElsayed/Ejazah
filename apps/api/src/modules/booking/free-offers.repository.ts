// 006:T025 and T026 of specs/006-programme (B-FA; SRS DEC-115; ERD changelog rows 86, 87, §15 rules
// 88, 89): booking's queries over its `free_assessment_offers` and the free columns of its
// `programmes`, each on the caller's transaction. Queries only: the rules and the locks are
// `free-offers.service.ts`' and `free-assessment.service.ts`'. A soft-deleted enrollment's programme
// is read through its enrollment, which the client's extension leaves out (T148).
import type { PackageTrack } from '@ijazah/contracts';

import type { Transaction } from '../../platform/db/prisma.repository.js';

type Client = Pick<Transaction, 'freeAssessmentOffer' | 'programme'>;

/** ERD `free_offer_period_mode`. */
export type FreeOfferPeriodMode = 'same_day_for_all' | 'days_from_signup' | 'none';

/** ERD `free_return_reason`. */
export type FreeReturnReason =
  | 'teacher_cancelled'
  | 'admin_cancelled'
  | 'teacher_absent'
  | 'teacher_postponed_no_time'
  // 006:T025 (the owner's Q-f5 (b)): an administrator's return by hand.
  | 'admin_returned';

/** The numbers in force at the turn-on, kept on the row as evidence only (rule 88). */
export interface FreeOfferNumbers {
  readonly count: number;
  readonly everyDays: number;
  readonly dailyCap: number;
}

/** One offer as booking reads it. */
export interface FreeOfferRow {
  readonly id: string;
  readonly track: PackageTrack;
  readonly startedAt: Date;
  readonly startedBy: string;
  readonly endsAt: Date | null;
  readonly endedAt: Date | null;
  readonly endedBy: string | null;
  readonly endReason: 'admin' | 'end_date' | null;
  readonly periodMode: FreeOfferPeriodMode;
  readonly periodDays: number | null;
  readonly startedWith: FreeOfferNumbers;
  /** B-FA lane x (Q-a2): the administrators' display names, read by the list's page alone. */
  readonly startedByName?: string;
  readonly endedByName?: string | null;
}

function offerOf(row: {
  readonly id: string;
  readonly track: PackageTrack;
  readonly startedAt: Date;
  readonly startedBy: string;
  readonly endsAt: Date | null;
  readonly endedAt: Date | null;
  readonly endedBy: string | null;
  readonly endReason: 'admin' | 'end_date' | null;
  readonly periodMode: FreeOfferPeriodMode;
  readonly periodDays: number | null;
  readonly startedWith: unknown;
}): FreeOfferRow {
  return { ...row, startedWith: row.startedWith as FreeOfferNumbers };
}

/** The track's open offer (rule 88: at most one), or null. */
export async function openOfferOf(tx: Client, track: PackageTrack): Promise<FreeOfferRow | null> {
  const row = await tx.freeAssessmentOffer.findFirst({
    where: { track, endedAt: null },
    select: {
      id: true,
      track: true,
      startedAt: true,
      startedBy: true,
      endsAt: true,
      endedAt: true,
      endedBy: true,
      endReason: true,
      periodMode: true,
      periodDays: true,
      startedWith: true,
    },
  });
  return row === null ? null : offerOf(row);
}

/** What a turn-on writes. */
export interface NewFreeOffer {
  readonly track: PackageTrack;
  readonly startedAt: Date;
  readonly startedBy: string;
  readonly endsAt: Date | null;
  readonly periodMode: FreeOfferPeriodMode;
  readonly periodDays: number | null;
  readonly startedWith: FreeOfferNumbers;
}

/** Inserts a new open offer; its row. */
export async function insertOffer(tx: Client, offer: NewFreeOffer): Promise<FreeOfferRow> {
  const row = await tx.freeAssessmentOffer.create({
    data: { ...offer, startedWith: { ...offer.startedWith } },
    select: {
      id: true,
      track: true,
      startedAt: true,
      startedBy: true,
      endsAt: true,
      endedAt: true,
      endedBy: true,
      endReason: true,
      periodMode: true,
      periodDays: true,
      startedWith: true,
    },
  });
  return offerOf(row);
}

/** How an offer ends: by an administrator (named), or at its end date (none named, rule 88). */
export type OfferEnd =
  | { readonly reason: 'admin'; readonly by: string; readonly at: Date }
  | { readonly reason: 'end_date'; readonly at: Date };

/** Ends the offer while it is open (`ended_at IS NULL`); whether it ended. */
export async function endOffer(tx: Client, id: string, end: OfferEnd): Promise<boolean> {
  const { count } = await tx.freeAssessmentOffer.updateMany({
    where: { id, endedAt: null },
    data: {
      endedAt: end.at,
      endReason: end.reason,
      endedBy: end.reason === 'admin' ? end.by : null,
    },
  });
  return count === 1;
}

/** One page of the offers, newest first by their time-ordered id; `size + 1` read. */
export async function offersPage(
  tx: Client,
  cursor: string | undefined,
  size: number,
): Promise<readonly FreeOfferRow[]> {
  const rows = await tx.freeAssessmentOffer.findMany({
    where: cursor === undefined ? {} : { id: { lt: cursor } },
    orderBy: { id: 'desc' },
    take: size + 1,
    select: {
      id: true,
      track: true,
      startedAt: true,
      startedBy: true,
      endsAt: true,
      endedAt: true,
      endedBy: true,
      endReason: true,
      periodMode: true,
      periodDays: true,
      startedWith: true,
      // B-FA lane x (Q-a2): the administrators' display names through the offer's own relations
      // (the precedent: `catalog/credential-review.repository.ts`' `reviewedByAdmin`).
      startedByAdmin: { select: { displayName: true } },
      endedByAdmin: { select: { displayName: true } },
    },
  });
  return rows.map(({ startedByAdmin, endedByAdmin, ...row }) => ({
    ...offerOf(row),
    startedByName: startedByAdmin.displayName,
    endedByName: endedByAdmin?.displayName ?? null,
  }));
}

/**
 * The open offers whose end date has passed at `at`, oldest first: at most one per track by rule 88's
 * partial unique, so the read is bounded by the tracks.
 */
export async function offersDueToEnd(
  tx: Client,
  at: Date,
): Promise<readonly { readonly id: string; readonly track: PackageTrack }[]> {
  return tx.freeAssessmentOffer.findMany({
    where: { endedAt: null, endsAt: { lte: at } },
    orderBy: { id: 'asc' },
    select: { id: true, track: true },
  });
}

/** A programme's free assessment as the corrections read it; null for no live programme. */
export interface FreeProgrammeRow {
  readonly enrollmentId: string;
  readonly track: PackageTrack;
  readonly assessmentKind: 'paid' | 'free' | 'none';
  readonly freeOfferId: string | null;
  readonly freeReturnedAt: Date | null;
  readonly freeReturnReason: FreeReturnReason | null;
}

export async function freeProgrammeOf(
  tx: Client,
  enrollmentId: string,
): Promise<FreeProgrammeRow | null> {
  return tx.programme.findFirst({
    where: { enrollmentId, enrollment: { deletedAt: null } },
    select: {
      enrollmentId: true,
      track: true,
      assessmentKind: true,
      freeOfferId: true,
      freeReturnedAt: true,
      freeReturnReason: true,
    },
  });
}

/** Returns a counted free assessment (rule 89: the instant and the reason together); whether it did. */
export async function returnFree(
  tx: Client,
  enrollmentId: string,
  at: Date,
  reason: FreeReturnReason,
): Promise<boolean> {
  const { count } = await tx.programme.updateMany({
    where: { enrollmentId, assessmentKind: 'free', freeReturnedAt: null },
    data: { freeReturnedAt: at, freeReturnReason: reason },
  });
  return count === 1;
}

/** Counts a returned free assessment again (both columns cleared); whether it did. */
export async function countFreeAgain(tx: Client, enrollmentId: string): Promise<boolean> {
  const { count } = await tx.programme.updateMany({
    where: { enrollmentId, assessmentKind: 'free', freeReturnedAt: { not: null } },
    data: { freeReturnedAt: null, freeReturnReason: null },
  });
  return count === 1;
}
