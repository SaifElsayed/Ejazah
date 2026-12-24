// 006:T008 of specs/006-programme (R-510; FR-706, FR-706b, FR-709; data-model.md «State
// transitions»; B-P2's conflict check, Q-2 (a), the owner, 2026-11-23): the close hook, booking's
// one close of a programme, and booking's own end of a programme enrollment.
//
// THE CLOSE HOOK (R-510, analyze G-5, N-6). Every path that moves a programme's enrollment away from
// `confirmed` calls it on its own transaction: the termination subscriber's cancellation, sessions'
// `terminateNoShow`, `complete` and `cancel` through `EnrollmentSide`, and the programme's own closes
// below. Of the enrollments it is given, those whose programme is not closed yet are set `closed` at
// the database's instant (`paused_at` cleared, rule 77); every open item of theirs is `withdrawn`
// (a `pay_blocked` item among them: a close ends it, FR-706b; data-model.md: «a close withdraws an
// open item»); then payments' `deleteProgrammeCard`, handed in (booking imports no payments, R-208;
// R-API-6: each module writes its own tables), once per programme closed: since T013 it deletes the
// card's row, its call asserted by the specs. One info line per programme closed, its id and the
// reason only. An enrollment that is no programme, or one already closed, is not touched. It opens
// no renewal (PR #165 r1 Major 1): a recitation renewal at the package's end is the
// `advance-programmes` sweep's, in a transaction of its own (`renewals.service.ts`' `openAtEnd`).
//
// A DISCOUNT'S USE (006:T057; SRS DEC-153; FR-814). The close gives back the use the enrollment holds
// of a limited country discount, unless a paid order carries the platform's addition: payments' answer,
// handed in as `paidAdditions` as the card's entry is; where none is bound the use is kept (pricing's
// `giveBackDiscountUses`). It adds no lock.
//
// THE LOCKS (kernel.md, 006:T008's row). The caller holds the programmes' rows, taken before the
// enrollments' (`lockRows(tx, 'programmes', …)`, the one order: … `slot_holds`, `programmes`,
// `enrollments` …), so the hook's writes touch rows already held: the programme's update, the items'
// (`FOR NO KEY UPDATE`, no key column changed), and the card row T013 will delete.
//
// THE PROGRAMME'S OWN END (`endProgramme`: `offer_declined`, `offer_lapsed`, `assessment_refused`,
// and 006:T017's `programme_stopped`, an administrator's approval of a stop, FR-725). The caller
// holds the programme's row, then the enrollment's. The enrollment moves `confirmed` → `cancelled`
// with the reason by one conditional update (nothing is written when it did not move); then
// sessions' hand-off cancels what is left of it (a make-up of session 1 still scheduled, its open
// remedy lapsed, no case: these closings keep the fee and owe nothing, DEC-94), its one
// `enrollment_events` row, and the close hook. The weekly time is offered again at once: none of the
// four reasons is in the occupancy's held closings (`slot-occupancy.repository.ts`). A stop's
// release is payments' own `programme_stopped` branch (`share-release.rules.ts`, T011), reached by
// the enrollment's reason; R1b's `CLOSE_RELEASES` is not one of these paths.
import type {
  ProgrammeActionInput,
  ProgrammeAssessmentEndOutput,
  ProgrammeAssessmentEndRefusal,
} from '@ijazah/contracts';
import { localDateIn, startOfLocalDay } from '@ijazah/time';
import { calendarDaysBefore } from '@ijazah/time/calendar';
import { z } from 'zod';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockRows } from '../../platform/db/row-lock.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { LivePublisher } from '../../platform/live/live-publisher.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  type CompensationCase,
  type CompensationReason,
  compensationCasesOf,
  openCompensationCase,
} from '../moderation/index.js';
import { giveBackDiscountUses, type PaidAdditions } from '../pricing/index.js';
import {
  answerClosesAtOf,
  assessmentChainOf,
  type AssessmentOutcome,
  assessmentChainRowsOf,
  REVIEW_STATUSES,
  assessmentOutcome,
  cancelRemainingSessions,
  casesHoldingRemedies,
  newTimeBookedAfterPostponement,
  type NotHeldAnswerHours,
  readAnswerHours,
  REMEDY_CASE_REASONS,
  teacherAbsentTwice,
} from '../sessions/index.js';
import { type AssessmentRow, assessmentRowOf } from './assessment-claims.repository.js';
import { recordEnrollmentEvents } from './enrollment-events.repository.js';
import { moveEnrollment } from './enrollment-side.repository.js';
import { type FreeReturnReason, returnFree } from './free-offers.repository.js';
import { FREE_ASSESSMENT_ZONE } from './free-offers.service.js';
import { lastExtendedAt, withdrawOpenRequests } from './programme-requests.repository.js';
import { closedForNoOffer, closeProgrammeRows, programmeFactsOf } from './programmes.repository.js';
import { offerBasisOf, offerClosesOf } from './programmes.rules.js';
import type { ProgrammeLog } from './programmes.service.js';

/** Payments' `deleteProgrammeCard` (T013: the card deleted), handed in: booking imports none. */
export type DeleteProgrammeCard = (tx: Transaction, enrollmentId: string) => Promise<void>;

/** Why a programme closes: the enrollment's cancellation reason, or its move. */
export type ProgrammeCloseCause = string;

