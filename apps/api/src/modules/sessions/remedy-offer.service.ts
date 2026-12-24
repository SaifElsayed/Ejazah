// T028 of specs/004-sessions/tasks.md (FR-424, FR-462, FR-463, FR-464, FR-495; research R-311,
// "Offering", "The proposal" and "Frozen"; plan.md decisions 5 and 9; the notes under T028, Q3, Q8,
// Q10, Q11): a remedy's offer and its proposal, the one function an accepted cancellation (T021),
// the sweep (`advance-remedies`) and a cleared suspension's case (T036) call.
//
// WHAT IS OWED (FR-462). A session `teacher_no_show` or `both_no_show` whose dispute window
// (`scheduled_end_at` + `dispute_window_hours`) has closed by the database's clock and that is not
// `disputed` (its status read under the locks), so no resolution or revision inside the window offers
// anything (G1, A2); a `cancelled_by_agreement` session at once (decision 5), and a `postponed` one
// (003:T112, FR-POSTPONE-2); a `cancelled_by_admin`
// session only when T036 says a cleared suspension cancelled it. Only on a `confirmed` enrollment
// (an ended one's sessions are covered by its case, C1), and never while the student's account is
// suspended (C3), nor (T071, N2) while the teacher's is, the enrollment paused (FR-504): the sweep
// offers it on its first run after the reinstatement, either party's. One remedy per
// session (`session_remedies_session_id_key`); a `frozen` one is offered again as a new offer (its
// row rewritten), every other existing one leaves the session as it is.
//
// A RESTORE (T061; research R-322, «The restore»; B40's conflict check, F8). `restoredCase` names the
// closing's case: a remedy it held (`refund_case`, kind `makeup`, `case_id` that case) is owed again
// and offered as a frozen one is at reinstatement, through the same row's re-offer, which clears its
// `case_id` and `decided_at`; a make-up only, as every offer (below). Any other remedy is offered
// nothing then.
//
// THE OFFER. `offered_at` is the database's clock (Q8); `choice_closes_at` = `offered_at` +
// `makeup_choice_window_days`; A (`makeup_counter_answer_hours`) and L (`first_session_lead_hours`)
// snapshot on the row, so a later settings change moves no bound of it. Always `proposed`: a missed
// session is remedied by a make-up only, on both tracks, a Teacher-No-Show's, a cleared suspension's
// and a restored one's alike (T111 of specs/003-booking; SRS DEC-84, FR-MAKEUP-2 and FR-ADMIN-5 as
// amended; ADR 0025 D5). `awaiting_choice` is written no more; rows offered so before keep it, and
// their make-up stays open to them. One `remedy_offered` row.
//
// THE PROPOSAL (H1, F5; Q10: "after its last session" is the last generated). The enrollment's
// weekly slot at its local start in the enrollment's zone (the monitor's reading; Q1 keeps the slot
// from moving while the remedy is open), on the first week after the latest of its sessions and its
// other remedies' proposals whose occurrence starts no earlier than C + A + L, is not taken by
// another enrollment (`EnrollmentSide.slotWeekTaken`) and overlaps no session, reservation (T027) or
// open hold (`EnrollmentSide.heldTimesOf`) of either party, nor (006:T005 of specs/006-programme,
// N-12) the weekly time of another active programme of the student
// (`EnrollmentSide.programmeTimesOf`, this enrollment's own left out); a postponement's make-ups are
// placed here too (`offerLocked`). Each week is resolved on its own date by
// `packages/time` (R-TIME-2). Fixed at the offer, never moved. The search reads week by week and
// stops at the first free one, or once the snapshot's count of weeks the slot is taken has been
// passed: no offer now, one warn line `{ sessionId, enrollmentId, reason: 'no_free_week' }`, the next
// run tries again (the decision under T028, a guard against bugs only, amended 2026-11-11: weeks
// other sessions, reservations or holds block are finite and stepped over without counting).
//
// A CLEARED SUSPENSION WITH NO MAKE-UP TIME (T097 of specs/004-sessions; the owner's decision 9 of
// 2026-12-16). Where no make-up time is long enough or free and the weekly time is not used, the
// session's remedy is written and handed to the enrollment's `no_free_makeup_time` case (one open
// case per enrollment, every such session's remedy on it), so a reinstatement is never refused for
// it. The search of the weekly time that finds no free week (a guard against bugs only) still
// answers null.
//
// THE LOCKS (contracts/kernel.md, the offer row; `003:T005`'s rules). `offer` takes `users` (both,
// one call), the teacher's `lockKey('teacher-slots')`, `enrollments`, `sessions`, then the session's
// `session_remedies`, and reads the session, its remedy, the enrollment and the student's standing
// (T071: and the teacher's, under the teacher's `users` lock) again under them. `offerLocked` expects its caller to hold them (an accepted cancellation holds
// «cancellation accepted»'s row, the same order). The insert references the session, held.
//
// THE LOG (Q11). An offer is an automatic action: its caller writes one info line
// `{ remedyId, sessionId, enrollmentId, action }` after its commit (`offeredLine`). A session that
// owes nothing yet (a suspended student) is a postponement and writes none.
//
// 003:T130 of specs/003-booking (SRS DEC-111, FR-MAKEUP-1, FR-MAKEUP-3 and FR-POSTPONE-2 as amended;
// B-MK's conflict check §2.3; the owner's Q-4, Q-5 and Q-9 (a) of 2026-11-29). AT ONCE: a
// Teacher-No-Show and a Both-No-Show are owed as soon as settled, the dispute window no longer waited
// for (decision 6); a teacher's dispute before the make-up's start withdraws it (T131), its remedy
// `held` until the ruling, then offered again here (a `held` row re-offered as a `frozen` one is,
// with a fresh horizon) once the session owes again. THE PLACEMENT (`makeup-options.ts`): with at
// least `makeup_times_minimum` kept make-up times and one free occurrence in the horizon, the remedy
// is placed on them (`placement = 'makeup_times'`, `proposed` with no proposal date, `choice_closes_at`
// the student's deadline, Q-4 (a)); else the proposal above as is, `placement = 'proposal'` with its
// `fallback_reason` (`too_few_times`, `no_free_occurrence`), and `offeredLine` writes one warn line
// `{ remedyId, sessionId, enrollmentId, teacherUserId, reason }` beside the info line. Every remedy
// is placed here (Q-5 (a)): a Teacher-No-Show's, a Both-No-Show's, an agreed cancellation's, a
// postponement's, a cleared suspension's, a restore's re-offer and a programme session's.
// THE SWEEP'S CHECK (`recheck`, the offer row's locks): a `makeup_times` remedy whose occurrences have
// no free one left before its deadline is switched to the proposal (`no_free_occurrence`, a fresh
// choice window from the switch), one warn line by its caller; none found, it stays as it is and the
// next run tries again.
//
// 004:T112 (SRS DEC-195, FR-MAKEUP-3): NO MAKE-UP TIME FITS, WHATEVER OWED IT. Where the placement is
// none at all (`placement: 'none'`: the end placement off, no kept time long enough and free), the
// remedy is written on the make-up times and handed at once, on this transaction and under these
// locks, to the enrollment's `no_free_makeup_time` case: after both were absent, a ruling and an
// agreed «did not happen», as (004:T091) after a Teacher-No-Show and (T097) for a cleared suspension.
// `fallback_reason` (`teacher_absent_none_free`, the teacher's record) only after the teacher's own
// absence. A time free later changes nothing: the remedy is the case's, no run offers it again.
//
// PR #165 r1, Saif's Major 2 (006:T029; the owner's Q-s3 (b); SRS DEC-118's note, FR-755's note): a
// postponed assessment (the reading's `postponedAssessment`, `makeup-options.ts`) gets its new time
// from the make-up times only, within `assessment_reschedule_days`. Where the placement falls back,
// its offer writes nothing and logs nothing (the next run of `advance-remedies` offers once a make-up
// time inside the window is free), and the sweep's check keeps its `makeup_times` remedy, never
// switching it to the proposal.
import {
  addDays,
  addHours,
  addMinutes,
  calendarDateOf,
  dateColumnOf,
  type DayOfWeek,
  type LocalDate,
  localDateIn,
  resolveOccurrences,
} from '@ijazah/time';
import { z } from 'zod';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockKey, lockRows } from '../../platform/db/row-lock.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { readSlot, type SlotRow } from '../catalog/index.js';
import { readStanding } from '../identity/index.js';
import { assessmentChainRowsOf } from './assessment-not-held.repository.js';
import { bothAbsentAgain, type ChainSession } from './assessment-outcome.js';
import type { EnrollmentSide, EnrollmentTerms } from './enrollment-side.port.js';
import {
  createMakeupOccurrences,
  type FallbackReason,
  type MakeupOccurrences,
  type RemedyFallbackReason,
  placementOf,
} from './makeup-options.js';
import {
  type ExistingRemedy,
  insertRemedy,
  lastReachedDateOf,
  lockRemedyOfSession,
  type OfferedRow,
  type OfferSession,
  offerSessionOf,
  reofferFrozen,
  remedyOfSession,
  switchToProposal,
} from './remedy-offer.repository.js';
import {
  createRemedyCase,
  logRemedyHandedOff,
  type RemedyCase,
  type RemedyHandedOff,
} from './remedy-case.service.js';
import {
  type ReservationReads,
  type ReservedTime,
  reservedTimesOf,
} from './reservations.service.js';
import { type MakeupNotices, tell } from './makeup-notices.js';
import { recordSessionEvents, type SessionEventRecord } from './session-events.repository.js';
import { partiesSessionsBetween, type SessionTime } from './sessions.repository.js';
import { weeklyTimesOf } from './remedy-weekly-times.js';

