// 003:T130 of specs/003-booking (SRS DEC-111, FR-MAKEUP-3 and FR-POSTPONE-2 as amended; B-MK's
// conflict check §1.2 decisions 2, 4 and 5, §2.3 and §2.6; the owner's Q-2, Q-3, Q-5 and Q-6 (a) of
// 2026-11-29): the occurrences of a teacher's make-up-only times a remedy may be placed on, the one
// reading the offer (`offerLocked`), the student's options, the booking at once, the sweep's check
// and the choice window's deadline all decide on.
//
// WHICH OCCURRENCES (Q-2, Q-3, Q-6 (a)). Every occurrence of the teacher's kept make-up times whose
// length is at least the session's (the make-up takes the session's length, starting at the time's
// start; one make-up per occurrence), each resolved on its own local date in its time's own zone by
// `packages/time` (R-TIME-2), starting from the later of now + `first_session_lead_hours` (24, read
// live at every read: Q-3 (a)) and, for a postponed session, the end of its postponement's week (the
// request + 7 days, as 003:T112's `weeksAfter` counts it), to that + `makeup_time_horizon_days` (14), nearest
// first. An occurrence inside the lead or the postponement's week is hidden: not answered at all (the
// hidden-times rule of 2026-11-05; FR-POSTPONE-2).
//
// EACH ONE'S STATE (decision 4). `busy`: the student's own time is held there, by a session (with
// this teacher or, `withOtherTeacher`, another), an open hold, another active programme's weekly time
// or a remedy's reserved time (T027); a hold, a programme's time or a reservation of the student that
// meets this teacher's make-up time is always another teacher's, since a teacher's weekly slots never
// overlap his make-up times (003:T129's `SLOT_OVERLAP`, both ways). Else `taken`: one of the teacher's
// sessions holds it (another make-up on the same occurrence, or any session the teacher's overlap
// rule would refuse). Else `free`. The student alone reads `busy` and `withOtherTeacher`: no teacher-
// reachable output carries them (FR-MAKEUP-3 as amended: «The Teacher never sees the Student's other
// bookings»).
//
// THE PLACEMENT (decision 5, FR-MAKEUP-3 as amended). With at least `makeup_times_minimum` (2) kept
// times and one `free` occurrence, the remedy is placed on the make-up times; with fewer, the
// fallback is `too_few_times`; with none free, `no_free_occurrence`.
//
// No lock, no write: the caller holds the teacher's account and `lockKey('teacher-slots', …)`, which
// every make-up time's write takes first (kernel.md, the make-up time's row), so the kept times read
// here cannot change before the caller's decision; the database's exclusions refuse what a write of
// another party's session meanwhile would make overlap (`MAKEUP_REFUSED`). Bounded: the teacher's
// kept times fit in one week, and every read covers the horizon only.
//
// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-755; the conflict check's §2.4). A postponed
// assessment (the session's postponement on an enrollment whose programme awaits its offer, so its
// sessions are session 1 and its make-ups) is offered from now + the lead to the request +
// `assessment_reschedule_days` (7, read live), the «after the week» floor lifted: the new time lies
// within 7 days of the request. The programme's state is booking's, read through `enrollmentFor`.
//
// PR #165 r1, Saif's Major 2 (the owner's Q-s3 (b); SRS DEC-118's note, FR-755's note). Whether the
// session is such a postponed assessment is decided here once (`postponedAssessment`, the pair the
// window reads) and carried on the reading. Its new time comes from the make-up times only: the offer,
// the sweep's check and the choice window's end never fall back to the weekly time for it
// (`remedy-offer.service.ts`, `remedy.service.ts`). `makeup_times_minimum` does not apply to it (Q2,
// the owner's «س١ أ» of 2026-12-02): one kept make-up time free inside the window is offered.
//
// 004:T090 of specs/004-sessions (SRS DEC-132; FR-456 and FR-515 as amended): A MOVE REQUEST'S HELD
// TIME. A pending move request holds its new time until its answer or lapse (`move-request-deadline.ts`):
// to every other reading it is the teacher's (`taken`) and, on the student's own side, the student's
// (`busy`, `withOtherTeacher` when the request is with another teacher), read with the sessions
// (`heldMoveTimesAmong`, under the same locks: every request and every booking takes the teacher's
// `users` row first). A lapsed one, or one on a session no longer scheduled, holds nothing. The move
// request reads its own times through `readingIn`: the window it names (`move-request.ts`), its own
// request's held time left out.
//
// 002:T247 (batch DC-B; SRS DEC-118 as amended): THE NEW TIME A CLAIM HOLDS. A «did not happen» claim
// still waiting for its answer holds the new time it asks for exactly as a pending move request holds
// its own, to every reading of this file, until its close (`not-held-deadline.ts`), read from the
// programme through booking's `heldRedoTimesAmong`. A programme no longer awaiting its offer, an
// enrollment no longer confirmed or a session no longer claimed holds nothing. The agreement writes
// its answer before it reads its own time, so its own hold is already gone.
//
// 004:T091 of specs/004-sessions (SRS DEC-111's fallback behind its switch; the owner's R6, R7 (a)):
// THE PLACEMENT AT THE PACKAGE'S END is `makeup_end_placement_enabled`, a top switch, off by default.
// On, today's rules above. Off, the remedy is never placed on the proposal: with no free occurrence
// within the horizon the reading adds the nearest free one past it, alone, read over
// `makeup_past_horizon_days` (14; the owner's B4 (a)) after it (`endPlacementOff` marks the reading; the switch is read only where the two differ: fewer
// kept times than the minimum, or none free within the horizon); the placement is the make-up times once one is
// free, whatever the minimum, and none at all with none free (`placement: 'none'`: nothing written,
// the sweep tries again). A postponed assessment keeps its own window, never read past.
import { makeupTimeHorizonDays, makeupTimesMinimum } from '@ijazah/contracts';
import {
  addDays,
  addHours,
  addSeconds,
  addWeeks,
  calendarDateOf,
  dateColumnOf,
  type DayOfWeek,
  type LocalDate,
  localDateIn,
  type LocalTime,
  type Occurrence,
  resolveLocalDateTime,
  resolveOccurrences,
  unixSeconds,
} from '@ijazah/time';
import { z } from 'zod';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { programmeEnabled } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { keptMakeupTimesOf, type MakeupTimeRow } from '../catalog/index.js';
import { claimedTimesOf } from './assessment-not-held.repository.js';
import { type HeldMoveTime, heldMoveTimesAmong } from './cancellation.repository.js';
import type { EnrollmentSide, ProgrammeState } from './enrollment-side.port.js';
import {
  type PartiedSessionTime,
  partiedSessionsBetween,
  postponedAtOf,
} from './makeup-options.repository.js';
import { moveRequestLapsesAt } from './move-request-deadline.js';
import { MOVE_REQUEST_NOTICE_SETTING, moveRequestHours } from './move-request.js';
import { answerClosesAtOf, readAnswerHours, redoStartsAt } from './not-held-deadline.js';
import {
  type ReservationReads,
  type ReservedTime,
  reservedTimesOf,
} from './reservations.service.js';