/** The close hook's writes on booking's tables. */
export interface ProgrammeCloseStore {
  closeProgrammeRows(
    tx: Transaction,
    enrollmentIds: readonly string[],
    closedAt: Date,
  ): Promise<string[]>;
  withdrawOpenRequests(tx: Transaction, enrollmentIds: readonly string[]): Promise<number>;
  /** 006:T057: the closed programmes' unspent discount uses; a spec's store may have none. */
  giveBackDiscountUses?(
    tx: Transaction,
    enrollmentIds: readonly string[],
    cause: ProgrammeCloseCause,
    dependencies: Pick<ProgrammeCloseDependencies, 'paidAdditions' | 'log'>,
  ): Promise<unknown>;
}

export const programmeCloseStore: ProgrammeCloseStore = {
  closeProgrammeRows,
  withdrawOpenRequests,
  giveBackDiscountUses,
};

/** What the close hook is built over; the composition root binds payments' entry and the log. */
export interface ProgrammeCloseDependencies {
  readonly deleteProgrammeCard: DeleteProgrammeCard;
  /** 006:T057: payments' additions on paid orders; where none is bound a use is kept. */
  readonly paidAdditions?: PaidAdditions | undefined;
  readonly log: ProgrammeLog;
  /** The database's clock on the transaction (`clock_timestamp()`), the close's instant. */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  readonly store?: ProgrammeCloseStore;
}

/**
 * Where a composition root has not bound payments' entry yet (the follow-up under T013): no saved
 * card exists before T013 writes one, so deleting none is what payments' stub does too.
 */
export const noProgrammeCardYet: DeleteProgrammeCard = () => Promise.resolve();

/**
 * The close hook (this file's head): the programmes among `enrollmentIds` not yet closed, closed,
 * their open items withdrawn and their cards deleted; the ids closed, in id order.
 */
export async function closeProgrammes(
  tx: Transaction,
  enrollmentIds: readonly string[],
  cause: ProgrammeCloseCause,
  dependencies: ProgrammeCloseDependencies,
): Promise<readonly string[]> {
  const store = dependencies.store ?? programmeCloseStore;
  const clock = dependencies.clock ?? clockTimestamp;
  const closed = await store.closeProgrammeRows(tx, enrollmentIds, await clock(tx));
  if (closed.length === 0) return closed;
  await store.withdrawOpenRequests(tx, closed);
  await store.giveBackDiscountUses?.(tx, closed, cause, dependencies);
  for (const enrollmentId of closed) {
    await dependencies.deleteProgrammeCard(tx, enrollmentId);
    dependencies.log.info({ enrollmentId, reason: cause }, 'A programme was closed');
  }
  return closed;
}

/** The programme's own closings (R-505, R-513, FR-709; 006:T017, FR-725: an approved stop). */
export type ProgrammeEndReason =
  | 'offer_declined'
  | 'offer_lapsed'
  | 'assessment_refused'
  | 'programme_stopped'
  // 006:T029 (B-FA; SRS DEC-118; FR-757, FR-758): the assessment will not happen.
  | 'assessment_not_suitable';

/** What the programme's own end writes, over the owners' entries. */
export interface ProgrammeEndStore {
  moveToCancelled(
    tx: Transaction,
    enrollmentId: string,
    reason: ProgrammeEndReason,
  ): Promise<boolean>;
  cancelRemainingSessions(tx: Transaction, enrollmentId: string, now: Date): Promise<void>;
  recordCancelled(
    tx: Transaction,
    enrollmentId: string,
    reason: ProgrammeEndReason,
    occurredAt: Date,
  ): Promise<void>;
}

export const programmeEndStore: ProgrammeEndStore = {
  moveToCancelled: (tx, enrollmentId, reason) =>
    moveEnrollment(tx, enrollmentId, { status: 'cancelled', cancellationReason: reason }),
  cancelRemainingSessions: async (tx, enrollmentId, now) => {
    // No case: the programme's own closings keep the fee and owe nothing (DEC-94).
    await cancelRemainingSessions(tx, [enrollmentId], now, () => Promise.resolve(null));
  },
  recordCancelled: (tx, enrollmentId, cancellationReason, occurredAt) =>
    recordEnrollmentEvents(tx, [
      { kind: 'cancelled', enrollmentId, cancellationReason, occurredAt },
    ]),
};

/**
 * The programme's own end (this file's head): the enrollment `cancelled` with `reason`, what is left
 * of it cancelled, its event, then the close hook; whether the enrollment moved. The caller holds the
 * programme's row, then the enrollment's.
 */
export async function endProgramme(
  tx: Transaction,
  enrollmentId: string,
  reason: ProgrammeEndReason,
  dependencies: ProgrammeCloseDependencies & { readonly end?: ProgrammeEndStore },
): Promise<boolean> {
  const end = dependencies.end ?? programmeEndStore;
  const now = await (dependencies.clock ?? clockTimestamp)(tx);
  if (!(await end.moveToCancelled(tx, enrollmentId, reason))) return false;
  await end.cancelRemainingSessions(tx, enrollmentId, now);
  await end.recordCancelled(tx, enrollmentId, reason, now);
  await closeProgrammes(tx, [enrollmentId], reason, dependencies);
  return true;
}

