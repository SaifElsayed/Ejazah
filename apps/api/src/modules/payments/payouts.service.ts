// 003:T105 (ADR 0025 D2, SRS DEC-81, DEC-89; the notes under T105, Q-6 as revised): the reads of the
// releases of a teacher's share and the administrator's mark. Nothing here moves money or calls the
// gateway (N1): the mark records that an administrator executed a release in the gateway's dashboard.
//
// ROWS. A written release is `due` until marked, then `paid` with the mark's date. A release the
// rules owe and the sweep has not written is `held` with when it would fall due, or `due` (no id
// yet) between its due instant and the sweep's next run. «عليه» is each order with a refund recorded:
// the refund as recorded and the teacher's share of it (`refundShareOf`, T104's rounding up), with
// the enrollment's closing case when one closed it.
//
// THE TEACHER («مستحقاتي», `teacher.dues.get`): his own enrollments only, read through booking's
// `enrollmentIdsOfTeacher` for the caller's id from the session; no order, enrollment or student id
// and no name in the answer.
//
// THE ADMINISTRATOR («تحويلات المعلمين»). `list`: the figures of every teacher with a release
// written or owed or a refund on his orders, computed over every paid order with a share and every
// written release, read in pages of `admin_list_page_size` (each read bounded; the whole scan grows with
// the orders, re-checked at Phase 6's load pass, a follow-up). The teachers with something due first,
// the oldest due first, then by id; pages of `admin_list_page_size` after a teacher's id. `get`: one
// teacher's rows with the order and the student behind each, and his payout account masked.
// `mark`: keyed (`payouts.mark`, `runOn` on the call's transaction); one conditional update `WHERE
// marked_at IS NULL`, so two marks at once mark once; an unknown release is refused `NOT_FOUND`, one
// already marked `CONFLICT` (Q-B1-11); each refusal and the mark log one line of ids and a reason.
//
// 006:T032 (B-FA; SRS DEC-120, FR-762; the owner's «ب» on DEC-119's excuse and his (b), 2026-12-01):
// `addExcused`, an excused release on a recitation teacher's dropout, at most the cap (`excusedCapOf`),
// one live per enrollment, due at once; `cancelExcused`, an unmarked one cancelled, the row kept. A mark
// of a cancelled one is refused `cancelled`. Each refusal and each write log one line of ids and a
// reason; the amounts and the reasons are the audit entries'. Nothing moves money.
import type {
  PayoutDeduction,
  PayoutFigures,
  PayoutRelease,
  PayoutsGetOutput,
  PayoutsListInput,
  PayoutsListItem,
  PayoutsListOutput,
  PayoutsAddExcusedInput,
  PayoutsCancelExcusedInput,
  PayoutsMarkInput,
  PayoutsUnmarkInput,
} from '@ijazah/contracts/admin';
import type {
  ShareReleaseMilestone,
  ShareReleaseState,
  TeacherDuesGetOutput,
  TeacherDuesPaidInput,
  TeacherDuesPaidOutput,
} from '@ijazah/contracts';
import { TEACHER_DUES_PAID_PAGE_SIZE } from '@ijazah/contracts';
import {
  isPiasters,
  lowest,
  type Piasters,
  piasters,
  shareLeft,
  sumOf,
  toPlainNumber,
} from '@ijazah/money';
import { localDateIn, startOfLocalDay } from '@ijazah/time';
import { z } from 'zod';

import type { ColumnCipher } from '../../platform/crypto/encryption.js';
import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { OrderRefund } from './order-refund.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { enrollmentIdsOfTeacher } from '../booking/index.js';
import type { EnrollmentCase } from '../moderation/index.js';
import { displayNamesOf, payoutRecipientOf } from '../identity/index.js';
import { createReceivedAmounts, type ReceivedAmounts } from './received-amount.service.js';
import {
  type CheckedRelease,
  type ExcusedCancel,
  cancelExcusedRelease,
  insertExcusedRelease,
  lockForExcuse,
  markRelease,
  type NewExcusedRelease,
  unmarkRelease,
  type PaidCursor,
  type PaidReleaseRow,
  paidReleasesOfTeacher,
  type ReleaseMark,
  type ReleaseRow,
  releaseById,
  releasesAfter,
  refundedShareOrdersAfter,
  refundedShareOrdersOf,
  type ShareOrderRow,
  shareOrdersAfter,
} from './share-release.repository.js';
import {
  awaitedOrdersOf,
  END_RELEASES,
  excusedAddOf,
  isProgramme,
  plannedReleases,
  type RefundPart,
  refundPartsOf,
  refundShareOf,
  type ReleaseOrder,
  withheldBy,
} from './share-release.rules.js';
import {
  type EnrollmentReleases,
  releaseReads,
  type ReleaseReads,
  releasesAmong,
  windowHoursOf,
} from './share-release.service.js';

/** The page size of every admin list (SRS §3.14, FR-412). */
const LIST_PAGE_SIZE_SETTING = 'admin_list_page_size';
const positiveWhole = z.int().positive();

/** The month «paid this month» counts in (Q-B1-9 (a)): the platform's market's calendar month. */
export const PAYOUT_MONTH_ZONE = 'Africa/Cairo';

/**
 * The masked payout account shows its reference's last characters only, as many as the mask's dots
 * (Q-B1-8 (a): four), so no length is written as a literal (the magic-number gate, FR-034).
 */
const MASK = '••••';

const MARK_SCOPE = 'payouts.mark';
const UNMARK_SCOPE = 'payouts.unmark';
const ADD_EXCUSED_SCOPE = 'payouts.addExcused';
const CANCEL_EXCUSED_SCOPE = 'payouts.cancelExcused';

/** 006:T032: why an excused release's add or cancel, or a mark of a cancelled one, was refused. */
type ExcusedRefusal =
  | 'amount_invalid'
  | 'not_recitation'
  | 'not_teacher_dropout'
  | 'excused_live'
  // 006:T062 (FR-813): what the sessions taken brought is not recorded yet.
  | 'egp_awaited'
  | 'above_cap'
  | 'not_excused'
  // 006:T065 (FR-813): the release holds another amount than the one the administrator saw.
  | 'amount_changed'
  // 003:T120: a matter is open on its enrollment, or the teacher left the ijazah programme.
  | 'waits_for_case'
  | 'withdrawn'
  | 'cancelled';