/** The hours before a first session, and before a make-up: L (SRS §3.14, FR-368; Q-3 (a)). */
export const MAKEUP_LEAD_SETTING = 'first_session_lead_hours';
/** The fewest kept make-up times a remedy is placed on (SRS §3.14, DEC-111). */
export const MAKEUP_TIMES_MINIMUM_SETTING = 'makeup_times_minimum';
/** The days of occurrences shown from the lead on (SRS §3.14, DEC-111). */
export const MAKEUP_TIME_HORIZON_SETTING = 'makeup_time_horizon_days';
/** 006:T029: the days from a postponed assessment's request its new time lies within (SRS §3.14, 7). */
export const ASSESSMENT_RESCHEDULE_SETTING = 'assessment_reschedule_days';
/** 004:T091: the placement at the package's end turned on (a top switch, off by default). */
export const MAKEUP_END_PLACEMENT_SETTING = 'makeup_end_placement_enabled';

/** 004:T091 (B4 (a)): the days read past the horizon while the end placement is off. */
export const MAKEUP_PAST_HORIZON_SETTING = 'makeup_past_horizon_days';

/** 004:T091: whether `makeup_end_placement_enabled` is 1. */
export async function endPlacementOn(settings: SettingsReader): Promise<boolean> {
  return (await settings.read(MAKEUP_END_PLACEMENT_SETTING, programmeEnabled)) === 1;
}

