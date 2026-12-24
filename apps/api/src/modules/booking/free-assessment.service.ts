// 006:T026 of specs/006-programme (B-FA; SRS DEC-115; FR-738 to FR-745, FR-760; the conflict
// check's §2.2 and §2.6; the owner's Q-2 (c), Q-3 (a), Q-12 (a), Q-f1 (a) of 2026-12-01; kernel.md's
// `bookFree` row): the student's free assessment, `booking.assessment.bookFree` and `.freeStatus`.
//
// THE ALLOWANCE (`freeAllowanceOf`, one pure reading for both). In the order the conflict check
// lists them:
//   1. the track's open offer, its end date not passed, else `off` (`free_off`);
//   2. the student's counted free assessments in the offer (rule 89: naming it, not returned) under
//      `free_assessment_count_<track>`, else `used_up` (`free_used_up`);
//   3. the period, read from the offer row, never a setting (Q-2 (c)): `none` has none;
//      `same_day_for_all` runs from the offer's start, `days_from_signup` from the later of the
//      offer's start and the account's creation (Q-3 (a)), each for `period_days` days of 24 hours
//      (`packages/time`'s `addDays`); at or past its end, `period_ended` (`free_period_ended`);
//   4. with N = `free_assessment_every_days_<track>` above 0, the last counted booking's Cairo day
//      plus N, from its first instant (`packages/time`), else `wait` with that day (`free_wait_days`,
//      `details.nextDay`);
//   5. with a daily cap above 0, the track's free bookings made this Cairo day and not returned
//      under it, else `cap_today` (`free_cap_today`);
//   6. the track's fee above 0 (Q-12 (a)), else `assessment_fee_unset`.
// `available` answers the free assessments left and the instant the allowance lasts to: the
// period's end or the offer's end date, the earlier (FR-745). The offer's end cuts every period.
//
// THE BOOKING (`bookFree`, the student; keyed `run`, scope `booking.assessment.bookFree`), one
// transaction, in kernel.md's `bookFree` order: the hold's checks with no lock (Pay's `payTargetOf`:
// the student's own, open and unlinked hold, `NOT_FOUND`, `HOLD_EXPIRED`, `SUMMARY_CHANGED`; a hold of
// a package that is no programme NOT_FOUND); then `users` (both, one call, id order), the track's
// `lockKey('free-assessment', …)`, the slot (`availability_slots`), the open offer's row
// (`free_assessment_offers`); everything above read again under them at the database's clock; then
// Pay's `enrollOnHold` (the hold's row, `slot_holds`; the visibility, the student's standing and
// the package read again; the enrollment written, the hold linked), the free confirm
// (`confirmFreeEnrollment`: the hold converted, the enrollment confirmed, no order, no gateway call,
// no `enrollment_events(confirmed)` row), session 1 generated at the assessment's length (sessions'
// generation, handed in by `main.ts`), and the programme started `awaiting_offer`, `free`, on the
// offer, with the rates in force (FR-746: `teacher_share_percent`, `assessment_teacher_share_percent`
// and, on the ijazah track only, `ijazah_half_release_percent`). One info line of ids
// (`free_booked`). A refusal writes nothing and logs one line `{ studentUserId, track, offerId,
// cause }` (FR-760). A session the database refuses as an overlap answers `SLOT_TAKEN`, nothing kept.
// So two students at the last free place of the day wait on the track's key, and the second reads
// the first's booking; a student's double tap with one key answers the first's outcome, with two
// keys the second waits on the account and reads `free_used_up` at count 1; a turn-off and a booking
// wait on the same key, so the booking is either before it or `free_off`.
//
// THE STATUS (`freeStatus`, the student; a query, no lock, no write): `off` while no offer of the
// track is open or the fee is unset (owner 11/30: off, nothing shown), else the allowance above.
import type {
  BookFreeInput,
  BookFreeOutput,
  BookFreeRefusal,
  FreeStatusInput,
  FreeStatusOutput,
  PackageTrack,
} from '@ijazah/contracts';
import { teacherSharePercent } from '@ijazah/contracts';
import {
  addDays,
  endOfLocalDay,
  type LocalTime,
  localDateIn,
  startOfLocalDay,
  type TimeZoneId,
} from '@ijazah/time';
import { calendarDaysBefore } from '@ijazah/time/calendar';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import { isExclusionViolation } from '../../platform/db/db-errors.js';
import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import { drawRowId } from '../../platform/db/row-id.js';
import { lockKey, lockRows } from '../../platform/db/row-lock.js';
import { transactionsOver } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { Logger } from '../../platform/logging/logger.js';
import {
  assessmentTeacherSharePercent,
  ijazahHalfReleasePercent,
} from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { assessmentFeesOf, readSlot } from '../catalog/index.js';
import { accountCreatedAt } from '../identity/index.js';
import type { PayableCountries } from '../pricing/index.js';
import type { PayableProgrammeOrderOf } from './checkout-holds.service.js';
import { confirmFreeEnrollment } from './confirmation.service.js';
import { bookedOnTrackBetween, countedOf } from './free-assessment.repository.js';
import { type FreeOfferRow, openOfferOf } from './free-offers.repository.js';
import { FREE_ASSESSMENT_ZONE, freeNumbersOf } from './free-offers.service.js';
import { payByOf, readHoldTerms } from './holds.service.js';
import { newBookingsOn } from './new-bookings.js';
import { enrollOnHold, type PayStore, payStoreOver, payTargetOf, quotedOf } from './pay.service.js';
import { type ProgrammeRates, startProgramme } from './programmes.service.js';

