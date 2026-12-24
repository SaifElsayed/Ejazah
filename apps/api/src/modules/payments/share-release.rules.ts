// 003:T105 (ADR 0025 D2, SRS DEC-81, DEC-85, DEC-86, DEC-89; the notes under T105, Q-4 (a), Q-5 (a)):
// which releases of a teacher's share an enrollment owes, and when each falls due. Pure: no clock is
// read and no table, the caller hands in the facts and `now`; the amounts are `packages/money`'s
// (R-MONEY-5). The sweep writes each one due and not yet written; the reads show the rest as held,
// with when it would fall due. One order of a package carries the share (Q-B1-10 (a): its first
// paid order with a share); a programme's share is every paid order's (006:T011, below).
//
// THE MILESTONES (brief-lane-b1.md §4, with the owner's answers of 2026-11-18 to Q-B1-1 to Q-B1-11,
// all (a), «موافق على كله»; each answer behind one function below):
// - `recitation_end`: recitation; the enrollment `completed`; its last session's dispute window
//   passed; no case open. The whole share less the teacher's share of any refund
//   (`refundShareOf`, Q-B1-1 (a)), never below nothing.
// - `ijazah_half`: `ijazah_track`; delivered (`done`) sessions reaching half the package's count
//   (`halfReached`, Q-B1-2 (a)); no case open; after the dispute window of the session that reached
//   it (`halfWindowHours`, Q-B1-3 (a)). The order's kept percent
//   of the share (`teacherShare`, T104's rounding up). Not owed once the enrollment completed short
//   of the half: its end then owes the whole rest.
// - `ijazah_end`: `ijazah_track`; on the recitation condition. The share less what earlier releases
//   gave and less the teacher's share of any refund (`shareLeft`, Q-B1-1 (a)).
// - `teacher_dropout`: was recitation's share of the sessions delivered and missed on a close
//   `teacher_ended` or `absence_termination` (003:T110, Q-C3 (b)). 006:T027 (SRS DEC-119, the
//   owner's Q-m2 re-asked, 2026-12-01): no longer planned on either track; a recitation dropout
//   releases nothing to the teacher, and an ijazah dropout owes nothing more (DEC-85).
// - `student_complaint_close`: either track; closed with a case `student_fault_confirmed` or
//   `student_banned`; the last counted session's dispute window passed; no case open. The share of
//   the sessions delivered and of those the student missed (`student_no_show`, consumed)
//   less what earlier releases gave, never below nothing (`complaintCloseAmount`, Q-B1-5 (a)).
// - `direct_end` (003:T125; SRS DEC-104, DEC-96; Q-1 (a) to Q-3 (a)): either track; closed with a
//   case `admin_ended` (the student's stop), `account_deleted` (a student's deletion by an
//   administrator) or `gender_correction`; the complaint close's arithmetic under its own name, held
//   while the case is open. A programme's `admin_ended` that covered its suspension
//   (`coversSuspension`, the fact its case reads) stays a dropout: nothing more (006:T012 as amended).
// A delivered make-up (numbered past the package's count) takes the value of the session it makes
// up (`valuedSequence`, Q-B1-4 (a)); its original, never delivered, is not counted twice.
// A disputed session counts by its frozen outcome, as sessions' `progress.ts` counts it; one not yet
// written counts as nothing. «No case open» is moderation's open matter (a dispute, a case or a
// complaint). A release whose amount is nothing is not owed.
//
// THE PROGRAMME (006:T011; FR-703, FR-706b, FR-725, FR-728; R-512; DEC-94; the owner's Q-5 (a) of
// 2026-11-23). An enrollment whose paid orders hold an `assessment` is a programme
// (`programmeSharesOf`); every other keeps the rules above, on its first order. The worked example:
// an offer of 10,000 EGP, the fee 500 EGP, 70 %, 25 %.
// - Not continued (no `rest_in_full` or month paid): nothing is listed while the student decides.
//   `assessment` on a close `offer_declined`, `offer_lapsed` or `assessment_refused`, where the
//   assessment was held (`assessmentHeld`: session 1's chain consumed, `done` or `student_no_show`;
//   PR #158 r1 Follow-up 1 (a), the owner: where it was not, nothing, the fee the administrator's
//   compensation case's): the assessment
//   order's share (350 of 500), due at the latest of the close, `pay_by` where an offer was sent,
//   and session 1's dispute window (`assessmentDueAt`); never due while a `pay_blocked` item is open.
//   006:T079 (SRS DEC-183): on `assessment_refused`, closed because no offer came, owed only where the
//   student missed the assessment; held, its fee goes back to the student (`assessmentOwed`).
// - Continued: `ijazah_half` = 25 % × the share of the price as paid (1,750 in full, 1,837.50 by
//   months), capped at the paid orders' shares less the releases written (`programmeHalf`), on the
//   N + 1 count; `ijazah_end` = the paid orders' shares − every release written and the half owed −
//   the refund's share (5,250 / 5,512.50); `programme_stopped` (an approved stop) the same after the
//   last consumed session's window (done or a student's no-show; FU-E2 (a)). A second stop writes
//   nothing (rule 62; not scheduled).
// 006:T012: a programme's close on a complaint against the student releases each session's share by
// its own order (`programmePlaces`, `sumByOrder`); a dropout releases nothing more (DEC-85).
// 006:T027 (SRS DEC-116, DEC-117; FR-747 to FR-751, FR-753; Q-6 (a), Q-7 (a)), amending the above: a
// programme is told by its row, never by an `assessment` order (a free assessment, or a programme
// with none, has none); the half's base is the share of the offer's total in both plans (1,750);
// the half counts the offer's sessions only, the assessment never (40: the 20th offer session); a
// free assessment holds and releases nothing, its session 1 valued by no order; a recitation
// programme's end releases its paid shares and its teacher's dropout the sessions taken, each by its
// own order.
// 003:T154 (SRS DEC-187; the owner, 2026-12-23; replacing T149's and T153's rule): a session the student
// missed and the teacher attended (`student_no_show`) is the teacher's, wherever it falls: an end takes
// nothing off for the last ones, whether the student renewed or not. 4 lessons at 140, the fourth
// missed: 560. One the teacher missed too is none (`both_no_show`, made up as the teacher's own absence is).
// 006:T071 (FR-703): `ijazah_end` of a programme paid by months has no date until its last month exists.
import type { PackageTrack, ShareReleaseMilestone } from '@ijazah/contracts';
import {
  lowest,
  MORE_THAN_ANY_ORDER_PIASTERS,
  type Money,
  type Piasters,
  piasters,
  shareLeft,
  shareOfSessions,
  sumOf,
  teacherShare,
} from '@ijazah/money';
import { addHours } from '@ijazah/time';

