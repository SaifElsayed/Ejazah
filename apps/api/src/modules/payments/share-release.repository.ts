// 003:T105 (ADR 0025 D2, SRS DEC-81, DEC-89; ERD §7, §15 rules 62 to 64): the queries of the releases
// of a teacher's share, over payments' own tables (`payments`, `teacher_share_releases`, R-API-6).
// Every read is bounded: a page of `take` rows in id order, or the rows of the enrollments asked.
//
// THE WRITE IS ONCE BY THE DATABASE. A due release is inserted `ON CONFLICT DO NOTHING` on the unique
// `(enrollment_id, milestone)` (rule 62, Prisma's `skipDuplicates`), so two sweeps at once, or a sweep
// run twice, write one row; the insert answers only the rows it wrote, for the sweep's one log line
// each. The mark is one conditional update `WHERE marked_at IS NULL` (rule 63's pair set together),
// so two marks at once mark once: the second updates nothing.
//
// 006:T032 (B-FA; SRS DEC-120; the owner's (b); the review session's amendments 1 and 2; ERD §15 rules
// 62 as amended and 94): a cancelled excused release is invisible to every read of the releases
// (`releasesOf`, `releasesAfter`: the due lists, the teacher's dues, the totals, the case amount's
// releases already made, the sweep's written ones), its history the audit row's; `releaseById`
// answers it with its cancel's instant, so a mark or a cancel refuses it by name. The mark's
// conditional update adds `cancelled_at IS NULL`; the cancel is one conditional update `WHERE
// milestone = 'dropout_excused' AND marked_at IS NULL AND cancelled_at IS NULL`, so a cancel and a
// mark at once: exactly one wins, the second updating nothing.
import type { ShareReleaseMilestone } from '@ijazah/contracts';
import { type Money, type Piasters, piasters, toPlainNumber } from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { keyShareRows, lockRows } from '../../platform/db/row-lock.js';
import { orderMoneyOf, type OrderRefund, refundOf } from './order-refund.js';

type Client = Pick<Transaction, 'payment' | 'teacherShareRelease'>;

/** The statuses of an order the gateway was paid on (a refunded one included, T102). */
const PAID_STATUSES = ['paid', 'refunded'] as const;

/** 006:T063: a refund recorded on an order; in its currency alone while its pounds are not known. */
const REFUNDED = {
  OR: [{ refundedPiasters: { gt: 0n } }, { refundedMinor: { gt: 0n } }],
};

/** An order that carries a teacher's share. */
export interface ShareOrderRow {
  readonly paymentId: string;
  readonly enrollmentId: string;
  /** 006:T011 (R-502): what the order pays for. */
  readonly kind: 'package' | 'assessment' | 'rest_in_full' | 'instalment';
  /** 006:T012: an `instalment` order's month; null on any other. */
  readonly instalmentMonth: number | null;
  /** 006:T011: the pounds the order brought; 006:T062 (FR-813): null while they are not known. */
  readonly paid_piasters: Piasters | null;
  readonly share_piasters: Piasters | null;
  /** 006:T062 (FR-814): the platform's addition on the order. */
  readonly topup_piasters: Piasters;
  readonly sharePercent: number;
  readonly halfPercent: number | null;
  /** The order's refunded total (T102), against its price (006:T063); null for none. */
  readonly refund: OrderRefund | null;
  /** 006:T014 (Q-5 (a)): when the confirm step processed the order; null while it has not. */
  readonly processedAt?: Date | null;
  /** 006:T065 (FR-817): what the student was charged, for the administrator alone. */
  readonly charged?: Money;
}

/** A release as written. */
export interface ReleaseRow {
  readonly id: string;
  readonly enrollmentId: string;
  readonly teacherUserId: string;
  readonly milestone: ShareReleaseMilestone;
  readonly amount_piasters: Piasters;
  /** 006:T062 (FR-814): the platform's addition in the amount. */
  readonly topup_piasters: Piasters;
  readonly dueAt: Date;
  readonly markedAt: Date | null;
  /** 003:T127 (ERD §15 rule 83): the refund share an end release took off; 0 on every other. */
  readonly refundTakenOff_piasters: Piasters;
}

/** A release to write once it falls due. */
export interface DueRelease {
  readonly enrollmentId: string;
  readonly teacherUserId: string;
  readonly milestone: ShareReleaseMilestone;
  readonly amount_piasters: Piasters;
  readonly topup_piasters: Piasters;
  readonly dueAt: Date;
  /** 003:T127: written with the row (rule 83 refuses it on a milestone that is no end). */
  readonly refundTakenOff_piasters: Piasters;
}