// ---------------------------------------------------------------------------------------------
// 006:T029 of specs/006-programme (B-FA; SRS DEC-115, DEC-118; FR-744, FR-757, FR-758; the owner's
// Q-d3 (a) of 2026-12-01).
//
// THE FREE RETURN (FR-744). A counted free assessment is given back on the teacher's or an
// administrator's cancellation, the teacher absent twice, or the teacher's postponement with no
// suitable time: `free_returned_at` at the database's instant and its reason, together (rule 89),
// through lane f's one writer (`returnFree`, conditional on the programme free and not returned), so
// a return is never written twice. One info line of ids and the reason (FR-760); none where nothing
// was returned. The caller holds the programme's row.
//
// THE REFUND CLOSE (FR-757, FR-758). An assessment that will not happen closes its programme
// `assessment_not_suitable` by the programme's own end (`endProgramme`: the enrollment cancelled, its
// sessions, the event, the close hook). A paid one opens the enrollment's `assessment_refund_request`
// case (or joins the open one); the administrator decides the fee and refunds it by hand (DEC-82), so
// nothing here holds or moves an amount (R-MONEY-6). A free one's count is returned first and no case
// opens (lane s's Q-s5 (a): the programme closed too). The caller holds the programme's row, then the
// enrollment's (the close hook's order); the case's own enrollment lock is the one already held.

/** What the return and the refund close write over the owners' entries; faked in a spec. */
export interface AssessmentRefundStore {
  openCase(
    tx: Transaction,
    enrollmentId: string,
    reason: CompensationReason,
  ): Promise<CompensationCase>;
  returnFree(
    tx: Transaction,
    enrollmentId: string,
    at: Date,
    reason: FreeReturnReason,
  ): Promise<boolean>;
}

export const assessmentRefundStore: AssessmentRefundStore = {
  openCase: openCompensationCase,
  returnFree,
};

/** The dependencies of the return and the refund close. */
export type AssessmentRefundDependencies = ProgrammeCloseDependencies & {
  readonly end?: ProgrammeEndStore;
  readonly refund?: AssessmentRefundStore;
};

/** The free assessment of `enrollmentId` returned with `reason` (this block's head); whether it was. */
export async function returnFreeAssessment(
  tx: Transaction,
  enrollmentId: string,
  reason: Exclude<FreeReturnReason, 'admin_returned'>,
  dependencies: Pick<AssessmentRefundDependencies, 'log' | 'clock' | 'refund'>,
): Promise<boolean> {
  const refund = dependencies.refund ?? assessmentRefundStore;
  const at = await (dependencies.clock ?? clockTimestamp)(tx);
  if (!(await refund.returnFree(tx, enrollmentId, at, reason))) return false;
  dependencies.log.info({ enrollmentId, reason }, 'A free assessment was returned');
  return true;
}

/**
 * 006:T069 (batch A1, N3; FR-744): `returnFreeAssessment` for an assessment not held yet, as others
 * end its programme. `delivered` counts the student's own absence, so that one stays counted. The
 * caller holds the programme's row; the writer is conditional, so a second end returns nothing.
 */
export async function returnUnheldFreeAssessment(
  tx: Transaction,
  enrollmentId: string,
  reason: Exclude<FreeReturnReason, 'admin_returned'>,
  dependencies: Pick<AssessmentRefundDependencies, 'log' | 'clock' | 'refund'> & {
    readonly outcome?: (tx: Transaction, enrollmentId: string) => Promise<AssessmentOutcome>;
  },
): Promise<boolean> {
  const { kind } = await (dependencies.outcome ?? assessmentOutcome)(tx, enrollmentId);
  if (kind === 'delivered') return false;
  return returnFreeAssessment(tx, enrollmentId, reason, dependencies);
}

/** Payments' read, handed in: the assessment's fee was paid and not refunded whole. */
export type AssessmentFeeStandsOf = (tx: Transaction, enrollmentId: string) => Promise<boolean>;

/**
 * What closing a request no offer came for does with the assessment's fee: `returns`, a case opens
 * that asks for it; `asked_back`, a case already open on it decides, and no second one opens;
 * `kept`, the student missed the assessment; `awaits_ruling`, the assessment is under dispute, so
 * nobody knows yet, and the request is not closed until it is ruled (`programmes.decide`).
 */
export type FeeOnClose = 'returns' | 'asked_back' | 'kept' | 'awaits_ruling';

/** The cases that decide the assessment's fee: its own, and those an assessment not held was handed to. */
const FEE_CASES: ReadonlySet<string> = new Set<CompensationReason>([
  'assessment_refund_request',
  ...REMEDY_CASE_REASONS,
]);

/** The two owners' reads `feeOnCloseOf` takes, faked in a spec. */
export interface FeeOnCloseReads {
  readonly chainRowsOf: typeof assessmentChainRowsOf;
  readonly casesOf: typeof compensationCasesOf;
}

const feeOnCloseReads: FeeOnCloseReads = {
  chainRowsOf: assessmentChainRowsOf,
  casesOf: compensationCasesOf,
};

/** Whether a dispute waits for its ruling anywhere along `chain`. */
const disputeOpenOn = (chain: ReturnType<typeof assessmentChainOf>): boolean =>
  chain.some(({ status }) => status === 'disputed');

const UNDER_REVIEW: ReadonlySet<string> = new Set(REVIEW_STATUSES);

/**
 * What the enrollment's assessment waits for before anyone knows whether it was held, for the
 * administrator's reads: a dispute's ruling, or its place in the review queue (below the threshold, or an
 * outage recorded over it; PR #188's third review, finding 2). Null, neither.
 */
export async function assessmentWaitsForOf(
  tx: Transaction,
  enrollmentId: string,
): Promise<'ruling' | 'review' | null> {
  const chain = assessmentChainOf(await assessmentChainRowsOf(tx, enrollmentId));
  if (disputeOpenOn(chain)) return 'ruling';
  return chain.some(({ status }) => UNDER_REVIEW.has(status)) ? 'review' : null;
}