import { type OrderRefund, takenOffBy } from './order-refund.js';

/** A session as the rules read it: its number, its end, and its outcome (a disputed one's frozen). */
export interface ReleaseSession {
  readonly sequenceNumber: number;
  readonly endsAt: Date;
  /** The session's status, a disputed one's frozen outcome, or undefined while none is written. */
  readonly outcome: string | undefined;
  /** A make-up's: the sequence number of the original session it makes up, through any chain. */
  readonly madeUpSequence?: number;
  /** 006:T012 (R-507, R-512): an offer session's programme month; absent on every other. */
  readonly programmeMonth?: number;
}

/** A paid order and its share (ERD §7). */
export interface ReleaseOrder {
  readonly paymentId: string;
  /** 006:T011 (R-502): what the order pays for; `package` on every order before the programme. */
  readonly kind: 'package' | 'assessment' | 'rest_in_full' | 'instalment';
  /** 006:T012: an `instalment` order's month; null on any other. */
  readonly instalmentMonth: number | null;
  /**
   * 006:T011: the pounds the order brought (an `assessment` order's is the fee); 006:T062 (FR-813): null
   * while an order in another currency's are not known.
   */
  readonly paid_piasters: Piasters | null;
  /** The teacher's share of them; null as `paid_piasters` is, never 0. */
  readonly share_piasters: Piasters | null;
  /** 006:T062 (FR-814): what the platform adds of its own, paid outside the gateway. */
  readonly topup_piasters: Piasters;
  /** The teacher's share rate kept on the order (T104). */
  readonly sharePercent: number;
  /** The ijazah half's percent kept on an `ijazah_track` order; null on any other. */
  readonly halfPercent: number | null;
  /** The order's refunded total (T102), against its price (006:T063); null for none. */
  readonly refund: OrderRefund | null;
  /**
   * 006:T014 (Q-5 (a)): when the confirm step processed the order (`confirmed_at`); null or absent
   * while it has not.
   */
  readonly processedAt?: Date | null;
  /** 006:T065 (FR-817): what the student was charged, for the administrator's pages alone. */
  readonly charged?: Money;
}

/** The enrollment as booking answers it. */
export interface ReleaseEnrollment {
  readonly enrollmentId: string;
  readonly teacherUserId: string;
  readonly studentUserId: string;
  readonly track: 'recitation' | 'ijazah_track';
  readonly status:
    'pending_payment' | 'confirmed' | 'completed' | 'terminated_no_show' | 'cancelled';
  readonly sessionCount: number;
  /** 006:T011: why a `cancelled` enrollment was cancelled; null otherwise (ADR 0010 D7). */
  readonly cancellationReason: string | null;
  /** 006:T011: the programme an assessment's enrollment carries; null on any other (R-512). */
  readonly programme: ReleaseProgramme | null;
}

/** 006:T011 (R-512; FR-703, FR-706b): the programme as booking answers it. */
export interface ReleaseProgramme {
  readonly state: 'awaiting_offer' | 'offered' | 'active' | 'paused' | 'closed';
  /** The snapshot's price: the offer's total (N × the session price, R-506) once offered. */
  readonly total_piasters: Piasters;
  /** `pay_by_at`: set exactly where an offer was sent (R-505). */
  readonly payByAt: Date | null;
  /** `closed_at`: the close hook's instant (R-510). */
  readonly closedAt: Date | null;
  /** Whether a `pay_blocked` item is open (FR-706b). */
  readonly payBlockedOpen: boolean;
  /** 006:T080 (SRS DEC-186): the earlier programme whose fee it carries; a case's amount reads it. */
  readonly feeFrom?: string;
}

/** A release already written for the enrollment; 006:T062: its amount, the platform's addition in it. */
export interface WrittenRelease {
  readonly milestone: ShareReleaseMilestone;
  readonly amount_piasters: Piasters;
  readonly topup_piasters: Piasters;
}

export interface ReleaseFacts {
  readonly enrollment: ReleaseEnrollment;
  /** The order that carries a package's share: its first paid order (Q-B1-10 (a)). */
  readonly order: ReleaseOrder;
  /** 006:T011: every paid order with a share, oldest first, `order` among them. */
  readonly orders: readonly ReleaseOrder[];
  readonly sessions: readonly ReleaseSession[];
  /** The reasons of the enrollment's compensation cases, newest first. */
  readonly caseReasons: readonly string[];
  /** Whether a dispute, a case or a complaint on the enrollment is open. */
  readonly caseOpen: boolean;
  /**
   * 003:T125 (006:T012 as amended): an `admin_ended` case covered the enrollment's open
   * `teacher_suspended` case, the fact the case's amount reads (`coversSuspension`).
   */
  readonly coversSuspension: boolean;
  readonly written: readonly WrittenRelease[];
  /**
   * 006:T062 (FR-814): the platform's addition on the whole offer at the frozen rates, the half's base
   * of it; absent where no order has one.
   */
  readonly offerAddition_piasters?: Piasters;
}

/**
 * 006:T062: an order as one of a release's two parts reads it: the teacher's share of what it brought,
 * or the platform's addition to it. The rules below are the same for both.
 */
interface PartOrder extends Omit<ReleaseOrder, 'share_piasters'> {
  readonly share_piasters: Piasters;
  /** What its refunds take off this part. */
  readonly refundShare_piasters: Piasters;
}

interface PartFacts extends Pick<
  ReleaseFacts,
  'enrollment' | 'sessions' | 'caseReasons' | 'caseOpen' | 'coversSuspension'
> {
  readonly order: PartOrder;
  readonly orders: readonly PartOrder[];
  readonly written: readonly Pick<WrittenRelease, 'milestone' | 'amount_piasters'>[];
  /** The part's amount on the offer's total, whose 25 % is the half; none before an order of it. */
  offerBase_piasters(rest: PartOrder): Piasters;
}

/** A release the enrollment owes and has not written: due now, or held until `dueAt`. */
export interface PlannedRelease {
  readonly milestone: ShareReleaseMilestone;
  /**
   * The share and the addition; 006:T062 (FR-813): null while it rests on an order whose pounds are not
   * known, and such a release never falls due.
   */
  readonly amount_piasters: Piasters | null;
  /** 006:T062 (FR-814): the platform's addition in it, known whatever the order brought. */
  readonly topup_piasters: Piasters;
  /** When it falls due (held: when it would); absent while no session tells it. */
  readonly dueAt?: Date;
  readonly due: boolean;
  /** An open case keeps it from falling due now. */
  readonly waitsForCase: boolean;
  /**
   * 003:T127 (ERD §15 rule 83): the teacher's share of the refunds an end release takes off, kept on
   * its row; nothing on every other release.
   */
  readonly refundTakenOff_piasters: Piasters;
}