/** §3.14's rates a free programme starts with (FR-746), payments' keys read by name here. */
const TEACHER_SHARE_SETTING = 'teacher_share_percent';
const ASSESSMENT_TEACHER_SHARE_SETTING = 'assessment_teacher_share_percent';
const IJAZAH_HALF_RELEASE_SETTING = 'ijazah_half_release_percent';

/** What the allowance is read from, at one instant. */
export interface FreeAllowanceFacts {
  readonly at: Date;
  /** The track's open offer, or null. */
  readonly offer: FreeOfferRow | null;
  readonly numbers: {
    readonly count: number;
    readonly everyDays: number;
    readonly dailyCap: number;
  };
  /** Whether the track's assessment is priced (its fee above 0, Q-12 (a)). */
  readonly assessmentPriced: boolean;
  /** The student's counted free assessments in the offer and when the last was booked. */
  readonly counted: { readonly count: number; readonly lastBookedAt: Date | null };
  /** The student's account's creation (Q-3 (a)); null for an account not there. */
  readonly accountCreatedAt: Date | null;
  /** The track's free bookings made this Cairo day and not returned. */
  readonly bookedToday: number;
}

/** Where the student's allowance stands (this file's head). */
export type FreeAllowance =
  | { readonly state: 'off' }
  | { readonly state: 'available'; readonly remaining: number; readonly until: Date | null }
  | { readonly state: 'wait'; readonly nextDay: string }
  | { readonly state: 'cap_today' }
  | { readonly state: 'used_up' }
  | { readonly state: 'period_ended' }
  | { readonly state: 'fee_unset' };

/** The period's end, from the offer row (Q-2 (c)); null for `none`. */
function periodEndOf(offer: FreeOfferRow, createdAt: Date | null): Date | null {
  if (offer.periodMode === 'none' || offer.periodDays === null) return null;
  const from =
    offer.periodMode === 'days_from_signup' &&
    createdAt !== null &&
    createdAt.getTime() > offer.startedAt.getTime()
      ? createdAt
      : offer.startedAt;
  return new Date(addDays(from, offer.periodDays));
}

function earlier(a: Date | null, b: Date | null): Date | null {
  if (a === null) return b;
  if (b === null) return a;
  return a.getTime() <= b.getTime() ? a : b;
}