interface SelectedOrder {
  readonly id: string;
  readonly enrollmentId: string;
  readonly kind: ShareOrderRow['kind'];
  readonly instalmentMonth: number | null;
  readonly grossPiasters: bigint | null;
  readonly teacherSharePiasters: bigint | null;
  readonly teacherTopupPiasters: bigint;
  readonly teacherShareRatePercent: number | null;
  readonly halfReleaseRatePercent: number | null;
  readonly refundedPiasters: bigint;
  readonly refundedMinor: bigint;
  readonly currency: string;
  readonly chargedMinor: bigint;
  readonly instalmentFeeMinor: bigint;
  readonly confirmedAt: Date | null;
}

/** A column's amount, null as the column is. */
function knownAmount(column: bigint | null): Piasters | null {
  return column === null ? null : piasters(Number(column));
}

/**
 * An order read with a share, or null for one created before the commission (rule 52's pair). 006:T062
 * (FR-813): one whose pounds are not known yet has none of either amount, and says so.
 */
function shareOrderOf(row: SelectedOrder): ShareOrderRow | null {
  if (row.teacherShareRatePercent === null) return null;
  const money = orderMoneyOf(row);
  return {
    paymentId: row.id,
    enrollmentId: row.enrollmentId,
    kind: row.kind,
    instalmentMonth: row.instalmentMonth,
    paid_piasters: knownAmount(row.grossPiasters),
    share_piasters: knownAmount(row.teacherSharePiasters),
    topup_piasters: piasters(Number(row.teacherTopupPiasters)),
    sharePercent: row.teacherShareRatePercent,
    halfPercent: row.halfReleaseRatePercent,
    refund: refundOf(money, knownAmount(row.grossPiasters)),
    processedAt: row.confirmedAt,
    charged: money.charged,
  };
}

interface SelectedRelease {
  readonly id: string;
  readonly enrollmentId: string;
  readonly teacherUserId: string;
  readonly milestone: ShareReleaseMilestone;
  readonly amountPiasters: bigint;
  readonly topupPiasters: bigint;
  readonly dueAt: Date;
  readonly markedAt: Date | null;
  readonly refundTakenOffPiasters: bigint;
}

function releaseOf(row: SelectedRelease): ReleaseRow {
  return {
    id: row.id,
    enrollmentId: row.enrollmentId,
    teacherUserId: row.teacherUserId,
    milestone: row.milestone,
    amount_piasters: piasters(Number(row.amountPiasters)),
    topup_piasters: piasters(Number(row.topupPiasters)),
    dueAt: row.dueAt,
    markedAt: row.markedAt,
    refundTakenOff_piasters: piasters(Number(row.refundTakenOffPiasters)),
  };
}

/**
 * A page of the paid orders with something of the teacher's in them, after `after` in id order: the
 * sweep's candidates. Over the primary key. 006:T062: a share above nothing or not known yet, or the
 * platform's addition alone.
 */
export async function shareOrdersAfter(
  tx: Client,
  after: string | undefined,
  take: number,
): Promise<readonly ShareOrderRow[]> {
  const rows = await tx.payment.findMany({
    where: {
      status: { in: [...PAID_STATUSES] },
      teacherShareRatePercent: { not: null },
      OR: [
        { teacherSharePiasters: null },
        { teacherSharePiasters: { gt: 0n } },
        { teacherTopupPiasters: { gt: 0n } },
      ],
      ...(after === undefined ? {} : { id: { gt: after } }),
    },
    orderBy: { id: 'asc' },
    take,
    select: {
      id: true,
      enrollmentId: true,
      kind: true,
      instalmentMonth: true,
      confirmedAt: true,
      grossPiasters: true,
      teacherSharePiasters: true,
      teacherTopupPiasters: true,
      teacherShareRatePercent: true,
      halfReleaseRatePercent: true,
      refundedPiasters: true,
      refundedMinor: true,
      currency: true,
      chargedMinor: true,
      instalmentFeeMinor: true,
    },
  });
  return rows.flatMap((row) => shareOrderOf(row) ?? []);
}

/**
 * Of `enrollmentIds`, each one's paid orders with a share, oldest first by the time-ordered id
 * (006:T011, R-512: a programme's assessment, its rest or its months). A package's share is its
 * first (Q-B1-10 (a): the one that confirmed it; a duplicate is refunded through its own case).
 * Over `payments_enrollment_id_idx`, bounded by the enrollments asked and their orders.
 */