/** The reschedule days' read-site schema: whole days, at least 1 (the registry bounds them, 1 to 28). */
const rescheduleDays = z.int().positive();

/** The weeks one postponement covers (003:T112, FR-POSTPONE-1). */
const POSTPONEMENT_WEEKS = 1;

const wholeHours = z.int().nonnegative();

/** The session a make-up is for, with its parties and the make-up's length. */
export interface MakeupSubject {
  readonly sessionId: string;
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  /** The make-up's length: the enrollment's session length (FR-424). */
  readonly lengthMinutes: number;
}

/** What an occurrence is to the student (this file's head). */
export type OccurrenceState = 'free' | 'taken' | 'busy';

/** One occurrence of a make-up time, resolved in the time's zone. */
export interface MakeupOccurrence {
  readonly makeupTimeId: string;
  readonly localDate: LocalDate;
  /** `HH:MM:SS`, the time's start, as its column holds it. */
  readonly startTimeLocal: LocalTime;
  readonly timezone: string;
  readonly startsAt: Date;
  /** The make-up's end: its start + the session's length. */
  readonly endsAt: Date;
  /** The make-up time's own length. */
  readonly durationMinutes: number;
  readonly state: OccurrenceState;
  /** On a `busy` occurrence only. */
  readonly withOtherTeacher?: boolean;
}

/** Why a remedy falls back to the proposal (ERD `remedy_fallback_reason`). */
export type FallbackReason = 'no_free_occurrence' | 'too_few_times';

/**
 * 004:T091 (R3; the owner's B2 (a) of 2026-12-14): every reason a remedy's row may carry: a
 * proposal's fallback, or a Teacher-No-Show's with no free make-up time at all, recorded against
 * the teacher on its make-up times row.
 */
export type RemedyFallbackReason = FallbackReason | 'teacher_absent_none_free';

/** The teacher's make-up times as a remedy reads them at one instant. */
export interface MakeupReading {
  /** The teacher's kept make-up times, any length. */
  readonly kept: number;
  readonly minimum: number;
  /** The occurrences shown, nearest first, then by time id. */
  readonly occurrences: readonly MakeupOccurrence[];
  /** PR #165 r1 Major 2: the session is a postponed assessment (`postponedAssessment`). */
  readonly postponedAssessment: boolean;
  /**
   * 004:T091: present when `makeup_end_placement_enabled` was off at the reading: no proposal, and
   * the nearest free occurrence past the horizon read when none was free within it.
   */
  readonly endPlacementOff?: true;
}

/** Where a reading places the remedy (this file's head, THE PLACEMENT). */
export type MakeupPlacement =
  | { readonly placement: 'makeup_times' }
  | { readonly placement: 'proposal'; readonly fallbackReason: FallbackReason }
  /** 004:T091: the end placement off and no free occurrence at all: nothing is placed. */
  | { readonly placement: 'none' };

/** What the reading reads; faked in a spec. */
export interface MakeupOptionsStore {
  /** Catalog's entry: the teacher's kept make-up times. */
  keptMakeupTimesOf(tx: Transaction, teacherUserId: string): Promise<readonly MakeupTimeRow[]>;
  partiedSessionsBetween(
    tx: Transaction,
    parties: { readonly studentUserId: string; readonly teacherUserId: string },
    window: { readonly from: Date; readonly to: Date },
  ): Promise<readonly PartiedSessionTime[]>;
  /** T027's reserved times of the people over the window (no lock). */
  reservedTimesOf(
    tx: Transaction,
    userIds: readonly string[],
    window: { readonly from: Date; readonly to: Date },
    reads: ReservationReads,
  ): Promise<readonly ReservedTime[]>;
  /** When the postponement that moved the session was requested; null for none. */
  postponedAtOf(tx: Transaction, sessionId: string): Promise<Date | null>;
  /**
   * 004:T090: the times pending move requests of either party hold near the window, `exceptRequestId`'s
   * left out; a store with none (a spec's) reads no held time.
   */
  heldMoveTimesAmong?(
    tx: Transaction,
    parties: { readonly studentUserId: string; readonly teacherUserId: string },
    window: { readonly from: Date; readonly to: Date },
    exceptRequestId?: string,
  ): Promise<readonly HeldMoveTime[]>;
  /** 002:T247: the claimed sessions' times (`claimedTimesOf`); a store with none reads no claim's. */
  claimedTimesOf?(
    tx: Transaction,
    sessionIds: readonly string[],
  ): Promise<ReadonlyMap<string, { readonly startsAt: Date; readonly endsAt: Date }>>;
}