/** The student's free allowance, in this file's head's order. */
export function freeAllowanceOf(facts: FreeAllowanceFacts): FreeAllowance {
  const { at, offer, numbers, counted } = facts;
  if (offer === null || (offer.endsAt !== null && offer.endsAt.getTime() <= at.getTime())) {
    return { state: 'off' };
  }
  if (counted.count >= numbers.count) return { state: 'used_up' };
  const periodEnd = periodEndOf(offer, facts.accountCreatedAt);
  if (periodEnd !== null && periodEnd.getTime() <= at.getTime()) return { state: 'period_ended' };
  if (numbers.everyDays > 0 && counted.lastBookedAt !== null) {
    const lastDay = localDateIn(counted.lastBookedAt, FREE_ASSESSMENT_ZONE);
    const nextDay = calendarDaysBefore(lastDay, -numbers.everyDays);
    if (at.getTime() < Date.parse(startOfLocalDay(nextDay, FREE_ASSESSMENT_ZONE))) {
      return { state: 'wait', nextDay };
    }
  }
  if (numbers.dailyCap > 0 && facts.bookedToday >= numbers.dailyCap) return { state: 'cap_today' };
  if (!facts.assessmentPriced) return { state: 'fee_unset' };
  return {
    state: 'available',
    remaining: numbers.count - counted.count,
    until: earlier(periodEnd, offer.endsAt),
  };
}

/** Each closed allowance's refusal (`bookFree`'s causes, FR-738 to FR-742). */
const REFUSAL_OF: Readonly<Record<Exclude<FreeAllowance['state'], 'available'>, BookFreeRefusal>> =
  {
    off: 'free_off',
    used_up: 'free_used_up',
    period_ended: 'free_period_ended',
    wait: 'free_wait_days',
    cap_today: 'free_cap_today',
    fee_unset: 'assessment_fee_unset',
  };

/** The status the booking sheet reads (FR-745): `fee_unset` shows nothing, as `off`. */
export function freeStatusOf(allowance: FreeAllowance): FreeStatusOutput {
  switch (allowance.state) {
    case 'available':
      return {
        state: 'available',
        remaining: allowance.remaining,
        until: allowance.until?.toISOString() ?? null,
      };
    case 'fee_unset':
      return { state: 'off' };
    default:
      return allowance;
  }
}

/** The track's Cairo day `at` falls on, as a window `[from, to)`. */
function cairoDayOf(at: Date): { readonly from: Date; readonly to: Date } {
  const day = localDateIn(at, FREE_ASSESSMENT_ZONE);
  return {
    from: new Date(startOfLocalDay(day, FREE_ASSESSMENT_ZONE)),
    to: new Date(endOfLocalDay(day, FREE_ASSESSMENT_ZONE)),
  };
}

/** The assessment session's schedule, as sessions' generation reads it (handed in by `main.ts`). */
export interface FreeAssessmentSchedule {
  readonly id: string;
  readonly teacherUserId: string;
  readonly studentUserId: string;
  readonly snapshotSessionCount: number;
  readonly snapshotDurationMinutes: number;
  readonly snapshotSlotTimezone: TimeZoneId;
  readonly slot: { readonly dayOfWeek: number; readonly startTimeLocal: LocalTime };
}

/**
 * Sessions' generation of the assessment's one session, numbered 1, from `confirmedAt` plus the lead
 * (`generateForEnrollment` with the assessment's plan), bound by `main.ts`: booking imports no
 * sessions.
 */
export type GenerateAssessment = (
  tx: Transaction,
  schedule: FreeAssessmentSchedule,
  confirmedAt: Date,
  leadHours: number,
) => Promise<unknown>;

/** The student the session names (R-GENDER-4). */
export interface FreeStudent {
  readonly userId: string;
  readonly gender: RequesterGender;
}

/** `booking.assessment.*`'s services. */
export interface FreeAssessmentServices {
  bookFree(student: FreeStudent, input: BookFreeInput): Promise<BookFreeOutput>;
  freeStatus(student: FreeStudent, input: FreeStatusInput): Promise<FreeStatusOutput>;
}

export interface FreeAssessmentDependencies {
  readonly database: Database;
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  readonly settings: SettingsReader;
  readonly log: Pick<Logger, 'info'>;
  /** Sessions' generation, bound by `main.ts`. */
  readonly generate: GenerateAssessment;
  /** Payments' read of a payable programme order (Pay's check, 006:T009), bound by `main.ts`. */
  readonly programmeOrders: PayableProgrammeOrderOf;
  /** 006:T056 (FR-805): the check of the hold's country, pricing's; none bound, no refusal. */
  readonly countries?: PayableCountries;
  /** 006:T060 (FR-808): pricing's quotes; none bound, nothing is priced in the hold's country. */
  readonly quotes?: PayStore['quotes'];
  /** The clock before the transaction; the system's unless a spec sets one. */
  readonly now?: () => Date;
}