/** 006:T018 (FU-E1): a paid order a release draws from, and the amount from it. */
export interface ReleaseDraw {
  readonly paymentId: string;
  readonly amount_piasters: Piasters;
  /** 006:T062 (FR-814): the platform's addition in it, paid outside the gateway. */
  readonly topup_piasters: Piasters;
}

/** One release of an enrollment as both pages read it. */
export interface ReleaseLine {
  readonly releaseId?: string;
  readonly enrollmentId: string;
  readonly paymentId: string;
  readonly teacherUserId: string;
  readonly studentUserId: string;
  readonly part: ShareReleaseMilestone;
  /** 006:T062 (FR-813): null while what an order it rests on brought is not known; never shown as 0. */
  readonly amount_piasters: Piasters | null;
  /** 006:T062 (FR-814): the platform's addition in the amount. */
  readonly topup_piasters: Piasters;
  readonly state: ShareReleaseState;
  readonly fallsDueAt?: Date;
  readonly waitsForCase: boolean;
  /** 003:T120 (DEC-85): never to be paid: the teacher left the ijazah programme before it was. */
  readonly withdrawn?: true;
  readonly paidAt?: Date;
  /** 003:T149 (DEC-162): what an end left with the platform for the absences after the last lesson. */
  readonly absences_piasters: Piasters;
  /** 006:T018 (FU-E1): the paid orders it draws from, in the order drawn, with the amount from each. */
  readonly orders: readonly ReleaseDraw[];
}

/**
 * 006:T018 (FU-E1 (a), Q-f5 (a), the owners' «موافق» of 2026-11-23 and 2026-11-24): the orders each of
 * `amounts` draws from, in order. A programme's releases draw the shares of the orders its shares
 * count (`awaitedOrdersOf`: a duplicate month is the `duplicate_payment` case's, Q-5 (a)) oldest
 * first, each order less what the releases before took from it; a package's release draws its one
 * order. Offer 10,000 EGP over 10 months, fee 500 EGP, 70 %: the half, 1,837.50, draws 350 + 700 + 700
 * + 87.50; the end, 5,512.50, draws 612.50 + 700 × 7. All arithmetic is `packages/money`'s.
 */
function drawsOf(
  facts: EnrollmentReleases['facts'],
  releases: readonly Pick<ReleaseLine, 'amount_piasters' | 'topup_piasters'>[],
): readonly (readonly ReleaseDraw[])[] {
  const { paymentId } = facts.order;
  // 006:T062 (FR-814): the share and the addition draw each from the orders' own.
  const added = releases.map(({ topup_piasters }) => topup_piasters);
  const shared = releases.map(({ amount_piasters, topup_piasters }) =>
    amount_piasters === null
      ? piasters(0)
      : shareLeft(amount_piasters, [topup_piasters], piasters(0)),
  );
  const drawn = (amounts: readonly Piasters[], of: (order: ReleaseOrder) => Piasters) =>
    isProgramme(facts)
      ? drawnInOrder(awaitedOrdersOf(facts.orders), amounts, of)
      : amounts.map((amount_piasters) => new Map([[paymentId, amount_piasters]]));
  const shares = drawn(shared, ({ share_piasters }) => share_piasters ?? piasters(0));
  const additions = drawn(added, ({ topup_piasters }) => topup_piasters);
  return releases.map(({ amount_piasters }, index) => {
    // A release not known yet draws nothing so far.
    if (amount_piasters === null) return [];
    const share = shares[index] ?? new Map<string, Piasters>();
    const addition = additions[index] ?? new Map<string, Piasters>();
    return facts.orders.flatMap((order) => {
      const topup_piasters = addition.get(order.paymentId) ?? piasters(0);
      const drawn_piasters = sumOf([share.get(order.paymentId) ?? piasters(0), topup_piasters]);
      return drawn_piasters === 0
        ? []
        : [{ paymentId: order.paymentId, amount_piasters: drawn_piasters, topup_piasters }];
    });
  });
}

/** Each of `amounts` taken from the orders in turn, by payment id, each less what went before. */
function drawnInOrder(
  orders: readonly ReleaseOrder[],
  amounts: readonly Piasters[],
  of: (order: ReleaseOrder) => Piasters,
): readonly ReadonlyMap<string, Piasters>[] {
  const taken = new Map<string, Piasters[]>();
  return amounts.map((amount_piasters) => {
    const drawn = new Map<string, Piasters>();
    let need_piasters = amount_piasters;
    for (const order of orders) {
      if (need_piasters === 0) break;
      const before = taken.get(order.paymentId) ?? [];
      const draw_piasters = lowest([shareLeft(of(order), before, piasters(0)), need_piasters]);
      if (draw_piasters === 0) continue;
      taken.set(order.paymentId, [...before, draw_piasters]);
      need_piasters = shareLeft(need_piasters, [draw_piasters], piasters(0));
      drawn.set(order.paymentId, draw_piasters);
    }
    return drawn;
  });
}

/**
 * 003:T149 (DEC-162): the absences a written end left out, where the rules still give the amount
 * written; nothing on one written otherwise (before this rule, or a refund or an outcome since), whose
 * amount this would not explain.
 */
function absencesOf(
  facts: EnrollmentReleases['facts'],
  row: ReleaseRow,
  at: { readonly windowHours: number; readonly now: Date },
): Piasters {
  if (!END_RELEASES.has(row.milestone)) return piasters(0);
  const written = facts.written.filter(({ milestone }) => milestone !== row.milestone);
  const again = plannedReleases({ ...facts, written }, at).find(
    ({ milestone }) => milestone === row.milestone,
  );
  return again?.amount_piasters === row.amount_piasters &&
    again.topup_piasters === row.topup_piasters
    ? again.absences_piasters
    : piasters(0);
}

/**
 * Every release of `one`: the written ones, then the owed ones the rules plan. 003:T120: a written one
 * not paid reads `held` while `payouts.mark` would refuse it (`withheldBy`); a paid one never changes.
 */