/**
 * 006:T079 (the owner, 2026-12-23, «لو الطلب اتقفل لأن المعلم مابعتش، رسوم التقييم ترجع للطالب والمعلم ماياخدش
 * حاجة»; SRS DEC-183): what becomes of the assessment's fee as the administration closes a request no
 * offer came for. A paid one is asked back, unless the student missed it (`student_no_show` along
 * session 1's chain), as payments releases it (`assessmentOwed`, `share-release.rules.ts`); a dispute
 * open on the chain is ruled first. Null where there is nothing to give back: a free
 * assessment (its count is returned by hand, FR-744), a package booked again with none, whose carried fee
 * stays with the assessment it paid for (DEC-186), or a fee already refunded whole.
 */
export async function feeOnCloseOf(
  tx: Transaction,
  {
    enrollmentId,
    assessmentKind,
  }: { readonly enrollmentId: string; readonly assessmentKind: 'paid' | 'free' | 'none' },
  /** None bound (a spec), the fee stands. */
  feeStands?: AssessmentFeeStandsOf,
  { chainRowsOf, casesOf }: FeeOnCloseReads = feeOnCloseReads,
): Promise<FeeOnClose | null> {
  if (assessmentKind !== 'paid') return null;
  if (feeStands !== undefined && !(await feeStands(tx, enrollmentId))) return null;
  const cases = await casesOf(tx, enrollmentId);
  if (cases.some(({ status, reason }) => status === 'open' && FEE_CASES.has(reason))) {
    return 'asked_back';
  }
  const chain = assessmentChainOf(await chainRowsOf(tx, enrollmentId));
  if (disputeOpenOn(chain)) return 'awaits_ruling';
  return chain.some(({ status }) => status === 'student_no_show') ? 'kept' : 'returns';
}

/**
 * Whether the teacher's dropout leaves the fee owed back with no case open on it: payments' answer
 * (`feeLeftByDropoutOf`), handed in (R-208).
 */
export type FeeLeftByDropoutOf = (tx: Transaction, enrollmentId: string) => Promise<boolean>;

/**
 * Whether the fee is owed back once a ruling is written, no open case deciding it. Another objection on the
 * same assessment may still wait for its ruling (PR #188's third review, finding 1): the close waits for it
 * (`awaits_ruling`), but here nobody asks again unless it moves the student's absence, so a session under
 * dispute is read as recorded, and the fee has its case now; the case says that a ruling still waits
 * (`payments.caseAmount`, `awaitsRuling`).
 */
export async function feeOwedAfterRuling(
  tx: Transaction,
  facts: { readonly enrollmentId: string; readonly assessmentKind: 'paid' | 'free' | 'none' },
  feeStands: AssessmentFeeStandsOf | undefined,
  reads: FeeOnCloseReads,
): Promise<boolean> {
  const fee = await feeOnCloseOf(tx, facts, feeStands, reads);
  if (fee !== 'awaits_ruling') return fee === 'returns';
  const chain = assessmentChainOf(await reads.chainRowsOf(tx, facts.enrollmentId));
  return !chain.some(
    ({ status, outcomeUnderDispute }) =>
      (status === 'disputed' ? outcomeUnderDispute : status) === 'student_no_show',
  );
}

/** What `openFeeCaseAfterRuling` reads and opens, faked in a spec. */
export interface FeeAfterRulingStore {
  readonly programmeFactsOf: typeof programmeFactsOf;
  readonly closedForNoOffer: typeof closedForNoOffer;
  /** `feeOwedAfterRuling`; `everyCase`, any open case for a make-up decides the fee, holding one or not. */
  feeOwed(
    tx: Transaction,
    facts: { readonly enrollmentId: string; readonly assessmentKind: 'paid' | 'free' | 'none' },
    feeStands: AssessmentFeeStandsOf | undefined,
    options: { readonly everyCase: boolean },
  ): Promise<boolean>;
  readonly casesOf: typeof compensationCasesOf;
  readonly openCase: AssessmentRefundStore['openCase'];
}

const HANDED_A_MAKEUP: ReadonlySet<string> = new Set<CompensationReason>(REMEDY_CASE_REASONS);

/**
 * The enrollment's cases but those open for a make-up that hold none: one an administrator opened by hand
 * for another matter shows no amount and decides no fee (PR #188's second review, finding 2). Asked after a
 * ruling, where nobody is asked. At a close, on the panel's closed programme (`feeOnCloseOf`), and after an
 * outage's review of a request closed for want of an offer, every open one counts: before the outage was
 * recorded the panel may have said that the assessment was not held, and its own button opens such a case
 * for the fee (PR #188's third review, finding 2).
 */
async function casesDecidingAfterRuling(
  tx: Transaction,
  enrollmentId: string,
): ReturnType<typeof compensationCasesOf> {
  const cases = await compensationCasesOf(tx, enrollmentId);
  const handed = cases.filter(
    ({ status, reason }) => status === 'open' && HANDED_A_MAKEUP.has(reason),
  );
  const holding = await casesHoldingRemedies(
    tx,
    handed.map(({ caseId }) => caseId),
  );
  return cases.filter((one) => !handed.includes(one) || holding.has(one.caseId));
}

const feeAfterRulingStore: FeeAfterRulingStore = {
  programmeFactsOf,
  closedForNoOffer,
  feeOwed: (tx, facts, feeStands, { everyCase }) =>
    feeOwedAfterRuling(tx, facts, feeStands, {
      chainRowsOf: assessmentChainRowsOf,
      casesOf: everyCase
        ? compensationCasesOf
        : () => casesDecidingAfterRuling(tx, facts.enrollmentId),
    }),
  casesOf: compensationCasesOf,
  openCase: openCompensationCase,
};

