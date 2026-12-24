// 003:T112 (SRS §3.8.6, FR-POSTPONE-1 to FR-POSTPONE-5, DEC-86, DEC-90; the note under T112, the
// owner's Q-1 (a) to Q-3 (a) of 2026-11-19; contracts/kernel.md, «a postponement»): `sessions.postpone`.
//
// WHO (FR-POSTPONE-1, R-GENDER-2). Either party of a `confirmed` enrollment, without the other's
// consent. The caller names the enrollment; one who is not its party, and an enrollment that does
// not exist, answer the same `NOT_FOUND`, and so does a counterparty of the other gender by the
// server's records, read under the locks as the join reads it (R-GENDER-4). Either account not
// active answers `ACCOUNT_RESTRICTED`, with no details, as `sessions.join` does; an enrollment no
// longer `confirmed` `CONFLICT`, `details.cause` `enrollment_not_confirmed`.
//
// THE WEEK (Q-1 (a)). The enrollment's `scheduled` sessions, make-ups included, starting from the
// database's clock + `postponement_notice_hours` to the clock + 7 days, both ends included; one
// nearer than the notice stands under the ordinary attendance rules (FR-POSTPONE-3). A week is seven
// days of 24 hours from the instant (`weeksAfter`). None left: `CONFLICT` `no_session_in_week`. The
// choice window of each make-up, opened at the same instant, ends at or after the week's end, so no
// time inside the week is ever offered (the owner's hidden-times rule of 2026-11-05).
//
// THE INTERVAL (FR-POSTPONE-4, Q-3 (a)). Once per `postponement_interval_weeks` per party per
// enrollment, counted from that party's last request on it, read again under the `users` locks: a
// request before its end `CONFLICT` `interval_not_passed`; at its end admitted.
//
// THE LOCKS (kernel.md, «a postponement»: «cancellation accepted»'s row without the request). `users`
// (both parties, one call, id order), the teacher's `lockKey('teacher-slots')`, `enrollments`, then
// the week's `sessions` (one call, id order) and their `session_remedies`, and last the insert,
// whose foreign keys reference the enrollment and the requester, both held. The enrollment, both
// accounts, the clock and the interval are read under the `users` and `enrollments` locks; the
// week's sessions are read again under their own (T005's rule 1). The make-up each moved session is
// owed is offered on this transaction under these locks, by T028's `offerLocked`, the order an
// accepted cancellation holds.
//
// WHAT IS WRITTEN. One `session_postponements` row with the reason (rule 65; never changed after);
// each session of the week `postponed`, naming it (rule 66), which frees both parties' time (rule
// 19) and is never evaluated; one `session_events` row `postponed` per session at the clock read
// under the locks; each session's make-up offered (FR-POSTPONE-2). Keyed by the kernel's
// idempotency (`sessions.postpone`), so a retry with the same key answers the first outcome and
// writes nothing. 004:T111 (SRS DEC-194): an assessment's tells the other party with a push too,
// `session_time_changed` naming the session moved, on this transaction; its make-up is booked, so no
// push asks to choose it. The other party is told on the live channel, `session` for each session and
// `enrollment` once, inside the keyed effect, so a replay tells nothing (FR-POSTPONE-5).
//
// THE LOG (FR-POSTPONE-5; the owner's rule). Every refusal writes one info line with the enrollment,
// the caller, the code and the reason code; a postponement one line with its id, the enrollment, the
// caller and the sessions, after the commit, and each offer its own (`offeredLine`). Never the reason
// the person wrote.
//
// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-755; the conflict check's §2.4 and §2.6;
// kernel.md's row, the assessment's branch). A programme's assessment (the enrollment's programme
// awaiting its offer: its sessions are session 1 and its make-ups) is postponed once per party, the
// interval not applying: the party's instant on the programme (`student_postponed_at` /
// `teacher_postponed_at`, booking's columns through `assessments`, read under the programme's lock,
// which `lockEnrollments` takes before the enrollment's), a second by the same party `CONFLICT`
// `assessment_postponed_once`, nothing written. The notice, the reason and the week stand as above;
// the make-up's options are the assessment's (`makeup-options.ts`). Once the offer is sent the
// programme's sessions follow the interval like any other.
//
// 002:T247 (batch DC-A; SRS DEC-118 as amended 2026-12-19; the owner's round 2, 2 and his answers of
// 2026-12-19). THE NAMED TIME. The assessment's postponement names its new time (`makeupTimeId`,
// `localDate`), one free occurrence of the teacher's make-up times inside the assessment's window
// (`assessmentWindowOf`: from the clock read under the locks + the lead, `first_session_lead_hours`,
// to the booked start + `assessment_reschedule_days`) and after the booked start (review 3, L2-2: a
// party alone never moves it earlier; an earlier time is the move request's, with the other's yes),
// and the postponement and the make-up on that time are one request, judged and locked as an accepted
// move's booking is (`cancellation.service.ts`, `bookMoveOn`). THE LOCKS widen «a postponement»'s row
// to `bookOnTime`'s order: `users` (both, one call, id order), the teacher's `lockKey('teacher-slots')`, the
// enrollment's weekly `availability_slots` (one call, id order, read again under the key), the
// teacher's kept `makeup_times` (one call, id order, read under the key), then `programmes` and
// `enrollments` (`lockEnrollments`), the week's `sessions` and their `session_remedies`. Under them
// the named time is read again among the free occurrences (`readingIn`) before any write: not among
// them `SLOT_NOT_OFFERED`, nothing written. Then the postponement as above, and, in place of the
// offer, the remedy inserted `proposed` on the make-up times and booked at once with the make-up
// (`bookMoveOn`: one `makeup_booked` event, no `remedy_offered`); the database's exclusion rolls the
// whole request back, `MAKEUP_REFUSED`. Two requests on one occurrence meet on the teacher's `users`
// row, taken first: the second reads the first's make-up there, `taken`, and is refused. One field
// without the other `VALIDATION_FAILED` (`time_required`), before anything is read; a time on a
// postponement that is no assessment's `VALIDATION_FAILED` (`time_not_allowed`), and an assessment's
// that names none `VALIDATION_FAILED` (`time_required`; DEC-118 as amended, PR #181's follow-up F2).
// THE SHEET'S TIMES (`options`, `sessions.assessmentPostponeOptions`): the same free occurrences for
// the week's session, read with no lock at the database's clock, to either party, the free ones only
// (never a state: no teacher-reachable output carries the student's other times); none when the
// enrollment is no confirmed programme awaiting its offer or no session lies in the week. A stranger
// and the other gender `NOT_FOUND`, one info line of ids each.
import type {
  SessionsAssessmentPostponeOptionsInput,
  SessionsAssessmentPostponeOptionsOutput,
  SessionsPostponeInput,
  SessionsPostponeOutput,
} from '@ijazah/contracts';
import { addHours, addWeeks, type LocalDate } from '@ijazah/time';
import { z } from 'zod';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import {
  DomainError,
  type ErrorCode,
  type FieldIssue,
} from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { type LivePublisher, onList } from '../../platform/live/live-publisher.js';
import type { Logger } from '../../platform/logging/logger.js';
import { programmeEnabled } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { keptMakeupTimesOf, type MakeupTimeRow } from '../catalog/index.js';
import { sessionPartiesOf } from '../identity/index.js';
import type { AssessmentParty, AssessmentSide } from './assessment-not-held.port.js';
import { lockRemediesOf, lockSessions, lockTeacherSlots } from './cancellation.repository.js';
import { type EnrollmentSide, weeklySlotIdsOf } from './enrollment-side.port.js';
import { lockMakeupTimes, lockSlots } from './makeup-booking.repository.js';
import {
  bookMoveOn,
  type MakeupBooked,
  makeupRefusalOf,
  type MoveBookingStore,
  moveBookingStore,
} from './makeup-booking.service.js';
import { type MakeupNotices, tell } from './makeup-notices.js';
import {
  ASSESSMENT_RESCHEDULE_SETTING,
  assessmentWindowOf,
  MAKEUP_LEAD_SETTING,
  type MakeupOccurrence,
  type MoveOccurrences,
} from './makeup-options.js';
import {
  insertPostponement,
  lastPostponementAt,
  type PostponementWeek,
  postponeSessions,
  type WeekSession,
  weekSessionsOf,
} from './postponement.repository.js';
import { type Offered, offeredLine, type RemedyOffer, windowsAt } from './remedy-offer.service.js';
import { recordSessionEvents, type SessionEventRecord } from './session-events.repository.js';
import { lockSessionParties } from './sessions.repository.js';
import type { PartyStanding } from './sessions.service.js';