export function releaseLinesOf(
  one: EnrollmentReleases,
  { windowHours, now }: { readonly windowHours: number; readonly now: Date },
): readonly ReleaseLine[] {
  const { enrollment, order } = one.facts;
  const base = {
    enrollmentId: enrollment.enrollmentId,
    paymentId: order.paymentId,
    teacherUserId: enrollment.teacherUserId,
    studentUserId: enrollment.studentUserId,
  };
  const planned = plannedReleases(one.facts, { windowHours, now });
  const draws = drawsOf(one.facts, [...one.written, ...planned]);
  const drawnBy = (index: number): readonly ReleaseDraw[] => draws[index] ?? [];
  const written = one.written.map((row, index): ReleaseLine => {
    const withheld = row.markedAt === null ? withheldBy(one.facts, row.milestone) : undefined;
    return {
      ...base,
      releaseId: row.id,
      part: row.milestone,
      amount_piasters: row.amount_piasters,
      topup_piasters: row.topup_piasters,
      absences_piasters: absencesOf(one.facts, row, { windowHours, now }),
      state: row.markedAt !== null ? 'paid' : withheld === undefined ? 'due' : 'held',
      fallsDueAt: row.dueAt,
      waitsForCase: withheld !== undefined,
      ...(withheld === 'withdrawn' ? { withdrawn: true as const } : {}),
      ...(row.markedAt === null ? {} : { paidAt: row.markedAt }),
      orders: drawnBy(index),
    };
  });
  const owed = planned.map((release, index): ReleaseLine => ({
    ...base,
    part: release.milestone,
    amount_piasters: release.amount_piasters,
    topup_piasters: release.topup_piasters,
    absences_piasters: release.absences_piasters,
    state: release.due ? 'due' : 'held',
    ...(release.dueAt === undefined ? {} : { fallsDueAt: release.dueAt }),
    waitsForCase: release.waitsForCase,
    orders: drawnBy(one.written.length + index),
  }));
  return [...written, ...owed];
}

/** The newest compensation case of a closed enrollment, its closing case; none while it runs. */
function closingCaseOf(one: EnrollmentReleases | undefined): EnrollmentCase | undefined {
  if (one === undefined) return undefined;
  const { status } = one.facts.enrollment;
  return status === 'cancelled' || status === 'terminated_no_show' ? one.cases[0] : undefined;
}

/** 006:T062 (FR-813): a release whose amount is known, the only kind a total or a list of amounts has. */
type KnownLine = ReleaseLine & { readonly amount_piasters: Piasters };
const isKnown = (line: ReleaseLine): line is KnownLine => line.amount_piasters !== null;

/** 003:T120: one withdrawn is in no figure, the teacher is never paid it. */
const amountsIn = (lines: readonly ReleaseLine[], state: ShareReleaseState): Piasters =>
  sumOf(
    lines
      .filter(isKnown)
      .filter((line) => line.state === state && line.withdrawn !== true)
      .map(({ amount_piasters }) => amount_piasters),
  );

/** 006:T062: the platform's addition, named only where there is one. */
const additionIn = ({ topup_piasters }: { readonly topup_piasters: Piasters }) =>
  topup_piasters === 0 ? {} : { addition_piasters: toPlainNumber(topup_piasters) };

/** 003:T149, 003:T120: the absences an end left out and a release withdrawn, each only where it is so. */
const endingIn = ({
  absences_piasters,
  withdrawn,
}: Pick<ReleaseLine, 'absences_piasters' | 'withdrawn'>) => ({
  ...(absences_piasters === 0 ? {} : { absences_piasters: toPlainNumber(absences_piasters) }),
  ...(withdrawn === undefined ? {} : { withdrawn }),
});

/** 003:T127: the share an enrollment's end releases took off, or undefined while none is written. */
function endTakenOffOf(written: readonly ReleaseRow[]): Piasters | undefined {
  const ends = written.filter(({ milestone }) => END_RELEASES.has(milestone));
  return ends.length === 0
    ? undefined
    : sumOf(ends.map(({ refundTakenOff_piasters }) => refundTakenOff_piasters));
}

/**
 * 003:T127 (SRS DEC-98; Q-4 (a)): each refunded order's share split (`refundPartsOf`), by enrollment,
 * the orders in id order. `left` holds each enrollment's share its end release took off and not yet
 * given to an order (undefined while none is written) and is drawn down, so a scan in pages gives
 * it once. By payment id.
 */
function splitRefunds(
  orders: readonly RefundedOrder[],
  left: Map<string, Piasters | undefined>,
): ReadonlyMap<string, RefundPart> {
  const parts = new Map<string, RefundPart>();
  for (const enrollmentId of new Set(orders.map((one) => one.enrollmentId))) {
    const own = orders.filter((one) => one.enrollmentId === enrollmentId);
    const taken_piasters = left.get(enrollmentId);
    const split = refundPartsOf(own, taken_piasters);
    own.forEach((one, index) => {
      const part = split[index];
      if (part !== undefined) parts.set(one.paymentId, part);
    });
    if (taken_piasters !== undefined) {
      const given = split.map(({ teacher_piasters }) => teacher_piasters);
      left.set(enrollmentId, shareLeft(taken_piasters, given, piasters(0)));
    }
  }
  return parts;
}

/**
 * 006:T063 (FR-813): a refunded order whose pounds are known: until they are, what its refund takes off
 * the teacher is not, and nothing of it is drawn or summed.
 */
type RefundedOrder = ShareOrderRow & {
  readonly refund: OrderRefund & { readonly refunded_piasters: Piasters };
  readonly share_piasters: Piasters;
};
const isRefundKnown = (order: ShareOrderRow): order is RefundedOrder =>
  order.share_piasters !== null && (order.refund?.refunded_piasters ?? null) !== null;

/** 003:T127: the teacher's part of an order's refund share, the whole share where none is split. */
const teacherPartOf = (parts: ReadonlyMap<string, RefundPart>, order: RefundedOrder): Piasters =>
  parts.get(order.paymentId)?.teacher_piasters ?? refundShareOf(order);

/** The first instant of `now`'s calendar month in the payouts' zone. */
export function monthStartOf(now: Date): Date {
  const today = localDateIn(now, PAYOUT_MONTH_ZONE);
  return new Date(startOfLocalDay(today.replace(/-\d+$/, '-01'), PAYOUT_MONTH_ZONE));
}

/** The last characters of the gateway's recipient reference, the rest hidden (Q-B1-8 (a)). */
export function maskedReference(reference: string): string {
  // The visible tail is as long as the mask on purpose: the owner's last 4 (Q-B1-8 (a)), not a trick.
  return `${MASK}${reference.slice(-MASK.length)}`;
}

/** 006:T062 (FR-813): the releases whose amount is not known, as `shown`; none named where none is. */
function undeterminedOf<T>(
  lines: readonly ReleaseLine[],
  shown: (line: ReleaseLine) => T,
): { readonly undetermined?: T[] } {
  const unknown = lines.filter((line) => !isKnown(line));
  return unknown.length === 0 ? {} : { undetermined: unknown.map(shown) };
}