/**
 * 006:T079 (SRS DEC-183): the student disputed a missed assessment after the administration closed its
 * request for want of an offer, and won: the fee the close kept is asked back now, in the case the close
 * would have opened. 006:T082 (SRS DEC-199; PR #188's first review, finding 1): the same where the
 * teacher's dropout ended it before the rest was paid and its case, which showed nothing to give back
 * while the student was recorded absent, was closed before the ruling; one still open shows the fee by
 * itself; and the same where the ruling itself dismissed the system's case that was to decide the fee
 * (PR #188's second review, finding 1). By the outcome as just written, on the ruling's own transaction;
 * nothing on an enrollment closed otherwise or still running. The caller holds the programme's row, the
 * enrollment's and the sessions', so the case's own enrollment lock is one already held. `onlyFirst`,
 * the review's (`fee-after-ruling.ts`): none where the fee was ever asked back, a decided case included.
 * `onlyNoOffer`, that dismissed case's: a dropout's own case showed the fee and decided it.
 */
export async function openFeeCaseAfterRuling(
  tx: Transaction,
  enrollmentId: string,
  {
    log,
    feeStands,
    feeLeftByDropout = async () => false,
    onlyFirst = false,
    onlyNoOffer = false,
    store = feeAfterRulingStore,
  }: {
    readonly log: ProgrammeLog;
    readonly feeStands?: AssessmentFeeStandsOf | undefined;
    /** None bound (a spec), no dropout is known. */
    readonly feeLeftByDropout?: FeeLeftByDropoutOf | undefined;
    readonly onlyFirst?: boolean;
    readonly onlyNoOffer?: boolean;
    readonly store?: FeeAfterRulingStore;
  },
): Promise<boolean> {
  const noOffer = await store.closedForNoOffer(tx, enrollmentId);
  if (!noOffer && (onlyNoOffer || !(await feeLeftByDropout(tx, enrollmentId)))) return false;
  const facts = await store.programmeFactsOf(tx, enrollmentId);
  const everyCase = noOffer && onlyFirst;
  if (facts === null || !(await store.feeOwed(tx, facts, feeStands, { everyCase }))) return false;
  if (onlyFirst) {
    const cases = await store.casesOf(tx, enrollmentId);
    if (cases.some(({ reason }) => reason === 'assessment_refund_request')) return false;
  }
  const { caseId } = await store.openCase(tx, enrollmentId, 'assessment_refund_request');
  log.info(
    { enrollmentId, caseId, reason: 'assessment_refund_request' },
    'A ruling asked an assessment’s fee back',
  );
  return true;
}

/** What the refund close did. */
export interface AssessmentRefundClose {
  readonly closed: boolean;
  /** The `assessment_refund_request` case, on a paid assessment. */
  readonly caseId?: string;
  /** Whether a free assessment's count was returned. */
  readonly returned: boolean;
}

/** The close of an assessment that will not happen (this block's head). */
export async function closeAssessmentForRefund(
  tx: Transaction,
  enrollmentId: string,
  kind: 'paid' | 'free',
  freeReturnReason: 'teacher_absent' | 'teacher_postponed_no_time',
  dependencies: AssessmentRefundDependencies,
): Promise<AssessmentRefundClose> {
  const refund = dependencies.refund ?? assessmentRefundStore;
  const returned =
    kind === 'free' &&
    (await returnFreeAssessment(tx, enrollmentId, freeReturnReason, dependencies));
  const closed = await endProgramme(tx, enrollmentId, 'assessment_not_suitable', dependencies);
  if (kind === 'free') return { closed, returned };
  const { caseId } = await refund.openCase(tx, enrollmentId, 'assessment_refund_request');
  return { closed, caseId, returned };
}

/**
 * 006:T029 (SRS DEC-118's note; FR-757's note; the owner's Q-s8 of 2026-12-01): why the student's
 * cancel after the teacher's postponement is refused, or null where it is admitted: no teacher's
 * postponement of the assessment; a new time booked since (never cancelled this way again); or fewer
 * than `days` (`assessment_no_time_cancel_days`, 3) Cairo days since the postponement's own, the
 * cancel admitted from the start of that Cairo day (postponed Monday: admitted from Thursday 00:00
 * Cairo), counted by `packages/time` (R-TIME-2). Pure; nothing closes by itself.
 */
export type NoTimeCancelRefusal =
  'not_teacher_postponed' | 'new_time_booked' | 'no_time_wait_not_passed';

export function noTimeCancelRefusalOf(facts: {
  readonly teacherPostponedAt: Date | null;
  readonly newTimeBooked: boolean;
  readonly now: Date;
  readonly days: number;
}): NoTimeCancelRefusal | null {
  if (facts.teacherPostponedAt === null) return 'not_teacher_postponed';
  if (facts.newTimeBooked) return 'new_time_booked';
  const opensAt = noTimeCancelOpensAfter(facts.teacherPostponedAt, facts.days);
  return facts.now.getTime() < opensAt.getTime() ? 'no_time_wait_not_passed' : null;
}

/**
 * B-FA lane x (Q-p2): the instant the cancel is admitted from, the start of the Cairo day `days`
 * after the postponement's own (`packages/time`, R-TIME-2): the one source of
 * `no_time_wait_not_passed` and of `sessions.get`'s `noTimeCancelOpensAt`.
 */
function noTimeCancelOpensAfter(teacherPostponedAt: Date, days: number): Date {
  const postponedDay = localDateIn(teacherPostponedAt, FREE_ASSESSMENT_ZONE);
  const openDay = calendarDaysBefore(postponedDay, -days);
  return new Date(startOfLocalDay(openDay, FREE_ASSESSMENT_ZONE));
}