export const makeupOptionsStore: MakeupOptionsStore = {
  keptMakeupTimesOf,
  partiedSessionsBetween,
  reservedTimesOf: (tx, userIds, window, reads) => reservedTimesOf(tx, userIds, window, reads),
  postponedAtOf,
  heldMoveTimesAmong,
  claimedTimesOf,
};

export interface MakeupOccurrences {
  /** The reading at `now`, the database's clock under the caller's locks. */
  readingOf(tx: Transaction, subject: MakeupSubject, now: Date): Promise<MakeupReading>;
}

/** 004:T090: the occurrences a move request reads, in its own window. */
export interface MoveOccurrences {
  /**
   * The occurrences starting in `window` at `now` (the database's clock under the caller's locks),
   * the held time of `exceptRequestId` (the request deciding) left out.
   */
  readingIn(
    tx: Transaction,
    subject: MakeupSubject,
    window: { readonly from: Date; readonly to: Date },
    now: Date,
    exceptRequestId?: string,
  ): Promise<MakeupReading>;
}

/** A held time resolved to its instants (this file's head, A MOVE REQUEST'S HELD TIME). */
interface HeldInstant {
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly studentUserId: string;
  readonly teacherUserId: string;
}

/** The held times of `held` resolved by `packages/time` (R-TIME-2), those lapsed at `now` dropped. */
function heldInstantsOf(
  held: readonly HeldMoveTime[],
  noticeHours: number,
  now: Date,
): readonly HeldInstant[] {
  return held.flatMap((time) => {
    const { localDate, startTimeLocal, timezone } = time.requested;
    const startsAt = new Date(
      resolveLocalDateTime({ localDate, localTime: startTimeLocal, timezone }).startsAt,
    );
    if (
      moveRequestLapsesAt(time.sessionStartsAt, startsAt, noticeHours).getTime() <= now.getTime()
    ) {
      return [];
    }
    const seconds = unixSeconds(time.sessionEndsAt) - unixSeconds(time.sessionStartsAt);
    return [
      {
        startsAt,
        endsAt: new Date(addSeconds(startsAt, seconds)),
        studentUserId: time.studentUserId,
        teacherUserId: time.teacherUserId,
      },
    ];
  });
}

export interface MakeupOccurrencesDependencies {
  /** 002:T247: `heldRedoTimesAmong` absent in a spec's side alone, which then reads no claim's time. */
  readonly enrollments: Pick<EnrollmentSide, 'enrollmentFor' | 'heldTimesOf' | 'programmeTimesOf'> &
    Partial<Pick<EnrollmentSide, 'heldRedoTimesAmong'>>;
  readonly settings: SettingsReader;
  readonly store?: MakeupOptionsStore;
}

/**
 * PR #165 r1 Major 2 (006:T029; SRS DEC-118's note, the owner's Q-s3 (b)): whether a session is a
 * postponed assessment: moved by a postponement (`postponedAt`, its request) while its enrollment's
 * programme awaits its offer. Its new time comes from the make-up times only, within
 * `assessment_reschedule_days`. The one decision of it; the reading carries it to every caller. Pure.
 */
export function postponedAssessment(
  postponedAt: Date | null,
  programmeState: ProgrammeState | undefined,
): boolean {
  return postponedAt !== null && programmeState === 'awaiting_offer';
}

/**
 * 006:T029: the instants a postponed assessment's new time may start in, read at `now`: from `now` +
 * the lead to `countedFrom` + `assessment_reschedule_days`. 002:T247: the one rule the offer (counted
 * from the postponement), the claim's new time (from the claim) and the time named in the
 * postponement (from the booked start: review 3, L2-2) read. Pure.
 */
