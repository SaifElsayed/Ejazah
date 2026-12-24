// 003:T110 (ADR 0025 D4, SRS DEC-85, DEC-86, FR-DISPUTE-6; the note under T110): what a compensation
// case that closes an enrollment shows, `payments.caseAmount`. The rules are `case-amount.rules.ts`'s,
// the amounts `packages/money`'s; nothing here moves money (DEC-82).
//
// THE OWNERS (R-API-6): the case's kind, enrollment and reason are moderation's (`caseRecordOf`); the
// enrollment's track and count booking's; its sessions' outcomes sessions' (a disputed one by its
// frozen outcome, a make-up by its original, `releaseSessionsOf`; 006:T012: an offer session's
// programme month); the orders (006:T012: with their kinds and months) and the releases payments'
// own. A case whose reason gives no amount reads nothing more; the rest are read at once. Each read
// is bounded by one enrollment and takes no lock: the amount is a figure.
//
// 006:T012 (FR-729; the B-P2 conflict check): an `admin_ended` case is read on, as it gives an amount
// on a programme where it covered the open `teacher_suspended` case (`closePausedCaseOnEnd`). That
// suspension case is closed `ended_meanwhile` by the end (a reinstatement's note is `reinstated`), and
// an enrollment ends once, so the end that closed it is this case: moderation's cases of the
// enrollment, then each `teacher_suspended` one's record (bounded by the enrollment's cases).
import type { PackageTrack } from '@ijazah/contracts';
import type { PaymentsCaseAmountOutput } from '@ijazah/contracts/admin';
import { addMoney, type Piasters, piasters, toPlainNumber } from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import {
  type CaseRecord,
  caseRecordOf,
  compensationCasesAmong,
  type EnrollmentCase,
} from '../moderation/index.js';
import { type EnrollmentSessionRow, REVIEW_STATUSES } from '../sessions/index.js';
import { caseOrdersOf } from './case-amount.repository.js';
import { type CaseAmount, caseAmountOf, type CaseOrder } from './case-amount.rules.js';
import { type ReleaseRow, releasesOf } from './share-release.repository.js';
import {
  closingCauseOf,
  closingReasonIn,
  type ExcusedAdd,
  excusedAddOf,
  FEE_REQUEST,
  type ReleaseEnrollment,
  type ReleaseSession,
  RULING_AFTER_CLOSE,
  SUSPENSION_COVERING_END,
} from './share-release.rules.js';
import {
  releaseReads,
  releasesAmong,
  releaseSessionsOf,
  suspensionsCoveredAmong,
} from './share-release.service.js';