// ---------------------------------------------------------------------------------------------
// 006:T029 of specs/006-programme (B-FA; SRS DEC-118's note; FR-757's and FR-758's notes; the owner's
// Q-s5.2 (a) and Q-s8 of 2026-12-01; lane s's Q-s4 (a)): the student's end of an assessment that will
// not happen, `programme.noSuitableTime` and `programme.requestRefund`, each keyed (`run`).
//
// THE LOCKS (kernel.md's row; the close hook's order). The programme read with no lock for its
// student, then `programmes` and `enrollments`, the programme read again under them, its assessment
// columns, session 1's chain and the database's clock; then `closeAssessmentForRefund` (the free
// return, the programme's end, a paid one's case, `disputes` last).
//
// THE REFUSALS, each `CONFLICT` with its cause, writing nothing and logging one line of ids and the
// cause (FR-760): a programme no longer awaiting its offer `closed`; then `noSuitableTime`'s
// `not_teacher_postponed`, `new_time_booked`, `no_time_wait_not_passed` (`noTimeCancelRefusalOf`,
// `assessment_no_time_cancel_days`), or `requestRefund`'s `not_absent_twice`. A stranger NOT_FOUND.
// Nothing here closes by itself: each end is the student's tap.

/** The days after the teacher's postponement before the student may cancel (SRS §3.14, 3). */
export const NO_TIME_CANCEL_DAYS_SETTING = 'assessment_no_time_cancel_days';

/** What the ends read and lock; faked in a spec. */
export interface AssessmentEndStore {
  programmeFactsOf(
    tx: Transaction,
    enrollmentId: string,
  ): Promise<{
    readonly studentUserId: string;
    readonly teacherUserId: string;
    readonly status: string;
  } | null>;
  lockProgramme(tx: Transaction, enrollmentId: string): Promise<void>;
  lockEnrollment(tx: Transaction, enrollmentId: string): Promise<void>;
  assessmentOf(tx: Transaction, enrollmentId: string): Promise<AssessmentRow | null>;
  /** Session 1's chain, sessions' entry: a new time booked since a postponement, the teacher absent twice. */
  chainFacts(
    tx: Transaction,
    enrollmentId: string,
  ): Promise<{ readonly newTimeBooked: boolean; readonly teacherAbsentTwice: boolean }>;
}

export const assessmentEndStore: AssessmentEndStore = {
  programmeFactsOf,
  lockProgramme: (tx, enrollmentId) => lockRows(tx, 'programmes', [enrollmentId]),
  lockEnrollment: (tx, enrollmentId) => lockRows(tx, 'enrollments', [enrollmentId]),
  assessmentOf: assessmentRowOf,
  chainFacts: async (tx, enrollmentId) => {
    const chain = await assessmentChainRowsOf(tx, enrollmentId);
    return {
      newTimeBooked: newTimeBookedAfterPostponement(chain),
      teacherAbsentTwice: teacherAbsentTwice(chain),
    };
  },
};

/** What the ends are built over; the composition root binds the kernel's and payments' entries. */
export interface AssessmentEndDependencies {
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  readonly settings: SettingsReader;
  readonly log: ProgrammeLog;
  readonly deleteProgrammeCard: DeleteProgrammeCard;
  /** 006:T057: as `ProgrammeCloseDependencies`'. */
  readonly paidAdditions?: PaidAdditions | undefined;
  readonly clock?: (tx: Transaction) => Promise<Date>;
  readonly store?: AssessmentEndStore;
  /** `closeAssessmentForRefund` by default; faked in a spec. */
  readonly close?: typeof closeAssessmentForRefund;
}

/** `programme.noSuitableTime` and `programme.requestRefund`. */
export interface AssessmentEnds {
  noSuitableTime(
    studentUserId: string,
    input: ProgrammeActionInput,
    live: Pick<LivePublisher, 'afterCommit'>,
  ): Promise<ProgrammeAssessmentEndOutput>;
  requestRefund(
    studentUserId: string,
    input: ProgrammeActionInput,
    live: Pick<LivePublisher, 'afterCommit'>,
  ): Promise<ProgrammeAssessmentEndOutput>;
}

/** The days' read-site schema: whole days, at least 1 (the registry bounds them, 1 to 28). */
const wholeDays = z.int().positive();