export async function shareOrdersOf(
  tx: Client,
  enrollmentIds: readonly string[],
): Promise<ReadonlyMap<string, readonly ShareOrderRow[]>> {
  const byEnrollment = new Map<string, ShareOrderRow[]>();
  if (enrollmentIds.length === 0) return byEnrollment;
  const rows = await tx.payment.findMany({
    where: {
      enrollmentId: { in: [...enrollmentIds] },
      status: { in: [...PAID_STATUSES] },
      teacherShareRatePercent: { not: null },
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      enrollmentId: true,
      kind: true,
      instalmentMonth: true,
      confirmedAt: true,
      grossPiasters: true,
      teacherSharePiasters: true,
      teacherTopupPiasters: true,
      teacherShareRatePercent: true,
      halfReleaseRatePercent: true,
      refundedPiasters: true,
      refundedMinor: true,
      currency: true,
      chargedMinor: true,
      instalmentFeeMinor: true,
    },
  });
  for (const row of rows) {
    const order = shareOrderOf(row);
    if (order === null) continue;
    const orders = byEnrollment.get(order.enrollmentId);
    if (orders === undefined) byEnrollment.set(order.enrollmentId, [order]);
    else orders.push(order);
  }
  return byEnrollment;
}

/** A paid order of an offer: when the payment came, and whether the confirm step has settled it. */
export interface OfferPaid {
  readonly enrollmentId: string;
  readonly paidAt: Date;
  readonly settled: boolean;
}

/**
 * 003:T149 as amended (SRS DEC-182): the paid orders of the offers of `enrollmentIds`, each with when
 * the gateway's word that it was paid arrived (`payment_events.received_at`), so a worker that was away
 * makes no payment late (PR #186 r2 m1); an order of 0, at a 100 % discount, has no such event and was
 * paid as it was confirmed. One the gateway refunded whole was paid back and is none, though its
 * subscription was not ended. Over `payments_enrollment_id_idx`.
 */
export async function offersPaidAmong(
  tx: Client,
  enrollmentIds: readonly string[],
): Promise<readonly OfferPaid[]> {
  if (enrollmentIds.length === 0) return [];
  const rows = await tx.payment.findMany({
    where: {
      enrollmentId: { in: [...enrollmentIds] },
      kind: { in: ['rest_in_full', 'instalment'] },
      status: 'paid',
    },
    select: {
      enrollmentId: true,
      confirmedAt: true,
      events: {
        where: { eventType: 'paid' },
        orderBy: { receivedAt: 'asc' },
        take: 1,
        select: { receivedAt: true },
      },
    },
  });
  return rows.flatMap(({ enrollmentId, confirmedAt, events }) => {
    const paidAt = events[0]?.receivedAt ?? confirmedAt;
    return paidAt === null ? [] : [{ enrollmentId, paidAt, settled: confirmedAt !== null }];
  });
}

/** A page of the orders with a refund recorded and a share, after `after` in id order. */
export async function refundedShareOrdersAfter(
  tx: Client,
  after: string | undefined,
  take: number,
): Promise<readonly ShareOrderRow[]> {
  const rows = await tx.payment.findMany({
    where: {
      ...REFUNDED,
      teacherShareRatePercent: { not: null },
      ...(after === undefined ? {} : { id: { gt: after } }),
    },
    orderBy: { id: 'asc' },
    take,
    select: {
      id: true,
      enrollmentId: true,
      kind: true,
      instalmentMonth: true,
      confirmedAt: true,
      grossPiasters: true,
      teacherSharePiasters: true,
      teacherTopupPiasters: true,
      teacherShareRatePercent: true,
      halfReleaseRatePercent: true,
      refundedPiasters: true,
      refundedMinor: true,
      currency: true,
      chargedMinor: true,
      instalmentFeeMinor: true,
    },
  });
  return rows.flatMap((row) => shareOrderOf(row) ?? []);
}

