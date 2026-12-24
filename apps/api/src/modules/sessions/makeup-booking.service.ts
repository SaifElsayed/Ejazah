// T029 of specs/004-sessions/tasks.md (FR-423, FR-468, FR-469; research R-311, "Booking a make-up";
// ADR 0018 D3; the note under `003:T026`, nit 5; the notes under T029): the one booking of a remedy's
// make-up, its system's proposal or its pending counter-proposal. `sessions.remedy.accept` (T031),
// `sessions.remedy.answerCounter` (T032) and `advance-remedies`' bookings (T032) all book here.
//
// WHAT IS BOOKED. The proposal: `proposed_date` at the enrollment's slot's local start (the slot
// cannot move while the remedy is open, Q1 (a)), in the enrollment's snapshot zone, for its session
// length. The counter: its own date, start and zone (`counter_timezone`, the slot's own, `003:T077`).
// Each resolved on its own date by `packages/time` (R-TIME-1, R-TIME-2). One `scheduled` session is
// inserted with `sequence_number` the last + 1 and `makeup_for_session_id`, the local date, start and
// zone as the fact and the instants as the cache (ADR 0009); the remedy `booked` with `decided_at`, a
// pending counter's five columns cleared; one `makeup_booked` row. The enrollment's end and its slot's
// release follow the new final session by themselves (`lastSessionDateOf`, FR-BOOK-10, FR-MAKEUP-5).
// (006:T039 of specs/006-programme; ADR 0028 D1) With N weekly times the proposal is booked at the
// start of the time its `proposed_date` falls on, read by its weekday (`weeklyTimeOn`; ERD §15 rule 95).
// 004:T111 (SRS DEC-194): each booking of a remedy tells both parties `makeup_booked`, the session
// the make-up, on its transaction (`makeup-notices.ts`); `run` binds each attempt's after-commit list,
// so a deadlocked attempt tells nobody. An accepted move (`bookMoveOn`) has its own push.
// The proposal is booked from `awaiting_choice`, `proposed` or `counter_proposed`, the counter from
// `counter_proposed` only; any other state (`frozen` included) is refused `REMEDY_NOT_OPEN`, and so
// (PR #164 r1 Minor 2 (a)) is every booking while the session made up is `disputed` or (T096 of
// specs/004-sessions, V4) `provider_outage`, until the ruling or the review's settlement. The
// caller decides what precedes the booking (a choice, a withdrawn counter's row, a decline) on the
// same transaction and the same locks, which it may take first.
//
// THE REFUSALS (FR-468; R-320). Under the locks, the reserved times of both parties
// (`reservedTimesOf`, T027) are read again over the make-up's time: another remedy's refuses it
// before any write, the remedy's own being dropped (Q7 (a)). The database's exclusions refuse an
// overlap with any other session of either party (`isExclusionViolation`); the transaction is then
// rolled back by the throw. Both answer `MAKEUP_REFUSED`, the remedy left open, and carry what refused
// it (`makeupRefusalOf`): the constraint the database named, which T032's `counter_booking_refused`
// line names (A7), or the reservation. A counter is also refused, before any write, on a week
// another package keeps the counter's slot (`EnrollmentSide.slotWeekTaken`, the remedy's own
// enrollment left out; the owner's rule of 2026-11-10 and decision (a) on the follow-up under T031
// and T029): `MAKEUP_REFUSED`, cause `slot_taken`, which T032's `answerCounter` releases as it
// releases an exclusion's refusal (the owner's decision (b) under T032). The proposal's week was read
// so at its offer (T028). Then (006:T010 of specs/006-programme; PR #156 r1 Follow-up 1; the owner's
// rule of 2026-11-05) the proposal or the counter is refused, before any write, over the weekly time
// of another active programme of the student (`EnrollmentSide.programmeTimesOf`, the remedy's own
// enrollment left out), as T005's searches leave it out: a make-up placed before that programme
// existed would otherwise take a week a later month's generation needs. `MAKEUP_REFUSED`, cause
// `programme_time`, the remedy left open.
//
// THE DEADLOCK (L5; research R-321). `reresolve-session-instants`' deferred overlap check can
// deadlock against this insert at its commit. `run` opens the booking's transaction through T002's
// `runRetryingDeadlockOnce` with the calling operation and `{ remedyId }`: one retry in a new
// transaction, and a second deadlock answers `MAKEUP_REFUSED` (cause `deadlock`), the remedy open,
// nothing written; T002 writes the deadlock lines and the refusal's. A deadlock is no refusal to the
// sweep (T032's note): it reads the cause and tries again next run.
//
// THE LOCKS (contracts/kernel.md, the row «make-up booking»; T005's rules; Phase 3's general rule).
// The remedy is read with no lock for its session's two accounts (sessions' own copies, ADR 0010);
// then `users` (both, one call, id order) and the teacher's `lockKey('teacher-slots')`. Every path
// that writes a counter-proposal takes those two first (kernel.md's offer row), so the remedy read
// again under them names the counter's slot for good. Then `availability_slots`, the enrollment's
// own and, for a counter, the counter's, in one call in id order, one when they are the same (L2):
// (006:T039; ADR 0028 D6) the enrollment's own is every current weekly time, all in that one call;
// the enrollment's own in both cases, since the booking moves the enrollment's final session, which
// its slot's use reads (`003:T026`, nit 5). Then the enrollment, the session and the remedy, and the
// remedy read again under them (rule 1) for the decision. The insert references both accounts, the
// enrollment and the session made up, each held.
//
// THE CLOCK (Q8). `decided_at` and the event's instant are the database's clock, read under the locks.
//
// THE LOG (the owner's rule; Q11 (a)). A refusal writes one info line of ids and a reason code through
// this file's `refusal`, marked «logged», except a `MAKEUP_REFUSED` on the sweep's booking, whose one
// warn line `{ remedyId, sessionId, constraint }` is the sweep's (T032's note). A booking writes none:
// the sweep's H5 booking's line is the sweep's, after its commit.
//
// 003:T130 of specs/003-booking (SRS DEC-111, FR-MAKEUP-3 and FR-MAKEUP-4 as amended; B-MK's conflict
// check §2.3; the owner's Q-2, Q-3, Q-4, Q-11 and Q-12 (a) of 2026-11-29). ON A MAKE-UP TIME
// (`bookOnTime`): a remedy placed on the teacher's make-up times, still `proposed`, is booked at once
// on one occurrence, the student's pick (`sessions.remedy.book`) or, at its deadline, the nearest free
// one (the choice window's end, Q-4 (a)). The locks: `users` (both, one call), the teacher's
// `lockKey('teacher-slots')`, the enrollment's own `availability_slots` row (the booking moves the
// enrollment's final session, which its slot's use reads, `003:T026` nit 5, as the proposal's
// booking takes it), the teacher's kept `makeup_times` rows (one call, id order: the ids read under
// the key, which every make-up time's write takes first), the enrollment, the session, the remedy;
// then everything decided is read again under them (rule 1), the database's clock last. Two bookings
// on one occurrence, and a booking against a time's delete, meet on the teacher's `users` row, taken
// first, which serializes the pair; the key is the order's second guard (PR #164 r1 nit 1). Read
// again: the remedy still a `makeup_times` one `proposed`, else `REMEDY_NOT_OPEN`; the occurrence as a
// `free` one (`makeup-options.ts`, the lead read live), else `SLOT_NOT_OFFERED`. The make-up is
// inserted `scheduled` on the time's local date, start and zone, for the session's length, with
// `makeup_for_session_id`, `makeup_time_id` and its original's `programme_month` (Q-12 (a), every
// make-up's insert alike); the database's exclusion `MAKEUP_REFUSED`; the remedy `booked`, one
// `makeup_booked` row. At the deadline with none free it answers `none_free`, nothing written, its
// caller placing the weekly slot then; PR #165 r1 Major 2: with the reading's `postponedAssessment`,
// whose caller never places the weekly slot.
//
// 004:T090 of specs/004-sessions (SRS DEC-132; FR-457 and FR-462 as amended, the notes item 7,
// «الموافقة = الحلقة تتلغي والتعويض يتحجز في نفس اللحظة»): AN ACCEPTED MOVE (`bookMoveOn`). The
// acceptance of a move request books its make-up on the request's time in its own transaction, under
// its locks (`cancellation.service.ts`, the order `bookOnTime` takes: `users`, the key, the slots, the
// make-up times, the enrollment, the session, its remedies, then the request), the occurrence read
// free under them by its caller. The remedy is never offered for a choice: one row is inserted
// `proposed` on the make-up times, at the clock, its windows' snapshots as an offer's, and booked at
// once with the make-up inserted as `bookOnTime`'s (its time, local date, start and zone, the
// session's length, `makeup_time_id`, the original's `programme_month`: a moved recitation session
// keeps its month), one `makeup_booked` row and no `remedy_offered` one. The database's exclusion
// answers `MAKEUP_REFUSED`, which rolls the whole acceptance back; its one line is the caller's.
import {
  addMinutes,
  calendarDateOf,
  dateColumnOf,
  type LocalDate,
  type LocalTime,
  localTimeOf,
  resolveLocalDateTime,
  timeColumnOf,
} from '@ijazah/time';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import { type ExclusionConstraint, isExclusionViolation } from '../../platform/db/db-errors.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import {
  runRetryingDeadlockOnce,
  type Transactions,
} from '../../platform/db/transaction.repository.js';
import { DomainError, type ErrorCode } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { LivePublisher } from '../../platform/live/live-publisher.js';
import type { Logger } from '../../platform/logging/logger.js';
import { keptMakeupTimesOf, type MakeupTimeRow, readSlot, type SlotRow } from '../catalog/index.js';
import type { RemedyStatus } from './completion.repository.js';
import {
  type EnrollmentSide,
  type EnrollmentTerms,
  weeklySlotIdsOf,
} from './enrollment-side.port.js';
import {
  insertMakeup,
  lastSequenceOf,
  lockMakeupTimes,
  lockSlots,
  markBooked,
  type NewMakeupRow,
  type RemedyToBook,
  remedyToBook,
} from './makeup-booking.repository.js';
import { type MakeupNotices, onceCommitted, tell } from './makeup-notices.js';
import { type MakeupOccurrence, type MakeupOccurrences, nearestFree } from './makeup-options.js';
import {
  lockAccounts,
  lockRemedies,
  lockSessions,
  lockTeacherSlots,
} from './remedy-case.repository.js';
import { insertRemedy, type OfferedRow } from './remedy-offer.repository.js';
import { heldTimesOf, weeklyTimeOn, weeklyTimesOf } from './remedy-weekly-times.js';
import {
  type ReservationReads,
  type ReservedTime,
  reservedTimesOf,
} from './reservations.service.js';
import { recordSessionEvents, type SessionEventRecord } from './session-events.repository.js';