/** Hours before each session a postponement must be asked (FR-POSTPONE-3; SRS §3.14, 12). */
export const POSTPONEMENT_NOTICE_SETTING = 'postponement_notice_hours';
/** Weeks between a party's postponements of one enrollment (FR-POSTPONE-4; SRS §3.14, 4). */
export const POSTPONEMENT_INTERVAL_SETTING = 'postponement_interval_weeks';
/** 003:T138 (R3; SRS §3.14, DEC-132): the postponement without consent turned on, a top switch. */
export const POSTPONEMENT_ENABLED_SETTING = 'postponement_enabled';

/** 003:T138: whether `postponement_enabled` is 1; `platform.publicConfig` reads it too. */
export async function postponementOn(settings: SettingsReader): Promise<boolean> {
  return (await settings.read(POSTPONEMENT_ENABLED_SETTING, programmeEnabled)) === 1;
}

/** Both settings' read-site schema: a whole number, at least 1 (the registry's `positiveWhole`). */
const atLeastOne = z.int().positive();

/** The week a postponement covers is one week (FR-POSTPONE-1, «at most seven days»). */
const ONE_WEEK = 1;

/**
 * The instant `weeks` weeks of seven days of 24 hours after `at` (`packages/time`'s `addWeeks`,
 * R-TIME-1): an instant's week, so no clock change moves it.
 */