/** The days the student has to choose (SRS §3.14, FR-463). */
export const MAKEUP_CHOICE_WINDOW_SETTING = 'makeup_choice_window_days';
/** The hours the teacher has to answer a counter-proposal: A (SRS §3.14, FR-465). */
export const MAKEUP_COUNTER_ANSWER_SETTING = 'makeup_counter_answer_hours';
/** The hours before a first session, and before a make-up: L (SRS §3.14, FR-368). */
export const FIRST_SESSION_LEAD_SETTING = 'first_session_lead_hours';

const positiveWhole = z.int().positive();
const wholeHours = z.int().nonnegative();

/** What an offer reads and writes besides the enrollment side; faked or narrowed in a spec. */
export interface RemedyOfferStore {
  /** 006:T029 (Q-s7 (a)): session 1's chain, read only for a programme's awaited assessment. */
  assessmentChainOf(tx: Transaction, enrollmentId: string): Promise<readonly ChainSession[]>;
  offerSessionOf(tx: Transaction, sessionId: string): Promise<OfferSession | null>;
  remedyOfSession(tx: Transaction, sessionId: string): Promise<ExistingRemedy | null>;
  lockAccounts(tx: Transaction, userIds: readonly string[]): Promise<void>;
  lockTeacherSlots(tx: Transaction, teacherUserId: string): Promise<void>;
  lockSessions(tx: Transaction, ids: readonly string[]): Promise<void>;
  lockRemedyOfSession(tx: Transaction, sessionId: string): Promise<void>;
  studentSuspended(tx: Transaction, userId: string): Promise<boolean>;
  /** T071 (N2): whether the teacher's account is suspended, the enrollment paused (FR-504). */
  teacherSuspended(tx: Transaction, userId: string): Promise<boolean>;
  slotOf(tx: Transaction, slotId: string): Promise<SlotRow | null>;
  lastReachedDateOf(
    tx: Transaction,
    enrollmentId: string,
    exceptSessionId: string,
  ): Promise<Date | null>;
  sessionsBetween(
    tx: Transaction,
    parties: { readonly studentUserId: string; readonly teacherUserId: string },
    window: { readonly from: Date; readonly to: Date },
  ): Promise<readonly SessionTime[]>;
  /** T027's reservations of the people, over the window (no lock). */
  reservedTimesOf(
    tx: Transaction,
    userIds: readonly string[],
    window: { readonly from: Date; readonly to: Date },
    reads: ReservationReads,
  ): Promise<readonly ReservedTime[]>;
  insertRemedy(tx: Transaction, sessionId: string, row: OfferedRow): Promise<string>;
  /**
   * A `frozen` or (003:T131) `held` remedy, or with `fromCase` one the closing's case held (T061),
   * offered again.
   */
  reofferFrozen(
    tx: Transaction,
    remedyId: string,
    row: OfferedRow,
    fromCase?: string,
  ): Promise<boolean>;
  /** 003:T130: a `makeup_times` remedy still `proposed` moved to the proposal; whether it moved. */
  switchToProposal(tx: Transaction, remedyId: string, row: OfferedRow): Promise<boolean>;
  recordEvents(tx: Transaction, events: readonly SessionEventRecord[]): Promise<void>;
}