/** One part of a planned release. */
type PlannedPart = Omit<PlannedRelease, 'amount_piasters' | 'topup_piasters'> & {
  readonly amount_piasters: Piasters;
};

/** The release a closing's case gives (Q-5 (a); 003:T125's `direct_end`). */
export type ClosingCause = 'teacher_dropout' | 'student_complaint_close' | 'direct_end';

/**
 * The closings that release (Q-5 (a)): a closed set of the reasons it covers, so a reason added
 * later compiles and releases nothing.
 */
const CLOSE_RELEASES: ReadonlyMap<string, ClosingCause> = new Map([
  ['teacher_ended', 'teacher_dropout'],
  ['absence_termination', 'teacher_dropout'],
  ['student_fault_confirmed', 'student_complaint_close'],
  ['student_banned', 'student_complaint_close'],
  // 003:T112 (SRS FR-POSTPONE-6, DEC-90; Q-4 (a)): the administrator's end on a teacher's complaint
  // against the student is a close on a complaint against the student.
  ['student_complaint_ended', 'student_complaint_close'],
  // 003:T125 (SRS DEC-104, DEC-96; Q-1 (a), Q-2 (a), Q-3 (a)): an end by the administration, the
  // student's stop, a student's deletion by an administrator and a gender correction.
  ['admin_ended', 'direct_end'],
  ['account_deleted', 'direct_end'],
  ['gender_correction', 'direct_end'],
]);

/**
 * 003:T110: the cause one case reason gives, or none, from the same closed set, so T110's case
 * amount and these releases never disagree (T112 added DEC-86's complaint against the student here).
 */
export function closingCauseOf(reason: string): ClosingCause | undefined {
  return CLOSE_RELEASES.get(reason);
}

/**
 * 006:T012 (003:T125): the end that is a programme's dropout only where it covered the programme's
 * `teacher_suspended` case; otherwise the student's stop.
 */
export const SUSPENSION_COVERING_END = 'admin_ended';

const DELIVERED: ReadonlySet<string> = new Set(['done']);
/** The sessions consumed, a Student-No-Show counted too; T110's refund is every other session. */
export const CONSUMED: ReadonlySet<string> = new Set(['done', 'student_no_show']);

/** Q-B1-2 (a), the literal «≥ half»: 5 of 9, 5 of 10. */
export function halfReached(delivered: number, sessionCount: number): boolean {
  return delivered >= sessionCount - delivered;
}

/** The fewest delivered sessions that reach the half, by `halfReached` (at most the count). */
function halfCount(sessionCount: number): number {
  let count = 0;
  while (!halfReached(count, sessionCount)) count += 1;
  return count;
}

/** Q-B1-3 (a): the half waits for the dispute window of the session that reached it. */
export function halfWindowHours(windowHours: number): number {
  return windowHours;
}

/**
 * Q-B1-5 (a): a close's amount is its sessions' share less what earlier releases gave (an ijazah
 * half), never below nothing, so the half is never paid twice.
 */
export function complaintCloseAmount(
  sessions_piasters: Piasters,
  released_piasters: readonly Piasters[],
): Piasters {
  return shareLeft(sessions_piasters, released_piasters, piasters(0));
}

/** Q-B1-4 (a): the sequence number a session is valued by, a make-up's original's. */
export function valuedSequence(session: ReleaseSession): number {
  return session.madeUpSequence ?? session.sequenceNumber;
}

/** 006:T012 (R-502): an order as a programme's sessions are valued by it. */
export interface PlacedOrder {
  readonly kind: ReleaseOrder['kind'];
  /** An `instalment` order's month; null on any other. */
  readonly instalmentMonth: number | null;
}

/** 006:T012: the order a programme's session is valued by, that order's sessions, and its place. */
export interface SessionPlace<O extends PlacedOrder> {
  readonly order: O;
  readonly count: number;
  readonly position: number;
}

/**
 * 006:T012 (R-512 «the closes' amounts per session», analyze G-3): each of a programme's sessions, by
 * its sequence number, with the order that paid it and its place among that order's sessions. Session
 * 1 is the assessment's (1 of 1: the fee). In full, the k-th offer session is the rest's (k of N:
 * (total − fee) ÷ N). By months, the k-th session of month m is that month's order's (k of the month's
 * sessions). Offer sessions are those with a programme month, make-ups aside: a make-up is valued by
 * the session it makes up (`valuedSequence`). A session of a month not paid has none. A second paid
 * order of a month or of the rest goes to its own case (Q-B1-10 (a)): the first by id is the one.
 */
export function programmePlaces<O extends PlacedOrder>(
  orders: readonly O[],
  sessions: readonly ReleaseSession[],
): ReadonlyMap<number, SessionPlace<O>> {
  const places = new Map<number, SessionPlace<O>>();
  const assessment = orders.find(({ kind }) => kind === 'assessment');
  if (assessment !== undefined) places.set(1, { order: assessment, count: 1, position: 1 });
  const offer = sessions
    .filter((one) => one.madeUpSequence === undefined && one.programmeMonth !== undefined)
    .toSorted((a, b) => a.sequenceNumber - b.sequenceNumber);
  const place = (order: O, members: readonly ReleaseSession[]): void => {
    members.forEach((one, index) => {
      places.set(one.sequenceNumber, { order, count: members.length, position: index + 1 });
    });
  };
  const rest = orders.find(({ kind }) => kind === 'rest_in_full');
  if (rest !== undefined) {
    place(rest, offer);
    return places;
  }
  const months = new Map<number, ReleaseSession[]>();
  for (const one of offer) {
    if (one.programmeMonth === undefined) continue;
    months.set(one.programmeMonth, [...(months.get(one.programmeMonth) ?? []), one]);
  }
  for (const [month, members] of months) {
    const paid = orders.find(
      ({ kind, instalmentMonth }) => kind === 'instalment' && instalmentMonth === month,
    );
    if (paid !== undefined) place(paid, members);
  }
  return places;
}

/**
 * 006:T012: over each order a programme's sessions are placed in, `each` of the order, its sessions'
 * count and the places among them of the sessions `named` by valued sequence (an order none of them
 * names still counts, as a refund of what was not taken needs).
 */
export function eachByOrder<O extends PlacedOrder, T>(
  places: ReadonlyMap<number, SessionPlace<O>>,
  named: readonly number[],
  each: (order: O, count: number, positions: readonly number[]) => T,
): T[] {
  const counts = new Map([...places.values()].map(({ order, count }) => [order, count] as const));
  return [...counts].map(([order, count]) =>
    each(
      order,
      count,
      named.flatMap((sequence) => {
        const place = places.get(sequence);
        return place?.order === order ? [place.position] : [];
      }),
    ),
  );
}