/** The rates a free programme starts with: those in force at its start (FR-746). */
async function ratesInForce(
  settings: SettingsReader,
  track: PackageTrack,
): Promise<ProgrammeRates> {
  const [share, assessment, half] = await Promise.all([
    settings.read(TEACHER_SHARE_SETTING, teacherSharePercent),
    settings.read(ASSESSMENT_TEACHER_SHARE_SETTING, assessmentTeacherSharePercent),
    track === 'ijazah_track'
      ? settings.read(IJAZAH_HALF_RELEASE_SETTING, ijazahHalfReleasePercent)
      : Promise.resolve(null),
  ]);
  return {
    teacherSharePercent: share,
    assessmentTeacherPercent: assessment,
    halfReleasePercent: half,
  };
}

/** Whether the track's assessment is priced: its fees set (Q-12 (a)), read at each call. */
async function pricedOf(settings: SettingsReader, track: PackageTrack): Promise<boolean> {
  return (await assessmentFeesOf(settings, track)) !== null;
}

/** Whether `error` is one of the database's refusals of an overlapping session. */
function overlapRefused(error: unknown): boolean {
  return (
    isExclusionViolation(error, 'sessions_teacher_no_overlap') ||
    isExclusionViolation(error, 'sessions_student_no_overlap')
  );
}

function refused(cause: BookFreeRefusal, nextDay?: string): DomainError {
  return new DomainError('CONFLICT', undefined, {
    details: [
      { path: 'cause', code: cause },
      ...(nextDay === undefined ? [] : [{ path: 'nextDay', code: nextDay }]),
    ],
  });
}

/** The allowance's facts on `tx` at `at`, the offer read (and locked) by the caller. */
async function factsOn(
  tx: Transaction,
  student: string,
  offer: FreeOfferRow | null,
  at: Date,
  read: {
    readonly numbers: FreeAllowanceFacts['numbers'];
    readonly assessmentPriced: boolean;
    readonly track: PackageTrack;
  },
): Promise<FreeAllowanceFacts> {
  const [counted, createdAt, bookedToday] = await Promise.all([
    offer === null ? { count: 0, lastBookedAt: null } : countedOf(tx, offer.id, student),
    accountCreatedAt(tx, student),
    bookedOnTrackBetween(tx, read.track, cairoDayOf(at)),
  ]);
  return {
    at,
    offer,
    numbers: read.numbers,
    assessmentPriced: read.assessmentPriced,
    counted,
    accountCreatedAt: createdAt,
    bookedToday,
  };
}