/** 006:T065 (FR-817): what the student was charged for the order, in their currency. */
function chargeOf(one: EnrollmentReleases | undefined, paymentId: string) {
  const charged = one?.facts.orders.find((order) => order.paymentId === paymentId)?.charged;
  return charged === undefined ? {} : { charged };
}

/** 006:T062: the enrollment's paid orders whose pounds an administrator has still to record. */
function awaitedPaymentsOf(one: EnrollmentReleases | undefined): string[] {
  return (one?.facts.orders ?? []).flatMap(({ paymentId, paid_piasters }) =>
    paid_piasters === null ? [paymentId] : [],
  );
}

function figuresOf(
  lines: readonly ReleaseLine[],
  takenOff: readonly Piasters[],
  monthStart: Date,
): PayoutFigures {
  const paidThisMonth = lines
    .filter(isKnown)
    .filter(
      (line) => line.state === 'paid' && line.paidAt !== undefined && line.paidAt >= monthStart,
    );
  // 006:T062 (FR-813): in no total until its amount is known, so it is counted beside them.
  const awaited = lines.filter((line) => !isKnown(line)).length;
  return {
    held_piasters: toPlainNumber(amountsIn(lines, 'held')),
    dueNow_piasters: toPlainNumber(amountsIn(lines, 'due')),
    paid_piasters: toPlainNumber(amountsIn(lines, 'paid')),
    paidThisMonth_piasters: toPlainNumber(
      sumOf(paidThisMonth.map(({ amount_piasters }) => amount_piasters)),
    ),
    takenOff_piasters: toPlainNumber(sumOf(takenOff)),
    ...(awaited === 0 ? {} : { awaitingEgp: awaited }),
  };
}