/** `eachByOrder`'s amounts, summed. */
export function sumByOrder<O extends PlacedOrder>(
  places: ReadonlyMap<number, SessionPlace<O>>,
  named: readonly number[],
  each: (order: O, count: number, positions: readonly number[]) => Piasters,
): Piasters {
  return sumOf(eachByOrder(places, named, each));
}

/** What a refund's part of the share is read from: an order whose share is known. */
type RefundTerms = Pick<ReleaseOrder, 'refund'> & { readonly share_piasters: Piasters };

/**
 * What the order's refunded total takes off the teacher's share, «عليه» (Q-6 as revised); 006:T063
 * (FR-816): in the proportion it bears to the price without the instalment fee. Q-B1-1 (a): an end
 * takes it off, so no release pays back money already returned to the student.
 */
export function refundShareOf({ refund, share_piasters }: RefundTerms): Piasters {
  return takenOffBy(refund, share_piasters);
}

/** The newest case reason that releases, with its release, or none. */
function closingRelease(
  reasons: readonly string[],
): { readonly reason: string; readonly release: ClosingCause } | undefined {
  for (const reason of reasons) {
    const release = CLOSE_RELEASES.get(reason);
    if (release !== undefined) return { reason, release };
  }
  return undefined;
}

/**
 * The session that ends last, by its end, never by its sequence number: a make-up booked inside the
 * package takes the next number and can end before the last session (#149 r1, Minor 2).
 */
function lastToEnd(sessions: readonly ReleaseSession[]): ReleaseSession | undefined {
  return sessions.reduce<ReleaseSession | undefined>(
    (found, one) => (found === undefined || one.endsAt > found.endsAt ? one : found),
    undefined,
  );
}

/** 006:T011 (R-512, DEC-94): the closes where the student did not continue past the assessment. */
const NOT_CONTINUED: ReadonlySet<string> = new Set([
  'offer_declined',
  'offer_lapsed',
  'assessment_refused',
]);

/** 006:T011: the orders that show the student continued: the rest in full, or a month paid. */
const CONTINUED_KINDS: ReadonlySet<ReleaseOrder['kind']> = new Set(['rest_in_full', 'instalment']);

/** 006:T011 (R-512): a programme's shares as its releases read them. */
export interface ProgrammeShares {
  /**
   * The assessment's paid order; 006:T027 (DEC-115, DEC-117): none on a free assessment or a
   * programme with none, which hold and release nothing for it.
   */
  readonly assessment: PartOrder | undefined;
  /**
   * The student continued: the rest in full or a month paid. Months are paid in order (T009), so
   * any paid month means month 1 was.
   */
  readonly continued: boolean;
  /** 25 % × the share of the offer's total (FR-728; 006:T027, FR-749), before the cap. */
  readonly halfBase_piasters: Piasters;
  /** The shares of every paid order, the assessment's included. */
  readonly paidShares_piasters: Piasters;
  /** The teacher's share of every order's refunded total (U-4). */
  readonly refund_piasters: Piasters;
}

/** 006:T027: the kinds of order only a programme has (R-502). */
const PROGRAMME_KINDS: ReadonlySet<ReleaseOrder['kind']> = new Set([
  'assessment',
  ...CONTINUED_KINDS,
]);

/**
 * 006:T011 FU-E3 (the review session, 2026-11-23): a programme's enrollment read with no programme
 * row. It should not happen (T005 writes both on one transaction); its half is nothing, and the
 * sweep logs one warn line. 006:T027: told by orders only a programme has; the row alone tells a
 * programme (FR-747).
 */
export function programmeRowMissing(facts: OrdersOfEnrollment): boolean {
  return (
    facts.enrollment.programme === null &&
    facts.orders.some(({ kind }) => PROGRAMME_KINDS.has(kind))
  );
}

interface OrdersOfEnrollment {
  readonly enrollment: Pick<ReleaseEnrollment, 'programme'>;
  readonly orders: readonly Pick<ReleaseOrder, 'kind'>[];
}

/** 006:T027 (FR-747): whether the enrollment is a programme's: its row, or orders only one has. */
export function isProgramme(facts: OrdersOfEnrollment): boolean {
  return facts.enrollment.programme !== null || programmeRowMissing(facts);
}

/**
 * 006:T011 (R-512, DEC-94, FR-728), 006:T027 (SRS DEC-117; FR-747, FR-749, FR-750): the shares of a
 * programme, told by its row (`facts.enrollment.programme`), never by an `assessment` order: a free
 * assessment, or a programme with none, has no such order. Undefined for a package, whose rules
 * stay today's. The half's base is the teacher's share of the offer's total in both plans, the fee
 * never in it: 25 % × 70 % × 10,000 EGP = 1,750. Its rates are the ones the programme's orders keep,
 * each copied from the programme (R-511, ADR 0025 D6), read off the first order of the rest; before
 * the student continued nothing reads the half. FU-E3: a programme's orders with no row (should not
 * happen, T005) are read as a programme's with no half, from no other figure.
 */
function programmeSharesOf(facts: PartFacts): ProgrammeShares | undefined {
  const { programme } = facts.enrollment;
  if (!isProgramme(facts)) return undefined;
  const awaited = awaitedOrdersOf(facts.orders);
  const rest = facts.orders.find(({ kind }) => CONTINUED_KINDS.has(kind));
  return {
    assessment: facts.orders.find(({ kind }) => kind === 'assessment'),
    continued: rest !== undefined,
    halfBase_piasters:
      programme === null || rest === undefined
        ? piasters(0)
        : teacherShare(facts.offerBase_piasters(rest), rest.halfPercent ?? 0),
    // 006:T014 (Q-5 (a)): a duplicate's share and its refunds are the `duplicate_payment` case's.
    paidShares_piasters: sumOf(awaited.map(({ share_piasters }) => share_piasters)),
    refund_piasters: sumOf(awaited.map(({ refundShare_piasters }) => refundShare_piasters)),
  };
}

/**
 * 006:T027 (SRS DEC-117, FR-749; the owner's Q-6 (a)): whether a programme's session 1 is its
 * assessment: numbered 1, no make-up and no programme month (the offer's sessions carry theirs). A
 * programme with no assessment (`none`, DEC-116) has none, and its sessions are the offer's.
 */
function assessmentSessionIn(sessions: readonly ReleaseSession[]): boolean {
  return sessions.some(
    (one) =>
      one.sequenceNumber === 1 &&
      one.madeUpSequence === undefined &&
      one.programmeMonth === undefined,
  );
}