export const remedyOfferStore: RemedyOfferStore = {
  assessmentChainOf: assessmentChainRowsOf,
  offerSessionOf,
  remedyOfSession,
  lockAccounts: (tx, ids) => lockRows(tx, 'users', ids),
  lockTeacherSlots: (tx, teacherUserId) => lockKey(tx, 'teacher-slots', teacherUserId),
  lockSessions: (tx, ids) => lockRows(tx, 'sessions', ids),
  lockRemedyOfSession,
  studentSuspended: async (tx, userId) =>
    (await readStanding(tx, userId))?.accountStatus === 'suspended',
  teacherSuspended: async (tx, userId) =>
    (await readStanding(tx, userId))?.accountStatus === 'suspended',
  slotOf: readSlot,
  lastReachedDateOf,
  sessionsBetween: partiesSessionsBetween,
  reservedTimesOf: (tx, userIds, window, reads) => reservedTimesOf(tx, userIds, window, reads),
  insertRemedy,
  reofferFrozen,
  switchToProposal,
  recordEvents: recordSessionEvents,
};

/** What an offer wrote, for its caller's one line after the commit. */
export interface Offered {
  readonly remedyId: string;
  readonly sessionId: string;
  readonly enrollmentId: string;
  /** 003:T130: the teacher, whom a fallback's warn line names. */
  readonly teacherUserId: string;
  readonly status: 'awaiting_choice' | 'proposed';
  /** The proposal's local date in the enrollment's zone; null when placed on the make-up times. */
  readonly proposedDate: LocalDate | null;
  /** A `frozen` (or 003:T131 `held`) remedy offered again (R-311, "Frozen"). */
  readonly reoffered: boolean;
  /** 003:T130: where the make-up is placed, and why a proposal fell back. */
  readonly placement: 'makeup_times' | 'proposal';
  readonly fallbackReason: RemedyFallbackReason | null;
}