/** What the payouts read beyond the release reads; faked in a spec. */
export interface PayoutsStore {
  readonly reads: ReleaseReads;
  enrollmentIdsOfTeacher(tx: Transaction, teacherUserId: string): Promise<readonly string[]>;
  refundedOrdersOf(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<readonly ShareOrderRow[]>;
  shareOrdersAfter(
    tx: Transaction,
    after: string | undefined,
    take: number,
  ): Promise<readonly ShareOrderRow[]>;
  refundedOrdersAfter(
    tx: Transaction,
    after: string | undefined,
    take: number,
  ): Promise<readonly ShareOrderRow[]>;
  releasesAfter(
    tx: Transaction,
    after: string | undefined,
    take: number,
  ): Promise<readonly ReleaseRow[]>;
  /** 003:T142: a page of the teacher's releases marked paid, newest first (`paidReleasesOfTeacher`). */
  paidReleasesOf(
    tx: Transaction,
    teacherUserId: string,
    page: { readonly after?: PaidCursor; readonly take: number },
  ): Promise<readonly PaidReleaseRow[]>;
  namesOf(tx: Transaction, userIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
  payoutReferenceOf(tx: Transaction, teacherUserId: string): Promise<string | null>;
  /** 006:T032: the release with its cancel's instant, which the mark and the cancel refuse on. */
  releaseById(tx: Transaction, releaseId: string): Promise<CheckedRelease | null>;
  /** 006:T065: the release as marked, or null where nothing was (marked, cancelled, another amount). */
  markRelease(tx: Transaction, mark: ReleaseMark): Promise<ReleaseRow | null>;
  /** The undo of a mark: true when this call cleared it. */
  unmarkRelease(tx: Transaction, releaseId: string): Promise<boolean>;
  /**
   * 006:T032 (kernel.md, `payouts.addExcused`'s row): the teacher's account key-shared, then the
   * enrollment's row locked `FOR UPDATE`, in the one order (T005's rule 2). 003:T120: the mark's too.
   */
  lockForExcuse(
    tx: Transaction,
    ids: { readonly teacherUserId: string; readonly enrollmentId: string },
  ): Promise<void>;
  /** 006:T032: writes the excused release, due at once; answers it. */
  insertExcused(tx: Transaction, release: NewExcusedRelease): Promise<ReleaseRow>;
  /** 006:T032 (the owner's (b)): the cancel of an unmarked excused release; true when this call did it. */
  cancelExcused(tx: Transaction, cancel: ExcusedCancel): Promise<boolean>;
}

/** The store over payments' queries and the owners' entries; the cipher decrypts the reference. */
export function payoutsStoreOver(cipher: Pick<ColumnCipher, 'decrypt'>): PayoutsStore {
  return {
    reads: releaseReads,
    enrollmentIdsOfTeacher,
    refundedOrdersOf: refundedShareOrdersOf,
    shareOrdersAfter,
    refundedOrdersAfter: refundedShareOrdersAfter,
    releasesAfter,
    paidReleasesOf: paidReleasesOfTeacher,
    namesOf: displayNamesOf,
    payoutReferenceOf: (tx, teacherUserId) => payoutRecipientOf(tx, cipher, teacherUserId),
    releaseById,
    markRelease,
    unmarkRelease,
    lockForExcuse,
    insertExcused: insertExcusedRelease,
    cancelExcused: cancelExcusedRelease,
  };
}

/**
 * 003:T126 (SRS DEC-96's last clause; Q15 (a)): the release a mark or an unmark touched, as its
 * audit entry's `after` names it: ids and an amount, no personal data. A mark's is the row the update
 * answered (006:T065), an unmark's the read before it; the key's row stores it (JSON).
 */
export type MarkedRelease = {
  readonly releaseId: string;
  readonly enrollmentId: string;
  readonly milestone: ShareReleaseMilestone;
  readonly amount_piasters: Piasters;
};

/**
 * Why a release there is was not marked. 006:T032 (the review session's amendment 1): a cancelled
 * excused one by name; 006:T065 (FR-813): one still unmarked holds another amount than the one named.
 */
function unmarkableOf({ cancelledAt, markedAt }: CheckedRelease) {
  if (cancelledAt !== null) return 'cancelled';
  return markedAt === null ? 'amount_changed' : 'already_marked';
}

/** What a mark or an unmark answers: the teacher and the release, for the audit entry. */
export type MarkOutcome = {
  readonly teacherUserId: string;
  readonly release: MarkedRelease;
};

/**
 * 006:T032: an excused release's add or cancel, as its audit entry names it: the release and, on an
 * add, the cap in force then (SRS DEC-120: «the cap in force then», kept in the audit row).
 */
export type ExcusedOutcome = MarkOutcome & { readonly cap_piasters?: Piasters };

/** The teacher's read and the administrator's procedures; 006:T062: an order's pounds among them. */
export interface Payouts extends ReceivedAmounts {
  /** `teacher.dues.get`: the caller's own releases and his share of each refund. */
  teacherDues(tx: Transaction, teacherUserId: string): Promise<TeacherDuesGetOutput>;
  /** 003:T142: `teacher.dues.paid`, «وصلك»: the caller's paid releases, newest first, 20 a load. */
  teacherDuesPaid(
    tx: Transaction,
    teacherUserId: string,
    input: TeacherDuesPaidInput,
  ): Promise<TeacherDuesPaidOutput>;
  /** `payouts.list`. */
  list(tx: Transaction, adminId: string, input: PayoutsListInput): Promise<PayoutsListOutput>;
  /** `payouts.get`. */
  get(tx: Transaction, adminId: string, teacherUserId: string): Promise<PayoutsGetOutput>;
  /** `payouts.mark`, keyed; the marked release and its teacher, for the audit entry. */
  mark(
    tx: Transaction,
    adminId: string,
    input: PayoutsMarkInput,
  ): Promise<MarkOutcome & { readonly replayed: boolean }>;
  /** `payouts.unmark`, keyed; a mark made in error undone; the release and its teacher, as `mark`. */
  unmark(
    tx: Transaction,
    adminId: string,
    input: PayoutsUnmarkInput,
  ): Promise<MarkOutcome & { readonly replayed: boolean }>;
  /** 006:T032: `payouts.addExcused`, keyed; the release written and the cap, for the audit entry. */
  addExcused(
    tx: Transaction,
    adminId: string,
    input: PayoutsAddExcusedInput,
  ): Promise<ExcusedOutcome & { readonly replayed: boolean }>;
  /** 006:T032: `payouts.cancelExcused`, keyed; the release cancelled, for the audit entry. */
  cancelExcused(
    tx: Transaction,
    adminId: string,
    input: PayoutsCancelExcusedInput,
  ): Promise<ExcusedOutcome & { readonly replayed: boolean }>;
}

/** The release `row` as a mark's or an unmark's outcome names it. */
function markOutcomeOf(row: ReleaseRow): MarkOutcome {
  return {
    teacherUserId: row.teacherUserId,
    release: {
      releaseId: row.id,
      enrollmentId: row.enrollmentId,
      milestone: row.milestone,
      amount_piasters: row.amount_piasters,
    },
  };
}

/**
 * 003:T142: «وصلك»'s cursor, opaque to the phone: the last row's paid instant and id, joined and
 * written base64url, so the next page starts after that pair whatever the rows around it share.
 */
function paidCursorText(row: PaidCursor): string {
  return Buffer.from(`${row.markedAt.toISOString()}~${row.id}`, 'utf8').toString('base64url');
}

const cursorParts = z.tuple([z.iso.datetime(), z.uuid()]);

/** The pair a cursor this service wrote names; null for any other text (refused by the caller). */
function paidCursorOf(cursor: string): PaidCursor | null {
  const parsed = cursorParts.safeParse(
    Buffer.from(cursor, 'base64url').toString('utf8').split('~'),
  );
  return parsed.success ? { markedAt: new Date(parsed.data[0]), id: parsed.data[1] } : null;
}

export interface PayoutsDependencies {
  readonly settings: SettingsReader;
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'runOn'>;
  readonly store: PayoutsStore;
  readonly log: Pick<Logger, 'info'>;
  /** The database's clock on the transaction. */
  readonly clock?: (tx: Transaction) => Promise<Date>;
}

export function createPayouts({
  settings,
  idempotency,
  store,
  log,
  clock = clockTimestamp,
}: PayoutsDependencies): Payouts {
  /** One teacher's release lines and refunded orders, with the facts behind them. */
  const teacherPicture = async (tx: Transaction, teacherUserId: string) => {
    const enrollmentIds = await store.enrollmentIdsOfTeacher(tx, teacherUserId);
    const [among, refunded, windowHours, now] = await Promise.all([
      releasesAmong(tx, enrollmentIds, store.reads),
      store.refundedOrdersOf(tx, enrollmentIds),
      windowHoursOf(settings),
      clock(tx),
    ]);
    // An enrollment read for a teacher answers only if it is his (booking's id list is his own).
    const own = among.filter(({ facts }) => facts.enrollment.teacherUserId === teacherUserId);
    const lines = own.flatMap((one) => releaseLinesOf(one, { windowHours, now }));
    const byEnrollment = new Map(own.map((one) => [one.facts.enrollment.enrollmentId, one]));
    // His own refunded orders only, as his own releases.
    const ownRefunded = refunded
      .filter(({ enrollmentId }) => byEnrollment.has(enrollmentId))
      .filter(isRefundKnown);
    // 003:T127: each refund's share split by the end release's taken-off share (DEC-98).
    const parts = splitRefunds(
      ownRefunded,
      new Map(own.map((one) => [one.facts.enrollment.enrollmentId, endTakenOffOf(one.written)])),
    );
    return { lines, refunded: ownRefunded, parts, byEnrollment, now, windowHours };
  };

  const refusal = (
    ids: Readonly<Record<string, string>>,
    code: 'NOT_FOUND' | 'CONFLICT',
    reason: 'no_release' | 'no_enrollment' | 'already_marked' | 'not_marked' | ExcusedRefusal,
    call: 'mark' | 'unmark' | 'excused add' | 'excused cancel' = 'mark',
  ): DomainError => {
    log.info({ ...ids, errorCode: code, reason }, `A payout release's ${call} was refused`);
    // 006:T032: an add's refusal names the enrollment; every other, the release.
    const path = call === 'excused add' ? 'enrollmentId' : 'releaseId';
    return markRefusalLogged(
      new DomainError(
        code,
        undefined,
        code === 'CONFLICT' ? { details: [{ path, code: reason }] } : undefined,
      ),
    );
  };

  return {
    ...createReceivedAmounts({
      settings,
      idempotency,
      reads: store.reads,
      linesOf: releaseLinesOf,
      log,
      clock,
    }),

    teacherDues: async (tx, teacherUserId) => {
      const { lines, refunded, parts, byEnrollment, windowHours } = await teacherPicture(
        tx,
        teacherUserId,
      );
      return {
        held_piasters: toPlainNumber(amountsIn(lines, 'held')),
        paid_piasters: toPlainNumber(amountsIn(lines, 'paid')),
        releases: lines.filter(isKnown).map((line) => ({
          part: line.part,
          amount_piasters: toPlainNumber(line.amount_piasters),
          ...additionIn(line),
          ...endingIn(line),
          state: line.state,
          ...(line.fallsDueAt === undefined ? {} : { fallsDueAt: line.fallsDueAt.toISOString() }),
          waitsForCase: line.waitsForCase,
          ...(line.paidAt === undefined ? {} : { paidAt: line.paidAt.toISOString() }),
        })),
        ...undeterminedOf(lines, (line) => ({
          part: line.part,
          ...additionIn(line),
          ...(line.fallsDueAt === undefined ? {} : { fallsDueAt: line.fallsDueAt.toISOString() }),
          waitsForCase: line.waitsForCase,
        })),
        // 003:T127 (DEC-98): a refund after the end release is the platform's, never listed here.
        deductions: refunded.flatMap((order) => {
          const share = toPlainNumber(teacherPartOf(parts, order));
          if (share === 0) return [];
          const closing = closingCaseOf(byEnrollment.get(order.enrollmentId));
          return [
            {
              share_piasters: share,
              ...(closing === undefined ? {} : { caseReason: closing.reason }),
            },
          ];
        }),
        // The window as read at this request (the owner, 2026-11-18): the held line's hours.
        disputeWindowHours: windowHours,
      };
    },

    teacherDuesPaid: async (tx, teacherUserId, { cursor }) => {
      const after = cursor === undefined ? undefined : paidCursorOf(cursor);
      if (after === null) {
        log.info(
          { teacherUserId, errorCode: 'VALIDATION_FAILED', reason: 'bad_cursor' },
          'A teacher’s paid dues page was refused',
        );
        throw markRefusalLogged(new DomainError('VALIDATION_FAILED'));
      }
      const take = TEACHER_DUES_PAID_PAGE_SIZE;
      // One row more than the page tells whether another follows.
      const rows = await store.paidReleasesOf(tx, teacherUserId, {
        ...(after === undefined ? {} : { after }),
        take: take + 1,
      });
      // His own only, even should a read hand back another's (as `teacherDues`).
      const own = rows.filter((row) => row.teacherUserId === teacherUserId);
      const page = own.slice(0, take);
      const last = page.at(-1);
      return {
        items: page.map((row) => ({
          part: row.milestone,
          amount_piasters: toPlainNumber(row.amount_piasters),
          ...additionIn(row),
          paidAt: row.markedAt.toISOString(),
        })),
        ...(own.length > take && last !== undefined ? { nextCursor: paidCursorText(last) } : {}),
      };
    },

    list: async (tx, _adminId, { dueOnly, cursor }) => {
      const [pageSize, windowHours, now] = await Promise.all([
        settings.read(LIST_PAGE_SIZE_SETTING, positiveWhole),
        windowHoursOf(settings),
        clock(tx),
      ]);
      const lines: ReleaseLine[] = [];
      const takenOff = new Map<string, Piasters[]>();
      // The owed releases of every paid order with a share; the written ones come with them.
      let after: string | undefined;
      const seen = new Set<string>();
      for (;;) {
        const orders = await store.shareOrdersAfter(tx, after, pageSize);
        const fresh = orders.map(({ enrollmentId }) => enrollmentId).filter((id) => !seen.has(id));
        for (const id of fresh) seen.add(id);
        for (const one of await releasesAmong(tx, fresh, store.reads)) {
          lines.push(...releaseLinesOf(one, { windowHours, now }));
        }
        const next = orders.at(-1)?.paymentId;
        // A page that moves the cursor nowhere ends the scan, so a read that ignores it cannot loop.
        if (orders.length < pageSize || next === undefined || next === after) break;
        after = next;
      }
      // A written release of an enrollment no paid order reaches any more stays counted.
      let releasesFrom: string | undefined;
      for (;;) {
        const rows = await store.releasesAfter(tx, releasesFrom, pageSize);
        for (const row of rows.filter(({ enrollmentId }) => !seen.has(enrollmentId))) {
          lines.push({
            releaseId: row.id,
            enrollmentId: row.enrollmentId,
            paymentId: '',
            teacherUserId: row.teacherUserId,
            studentUserId: '',
            part: row.milestone,
            amount_piasters: row.amount_piasters,
            topup_piasters: row.topup_piasters,
            absences_piasters: piasters(0),
            state: row.markedAt === null ? 'due' : 'paid',
            fallsDueAt: row.dueAt,
            waitsForCase: false,
            ...(row.markedAt === null ? {} : { paidAt: row.markedAt }),
            // 006:T018 (FU-E1): counted in the figures only; no paid order reaches it any more.
            orders: [],
          });
        }
        const next = rows.at(-1)?.id;
        if (rows.length < pageSize || next === undefined || next === releasesFrom) break;
        releasesFrom = next;
      }
      // «عليه»: every order with a refund recorded, by its enrollment's teacher; 003:T127: the
      // teacher's part only, each enrollment's end release read once, its share drawn down.
      let refundsFrom: string | undefined;
      const left = new Map<string, Piasters | undefined>();
      for (;;) {
        const page = await store.refundedOrdersAfter(tx, refundsFrom, pageSize);
        const orders = page.filter(isRefundKnown);
        const ids = [...new Set(orders.map(({ enrollmentId }) => enrollmentId))];
        const fresh = ids.filter((enrollmentId) => !left.has(enrollmentId));
        const [enrollments, written] = await Promise.all([
          store.reads.enrollmentsAmong(tx, ids),
          store.reads.releasesOf(tx, fresh),
        ]);
        for (const enrollmentId of fresh) {
          left.set(
            enrollmentId,
            endTakenOffOf(written.filter((row) => row.enrollmentId === enrollmentId)),
          );
        }
        const parts = splitRefunds(orders, left);
        for (const order of orders) {
          const teacherUserId = enrollments.get(order.enrollmentId)?.teacherUserId;
          if (teacherUserId === undefined) continue;
          takenOff.set(teacherUserId, [
            ...(takenOff.get(teacherUserId) ?? []),
            teacherPartOf(parts, order),
          ]);
        }
        const next = page.at(-1)?.paymentId;
        if (page.length < pageSize || next === undefined || next === refundsFrom) break;
        refundsFrom = next;
      }

      const monthStart = monthStartOf(now);
      const teachers = [
        ...new Set([...lines.map(({ teacherUserId }) => teacherUserId), ...takenOff.keys()]),
      ];
      const rows = teachers.map((teacherUserId) => {
        const own = lines.filter((line) => line.teacherUserId === teacherUserId);
        const dueAts = own
          .filter(({ state, fallsDueAt }) => state === 'due' && fallsDueAt !== undefined)
          .map(({ fallsDueAt }) => (fallsDueAt as Date).getTime());
        return {
          teacherUserId,
          figures: figuresOf(own, takenOff.get(teacherUserId) ?? [], monthStart),
          oldestDue: dueAts.length === 0 ? undefined : Math.min(...dueAts),
        };
      });
      rows.sort((a, b) => {
        if (a.oldestDue !== undefined && b.oldestDue !== undefined && a.oldestDue !== b.oldestDue) {
          return a.oldestDue - b.oldestDue;
        }
        if ((a.oldestDue === undefined) !== (b.oldestDue === undefined)) {
          return a.oldestDue === undefined ? 1 : -1;
        }
        return a.teacherUserId < b.teacherUserId ? -1 : 1;
      });
      const listed =
        dueOnly === true ? rows.filter(({ oldestDue }) => oldestDue !== undefined) : rows;
      const start =
        cursor === undefined
          ? 0
          : listed.findIndex(({ teacherUserId }) => teacherUserId === cursor) + 1;
      const page = listed.slice(start, start + pageSize);
      const names = await store.namesOf(
        tx,
        page.map(({ teacherUserId }) => teacherUserId),
      );
      const items: PayoutsListItem[] = page.map(({ teacherUserId, figures, oldestDue }) => ({
        ...figures,
        teacher: { userId: teacherUserId, displayName: names.get(teacherUserId) ?? '' },
        ...(oldestDue === undefined ? {} : { oldestDueAt: new Date(oldestDue).toISOString() }),
      }));
      const last = page.at(-1);
      return {
        totals: figuresOf(lines, [...takenOff.values()].flat(), monthStart),
        items,
        ...(start + pageSize < listed.length && last !== undefined
          ? { nextCursor: last.teacherUserId }
          : {}),
      };
    },

    get: async (tx, _adminId, teacherUserId) => {
      const { lines, refunded, parts, byEnrollment, now } = await teacherPicture(tx, teacherUserId);
      const people = [
        teacherUserId,
        ...lines.map(({ studentUserId }) => studentUserId),
        ...refunded.flatMap(({ enrollmentId }) => {
          const student = byEnrollment.get(enrollmentId)?.facts.enrollment.studentUserId;
          return student === undefined ? [] : [student];
        }),
      ];
      const [names, reference] = await Promise.all([
        store.namesOf(tx, [...new Set(people)]),
        store.payoutReferenceOf(tx, teacherUserId),
      ]);
      const named = (userId: string) => ({ userId, displayName: names.get(userId) ?? '' });
      const releases: PayoutRelease[] = lines.filter(isKnown).map((line) => ({
        ...(line.releaseId === undefined ? {} : { releaseId: line.releaseId }),
        part: line.part,
        amount_piasters: toPlainNumber(line.amount_piasters),
        ...additionIn(line),
        ...endingIn(line),
        state: line.state,
        ...(line.fallsDueAt === undefined ? {} : { fallsDueAt: line.fallsDueAt.toISOString() }),
        waitsForCase: line.waitsForCase,
        ...(line.paidAt === undefined ? {} : { paidAt: line.paidAt.toISOString() }),
        enrollmentId: line.enrollmentId,
        paymentId: line.paymentId,
        student: named(line.studentUserId),
        orders: line.orders.map(({ paymentId, amount_piasters, topup_piasters }) => ({
          paymentId,
          amount_piasters: toPlainNumber(amount_piasters),
          ...additionIn({ topup_piasters }),
          ...chargeOf(byEnrollment.get(line.enrollmentId), paymentId),
        })),
      }));
      const deductions: PayoutDeduction[] = refunded.flatMap((order) => {
        const one = byEnrollment.get(order.enrollmentId);
        if (one === undefined) return [];
        const closing = closingCaseOf(one);
        // 003:T127 (DEC-98): the part a refund after the end release leaves to the platform.
        const platform = toPlainNumber(
          parts.get(order.paymentId)?.platform_piasters ?? piasters(0),
        );
        return [
          {
            paymentId: order.paymentId,
            enrollmentId: order.enrollmentId,
            student: named(one.facts.enrollment.studentUserId),
            refunded_piasters: toPlainNumber(order.refund.refunded_piasters),
            share_piasters: toPlainNumber(refundShareOf(order)),
            ...(platform === 0 ? {} : { platformShare_piasters: platform }),
            ...(closing === undefined
              ? {}
              : { case: { caseId: closing.caseId, reason: closing.reason } }),
          },
        ];
      });
      return {
        teacher: named(teacherUserId),
        ...(reference === null ? {} : { payoutAccountMasked: maskedReference(reference) }),
        figures: figuresOf(
          lines,
          refunded.map((order) => teacherPartOf(parts, order)),
          monthStartOf(now),
        ),
        releases,
        ...undeterminedOf(lines, (line) => ({
          part: line.part,
          ...additionIn(line),
          ...(line.fallsDueAt === undefined ? {} : { fallsDueAt: line.fallsDueAt.toISOString() }),
          waitsForCase: line.waitsForCase,
          enrollmentId: line.enrollmentId,
          student: named(line.studentUserId),
          awaitedPaymentIds: awaitedPaymentsOf(byEnrollment.get(line.enrollmentId)),
        })),
        deductions,
      };
    },

    mark: async (tx, adminId, { idempotencyKey, ...input }) => {
      const { releaseId } = input;
      const seen =
        input.amount_piasters === undefined
          ? {}
          : { amount_piasters: piasters(input.amount_piasters) };
      const { outcome, replayed } = await idempotency.runOn<MarkOutcome>(
        tx,
        { scope: MARK_SCOPE, key: idempotencyKey, actorId: adminId, input },
        async (on) => {
          const ids = { adminId, releaseId };
          // 003:T120 (kernel.md, `payouts.mark`'s row): judged under the enrollment's lock, which an
          // opened case and an end take too, so none passes between the judgement and the mark.
          const found = await store.releaseById(on, releaseId);
          if (found === null) throw refusal(ids, 'NOT_FOUND', 'no_release');
          if (found.markedAt === null && found.cancelledAt === null) {
            const { enrollmentId, teacherUserId, milestone } = found;
            await store.lockForExcuse(on, { teacherUserId, enrollmentId });
            const [one] = await releasesAmong(on, [enrollmentId], store.reads);
            const withheld = one === undefined ? undefined : withheldBy(one.facts, milestone);
            if (withheld !== undefined) throw refusal(ids, 'CONFLICT', withheld);
          }
          const at = await clock(on);
          const release = await store.markRelease(on, { releaseId, adminId, at, ...seen });
          if (release === null) {
            const now = await store.releaseById(on, releaseId);
            if (now === null) throw refusal(ids, 'NOT_FOUND', 'no_release');
            throw refusal(ids, 'CONFLICT', unmarkableOf(now));
          }
          log.info(
            {
              adminId,
              releaseId,
              enrollmentId: release.enrollmentId,
              teacherUserId: release.teacherUserId,
            },
            "A release of the teacher's share was marked paid",
          );
          return markOutcomeOf(release);
        },
      );
      return { ...outcome, replayed };
    },

    unmark: async (tx, adminId, { releaseId, reason, idempotencyKey }) => {
      const { outcome, replayed } = await idempotency.runOn<MarkOutcome>(
        tx,
        {
          scope: UNMARK_SCOPE,
          key: idempotencyKey,
          actorId: adminId,
          input: { releaseId, reason },
        },
        async (on) => {
          const ids = { adminId, releaseId };
          const release = await store.releaseById(on, releaseId);
          if (release === null) throw refusal(ids, 'NOT_FOUND', 'no_release', 'unmark');
          if (!(await store.unmarkRelease(on, releaseId))) {
            throw refusal(ids, 'CONFLICT', 'not_marked', 'unmark');
          }
          // Ids only: the reason is the audit entry's, never a log line's.
          log.info(
            {
              adminId,
              releaseId,
              enrollmentId: release.enrollmentId,
              teacherUserId: release.teacherUserId,
            },
            "A release of the teacher's share was unmarked",
          );
          // The figures of the read before the write (T126): the unmark clears the mark only.
          return markOutcomeOf(release);
        },
      );
      return { ...outcome, replayed };
    },

    // 006:T032 (SRS DEC-120, FR-762; kernel.md, `payouts.addExcused`'s row): keyed on the kind's
    // transaction; the amount judged before any read; the account key-shared and the enrollment
    // locked, then its releases' facts read and judged under the lock (T005's rule 1): the cap, the
    // one live excused release; the row written due at the database's instant. No gateway call.
    addExcused: async (
      tx,
      adminId,
      { enrollmentId, amount_piasters: requested, reason, idempotencyKey },
    ) => {
      const { outcome, replayed } = await idempotency.runOn<ExcusedOutcome>(
        tx,
        {
          scope: ADD_EXCUSED_SCOPE,
          key: idempotencyKey,
          actorId: adminId,
          input: { enrollmentId, amount_piasters: requested, reason },
        },
        async (on) => {
          const ids = { adminId, enrollmentId };
          const refuse = (cause: ExcusedRefusal) => refusal(ids, 'CONFLICT', cause, 'excused add');
          if (!isPiasters(requested) || requested === 0) {
            throw refuse('amount_invalid');
          }
          const amount_piasters = piasters(requested);
          const enrollment = (await store.reads.enrollmentsAmong(on, [enrollmentId])).get(
            enrollmentId,
          );
          if (enrollment === undefined) {
            throw refusal(ids, 'NOT_FOUND', 'no_enrollment', 'excused add');
          }
          await store.lockForExcuse(on, {
            teacherUserId: enrollment.teacherUserId,
            enrollmentId,
          });
          if (enrollment.track !== 'recitation') throw refuse('not_recitation');
          const [one] = await releasesAmong(on, [enrollmentId], store.reads);
          // B-FA lane x (Q-a3): the admission the case amount's cap reads too (`excusedAddOf`);
          // with no paid order there is nothing the teacher would have had: the cap is nothing.
          const cap = excusedAddOf(enrollment.track, one);
          if (cap.cause !== 'capped') throw refuse(cap.cause);
          if (amount_piasters > cap.cap_piasters) throw refuse('above_cap');
          const at = await clock(on);
          // 003:T147 (DEC-160): above his share of what was paid, the platform's, outside the gateway.
          const share_piasters = shareLeft(cap.cap_piasters, [cap.addition_piasters], piasters(0));
          const row = await store.insertExcused(on, {
            enrollmentId,
            teacherUserId: enrollment.teacherUserId,
            amount_piasters,
            topup_piasters: shareLeft(amount_piasters, [share_piasters], piasters(0)),
            dueAt: at,
          });
          // Ids only: the reason and the amounts are the audit entry's, never a log line's.
          log.info(
            { adminId, enrollmentId, releaseId: row.id, teacherUserId: row.teacherUserId },
            "An excused release of the teacher's share was added",
          );
          return { ...markOutcomeOf(row), cap_piasters: cap.cap_piasters };
        },
      );
      return { ...outcome, replayed };
    },

    // 006:T032 (the owner's (b); kernel.md, `payouts.cancelExcused`'s row): keyed; the release read
    // with no lock, then its one conditional update (`cancelExcused`), so a cancel and a mark at once:
    // exactly one wins; a refusal read again after the update, by its cause.
    cancelExcused: async (tx, adminId, { releaseId, reason, idempotencyKey }) => {
      const { outcome, replayed } = await idempotency.runOn<ExcusedOutcome>(
        tx,
        {
          scope: CANCEL_EXCUSED_SCOPE,
          key: idempotencyKey,
          actorId: adminId,
          input: { releaseId, reason },
        },
        async (on) => {
          const ids = { adminId, releaseId };
          const release = await store.releaseById(on, releaseId);
          if (release === null) throw refusal(ids, 'NOT_FOUND', 'no_release', 'excused cancel');
          if (release.milestone !== 'dropout_excused') {
            throw refusal(ids, 'CONFLICT', 'not_excused', 'excused cancel');
          }
          const at = await clock(on);
          if (!(await store.cancelExcused(on, { releaseId, adminId, at, reason }))) {
            const after = await store.releaseById(on, releaseId);
            throw refusal(
              ids,
              'CONFLICT',
              after === null || after.cancelledAt === null ? 'already_marked' : 'cancelled',
              'excused cancel',
            );
          }
          log.info(
            {
              adminId,
              releaseId,
              enrollmentId: release.enrollmentId,
              teacherUserId: release.teacherUserId,
            },
            "An excused release of the teacher's share was cancelled",
          );
          return markOutcomeOf(release);
        },
      );
      return { ...outcome, replayed };
    },
  };
}