/**
 * 006:T014 (#158 r1 FU4; B-P3's Q-5 (a)): the orders a programme's shares read: every order but
 * the programme's (`rest_in_full`, `instalment`), and of those only the ones the confirm step awaited,
 * walked as it walks them (`confirm-enrollment.ts`, `awaitedAfter`): the processed ones by
 * `confirmed_at`, then id, then the unprocessed in id order, as it will process them; the rest in
 * full counts only before any month, a month only when it is the next one, and nothing after the
 * rest. Month 1 paid twice, 1,000 EGP each: the second and its refunds are left out.
 */
export function awaitedOrdersOf<O extends WalkedOrder>(orders: readonly O[]): O[] {
  const programmeOrders = orders.filter(({ kind }) => CONTINUED_KINDS.has(kind)).sort(walkOrder);
  const awaited = new Set<O>();
  let next = 1;
  let inFull = false;
  for (const order of programmeOrders) {
    if (inFull) break;
    if (order.kind === 'rest_in_full') {
      if (next === 1) {
        inFull = true;
        awaited.add(order);
      }
    } else if (order.instalmentMonth === next) {
      next += 1;
      awaited.add(order);
    }
  }
  return orders.filter((order) => !CONTINUED_KINDS.has(order.kind) || awaited.has(order));
}

type WalkedOrder = Pick<ReleaseOrder, 'paymentId' | 'kind' | 'instalmentMonth' | 'processedAt'>;

/** The confirm step's order: processed first, by `confirmed_at` then id; the unprocessed by id. */
function walkOrder(a: WalkedOrder, b: WalkedOrder): number {
  const at = (order: WalkedOrder) => order.processedAt?.getTime() ?? Number.POSITIVE_INFINITY;
  if (at(a) !== at(b)) return at(a) < at(b) ? -1 : 1;
  return a.paymentId < b.paymentId ? -1 : a.paymentId > b.paymentId ? 1 : 0;
}

/**
 * 006:T011 (FR-728): the half, capped at the paid orders' shares less the releases written
 * (`released_piasters`): months 1 and 2 paid hold 35,000 + 2 × 70,000 piasters, below 183,750.
 */
export function programmeHalf(
  shares: ProgrammeShares,
  released_piasters: readonly Piasters[],
): Piasters {
  return lowest([
    shares.halfBase_piasters,
    shareLeft(shares.paidShares_piasters, released_piasters, piasters(0)),
  ]);
}

/**
 * 006:T011 (DEC-94, FR-703): when the assessment's share falls due where the student did not
 * continue: the latest of the close, `pay_by` where an offer was sent, and session 1's dispute
 * window (a made-up assessment's by its make-up). Undefined while the close is not recorded.
 */
export function assessmentDueAt(
  facts: Pick<ReleaseFacts, 'enrollment' | 'sessions'>,
  windowHours: number,
): Date | undefined {
  const closedAt = facts.enrollment.programme?.closedAt ?? null;
  const assessed = lastToEnd(facts.sessions.filter((one) => valuedSequence(one) === 1));
  if (closedAt === null || assessed === undefined) return undefined;
  const instants = [
    closedAt.getTime(),
    facts.enrollment.programme?.payByAt?.getTime() ?? 0,
    new Date(addHours(assessed.endsAt, windowHours)).getTime(),
  ];
  return new Date(Math.max(...instants));
}

/**
 * PR #158 r1 Follow-up 1 (a), the owner, «صلح ومتابعة أ»: whether the assessment was held, i.e.
 * session 1, or a make-up of it, consumed (`done` or `student_no_show`, a disputed one by its frozen
 * outcome). Where it was not, no `assessment` share is owed; the fee is the administrator's.
 */
export function assessmentHeld(sessions: readonly ReleaseSession[]): boolean {
  return sessions.some(
    (one) => valuedSequence(one) === 1 && one.outcome !== undefined && CONSUMED.has(one.outcome),
  );
}

/**
 * 006:T079 (SRS DEC-183; DEC-94 as amended): whether the assessment's share is owed where the student
 * did not go on. Closed by the administration because no offer came (`assessment_refused`), the fee
 * goes back to the student and the teacher takes nothing, unless the student missed the assessment;
 * booking's `feeOnCloseOf` is the same rule.
 */
function assessmentOwed(reason: string, sessions: readonly ReleaseSession[]): boolean {
  if (reason !== 'assessment_refused') return assessmentHeld(sessions);
  return assessmentMissed(sessions);
}

/** Whether the student missed the assessment, session 1 or a make-up of it. */
function assessmentMissed(sessions: readonly ReleaseSession[]): boolean {
  return sessions.some((one) => valuedSequence(one) === 1 && one.outcome === 'student_no_show');
}

/**
 * 006:T082 (SRS DEC-199): on a recitation teacher's dropout, whether the assessment's fee goes back to
 * the student whole: nothing but the assessment was paid, and the student did not miss it. Held or
 * not, the teacher takes nothing of it, by an excused release either.
 */
export function assessmentGoesBack(
  orders: readonly Pick<ReleaseOrder, 'kind'>[],
  sessions: readonly ReleaseSession[],
): boolean {
  return (
    orders.length > 0 &&
    orders.every(({ kind }) => kind === 'assessment') &&
    !assessmentMissed(sessions)
  );
}

/**
 * The share of the sessions `taken`, each once: a programme's by its own order (`programmePlaces`,
 * R-512, G-3), a package's by its first order ÷ the count.
 */
function shareOfTaken(facts: PartFacts, taken: readonly ReleaseSession[]): Piasters {
  const { enrollment, order, orders, sessions } = facts;
  const named = taken.map(valuedSequence);
  return isProgramme(facts)
    ? sumByOrder(programmePlaces(orders, sessions), named, (paid, count, positions) =>
        shareOfSessions(paid.share_piasters, count, positions),
      )
    : shareOfSessions(order.share_piasters, enrollment.sessionCount, named);
}

/** What closed the enrollment, as its release reads it; undefined while it runs or on another close. */
function closingCauseIn(
  facts: Pick<ReleaseFacts, 'enrollment' | 'caseReasons' | 'coversSuspension'> & {
    readonly orders: readonly Pick<ReleaseOrder, 'kind'>[];
  },
): ClosingCause | undefined {
  const { status } = facts.enrollment;
  if (status !== 'cancelled' && status !== 'terminated_no_show') return undefined;
  const closing = closingRelease(facts.caseReasons);
  // 003:T125 (006:T012 as amended): a programme's end that covered its suspension stays a
  // dropout, as its case reads it: nothing more (DEC-85).
  const coveredDropout =
    isProgramme(facts) && closing?.reason === SUSPENSION_COVERING_END && facts.coversSuspension;
  return coveredDropout ? 'teacher_dropout' : closing?.release;
}