/** What a booking books: the system's proposal or the pending counter-proposal. */
export type MakeupBookingKind = 'proposal' | 'counter';

/** The calling operation, as T002's deadlock lines name it (L5; Q4 (a)). */
export type MakeupOperation =
  | 'sessions.remedy.accept'
  | 'sessions.remedy.answerCounter'
  | 'advance-remedies'
  // 003:T130: the student's booking at once on a make-up time.
  | 'sessions.remedy.book';

/**
 * 003:T130: a booking on a make-up time: the student's pick, by its time and local date, or the
 * nearest free occurrence at the remedy's deadline (Q-4 (a)).
 */
export interface MakeupTimeBookingInput {
  readonly remedyId: string;
  readonly occurrence:
    { readonly makeupTimeId: string; readonly localDate: LocalDate } | 'nearest_at_deadline';
  readonly operation: MakeupOperation;
}

/** 003:T130: what a booking on a make-up time did. */
export type MakeupTimeBooked =
  | { readonly outcome: 'booked'; readonly booked: MakeupBooked }
  /**
   * At the deadline: no free occurrence left, nothing written (its caller books the weekly slot, never
   * for a postponed assessment: PR #165 r1 Major 2).
   */
  | {
      readonly outcome: 'none_free';
      readonly postponedAssessment: boolean;
      /** 004:T091: the end placement was off at the reading: no weekly-time placement follows. */
      readonly endPlacementOff: boolean;
    }
  /** At the deadline: not past it yet, or no longer a `makeup_times` remedy open. */
  | { readonly outcome: 'not_due' };