/** Of `enrollmentIds`, the orders with a refund recorded and a share, in id order. */
export async function refundedShareOrdersOf(
  tx: Client,
  enrollmentIds: readonly string[],
): Promise<readonly ShareOrderRow[]> {
  if (enrollmentIds.length === 0) return [];
  const rows = await tx.payment.findMany({
    where: {
      enrollmentId: { in: [...enrollmentIds] },
      ...REFUNDED,
      teacherShareRatePercent: { not: null },
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      enrollmentId: true,
      kind: true,
      instalmentMonth: true,
      confirmedAt: true,
      grossPiasters: true,
      teacherSharePiasters: true,
      teacherTopupPiasters: true,
      teacherShareRatePercent: true,
      halfReleaseRatePercent: true,
      refundedPiasters: true,
      refundedMinor: true,
      currency: true,
      chargedMinor: true,
      instalmentFeeMinor: true,
    },
  });
  return rows.flatMap((row) => shareOrderOf(row) ?? []);
}

/** Of `enrollmentIds`, their written releases, in id order; over the unique's leading column. */
export async function releasesOf(
  tx: Client,
  enrollmentIds: readonly string[],
): Promise<readonly ReleaseRow[]> {
  if (enrollmentIds.length === 0) return [];
  const rows = await tx.teacherShareRelease.findMany({
    // 006:T032: a cancelled excused release is no release (rule 94).
    where: { enrollmentId: { in: [...enrollmentIds] }, cancelledAt: null },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      enrollmentId: true,
      teacherUserId: true,
      milestone: true,
      amountPiasters: true,
      topupPiasters: true,
      dueAt: true,
      markedAt: true,
      refundTakenOffPiasters: true,
    },
  });
  return rows.map(releaseOf);
}

/** 003:T142: a release marked paid, as «وصلك» reads it. */
export type PaidReleaseRow = Omit<ReleaseRow, 'markedAt'> & { readonly markedAt: Date };

/** 003:T142: where a page of «وصلك» starts: after this row's paid instant and id. */
export interface PaidCursor {
  readonly markedAt: Date;
  readonly id: string;
}

/**
 * 003:T142 (FR-419; SRS DEC-134, DEC-89 as amended): a page of one teacher's releases marked paid,
 * newest paid first and then by id, after `after`'s pair (a keyset, so a tie on the instant neither
 * repeats nor skips a row), `take` rows. Only `teacherUserId`'s own rows, over the indexed
 * `teacher_user_id` (ERD §7: "for the per-teacher lists"); bounded by `take`; no lock. A cancelled
 * row is never marked (rule 94); the clause holds it out as every read of the releases does.
 */
export async function paidReleasesOfTeacher(
  tx: Client,
  teacherUserId: string,
  { after, take }: { readonly after?: PaidCursor; readonly take: number },
): Promise<readonly PaidReleaseRow[]> {
  const rows = await tx.teacherShareRelease.findMany({
    where: {
      teacherUserId,
      markedAt: { not: null },
      cancelledAt: null,
      ...(after === undefined
        ? {}
        : {
            OR: [
              { markedAt: { lt: after.markedAt } },
              { markedAt: after.markedAt, id: { lt: after.id } },
            ],
          }),
    },
    orderBy: [{ markedAt: 'desc' }, { id: 'desc' }],
    take,
    select: {
      id: true,
      enrollmentId: true,
      teacherUserId: true,
      milestone: true,
      amountPiasters: true,
      topupPiasters: true,
      dueAt: true,
      markedAt: true,
      refundTakenOffPiasters: true,
    },
  });
  return rows.flatMap((row) => {
    const { markedAt, ...rest } = releaseOf(row);
    return markedAt === null ? [] : [{ ...rest, markedAt }];
  });
}

/** A page of every written release, after `after` in id order: the payouts list's figures. */
export async function releasesAfter(
  tx: Client,
  after: string | undefined,
  take: number,
): Promise<readonly ReleaseRow[]> {
  const rows = await tx.teacherShareRelease.findMany({
    // 006:T032: a cancelled excused release is no release (rule 94).
    where: after === undefined ? { cancelledAt: null } : { id: { gt: after }, cancelledAt: null },
    orderBy: { id: 'asc' },
    take,
    select: {
      id: true,
      enrollmentId: true,
      teacherUserId: true,
      milestone: true,
      amountPiasters: true,
      topupPiasters: true,
      dueAt: true,
      markedAt: true,
      refundTakenOffPiasters: true,
    },
  });
  return rows.map(releaseOf);
}

/**
 * Writes the due releases, each at most once (rule 62, `ON CONFLICT DO NOTHING`); answers the rows
 * this call wrote, none of those another write had already made.
 *
 * T005 rule 2 (PR #149's review, round 1, Major 1; kernel.md, the sweep's insert row): the rows'
 * foreign keys key-share the enrollment before the account, so the teachers' accounts are
 * key-shared first, one call in id order, as the video webhook's participant event does; the
 * insert's own key-share on the enrollment then comes after the account, in the one order.
 */