export function weeksAfter(at: Date, weeks: number): Date {
  return new Date(addWeeks(at, weeks));
}

/** The sessions a request at `at` covers (Q-1 (a)): from `at` + the notice to `at` + 7 days. */
export function postponementWeek(at: Date, noticeHours: number): PostponementWeek {
  return { from: new Date(addHours(at, noticeHours)), to: weeksAfter(at, ONE_WEEK) };
}

/** Whether a party whose last request was at `last` may ask again at `at` (FR-POSTPONE-4). */
export function intervalPassed(last: Date | null, at: Date, weeks: number): boolean {
  return last === null || at.getTime() >= weeksAfter(last, weeks).getTime();
}

/** What the postponement reads, locks and writes, each on the caller's transaction; faked in a spec. */
export interface PostponementStore {
  /** The live accounts of `userIds` from identity's records; a deleted one is absent. */
  partiesOf(
    tx: Transaction,
    userIds: readonly string[],
  ): Promise<ReadonlyMap<string, PartyStanding>>;
  /** Both accounts, `FOR UPDATE`, in one call. */
  lockAccounts(tx: Transaction, userIds: readonly string[]): Promise<void>;
  /** The teacher's `lockKey('teacher-slots')`. */
  lockTeacherSlots(tx: Transaction, teacherUserId: string): Promise<void>;
  lockSessions(tx: Transaction, ids: readonly string[]): Promise<void>;
  /** The session's remedy rows, `FOR UPDATE`. */
  lockRemediesOf(tx: Transaction, sessionId: string): Promise<void>;
  lastPostponementAt(tx: Transaction, enrollmentId: string, userId: string): Promise<Date | null>;
  weekSessionsOf(
    tx: Transaction,
    enrollmentId: string,
    week: PostponementWeek,
    among?: readonly string[],
  ): Promise<readonly WeekSession[]>;
  insertPostponement(
    tx: Transaction,
    row: {
      readonly enrollmentId: string;
      readonly requestedByUserId: string;
      readonly reason: string;
      /** The instant read under the locks (`at`), as the events' `occurred_at`. */
      readonly createdAt: Date;
    },
  ): Promise<string>;
  postponeSessions(
    tx: Transaction,
    ids: readonly string[],
    postponementId: string,
  ): Promise<number>;
  /** T004's writer of `session_events` rows. */
  recordEvents(tx: Transaction, events: readonly SessionEventRecord[]): Promise<void>;
}