export interface MakeupBookingInput {
  readonly remedyId: string;
  readonly booking: MakeupBookingKind;
  readonly operation: MakeupOperation;
}

/** What a booking did. */
export interface MakeupBooked {
  readonly remedyId: string;
  /** The session made up. */
  readonly sessionId: string;
  readonly enrollmentId: string;
  readonly makeupSessionId: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
}

/** What refused a booking `MAKEUP_REFUSED`, for its caller (T031, T032). */
export type MakeupRefusal =
  | { readonly cause: 'overlap'; readonly constraint: ExclusionConstraint }
  | { readonly cause: 'reserved' }
  | { readonly cause: 'slot_taken' }
  // 006:T010: the weekly time of another active programme of the student.
  | { readonly cause: 'programme_time' }
  | { readonly cause: 'deadlock' };

/** The `cause` a `MAKEUP_REFUSED` carries; never sent to a client (the error filter sends the code). */
class MakeupRefusedCause {
  constructor(readonly refusal: MakeupRefusal) {}
}

/** What refused `error`'s booking, or null when `error` is not a make-up's refusal. */
export function makeupRefusalOf(error: unknown): MakeupRefusal | null {
  return error instanceof DomainError &&
    error.code === 'MAKEUP_REFUSED' &&
    error.cause instanceof MakeupRefusedCause
    ? error.cause.refusal
    : null;
}

/** The states each booking books from (this file's head). */
const BOOKED_FROM: Readonly<Record<MakeupBookingKind, readonly RemedyStatus[]>> = {
  proposal: ['awaiting_choice', 'proposed', 'counter_proposed'],
  counter: ['counter_proposed'],
};

const EXCLUSIONS: readonly ExclusionConstraint[] = [
  'sessions_teacher_no_overlap',
  'sessions_student_no_overlap',
];