export function assessmentWindowOf(
  now: Date,
  countedFrom: Date,
  { leadHours, days }: { readonly leadHours: number; readonly days: number },
): { readonly from: Date; readonly to: Date } {
  return { from: new Date(addHours(now, leadHours)), to: new Date(addDays(countedFrom, days)) };
}

/**
 * Where `reading` places a remedy (this file's head, THE PLACEMENT). A postponed assessment's reading
 * (`reading.postponedAssessment`) skips the minimum (Q2, the owner's «س١ أ» of 2026-12-02), so it is
 * placed on the make-up times once one is free; with none free its callers write no proposal for it.
 */
export function placementOf(reading: MakeupReading): MakeupPlacement {
  if (reading.endPlacementOff === true && !reading.postponedAssessment) {
    return nearestFree(reading) === undefined
      ? { placement: 'none' }
      : { placement: 'makeup_times' };
  }
  if (!reading.postponedAssessment && reading.kept < reading.minimum) {
    return { placement: 'proposal', fallbackReason: 'too_few_times' };
  }
  if (!reading.occurrences.some(({ state }) => state === 'free')) {
    return { placement: 'proposal', fallbackReason: 'no_free_occurrence' };
  }
  return { placement: 'makeup_times' };
}

/** The nearest free occurrence of `reading`, if any. */
export function nearestFree(reading: MakeupReading): MakeupOccurrence | undefined {
  return reading.occurrences.find(({ state }) => state === 'free');
}

/** Whether `[startsAt, endsAt)` overlaps `other`; each range holds its start, not its end. */
function overlaps(
  time: { readonly startsAt: Date; readonly endsAt: Date },
  other: { readonly startsAt: Date; readonly endsAt: Date },
): boolean {
  return time.startsAt < other.endsAt && other.startsAt < time.endsAt;
}

/** The local date after `date`: a step on the wall calendar (R-TIME-2). */
function dateAfter(date: LocalDate): LocalDate {
  return calendarDateOf(new Date(addDays(dateColumnOf(date), 1)));
}

/** The time's occurrences starting in `[from, to)`, each resolved on its own date (R-TIME-2). */
function occurrencesIn(
  time: MakeupTimeRow,
  lengthMinutes: number,
  window: { readonly from: Date; readonly to: Date },
): readonly Occurrence[] {
  const weekly = {
    // `makeup_times.day_of_week` is 0 to 6 by its check (ERD §15 rule 85).
    dayOfWeek: time.dayOfWeek as DayOfWeek,
    startTimeLocal: time.startTimeLocal,
    durationMinutes: lengthMinutes,
    timezone: time.timezone,
  };
  const found: Occurrence[] = [];
  let from = localDateIn(window.from, time.timezone);
  for (;;) {
    const [occurrence] = resolveOccurrences(weekly, { fromLocalDate: from, count: 1 });
    if (occurrence === undefined) throw new Error('resolveOccurrences answered no occurrence');
    const startsAt = new Date(occurrence.startsAt);
    if (startsAt.getTime() >= window.to.getTime()) return found;
    if (startsAt.getTime() >= window.from.getTime()) found.push(occurrence);
    from = dateAfter(occurrence.requestedLocalDate);
  }
}