export function createAssessmentEnds(dependencies: AssessmentEndDependencies): AssessmentEnds {
  const store = dependencies.store ?? assessmentEndStore;
  const clock = dependencies.clock ?? clockTimestamp;
  const close = dependencies.close ?? closeAssessmentForRefund;

  const end = (
    scope: 'programme.noSuitableTime' | 'programme.requestRefund',
    studentUserId: string,
    { idempotencyKey, ...input }: ProgrammeActionInput,
    live: Pick<LivePublisher, 'afterCommit'>,
    refusalOf: (
      tx: Transaction,
      enrollmentId: string,
      assessment: AssessmentRow,
    ) => Promise<ProgrammeAssessmentEndRefusal | null>,
  ): Promise<ProgrammeAssessmentEndOutput> => {
    const ids = { studentUserId, enrollmentId: input.enrollmentId };
    const refused = (cause: ProgrammeAssessmentEndRefusal): DomainError => {
      dependencies.log.info({ ...ids, reason: cause }, 'An assessment end was refused');
      return markRefusalLogged(
        new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: cause }] }),
      );
    };
    return dependencies.idempotency.run(
      { scope, key: idempotencyKey, actorId: studentUserId, input },
      async (tx) => {
        const seen = await store.programmeFactsOf(tx, input.enrollmentId);
        if (seen === null || seen.studentUserId !== studentUserId) {
          throw new DomainError('NOT_FOUND');
        }
        await store.lockProgramme(tx, input.enrollmentId);
        await store.lockEnrollment(tx, input.enrollmentId);
        const facts = await store.programmeFactsOf(tx, input.enrollmentId);
        const assessment = await store.assessmentOf(tx, input.enrollmentId);
        if (facts === null || assessment === null) throw new DomainError('NOT_FOUND');
        const kind = openAssessmentKindOf(facts.status, assessment);
        if (kind === null) throw refused('closed');
        const cause = await refusalOf(tx, input.enrollmentId, assessment);
        if (cause !== null) throw refused(cause);
        const reason =
          scope === 'programme.requestRefund' ? 'teacher_absent' : 'teacher_postponed_no_time';
        const done = await close(tx, input.enrollmentId, kind, reason, {
          deleteProgrammeCard: dependencies.deleteProgrammeCard,
          paidAdditions: dependencies.paidAdditions,
          log: dependencies.log,
          clock,
        });
        if (!done.closed) throw refused('closed');
        dependencies.log.info({ ...ids, scope, kind }, 'An assessment was ended');
        live.afterCommit([facts.studentUserId, facts.teacherUserId], {
          type: 'enrollment',
          enrollmentId: input.enrollmentId,
        });
        return {
          closed: true as const,
          refund: kind === 'free' ? ('free_returned' as const) : ('case_opened' as const),
        };
      },
    );
  };

  return {
    noSuitableTime: (studentUserId, input, live) =>
      end('programme.noSuitableTime', studentUserId, input, live, async (tx, id, assessment) => {
        // One transaction: its reads in turn.
        const days = await dependencies.settings.read(NO_TIME_CANCEL_DAYS_SETTING, wholeDays);
        const chain = await store.chainFacts(tx, id);
        const now = await clock(tx);
        return noTimeCancelRefusalOf({
          teacherPostponedAt: assessment.teacherPostponedAt,
          newTimeBooked: chain.newTimeBooked,
          now,
          days,
        });
      }),
    requestRefund: (studentUserId, input, live) =>
      end('programme.requestRefund', studentUserId, input, live, async (tx, id) =>
        refundRequestRefusalOf(await store.chainFacts(tx, id)),
      ),
  };
}

/**
 * Both ends' first refusal, `closed` (null): the enrollment no longer confirmed, the programme past
 * its offer, or a programme with no assessment; else the assessment's kind. One rule for the ends
 * and their read fields below.
 */
function openAssessmentKindOf(
  status: string,
  assessment: Pick<AssessmentRow, 'state' | 'kind'>,
): 'paid' | 'free' | null {
  if (status !== 'confirmed' || assessment.state !== 'awaiting_offer') return null;
  return assessment.kind === 'none' ? null : assessment.kind;
}

/** `programme.requestRefund`'s own refusal: the teacher absent at the assessment and its make-up. */
function refundRequestRefusalOf(chain: {
  readonly teacherAbsentTwice: boolean;
}): ProgrammeAssessmentEndRefusal | null {
  return chain.teacherAbsentTwice ? null : 'not_absent_twice';
}

/** The ends' facts as their read fields see them, with no lock; null where the ends are shut. */
async function openEndFactsOf(
  tx: Transaction,
  enrollmentId: string,
  store: AssessmentEndStore,
): Promise<{
  readonly assessment: AssessmentRow;
  readonly chain: Awaited<ReturnType<AssessmentEndStore['chainFacts']>>;
} | null> {
  const facts = await store.programmeFactsOf(tx, enrollmentId);
  const assessment = await store.assessmentOf(tx, enrollmentId);
  if (
    facts === null ||
    assessment === null ||
    openAssessmentKindOf(facts.status, assessment) === null
  ) {
    return null;
  }
  return { assessment, chain: await store.chainFacts(tx, enrollmentId) };
}

/**
 * B-FA lane x (T030; Q-p2, the owner's «موافق», 2026-12-01; the review session's «one rule, one
 * place»): `sessions.get`'s `noTimeCancelOpensAt`, read with no lock: the instant
 * `programme.noSuitableTime` is admitted from (`noTimeCancelOpensAfter`, `no_time_wait_not_passed`'s
 * own), or null where the cancel is refused otherwise (`closed`, `not_teacher_postponed`,
 * `new_time_booked`). `days` is `assessment_no_time_cancel_days`, read by the caller.
 */
export async function noTimeCancelOpensAtFor(
  tx: Transaction,
  enrollmentId: string,
  days: number,
  store: AssessmentEndStore = assessmentEndStore,
): Promise<Date | null> {
  const open = await openEndFactsOf(tx, enrollmentId, store);
  if (open === null) return null;
  const { teacherPostponedAt } = open.assessment;
  return teacherPostponedAt === null || open.chain.newTimeBooked
    ? null
    : noTimeCancelOpensAfter(teacherPostponedAt, days);
}

/**
 * B-FA lane x (T030; Q-p3): `programme.get`'s `refundRequestOpen`, read with no lock: whether
 * `programme.requestRefund` would be admitted now, by its own two refusals (`closed`,
 * `not_absent_twice`).
 */
export async function refundRequestOpenOf(
  tx: Transaction,
  enrollmentId: string,
  store: AssessmentEndStore = assessmentEndStore,
): Promise<boolean> {
  const open = await openEndFactsOf(tx, enrollmentId, store);
  return open !== null && refundRequestRefusalOf(open.chain) === null;
}