/** What the booking reads, locks and writes, each on the caller's transaction; faked in a spec. */
export interface MakeupBookingStore {
  /** The remedy and its session's parties; no lock. */
  remedyToBook(tx: Transaction, remedyId: string): Promise<RemedyToBook | null>;
  /** Both accounts, `FOR UPDATE`, in one call. */
  lockAccounts(tx: Transaction, userIds: readonly string[]): Promise<void>;
  /** The teacher's `lockKey('teacher-slots')`. */
  lockTeacherSlots(tx: Transaction, teacherUserId: string): Promise<void>;
  /** The slots, `FOR UPDATE`, in one call in id order. */
  lockSlots(tx: Transaction, ids: readonly string[]): Promise<void>;
  lockSessions(tx: Transaction, ids: readonly string[]): Promise<void>;
  lockRemedies(tx: Transaction, ids: readonly string[]): Promise<void>;
  /** The enrollment's slot, through catalog's entry (R-API-6). */
  slotOf(tx: Transaction, slotId: string): Promise<SlotRow | null>;
  /** T027's reserved times of the parties over the window. */
  reservedTimesOf(
    tx: Transaction,
    userIds: readonly string[],
    window: { readonly from: Date; readonly to: Date },
    reads: ReservationReads,
  ): Promise<readonly ReservedTime[]>;
  lastSequenceOf(tx: Transaction, enrollmentId: string): Promise<number>;
  insertMakeup(tx: Transaction, row: NewMakeupRow): Promise<string>;
  /** 003:T130: catalog's entry, the teacher's kept make-up times (no lock). */
  keptMakeupTimesOf(tx: Transaction, teacherUserId: string): Promise<readonly MakeupTimeRow[]>;
  /** 003:T130: the make-up times' rows, `FOR UPDATE`, in one call in id order. */
  lockMakeupTimes(tx: Transaction, ids: readonly string[]): Promise<void>;
  /** The conditional booking; whether it moved the row. */
  markBooked(
    tx: Transaction,
    remedyId: string,
    from: readonly RemedyStatus[],
    at: Date,
  ): Promise<boolean>;
  recordEvents(tx: Transaction, events: readonly SessionEventRecord[]): Promise<void>;
}

/** The store over sessions' tables, the kernel's locks and catalog's entry. */
export const makeupBookingStore: MakeupBookingStore = {
  remedyToBook,
  lockAccounts,
  lockTeacherSlots,
  lockSlots,
  lockSessions,
  lockRemedies,
  slotOf: readSlot,
  reservedTimesOf: (tx, userIds, window, reads) => reservedTimesOf(tx, userIds, window, reads),
  lastSequenceOf,
  insertMakeup,
  keptMakeupTimesOf,
  lockMakeupTimes,
  markBooked,
  recordEvents: recordSessionEvents,
};

export interface MakeupBooking {
  /** Books on the caller's transaction, under the locks it takes (this file's head). */
  bookOn(tx: Transaction, input: MakeupBookingInput): Promise<MakeupBooked>;
  /**
   * Runs `work`, the booking's transaction, through `runRetryingDeadlockOnce` with `operation` and
   * `{ remedyId }`; a second deadlock answers `MAKEUP_REFUSED` (cause `deadlock`).
   */
  run<T>(
    trace: Pick<MakeupBookingInput, 'remedyId' | 'operation'>,
    work: (tx: Transaction) => Promise<T>,
    /** T111: the request's list, which the notices' live events join; none for the worker. */
    live?: LivePublisher,
  ): Promise<T>;
  /** `bookOn` in its own transaction, through `run`. */
  book(input: MakeupBookingInput): Promise<MakeupBooked>;
  /** 003:T130: on the caller's transaction, under the locks it takes (this file's head). */
  bookOnTime(tx: Transaction, input: MakeupTimeBookingInput): Promise<MakeupTimeBooked>;
}

/** Why a booking was refused, as its one log line names it. */
type RefusalReason =
  | 'not_found'
  | 'not_open'
  | 'reserved'
  | 'slot_taken'
  | 'programme_time'
  | 'overlap'
  // 003:T130: the occurrence asked for is not a free one under the locks.
  | 'not_offered'
  // 003:T130 (the owner's «موافق» on Q-s2-1 (a)): the session made up is disputed, until the ruling.
  | 'session_disputed'
  // T096 of specs/004-sessions (V4): the session made up waits for the review after an outage.
  | 'session_provider_outage';

/**
 * A session whose outcome is still to be decided, so nothing is booked or picked for it: `disputed`
 * until the ruling, `provider_outage` until the review settles it (T096). The reason its one line
 * names; null for a session that waits for nothing.
 */
export function waitsForOutcome(
  status: string,
): 'session_disputed' | 'session_provider_outage' | null {
  if (status === 'disputed') return 'session_disputed';
  return status === 'provider_outage' ? 'session_provider_outage' : null;
}