/** The store over sessions' tables, the kernel's locks and identity's accounts (R-API-6). */
export const postponementStore: PostponementStore = {
  partiesOf: sessionPartiesOf,
  lockAccounts: lockSessionParties,
  lockTeacherSlots,
  lockSessions,
  lockRemediesOf,
  lastPostponementAt,
  weekSessionsOf,
  insertPostponement,
  postponeSessions,
  recordEvents: recordSessionEvents,
};

/**
 * 002:T247: what the named time locks before the enrollment, in `bookOnTime`'s order (this file's
 * head, THE NAMED TIME); faked in a spec.
 */
export interface PostponementPickStore {
  /** The enrollment's weekly slots, `FOR UPDATE`, one call, id order. */
  lockSlots(tx: Transaction, ids: readonly string[]): Promise<void>;
  /** Catalog's entry: the teacher's kept make-up times (no lock; read under the key). */
  keptMakeupTimesOf(tx: Transaction, teacherUserId: string): Promise<readonly MakeupTimeRow[]>;
  /** The make-up times' rows, `FOR UPDATE`, one call, id order. */
  lockMakeupTimes(tx: Transaction, ids: readonly string[]): Promise<void>;
}

export const postponementPickStore: PostponementPickStore = {
  lockSlots,
  keptMakeupTimesOf,
  lockMakeupTimes,
};

/** 002:T247: the reschedule days' and the lead's read-site schemas (the registry bounds them). */
const rescheduleDays = z.int().positive();
const wholeHours = z.int().nonnegative();

/** 002:T247: `HH:MM`, as the contracts carry a local start (`slotStartTimeLocal`). */
export const HOURS_AND_MINUTES = '00:00'.length;

/** The person asking, from the server-held session. */
export interface PostponementCaller {
  readonly userId: string;
}

/** `sessions.postpone`; `live` is the request's after-commit list (`ctx.live`). */
export interface Postponement {
  postpone(
    caller: PostponementCaller,
    input: SessionsPostponeInput,
    log: Logger,
    live: LivePublisher,
  ): Promise<SessionsPostponeOutput>;
  /** 002:T247: `sessions.assessmentPostponeOptions`, the times the sheet offers. */
  options(
    caller: PostponementCaller,
    input: SessionsAssessmentPostponeOptionsInput,
    log: Logger,
  ): Promise<SessionsAssessmentPostponeOptionsOutput>;
}

export interface PostponementDependencies {
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  readonly enrollments: Pick<EnrollmentSide, 'enrollmentFor' | 'lockEnrollments'>;
  readonly settings: SettingsReader;
  /** T028: the make-up each postponed session is owed, offered under the postponement's locks. */
  readonly offer: Pick<RemedyOffer, 'offerLocked'>;
  /**
   * 006:T029: booking's side of the programme's assessment columns (`assessment-not-held.port.ts`);
   * absent where a composition root has not bound it yet (lane s's Q-s1), every enrollment then
   * following the interval as before.
   */
  readonly assessments?: Pick<AssessmentSide, 'assessmentOf' | 'markPostponed'>;
  readonly store?: PostponementStore;
  /** The database's clock on a transaction (`clockTimestamp`). */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  /** 002:T247: the read's transaction (`sessions.assessmentPostponeOptions`). */
  readonly transactions?: Transactions;
  /**
   * 002:T247: the teacher's make-up occurrences in a window (`makeup-options.ts`' `readingIn`), the
   * sheet's times and the named time read again under the locks; required by both.
   */
  readonly occurrences?: MoveOccurrences;
  /** 002:T247: the slots' and the make-up times' locks the named time takes; faked in a spec. */
  readonly pickStore?: PostponementPickStore;
  /** 002:T247: the make-up booked on the named time (`bookMoveOn`'s writes); faked in a spec. */
  readonly moveBooking?: MoveBookingStore;
  /** 004:T111: the notifications' writer; absent, an assessment's postponement pushes nothing. */
  readonly notices?: MakeupNotices;
}