/** T036's cleared suspension: its cancelled session is owed a make-up (T111: never a refund). */
export interface OfferOptions {
  readonly clearedSuspension?: boolean;
  /** T061: the closing's case a restore closes; the remedy it held is offered again. */
  readonly restoredCase?: string;
}

/**
 * T097 (decision 9): a cleared suspension's session no make-up time was long enough for, or free,
 * handed to its enrollment's `no_free_makeup_time` case instead of refusing the reinstatement.
 */
export type HandedToCase = RemedyHandedOff & { readonly reason: 'no_free_makeup_time' };

/** What an offer of a cleared suspension's session did: its line after the commit (Q11, T097). */
export function clearedLine(
  log: Pick<Logger, 'info'> & Partial<Pick<Logger, 'warn'>>,
  done: Offered | HandedToCase,
): void {
  if ('caseId' in done) logRemedyHandedOff(log, done);
  else offeredLine(log, done);
}

/** 003:T130: what the sweep's check did to one `makeup_times` remedy. */
export type Rechecked =
  | { readonly outcome: 'kept' | 'not_open' }
  | { readonly outcome: 'switched'; readonly offered: Offered };

export interface RemedyOffer {
  /** Takes the offer row's locks, then offers; null when nothing is owed now. */
  offer(tx: Transaction, sessionId: string, options?: OfferOptions): Promise<Offered | null>;
  /**
   * Offers on the caller's transaction, the caller holding the offer row's locks. T097: a cleared
   * suspension's answers the hand-off to a case where no make-up time is long enough or free.
   */
  offerLocked(
    tx: Transaction,
    sessionId: string,
    options: OfferOptions & { readonly clearedSuspension: true },
  ): Promise<Offered | HandedToCase | null>;
  offerLocked(tx: Transaction, sessionId: string, options?: OfferOptions): Promise<Offered | null>;
  /**
   * 003:T130: takes the offer row's locks, then switches a `makeup_times` remedy whose occurrences
   * have no free one left to the proposal (this file's head, THE SWEEP'S CHECK).
   */
  recheck(tx: Transaction, sessionId: string): Promise<Rechecked>;
  /**
   * 003:T130 (Q-4 (a)): the enrollment's weekly slot's first free week after its last session
   * starting at or after `bound` (THE PROPOSAL), on the caller's transaction and locks; null for
   * none.
   */
  proposalAt(tx: Transaction, sessionId: string, bound: Date): Promise<LocalDate | null>;
}

/**
 * The one info line an offer's caller writes once its transaction has committed (Q11), and
 * (003:T130) the fallback's warn line beside it.
 */
export function offeredLine(
  log: Pick<Logger, 'info'> & Partial<Pick<Logger, 'warn'>>,
  offered: Offered,
): void {
  log.info(
    {
      remedyId: offered.remedyId,
      sessionId: offered.sessionId,
      enrollmentId: offered.enrollmentId,
      action: offered.reoffered ? 'reoffered' : 'offered',
    },
    'Remedy offered',
  );
  // A caller whose logger carries no warn level (none in production: every one is the request's or
  // the job's) writes the info line only.
  if (offered.fallbackReason !== null && log.warn !== undefined) {
    fallbackLine({ warn: log.warn.bind(log) }, offered);
  }
}

/** 003:T130 (Q-9 (a)): a remedy placed on the proposal, not the make-up times, and why. */
export function fallbackLine(log: Pick<Logger, 'warn'>, offered: Offered): void {
  log.warn(
    {
      remedyId: offered.remedyId,
      sessionId: offered.sessionId,
      enrollmentId: offered.enrollmentId,
      teacherUserId: offered.teacherUserId,
      reason: offered.fallbackReason,
    },
    'A remedy fell back from the make-up times to the proposal',
  );
}

/** Whether `[startsAt, endsAt)` overlaps one of `times`; each range holds its start, not its end. */
function overlapsAny(
  time: { readonly startsAt: Date; readonly endsAt: Date },
  times: readonly { readonly startsAt: Date; readonly endsAt: Date }[],
): boolean {
  return times.some(({ startsAt, endsAt }) => time.startsAt < endsAt && startsAt < time.endsAt);
}