interface RefusalIds {
  readonly remedyId: string;
  readonly sessionId?: string;
  readonly enrollmentId?: string;
  readonly operation: MakeupOperation;
}

/** The make-up's local date, start and zone, and the instants they resolve to. */
interface MakeupTime {
  readonly localDate: LocalDate;
  readonly localTime: LocalTime;
  readonly timezone: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
}

function timeOf(
  localDate: LocalDate,
  localTime: LocalTime,
  timezone: string,
  minutes: number,
): MakeupTime {
  const startsAt = new Date(resolveLocalDateTime({ localDate, localTime, timezone }).startsAt);
  return {
    localDate,
    localTime,
    timezone,
    startsAt,
    endsAt: new Date(addMinutes(startsAt, minutes)),
  };
}

export function createMakeupBooking({
  transactions,
  enrollments,
  log,
  clock = clockTimestamp,
  store = makeupBookingStore,
  occurrences,
  notices,
}: {
  readonly transactions: Transactions;
  readonly enrollments: Pick<
    EnrollmentSide,
    'enrollmentFor' | 'lockEnrollments' | 'slotWeekTaken' | 'programmeTimesOf'
  >;
  /** The refusals' lines (info) and T002's deadlock lines (warn). */
  readonly log: Pick<Logger, 'info' | 'warn'>;
  /** The database's clock on the call's transaction (Q8). */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  readonly store?: MakeupBookingStore;
  /** 003:T130: the make-up times' reading a booking on one decides on; required by `bookOnTime`. */
  readonly occurrences?: MakeupOccurrences;
  /** T111: the notifications' writer; absent, a booking tells nobody. */
  readonly notices?: MakeupNotices;
}): MakeupBooking {
  /**
   * Logs the refusal with ids and its reason only (none for the sweep's `MAKEUP_REFUSED`, this
   * file's head), and answers the error to throw, marked «logged».
   */
  function refusal(
    ids: RefusalIds,
    errorCode: ErrorCode,
    reason: RefusalReason,
    made?: MakeupRefusal,
  ): DomainError {
    const constraint = made?.cause === 'overlap' ? { constraint: made.constraint } : {};
    if (!(errorCode === 'MAKEUP_REFUSED' && ids.operation === 'advance-remedies')) {
      log.info({ ...ids, errorCode, reason, ...constraint }, 'A make-up booking was refused');
    }
    return markRefusalLogged(
      new DomainError(
        errorCode,
        undefined,
        made === undefined ? {} : { cause: new MakeupRefusedCause(made) },
      ),
    );
  }

  /** The make-up's time: the proposal at the enrollment's slot, or the counter as written. */
  async function timeToBook(
    tx: Transaction,
    remedy: RemedyToBook,
    booking: MakeupBookingKind,
    terms: EnrollmentTerms,
  ): Promise<MakeupTime | null> {
    if (booking === 'counter') {
      const { counter } = remedy;
      if (counter === null) return null;
      return timeOf(
        calendarDateOf(counter.date),
        localTimeOf(counter.startTimeLocal),
        counter.timezone,
        terms.durationMinutes,
      );
    }
    if (remedy.proposedDate === null) return null;
    // 006:T039 (ADR 0028 D1): the weekly time the proposal's date falls on, its weekday's.
    const date = calendarDateOf(remedy.proposedDate);
    const [slots, held] = await Promise.all([
      weeklyTimesOf(tx, terms, store.slotOf),
      // 006:T041 (Q-e1-2): a date on a replaced time still held reads it.
      heldTimesOf(tx, terms, store.slotOf),
    ]);
    const slot = weeklyTimeOn(slots, date, held);
    return timeOf(date, slot.startTimeLocal, terms.timezone, terms.durationMinutes);
  }

  const bookOn = async (
    tx: Transaction,
    { remedyId, booking, operation }: MakeupBookingInput,
  ): Promise<MakeupBooked> => {
    const seen = await store.remedyToBook(tx, remedyId);
    if (seen === null) throw refusal({ remedyId, operation }, 'NOT_FOUND', 'not_found');
    const { sessionId, enrollmentId, studentUserId, teacherUserId } = seen;
    const ids = { remedyId, sessionId, enrollmentId, operation };
    const parties = [studentUserId, teacherUserId].sort();
    await store.lockAccounts(tx, parties);
    await store.lockTeacherSlots(tx, teacherUserId);
    const counterSeen = (await store.remedyToBook(tx, remedyId))?.counter ?? null;
    const terms = await enrollments.enrollmentFor(tx, enrollmentId);
    // A session's enrollment is never deleted (T148 soft-deletes; its terms stay readable).
    if (terms === null) throw new Error("sessions: a remedy's enrollment is not there to read");
    // 006:T039 (ADR 0028 D6): every weekly time of the enrollment, with a counter's slot.
    const slots = weeklySlotIdsOf(terms);
    if (booking === 'counter' && counterSeen !== null) slots.push(counterSeen.slotId);
    await store.lockSlots(tx, [...new Set(slots)].sort());
    await enrollments.lockEnrollments(tx, [enrollmentId]);
    await store.lockSessions(tx, [sessionId]);
    await store.lockRemedies(tx, [remedyId]);

    const remedy = await store.remedyToBook(tx, remedyId);
    const from = BOOKED_FROM[booking];
    const time =
      remedy === null || !from.includes(remedy.status)
        ? null
        : await timeToBook(tx, remedy, booking, terms);
    if (remedy === null || time === null) throw refusal(ids, 'REMEDY_NOT_OPEN', 'not_open');
    // PR #164 r1 Minor 2 (a): a disputed session's proposal or counter waits for the ruling, as its
    // make-up time does (Q-s2-1 (a)), read under the session's lock; nothing written.
    const waits = waitsForOutcome(remedy.sessionStatus);
    if (waits !== null) throw refusal(ids, 'REMEDY_NOT_OPEN', waits);
    if (booking === 'counter' && remedy.counter?.slotId !== counterSeen?.slotId) {
      // Every writer of a counter takes the accounts and the key first, held since `counterSeen`.
      throw new Error("sessions: a counter-proposal changed under the teacher's slots key");
    }

    const reserved = await store.reservedTimesOf(
      tx,
      parties,
      { from: time.startsAt, to: time.endsAt },
      enrollments,
    );
    if (reserved.some((taken) => taken.remedyId !== remedyId)) {
      throw refusal(ids, 'MAKEUP_REFUSED', 'reserved', { cause: 'reserved' });
    }
    if (
      booking === 'counter' &&
      remedy.counter !== null &&
      (await enrollments.slotWeekTaken(tx, remedy.counter.slotId, time.localDate, enrollmentId))
    ) {
      throw refusal(ids, 'MAKEUP_REFUSED', 'slot_taken', { cause: 'slot_taken' });
    }
    // 006:T010 (PR #156 r1 Follow-up 1): never onto the weekly time of another active programme of
    // the student, which a make-up placed before that programme existed may meet.
    const programme = await enrollments.programmeTimesOf(
      tx,
      [studentUserId],
      { from: time.startsAt, to: time.endsAt },
      enrollmentId,
    );
    if (
      programme.some(({ startsAt, endsAt }) => time.startsAt < endsAt && startsAt < time.endsAt)
    ) {
      throw refusal(ids, 'MAKEUP_REFUSED', 'programme_time', { cause: 'programme_time' });
    }

    const at = await clock(tx);
    const sequenceNumber = (await store.lastSequenceOf(tx, enrollmentId)) + 1;
    let makeupSessionId: string;
    try {
      makeupSessionId = await store.insertMakeup(tx, {
        enrollmentId,
        teacherUserId,
        studentUserId,
        sequenceNumber,
        makeupForSessionId: sessionId,
        scheduledDateLocal: dateColumnOf(time.localDate),
        scheduledStartTimeLocal: timeColumnOf(time.localTime),
        timezone: time.timezone,
        scheduledStartAt: time.startsAt,
        scheduledEndAt: time.endsAt,
        makeupTimeId: null,
        // 003:T130 (Q-12 (a)): the original's month, which every make-up copies.
        programmeMonth: remedy.programmeMonth,
      });
    } catch (error: unknown) {
      throw overlapRefusal(error, ids);
    }
    // Read under the remedy's lock in a state `from` holds, so the conditional update matches.
    if (!(await store.markBooked(tx, remedyId, from, at))) {
      throw new Error('sessions: a locked remedy left its state before its booking');
    }
    await store.recordEvents(tx, [
      { enrollmentId, sessionId, kind: 'makeup_booked', occurredAt: at },
    ]);
    await tell(notices, tx, parties, 'makeup_booked', { sessionId: makeupSessionId, enrollmentId });
    return {
      remedyId,
      sessionId,
      enrollmentId,
      makeupSessionId,
      startsAt: time.startsAt,
      endsAt: time.endsAt,
    };
  };

  /** The database's exclusion named as `MAKEUP_REFUSED`; any other failure rethrown as it is. */
  function overlapRefusal(error: unknown, ids: RefusalIds): unknown {
    const constraint = EXCLUSIONS.find((name) => isExclusionViolation(error, name));
    if (constraint === undefined) return error;
    return refusal(ids, 'MAKEUP_REFUSED', 'overlap', { cause: 'overlap', constraint });
  }

  /** 003:T130: the occurrence the input names, if it is a free one of `occurrences`. */
  function chosenOf(
    input: MakeupTimeBookingInput['occurrence'],
    free: readonly MakeupOccurrence[],
  ): MakeupOccurrence | undefined {
    if (input === 'nearest_at_deadline') return free[0];
    return free.find(
      ({ makeupTimeId, localDate }) =>
        makeupTimeId === input.makeupTimeId && localDate === input.localDate,
    );
  }

  const bookOnTime = async (
    tx: Transaction,
    { remedyId, occurrence, operation }: MakeupTimeBookingInput,
  ): Promise<MakeupTimeBooked> => {
    if (occurrences === undefined) {
      throw new Error('sessions: a make-up time booking built without its occurrences');
    }
    const atDeadline = occurrence === 'nearest_at_deadline';
    const seen = await store.remedyToBook(tx, remedyId);
    if (seen === null) throw refusal({ remedyId, operation }, 'NOT_FOUND', 'not_found');
    const { sessionId, enrollmentId, studentUserId, teacherUserId } = seen;
    const ids = { remedyId, sessionId, enrollmentId, operation };
    const parties = [studentUserId, teacherUserId].sort();
    await store.lockAccounts(tx, parties);
    await store.lockTeacherSlots(tx, teacherUserId);
    const terms = await enrollments.enrollmentFor(tx, enrollmentId);
    // A session's enrollment is never deleted (T148 soft-deletes; its terms stay readable).
    if (terms === null) throw new Error("sessions: a remedy's enrollment is not there to read");
    await store.lockSlots(tx, [...new Set(weeklySlotIdsOf(terms))].sort());
    // Read under the key, which every make-up time's write takes first: the set cannot change.
    const kept = await store.keptMakeupTimesOf(tx, teacherUserId);
    await store.lockMakeupTimes(tx, kept.map(({ id }) => id).sort());
    await enrollments.lockEnrollments(tx, [enrollmentId]);
    await store.lockSessions(tx, [sessionId]);
    await store.lockRemedies(tx, [remedyId]);

    const remedy = await store.remedyToBook(tx, remedyId);
    const open = remedy?.status === 'proposed' && remedy.placement === 'makeup_times';
    if (!open || remedy === null) {
      if (atDeadline) return { outcome: 'not_due' };
      throw refusal(ids, 'REMEDY_NOT_OPEN', 'not_open');
    }
    // Q-s2-1 (a): a disputed session's remedy waits for the ruling, read under the session's lock.
    const waits = waitsForOutcome(remedy.sessionStatus);
    if (waits !== null) {
      if (atDeadline) return { outcome: 'not_due' };
      throw refusal(ids, 'REMEDY_NOT_OPEN', waits);
    }
    const at = await clock(tx);
    const reading = await occurrences.readingOf(
      tx,
      {
        sessionId,
        enrollmentId,
        studentUserId,
        teacherUserId,
        lengthMinutes: terms.durationMinutes,
      },
      at,
    );
    const nearest = nearestFree(reading);
    const free = reading.occurrences.filter(({ state }) => state === 'free');
    const chosen = chosenOf(occurrence, free);
    if (chosen === undefined) {
      if (atDeadline && nearest === undefined) {
        return {
          outcome: 'none_free',
          postponedAssessment: reading.postponedAssessment,
          endPlacementOff: reading.endPlacementOff === true,
        };
      }
      throw refusal(ids, 'SLOT_NOT_OFFERED', 'not_offered');
    }
    const sequenceNumber = (await store.lastSequenceOf(tx, enrollmentId)) + 1;
    let makeupSessionId: string;
    try {
      makeupSessionId = await store.insertMakeup(tx, {
        enrollmentId,
        teacherUserId,
        studentUserId,
        sequenceNumber,
        makeupForSessionId: sessionId,
        scheduledDateLocal: dateColumnOf(chosen.localDate),
        scheduledStartTimeLocal: timeColumnOf(chosen.startTimeLocal),
        timezone: chosen.timezone,
        scheduledStartAt: chosen.startsAt,
        scheduledEndAt: chosen.endsAt,
        makeupTimeId: chosen.makeupTimeId,
        programmeMonth: remedy.programmeMonth,
      });
    } catch (error: unknown) {
      throw overlapRefusal(error, ids);
    }
    // Read under the remedy's lock as `proposed`, so the conditional update matches.
    if (!(await store.markBooked(tx, remedyId, ['proposed'], at))) {
      throw new Error('sessions: a locked remedy left its state before its booking');
    }
    await store.recordEvents(tx, [
      { enrollmentId, sessionId, kind: 'makeup_booked', occurredAt: at },
    ]);
    await tell(notices, tx, parties, 'makeup_booked', { sessionId: makeupSessionId, enrollmentId });
    return {
      outcome: 'booked',
      booked: {
        remedyId,
        sessionId,
        enrollmentId,
        makeupSessionId,
        startsAt: chosen.startsAt,
        endsAt: chosen.endsAt,
      },
    };
  };

  const run = <T>(
    { remedyId, operation }: Pick<MakeupBookingInput, 'remedyId' | 'operation'>,
    work: (tx: Transaction) => Promise<T>,
    live?: LivePublisher,
  ): Promise<T> =>
    onceCommitted(
      log,
      (bound) =>
        runRetryingDeadlockOnce(
          transactions,
          (tx) => bound(tx, () => work(tx)),
          () =>
            markRefusalLogged(
              new DomainError('MAKEUP_REFUSED', undefined, {
                cause: new MakeupRefusedCause({ cause: 'deadlock' }),
              }),
            ),
          { log, operation, ids: { remedyId } },
        ),
      live,
    );

  return {
    bookOn,
    run,
    book: (input) => run(input, (tx) => bookOn(tx, input)),
    bookOnTime,
  };
}