/**
 * 003:T120 (the owner's decision 16, 2026-12-17; DEC-85): why a written release not marked paid is not
 * to be paid now: its ijazah enrollment was closed by the teacher's dropout, which releases nothing
 * more, or a matter is open on it. Never the excused one, the administrator's own decision on such a
 * case, due at once (FR-762).
 *
 * 004:T113 (SRS DEC-196; PR #188's first review, finding 2): and a half written on a ruling corrected
 * since, while the enrollment runs with fewer than half of its sessions delivered, or with the dispute
 * window of the one that reaches it again still open (`halfStanding`). Once the enrollment is over its
 * end's release takes the half off as given, so the half is paid.
 */
export function withheldBy(
  facts: ReleaseFacts,
  milestone: ShareReleaseMilestone,
  { windowHours, now }: PlanAt,
): 'withdrawn' | 'waits_for_case' | 'half_not_reached' | undefined {
  if (milestone === 'dropout_excused') return undefined;
  if (facts.enrollment.track === 'ijazah_track' && closingCauseIn(facts) === 'teacher_dropout') {
    return 'withdrawn';
  }
  if (facts.caseOpen) return 'waits_for_case';
  if (milestone !== 'ijazah_half' || facts.enrollment.status !== 'confirmed') return undefined;
  const { reached, dueAt } = halfStanding(facts, windowHours);
  return reached && dueAt !== undefined && dueAt <= now ? undefined : 'half_not_reached';
}

/**
 * The ijazah half as the sessions stand: whether it is reached, and when the dispute window of the
 * session that reaches it, or would, closes. 006:T027 (FR-749, Q-6 (a)): a programme's half counts the
 * offer's sessions only, the assessment (session 1 and its make-ups) never; one with no assessment
 * counts all of its own.
 */
export function halfStanding(
  facts: OrdersOfEnrollment & Pick<ReleaseFacts, 'enrollment' | 'sessions'>,
  windowHours: number,
): { readonly reached: boolean; readonly dueAt: Date | undefined } {
  const { enrollment, sessions } = facts;
  const assessed = isProgramme(facts) && assessmentSessionIn(sessions);
  const delivered = sessions
    .filter(({ outcome }) => outcome !== undefined && DELIVERED.has(outcome))
    .filter((one) => !assessed || valuedSequence(one) !== 1)
    .toSorted((a, b) => a.endsAt.getTime() - b.endsAt.getTime());
  const offerCount = assessed ? enrollment.sessionCount - 1 : enrollment.sessionCount;
  const reached = halfReached(delivered.length, offerCount);
  const needed = halfCount(offerCount);
  const halfSequence = assessed ? needed + 1 : needed;
  const session = reached
    ? delivered[needed - 1]
    : sessions.find(({ sequenceNumber }) => sequenceNumber === halfSequence);
  return {
    reached,
    dueAt:
      session === undefined
        ? undefined
        : new Date(addHours(session.endsAt, halfWindowHours(windowHours))),
  };
}

/**
 * 006:T082 (SRS DEC-199): the reason of the case that asks for the assessment's fee back whole, or
 * undefined: the teacher's dropout before the rest was paid (on the ijazah track whether or not the
 * student missed the assessment, DEC-85), or the request that names the fee itself (DEC-183).
 */
export function feeAskedBackBy(facts: ReleaseFacts): string | undefined {
  const onlyAssessment = facts.orders.every(({ kind }) => kind === 'assessment');
  if (onlyAssessment && facts.caseReasons.includes(FEE_REQUEST)) return FEE_REQUEST;
  return dropoutAskingFeeBack(facts);
}

/** The teacher's dropout that asks the assessment's fee back whole, its case's reason, or undefined. */
export function dropoutAskingFeeBack(facts: ReleaseFacts): string | undefined {
  const { enrollment, orders, sessions, caseReasons } = facts;
  if (!orders.every(({ kind }) => kind === 'assessment')) return undefined;
  const back = enrollment.track === 'ijazah_track' || assessmentGoesBack(orders, sessions);
  if (!back || closingCauseIn(facts) !== 'teacher_dropout') return undefined;
  return closingReasonIn(caseReasons);
}

/** The reason that closed the enrollment, of its cases' (`CLOSE_RELEASES`). */
export const closingReasonIn = (caseReasons: readonly string[]): string | undefined =>
  closingRelease(caseReasons)?.reason;

/** 006:T079: the case that asks for the assessment's fee itself (booking's). */
export const FEE_REQUEST = 'assessment_refund_request';

/** 006:T084 (SRS DEC-203): the case that asks for what a ruling added to a closed end's refund (booking's). */
export const RULING_AFTER_CLOSE = 'ruling_after_close';

/** When the releases are planned, and the dispute window then. */
export interface PlanAt {
  readonly windowHours: number;
  readonly now: Date;
}

/**
 * 006:T062 (FR-813): more pounds than any order brings. An amount that is the same whether an order not
 * known yet brought nothing or this does not rest on it; any other is not known.
 */
const moreThanAny_piasters = piasters(MORE_THAN_ANY_ORDER_PIASTERS);

/** The teacher's share of what the orders brought, one not known yet counted as `unknown_piasters`. */
function shareFacts(facts: ReleaseFacts, unknown_piasters: Piasters): PartFacts {
  const partOf = (order: ReleaseOrder): PartOrder => {
    const share_piasters = order.share_piasters ?? unknown_piasters;
    const refundShare_piasters = refundShareOf({ refund: order.refund, share_piasters });
    return { ...order, share_piasters, refundShare_piasters };
  };
  return {
    ...facts,
    order: partOf(facts.order),
    orders: facts.orders.map(partOf),
    written: facts.written.map(({ milestone, amount_piasters, topup_piasters }) => ({
      milestone,
      amount_piasters: shareLeft(amount_piasters, [topup_piasters], piasters(0)),
    })),
    offerBase_piasters: ({ sharePercent }) =>
      teacherShare(facts.enrollment.programme?.total_piasters ?? piasters(0), sharePercent),
  };
}

/**
 * 006:T062 (FR-814): the platform's addition on the orders, released at the share's milestones;
 * 006:T063 (FR-816): a refund stops the same part of what is not released yet.
 */
function additionFacts(facts: ReleaseFacts): PartFacts {
  const partOf = (order: ReleaseOrder): PartOrder => ({
    ...order,
    share_piasters: order.topup_piasters,
    refundShare_piasters: refundShareOf({
      refund: order.refund,
      share_piasters: order.topup_piasters,
    }),
  });
  return {
    ...facts,
    order: partOf(facts.order),
    orders: facts.orders.map(partOf),
    written: facts.written.map(({ milestone, topup_piasters }) => ({
      milestone,
      amount_piasters: topup_piasters,
    })),
    offerBase_piasters: () => facts.offerAddition_piasters ?? piasters(0),
  };
}