/** What the amount is computed from, each read on the caller's transaction; faked in a spec. */
export interface CaseAmountReads {
  /** Moderation's: the case of that id, any kind, or null. */
  caseRecordOf(tx: Transaction, caseId: string): Promise<CaseRecord | null>;
  caseOrdersOf(tx: Transaction, enrollmentId: string): Promise<readonly CaseOrder[]>;
  releasesOf(tx: Transaction, enrollmentIds: readonly string[]): Promise<readonly ReleaseRow[]>;
  /** Booking's: the enrollment's track and count; an unknown one absent. */
  enrollmentsAmong(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, ReleaseEnrollment>>;
  /** Sessions': the enrollment's sessions by sequence number. */
  sessionsAmong(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly EnrollmentSessionRow[]>>;
  /** Sessions': each make-up's id to the id of the session it makes up (Q-B1-4 (a)). */
  makeupsAmong(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>>;
  /** 006:T012: moderation's, each enrollment's compensation cases, newest first. */
  casesAmong(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly EnrollmentCase[]>>;
  /**
   * B-FA lane x (Q-a3): `payouts.addExcused`'s admission for the enrollment now (`excusedAddOf` over
   * the releases' own facts, `releasesAmong`).
   */
  excusedAddOf(tx: Transaction, enrollmentId: string, track: PackageTrack): Promise<ExcusedAdd>;
}

/** The reads over payments' own queries and the owners' entries, the releases' own where shared. */
export const caseAmountReads: CaseAmountReads = {
  caseRecordOf,
  caseOrdersOf,
  releasesOf,
  enrollmentsAmong: releaseReads.enrollmentsAmong,
  sessionsAmong: releaseReads.sessionsAmong,
  makeupsAmong: releaseReads.makeupsAmong,
  casesAmong: compensationCasesAmong,
  excusedAddOf: async (tx, enrollmentId, track) =>
    excusedAddOf(track, (await releasesAmong(tx, [enrollmentId]))[0]),
};

/** 006:T012: the enrollment's sessions as the rules read them, each offer session with its month. */
function sessionsWithMonths(
  rows: readonly EnrollmentSessionRow[],
  makeups: ReadonlyMap<string, string>,
): ReleaseSession[] {
  const monthOf = new Map(
    rows.map(({ sequenceNumber, programmeMonth }) => [sequenceNumber, programmeMonth]),
  );
  return releaseSessionsOf(rows, makeups).map((one) => {
    const programmeMonth = monthOf.get(one.sequenceNumber);
    return programmeMonth === undefined ? one : { ...one, programmeMonth };
  });
}

/**
 * 006:T012: whether the end closed the enrollment's `teacher_suspended` case (this file's head), by
 * the releases' own read (003:T125), so the case and the release never disagree.
 */
async function coveredSuspension(
  tx: Transaction,
  enrollmentId: string,
  reads: CaseAmountReads,
): Promise<boolean> {
  const cases = await reads.casesAmong(tx, [enrollmentId]);
  return (await suspensionsCoveredAmong(tx, cases, reads.caseRecordOf)).has(enrollmentId);
}

/** The cases opened after the end's own was closed, each showing the end's amount as it is now. */
const AFTER_THE_END: ReadonlySet<string> = new Set([FEE_REQUEST, RULING_AFTER_CLOSE]);

/**
 * 006:T082 (SRS DEC-199; PR #188's first review, finding 1): the reason whose amount the case shows, its
 * own; the case that asks for the assessment's fee after a teacher's dropout (`feeLeftByDropoutOf`)
 * shows the dropout's. On a request closed for want of an offer nothing closed with an amount.
 * 006:T084 (SRS DEC-203): and the case a ruling opened after the end's was closed (`refundLeftByEndOf`).
 */
async function amountReasonOf(
  tx: Transaction,
  { reason, enrollmentId }: CaseRecord,
  reads: CaseAmountReads,
): Promise<string> {
  if (!AFTER_THE_END.has(reason)) return reason;
  const cases = (await reads.casesAmong(tx, [enrollmentId])).get(enrollmentId) ?? [];
  return closingReasonIn(cases.map((one) => one.reason)) ?? reason;
}

/** What the outcomes of a case's sessions still wait for; each said on the case. */
type Waiting = Pick<PaymentsCaseAmountOutput, 'awaitsRuling' | 'awaitsReview'>;

const UNDER_REVIEW: ReadonlySet<string> = new Set(REVIEW_STATUSES);

/** A dispute waits for its ruling, a session of the review queue for its outcome: neither is settled. */
const waitingIn = (sessions: readonly EnrollmentSessionRow[]): Waiting => ({
  ...(sessions.some(({ status }) => status === 'disputed') ? { awaitsRuling: true as const } : {}),
  ...(sessions.some(({ status }) => UNDER_REVIEW.has(status))
    ? { awaitsReview: true as const }
    : {}),
});

/**
 * PR #188's fourth review, Minor 2: what an open case that asks for the assessment's fee and shows no
 * amount (a request closed for want of an offer) waits for, on the assessment or its make-up: the ruling,
 * or the review, may say that the student missed it, whose fee is kept.
 */
async function feeWaits(
  tx: Transaction,
  { reason, status, enrollmentId }: CaseRecord,
  reads: CaseAmountReads,
): Promise<Waiting> {
  if (reason !== FEE_REQUEST || status !== 'open') return {};
  return waitingIn((await reads.sessionsAmong(tx, [enrollmentId])).get(enrollmentId) ?? []);
}

/**
 * The amount case `caseId` shows, none for a reason outside the map, the fee's case saying alone what it
 * waits for (`feeWaits`); NOT_FOUND for no case.
 */
export async function caseAmount(
  tx: Transaction,
  caseId: string,
  reads: CaseAmountReads = caseAmountReads,
): Promise<PaymentsCaseAmountOutput> {
  const found = await reads.caseRecordOf(tx, caseId);
  if (found === null) throw new DomainError('NOT_FOUND');
  if (found.kind !== 'compensation_case') return {};
  const ended = await endAmountOf(
    tx,
    { ...found, reason: await amountReasonOf(tx, found, reads) },
    reads,
  );
  if (ended === undefined) return feeWaits(tx, found, reads);
  const { amount, enrollment, waiting } = ended;
  const cap = await excusableCapOf(tx, amount, found.enrollmentId, enrollment.track, reads);
  return { amount: { ...shownAmount(amount), ...cap }, ...waiting };
}

/** The statuses an end with a case leaves; one restored since is `confirmed` again. */
const ENDED: ReadonlySet<ReleaseEnrollment['status']> = new Set([
  'cancelled',
  'terminated_no_show',
]);

/**
 * 006:T084 (SRS DEC-203; PR #188's first review, follow-up 2): whether the enrollment's end owes the
 * student more than was refunded, with no case open that shows it: its own case was closed, then a
 * ruling said that a lesson counted as taken was not. The caller has just written that ruling. Never on
 * the ijazah track's dropout, whose case showed the whole (DEC-85), nor where nothing but the assessment
 * was paid (`feeLeftByDropoutOf`), nor on an enrollment an administrator restored since, which runs with
 * the case of its earlier end behind it. A read, no lock.
 */
export async function refundLeftByEndOf(
  tx: Transaction,
  enrollmentId: string,
  reads: CaseAmountReads = caseAmountReads,
): Promise<boolean> {
  const cases = (await reads.casesAmong(tx, [enrollmentId])).get(enrollmentId) ?? [];
  const reason = closingReasonIn(cases.map((one) => one.reason));
  if (reason === undefined) return false;
  const shown = cases.some(
    ({ status, reason: of }) =>
      status === 'open' && (closingCauseOf(of) !== undefined || AFTER_THE_END.has(of)),
  );
  if (shown) return false;
  const ended = await endAmountOf(tx, { kind: 'compensation_case', enrollmentId, reason }, reads);
  if (ended === undefined || !ENDED.has(ended.enrollment.status)) return false;
  const { amount } = ended;
  if (amount.cause === 'ijazah_dropout') return false;
  if ('assessmentOnly' in amount) return false;
  const { amount_minor: refunded_minor } = amount.refunded;
  if (amount.cause !== 'student_fault_close') return amount.refund.amount_minor > refunded_minor;
  // DEC-91: what was refunded may be the administrator's own decision on the rest, not what is owed, so
  // only the whole of both leaves nothing to ask.
  const { owed, decision } = amount;
  return owed.amount_minor > 0 && addMoney(owed, decision).amount_minor > refunded_minor;
}

/** What the end of `reason` owes as its sessions stand now, and what their outcomes still wait for. */
async function endAmountOf(
  tx: Transaction,
  found: Pick<CaseRecord, 'kind' | 'enrollmentId'> & { readonly reason: string },
  reads: CaseAmountReads,
): Promise<
  | {
      readonly amount: CaseAmount;
      readonly enrollment: ReleaseEnrollment;
      readonly waiting: Waiting;
    }
  | undefined
> {
  const { reason } = found;
  const coveringEnd = reason === SUSPENSION_COVERING_END;
  // 003:T125: `admin_ended`, `account_deleted` and `gender_correction` are in the map (`direct_end`).
  if (closingCauseOf(reason) === undefined) return undefined;
  const ids = [found.enrollmentId];
  const [orders, releases, enrollments, sessions, makeups, covers] = await Promise.all([
    reads.caseOrdersOf(tx, found.enrollmentId),
    reads.releasesOf(tx, ids),
    reads.enrollmentsAmong(tx, ids),
    reads.sessionsAmong(tx, ids),
    reads.makeupsAmong(tx, ids),
    coveringEnd ? coveredSuspension(tx, found.enrollmentId, reads) : Promise.resolve(false),
  ]);
  const enrollment = enrollments.get(found.enrollmentId);
  if (enrollment === undefined) return undefined;
  const feeFrom = enrollment.programme?.feeFrom;
  const carried = feeFrom === undefined ? [] : await reads.caseOrdersOf(tx, feeFrom);
  const rows = sessions.get(found.enrollmentId) ?? [];
  const amount = caseAmountOf({
    kind: found.kind,
    reason,
    track: enrollment.track,
    sessionCount: enrollment.sessionCount,
    orders,
    sessions: sessionsWithMonths(rows, makeups),
    coversSuspension: covers,
    // 006:T027 (FR-747; the owner's W-1 (b), hunk 4): a programme is told by its row.
    programme: enrollment.programme !== null,
    // 006:T080 (SRS DEC-186): the earlier assessment's own order, where this package carries its fee.
    carriedFee: carried.find(({ kind }) => kind === 'assessment'),
    releases: releases.map(({ milestone, amount_piasters, topup_piasters, markedAt }) => ({
      milestone,
      amount_piasters,
      topup_piasters,
      marked: markedAt !== null,
    })),
  });
  if (amount === undefined) return undefined;
  // The whole goes back on an ijazah dropout, whatever the outcomes (DEC-85).
  const waiting = amount.cause === 'ijazah_dropout' ? {} : waitingIn(rows);
  return { amount, enrollment, waiting };
}

/** An amount as the contract carries it: every figure in pounds a number. */
type Shown<T> = T extends unknown
  ? { [K in keyof T]: null extends T[K] ? Exclude<T[K], null> : T[K] }
  : never;

/**
 * 006:T063 (FR-813): the contract's pounds are required, as published, so one not known carries 0 beside
 * `egpAwaited`, which says never to show it.
 */
function shownAmount(amount: CaseAmount): Shown<CaseAmount> & { readonly egpAwaited?: true } {
  const awaited = Object.values(amount).includes(null);
  const shown = Object.fromEntries(
    Object.entries(amount).map(([key, value]) => [key, value ?? piasters(0)]),
  ) as Shown<CaseAmount>;
  return awaited ? { ...shown, egpAwaited: true } : shown;
}

/** The causes an excused release may follow: a recitation dropout, or an end that covered one. */
const EXCUSABLE: ReadonlySet<string> = new Set(['recitation_dropout', 'direct_end']);

/**
 * B-FA lane x (T032's panel; Q-a3, the owner's «موافق», 2026-12-01; SRS DEC-120): the cap an
 * administrator's excused release may take now, where `payouts.addExcused` would admit one (its own
 * `excusedAddOf`) and some amount above zero fits; nothing on the ijazah track, never read there.
 * B-FA lane r2 (Q-a6 (a)): or `excusedLive` while one is live (no cap then).
 */
async function excusableCapOf(
  tx: Transaction,
  amount: { readonly cause: string },
  enrollmentId: string,
  track: PackageTrack,
  reads: CaseAmountReads,
): Promise<{
  readonly excusableCap_piasters?: Piasters;
  readonly excusableAddition_piasters?: Piasters;
  readonly excusableSessions?: number;
  readonly excusedLive?: true;
}> {
  if (track !== 'recitation' || !EXCUSABLE.has(amount.cause)) return {};
  const admission = await reads.excusedAddOf(tx, enrollmentId, track);
  // B-FA lane r2 (Q-a6 (a)): the same answer says one is live already.
  if (admission.cause === 'excused_live') return { excusedLive: true };
  if (admission.cause !== 'capped' || admission.cap_piasters === 0) return {};
  // 003:T147 (DEC-160): this package's own figures, and what of the cap the platform pays.
  const { cap_piasters, addition_piasters, sessions } = admission;
  return {
    excusableCap_piasters: cap_piasters,
    ...(addition_piasters === 0 ? {} : { excusableAddition_piasters: addition_piasters }),
    excusableSessions: sessions,
  };
}