/** 004:T090: an accepted move's make-up, its occurrence read free under the acceptance's locks. */
export interface MoveBookingInput {
  readonly sessionId: string;
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly occurrence: MakeupOccurrence;
  /** The database's clock, read under the locks. */
  readonly at: Date;
  /** The remedy's windows, as an offer snapshots them (`remedy-offer.service.ts`). */
  readonly windows: Pick<
    OfferedRow,
    'choiceClosesAt' | 'snapshotAnswerWindowHours' | 'snapshotFirstSessionLeadHours'
  >;
}

/** 004:T090: what an accepted move's booking writes, each on the acceptance's transaction. */
export interface MoveBookingStore {
  insertRemedy(tx: Transaction, sessionId: string, row: OfferedRow): Promise<string>;
  remedyToBook(tx: Transaction, remedyId: string): Promise<RemedyToBook | null>;
  lastSequenceOf(tx: Transaction, enrollmentId: string): Promise<number>;
  insertMakeup(tx: Transaction, row: NewMakeupRow): Promise<string>;
  markBooked(
    tx: Transaction,
    remedyId: string,
    from: readonly RemedyStatus[],
    at: Date,
  ): Promise<boolean>;
  recordEvents(tx: Transaction, events: readonly SessionEventRecord[]): Promise<void>;
}