/** Whether what some order brought is not known yet. */
function awaitsPounds({ orders }: Pick<ReleaseFacts, 'orders'>): boolean {
  return orders.some(({ share_piasters }) => share_piasters === null);
}

/**
 * The releases `facts` owe and have not written, at `now`, with a dispute window of `windowHours`:
 * 006:T062: the share's part and the addition's, each planned by the same rules.
 */
export function plannedReleases(facts: ReleaseFacts, at: PlanAt): readonly PlannedRelease[] {
  const least = plannedParts(shareFacts(facts, piasters(0)), at);
  const most = awaitsPounds(facts)
    ? plannedParts(shareFacts(facts, moreThanAny_piasters), at)
    : least;
  const added = plannedParts(additionFacts(facts), at);
  const other = (parts: readonly PlannedPart[], { milestone }: PlannedPart): PlannedPart => {
    const found = parts.find((part) => part.milestone === milestone);
    if (found === undefined) throw new Error(`The parts of ${milestone} were planned apart`);
    return found;
  };
  return least.flatMap((part) => {
    const top = other(most, part);
    const topup_piasters = other(added, part).amount_piasters;
    // Nothing of either, whatever an order brought: an order refunded whole among them.
    if (top.amount_piasters === 0 && topup_piasters === 0) return [];
    const known =
      top.amount_piasters === part.amount_piasters &&
      top.refundTakenOff_piasters === part.refundTakenOff_piasters;
    const amount_piasters = known ? sumOf([part.amount_piasters, topup_piasters]) : null;
    if (amount_piasters === 0) return [];
    return [{ ...part, amount_piasters, topup_piasters, due: part.due && known }];
  });
}

/** One part of every release owed and not written, one of nothing included. */
function plannedParts(facts: PartFacts, { windowHours, now }: PlanAt): readonly PlannedPart[] {
  const { enrollment, order, sessions, caseOpen } = facts;
  const written = new Map(facts.written.map((one) => [one.milestone, one.amount_piasters]));
  const after = (session: ReleaseSession | undefined, hours: number): Date | undefined =>
    session === undefined ? undefined : new Date(addHours(session.endsAt, hours));
  const plan: PlannedPart[] = [];
  const owe = (
    milestone: ShareReleaseMilestone,
    amount_piasters: Piasters,
    dueAt: Date | undefined,
    ready: boolean,
    refundTakenOff_piasters: Piasters = piasters(0),
  ): void => {
    if (written.has(milestone)) return;
    const due = ready && !caseOpen && dueAt !== undefined && dueAt.getTime() <= now.getTime();
    plan.push({
      milestone,
      amount_piasters,
      ...(dueAt === undefined ? {} : { dueAt }),
      due,
      waitsForCase: caseOpen,
      refundTakenOff_piasters,
    });
  };
  const sequencesOf = (kept: ReadonlySet<string>): ReleaseSession[] =>
    sessions.filter(({ outcome }) => outcome !== undefined && kept.has(outcome));
  const live = enrollment.status === 'confirmed' || enrollment.status === 'completed';
  const completed = enrollment.status === 'completed';
  const closed = enrollment.status === 'cancelled' || enrollment.status === 'terminated_no_show';
  const last = lastToEnd(sessions);

  // 006:T011: a programme's half and end only once the student continued (R-512).
  const programme = programmeSharesOf(facts);
  if (live && enrollment.track === 'recitation' && (programme?.continued ?? true)) {
    // 006:T027 (DEC-116, FR-753): a recitation programme's end releases its paid shares, the
    // assessment's and the rest's, less the refunds' share.
    const takenOff_piasters =
      programme === undefined ? order.refundShare_piasters : programme.refund_piasters;
    owe(
      'recitation_end',
      shareLeft(
        programme === undefined ? order.share_piasters : programme.paidShares_piasters,
        [],
        takenOff_piasters,
      ),
      after(last, windowHours),
      completed,
      takenOff_piasters,
    );
  }

  if (live && enrollment.track === 'ijazah_track' && (programme?.continued ?? true)) {
    const { reached, dueAt: halfDueAt } = halfStanding(facts, windowHours);
    const half_piasters =
      programme === undefined
        ? teacherShare(order.share_piasters, order.halfPercent ?? 0)
        : programmeHalf(programme, [...written.values()]);
    // Completed short of the half: no half is owed, and the end owes the whole rest.
    if (!(completed && !reached)) {
      owe('ijazah_half', half_piasters, halfDueAt, reached);
    }
    // The end takes off what was released, and the half still owed, which falls due first.
    const halfOwed = plan.find(({ milestone }) => milestone === 'ijazah_half');
    const before = [
      ...written.values(),
      ...(halfOwed === undefined ? [] : [halfOwed.amount_piasters]),
    ];
    const endTakenOff_piasters =
      programme === undefined ? order.refundShare_piasters : programme.refund_piasters;
    // 006:T071: every session of the offer exists once all its months are paid; a make-up is none of
    // the snapshot's count.
    const whole =
      programme === undefined ||
      sessions.filter((one) => one.madeUpSequence === undefined).length >= enrollment.sessionCount;
    owe(
      'ijazah_end',
      programme === undefined
        ? shareLeft(order.share_piasters, before, endTakenOff_piasters)
        : shareLeft(programme.paidShares_piasters, before, endTakenOff_piasters),
      completed || whole ? after(last, windowHours) : undefined,
      completed,
      endTakenOff_piasters,
    );
  }

  if (closed && programme !== undefined) {
    const reason = enrollment.cancellationReason;
    // PR #158 r1 Follow-up 1 (a): owed only where the assessment was held.
    const owed =
      !programme.continued &&
      reason !== null &&
      NOT_CONTINUED.has(reason) &&
      assessmentOwed(reason, sessions);
    // 006:T027 (FR-750): a free assessment, with no order, holds and releases nothing.
    if (owed && programme.assessment !== undefined) {
      // DEC-94, FR-706b: the assessment's share, never due while a `pay_blocked` item is open.
      owe(
        'assessment',
        programme.assessment.share_piasters,
        assessmentDueAt(facts, windowHours),
        enrollment.programme?.payBlockedOpen !== true,
      );
    }
    if (programme.continued && reason === 'programme_stopped') {
      // FR-725, Q-5 (a): the shares paid less every release written and the refund's share, after
      // the last consumed session's window (done or a student's no-show; FU-E2 (a), the owner).
      owe(
        'programme_stopped',
        shareLeft(programme.paidShares_piasters, [...written.values()], programme.refund_piasters),
        after(lastToEnd(sequencesOf(CONSUMED)), windowHours),
        true,
        programme.refund_piasters,
      );
    }
  }

  if (closed) {
    const release = closingCauseIn(facts);
    // 006:T027 (SRS DEC-119; the owner's Q-m2 re-asked, 2026-12-01): a teacher's dropout, on either
    // track, plans no release: nothing more on the ijazah track (DEC-85), nothing at all on recitation,
    // the assessment and the sessions delivered or missed included (replacing 003:T110's Q-C3 (b)).
    // No row is planned rather than one of 0, so nothing waits on a due date or shows as owed.
    // 003:T125 (DEC-104): an end by the administration releases as a complaint close does, under
    // its own name, `direct_end`.
    if (release === 'student_complaint_close' || release === 'direct_end') {
      const counted = sequencesOf(CONSUMED);
      owe(
        release,
        complaintCloseAmount(shareOfTaken(facts, counted), [...written.values()]),
        after(lastToEnd(counted), windowHours),
        true,
      );
    }
  }
  return plan;
}