export async function insertDueReleases(
  tx: Transaction,
  releases: readonly DueRelease[],
): Promise<readonly ReleaseRow[]> {
  if (releases.length === 0) return [];
  const teachers = [...new Set(releases.map(({ teacherUserId }) => teacherUserId))].toSorted();
  await keyShareRows(tx, 'users', teachers);
  const rows = await tx.teacherShareRelease.createManyAndReturn({
    data: releases.map(
      ({
        enrollmentId,
        teacherUserId,
        milestone,
        amount_piasters,
        topup_piasters,
        dueAt,
        refundTakenOff_piasters,
      }) => ({
        enrollmentId,
        teacherUserId,
        milestone,
        amountPiasters: BigInt(toPlainNumber(amount_piasters)),
        topupPiasters: BigInt(toPlainNumber(topup_piasters)),
        dueAt,
        refundTakenOffPiasters: BigInt(toPlainNumber(refundTakenOff_piasters)),
      }),
    ),
    skipDuplicates: true,
    select: {
      id: true,
      enrollmentId: true,
      teacherUserId: true,
      milestone: true,
      amountPiasters: true,
      topupPiasters: true,
      dueAt: true,
      markedAt: true,
      refundTakenOffPiasters: true,
    },
  });
  return rows.map(releaseOf);
}

/** 006:T032: a release as a mark or a cancel reads it, with its cancel's instant. */
export type CheckedRelease = ReleaseRow & { readonly cancelledAt: Date | null };

/** The release of that id, a cancelled one included, or null. */
export async function releaseById(tx: Client, releaseId: string): Promise<CheckedRelease | null> {
  const row = await tx.teacherShareRelease.findUnique({
    where: { id: releaseId },
    select: {
      id: true,
      enrollmentId: true,
      teacherUserId: true,
      milestone: true,
      amountPiasters: true,
      topupPiasters: true,
      dueAt: true,
      markedAt: true,
      refundTakenOffPiasters: true,
      cancelledAt: true,
    },
  });
  return row === null ? null : { ...releaseOf(row), cancelledAt: row.cancelledAt };
}

/** A mark: who, when, and 006:T065 the amount the administrator saw. */
export interface ReleaseMark {
  readonly releaseId: string;
  readonly adminId: string;
  readonly at: Date;
  readonly amount_piasters?: Piasters;
}

/**
 * Marks the release executed in the gateway's dashboard: `marked_at` and `marked_by_admin_id`
 * together (rule 63), only while unmarked. 006:T065 (FR-813): and only while it holds the amount the
 * administrator saw, where one is named: a correction rewrites an unmarked release, and the update's
 * own condition is judged again on the row it waited for. Answers the row as marked, or null.
 */
export async function markRelease(
  tx: Client,
  { releaseId, adminId, at, amount_piasters }: ReleaseMark,
): Promise<ReleaseRow | null> {
  const [row] = await tx.teacherShareRelease.updateManyAndReturn({
    where: {
      id: releaseId,
      markedAt: null,
      // 006:T032 (the review session's amendment 1): never a cancelled one.
      cancelledAt: null,
      ...(amount_piasters === undefined ? {} : { amountPiasters: BigInt(amount_piasters) }),
    },
    data: { markedAt: at, markedByAdminId: adminId },
    select: {
      id: true,
      enrollmentId: true,
      teacherUserId: true,
      milestone: true,
      amountPiasters: true,
      topupPiasters: true,
      dueAt: true,
      markedAt: true,
      refundTakenOffPiasters: true,
    },
  });
  return row === undefined ? null : releaseOf(row);
}

/**
 * Undoes a mark made in error (DEC-89, the owner of 2026-11-18): `marked_at` and
 * `marked_by_admin_id` cleared together (rule 63), only while marked, so the release is due again.
 * True when this call cleared it.
 */
export async function unmarkRelease(tx: Client, releaseId: string): Promise<boolean> {
  const { count } = await tx.teacherShareRelease.updateMany({
    where: { id: releaseId, markedAt: { not: null } },
    data: { markedAt: null, markedByAdminId: null },
  });
  return count === 1;
}

/**
 * 006:T062 (FR-813): an unmarked release's amounts written again, after the pounds of an order were
 * corrected; one conditional update, so it and a mark at once: exactly one wins. True when this call
 * wrote them. The caller holds the enrollment's row, so no sweep writes a release meanwhile.
 */