export const moveBookingStore: MoveBookingStore = {
  insertRemedy,
  remedyToBook,
  lastSequenceOf,
  insertMakeup,
  markBooked,
  recordEvents: recordSessionEvents,
};

/**
 * 004:T090: books an accepted move's make-up (this file's head, AN ACCEPTED MOVE) on the caller's
 * transaction and locks; the database's exclusion answers `MAKEUP_REFUSED`, unlogged (the caller's).
 */
export async function bookMoveOn(
  tx: Transaction,
  input: MoveBookingInput,
  store: MoveBookingStore = moveBookingStore,
): Promise<MakeupBooked> {
  const { sessionId, enrollmentId, studentUserId, teacherUserId, occurrence, at } = input;
  const remedyId = await store.insertRemedy(tx, sessionId, {
    status: 'proposed',
    proposedDate: null,
    offeredAt: at,
    ...input.windows,
    placement: 'makeup_times',
    fallbackReason: null,
  });
  const remedy = await store.remedyToBook(tx, remedyId);
  if (remedy === null) throw new Error("sessions: a move's remedy vanished in its own transaction");
  const sequenceNumber = (await store.lastSequenceOf(tx, enrollmentId)) + 1;
  let makeupSessionId: string;
  try {
    makeupSessionId = await store.insertMakeup(tx, {
      enrollmentId,
      teacherUserId,
      studentUserId,
      sequenceNumber,
      makeupForSessionId: sessionId,
      scheduledDateLocal: dateColumnOf(occurrence.localDate),
      scheduledStartTimeLocal: timeColumnOf(occurrence.startTimeLocal),
      timezone: occurrence.timezone,
      scheduledStartAt: occurrence.startsAt,
      scheduledEndAt: occurrence.endsAt,
      makeupTimeId: occurrence.makeupTimeId,
      // A moved recitation session keeps its month, as every make-up (003:T130, Q-12 (a)).
      programmeMonth: remedy.programmeMonth,
    });
  } catch (error: unknown) {
    const constraint = EXCLUSIONS.find((name) => isExclusionViolation(error, name));
    if (constraint === undefined) throw error;
    throw new DomainError('MAKEUP_REFUSED', undefined, {
      cause: new MakeupRefusedCause({ cause: 'overlap', constraint }),
    });
  }
  if (!(await store.markBooked(tx, remedyId, ['proposed'], at))) {
    throw new Error("sessions: a move's remedy left its state before its booking");
  }
  await store.recordEvents(tx, [
    { enrollmentId, sessionId, kind: 'makeup_booked', occurredAt: at },
  ]);
  return {
    remedyId,
    sessionId,
    enrollmentId,
    makeupSessionId,
    startsAt: occurrence.startsAt,
    endsAt: occurrence.endsAt,
  };
}