/** 003:T127 (ERD §15 rule 83): the releases that take an enrollment's refunds off when written. */
export const END_RELEASES: ReadonlySet<ShareReleaseMilestone> = new Set([
  'recitation_end',
  'ijazah_end',
  'programme_stopped',
]);

/** 003:T127: one refunded order's teacher's share, split between the teacher and the platform. */
export interface RefundPart {
  /** What «عليك» shows: the share the end release took off, or all of it before one is written. */
  readonly teacher_piasters: Piasters;
  /** A refund recorded after the end release: the platform's alone (DEC-98). */
  readonly platform_piasters: Piasters;
}

/**
 * 003:T127 (SRS DEC-98; Q-4 (a)): the enrollment's refunded orders, in id order, each one's share of
 * its refund (`refundShareOf`) split. With no end release written (`takenOff` undefined), every share
 * is the teacher's, as today; once written, the share it took off is the teacher's, given to the
 * orders in id order, and the rest the platform's. «Due 7,000», then 1,000 EGP refunded: 0 and 700.
 */
export function refundPartsOf(
  orders: readonly RefundTerms[],
  takenOff_piasters: Piasters | undefined,
): readonly RefundPart[] {
  let left_piasters = takenOff_piasters;
  return orders.map((order) => {
    const share_piasters = refundShareOf(order);
    if (left_piasters === undefined) {
      return { teacher_piasters: share_piasters, platform_piasters: piasters(0) };
    }
    const teacher_piasters = lowest([share_piasters, left_piasters]);
    left_piasters = shareLeft(left_piasters, [teacher_piasters], piasters(0));
    return {
      teacher_piasters,
      platform_piasters: shareLeft(share_piasters, [teacher_piasters], piasters(0)),
    };
  });
}

/** 006:T032: what the excused release's cap answers. */
export type ExcusedCap =
  | { readonly cause: 'not_recitation' }
  // 006:T062: what the sessions taken brought is not known yet, so no cap is.
  | { readonly cause: 'egp_awaited' }
  | { readonly cause: 'not_teacher_dropout' }
  | {
      readonly cause: 'capped';
      readonly cap_piasters: Piasters;
      /** 003:T147 (DEC-160): the part of the cap the platform pays, the discount it bears. */
      readonly addition_piasters: Piasters;
      /** 003:T147: the sessions it counts. */
      readonly sessions: number;
    };

/**
 * 006:T032 (B-FA; SRS DEC-120, FR-762; the owner's «ب» on DEC-119's excuse, 2026-12-01): the cap of
 * an administrator's excused release, only on a recitation enrollment closed as a teacher's dropout
 * (a case `teacher_ended` or `absence_termination`, or a programme's `admin_ended` that covered its
 * suspension): the share the teacher would have had before DEC-119, 003:T110's computation, the
 * sessions consumed (delivered, or missed by the student) each by its own order (`programmePlaces`;
 * a package's by its first order ÷ the count). 4 × 200 EGP, the fee 300, 2 taken: 210 + 2 × 87.50
 * = 385.00 (006:T035, FR-765: a month at most). A computation read when the release is added, never a planned release (DEC-119).
 * 003:T147 (SRS DEC-160): of the price before the discount the platform bears, so its addition is in it:
 * 385.00 too at 50 % and at 100 %.
 * 006:T082 (SRS DEC-199): nothing where the assessment's fee goes back whole (`assessmentGoesBack`).
 */
export function excusedCapOf(facts: ReleaseFacts): ExcusedCap {
  if (facts.enrollment.track !== 'recitation') return { cause: 'not_recitation' };
  if (closingCauseIn(facts) !== 'teacher_dropout') return { cause: 'not_teacher_dropout' };
  const taken = assessmentGoesBack(facts.orders, facts.sessions)
    ? []
    : facts.sessions.filter(({ outcome }) => outcome !== undefined && CONSUMED.has(outcome));
  const share_piasters = shareOfTaken(shareFacts(facts, piasters(0)), taken);
  const most_piasters = awaitsPounds(facts)
    ? shareOfTaken(shareFacts(facts, moreThanAny_piasters), taken)
    : share_piasters;
  if (most_piasters !== share_piasters) return { cause: 'egp_awaited' };
  const addition_piasters = shareOfTaken(additionFacts(facts), taken);
  return {
    cause: 'capped',
    cap_piasters: sumOf([share_piasters, addition_piasters]),
    addition_piasters,
    sessions: new Set(taken.map(valuedSequence)).size,
  };
}

/** B-FA lane x (Q-a3): what an excused release's admission answers. */
export type ExcusedAdd = ExcusedCap | { readonly cause: 'excused_live' };

/**
 * B-FA lane x (T032's panel; Q-a3, the owner's «موافق», 2026-12-01): `payouts.addExcused`'s admission
 * after the amount, one rule for the add and the case amount's `excusableCap_piasters`: the ijazah
 * track refused; the cap (`excusedCapOf`; nothing where no order was paid, `one` absent); then one
 * live excused release refused `excused_live`. Pure.
 */
export function excusedAddOf(
  track: PackageTrack,
  one:
    | {
        readonly facts: ReleaseFacts;
        readonly written: readonly { readonly milestone: string }[];
      }
    | undefined,
): ExcusedAdd {
  if (track !== 'recitation') return { cause: 'not_recitation' };
  const cap: ExcusedCap =
    one === undefined
      ? {
          cause: 'capped',
          cap_piasters: piasters(0),
          addition_piasters: piasters(0),
          sessions: 0,
        }
      : excusedCapOf(one.facts);
  if (cap.cause !== 'capped') return cap;
  if (one?.written.some(({ milestone }) => milestone === 'dropout_excused') === true) {
    return { cause: 'excused_live' };
  }
  return cap;
}