// ---------------------------------------------------------------------------------------------
// 006:T029 (B-FA; SRS DEC-118; FR-756; the owner's Q-13 (a); the coordinator's Q-s10 (a) of
// 2026-12-01): «while a claim waits, the offer's 24 h and the release wait». A claim holds only while
// it is unanswered and for at most `assessment_not_held_answer_hours` (48) from the claim, by the
// database's clock: a claim 47:59 old holds, at 48:00 it no longer does, and an answer ends it at once.
// Every reader of session 1's outcome in booking reads it through `assessmentOutcomeHeld`, passing the
// hours its factory read, so a lapsed claim never stalls a programme. 002:T247: a claim asking for a
// new time closes 12 hours before it when that is earlier, by sessions' one rule (`answerClosesAtOf`),
// so the hold and the answer never disagree.

/** The answer's hours as every reader reads them: sessions' own (`readAnswerHours`). */
export function answerHoursOf(settings: SettingsReader): Promise<NotHeldAnswerHours> {
  return readAnswerHours(settings);
}

/** Whether `claim` holds the offer at `at` (this block's head). Pure. */
export function claimHolds(
  claim: AssessmentRow['claim'],
  at: Date,
  answerHours: NotHeldAnswerHours,
): boolean {
  if (claim === null || claim.answer !== null) return false;
  return at.getTime() < answerClosesAtOf(claim.at, claim.requested, answerHours).getTime();
}

/** What `assessmentOutcomeHeld` reads; faked in a spec. */
export interface HeldOutcomeReads {
  claimOf(tx: Transaction, enrollmentId: string): Promise<AssessmentRow['claim']>;
  clock(tx: Transaction): Promise<Date>;
  outcome(
    tx: Transaction,
    enrollmentId: string,
    context?: { readonly claimWaiting?: boolean; readonly claimSessionId?: string },
  ): Promise<AssessmentOutcome>;
}

export const heldOutcomeReads: HeldOutcomeReads = {
  claimOf: async (tx, enrollmentId) => (await assessmentRowOf(tx, enrollmentId))?.claim ?? null,
  clock: clockTimestamp,
  outcome: assessmentOutcome,
};

/** Session 1's outcome, `waiting` while a claim holds (this block's head). */
export async function assessmentOutcomeHeld(
  tx: Transaction,
  enrollmentId: string,
  answerHours: NotHeldAnswerHours,
  reads: HeldOutcomeReads = heldOutcomeReads,
): Promise<AssessmentOutcome> {
  const claim = await reads.claimOf(tx, enrollmentId);
  const claimWaiting = claim !== null && claimHolds(claim, await reads.clock(tx), answerHours);
  // 006:T029 amended (FR-756's note): sessions decides by the claim's session (a `done` one holds
  // nothing), so the claim's session goes with it.
  if (!claimWaiting) return reads.outcome(tx, enrollmentId, { claimWaiting });
  return reads.outcome(tx, enrollmentId, { claimWaiting, claimSessionId: claim.sessionId });
}

// ---------------------------------------------------------------------------------------------
// 006:T029 amended (B-FA lane k; SRS DEC-118's note of 2026-12-01, the owner's «موافق على كله»; the
// review session's rule and its additions 5 and 6; FR-756's note; kernel.md's row; review 3, L2-3): a
// «did not happen» claim and its answer are admitted only while the offer's window runs. The window is
// `programme.offer`'s own (`offerBasisOf`, `offerClosesOf`: session 1's outcome as
// `assessmentOutcomeHeld` reads it, a later `no_offer` extension, `programme_offer_limit_hours`), so
// the claim, the answer and the offer never disagree. 006:T079 (SRS DEC-183): while the offer's time is
// open it closes nothing, and the claim keeps its own hours. While the outcome waits (a claim on
// `student_no_show` still holding, a make-up pending) it has no deadline. Read on the caller's
// transaction; a write reads it under its lock on the programme's row (`lockEnrollments` takes
// `programmes` first).

/** The offer's limit (0: open) and the answer's hours, read before the transaction (SRS §3.14). */
export interface OfferWindowHours {
  readonly limitHours: number;
  readonly answerHours: NotHeldAnswerHours;
}

/** What `offerWindowClosesAtOf` reads; faked in a spec. */
export interface OfferWindowReads {
  programmeFactsOf: typeof programmeFactsOf;
  lastExtendedAt(tx: Transaction, enrollmentId: string): Promise<Date | null>;
  outcome(
    tx: Transaction,
    enrollmentId: string,
    answerHours: NotHeldAnswerHours,
  ): Promise<AssessmentOutcome>;
}

export const offerWindowReads: OfferWindowReads = {
  programmeFactsOf,
  lastExtendedAt: (tx, enrollmentId) => lastExtendedAt(tx, enrollmentId, 'no_offer'),
  outcome: (tx, enrollmentId, answerHours) => assessmentOutcomeHeld(tx, enrollmentId, answerHours),
};

/** When the awaited offer's window closes (this block's head); null where none runs. */
export async function offerWindowClosesAtOf(
  tx: Transaction,
  enrollmentId: string,
  hours: OfferWindowHours,
  reads: OfferWindowReads = offerWindowReads,
): Promise<Date | null> {
  const facts = await reads.programmeFactsOf(tx, enrollmentId);
  if (facts?.state !== 'awaiting_offer') return null;
  const outcome = await offerBasisOf(facts, () =>
    reads.outcome(tx, enrollmentId, hours.answerHours),
  );
  return offerClosesOf({
    outcome,
    extendedAt: await reads.lastExtendedAt(tx, enrollmentId),
    limitHours: hours.limitHours,
  });
}
