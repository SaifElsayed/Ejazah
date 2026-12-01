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
// reason only. An enrollment that is no programme, or one already closed, is not touched.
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
import { localDateIn, startOfLocalDay } from '@ijazah/time';
import { calendarDaysBefore } from '@ijazah/time/calendar';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import {
  type CompensationCase,
  type CompensationReason,
  openCompensationCase,
} from '../moderation/index.js';
import { cancelRemainingSessions } from '../sessions/index.js';
import { recordEnrollmentEvents } from './enrollment-events.repository.js';
import { moveEnrollment } from './enrollment-side.repository.js';
import { type FreeReturnReason, returnFree } from './free-offers.repository.js';
import { FREE_ASSESSMENT_ZONE } from './free-offers.service.js';
import { withdrawOpenRequests } from './programme-requests.repository.js';
import { closeProgrammeRows } from './programmes.repository.js';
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
}

export const programmeCloseStore: ProgrammeCloseStore = {
  closeProgrammeRows,
  withdrawOpenRequests,
};

/** What the close hook is built over; the composition root binds payments' entry and the log. */
export interface ProgrammeCloseDependencies {
  readonly deleteProgrammeCard: DeleteProgrammeCard;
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
  const postponedDay = localDateIn(facts.teacherPostponedAt, FREE_ASSESSMENT_ZONE);
  const openDay = calendarDaysBefore(postponedDay, -facts.days);
  const opensAt = Date.parse(startOfLocalDay(openDay, FREE_ASSESSMENT_ZONE));
  return facts.now.getTime() < opensAt ? 'no_time_wait_not_passed' : null;
}