export interface RemedyOfferDependencies {
  readonly enrollments: Pick<
    EnrollmentSide,
    'enrollmentFor' | 'lockEnrollments' | 'slotWeekTaken' | 'heldTimesOf' | 'programmeTimesOf'
  >;
  readonly settings: SettingsReader;
  /** The database's clock on a transaction (`clockTimestamp`), Q8. */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  readonly store?: RemedyOfferStore;
  /**
   * The warn line of a search that found no free week (the decision under T028); the sweep's logger.
   * A caller with none (an acceptance's offer) leaves the session to the sweep, which writes it.
   */
  readonly log?: Pick<Logger, 'warn'>;
  /** 003:T130: the make-up times' reading; `createMakeupOccurrences` over the same side and settings. */
  readonly occurrences?: MakeupOccurrences;
  /**
   * 004:T091 (R3; the owner's B2 (a) of 2026-12-14), 004:T112: the hand-off of a remedy with no
   * free make-up time at all to a case (`createRemedyCase`), on the offer's transaction.
   */
  readonly cases?: Pick<RemedyCase, 'handOff'>;
  /** T111: the notifications' writer; absent, an offer tells nobody. */
  readonly notices?: MakeupNotices;
}

/**
 * The windows an offer snapshots on its row at `now`: its choice window's close, A and L (this
 * file's head, THE OFFER). 002:T247 (F3): the one reading of them, a move's and an assessment's
 * booked at once (`bookMoveOn`) included.
 */
export async function windowsAt(
  settings: SettingsReader,
  now: Date,
): Promise<
  Pick<OfferedRow, 'choiceClosesAt' | 'snapshotAnswerWindowHours' | 'snapshotFirstSessionLeadHours'>
> {
  const [days, answerHours, leadHours] = await Promise.all([
    settings.read(MAKEUP_CHOICE_WINDOW_SETTING, positiveWhole),
    settings.read(MAKEUP_COUNTER_ANSWER_SETTING, positiveWhole),
    settings.read(FIRST_SESSION_LEAD_SETTING, wholeHours),
  ]);
  return {
    choiceClosesAt: new Date(addDays(now, days)),
    snapshotAnswerWindowHours: answerHours,
    snapshotFirstSessionLeadHours: leadHours,
  };
}