/** Why a postponement was refused, as its one log line names it. */
type RefusalReason =
  | 'not_a_party'
  | 'gender_differs'
  | 'party_not_active'
  | 'enrollment_not_confirmed'
  | 'interval_not_passed'
  | 'no_session_in_week'
  | 'assessment_postponed_once'
  | 'feature_off'
  // 002:T247: the named time.
  | 'time_required'
  | 'time_not_allowed'
  | 'not_offered'
  | 'makeup_refused';

/**
 * Logs the refusal with ids and its reason only, and answers the error to throw, marked «logged» so
 * `onError` writes no second line (PR #130's review, round 1, Minor 4).
 */
function refusal(
  log: Logger,
  ids: { readonly enrollmentId: string; readonly userId: string },
  errorCode: ErrorCode,
  reason: RefusalReason,
  details?: { readonly details?: readonly FieldIssue[] },
): DomainError {
  log.info({ ...ids, errorCode, reason }, 'A postponement was refused');
  return markRefusalLogged(new DomainError(errorCode, undefined, details));
}

/** `CONFLICT` with `details.cause` `cause` (`sessionsPostponeRefusalCause`). */
const conflict = (
  log: Logger,
  ids: { readonly enrollmentId: string; readonly userId: string },
  cause:
    | 'enrollment_not_confirmed'
    | 'interval_not_passed'
    | 'no_session_in_week'
    | 'assessment_postponed_once'
    | 'feature_off',
) => refusal(log, ids, 'CONFLICT', cause, { details: [{ path: 'cause', code: cause }] });

const SCOPE = 'sessions.postpone';

/** 002:T247: the time a request names, both fields or neither. */
interface NamedTime {
  readonly makeupTimeId: string;
  readonly localDate: LocalDate;
}

/** 002:T247: the named time, null for none, `partial` for one field without the other. */
function namedTimeOf(asked: {
  readonly makeupTimeId?: string | undefined;
  readonly localDate?: LocalDate | undefined;
}): NamedTime | 'partial' | null {
  const { makeupTimeId, localDate } = asked;
  if (makeupTimeId === undefined && localDate === undefined) return null;
  if (makeupTimeId === undefined || localDate === undefined) return 'partial';
  return { makeupTimeId, localDate };
}

/** 002:T247: an occurrence as the sheet reads it (`assessmentPostponeTime`). */
export const timeOf = (occurrence: MakeupOccurrence) => ({
  makeupTimeId: occurrence.makeupTimeId,
  localDate: occurrence.localDate,
  startTimeLocal: occurrence.startTimeLocal.slice(0, HOURS_AND_MINUTES),
  timezone: occurrence.timezone,
  startsAt: occurrence.startsAt.toISOString(),
  // A make-up time's length is one of the session lengths (catalog's check).
  durationMinutes:
    occurrence.durationMinutes as SessionsAssessmentPostponeOptionsOutput['times'][number]['durationMinutes'],
});