/** The free assessment's services (this file's head). */
export function createFreeAssessmentServices({
  database,
  idempotency,
  settings,
  log,
  generate,
  programmeOrders,
  countries,
  quotes,
  now = () => new Date(),
}: FreeAssessmentDependencies): FreeAssessmentServices {
  const transactions = transactionsOver(database);
  const payStore = payStoreOver(programmeOrders, () => newBookingsOn(settings), quotes);

  const bookFreeOn = async (
    tx: Transaction,
    student: FreeStudent,
    input: Omit<BookFreeInput, 'idempotencyKey'>,
    read: {
      readonly numbers: FreeAllowanceFacts['numbers'];
      readonly assessmentPriced: boolean;
      readonly rates: ProgrammeRates;
      readonly terms: Awaited<ReturnType<typeof readHoldTerms>>;
      readonly enrollmentId: string;
    },
  ): Promise<BookFreeOutput> => {
    const quoted = quotedOf(input.quoted);
    const { track } = quoted;
    const before = await clockTimestamp(tx);
    const target = await payTargetOf(
      tx,
      { studentUserId: student.userId, holdId: input.holdId, at: before },
      quoted,
      payStore,
      countries,
    );
    if (target.kind !== 'assessment') throw new DomainError('NOT_FOUND');
    if (payByOf(target.hold.expiresAt, read.terms).getTime() <= before.getTime()) {
      throw new DomainError('HOLD_EXPIRED');
    }
    await lockRows(tx, 'users', [...new Set([student.userId, target.teacherUserId])].sort());
    await lockKey(tx, 'free-assessment', track);
    // 006:T039 (kernel.md): every time of the checkout's group in one call, in id order, as Pay's.
    const group = await payStore.groupHoldsOf(tx, target.hold.id);
    await lockRows(
      tx,
      'availability_slots',
      [...new Set(group.map(({ slotId }) => slotId))].sort(),
    );
    const seen = await openOfferOf(tx, track);
    if (seen !== null) await lockRows(tx, 'free_assessment_offers', [seen.id]);
    // Read again under the offer's row (T005's rule 1): a turn-off that held it has committed.
    const open = seen === null ? null : await openOfferOf(tx, track);
    const at = await clockTimestamp(tx);
    const allowance = freeAllowanceOf(
      await factsOn(tx, student.userId, open, at, {
        numbers: read.numbers,
        assessmentPriced: read.assessmentPriced,
        track,
      }),
    );
    if (allowance.state !== 'available') {
      const cause = REFUSAL_OF[allowance.state];
      log.info(
        { studentUserId: student.userId, track, offerId: open?.id ?? null, cause },
        'A free booking was refused',
      );
      throw refused(cause, allowance.state === 'wait' ? allowance.nextDay : undefined);
    }
    const offer = open as FreeOfferRow;
    const { enrollmentId } = read;
    const enrolled = await enrollOnHold(
      tx,
      target,
      {
        student,
        enrollmentId,
        at,
        leadHours: read.terms.leadHours,
        quoted,
        ...(read.terms.programme === undefined ? {} : { programme: read.terms.programme }),
      },
      payStore,
    );
    if ((await confirmFreeEnrollment(tx, { enrollmentId, at })) !== 'confirmed') {
      throw new DomainError('HOLD_EXPIRED');
    }
    // 006:T039 (FR-770): session 1 on the enrollment's first time, the earliest after the lead.
    const slot = await readSlot(tx, enrolled.slotId);
    if (slot === null) throw new Error(`bookFree: a hold without its slot ${enrolled.slotId}`);
    await generate(
      tx,
      {
        id: enrollmentId,
        teacherUserId: target.teacherUserId,
        studentUserId: student.userId,
        snapshotSessionCount: quoted.sessionCount,
        snapshotDurationMinutes: quoted.sessionDurationMinutes,
        snapshotSlotTimezone: slot.timezone,
        slot: { dayOfWeek: slot.dayOfWeek, startTimeLocal: slot.startTimeLocal },
      },
      at,
      read.terms.leadHours,
    );
    await startProgramme(tx, enrollmentId, read.rates, { kind: 'free', offerId: offer.id });
    log.info(
      {
        studentUserId: student.userId,
        enrollmentId,
        offerId: offer.id,
        track,
        action: 'free_booked',
      },
      'A free assessment was booked',
    );
    return { enrollmentId };
  };

  return {
    bookFree: async (student, { idempotencyKey, ...input }) => {
      const { track } = input.quoted;
      const [numbers, assessmentPriced, rates, terms, enrollmentId] = await Promise.all([
        freeNumbersOf(settings, track),
        pricedOf(settings, track),
        ratesInForce(settings, track),
        readHoldTerms(settings, now()),
        drawRowId(database),
      ]);
      try {
        return await idempotency.run<BookFreeOutput>(
          {
            scope: 'booking.assessment.bookFree',
            key: idempotencyKey,
            actorId: student.userId,
            input,
          },
          (tx) =>
            bookFreeOn(tx, student, input, {
              numbers,
              assessmentPriced,
              rates,
              terms,
              enrollmentId,
            }),
        );
      } catch (error: unknown) {
        if (!overlapRefused(error)) throw error;
        log.info(
          { studentUserId: student.userId, track, cause: 'session_overlap' },
          'A free booking was refused',
        );
        throw new DomainError('SLOT_TAKEN');
      }
    },

    freeStatus: async (student, { track }) => {
      const [numbers, assessmentPriced] = await Promise.all([
        freeNumbersOf(settings, track),
        pricedOf(settings, track),
      ]);
      return transactions.run(async (tx) => {
        const at = await clockTimestamp(tx);
        const offer = await openOfferOf(tx, track);
        return freeStatusOf(
          freeAllowanceOf(
            await factsOn(tx, student.userId, offer, at, { numbers, assessmentPriced, track }),
          ),
        );
      });
    },
  };
}