export function createRemedyOffer({
  enrollments,
  settings,
  clock = clockTimestamp,
  store = remedyOfferStore,
  log,
  occurrences = createMakeupOccurrences({ enrollments, settings }),
  cases = createRemedyCase({ log: { info: () => undefined }, clock }),
  notices,
}: RemedyOfferDependencies): RemedyOffer {
  /** T111: the students told on each transaction, so one act that offers several tells once. */
  const told = new WeakMap<Transaction, Set<string>>();

  /**
   * T111 (SRS DEC-194): the student told a make-up is theirs to choose, once per act,
   * naming the first session offered. A postponed assessment's was told as a changed time.
   */
  async function tellProposed(
    tx: Transaction,
    { id: sessionId, enrollmentId, studentUserId }: OfferSession,
  ): Promise<void> {
    const before = told.get(tx) ?? new Set<string>();
    if (before.has(studentUserId)) return;
    told.set(tx, before.add(studentUserId));
    await tell(notices, tx, [studentUserId], 'makeup_proposed', { sessionId, enrollmentId });
  }

  /** Whether `session` owes a remedy now, its status read under the locks. */
  function owes(session: OfferSession, options: OfferOptions): boolean {
    // T061: the remedy the closing's case held was owed when it was handed; the restore reopens it.
    if (options.restoredCase !== undefined) return true;
    if (session.status === 'cancelled_by_agreement') return true;
    // 003:T112 (SRS FR-POSTPONE-2, DEC-90): a postponed session at once, as an agreed cancellation.
    if (session.status === 'postponed') return true;
    if (session.status === 'cancelled_by_admin') return options.clearedSuspension === true;
    // 003:T130 (DEC-111, decision 6): owed as soon as settled, the dispute window no longer waited
    // for; a `disputed` session owes nothing until its ruling (its status is no outcome).
    return session.status === 'teacher_no_show' || session.status === 'both_no_show';
  }

  /**
   * The first free week of the enrollment's slot from the latest of its time, at or after `bound`;
   * null once the snapshot's count of weeks the slot is taken has been passed (the decision under
   * T028, amended 2026-11-11: a guard against bugs only, the slot being kept until the package is
   * completed; weeks other sessions, reservations or holds block are stepped over, uncounted). A
   * week over the student's other programme's weekly time counts as a taken one: it recurs on every
   * date too (006:T005, N-12; PR #156 r1 Major 2). 006:T039 of specs/006-programme (ADR 0028 D1;
   * owner-decisions §F): over every current weekly time, each searched on its own as above, its
   * weeks read taken on that time; the earliest week found is proposed (its weekday names its time).
   */
  async function proposalOf(
    tx: Transaction,
    session: OfferSession,
    terms: EnrollmentTerms,
    bound: Date,
  ): Promise<LocalDate | null> {
    const reached = await store.lastReachedDateOf(tx, session.enrollmentId, session.id);
    let earliest: { readonly date: LocalDate; readonly startsAt: Date } | null = null;
    for (const slot of await weeklyTimesOf(tx, terms, store.slotOf)) {
      const found = await firstFreeWeekOn(tx, session, terms, slot, bound, reached);
      if (found !== null && (earliest === null || found.startsAt < earliest.startsAt)) {
        earliest = found;
      }
    }
    return earliest?.date ?? null;
  }

  /** `proposalOf`'s search on one weekly time: its first free week and that week's instant. */
  async function firstFreeWeekOn(
    tx: Transaction,
    session: OfferSession,
    terms: EnrollmentTerms,
    slot: SlotRow,
    bound: Date,
    reached: Date | null,
  ): Promise<{ readonly date: LocalDate; readonly startsAt: Date } | null> {
    const weekly = {
      // `availability_slots.day_of_week` is 0 to 6 by its check (ERD §15 rule 37).
      dayOfWeek: slot.dayOfWeek as DayOfWeek,
      startTimeLocal: slot.startTimeLocal,
      durationMinutes: terms.durationMinutes,
      timezone: terms.timezone,
    };
    const boundDate = localDateIn(bound, terms.timezone);
    const after = reached === null ? null : calendarDateOf(reached);
    // The search starts on the later of the bound's date and the day after the last reached date.
    let from = after !== null && after >= boundDate ? after : boundDate;
    const parties = { studentUserId: session.studentUserId, teacherUserId: session.teacherUserId };
    const people = [session.studentUserId, session.teacherUserId];
    for (let weeks = 0; weeks < terms.sessionCount;) {
      const [occurrence] = resolveOccurrences(weekly, { fromLocalDate: from, count: 1 });
      if (occurrence === undefined) throw new Error('resolveOccurrences answered no occurrence');
      const date = occurrence.requestedLocalDate;
      from = dateAfter(date);
      if (after !== null && date <= after) continue;
      const time = {
        startsAt: new Date(occurrence.startsAt),
        endsAt: new Date(addMinutes(new Date(occurrence.startsAt), terms.durationMinutes)),
      };
      if (time.startsAt.getTime() < bound.getTime()) continue;
      const window = { from: time.startsAt, to: time.endsAt };
      const [taken, own, reserved, held, programme] = await Promise.all([
        enrollments.slotWeekTaken(tx, slot.id, date, session.enrollmentId),
        store.sessionsBetween(tx, parties, window),
        store.reservedTimesOf(tx, people, window, enrollments),
        enrollments.heldTimesOf(tx, people, window),
        // 006:T005 (N-12): the student's other active programmes' weekly times.
        enrollments.programmeTimesOf(tx, [session.studentUserId], window, session.enrollmentId),
      ]);
      // Only a week the slot is taken, or a programme's weekly time covers, counts toward the bound:
      // sessions, reservations and holds are finite, a slot taken on every date and a programme's
      // weekly time are not (the owner's amendment of 2026-11-11 under T028; PR #156 r1 Major 2).
      if (taken || overlapsAny(time, programme)) {
        weeks += 1;
        continue;
      }
      if (overlapsAny(time, own) || overlapsAny(time, reserved) || overlapsAny(time, held)) {
        continue;
      }
      return { date, startsAt: time.startsAt };
    }
    return null;
  }

  /** The proposal's row for `reason` (THE PROPOSAL), or null when no week is free (logged). */
  async function proposalRow(
    tx: Transaction,
    session: OfferSession,
    terms: EnrollmentTerms,
    now: Date,
    reason: FallbackReason,
  ): Promise<{ readonly row: OfferedRow; readonly proposedDate: LocalDate } | null> {
    const windows = await windowsAt(settings, now);
    const bound = new Date(
      addHours(
        windows.choiceClosesAt,
        windows.snapshotAnswerWindowHours + windows.snapshotFirstSessionLeadHours,
      ),
    );
    const proposedDate = await proposalOf(tx, session, terms, bound);
    if (proposedDate === null) {
      // Nothing written: the next run of `advance-remedies` tries again (the decision under T028).
      log?.warn(
        { sessionId: session.id, enrollmentId: session.enrollmentId, reason: 'no_free_week' },
        'A remedy offer found no free week for its proposal',
      );
      return null;
    }
    return {
      proposedDate,
      row: {
        status: 'proposed',
        proposedDate: dateColumnOf(proposedDate),
        offeredAt: now,
        ...windows,
        placement: 'proposal',
        fallbackReason: reason,
      },
    };
  }

  /** 003:T130: the make-up times' reading for the session, under the caller's locks. */
  const readingFor = (tx: Transaction, session: OfferSession, terms: EnrollmentTerms, now: Date) =>
    occurrences.readingOf(
      tx,
      {
        sessionId: session.id,
        enrollmentId: session.enrollmentId,
        studentUserId: session.studentUserId,
        teacherUserId: session.teacherUserId,
        lengthMinutes: terms.durationMinutes,
      },
      now,
    );

  /** What an offer answers its caller, from the row it wrote. */
  const offeredOf = (
    remedyId: string,
    session: OfferSession,
    row: OfferedRow,
    proposedDate: LocalDate | null,
    reoffered: boolean,
  ): Offered => ({
    remedyId,
    sessionId: session.id,
    enrollmentId: session.enrollmentId,
    teacherUserId: session.teacherUserId,
    status: row.status,
    proposedDate,
    reoffered,
    placement: row.placement,
    fallbackReason: row.fallbackReason,
  });

  /** The session and its confirmed enrollment when an offer may be decided on now. */
  async function decidable(tx: Transaction, sessionId: string) {
    const session = await store.offerSessionOf(tx, sessionId);
    if (session === null) return null;
    const terms = await enrollments.enrollmentFor(tx, session.enrollmentId);
    if (terms?.status !== 'confirmed') return null;
    if (await store.studentSuspended(tx, session.studentUserId)) return null;
    // T071 (N2): a paused enrollment's offer, a frozen remedy's included, waits for the teacher's
    // reinstatement, which offers what the suspension cancelled; the sweep tries again each run.
    if (await store.teacherSuspended(tx, session.teacherUserId)) return null;
    return { session, terms };
  }

  function offerLocked(
    tx: Transaction,
    sessionId: string,
    options: OfferOptions & { readonly clearedSuspension: true },
  ): Promise<Offered | HandedToCase | null>;
  function offerLocked(
    tx: Transaction,
    sessionId: string,
    options?: OfferOptions,
  ): Promise<Offered | null>;
  async function offerLocked(
    tx: Transaction,
    sessionId: string,
    options: OfferOptions = {},
  ): Promise<Offered | HandedToCase | null> {
    const existing = await store.remedyOfSession(tx, sessionId);
    if (!offerable(existing, options)) return null;
    const decided = await decidable(tx, sessionId);
    if (decided === null) return null;
    const { session, terms } = decided;
    if (!owes(session, options)) return null;
    // 006:T029 (SRS DEC-118; the owner's Q-11 (a), lane s's Q-s7 (a)): a programme's assessment both
    // absent a second time follows the student-absent rule: no make-up, the outcome delivered.
    if (
      session.status === 'both_no_show' &&
      terms.programme?.state === 'awaiting_offer' &&
      bothAbsentAgain(await store.assessmentChainOf(tx, session.enrollmentId), session.id)
    ) {
      return null;
    }
    const now = await clock(tx);
    // 003:T130 (decision 5): on the make-up times when the teacher keeps enough and one is free.
    const reading = await readingFor(tx, session, terms, now);
    const placement = placementOf(reading);
    // T097 (decision 9): a cleared suspension's session no make-up time is long enough or free for,
    // a postponed assessment's included (never on the weekly time), goes to a case, and the
    // reinstatement goes on.
    const cleared = options.clearedSuspension === true;
    const noMakeupTime = placement.placement === 'proposal' && reading.postponedAssessment;
    // 004:T112 (SRS DEC-195): and none at all, whatever owed it (this file's head).
    const toCase = placement.placement === 'none' || (noMakeupTime && cleared);
    let written: { readonly row: OfferedRow; readonly proposedDate: LocalDate | null } | null;
    if (placement.placement === 'makeup_times') {
      written = {
        proposedDate: null,
        row: {
          status: 'proposed',
          proposedDate: null,
          offeredAt: now,
          ...(await windowsAt(settings, now)),
          placement: 'makeup_times',
          fallbackReason: null,
        },
      };
    } else if (toCase) {
      // Handed at once to a case for the administrator (below); 004:T091 (R6 (a)): recorded against
      // the teacher after a Teacher-No-Show alone, against nobody after anything else.
      written = {
        proposedDate: null,
        row: {
          status: 'proposed',
          proposedDate: null,
          offeredAt: now,
          ...(await windowsAt(settings, now)),
          placement: 'makeup_times',
          fallbackReason:
            !cleared && session.status === 'teacher_no_show' ? 'teacher_absent_none_free' : null,
        },
      };
    } else {
      // PR #165 r1 Major 2: never the weekly time for a postponed assessment; nothing written or
      // logged, the sweep retries every run (this file's head).
      if (reading.postponedAssessment) return null;
      written = await proposalRow(tx, session, terms, now, placement.fallbackReason);
    }
    if (written === null) return null;
    const { row, proposedDate } = written;
    let remedyId: string;
    if (existing === null) {
      remedyId = await store.insertRemedy(tx, session.id, row);
    } else {
      if (!(await store.reofferFrozen(tx, existing.id, row, options.restoredCase))) return null;
      remedyId = existing.id;
    }
    await store.recordEvents(tx, [
      {
        enrollmentId: session.enrollmentId,
        sessionId: session.id,
        kind: 'remedy_offered',
        occurredAt: now,
      },
    ]);
    if (toCase) {
      // On this transaction and under the offer's locks. T097: a cleared suspension's is answered,
      // its line the caller's. Else (004:T091, T112) nothing is offered to the student, so no offer
      // line, and nothing left for the sweep to retry.
      const handed = await cases.handOff(tx, { remedyId, reason: 'no_free_makeup_time' });
      if (cleared) return { ...handed, reason: 'no_free_makeup_time' };
      log?.warn(
        {
          remedyId,
          sessionId: session.id,
          enrollmentId: session.enrollmentId,
          teacherUserId: session.teacherUserId,
          reason: row.fallbackReason ?? 'no_free_makeup_time',
        },
        'A remedy found no free make-up time and went to a case',
      );
      return null;
    }
    if (!reading.postponedAssessment) await tellProposed(tx, session);
    return offeredOf(remedyId, session, row, proposedDate, existing !== null);
  }

  /** The offer row's locks (kernel.md), the session read with no lock for its parties first. */
  async function lockOffer(tx: Transaction, seen: OfferSession): Promise<void> {
    await store.lockAccounts(tx, [seen.studentUserId, seen.teacherUserId].sort());
    await store.lockTeacherSlots(tx, seen.teacherUserId);
    await enrollments.lockEnrollments(tx, [seen.enrollmentId]);
    await store.lockSessions(tx, [seen.id]);
    await store.lockRemedyOfSession(tx, seen.id);
  }

  return {
    offerLocked,
    offer: async (tx, sessionId, options = {}) => {
      const seen = await store.offerSessionOf(tx, sessionId);
      if (seen === null) return null;
      // A read with no lock first: a session of an enrollment no longer confirmed owes nothing
      // here (its case covers it, C1), so the sweep takes no lock for it; decided again below.
      if ((await enrollments.enrollmentFor(tx, seen.enrollmentId))?.status !== 'confirmed') {
        return null;
      }
      await lockOffer(tx, seen);
      return offerLocked(tx, sessionId, options);
    },

    recheck: async (tx, sessionId) => {
      const seen = await store.offerSessionOf(tx, sessionId);
      if (seen === null) return { outcome: 'not_open' };
      await lockOffer(tx, seen);
      const remedy = await store.remedyOfSession(tx, sessionId);
      if (remedy?.status !== 'proposed' || remedy.placement !== 'makeup_times') {
        return { outcome: 'not_open' };
      }
      const decided = await decidable(tx, sessionId);
      if (decided === null) return { outcome: 'kept' };
      const { session, terms } = decided;
      const now = await clock(tx);
      // Past its deadline the choice window's end books it (Q-4 (a)); it is not switched here.
      if (now.getTime() >= remedy.choiceClosesAt.getTime()) return { outcome: 'kept' };
      const reading = await readingFor(tx, session, terms, now);
      // Only no free occurrence left switches it (FR-MAKEUP-3 as amended: «every occurrence becomes
      // busy before a pick»); a time deleted since, its free ones still shown, does not.
      if (reading.occurrences.some(({ state }) => state === 'free')) return { outcome: 'kept' };
      // PR #165 r1 Major 2: a postponed assessment's is never switched to the weekly time; 004:T091:
      // nor any remedy while the placement at the package's end is off.
      if (reading.postponedAssessment || reading.endPlacementOff === true)
        return { outcome: 'kept' };
      const written = await proposalRow(tx, session, terms, now, 'no_free_occurrence');
      if (written === null) return { outcome: 'kept' };
      if (!(await store.switchToProposal(tx, remedy.id, written.row))) {
        // Read under the remedy's lock as a `makeup_times` remedy `proposed`.
        throw new Error('sessions: a locked remedy left its placement before its switch');
      }
      return {
        outcome: 'switched',
        offered: offeredOf(remedy.id, session, written.row, written.proposedDate, true),
      };
    },

    proposalAt: async (tx, sessionId, bound) => {
      const session = await store.offerSessionOf(tx, sessionId);
      if (session === null) return null;
      const terms = await enrollments.enrollmentFor(tx, session.enrollmentId);
      if (terms === null) return null;
      return proposalOf(tx, session, terms, bound);
    },
  };
}

/**
 * Whether the session's remedy, if any, may be offered now: none, `frozen` (R-311) or `held`, or with
 * `restoredCase` (T061) only a make-up that case holds (`refund_case`, kind `makeup`).
 */
function offerable(
  existing: {
    readonly status: string;
    readonly kind: string;
    readonly caseId: string | null;
  } | null,
  { restoredCase }: OfferOptions,
): boolean {
  if (restoredCase !== undefined) {
    return (
      existing !== null &&
      existing.status === 'refund_case' &&
      existing.kind === 'makeup' &&
      existing.caseId === restoredCase
    );
  }
  // 003:T131 (Q-8a): a `held` remedy, whose make-up the teacher's dispute withdrew, is offered
  // again as a frozen one is, once the ruling leaves the session owing.
  return existing === null || existing.status === 'frozen' || existing.status === 'held';
}

/** The local date after `date`: a step on the wall calendar (R-TIME-2). */
function dateAfter(date: LocalDate): LocalDate {
  return calendarDateOf(new Date(addDays(dateColumnOf(date), 1)));
}