export function createMakeupOccurrences({
  enrollments,
  settings,
  store = makeupOptionsStore,
}: MakeupOccurrencesDependencies): MakeupOccurrences & MoveOccurrences {
  /**
   * The instants an occurrence may start in (this file's head, WHICH OCCURRENCES): from the later
   * of the lead and a postponement's week's end, for the horizon; a postponed assessment's from the
   * lead to its request + the reschedule days (006:T029).
   */
  async function windowOf(
    tx: Transaction,
    subject: MakeupSubject,
    now: Date,
  ): Promise<{
    readonly window: { readonly from: Date; readonly to: Date };
    readonly postponedAssessment: boolean;
  }> {
    const [leadHours, horizonDays, postponedAt] = await Promise.all([
      settings.read(MAKEUP_LEAD_SETTING, wholeHours),
      settings.read(MAKEUP_TIME_HORIZON_SETTING, makeupTimeHorizonDays),
      store.postponedAtOf(tx, subject.sessionId),
    ]);
    const lead = new Date(addHours(now, leadHours));
    const terms =
      postponedAt === null ? null : await enrollments.enrollmentFor(tx, subject.enrollmentId);
    if (postponedAt !== null && postponedAssessment(postponedAt, terms?.programme?.state)) {
      const days = await settings.read(ASSESSMENT_RESCHEDULE_SETTING, rescheduleDays);
      return {
        window: assessmentWindowOf(now, postponedAt, { leadHours, days }),
        postponedAssessment: true,
      };
    }
    const weekEnd =
      postponedAt === null ? lead : new Date(addWeeks(postponedAt, POSTPONEMENT_WEEKS));
    const from = weekEnd.getTime() > lead.getTime() ? weekEnd : lead;
    return {
      window: { from, to: new Date(addDays(from, horizonDays)) },
      postponedAssessment: false,
    };
  }

  /** 004:T090: the held times near `reach`, lapsed ones dropped; none for a store with none. */
  async function heldNear(
    tx: Transaction,
    subject: MakeupSubject,
    reach: { readonly from: Date; readonly to: Date },
    now: Date,
    exceptRequestId: string | undefined,
  ): Promise<readonly HeldInstant[]> {
    if (store.heldMoveTimesAmong === undefined) return [];
    const held = await store.heldMoveTimesAmong(tx, subject, reach, exceptRequestId);
    if (held.length === 0) return [];
    const notice = await settings.read(MOVE_REQUEST_NOTICE_SETTING, moveRequestHours);
    return heldInstantsOf(held, notice, now);
  }

  /** 002:T247: the times waiting claims hold near `reach`, lapsed ones and moved sessions' dropped. */
  async function redosNear(
    tx: Transaction,
    subject: MakeupSubject,
    reach: { readonly from: Date; readonly to: Date },
    now: Date,
  ): Promise<readonly HeldInstant[]> {
    if (enrollments.heldRedoTimesAmong === undefined || store.claimedTimesOf === undefined) {
      return [];
    }
    const held = await enrollments.heldRedoTimesAmong(tx, subject, reach);
    if (held.length === 0) return [];
    const [hours, claimed] = await Promise.all([
      readAnswerHours(settings),
      store.claimedTimesOf(
        tx,
        held.map(({ sessionId }) => sessionId),
      ),
    ]);
    return held.flatMap(({ sessionId, claimedAt, requested, studentUserId, teacherUserId }) => {
      const session = claimed.get(sessionId);
      const closesAt = answerClosesAtOf(claimedAt, requested, hours);
      if (session === undefined || closesAt.getTime() <= now.getTime()) return [];
      const startsAt = redoStartsAt(requested);
      const seconds = unixSeconds(session.endsAt) - unixSeconds(session.startsAt);
      return [
        {
          startsAt,
          endsAt: new Date(addSeconds(startsAt, seconds)),
          studentUserId,
          teacherUserId,
        },
      ];
    });
  }

  /** The occurrences starting in `window` and each one's state (this file's head). */
  async function readIn(
    tx: Transaction,
    subject: MakeupSubject,
    window: { readonly from: Date; readonly to: Date },
    now: Date,
    assessment: boolean,
    exceptRequestId: string | undefined,
  ): Promise<MakeupReading> {
    const [kept, minimum] = await Promise.all([
      store.keptMakeupTimesOf(tx, subject.teacherUserId),
      settings.read(MAKEUP_TIMES_MINIMUM_SETTING, makeupTimesMinimum),
    ]);
    const candidates = kept
      .filter(({ durationMinutes }) => durationMinutes >= subject.lengthMinutes)
      .flatMap((time) =>
        occurrencesIn(time, subject.lengthMinutes, window).map((occurrence) => ({
          time,
          occurrence,
          startsAt: new Date(occurrence.startsAt),
          endsAt: new Date(occurrence.endsAt),
        })),
      );
    if (candidates.length === 0) {
      return { kept: kept.length, minimum, occurrences: [], postponedAssessment: assessment };
    }

    const reach = {
      from: new Date(Math.min(...candidates.map(({ startsAt }) => startsAt.getTime()))),
      to: new Date(Math.max(...candidates.map(({ endsAt }) => endsAt.getTime()))),
    };
    const student = [subject.studentUserId];
    const [sessions, held, programme, reserved, requests, redos] = await Promise.all([
      store.partiedSessionsBetween(tx, subject, reach),
      enrollments.heldTimesOf(tx, student, reach),
      // The student's other active programmes' weekly times (006:T005, N-12).
      enrollments.programmeTimesOf(tx, student, reach, subject.enrollmentId),
      store.reservedTimesOf(tx, student, reach, enrollments),
      // 004:T090: the times pending move requests hold.
      heldNear(tx, subject, reach, now, exceptRequestId),
      // 002:T247: the new times waiting claims hold, treated as those.
      redosNear(tx, subject, reach, now),
    ]);
    const moves = [...requests, ...redos];
    const studentsTimes = [
      ...held,
      ...programme,
      ...reserved.filter(({ sessionId }) => sessionId !== subject.sessionId),
    ];
    const studentsMoves = moves.filter(
      ({ studentUserId }) => studentUserId === subject.studentUserId,
    );
    const teachersMoves = moves.filter(
      ({ teacherUserId, studentUserId }) =>
        teacherUserId === subject.teacherUserId && studentUserId !== subject.studentUserId,
    );

    const occurrences = candidates
      .map(({ time, occurrence, startsAt, endsAt }): MakeupOccurrence => {
        const at = { startsAt, endsAt };
        const base = {
          makeupTimeId: time.id,
          localDate: occurrence.requestedLocalDate,
          startTimeLocal: occurrence.requestedStartTimeLocal,
          timezone: time.timezone,
          startsAt,
          endsAt,
          durationMinutes: time.durationMinutes,
        };
        const own = sessions.find(
          (session) => session.studentUserId === subject.studentUserId && overlaps(at, session),
        );
        if (own !== undefined) {
          return {
            ...base,
            state: 'busy',
            withOtherTeacher: own.teacherUserId !== subject.teacherUserId,
          };
        }
        if (studentsTimes.some((other) => overlaps(at, other))) {
          return { ...base, state: 'busy', withOtherTeacher: true };
        }
        const ownMove = studentsMoves.find((move) => overlaps(at, move));
        if (ownMove !== undefined) {
          return {
            ...base,
            state: 'busy',
            withOtherTeacher: ownMove.teacherUserId !== subject.teacherUserId,
          };
        }
        const teachers =
          sessions.some(
            (session) => session.teacherUserId === subject.teacherUserId && overlaps(at, session),
          ) || teachersMoves.some((move) => overlaps(at, move));
        return { ...base, state: teachers ? 'taken' : 'free' };
      })
      .toSorted(
        (one, other) =>
          one.startsAt.getTime() - other.startsAt.getTime() ||
          (one.makeupTimeId < other.makeupTimeId ? -1 : 1),
      );
    return { kept: kept.length, minimum, occurrences, postponedAssessment: assessment };
  }

  return {
    readingOf: async (tx, subject, now) => {
      const { window, postponedAssessment: assessment } = await windowOf(tx, subject, now);
      const reading = await readIn(tx, subject, window, now, assessment, undefined);
      if (assessment) return reading;
      // Both settings place a remedy with the minimum kept and one free on the make-up times, read
      // as today: the switch is read only where they differ.
      const placedOnTimes = reading.kept >= reading.minimum && nearestFree(reading) !== undefined;
      if (placedOnTimes || (await endPlacementOn(settings))) return reading;
      // 004:T091: the end placement off (this file's head).
      const marked = { ...reading, endPlacementOff: true as const };
      if (nearestFree(reading) !== undefined) return marked;
      const pastDays = await settings.read(MAKEUP_PAST_HORIZON_SETTING, makeupTimeHorizonDays);
      const past = await readIn(
        tx,
        subject,
        { from: window.to, to: new Date(addDays(window.to, pastDays)) },
        now,
        false,
        undefined,
      );
      const nearest = nearestFree(past);
      return nearest === undefined
        ? marked
        : { ...marked, occurrences: [...reading.occurrences, nearest] };
    },
    readingIn: (tx, subject, window, now, exceptRequestId) =>
      readIn(tx, subject, window, now, false, exceptRequestId),
  };
}