export function createPostponement({
  idempotency,
  enrollments,
  settings,
  offer,
  assessments,
  store = postponementStore,
  clock = clockTimestamp,
  transactions,
  occurrences,
  pickStore = postponementPickStore,
  moveBooking = moveBookingStore,
  notices,
}: PostponementDependencies): Postponement {
  function occurrencesOrFail(): MoveOccurrences {
    if (occurrences === undefined) {
      throw new Error('postponement: the named time read without its occurrences');
    }
    return occurrences;
  }

  /**
   * 002:T247: the free occurrences of the teacher's make-up times inside the assessment's window at
   * `at` (`assessmentWindowOf`, its days from `bookedStart`) and after `bookedStart`, where the
   * session `sessionId` stands (review 3, L2-2), whichever party postpones; on the caller's
   * transaction, under its locks when it holds them.
   */
  async function freeTimesOf(
    tx: Transaction,
    subject: {
      readonly sessionId: string;
      readonly enrollmentId: string;
      readonly studentUserId: string;
      readonly teacherUserId: string;
      readonly lengthMinutes: number;
    },
    bookedStart: Date,
    at: Date,
  ): Promise<readonly MakeupOccurrence[]> {
    const [leadHours, days] = await Promise.all([
      settings.read(MAKEUP_LEAD_SETTING, wholeHours),
      settings.read(ASSESSMENT_RESCHEDULE_SETTING, rescheduleDays),
    ]);
    const reading = await occurrencesOrFail().readingIn(
      tx,
      subject,
      assessmentWindowOf(at, bookedStart, { leadHours, days }),
      at,
    );
    return reading.occurrences.filter(
      ({ state, startsAt }) => state === 'free' && startsAt.getTime() > bookedStart.getTime(),
    );
  }

  return {
    postpone: async ({ userId }, { idempotencyKey, ...asked }, log, live) => {
      const [noticeHours, intervalWeeks] = await Promise.all([
        settings.read(POSTPONEMENT_NOTICE_SETTING, atLeastOne),
        settings.read(POSTPONEMENT_INTERVAL_SETTING, atLeastOne),
      ]);
      const ids = { enrollmentId: asked.enrollmentId, userId };
      // 002:T247: one field without the other, refused before anything is read.
      const named = namedTimeOf(asked);
      if (named === 'partial') {
        throw refusal(log, ids, 'VALIDATION_FAILED', 'time_required', {
          details: [{ path: 'makeupTimeId', code: 'required' }],
        });
      }
      /** Set by the effect alone, so a replay, which runs none, logs nothing. */
      const done: {
        value?: {
          readonly sessionIds: readonly string[];
          readonly offers: Offered[];
          readonly booked?: MakeupBooked;
        };
      } = {};

      const output = await idempotency.run(
        { scope: SCOPE, key: idempotencyKey, actorId: userId, input: asked },
        (tx) =>
          onList(tx, live, async () => {
            const seen = await enrollments.enrollmentFor(tx, asked.enrollmentId);
            if (seen === null || (seen.studentUserId !== userId && seen.teacherUserId !== userId)) {
              throw refusal(log, ids, 'NOT_FOUND', 'not_a_party');
            }
            const parties = [seen.studentUserId, seen.teacherUserId].sort();
            await store.lockAccounts(tx, parties);
            await store.lockTeacherSlots(tx, seen.teacherUserId);
            if (named !== null) {
              // 002:T247 (this file's head, THE NAMED TIME): `bookOnTime`'s order, the enrollment's
              // weekly slots (read again under the key, which every slot's write takes first), then the
              // teacher's kept make-up times, both before the enrollment.
              const slotted = await enrollments.enrollmentFor(tx, seen.id);
              if (slotted === null) throw new Error('postponement: a seen enrollment vanished');
              await pickStore.lockSlots(tx, [...new Set(weeklySlotIdsOf(slotted))].sort());
              const kept = await pickStore.keptMakeupTimesOf(tx, seen.teacherUserId);
              await pickStore.lockMakeupTimes(tx, kept.map(({ id }) => id).sort());
            }
            await enrollments.lockEnrollments(tx, [seen.id]);

            // Under the locks: the enrollment, both accounts, the clock and the interval.
            const terms = await enrollments.enrollmentFor(tx, seen.id);
            // An enrollment is never deleted; its parties never change (ERD `enrollments`).
            if (terms === null) throw new Error('postponement: a locked enrollment vanished');
            const standings = await store.partiesOf(tx, parties);
            const counterpartyId =
              terms.studentUserId === userId ? terms.teacherUserId : terms.studentUserId;
            const own = standings.get(userId);
            const counterparty = standings.get(counterpartyId);
            if (own === undefined) throw refusal(log, ids, 'NOT_FOUND', 'not_a_party');
            if (counterparty !== undefined && counterparty.gender !== own.gender) {
              throw refusal(log, ids, 'NOT_FOUND', 'gender_differs');
            }
            if (own.accountStatus !== 'active' || counterparty?.accountStatus !== 'active') {
              throw refusal(log, ids, 'ACCOUNT_RESTRICTED', 'party_not_active');
            }
            if (terms.status !== 'confirmed') throw conflict(log, ids, 'enrollment_not_confirmed');
            const at = await clock(tx);
            // 006:T029: the programme's assessment, read under the programme's lock.
            const assessment =
              assessments === undefined ? null : await assessments.assessmentOf(tx, terms.id);
            const party: AssessmentParty = terms.studentUserId === userId ? 'student' : 'teacher';
            const onAssessment = assessment?.state === 'awaiting_offer';
            // 003:T138: the switch, read under the locks, so a request racing a turn-off commits whole
            // or is refused with nothing written; the assessment's own postponement is not its.
            if (!onAssessment && !(await postponementOn(settings))) {
              throw conflict(log, ids, 'feature_off');
            }
            if (onAssessment) {
              const before =
                party === 'student' ? assessment.studentPostponedAt : assessment.teacherPostponedAt;
              if (before !== null) throw conflict(log, ids, 'assessment_postponed_once');
            } else {
              const last = await store.lastPostponementAt(tx, terms.id, userId);
              if (!intervalPassed(last, at, intervalWeeks)) {
                throw conflict(log, ids, 'interval_not_passed');
              }
            }
            // 002:T247: a time is the assessment's alone.
            if (named !== null && !onAssessment) {
              throw refusal(log, ids, 'VALIDATION_FAILED', 'time_not_allowed', {
                details: [{ path: 'makeupTimeId', code: 'not_allowed' }],
              });
            }
            // 002:T247 (F2): and the assessment is never postponed without one.
            if (named === null && onAssessment) {
              throw refusal(log, ids, 'VALIDATION_FAILED', 'time_required', {
                details: [{ path: 'makeupTimeId', code: 'required' }],
              });
            }

            // The week's sessions, locked, then read again under their locks.
            const week = postponementWeek(at, noticeHours);
            const candidates = await store.weekSessionsOf(tx, terms.id, week);
            const candidateIds = candidates.map(({ id }) => id);
            if (candidateIds.length > 0) {
              await store.lockSessions(tx, candidateIds);
              for (const id of candidateIds) await store.lockRemediesOf(tx, id);
            }
            const movedRows =
              candidateIds.length === 0
                ? []
                : await store.weekSessionsOf(tx, terms.id, week, candidateIds);
            const moved = movedRows.map(({ id }) => id);
            if (moved.length === 0) throw conflict(log, ids, 'no_session_in_week');

            // 002:T247: the named time read free under the locks, before anything is written. The
            // assessment's week holds one session (session 1 or its make-up, never two at once).
            let chosen: MakeupOccurrence | undefined;
            if (named !== null) {
              const [session] = movedRows;
              if (session === undefined || moved.length > 1) {
                throw new Error("postponement: an assessment's week holds other than one session");
              }
              const free = await freeTimesOf(
                tx,
                {
                  sessionId: session.id,
                  enrollmentId: terms.id,
                  studentUserId: terms.studentUserId,
                  teacherUserId: terms.teacherUserId,
                  lengthMinutes: terms.durationMinutes,
                },
                session.startsAt,
                at,
              );
              chosen = free.find(
                ({ makeupTimeId, localDate }) =>
                  makeupTimeId === named.makeupTimeId && localDate === named.localDate,
              );
              if (chosen === undefined) throw refusal(log, ids, 'SLOT_NOT_OFFERED', 'not_offered');
            }

            const postponementId = await store.insertPostponement(tx, {
              enrollmentId: terms.id,
              requestedByUserId: userId,
              reason: asked.reason,
              // PR #151's review, round 1, nit 1: the interval's «now», not the transaction's start.
              createdAt: at,
            });
            await store.postponeSessions(tx, moved, postponementId);
            if (onAssessment && !(await assessments?.markPostponed(tx, terms.id, party, at))) {
              throw new Error(
                'postponement: an assessment read unpostponed under its lock was not marked',
              );
            }
            await store.recordEvents(
              tx,
              moved.map((sessionId) => ({
                enrollmentId: terms.id,
                sessionId,
                kind: 'postponed' as const,
                occurredAt: at,
              })),
            );
            const offers: Offered[] = [];
            let booked: MakeupBooked | undefined;
            if (chosen !== undefined) {
              // 002:T247: the make-up booked on the named time, as an accepted move's (`bookMoveOn`):
              // the remedy never offered for a choice. The database's exclusion rolls the whole
              // request back.
              const [sessionId] = moved as [string];
              try {
                booked = await bookMoveOn(
                  tx,
                  {
                    sessionId,
                    enrollmentId: terms.id,
                    studentUserId: terms.studentUserId,
                    teacherUserId: terms.teacherUserId,
                    occurrence: chosen,
                    at,
                    windows: await windowsAt(settings, at),
                  },
                  moveBooking,
                );
              } catch (error: unknown) {
                if (makeupRefusalOf(error) === null) throw error;
                throw refusal(log, ids, 'MAKEUP_REFUSED', 'makeup_refused');
              }
            } else {
              for (const sessionId of moved) {
                const offered = await offer.offerLocked(tx, sessionId);
                if (offered !== null) offers.push(offered);
              }
            }
            const [changed] = moved;
            if (onAssessment && changed !== undefined) {
              await tell(notices, tx, [counterpartyId], 'session_time_changed', {
                sessionId: changed,
                enrollmentId: terms.id,
              });
            }
            // FR-POSTPONE-5: inside the keyed effect, so a replay tells nothing.
            for (const sessionId of moved) {
              live.afterCommit([counterpartyId], {
                type: 'session',
                sessionId,
                enrollmentId: terms.id,
              });
            }
            live.afterCommit([counterpartyId], { type: 'enrollment', enrollmentId: terms.id });
            done.value = {
              sessionIds: moved,
              offers,
              ...(booked === undefined ? {} : { booked }),
            };
            return {
              postponementId,
              sessionIds: moved,
              ...(booked === undefined
                ? {}
                : {
                    makeup: {
                      makeupSessionId: booked.makeupSessionId,
                      startsAt: booked.startsAt.toISOString(),
                    },
                  }),
            };
          }),
      );

      if (done.value !== undefined) {
        log.info(
          {
            postponementId: output.postponementId,
            ...ids,
            sessionIds: done.value.sessionIds,
            ...(done.value.booked === undefined
              ? {}
              : { makeupSessionId: done.value.booked.makeupSessionId }),
          },
          'Sessions were postponed',
        );
        for (const offered of done.value.offers) offeredLine(log, offered);
      }
      return output;
    },

    // 002:T247 (this file's head, THE SHEET'S TIMES): no lock, no write.
    options: async ({ userId }, { enrollmentId }, log) => {
      if (transactions === undefined) {
        throw new Error('postponement: the sheet read without its transactions');
      }
      return transactions.run(async (tx) => {
        const ids = { enrollmentId, userId };
        const terms = await enrollments.enrollmentFor(tx, enrollmentId);
        if (terms === null || (terms.studentUserId !== userId && terms.teacherUserId !== userId)) {
          throw refusal(log, ids, 'NOT_FOUND', 'not_a_party');
        }
        const counterpartyId =
          terms.studentUserId === userId ? terms.teacherUserId : terms.studentUserId;
        const standings = await store.partiesOf(tx, [terms.studentUserId, terms.teacherUserId]);
        const own = standings.get(userId);
        const counterparty = standings.get(counterpartyId);
        if (own === undefined) throw refusal(log, ids, 'NOT_FOUND', 'not_a_party');
        if (counterparty !== undefined && counterparty.gender !== own.gender) {
          throw refusal(log, ids, 'NOT_FOUND', 'gender_differs');
        }
        // Read once the caller is known a party, so a stranger's refusal reads no setting.
        const [noticeHours, windowDays] = await Promise.all([
          settings.read(POSTPONEMENT_NOTICE_SETTING, atLeastOne),
          settings.read(ASSESSMENT_RESCHEDULE_SETTING, rescheduleDays),
        ]);
        const numbers = { windowDays, noticeHours };
        const assessment =
          assessments === undefined ? null : await assessments.assessmentOf(tx, terms.id);
        if (terms.status !== 'confirmed' || assessment?.state !== 'awaiting_offer') {
          return { times: [], ...numbers };
        }
        const at = await clock(tx);
        const [session] = await store.weekSessionsOf(
          tx,
          terms.id,
          postponementWeek(at, noticeHours),
        );
        if (session === undefined) return { times: [], ...numbers };
        const free = await freeTimesOf(
          tx,
          {
            sessionId: session.id,
            enrollmentId: terms.id,
            studentUserId: terms.studentUserId,
            teacherUserId: terms.teacherUserId,
            lengthMinutes: terms.durationMinutes,
          },
          session.startsAt,
          at,
        );
        return { times: free.map(timeOf), ...numbers };
      });
    },
  };
}