export async function rewriteRelease(
  tx: Client,
  releaseId: string,
  {
    amount_piasters,
    topup_piasters,
    refundTakenOff_piasters,
  }: Pick<DueRelease, 'amount_piasters' | 'topup_piasters' | 'refundTakenOff_piasters'>,
): Promise<boolean> {
  const { count } = await tx.teacherShareRelease.updateMany({
    where: { id: releaseId, markedAt: null, cancelledAt: null },
    data: {
      amountPiasters: BigInt(amount_piasters),
      topupPiasters: BigInt(topup_piasters),
      refundTakenOffPiasters: BigInt(refundTakenOff_piasters),
    },
  });
  return count === 1;
}

/** 006:T032: an excused release to write, due at once. */
export interface NewExcusedRelease {
  readonly enrollmentId: string;
  readonly teacherUserId: string;
  readonly amount_piasters: Piasters;
  /** 003:T147 (DEC-160): the part of the amount the platform adds, the discount it bears. */
  readonly topup_piasters: Piasters;
  /** The add's instant, the database's clock: due at once. */
  readonly dueAt: Date;
}

/**
 * 006:T032 (kernel.md, `payouts.addExcused`'s row; T005's rule 2): the teacher's account key-shared,
 * then the enrollment's row `FOR UPDATE`, the account before the enrollment as every path takes them,
 * so two adds on one enrollment run one after the other and the second reads the first's row.
 */
export async function lockForExcuse(
  tx: Transaction,
  {
    teacherUserId,
    enrollmentId,
  }: { readonly teacherUserId: string; readonly enrollmentId: string },
): Promise<void> {
  await keyShareRows(tx, 'users', [teacherUserId]);
  await lockRows(tx, 'enrollments', [enrollmentId]);
}

/**
 * 006:T032 (SRS DEC-120): writes an excused release, `dropout_excused`, due at the add's instant. The
 * caller holds the enrollment's lock and has found no live one; the partial unique of rule 94 is the
 * database's own guard.
 */
export async function insertExcusedRelease(
  tx: Client,
  { enrollmentId, teacherUserId, amount_piasters, topup_piasters, dueAt }: NewExcusedRelease,
): Promise<ReleaseRow> {
  const row = await tx.teacherShareRelease.create({
    data: {
      enrollmentId,
      teacherUserId,
      milestone: 'dropout_excused',
      amountPiasters: BigInt(toPlainNumber(amount_piasters)),
      topupPiasters: BigInt(toPlainNumber(topup_piasters)),
      dueAt,
    },
    select: {
      id: true,
      enrollmentId: true,
      teacherUserId: true,
      milestone: true,
      amountPiasters: true,
      topupPiasters: true,
      dueAt: true,
      markedAt: true,
      refundTakenOffPiasters: true,
    },
  });
  return releaseOf(row);
}

/** 006:T032: an excused release's cancel. */
export interface ExcusedCancel {
  readonly releaseId: string;
  readonly adminId: string;
  readonly at: Date;
  readonly reason: string;
}

/**
 * 006:T032 (the owner's (b); ERD §15 rule 94): cancels an unmarked excused release, its three columns
 * together; one conditional update, so it and a mark at once: exactly one wins. True when this call
 * cancelled it.
 */
export async function cancelExcusedRelease(
  tx: Client,
  { releaseId, adminId, at, reason }: ExcusedCancel,
): Promise<boolean> {
  const { count } = await tx.teacherShareRelease.updateMany({
    where: { id: releaseId, milestone: 'dropout_excused', markedAt: null, cancelledAt: null },
    data: { cancelledAt: at, cancelledByAdminId: adminId, cancelReason: reason },
  });
  return count === 1;
}

/** 004:T102: a page of the releases neither marked nor cancelled (rule 94), after `after` in id order. */
export async function unmarkedReleasesAfter(
  tx: Client,
  after: string | undefined,
  take: number,
): Promise<readonly Pick<ReleaseRow, 'id' | 'enrollmentId' | 'milestone' | 'dueAt'>[]> {
  return tx.teacherShareRelease.findMany({
    where: {
      markedAt: null,
      cancelledAt: null,
      ...(after === undefined ? {} : { id: { gt: after } }),
    },
    orderBy: { id: 'asc' },
    take,
    select: { id: true, enrollmentId: true, milestone: true, dueAt: true },
  });
}
