// 006:T005 (FR-701, FR-702, R-501, R-504, R-507; U-1, N-12; Q-5 (a)): the programme's side of a
// booking, on the caller's transaction.
//
// THE ASSESSMENT'S TERMS. A package with a count and a length (recitation, or an ijazah-track one
// made while the switch was off) is booked as today: its count, its length, on a weekly time of
// exactly that length, at its total. A programme package is booked as its assessment (R-504): one
// session at `assessment_duration_minutes` (30 by default) on any of the teacher's weekly times at
// least that long (FR-PROFILE-8 as amended by DEC-94), at `assessment_price_piasters`, the fee, and
// the order is of kind `assessment` (FR-701). While the switch is off or the fee is 0 the programme
// is closed and the package is neither offered nor booked (Q-5 (a)): `CONFLICT` with the cause
// `programme_disabled` or `assessment_fee_unset`. The availability is catalog's
// (`programmeAvailabilityOf`), read through a reader the caller binds, and only for a programme
// package.
// 006:T034 (B-FA lane k; FR-764): the switch is now «creating new packages» and closes no booking;
// the programme is closed only while the fee is 0 (`assessment_fee_unset`).
//
// THE STUDENT'S OWN WEEKLY TIME (U-1, N-12; the owner's hidden-times rule of 2026-11-05). An active
// programme (`awaiting_offer`, `offered`, `active`, `paused`) keeps its weekly time for the months
// still to come, which have no sessions yet. Every path that places a session or a hold for the
// student reads that time as occupied: `booking.slots` and the hold (through
// `withProgrammeTimes`), and sessions' make-up proposal, counter options and a postponement's
// placement (through `EnrollmentSide.programmeTimesOf`), each leaving out the enrollment it places
// for. The time is the slot's weekday, start and length in the enrollment's zone, each week resolved
// on its own date by `packages/time` (R-TIME-2), never by adding intervals. No lock and no write: a
// caller that decides on it holds both accounts first, as for every busy time (T005's rule 2).
//
// THE PROGRAMME ROW (R-504). The confirm step writes the confirmed assessment's programme
// `awaiting_offer` on its transaction, once.
//
// THE OFFER (006:T007; FR-705, FR-706a; R-505, R-506, R-507; contracts/app-surface.md
// `programme.offer`). The teacher's offer after the delivered assessment: the assessment's notes
// (006:T046, SRS DEC-128: one text replacing the level, the readiness and the expected length), the
// session length and the count N.
// - The locks, kernel.md's one order (the owner's settled reading of B-P2's conflict check). The
//   enrollment is read once with no lock for its teacher; any other caller answers NOT_FOUND, as an
//   unknown id does. Then both accounts' `users` rows, in one call in id order (006:T049: every
//   offer may write the pair's notes, which reference both): the teacher's is the lock every price
//   writer takes («the package's lock», kernel.md's 006:T002 row), so a price edit waits for the
//   offer or the offer reads the edited price; then the programme's row; then the enrollment's. The
//   standing, the state, session 1, the weekly time and the price are read under them.
// - 006:T049 (R4; SRS DEC-140; FR-796 as amended, FR-801): the offer's notes become the pair's on the
//   track (`writePairNotes`), its own copy kept as sent; THE NOTES below.
// - One transaction, the keyed effect's: the offer, `pay_by_at` (the offer +
//   `programme_pay_rest_hours`, data-model.md «set at the offer») and ⌈N ÷ 4⌉ months on the
//   programme, moved to `offered`; the enrollment's snapshot (N + 1, the length, the total); and
//   (the owner's FU-A1 (a), 2026-11-23) one `programme_offered` enrollment event at the offer's
//   instant. Frozen after: `writeOffer` moves only `awaiting_offer`, and no other path writes them.
// - The amounts (K-5): the total N × the package's price for the length, and the months, are
//   `packages/money`'s through payments' entry, which `main.ts` hands in (booking imports nothing
//   of payments, R-208). Booking computes no amount.
// - The refusals (FR-733): `CONFLICT` with the cause as `details.cause`, nothing written, one line of
//   ids and a reason. `teacher_not_active` (the account not active, or not approved, under its
//   lock); `not_awaiting_offer` (the programme past `awaiting_offer`, or its enrollment no longer
//   `confirmed`); `assessment_not_delivered`; `offer_due_passed` (past `offerWindowOf`'s deadline);
//   `count_out_of_bounds` (1 to 200, the contract's bound, held here too); `length_exceeds_slot`.
// - 006:T048 (R4; SRS DEC-139, FR-BOOK-14's note; FR-799, FR-800): a length longer than a weekly time
//   the offer keeps or swaps in stretches it over the minutes after it, when they are free in every
//   week of the sessions (`offer-stretch.service.ts`), read under the accounts' locks, which every
//   path placing a time or a make-up takes; `time_cannot_stretch` with the time's `slotId` otherwise.
//   Nothing is stored beside the snapshot's length: the occupancy derives what is held
//   (`slot-occupancy.repository.ts`). With `offer_stretch_enabled` off it is `length_exceeds_slot`.
// - `enrollment` to both parties after the commit, added inside the keyed effect: a replay sends none.
//
// THE NOTES (006:T049; R4; SRS DEC-140; FR-796 as amended, FR-801; contracts/app-surface.md
// `programme.notes.update`). «ملاحظات التقييم» belong to the student, the teacher and the track: every
// offer writes them, the teacher edits them at any time, whatever the programme's state, and
// `programme.get` answers them to both. The teacher is their only writer (anyone else, the student
// included, NOT_FOUND). Each change records the text before and after with its instant; a text
// unchanged records nothing. Under both accounts, then the notes row, the old text read again under
// its lock and the database's clock read after it, so the record is one true chain. `CONFLICT` with
// `notes_not_written` while the pair has none on the track. The lines carry ids and a reason, never
// the text. Keyed (`programme.notes.update`); `enrollment` to both parties after the commit.
// The hide (the owner's «أ» of 2026-12-15; `programme-requests.service.ts`' end writes it): while an
// administrator hides the text the student reads it nowhere, neither as the notes nor in an offer sent
// with it, the deprecated fields included (`offerShownTo`); the teacher is told, with no reason, and
// the offer form does not prefill it. Another text shows at once; the hidden text sent again keeps its
// hide. A text hidden when another replaced it stays withheld in the offers sent with it.
//
// THE FIRST PAYMENT (006:T009; FR-710, R-509; FR-BOOK-12). `checkedProgrammePay` is `programme.pay`'s
// check, run by payments' checkout before the gateway and again on the recording transaction. The
// programme is read with no lock for its student (anyone else NOT_FOUND); then, in kernel.md's one
// order, both accounts (the lock a new hold takes first, so the two never pass each other), the
// student's unexpired own hold, the programme, the enrollments (the programme's and the hold's) and,
// through payments' `orders`, their orders; the instant is the database's clock. Refused, with one
// line of ids and a reason: `not_offered` (not `offered`, or the enrollment no longer `confirmed`),
// `pay_by_passed`, `party_suspended` (a `teacher_suspended` or `student_suspended` case open), and
// `PREVIOUS_CHECKOUT` while the own hold's order is paid or payable, or an order of the programme
// itself is payable, or (PR #158 r1 Major 1) paid and not yet processed by the confirm step
// (`processing`). The owner's Q-C1 (a): the confirm step records the payment on the programme
// (`recordProgrammePaid`: `offered` to `active` with its plan, then the months paid).
import type {
  ProgrammeActionInput,
  ProgrammeActionOutput,
  ProgrammeAutoRenewOffRefusal,
  ProgrammeCancelRefusal,
  ProgrammeOfferInput,
  ProgrammeOfferOutput,
  ProgrammeOfferRefusal,
  ProgrammePayRefusal,
  ProgrammeRenewRefusal,
  ProgrammeGetInput,
  ProgrammeGetOutput,
  ProgrammeNotesUpdateInput,
  ProgrammeNotesUpdateOutput,
  ProgrammeNotesUpdateRefusal,
  ProgrammeOfferTerms,
  ProgrammeOfferedTime,
  ProgrammeWeeklyTime,
  ProgrammeRequestInput,
  ProgrammeRequestOutput,
  ProgrammeReportLateOfferOutput,
  ProgrammeSetRenewalInput,
  ProgrammeSetRenewalOutput,
  PackageTrack,
} from '@ijazah/contracts';
import type {
  ProgrammeOrderItem,
  ProgrammeRequestItem,
  ProgrammesGetOutput,
  ProgrammesQueueInput,
  ProgrammesQueueOutput,
} from '@ijazah/contracts/admin';
import {
  MAX_PROGRAMME_SESSION_COUNT,
  type MoneyAmount,
  sessionLengthMinutes,
} from '@ijazah/contracts';
import {
  type Currency,
  type Piasters,
  perSession,
  piasters,
  programmeMonthCount,
  type ProgrammeOfferAmounts,
} from '@ijazah/money';
import {
  addDays,
  addHours,
  calendarWeeksAfter,
  type DayOfWeek,
  localDateIn,
  resolveOccurrences,
} from '@ijazah/time';
import { calendarDaysBefore } from '@ijazah/time/calendar';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { keyShareRows, type LockedTable, lockRows } from '../../platform/db/row-lock.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import {
  type LivePublisher,
  onList,
  publisherOn,
  RequestLive,
  unboundBus,
} from '../../platform/live/live-publisher.js';
import {
  positiveWhole,
  programmeChargeRetryDays,
  programmePayReminderHours,
  wholeNonNegative,
} from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import {
  type AssessmentFees,
  type BookablePackage,
  type PackageRow,
  priceForLength,
  type ProgrammeAvailability,
  type ProgrammeUsdPriceRow,
  readSlot,
  type SlotRow,
  teacherPackageOf,
  teacherSlotsOf,
} from '../catalog/index.js';
import { displayNamesOf, readStanding } from '../identity/index.js';
import { openCaseOf } from '../moderation/index.js';
import {
  type CountryClaim,
  type PayableCountries,
  type PricedAmounts,
  worthOf,
} from '../pricing/index.js';
import {
  assessmentOutcome,
  type AssessmentOutcome,
  type HeldTime,
  sessionsOfEnrollments,
  windowDaysOf,
  type NotHeldAnswerHours,
} from '../sessions/index.js';
import { type BookAgainPair, bookAgainOpenAmong } from './book-again.service.js';
import { feeTakenByOf, unusedFeesOf, writeCarriedFee } from './carried-fee.repository.js';
import { type AssessmentFeeKeptOf, carriedFeeNow, carriedFeeOf } from './carried-fee.service.js';
import { ownActiveHold, studentEnrollment } from './checkout-holds.repository.js';
import { type HeldOrders, previousCheckout } from './checkout-holds.service.js';
import { recordEnrollmentEvents } from './enrollment-events.repository.js';
import { enrollmentTimes } from './enrollment-slots.repository.js';
import { activeHoldsByIds, type HeldRow } from './holds.repository.js';
import {
  type AwaitedOfferNotices,
  type MarkOfferPush,
  reportLateOffer,
  tellTeacher,
} from './late-offer.service.js';
import { readOfferTiming } from './offer-timing.js';
import {
  answerHoursOf,
  type AssessmentEnds,
  assessmentOutcomeHeld,
  createAssessmentEnds,
  type DeleteProgrammeCard,
  endProgramme,
  type AssessmentFeeStandsOf,
  assessmentWaitsForOf,
  feeOnCloseOf,
  noProgrammeCardYet,
  type ProgrammeCloseDependencies,
  type ProgrammeEndStore,
  refundRequestOpenOf,
} from './programme-close.service.js';
// B-FA lane x (Q-a1): the assessment's columns and a free return, the administrator's lines.
import { type AssessmentRow, assessmentRowOf } from './assessment-claims.repository.js';
import { type FreeProgrammeRow, freeProgrammeOf } from './free-offers.repository.js';
import {
  insertRequest,
  lastExtendedAt,
  lastRequestAt,
  openNoOfferItem,
  openRequestExists,
  withdrawOpenRequests,
} from './programme-requests.repository.js';
import {
  type ProgrammeRequestDependencies,
  type ProgrammeRequestStore,
  requestProgramme,
  STOP_REQUEST_DAYS,
  stopRequestFromOf,
} from './programme-requests.service.js';
import {
  type AcceptedNextTime,
  type ActiveProgrammeSlot,
  activeProgrammeSlotsOf,
  type AssessmentKind,
  feeEnrollmentOf,
  type FrozenOffer,
  insertAwaitingOffer,
  insertPairNotes,
  lastStoodHidden,
  markOfferPush,
  type NotesEdit,
  notesEditsOf,
  type NotesPair,
  type OfferEnrollment,
  openItemsPage,
  type PairNotes,
  pairNotesOf,
  type PausedProgramme,
  pausedPage,
  type ProgrammeRequestView,
  programmeRequestsOf,
  type ProgrammeView,
  programmeViewOf,
  type QueuedProgramme,
  queuedProgrammesAmong,
  recordNotesEdit,
  removeOfferedTimes,
  moveFirstTime,
  offerEnrollmentOf,
  type OfferSwap,
  offerSwapsOf,
  swapOfferedTimes,
  updatePairNotes,
  type PayEnrollment,
  payEnrollmentOf,
  type ProgrammeFacts,
  programmeFactsOf,
  type ProgrammeMonthRow,
  programmeMonthOf,
  programmePreferencesOf,
  type ProgrammePayment,
  type ProgrammeRates,
  type ProgrammeState,
  withdrawOpenItem,
  writeAttempt,
  writeFirstFailure,
  writeNextDue,
  writeOffer,
  writeOfferDue,
  writeOfferTotal,
  writePaused,
  withdrawOpenStop,
  writeProgrammePaid,
} from './programmes.repository.js';
// 006:T026 (B-FA): a free assessment's programme marked on its offer.
import { markFreeAssessment } from './free-assessment.repository.js';
import {
  inquiryDue,
  type MonthAction,
  type MonthFacts,
  type MonthOrders,
  type MonthSession,
  type MonthStepKind,
  monthStepOf,
  nextDueOf,
  nextOccurrenceOfAny,
  noOfferStep,
  offerBasisOf,
  offerClosesOf,
  offerDueOf,
  offerOpenOn,
  offerPushOf,
  type OfferBasis,
  offerSessionCountMaxOf,
  type OfferTiming,
  payByPassed,
  payWindowStep,
} from './programmes.rules.js';
import { FIRST_SESSION_LEAD_SETTING, firstSessionLeadHours } from './nearest-slot.service.js';
import {
  addedMinutesOf,
  blockOf,
  firstMinutesOf,
  lessonsFrom,
  offerStretchesOf,
  type StretchesAsked,
  stretchOn,
  stretchReadStoreOver,
  teacherWeekOf,
  type TeacherWeek,
} from './offer-stretch.service.js';
import {
  overlapsAny,
  partiesBusyBetween,
  type SessionsBetween,
  windowOfRuns,
} from './session-overlap.service.js';
import {
  isFreeOn,
  type OccupancyReads,
  occupancyOf,
  SLOT_RELEASE_BUFFER_SETTING,
  slotInUse,
  type SlotRelease,
  slotReleaseBufferWeeks,
} from './slot-occupancy.service.js';
// 006:T028 amended (B-FA lane r2): the renewal switch per enrollment, and its teacher read.
import { createRenewalSwitch } from './renewal-switch.service.js';
import { type MonthTrace, monthTraceOf, notRenewedAmong } from './renewals.repository.js';
import type { ProgrammeNotices } from './programme-notices.js';
import {
  assessmentQuoted,
  freezeOffer,
  offerSharesOf,
  type ProgrammeQuotes,
  type RenewalAsked,
  renewalToPay,
  requireSeenTotal,
  studentOfferOf,
  teacherOfferOf,
  type WriteTotal,
} from './programme-quotes.service.js';
import {
  createRenewals,
  monthEndsAmong,
  type Renewals,
  type RenewalSwitchView,
} from './renewals.service.js';
import { gendersDiffer } from './pair-gender.js';
import type { ChatBlocks } from './chat-blocks.port.js';
import { type NotesClosed, notesClosedOver } from './pair-notes-closed.js';

/** The programme's availability now (catalog's `programmeAvailabilityOf`, bound to settings). */
/**
 * 006:T028 (B-FA; SRS DEC-116, FR-752): of the package's track, each track under its own switch,
 * fee and length; a reader bound with none reads the ijazah track's (lane r's Q-r2).
 */
export type ProgrammeReader = (track?: PackageTrack) => Promise<ProgrammeAvailability>;

/** Why a programme cannot start now (R-515; Q-5 (a)). */
export type ProgrammeStartRefusal = Extract<ProgrammeAvailability, { open: false }>['refusal'];

/** A reader for a caller with no settings bound: the programme closed, so nothing is sold by default. */
export const closedProgramme: ProgrammeReader = async () => ({
  open: false,
  refusal: 'programme_disabled',
});

/** What a booking of the package is: today's package, or a programme's assessment. */
export interface BookingTerms {
  readonly kind: 'package' | 'assessment';
  readonly sessionCount: number;
  readonly sessionDurationMinutes: number;
}

/** The terms and the price the order is created at. */
export interface PurchaseTerms extends BookingTerms {
  readonly price_piasters: Piasters;
  /** 006:T060: the assessment's fees as they are set, one of which its quote is priced from. */
  readonly fees?: AssessmentFees;
  /** 006:T060 (FR-808): the fee in the hold's country now, where one priced it. */
  readonly priced?: PricedAmounts;
}

/** Terms, or the closed programme's refusal. */
export type Booked<T> = T | { readonly refusal: ProgrammeStartRefusal };

/** The assessment's terms when the programme is open. */
async function assessmentOf(
  programme: ProgrammeReader,
  track: PackageTrack,
): Promise<Booked<PurchaseTerms>> {
  const availability = await programme(track);
  if (!availability.open) return { refusal: availability.refusal };
  return {
    kind: 'assessment',
    sessionCount: 1,
    sessionDurationMinutes: availability.assessmentDurationMinutes,
    price_piasters: availability.assessmentPrice_piasters,
    ...(availability.assessmentFees === undefined ? {} : { fees: availability.assessmentFees }),
  };
}

/** The terms `pkg` is booked on (this file's head); the programme is read for a programme package only. */
export async function bookingTermsOf(
  pkg: BookablePackage,
  programme: ProgrammeReader,
): Promise<Booked<BookingTerms>> {
  if (!pkg.isProgramme) {
    return {
      kind: 'package',
      sessionCount: pkg.sessionCount,
      sessionDurationMinutes: pkg.sessionDurationMinutes,
    };
  }
  const terms = await assessmentOf(programme, pkg.track);
  if ('refusal' in terms) return terms;
  const { kind, sessionCount, sessionDurationMinutes } = terms;
  return { kind, sessionCount, sessionDurationMinutes };
}

/** The terms and the price `pkg` is bought at (this file's head). */
export async function purchaseTermsOf(
  pkg: PackageRow,
  programme: ProgrammeReader,
): Promise<Booked<PurchaseTerms>> {
  if (!pkg.isProgramme) {
    return {
      kind: 'package',
      sessionCount: pkg.sessionCount,
      sessionDurationMinutes: pkg.sessionDurationMinutes,
      price_piasters: pkg.price_piasters,
    };
  }
  return assessmentOf(programme, pkg.track);
}

/** Whether a weekly time of `slotMinutes` takes the booking: exactly its length, or at least the assessment's. */
export function fitsSlot(terms: BookingTerms, slotMinutes: number): boolean {
  return terms.kind === 'assessment'
    ? slotMinutes >= terms.sessionDurationMinutes
    : slotMinutes === terms.sessionDurationMinutes;
}

/** A closed programme's refusal, `CONFLICT` with its cause (contracts' `programmeStartRefusal`). */
export function refusedStart(refusal: ProgrammeStartRefusal): DomainError {
  return new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: refusal }] });
}

/** What the weekly times are read from: booking's programmes and catalog's slot. */
export interface ProgrammeTimesStore {
  activeProgrammeSlotsOf(
    tx: Transaction,
    studentUserIds: readonly string[],
    exceptEnrollmentId?: string,
  ): Promise<ActiveProgrammeSlot[]>;
  readSlot(tx: Transaction, slotId: string): Promise<SlotRow | null>;
  /** 006:T039 (ADR 0028 D1): the enrollment's current weekly times; none before its rows exist. */
  currentSlotIdsOf(tx: Transaction, enrollmentId: string): Promise<readonly string[]>;
  /**
   * 006:T042: of the programmes with an accepted next-month change, each one's month: its end
   * (006:T047's one rule) and whether a renewal has opened since; one with no session is absent.
   */
  monthsOf(
    tx: Transaction,
    programmes: readonly ActiveProgrammeSlot[],
  ): Promise<ReadonlyMap<string, ProgrammeMonth>>;
}

/** 006:T042: a running month as its accepted next-month changes read it. */
export interface ProgrammeMonth {
  readonly endsAt: Date;
  /** A renewal, or a new booking of the pair, since its end (`notRenewedAmong`). */
  readonly renewed: boolean;
}

export const programmeTimesStore: ProgrammeTimesStore = {
  activeProgrammeSlotsOf,
  readSlot,
  currentSlotIdsOf: async (tx, enrollmentId) =>
    (await enrollmentTimes(tx, enrollmentId)).current.map(({ slotId }) => slotId),
  monthsOf: async (tx, programmes) => {
    const ends = await monthEndsAmong(
      tx,
      programmes.map(({ enrollmentId }) => enrollmentId),
    );
    const ended = programmes.flatMap(({ enrollmentId, studentUserId, packageId }) => {
      const endedAt = ends.get(enrollmentId);
      return endedAt === undefined ? [] : [{ enrollmentId, studentUserId, packageId, endedAt }];
    });
    const waiting = new Set(await notRenewedAmong(tx, ended));
    return new Map(
      ended.map(({ enrollmentId, endedAt }) => [
        enrollmentId,
        { endsAt: endedAt, renewed: !waiting.has(enrollmentId) },
      ]),
    );
  },
};

/** A weekly time a programme holds, and the instant it stops holding it, if one is set. */
interface HoldingTime {
  readonly slotId: string;
  readonly until: Date | null;
}

/**
 * 006:T042 (the owner's word of 2026-12-15; SRS DEC-124; FR-BOOK-5, U-1): the weekly times a
 * programme holds with its accepted next-month changes, each time once.
 *
 * - A TIME ACCEPTED FOR THE NEXT MONTH holds from its acceptance, not from the month's change: a
 *   booking and a request that moves no session are checked on one date, which may fall before the
 *   change, and would pass a time that meets it in every later week. So a dated session of another
 *   programme at that hour is refused in the last days of the month too (the section opens
 *   `next_month_section_days` before its end).
 * - It is its programme's until a renewal opens, which then holds the next month's times as its own
 *   rows: a lapsed renewal holds nothing, and neither does the request it came from.
 * - THE TIME A SWAP REPLACES holds until the month's end: the renewal does not carry it, and only a
 *   return the teacher accepts brings it back, which reads the student's other programmes again.
 */
function timesHeldBy(
  current: readonly string[],
  acceptedNext: readonly AcceptedNextTime[],
  month: ProgrammeMonth | undefined,
): readonly HoldingTime[] {
  const coming = new Set(
    month?.renewed === true ? [] : acceptedNext.map(({ proposedSlotId }) => proposedSlotId),
  );
  const replaced = new Set(acceptedNext.map(({ replacedSlotId }) => replacedSlotId));
  return [
    ...[...coming].map((slotId) => ({ slotId, until: null })),
    ...current
      .filter((slotId) => !coming.has(slotId))
      .map((slotId) => ({ slotId, until: replaced.has(slotId) ? (month?.endsAt ?? null) : null })),
  ];
}

/** Whether `[startsAt, endsAt)` overlaps `window`; a range holds its start and not its end. */
function overlaps(time: HeldTime, window: { readonly from: Date; readonly to: Date }): boolean {
  return time.startsAt < window.to && window.from < time.endsAt;
}

/**
 * The weekly time's occurrences overlapping `window`, week by week from the day before the window's
 * first local date (an occurrence begun the evening before still overlaps it), each resolved on its
 * own date in `timezone`. 006:T048: a lesson longer than its time (a stretched one) holds its own
 * length.
 */
function weeksOf(
  slot: SlotRow,
  { timezone, lessonMinutes }: Pick<ActiveProgrammeSlot, 'timezone' | 'lessonMinutes'>,
  window: { from: Date; to: Date },
): HeldTime[] {
  const weekly = {
    // `availability_slots.day_of_week` is 0 to 6 by its check (ERD §15 rule 37); the package asserts it.
    dayOfWeek: slot.dayOfWeek as DayOfWeek,
    startTimeLocal: slot.startTimeLocal,
    durationMinutes: Math.max(slot.durationMinutes, lessonMinutes),
    timezone,
  };
  const times: HeldTime[] = [];
  let from = calendarDaysBefore(localDateIn(window.from, timezone), 1);
  for (;;) {
    const [occurrence] = resolveOccurrences(weekly, { fromLocalDate: from, count: 1 });
    if (occurrence === undefined) throw new Error('resolveOccurrences answered no occurrence');
    const time = { startsAt: new Date(occurrence.startsAt), endsAt: new Date(occurrence.endsAt) };
    if (time.startsAt.getTime() >= window.to.getTime()) return times;
    if (overlaps(time, window)) times.push(time);
    from = calendarWeeksAfter(occurrence.requestedLocalDate, 1);
  }
}

/**
 * The occurrences of the weekly times of `studentUserIds`' active programmes that overlap `window`,
 * `exceptEnrollmentId`'s left out, by start (this file's head). No lock.
 */
export async function programmeTimesOf(
  tx: Transaction,
  studentUserIds: readonly string[],
  window: { readonly from: Date; readonly to: Date },
  options: { readonly exceptEnrollmentId?: string; readonly store?: ProgrammeTimesStore } = {},
): Promise<HeldTime[]> {
  const store = options.store ?? programmeTimesStore;
  const programmes = await store.activeProgrammeSlotsOf(
    tx,
    [...new Set(studentUserIds)].sort(),
    options.exceptEnrollmentId,
  );
  if (programmes.length === 0) return [];
  // 006:T039 (ADR 0028 D1): every current weekly time of each programme, `enrollments.slot_id` the
  // one time of an enrollment with no `enrollment_slots` row. 006:T042: with its accepted next-month
  // changes (`timesHeldBy`), the months read only for the programmes that have one.
  const changing = programmes.filter(({ acceptedNext }) => acceptedNext.length > 0);
  const months =
    changing.length === 0 ? new Map<string, ProgrammeMonth>() : await store.monthsOf(tx, changing);
  const weekly = await Promise.all(
    programmes.map(async ({ enrollmentId, slotId, acceptedNext, ...lesson }) => {
      const current = await store.currentSlotIdsOf(tx, enrollmentId);
      return timesHeldBy(
        current.length === 0 ? [slotId] : current,
        acceptedNext,
        months.get(enrollmentId),
      ).map((time) => ({ ...time, lesson }));
    }),
  );
  const slots = await Promise.all(
    weekly.flat().map(async ({ slotId, until, lesson }) => {
      const slot = await store.readSlot(tx, slotId);
      // `enrollments.slot_id` and `enrollment_slots.slot_id` are foreign keys to the slot (ERD).
      if (slot === null) throw new Error('programmeTimesOf: a programme without its slot');
      return weeksOf(slot, lesson, window).filter(
        ({ startsAt }) => until === null || startsAt < until,
      );
    }),
  );
  return slots.flat().sort((one, other) => one.startsAt.getTime() - other.startsAt.getTime());
}

/** `base`'s busy times with the student's own programmes' weekly times (U-1). */
export function withProgrammeTimes(
  base: SessionsBetween,
  read: (
    tx: Transaction,
    studentUserIds: readonly string[],
    window: { readonly from: Date; readonly to: Date },
  ) => Promise<readonly HeldTime[]> = programmeTimesOf,
): SessionsBetween {
  return async (tx, parties, window) => {
    const [own, programme] = await Promise.all([
      base(tx, parties, window),
      read(tx, [parties.studentUserId], window),
    ]);
    return [...own, ...programme];
  };
}

/**
 * 006:T016 (FR-722, FR-724; B-P3's conflict check; FU-A1 (a)): what the paid month's record reads
 * and writes, over booking's rows; stood in by a spec.
 */
export interface ProgrammePaidStore {
  writeProgrammePaid(
    tx: Transaction,
    enrollmentId: string,
    payment: ProgrammePayment,
  ): Promise<boolean>;
  withdrawOpenStop(tx: Transaction, enrollmentId: string): Promise<string | null>;
  /** FU-A1 (a): the resume's `programme_resumed` row, on the paid month's transaction. */
  recordResumed(tx: Transaction, enrollmentId: string, occurredAt: Date): Promise<void>;
  programmeFactsOf(tx: Transaction, enrollmentId: string): Promise<ProgrammeFacts | null>;
  /** The database's clock on the transaction (`clock_timestamp()`). */
  clock(tx: Transaction): Promise<Date>;
}

export const programmePaidStore: ProgrammePaidStore = {
  writeProgrammePaid,
  withdrawOpenStop,
  recordResumed: (tx, enrollmentId, occurredAt) =>
    recordEnrollmentEvents(tx, [{ kind: 'programme_resumed', enrollmentId, occurredAt }]),
  programmeFactsOf,
  clock: clockTimestamp,
};

/**
 * 006:T009 (the owner's Q-C1 (a)): the programme's payment, recorded by the confirm step under the
 * programme's lock (`programmes.repository.ts`' `writeProgrammePaid`). 006:T016 (FR-722, FR-724;
 * B-P3's conflict check; FU-A1 (a)): every paid month lands here, an automatic one after a pause
 * included. A `paused` programme is resumed (`active`, `paused_at` cleared) with one
 * `programme_resumed` enrollment event at the database's instant on the same transaction, one line
 * and `enrollment` to both parties after the commit (the transaction's bound publisher: none in the
 * worker, N-15); an open stop request is withdrawn with one line of ids and the reason. `log` is the
 * confirm step's.
 */
export async function recordProgrammePaid(
  tx: Transaction,
  enrollmentId: string,
  payment: ProgrammePayment,
  log?: ProgrammeLog,
  store: ProgrammePaidStore = programmePaidStore,
): Promise<void> {
  const resumed = await store.writeProgrammePaid(tx, enrollmentId, payment);
  const withdrawn = await store.withdrawOpenStop(tx, enrollmentId);
  if (withdrawn !== null) {
    log?.info(
      { enrollmentId, requestId: withdrawn, reason: 'renewed' },
      'A programme stop request was withdrawn by a paid month',
    );
  }
  if (!resumed) return;
  await store.recordResumed(tx, enrollmentId, await store.clock(tx));
  log?.info({ enrollmentId, reason: 'resumed' }, 'A paused programme was resumed by a paid month');
  const facts = await store.programmeFactsOf(tx, enrollmentId);
  if (facts !== null) {
    publisherOn(tx)?.afterCommit([facts.studentUserId, facts.teacherUserId], {
      type: 'enrollment',
      enrollmentId,
    });
  }
}

export type { ProgrammePayment, ProgrammeRates };

/**
 * The confirmed assessment's programme, `awaiting_offer`, once (R-504), with the rates the confirm
 * step copied from the assessment order (006:T024). The caller holds the enrollment. 006:T026
 * (B-FA; SRS DEC-115, FR-743): a free assessment's, `assessment_kind = 'free'` with its offer
 * (rule 89), the rates those in force at its start (FR-746), on the free booking's transaction.
 */
export async function startProgramme(
  tx: Transaction,
  enrollmentId: string,
  rates: ProgrammeRates,
  assessment?:
    | { readonly kind: 'free'; readonly offerId: string }
    // 006:T028 (B-FA; SRS DEC-116, FR-761): a later recitation package with the same teacher,
    // `bookAgain`'s, with no assessment and no session 1; 006:T080: with the fee it carries.
    | { readonly kind: 'none'; readonly feeFrom?: string | null },
): Promise<void> {
  await insertAwaitingOffer(
    tx,
    enrollmentId,
    rates,
    assessment?.kind === 'none' ? assessment : { kind: 'paid' },
  );
  if (assessment?.kind === 'free') await markFreeAssessment(tx, enrollmentId, assessment.offerId);
}

// ---------------------------------------------------------------------------------------------
// 006:T007: the offer (this file's head, THE OFFER).

/** §3.14: the student's hours to pay the rest after the offer, `pay_by_at` (48 by default). */
export const PROGRAMME_PAY_REST_HOURS_SETTING = 'programme_pay_rest_hours';

/** Where the offer's window stands: not opened while the assessment is undelivered (R-505). */
export type OfferWindow =
  | { readonly delivered: false }
  | {
      readonly delivered: true;
      /** After it the offer is late. */
      readonly offerDueAt: Date;
      /** 006:T079 (SRS DEC-183): after it none is accepted; null while its time is open. */
      readonly offerClosesAt: Date | null;
    };

/**
 * 006:T008 (B-P2, Q-3 (a) amended; T007's seam replaced): the offer's window, derived from session
 * 1's current outcome chain (sessions' `assessmentOutcome`) and an administrator's latest extension
 * of a `no_offer` item on every read, never set once (`programmes.rules.ts`' `offerDueOf`). Open
 * only once session 1, or its make-up, is delivered (`done` or `student_no_show`); ended with no
 * make-up pending (N-2) or waiting for one, the assessment is not delivered.
 */
export function offerWindowOf(
  outcome: OfferBasis,
  extendedAt: Date | null,
  { offerHours, limitHours }: Pick<OfferTiming, 'offerHours' | 'limitHours'>,
): OfferWindow {
  const offerDueAt = offerDueOf({ outcome, extendedAt, offerHours });
  // 006:T028 (FR-761): a programme with no assessment is open from its booking.
  if (!offerOpenOn(outcome) || offerDueAt === null) return { delivered: false };
  return {
    delivered: true,
    offerDueAt,
    offerClosesAt: offerClosesOf({ outcome, extendedAt, limitHours }),
  };
}

/** 006:T079: whether an offer sent at `at` is in time (at the closing instant itself it is). */
function offerInTime(window: Extract<OfferWindow, { delivered: true }>, at: Date): boolean {
  return window.offerClosesAt === null || at.getTime() <= window.offerClosesAt.getTime();
}

/** 006:T049 (THE NOTES): what a write of the pair's notes reads and writes. */
export interface PairNotesStore {
  pairNotesOf(tx: Transaction, pair: NotesPair): Promise<PairNotes | null>;
  lockNotes(tx: Transaction, notesId: string): Promise<void>;
  insertPairNotes(tx: Transaction, pair: NotesPair, text: string, editedAt: Date): Promise<string>;
  updatePairNotes(tx: Transaction, notesId: string, text: string, editedAt: Date): Promise<void>;
  recordNotesEdit(tx: Transaction, edit: NotesEdit): Promise<void>;
}

export type { PairNotes };

/** What the offer reads and writes, over the owners' entries (catalog, identity, sessions). */
export interface ProgrammeOfferStore extends PairNotesStore {
  offerEnrollmentOf(tx: Transaction, enrollmentId: string): Promise<OfferEnrollment | null>;
  /** The two parties' accounts, one call, the ids sorted (006:T040; 006:T049: every offer's). */
  lockAccounts(tx: Transaction, userIds: readonly string[]): Promise<void>;
  readStanding(tx: Transaction, userId: string): ReturnType<typeof readStanding>;
  lockProgramme(tx: Transaction, enrollmentId: string): Promise<void>;
  lockEnrollment(tx: Transaction, enrollmentId: string): Promise<void>;
  /** 006:T008 (Q-3 (a) amended): session 1's outcome chain, sessions' entry. */
  /** 006:T029 (Q-s10 (a)): `waiting` while a claim holds, for at most `answerHours`. */
  assessmentOutcome(
    tx: Transaction,
    enrollmentId: string,
    answerHours: NotHeldAnswerHours,
  ): Promise<AssessmentOutcome>;
  /** 006:T008: the latest `extended` `no_offer` item's decision instant. */
  lastExtendedAt(tx: Transaction, enrollmentId: string): Promise<Date | null>;
  /** 006:T008 (Q-3 (a) amended): the derived deadline written while `awaiting_offer`. */
  writeOfferDue(
    tx: Transaction,
    enrollmentId: string,
    offerDueAt: Date | null,
    offerClosesAt: Date | null,
  ): Promise<void>;
  /** 006:T079 (SRS DEC-183): the open `no_offer` item withdrawn, the offer now sent. */
  withdrawItems(tx: Transaction, enrollmentId: string): Promise<unknown>;
  readSlot(tx: Transaction, slotId: string): Promise<SlotRow | null>;
  packageOf(tx: Transaction, teacherUserId: string, packageId: string): Promise<PackageRow | null>;
  writeOffer(tx: Transaction, enrollmentId: string, offer: FrozenOffer): Promise<boolean>;
  /** FU-A1 (a): the offer's `programme_offered` row, on the offer's transaction. */
  recordOffered(tx: Transaction, enrollmentId: string, occurredAt: Date): Promise<void>;
  /** 006:T040: the current weekly times' slot ids, in the student's order (booking's reader). */
  timesOf(tx: Transaction, enrollmentId: string): Promise<readonly string[]>;
  /** 006:T040: the removed times freed at `at`; how many rows moved. */
  removeTimes(
    tx: Transaction,
    enrollmentId: string,
    slotIds: readonly string[],
    at: Date,
  ): Promise<number>;
  /** 006:T040 (§H 45): the new times' slots, locked in one call, the ids sorted by the caller. */
  lockSlots(tx: Transaction, slotIds: readonly string[]): Promise<void>;
  /** 006:T040 (§H 45): every slot of the teacher, active or not (catalog's entry). */
  teacherSlotsOf(tx: Transaction, teacherUserId: string): Promise<readonly SlotRow[]>;
  /** 006:T040 (§H 45): whether a hold or an enrollment uses the slot now (booking's occupancy). */
  slotInUse(tx: Transaction, slotId: string, release: SlotRelease): Promise<boolean>;
  /** 006:T048: the teacher's week, the enrollment's own uses left out (`offer-stretch.service.ts`). */
  teacherWeekOf(
    tx: Transaction,
    teacherUserId: string,
    enrollmentId: string,
    reads: OccupancyReads,
  ): Promise<TeacherWeek>;
  /**
   * 006:T040 (the review of 2026-12-03): both parties' busy times in `window`, as a hold reads them
   * (their sessions and reserved times, the student's other programmes' weekly times), the
   * enrollment's own left out.
   */
  busyTimesOf(
    tx: Transaction,
    parties: { readonly studentUserId: string; readonly teacherUserId: string },
    window: { readonly from: Date; readonly to: Date },
    exceptEnrollmentId: string,
  ): ReturnType<SessionsBetween>;
  /** 006:T040 (§H 45): the swaps written at `at`; how many old rows moved. */
  swapTimes(
    tx: Transaction,
    enrollmentId: string,
    swaps: readonly OfferSwap[],
    at: Date,
  ): Promise<number>;
  /**
   * 006:T040 (§H 52 (2), Q-d1 (a)): `enrollments.slot_id` moved from the removed or swapped first
   * time to the first kept one; whether it moved.
   */
  moveFirstTime(
    tx: Transaction,
    enrollmentId: string,
    fromSlotId: string,
    toSlotId: string,
  ): Promise<boolean>;
}

/**
 * 006:T040 (owner-decisions §H 52 (2), Q-d1 (a)): the first time the offer keeps, in the student's
 * order: the current times less the removed ones, each swapped one in its place as its new time.
 */
export function firstKeptOf(
  current: readonly string[],
  removed: readonly string[],
  swaps: readonly { readonly fromSlotId: string; readonly toSlotId: string }[],
): string {
  const [first] = current
    .filter((slotId) => !removed.includes(slotId))
    .map((slotId) => swaps.find(({ fromSlotId }) => fromSlotId === slotId)?.toSlotId ?? slotId);
  // `#keptTimes` refused `times_all_removed` before any write.
  if (first === undefined) throw new Error('programme.offer: no weekly time kept');
  return first;
}

/**
 * Both parties' busy times as a hold reads them, the enrollment's own left out: the offer's read, and
 * a time request's (the owner's answer 9 of 2026-12-15; `time-requests.service.ts`).
 */
export const offerBusyTimesOf: ProgrammeOfferStore['busyTimesOf'] = (
  tx,
  parties,
  window,
  exceptEnrollmentId,
) =>
  withProgrammeTimes(partiesBusyBetween, (readTx, studentUserIds, span) =>
    programmeTimesOf(readTx, studentUserIds, span, { exceptEnrollmentId }),
  )(tx, parties, window);

export const programmeOfferStore: ProgrammeOfferStore = {
  offerEnrollmentOf,
  pairNotesOf,
  lockNotes: (tx, notesId) => lockRows(tx, 'assessment_notes', [notesId]),
  insertPairNotes,
  updatePairNotes,
  recordNotesEdit,
  lockAccounts: (tx, userIds) => lockRows(tx, 'users', userIds),
  readStanding,
  lockProgramme: (tx, enrollmentId) => lockRows(tx, 'programmes', [enrollmentId]),
  lockEnrollment: (tx, enrollmentId) => lockRows(tx, 'enrollments', [enrollmentId]),
  assessmentOutcome: assessmentOutcomeHeld,
  lastExtendedAt: (tx, enrollmentId) => lastExtendedAt(tx, enrollmentId, 'no_offer'),
  writeOfferDue,
  withdrawItems: (tx, enrollmentId) => withdrawOpenRequests(tx, [enrollmentId]),
  readSlot,
  packageOf: teacherPackageOf,
  writeOffer,
  recordOffered: (tx, enrollmentId, occurredAt) =>
    recordEnrollmentEvents(tx, [{ kind: 'programme_offered', enrollmentId, occurredAt }]),
  timesOf: (tx, enrollmentId) => programmeTimesStore.currentSlotIdsOf(tx, enrollmentId),
  removeTimes: removeOfferedTimes,
  lockSlots: (tx, slotIds) => lockRows(tx, 'availability_slots', slotIds),
  teacherSlotsOf,
  slotInUse,
  teacherWeekOf: (tx, teacherUserId, enrollmentId, reads) =>
    teacherWeekOf(tx, teacherUserId, enrollmentId, reads),
  swapTimes: swapOfferedTimes,
  busyTimesOf: offerBusyTimesOf,
  moveFirstTime,
};

/** The lines the offer writes: ids and a reason. */
export interface ProgrammeLog {
  info(fields: Readonly<Record<string, unknown>>, message: string): void;
  /** B-MW lane h, round 7: a line for the administrator; at info where a caller binds no warn. */
  warn?(fields: Readonly<Record<string, unknown>>, message: string): void;
}

/**
 * 005:T047 (decision 29): where a sent offer records the student's push, on the offer's transaction
 * (R-HONEST-5: the enrollment's id alone).
 */
export interface OfferNotices {
  record(
    tx: Transaction,
    notice: {
      readonly userId: string;
      readonly type: 'programme_offer_received';
      readonly payload: { readonly enrollmentId: string };
    },
  ): Promise<unknown>;
}

/** What the programme's services are built over; `main.ts` binds them. */
export interface ProgrammeServiceDependencies {
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  readonly settings: SettingsReader;
  /** Payments' `programmeOfferAmountsOf` (K-5), handed in: booking imports nothing of payments. */
  readonly amounts: (
    sessionPrice_piasters: Piasters,
    sessionCount: number,
  ) => ProgrammeOfferAmounts;
  readonly log: ProgrammeLog;
  /** The database's clock on the transaction (`clock_timestamp()`), the offer's instant. */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  readonly store?: ProgrammeOfferStore;
  /**
   * 006:T008 (Q-2 (a)): payments' `deleteProgrammeCard` for the close hook (T013: the card
   * deleted), bound by `main.ts` through `createBookingServices`; none where a caller binds none.
   */
  readonly deleteProgrammeCard?: DeleteProgrammeCard;
  /** 006:T057: payments' additions on paid orders; where none is bound a discount's use is kept. */
  readonly paidAdditions?: ProgrammeCloseDependencies['paidAdditions'];
  /** 006:T060: pricing's quotes; none bound, an offer is priced in pounds as before. */
  readonly quotes?: ProgrammeQuotes;
  /** 006:T080: payments' `assessmentFeeKeptOf`; none bound, no earlier fee is taken off an offer. */
  readonly feeKept?: AssessmentFeeKeptOf;
  /** 005:T043, 004:T099: chat's blocks, handed in by `main.ts`; none bound, none read. */
  readonly chatBlocks?: ChatBlocks;
  /**
   * 005:T047: the notifications module's writer, handed in by `main.ts`; none bound, none told.
   * 005:T054: also of a renewal opened by the late turn-on.
   */
  readonly offerNotices?: OfferNotices & AwaitedOfferNotices & ProgrammeNotices;
  /** 005:T043: whether the pair's notes may still be edited, stood in by a spec. */
  readonly notesClosed?: NotesClosed;
  /** 006:T008: the cancellation's reads and the programme's own end, stood in by a spec. */
  readonly cancelStore?: ProgrammeCancelStore;
  readonly end?: ProgrammeEndStore;
  /** 006:T008: the refusal request's reads and writes, stood in by a spec. */
  readonly requests?: ProgrammeRequestStore;
  /**
   * 006:T015 (PR #158 r2 Follow-up 1, Q-8 (a)): payments' `checkoutOrdersAmong`, which the
   * cancellation reads under its locks to refuse `payment_processing`; a caller that binds none
   * reads no order.
   */
  readonly orders?: CheckoutOrdersAmong;
  /**
   * 006:T018 (app-surface.md `programme.get`): the read's transactions and payments' reads (the
   * payee, the month's orders, the student's card), bound by `createBookingServices` from what
   * `main.ts` hands in; `programme.get` fails loudly where none is bound.
   */
  readonly reads?: {
    readonly transactions: Transactions;
    readonly payments: ProgrammeReadPayments;
  };
}

/**
 * The `programme` procedures' services (006:T007: `programme.offer`; 006:T008: `programme.cancel`
 * and `programme.request`).
 */
export interface ProgrammeServices {
  offer(
    teacherUserId: string,
    input: ProgrammeOfferInput,
    live: LivePublisher,
  ): Promise<ProgrammeOfferOutput>;
  cancel(
    studentUserId: string,
    input: ProgrammeActionInput,
    live: Pick<LivePublisher, 'afterCommit'>,
  ): Promise<ProgrammeActionOutput>;
  /** 006:T079 (SRS DEC-183): `programme.reportLateOffer`, the student's (`late-offer.service.ts`). */
  reportLateOffer(
    studentUserId: string,
    input: ProgrammeActionInput,
    live: LivePublisher,
  ): Promise<ProgrammeReportLateOfferOutput>;
  /** 006:T029 (FR-757's note, Q-s8): the student's cancel after the teacher's postponement. */
  noSuitableTime: AssessmentEnds['noSuitableTime'];
  /** 006:T029 (FR-758's note, Q-s5.2 (a)): the student's end after the teacher's second absence. */
  requestRefund: AssessmentEnds['requestRefund'];
  request(
    teacherUserId: string,
    input: ProgrammeRequestInput,
    live: Pick<LivePublisher, 'afterCommit'>,
  ): Promise<ProgrammeRequestOutput>;
  /** 006:T049 (R4; SRS DEC-140; FR-801): `programme.notes.update`, the teacher's edit. */
  updateNotes(
    teacherUserId: string,
    input: ProgrammeNotesUpdateInput,
    live: Pick<LivePublisher, 'afterCommit'>,
  ): Promise<ProgrammeNotesUpdateOutput>;
  /**
   * 006:T018 (FR-726): `programme.get`, either party's. 006:T050: `gender` is the session's, which
   * booking again after a lapsed offer is decided by; closed where a caller gives none.
   */
  get(
    userId: string,
    input: ProgrammeGetInput,
    gender?: RequesterGender,
    /** 006:T060 (FR-805): the country the request claims, for an open renewal read by its student. */
    countryClaim?: CountryClaim | null,
  ): Promise<ProgrammeGetOutput>;
  /** 006:T016 (FR-713a, DEC-95): `programme.autoRenewOff`, the student's. */
  autoRenewOff(
    studentUserId: string,
    input: ProgrammeActionInput,
    live: Pick<LivePublisher, 'afterCommit'>,
  ): Promise<ProgrammeActionOutput>;
  /**
   * 006:T028 amended (B-FA lane r2; SRS DEC-116's note of 2026-12-01): `programme.setRenewal`, the
   * teacher's renewal switch of one recitation enrollment (`renewal-switch.service.ts`).
   */
  setRenewal(
    teacherUserId: string,
    input: ProgrammeSetRenewalInput,
    log: ProgrammeLog,
  ): Promise<ProgrammeSetRenewalOutput>;
}

/** The programme's services over `dependencies` (this file's head, THE OFFER; 006:T008 below). */
export function createProgrammeServices(
  dependencies: ProgrammeServiceDependencies,
): ProgrammeServices {
  const offers = new ProgrammeOffers(dependencies);
  const requestDependencies: ProgrammeRequestDependencies = {
    log: dependencies.log,
    // 006:T017: the stop's `programme_stop_request_days`, on the database's clock.
    settings: dependencies.settings,
    ...(dependencies.clock === undefined ? {} : { clock: dependencies.clock }),
    ...(dependencies.requests === undefined ? {} : { store: dependencies.requests }),
  };
  // 006:T029: the assessment's two ends, over the same kernel, settings, log and card's entry.
  const assessmentEnds = createAssessmentEnds({
    idempotency: dependencies.idempotency,
    settings: dependencies.settings,
    log: dependencies.log,
    deleteProgrammeCard: dependencies.deleteProgrammeCard ?? noProgrammeCardYet,
    paidAdditions: dependencies.paidAdditions,
    ...(dependencies.clock === undefined ? {} : { clock: dependencies.clock }),
  });
  // 006:T028 amended (B-FA lane r2): the renewals over the same settings, for the switch and the
  // teacher's read of it (one rule for both, `renewal-late-open.rules.ts`).
  // PR #165 r1, the owner's «موافق ب»: the late turn-on reads the payee as `programme.pay` reads it.
  const renewals = createRenewals({
    settings: dependencies.settings,
    ...(dependencies.reads === undefined ? {} : { payee: dependencies.reads.payments.payee }),
    ...(dependencies.quotes === undefined ? {} : { quotes: dependencies.quotes }),
    // 004:T099: the late turn-on carries the chat's blocks, as the sweep does.
    ...(dependencies.chatBlocks === undefined ? {} : { chatBlocks: dependencies.chatBlocks }),
    notices: dependencies.offerNotices,
  });
  const renewalSwitch = createRenewalSwitch({ idempotency: dependencies.idempotency, renewals });
  return {
    setRenewal: (teacherUserId, input, log) => renewalSwitch.setRenewal(teacherUserId, input, log),
    noSuitableTime: (studentUserId, input, live) =>
      assessmentEnds.noSuitableTime(studentUserId, input, live),
    requestRefund: (studentUserId, input, live) =>
      assessmentEnds.requestRefund(studentUserId, input, live),
    offer: (teacherUserId, input, live) => offers.offer(teacherUserId, input, live),
    updateNotes: (teacherUserId, input, live) => offers.updateNotes(teacherUserId, input, live),
    cancel: (studentUserId, input, live) =>
      cancelProgramme(studentUserId, input, live, dependencies),
    reportLateOffer: (studentUserId, input, live) =>
      reportLateOffer(studentUserId, input, live, {
        idempotency: dependencies.idempotency,
        settings: dependencies.settings,
        log: dependencies.log,
        notices: dependencies.offerNotices,
        ...(dependencies.clock === undefined ? {} : { clock: dependencies.clock }),
      }),
    request: (teacherUserId, { idempotencyKey, ...input }, live) =>
      dependencies.idempotency.run(
        { scope: 'programme.request', key: idempotencyKey, actorId: teacherUserId, input },
        (tx) => requestProgramme(tx, teacherUserId, input, live, requestDependencies),
      ),
    autoRenewOff: (studentUserId, input, live) =>
      turnAutoRenewOff(studentUserId, input, live, dependencies),
    get: async (userId, { enrollmentId }, gender, countryClaim) => {
      const { reads } = dependencies;
      if (reads === undefined) throw new Error('programme.get: its reads are not bound');
      const { settings } = dependencies;
      // 006:T019, T020 (B-P4): with the stop's days and the reminder's hours, read together.
      // B-P4 round 2 (Q-B2 (a)): and the offer's hours, the window `programme.offer` reads.
      const [earlyDays, stopDays, reminderHours, offerTiming, answerHours] = await Promise.all([
        settings.read(PROGRAMME_RENEW_EARLY_DAYS_SETTING, wholeNonNegative),
        settings.read(STOP_REQUEST_DAYS, positiveWhole),
        settings.read(PROGRAMME_PAY_REMINDER_HOURS_SETTING, programmePayReminderHours),
        readOfferTiming(settings),
        // 006:T029 (Q-s10 (a)): a claim holds the offer for at most these hours.
        answerHoursOf(settings),
      ]);
      return reads.transactions.run((tx) =>
        readProgramme(tx, userId, enrollmentId, {
          payments: reads.payments,
          log: dependencies.log,
          ...(dependencies.quotes === undefined ? {} : { quotes: dependencies.quotes }),
          countryClaim: countryClaim ?? null,
          earlyDays,
          stopDays,
          reminderHours,
          offerTiming,
          answerHours,
          // 006:T040 (§H 45): the offer form's free times read the occupancy's settings.
          occupancy: {
            bufferWeeks: () => settings.read(SLOT_RELEASE_BUFFER_SETTING, slotReleaseBufferWeeks),
            windowDays: windowDaysOf(settings),
          },
          // 006:T048: the switch, and the lead the offer resolves its first lessons at.
          stretch: async () =>
            (await stretchOn(settings))
              ? {
                  leadHours: await settings.read(FIRST_SESSION_LEAD_SETTING, firstSessionLeadHours),
                }
              : null,
          renewalSwitch: renewals.switchOf,
          notesClosed: dependencies.notesClosed ?? notesClosedOver(dependencies.chatBlocks),
          // 006:T050: the ended tab's own rule (006:T052), asked for this one pair.
          ...(gender === undefined
            ? {}
            : {
                bookAgainOpen: async (on: Transaction, pair: BookAgainPair) =>
                  (await bookAgainOpenAmong(on, { userId, gender }, [pair], settings)).has(pair),
              }),
          ...(dependencies.feeKept === undefined ? {} : { feeKept: dependencies.feeKept }),
        }),
      );
    },
  };
}

/** The ids an offer's lines carry: never a name or the offer's words. */
interface OfferIds {
  readonly teacherUserId: string;
  readonly enrollmentId: string;
}

/** The offer's two windows, read before its transaction. */
interface OfferHours {
  readonly offer: OfferTiming;
  readonly payRest: number;
}

/** 006:T046 (FR-794): the offer as sent, its notes present (`offer`'s check). */
type OfferSent = Omit<ProgrammeOfferInput, 'idempotencyKey' | 'assessmentNotes'> & {
  readonly assessmentNotes: string;
};

class ProgrammeOffers {
  readonly #dependencies: ProgrammeServiceDependencies;
  readonly #store: ProgrammeOfferStore;
  readonly #clock: (tx: Transaction) => Promise<Date>;
  readonly #notesClosed: NotesClosed;

  constructor(dependencies: ProgrammeServiceDependencies) {
    this.#dependencies = dependencies;
    this.#store = dependencies.store ?? programmeOfferStore;
    this.#notesClosed = dependencies.notesClosed ?? notesClosedOver(dependencies.chatBlocks);
    this.#clock = dependencies.clock ?? clockTimestamp;
  }

  /** `programme.offer` (this file's head, THE OFFER). */
  async offer(
    teacherUserId: string,
    { idempotencyKey, ...sent }: ProgrammeOfferInput,
    live: LivePublisher,
  ): Promise<ProgrammeOfferOutput> {
    // 006:T046 (FR-794): the contract's refinement requires the notes; a caller that bypassed the
    // parse is refused the same way, before anything is read.
    const { assessmentNotes } = sent;
    if (assessmentNotes === undefined) throw new DomainError('VALIDATION_FAILED');
    const input: OfferSent = { ...sent, assessmentNotes };
    const { idempotency, settings, offerNotices } = this.#dependencies;
    const [offerTiming, payRestHours] = await Promise.all([
      readOfferTiming(settings),
      settings.read(PROGRAMME_PAY_REST_HOURS_SETTING, positiveWhole),
    ]);
    const hours: OfferHours = { offer: offerTiming, payRest: payRestHours };
    return idempotency.run(
      { scope: 'programme.offer', key: idempotencyKey, actorId: teacherUserId, input },
      async (tx) => {
        const { answer, studentUserId } = await this.#offerLocked(tx, teacherUserId, input, hours);
        // 005:T047: the student's account is held by the offer's own locks.
        await onList(tx, live, async () =>
          offerNotices?.record(tx, {
            userId: studentUserId,
            type: 'programme_offer_received',
            payload: { enrollmentId: input.enrollmentId },
          }),
        );
        live.afterCommit([teacherUserId, studentUserId], {
          type: 'enrollment',
          enrollmentId: input.enrollmentId,
        });
        return answer;
      },
    );
  }

  /** 006:T049: `programme.notes.update` (this file's head, THE NOTES). */
  async updateNotes(
    teacherUserId: string,
    { idempotencyKey, ...input }: ProgrammeNotesUpdateInput,
    live: Pick<LivePublisher, 'afterCommit'>,
  ): Promise<ProgrammeNotesUpdateOutput> {
    const { enrollmentId, text } = input;
    const ids: OfferIds = { teacherUserId, enrollmentId };
    const store = this.#store;
    return this.#dependencies.idempotency.run(
      { scope: 'programme.notes.update', key: idempotencyKey, actorId: teacherUserId, input },
      async (tx) => {
        // The parties and the track never change on an enrollment, so this read needs no lock.
        const seen = await store.offerEnrollmentOf(tx, enrollmentId);
        if (seen === null || seen.teacherUserId !== teacherUserId) {
          throw new DomainError('NOT_FOUND');
        }
        await store.lockAccounts(tx, [teacherUserId, seen.studentUserId].sort());
        const refused = (reason: ProgrammeNotesUpdateRefusal): DomainError => {
          this.#dependencies.log.info(
            { ...ids, reason },
            'An edit of the assessment notes was refused',
          );
          return markRefusalLogged(
            new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: reason }] }),
          );
        };
        // 005:T043: the pair may not meet, or the student blocks him, read under both accounts.
        const closed = await this.#notesClosed(tx, seen);
        if (closed !== null) throw refused(closed);
        const standing = await lockedPairNotes(tx, store, seen);
        if (standing === null) throw refused('notes_not_written');
        const answer = (editedAt: Date, hidden: boolean): ProgrammeNotesUpdateOutput => ({
          text,
          track: seen.track,
          editedAt: editedAt.toISOString(),
          canEdit: true,
          hidden,
        });
        // The text as it stands: nothing to record, and a hide of it stays.
        if (standing.text === text) return answer(standing.editedAt, standing.hidden !== null);
        const now = await this.#clock(tx);
        await replacePairNotes(tx, store, standing, text, now);
        live.afterCommit([teacherUserId, seen.studentUserId], { type: 'enrollment', enrollmentId });
        this.#dependencies.log.info(
          { ...ids, reason: 'notes_edited' },
          'The assessment notes were edited',
        );
        return answer(now, false);
      },
    );
  }

  /**
   * 006:T080 (`carried-fee.service.ts`): the earlier enrollment whose fee a package booked again
   * carries, looked for and written now where the booking found none, or where the one it wrote was
   * refunded since: another, or none. Both accounts are locked.
   */
  async #carriedFee(tx: Transaction, enrollment: OfferEnrollment): Promise<string | null> {
    const written = enrollment.feeFrom ?? null;
    const feeFrom = await carriedFeeNow(tx, enrollment, this.#dependencies.feeKept);
    if (feeFrom !== written) await writeCarriedFee(tx, enrollment.id, written, feeFrom);
    return feeFrom;
  }

  /** The offer on the keyed effect's transaction, in kernel.md's order (this file's head). */
  async #offerLocked(
    tx: Transaction,
    teacherUserId: string,
    input: OfferSent,
    hours: OfferHours,
  ): Promise<{ readonly answer: ProgrammeOfferOutput; readonly studentUserId: string }> {
    const store = this.#store;
    const ids: OfferIds = { teacherUserId, enrollmentId: input.enrollmentId };
    const seen = await store.offerEnrollmentOf(tx, input.enrollmentId);
    if (seen === null || seen.teacherUserId !== teacherUserId) throw new DomainError('NOT_FOUND');
    const swaps = input.swappedTimes ?? [];
    // 006:T040 (the review of 2026-12-03; kernel.md's offer row): both accounts in one call in id
    // order, as a hold takes them, so a swap's overlap read waits on every path placing a session of
    // either party (an enrollment's student never changes, read above with no lock). 006:T049: on
    // every offer, since it may write the pair's first notes, a row referencing both.
    await store.lockAccounts(tx, [teacherUserId, seen.studentUserId].sort());
    if (!isActiveTeacher(await store.readStanding(tx, teacherUserId))) {
      throw this.#refused(ids, 'teacher_not_active');
    }
    // 006:T040 (§H 45; kernel.md's offer row): the new times' slots, in one call in id order, after
    // the accounts and before the programme, as a hold locks its slots.
    if (swaps.length > 0) {
      await store.lockSlots(tx, [...new Set(swaps.map(({ toSlotId }) => toSlotId))].sort());
    }
    await store.lockProgramme(tx, seen.id);
    await store.lockEnrollment(tx, seen.id);
    const enrollment = await store.offerEnrollmentOf(tx, seen.id);
    if (enrollment === null || enrollment.teacherUserId !== teacherUserId) {
      throw new DomainError('NOT_FOUND');
    }
    if (enrollment.state !== 'awaiting_offer' || enrollment.status !== 'confirmed') {
      throw this.#refused(ids, 'not_awaiting_offer');
    }
    const window = offerWindowOf(
      // 006:T028 (FR-761): a programme with no assessment counts from its booking.
      await offerBasisOf(enrollment, async () =>
        store.assessmentOutcome(
          tx,
          enrollment.id,
          await answerHoursOf(this.#dependencies.settings),
        ),
      ),
      await store.lastExtendedAt(tx, enrollment.id),
      hours.offer,
    );
    if (!window.delivered) throw this.#refused(ids, 'assessment_not_delivered');
    const now = await this.#clock(tx);
    // 006:T079 (SRS DEC-183): late is not refused; only a time the administration closed is.
    if (!offerInTime(window, now)) throw this.#refused(ids, 'offer_due_passed');
    if (input.sessionCount < 1 || input.sessionCount > MAX_PROGRAMME_SESSION_COUNT) {
      throw this.#refused(ids, 'count_out_of_bounds');
    }
    // 006:T040 (FR-771): the times the offer keeps, read under the enrollment's lock.
    const times = await this.#keptTimes(
      tx,
      enrollment,
      { removed: input.removedSlotIds ?? [], swapped: swaps.map(({ fromSlotId }) => fromSlotId) },
      ids,
    );
    // 006:T040 (§H 45): each swap's new time checked under its lock; N unchanged.
    const placed = await this.#swapTargets(tx, enrollment, times.kept, swaps, ids, now);
    // 006:T035 (FR-765): a recitation offer is one month of the enrollment's weekly times; 006:T040
    // (DEC-122): 4 × N, N the times the offer keeps. 006:T042 (owner-decisions §H 54): a recitation
    // offer is exactly 4 × N, so fewer is refused too, under the same cause.
    const most = offerSessionCountMaxOf(
      enrollment.track,
      times.kept.length,
      MAX_PROGRAMME_SESSION_COUNT,
    );
    if (
      input.sessionCount > most ||
      (enrollment.track === 'recitation' && input.sessionCount !== most)
    ) {
      throw this.#refused(ids, 'recitation_sessions_above_month');
    }
    // 006:T040: the length fits inside every time the offer keeps, a swap's new time included;
    // 006:T048 (SRS DEC-139; FR-799): or stretches each shorter one, the switch read under the locks.
    const short = placed.filter(({ durationMinutes }) => input.durationMinutes > durationMinutes);
    if (short.length > 0 && !(await stretchOn(this.#dependencies.settings))) {
      throw this.#refused(ids, 'length_exceeds_slot');
    }
    const payByAt = new Date(addHours(now, hours.payRest));
    const fresh = placed.filter(({ id }) => swaps.some(({ toSlotId }) => toSlotId === id));
    if (fresh.length > 0 || short.length > 0) {
      const run = { ...input, from: [now, payByAt] as const };
      await this.#holdTheLessons(tx, enrollment, { placed, fresh, short }, run, ids);
    }
    const { price_piasters, usdPrices } = await this.#priceFor(
      tx,
      enrollment,
      input.durationMinutes,
    );
    const priced = this.#dependencies.amounts(price_piasters, input.sessionCount);
    // 006:T040 (SRS DEC-122; FR-772): the months ⌈count ÷ 4N⌉ over the kept times, `packages/money`'s
    // rule; the total and the session's price stay payments' (K-5).
    const amounts: ProgrammeOfferAmounts = {
      ...priced,
      monthCount: programmeMonthCount(input.sessionCount, times.kept.length),
    };
    // 006:T080 (SRS DEC-186): an earlier assessment's fee, where it was not free at the booking.
    const feeFrom = await this.#carriedFee(tx, enrollment);
    // 006:T060 (`programme-quotes.service.ts`): frozen in the assessment's country; null as before.
    const frozen =
      enrollment.rates === undefined
        ? null
        : await freezeOffer(tx, this.#dependencies.quotes, {
            enrollmentId: enrollment.id,
            assessmentKind: enrollment.assessmentKind,
            feeFrom,
            rates: enrollment.rates,
            usdPrices,
            minutes: input.durationMinutes,
            sessionCount: input.sessionCount,
            months: enrollment.track === 'recitation' ? null : amounts.monthCount,
            at: now,
          });
    // 006:T008 (Q-3 (a) amended): the column holds the last derived deadline.
    await store.writeOfferDue(tx, enrollment.id, window.offerDueAt, window.offerClosesAt);
    const moved = await store.writeOffer(tx, enrollment.id, {
      // 006:T046 (SRS DEC-128; FR-794, FR-797): the notes alone; the old three, which an old build
      // may still send, are ignored. Required by `offer` above.
      assessmentNotes: input.assessmentNotes,
      offeredAt: now,
      payByAt,
      // 006:T028 (B-FA; SRS DEC-116, FR-753; ERD §15 rule 92): recitation is paid in full only,
      // with no months.
      monthCount: enrollment.track === 'recitation' ? null : amounts.monthCount,
      snapshot: {
        // The offer's sessions and the assessment, session 1 (R-501, R-506); 006:T028 (FR-761): a
        // programme with no assessment has no session 1, its snapshot the offer's N alone.
        sessionCount: input.sessionCount + (enrollment.assessmentKind === 'none' ? 0 : 1),
        durationMinutes: input.durationMinutes,
        price_piasters: frozen?.total_piasters ?? amounts.total_piasters,
      },
    });
    if (!moved) throw this.#refused(ids, 'not_awaiting_offer');
    // 006:T079 (SRS DEC-183): a report of the late offer, or the sweep's item, ends with it.
    await store.withdrawItems(tx, enrollment.id);
    if (times.removed.length > 0) await this.#removeTimes(tx, ids, times.removed, now);
    // After the removal, so the one-per-day index reads the kept days only (rule 95).
    if (swaps.length > 0) await this.#swapTimes(tx, ids, placed, swaps, now);
    // 006:T040 (§H 52 (2), Q-d1 (a)): after both, so the first kept time is the enrollment's own.
    await this.#moveFirstTime(
      tx,
      ids,
      enrollment.slotId,
      firstKeptOf(times.current, times.removed, swaps),
    );
    // 006:T049 (SRS DEC-140): the offer's notes are the pair's from now on; its own copy stays.
    await writePairNotes(tx, store, enrollment, input.assessmentNotes, now);
    await store.recordOffered(tx, enrollment.id, now);
    this.#dependencies.log.info({ ...ids, reason: 'offered' }, 'A programme offer was sent');
    return {
      answer: {
        ...(frozen === null
          ? {
              total_piasters: amounts.total_piasters,
              sessionPrice_piasters: amounts.sessionPrice_piasters,
            }
          : {
              // The teacher's expected share, never the price (FR-808).
              total_piasters: frozen.expectedShare_piasters,
              sessionPrice_piasters: perSession(frozen.expectedShare_piasters, input.sessionCount),
              expectedShare_piasters: frozen.expectedShare_piasters,
            }),
        monthCount: amounts.monthCount,
      },
      studentUserId: enrollment.studentUserId,
    };
  }

  /**
   * The programme's prices, read under the teacher's lock: the booking's dollars (006:T068), the
   * package's on an older enrollment. `price_piasters` stays the package's: it is written only where
   * nothing was frozen in dollars, a programme of before the country batch, which has no booked price.
   */
  async #priceFor(
    tx: Transaction,
    enrollment: OfferEnrollment,
    minutes: ProgrammeOfferInput['durationMinutes'],
  ): Promise<{
    readonly price_piasters: Piasters;
    /** 006:T060: the package's dollars, none on one from before them. */
    readonly usdPrices: ProgrammeUsdPriceRow | null | undefined;
  }> {
    const pkg = await this.#store.packageOf(tx, enrollment.teacherUserId, enrollment.packageId);
    // A programme's enrollment was booked on a programme package (R-504), never edited back (R-503).
    if (pkg === null || !pkg.isProgramme) {
      throw new Error('programme.offer: a programme whose package has no programme prices');
    }
    return {
      price_piasters: priceForLength(pkg.prices, minutes),
      usdPrices: offerDollarsOf(enrollment, pkg),
    };
  }

  /**
   * 006:T040 (SRS DEC-121; FR-771; the owner's §A 2, «يشيل بس»): the enrollment's current times, read
   * under its lock (`enrollments.slot_id` alone with no `enrollment_slots` row), split into those the
   * offer keeps and those it removes. A removal or a swap names only a time the enrollment holds
   * (`time_not_held`), and the offer keeps at least one (`times_all_removed`). The booking's first
   * time may be removed or swapped (owner-decisions §H 52 (2), Q-d1 (a)): `#moveFirstTime` then
   * moves `enrollments.slot_id`. `current` is in the student's order, for the first kept time.
   */
  async #keptTimes(
    tx: Transaction,
    enrollment: OfferEnrollment,
    named: { readonly removed: readonly string[]; readonly swapped: readonly string[] },
    ids: OfferIds,
  ): Promise<{
    readonly current: readonly string[];
    readonly kept: readonly string[];
    readonly removed: readonly string[];
  }> {
    const read = await this.#store.timesOf(tx, enrollment.id);
    const current = read.length === 0 ? [enrollment.slotId] : read;
    const left = [...named.removed, ...named.swapped];
    if (left.some((slotId) => !current.includes(slotId))) {
      throw this.#refused(ids, 'time_not_held');
    }
    const kept = current.filter((slotId) => !named.removed.includes(slotId));
    if (kept.length === 0) throw this.#refused(ids, 'times_all_removed');
    return { current, kept, removed: current.filter((slotId) => named.removed.includes(slotId)) };
  }

  /**
   * 006:T040 (owner-decisions §H 45, the owner's «تمام موافق» of 2026-12-03; SRS DEC-121, FR-766):
   * the times the offer keeps as slots, each swapped one replaced by its new time, read under the new
   * slots' locks. A new time is one of the teacher's own active regular times
   * (`swap_time_not_offered`; make-up times are another table and never one), in the kept times' zone
   * (`weekly_times_mixed_zones`, ADR 0028 D5), on a day no other kept time is on, read as the slots'
   * stored day (`weekly_times_same_day`), and used by no hold or enrollment now (`SLOT_TAKEN` with
   * its id). Each refusal is logged once with the ids and its cause.
   */
  async #swapTargets(
    tx: Transaction,
    enrollment: OfferEnrollment,
    kept: readonly string[],
    swaps: readonly { readonly fromSlotId: string; readonly toSlotId: string }[],
    ids: OfferIds,
    now: Date,
  ): Promise<readonly SlotRow[]> {
    const store = this.#store;
    const owned =
      swaps.length === 0 ? [] : await store.teacherSlotsOf(tx, enrollment.teacherUserId);
    const placed: SlotRow[] = [];
    // One read at a time on the one transaction, the times being few (seven at most).
    for (const slotId of kept) {
      const swap = swaps.find(({ fromSlotId }) => fromSlotId === slotId);
      if (swap === undefined) {
        const slot = await store.readSlot(tx, slotId);
        // `enrollments.slot_id` and `enrollment_slots.slot_id` are foreign keys to the slot (ERD).
        if (slot === null) throw new Error('programme.offer: an enrollment without its slot');
        placed.push(slot);
        continue;
      }
      const slot = owned.find(({ id }) => id === swap.toSlotId);
      if (slot === undefined || !slot.isActive) throw this.#refused(ids, 'swap_time_not_offered');
      placed.push(slot);
    }
    if (swaps.length === 0) return placed;
    const isNew = (slot: SlotRow) => swaps.some(({ toSlotId }) => toSlotId === slot.id);
    if (new Set(placed.map(({ timezone }) => timezone)).size > 1) {
      throw this.#refused(ids, 'weekly_times_mixed_zones');
    }
    const sameDay = placed.some(
      (slot, index) =>
        isNew(slot) &&
        placed.some((other, at) => at !== index && other.dayOfWeek === slot.dayOfWeek),
    );
    if (sameDay) throw this.#refused(ids, 'weekly_times_same_day');
    const release: SlotRelease = { ...this.#occupancyReads(), now: () => now };
    for (const slot of placed.filter(isNew).sort((one, other) => (one.id < other.id ? -1 : 1))) {
      if (await store.slotInUse(tx, slot.id, release)) {
        this.#dependencies.log.info(
          { ...ids, slotId: slot.id, reason: 'slot_taken' },
          'A programme offer was refused',
        );
        throw markRefusalLogged(
          new DomainError('SLOT_TAKEN', undefined, {
            details: [{ path: 'slotId', code: slot.id }],
          }),
        );
      }
    }
    return placed;
  }

  /** What booking's occupancy reads only when it needs it. */
  #occupancyReads(): OccupancyReads {
    const { settings } = this.#dependencies;
    return {
      bufferWeeks: () => settings.read(SLOT_RELEASE_BUFFER_SETTING, slotReleaseBufferWeeks),
      windowDays: windowDaysOf(settings),
    };
  }

  /**
   * 006:T040 (the review of 2026-12-03, the coordinator's item 1): each swapped-in time (`fresh`)
   * against both parties' own bookings, as a booking's times are (`session-overlap.service`,
   * FR-BOOK-5): its share of the offer's sessions, ⌈count ÷ N⌉ over the kept times, from its first
   * occurrence the lead after each of `from` (the offer and its pay-by: the first payment starts
   * within them), each resolved on its own date (R-TIME-2); one read of the busy times over every
   * run, under the locks this offer holds. A time a party is busy on is refused `SLOT_TAKEN` with its
   * id, logged. 006:T048 (SRS DEC-139; FR-799): and each time shorter than the length (`short`) over
   * the minutes it adds in those same weeks: the teacher's other weekly times and make-up times
   * (`blockOf`) and either party's bookings; the first not free is refused `time_cannot_stretch`.
   */
  async #holdTheLessons(
    tx: Transaction,
    enrollment: OfferEnrollment,
    { placed, fresh, short }: Readonly<Record<'placed' | 'fresh' | 'short', readonly SlotRow[]>>,
    run: Pick<ProgrammeOfferInput, 'durationMinutes' | 'sessionCount'> & {
      readonly from: readonly [Date, ...Date[]];
    },
    ids: OfferIds,
  ): Promise<void> {
    const { durationMinutes } = run;
    const perTime = Math.ceil(run.sessionCount / placed.length);
    const leadHours = await this.#dependencies.settings.read(
      FIRST_SESSION_LEAD_SETTING,
      firstSessionLeadHours,
    );
    const runs = placed
      .filter((slot) => fresh.includes(slot) || short.includes(slot))
      .toSorted((one, other) => (one.id < other.id ? -1 : 1))
      .map((slot) => ({
        slot,
        sessions: run.from.flatMap((instant) =>
          lessonsFrom(slot, durationMinutes, instant, { leadHours, count: perTime }),
        ),
      }));
    const busy = await this.#store.busyTimesOf(
      tx,
      { studentUserId: enrollment.studentUserId, teacherUserId: enrollment.teacherUserId },
      windowOfRuns(runs.map(({ sessions }) => sessions)),
      enrollment.id,
    );
    const overlapping = runs.find(
      ({ slot, sessions }) =>
        fresh.includes(slot) &&
        overlapsAny(
          firstMinutesOf(sessions, Math.min(durationMinutes, slot.durationMinutes)),
          busy,
        ),
    );
    if (overlapping !== undefined) {
      this.#dependencies.log.info(
        { ...ids, slotId: overlapping.slot.id, reason: 'session_overlap' },
        'A programme offer was refused',
      );
      throw markRefusalLogged(
        new DomainError('SLOT_TAKEN', undefined, {
          details: [{ path: 'slotId', code: overlapping.slot.id }],
        }),
      );
    }
    if (short.length === 0) return;
    const week = await this.#store.teacherWeekOf(
      tx,
      enrollment.teacherUserId,
      enrollment.id,
      this.#occupancyReads(),
    );
    const stuck = runs.find(
      ({ slot, sessions }) =>
        short.includes(slot) &&
        (blockOf(week, { slot, durationMinutes, own: placed, weeks: sessions, at: run.from[0] }) !==
          null ||
          overlapsAny(addedMinutesOf(sessions, slot.durationMinutes), busy)),
    );
    if (stuck !== undefined) throw this.#refused(ids, 'time_cannot_stretch', stuck.slot.id);
  }

  /**
   * 006:T040 (§H 45): the swaps written under the enrollment's and the new slots' locks, each old
   * time freed at once and each new one held from the offer, with one line of ids and a reason.
   * Every old time was read current under the enrollment's lock, so each row moves.
   */
  async #swapTimes(
    tx: Transaction,
    ids: OfferIds,
    placed: readonly SlotRow[],
    swaps: readonly { readonly fromSlotId: string; readonly toSlotId: string }[],
    at: Date,
  ): Promise<void> {
    const written: OfferSwap[] = swaps.map(({ fromSlotId, toSlotId }) => {
      const slot = placed.find(({ id }) => id === toSlotId);
      if (slot === undefined) throw new Error('programme.offer: a swap without its new time');
      return { fromSlotId, toSlotId, dayOfWeek: slot.dayOfWeek };
    });
    const moved = await this.#store.swapTimes(tx, ids.enrollmentId, written, at);
    if (moved !== swaps.length) {
      throw new Error('programme.offer: a current weekly time read under its lock did not move');
    }
    this.#dependencies.log.info(
      {
        ...ids,
        swaps: swaps.map(({ fromSlotId, toSlotId }) => ({ fromSlotId, toSlotId })),
        reason: 'times_swapped',
      },
      'A programme offer swapped weekly times',
    );
  }

  /**
   * 006:T040 (FR-771): the removed times freed at once (`replaced_at` at the offer's instant, no
   * `held_until_at`), under the enrollment's lock, with one line of ids and a reason. Every one named
   * was read current under that lock, so each row moves.
   */
  async #removeTimes(
    tx: Transaction,
    ids: OfferIds,
    slotIds: readonly string[],
    at: Date,
  ): Promise<void> {
    const moved = await this.#store.removeTimes(tx, ids.enrollmentId, slotIds, at);
    if (moved !== slotIds.length) {
      throw new Error('programme.offer: a current weekly time read under its lock did not move');
    }
    this.#dependencies.log.info(
      { ...ids, slotIds, reason: 'times_removed' },
      'A programme offer removed weekly times',
    );
  }

  /**
   * 006:T040 (owner-decisions §H 52 (2), Q-d1 (a); ADR 0028 D1's note of 2026-12-03): when the offer
   * removed or swapped the booking's first time, `enrollments.slot_id` moves to the first kept time,
   * under the enrollment's lock, freeing the old slot at once, with one line of ids and a reason.
   * The column was read under that lock, so it moves.
   */
  async #moveFirstTime(
    tx: Transaction,
    ids: OfferIds,
    firstSlotId: string,
    firstKept: string,
  ): Promise<void> {
    if (firstKept === firstSlotId) return;
    if (!(await this.#store.moveFirstTime(tx, ids.enrollmentId, firstSlotId, firstKept))) {
      throw new Error('programme.offer: the first weekly time read under its lock did not move');
    }
    this.#dependencies.log.info(
      { ...ids, fromSlotId: firstSlotId, toSlotId: firstKept, reason: 'first_time_moved' },
      'A programme offer moved the first weekly time',
    );
  }

  /** A refusal, its one line logged (FR-733); 006:T048: with the weekly time it names. */
  #refused(ids: OfferIds, refusal: ProgrammeOfferRefusal, slotId?: string): DomainError {
    this.#dependencies.log.info(
      { ...ids, ...(slotId === undefined ? {} : { slotId }), reason: refusal },
      'A programme offer was refused',
    );
    return markRefusalLogged(
      new DomainError('CONFLICT', undefined, {
        details: [
          { path: 'cause', code: refusal },
          ...(slotId === undefined ? [] : [{ path: 'slotId', code: slotId }]),
        ],
      }),
    );
  }
}

/**
 * 006:T049: the pair's notes locked and read again under the lock; null while there are none. A
 * caller that writes the first ones holds both accounts, so none appear before it does.
 */
export async function lockedPairNotes(
  tx: Transaction,
  store: Pick<PairNotesStore, 'pairNotesOf' | 'lockNotes'>,
  { studentUserId, teacherUserId, track }: NotesPair,
): Promise<PairNotes | null> {
  const pair: NotesPair = { studentUserId, teacherUserId, track };
  const seen = await store.pairNotesOf(tx, pair);
  if (seen === null) return null;
  await store.lockNotes(tx, seen.id);
  return store.pairNotesOf(tx, pair);
}

/** 006:T049: a different text in place of the pair's, both recorded; the row is locked. */
async function replacePairNotes(
  tx: Transaction,
  store: PairNotesStore,
  standing: PairNotes,
  text: string,
  at: Date,
): Promise<void> {
  await store.updatePairNotes(tx, standing.id, text, at);
  await store.recordNotesEdit(tx, {
    notesId: standing.id,
    oldText: standing.text,
    oldHiddenAt: standing.hidden?.at ?? null,
    newText: text,
    editedAt: at,
  });
}

/** 006:T049: an offer's notes as the pair's, the first ones or in place of a different text. */
async function writePairNotes(
  tx: Transaction,
  store: PairNotesStore,
  pair: NotesPair,
  text: string,
  at: Date,
): Promise<void> {
  const standing = await lockedPairNotes(tx, store, pair);
  if (standing === null) {
    const { studentUserId, teacherUserId, track } = pair;
    const notesId = await store.insertPairNotes(
      tx,
      { studentUserId, teacherUserId, track },
      text,
      at,
    );
    await store.recordNotesEdit(tx, {
      notesId,
      oldText: null,
      oldHiddenAt: null,
      newText: text,
      editedAt: at,
    });
    return;
  }
  if (standing.text !== text) await replacePairNotes(tx, store, standing, text, at);
}

/** An approved teacher whose account is active, read under the account's lock. */
function isActiveTeacher(standing: Awaited<ReturnType<typeof readStanding>>): boolean {
  return (
    standing?.accountStatus === 'active' && standing.teacher?.verificationStatus === 'approved'
  );
}

// ---------------------------------------------------------------------------------------------
// 006:T008 (FR-706, FR-706a, FR-706b, FR-709; R-505, R-508, R-510, R-513; Q-2 (a), Q-3 (a) amended;
// contracts/app-surface.md `programme.cancel`): the student's cancellation and the windows' step.
//
// THE CANCELLATION (`programme.cancel`, `offer_declined`). The student's, before any payment of the
// rest: the programme `awaiting_offer` or `offered`. Keyed (`programme.cancel`). The programme read
// once with no lock for its student, anyone else NOT_FOUND as an unknown id; then the programme's row
// and the enrollment's (kernel.md's order), read again under them; then booking's own end
// (`endProgramme`): the enrollment `cancelled` `offer_declined`, what is left of it cancelled, its
// event, and the close hook, which withdraws an open item (a `pay_blocked` one among them, FR-706b)
// and calls payments' card entry. The fee is kept (DEC-94). Refused `CONFLICT` with the cause, nothing
// written, one line: `rest_paid` once the rest is paid (`active`, `paused`), `closed` once closed or
// the enrollment no longer `confirmed`, and (PR #158 r1 Follow-up 1 (a), the owner, «صلح ومتابعة أ»;
// FR-BOOK-15, «after the assessment») `assessment_not_settled` until session 1's outcome chain
// (sessions' `assessmentOutcome`, read as the windows' step reads it) is consumed, `done` or
// `student_no_show`: still to come, waiting for a make-up, or ended with no assessment held; and
// (006:T015, PR #158 r2 Follow-up 1, Q-8 (a)) `payment_processing` while a programme order of the
// enrollment is payable, or paid and not yet processed by the confirm step (payments'
// `checkoutOrdersAmong`, handed in as `orders`, its rows locked after the enrollment's).
// 006:T083 (SRS DEC-199): `offer_late` while the offer is awaited past its due instant, to one who paid
// the assessment's fee: the cancellation keeps it, the report of the late offer gives it back. One with
// nothing paid cancels at any time; a carried fee is then free for another package (T080).
// `enrollment` to both parties after the commit.
//
// THE WINDOWS' STEP (R-508's step 1, for T015's `advance-programmes`). One programme in a transaction
// of its own, under its row lock: the teacher's `users` row key-shared first (an item's insert
// key-shares it through its foreign key, and `programme.offer` and `programme.request` take that row
// `FOR UPDATE` before the programme, kernel.md, 006:T008's row), then the programme's row, then the
// enrollment's; read again under them, a programme whose enrollment is not `confirmed` is left alone,
// and (006:T015, R-508, N-1) so is one with an open `teacher_suspended` or `student_suspended` case.
// - `awaiting_offer`: the deadline derived from session 1's outcome chain and the latest extension
//   (`noOfferStep`), written when it changed (Q-3 (a) amended); the `no_offer` item once per deadline.
// - `offered`: past `pay_by_at` with no `pay_blocked` item open, payments' «unverified in live mode»
//   read at that instant (FR-706b); the `pay_blocked` item once per deadline, or the lapse
//   (`offer_lapsed`, through `endProgramme`) (`payWindowStep`). 006:T015 («pending», A-1; Q-8 (a)):
//   neither while a programme order is payable, or paid and not yet processed by the confirm step
//   (payments' `checkoutOrdersAmong`, `orders`, its rows locked after the enrollment's).
// Each item and each lapse writes one info line of ids and the reason; `enrollment` to both parties
// after the commit on the transaction's bound publisher (none in a worker until T015 binds one).
// Double run (R-API-14): the second run reads the item open, or the programme closed, and does
// nothing.

/** What the cancellation reads, over booking's rows and sessions' entry. */
export interface ProgrammeCancelStore {
  programmeFactsOf(tx: Transaction, enrollmentId: string): Promise<ProgrammeFacts | null>;
  lockProgramme(tx: Transaction, enrollmentId: string): Promise<void>;
  lockEnrollment(tx: Transaction, enrollmentId: string): Promise<void>;
  /** 006:T029 (Q-s10 (a)): `waiting` while a claim holds, for at most `answerHours`. */
  assessmentOutcome(
    tx: Transaction,
    enrollmentId: string,
    answerHours: NotHeldAnswerHours,
  ): Promise<AssessmentOutcome>;
  /** 006:T083: the latest `no_offer` extension, which moves the offer's due instant. */
  lastExtendedAt(tx: Transaction, enrollmentId: string): Promise<Date | null>;
}

export const programmeCancelStore: ProgrammeCancelStore = {
  programmeFactsOf,
  lockProgramme: (tx, enrollmentId) => lockRows(tx, 'programmes', [enrollmentId]),
  lockEnrollment: (tx, enrollmentId) => lockRows(tx, 'enrollments', [enrollmentId]),
  assessmentOutcome: assessmentOutcomeHeld,
  lastExtendedAt: (tx, enrollmentId) => lastExtendedAt(tx, enrollmentId, 'no_offer'),
};

/** The states the student may cancel in: before any payment of the rest. */
const CANCELLABLE: ReadonlySet<ProgrammeState> = new Set(['awaiting_offer', 'offered']);

/**
 * 006:T015 («pending», A-1; PR #158 r2 Follow-up 1, Q-8 (a)): whether a programme order of the
 * enrollment is payable, or paid and not yet processed by the confirm step, in payments' answer.
 */
function orderPending(
  orders: ReadonlyMap<string, ProgrammePayOrders>,
  { enrollmentId }: { readonly enrollmentId: string },
): boolean {
  const own = orders.get(enrollmentId);
  return own !== undefined && (own.payable !== null || own.programmeProcessing);
}

/** `programme.cancel` (this section's head, THE CANCELLATION). */
export function cancelProgramme(
  studentUserId: string,
  { idempotencyKey, ...input }: ProgrammeActionInput,
  live: Pick<LivePublisher, 'afterCommit'>,
  dependencies: ProgrammeServiceDependencies,
): Promise<ProgrammeActionOutput> {
  const store = dependencies.cancelStore ?? programmeCancelStore;
  const ids = { studentUserId, enrollmentId: input.enrollmentId };
  const refused = (cause: ProgrammeCancelRefusal): DomainError => {
    dependencies.log.info({ ...ids, reason: cause }, 'A programme cancellation was refused');
    return markRefusalLogged(
      new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: cause }] }),
    );
  };
  return dependencies.idempotency.run(
    { scope: 'programme.cancel', key: idempotencyKey, actorId: studentUserId, input },
    async (tx) => {
      const seen = await store.programmeFactsOf(tx, input.enrollmentId);
      if (seen === null || seen.studentUserId !== studentUserId) throw new DomainError('NOT_FOUND');
      await store.lockProgramme(tx, seen.enrollmentId);
      await store.lockEnrollment(tx, seen.enrollmentId);
      const facts = await store.programmeFactsOf(tx, seen.enrollmentId);
      if (facts === null) throw new DomainError('NOT_FOUND');
      if (facts.status !== 'confirmed' || facts.state === 'closed') throw refused('closed');
      if (!CANCELLABLE.has(facts.state)) throw refused('rest_paid');
      // 006:T028 (FR-761): a programme with no assessment has none to settle.
      const basis = await offerBasisOf(facts, async () =>
        store.assessmentOutcome(tx, facts.enrollmentId, await answerHoursOf(dependencies.settings)),
      );
      if (basis.kind !== 'delivered' && basis.kind !== 'booked') {
        throw refused('assessment_not_settled');
      }
      const at = await (dependencies.clock ?? clockTimestamp)(tx);
      if (facts.state === 'awaiting_offer' && facts.assessmentKind === 'paid') {
        const window = offerWindowOf(
          basis,
          await store.lastExtendedAt(tx, facts.enrollmentId),
          await readOfferTiming(dependencies.settings),
        );
        // Late as `programme.reportLateOffer` reads it.
        if (window.delivered && at.getTime() > window.offerDueAt.getTime()) {
          throw refused('offer_late');
        }
      }
      if (dependencies.orders !== undefined) {
        if (orderPending(await dependencies.orders(tx, [facts.enrollmentId], at), facts)) {
          throw refused('payment_processing');
        }
      }
      const ended = await endProgramme(tx, facts.enrollmentId, 'offer_declined', {
        deleteProgrammeCard: dependencies.deleteProgrammeCard ?? noProgrammeCardYet,
        paidAdditions: dependencies.paidAdditions,
        log: dependencies.log,
        ...(dependencies.clock === undefined ? {} : { clock: dependencies.clock }),
        ...(dependencies.end === undefined ? {} : { end: dependencies.end }),
      });
      if (!ended) throw refused('closed');
      live.afterCommit([facts.studentUserId, facts.teacherUserId], {
        type: 'enrollment',
        enrollmentId: facts.enrollmentId,
      });
      return { ok: true as const };
    },
  );
}

/** 006:T079: the step's list carries a push's queueing only, never an event. */
const NOTHING_PUBLISHED = { warn: () => undefined };

/** What one programme's windows' step did. */
export type WindowStepOutcome =
  | 'none'
  | 'no_offer_raised'
  | 'pay_blocked_raised'
  | 'lapsed'
  // 006:T079 (SRS DEC-183): the teacher told, or an item of an assessment to be held again ended.
  | 'offer_requested'
  | 'offer_late'
  | 'no_offer_withdrawn';

/** The windows' step for T015's sweep (this section's head, THE WINDOWS' STEP). */
export interface ProgrammeWindows {
  step(enrollmentId: string): Promise<WindowStepOutcome>;
}

/** The sweep's two items. */
type ItemKind = 'no_offer' | 'pay_blocked';

/** What the windows' step reads and writes, over booking's rows and the owners' entries. */
export interface ProgrammeWindowStore {
  programmeFactsOf(tx: Transaction, enrollmentId: string): Promise<ProgrammeFacts | null>;
  keyShareTeacher(tx: Transaction, teacherUserId: string): Promise<void>;
  lockProgramme(tx: Transaction, enrollmentId: string): Promise<void>;
  lockEnrollment(tx: Transaction, enrollmentId: string): Promise<void>;
  /** 006:T029 (Q-s10 (a)): `waiting` while a claim holds, for at most `answerHours`. */
  assessmentOutcome(
    tx: Transaction,
    enrollmentId: string,
    answerHours: NotHeldAnswerHours,
  ): Promise<AssessmentOutcome>;
  lastExtendedAt(tx: Transaction, enrollmentId: string): Promise<Date | null>;
  openRequestExists(tx: Transaction, enrollmentId: string, kind: ItemKind): Promise<boolean>;
  lastRequestAt(tx: Transaction, enrollmentId: string, kind: ItemKind): Promise<Date | null>;
  writeOfferDue(
    tx: Transaction,
    enrollmentId: string,
    offerDueAt: Date | null,
    offerClosesAt: Date | null,
  ): Promise<void>;
  insertItem(
    tx: Transaction,
    item: {
      readonly enrollmentId: string;
      readonly teacherUserId: string;
      readonly kind: ItemKind;
    },
  ): Promise<string>;
  /** 006:T079: whether the assessment is to be held again, a waiting claim aside. */
  heldAgainPending(tx: Transaction, enrollmentId: string): Promise<boolean>;
  withdrawItems(tx: Transaction, enrollmentId: string): Promise<unknown>;
  /** 006:T079: the push's instant, so neither is sent twice. */
  markOfferPush: MarkOfferPush;
  /** 006:T015 (R-508, N-1): moderation's open case of `reason`, read under the enrollment's lock. */
  openCaseOf(tx: Transaction, enrollmentId: string, reason: string): Promise<string | null>;
}

export const programmeWindowStore: ProgrammeWindowStore = {
  openCaseOf,
  programmeFactsOf,
  keyShareTeacher: (tx, teacherUserId) => keyShareRows(tx, 'users', [teacherUserId]),
  lockProgramme: (tx, enrollmentId) => lockRows(tx, 'programmes', [enrollmentId]),
  lockEnrollment: (tx, enrollmentId) => lockRows(tx, 'enrollments', [enrollmentId]),
  assessmentOutcome: assessmentOutcomeHeld,
  lastExtendedAt: (tx, enrollmentId) => lastExtendedAt(tx, enrollmentId, 'no_offer'),
  openRequestExists,
  lastRequestAt,
  writeOfferDue,
  insertItem: (tx, { enrollmentId, teacherUserId, kind }) =>
    insertRequest(tx, { enrollmentId, teacherUserId, kind }),
  heldAgainPending: async (tx, enrollmentId) =>
    (await assessmentOutcome(tx, enrollmentId)).kind === 'waiting',
  withdrawItems: (tx, enrollmentId) => withdrawOpenRequests(tx, [enrollmentId]),
  markOfferPush,
};

/** What the windows' step is built over (T015 binds it in the worker). */
export interface ProgrammeWindowDependencies {
  readonly transactions: Transactions;
  readonly settings: SettingsReader;
  /** Payments' «unverified in live mode» (`createProgrammePayee`), handed in. */
  readonly payee: {
    unverifiedInLiveMode(tx: Transaction, teacherUserId: string): Promise<boolean>;
  };
  readonly deleteProgrammeCard: DeleteProgrammeCard;
  /** 006:T057: payments' additions on paid orders; where none is bound a discount's use is kept. */
  readonly paidAdditions?: ProgrammeCloseDependencies['paidAdditions'];
  /**
   * 006:T015 («pending», A-1; Q-8 (a)): payments' `checkoutOrdersAmong`, read past `pay_by_at`
   * under the enrollment's lock: a payable or paid, unconfirmed programme order holds the lapse.
   */
  readonly orders: CheckoutOrdersAmong;
  readonly log: ProgrammeLog;
  /** 006:T079 (SRS DEC-183): the teacher's two pushes; none where a caller binds none. */
  readonly offerNotices?: AwaitedOfferNotices | undefined;
  /** The database's clock on the transaction (`clock_timestamp()`). */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  readonly store?: ProgrammeWindowStore;
  readonly end?: ProgrammeEndStore;
}

/** 006:T015 (R-508, analyze N-1; PR #153 r1 Minor 2): the cases a suspension pauses the sweep with. */
export const SWEEP_SUSPENSIONS = ['teacher_suspended', 'student_suspended'] as const;

/** Whether a suspension case is open on the enrollment, one query at a time on the transaction. */
async function suspensionOpen(
  tx: Transaction,
  enrollmentId: string,
  openCase: (tx: Transaction, enrollmentId: string, reason: string) => Promise<string | null>,
): Promise<boolean> {
  for (const reason of SWEEP_SUSPENSIONS) {
    if ((await openCase(tx, enrollmentId, reason)) !== null) return true;
  }
  return false;
}

/** The windows' step over `dependencies` (this section's head, THE WINDOWS' STEP). */
export function createProgrammeWindows(
  dependencies: ProgrammeWindowDependencies,
): ProgrammeWindows {
  const store = dependencies.store ?? programmeWindowStore;
  const clock = dependencies.clock ?? clockTimestamp;

  const awaitingOffer = async (
    tx: Transaction,
    facts: ProgrammeFacts,
    now: Date,
    live: LivePublisher,
  ): Promise<WindowStepOutcome> => {
    const timing = await readOfferTiming(dependencies.settings);
    // 006:T028 (FR-761): a programme with no assessment counts from its booking.
    const outcome = await offerBasisOf(facts, async () =>
      store.assessmentOutcome(tx, facts.enrollmentId, await answerHoursOf(dependencies.settings)),
    );
    const extendedAt = await store.lastExtendedAt(tx, facts.enrollmentId);
    const openItem = await store.openRequestExists(tx, facts.enrollmentId, 'no_offer');
    const lastItemAt = await store.lastRequestAt(tx, facts.enrollmentId, 'no_offer');
    const counted = { outcome, extendedAt, now, ...timing };
    const step = noOfferStep({ ...counted, openItem, lastItemAt });
    if (
      step.offerDueAt?.getTime() !== facts.offerDueAt?.getTime() ||
      step.offerClosesAt?.getTime() !== facts.offerClosesAt?.getTime()
    ) {
      await store.writeOfferDue(tx, facts.enrollmentId, step.offerDueAt, step.offerClosesAt);
    }
    // 006:T079: the item was about an offer on the assessment now to be held again.
    if (
      openItem &&
      outcome.kind === 'waiting' &&
      (await store.heldAgainPending(tx, facts.enrollmentId))
    ) {
      await store.withdrawItems(tx, facts.enrollmentId);
      return 'no_offer_withdrawn';
    }
    // 006:T079 (`programmes.rules.ts`, THE TEACHER'S TWO PUSHES).
    const { offerNotices: notices } = dependencies;
    const push =
      notices === undefined
        ? null
        : offerPushOf({
            ...counted,
            askedAt: facts.offerAskedAt,
            remindedAt: facts.offerRemindedAt,
          });
    if (notices !== undefined && push !== null) {
      await tellTeacher(tx, facts, { push, at: now }, { notices, live, mark: store.markOfferPush });
    }
    if (step.raise) {
      await store.insertItem(tx, { ...facts, kind: 'no_offer' });
      return 'no_offer_raised';
    }
    if (push === null) return 'none';
    return push === 'ask' ? 'offer_requested' : 'offer_late';
  };

  const offeredUnpaid = async (
    tx: Transaction,
    facts: ProgrammeFacts,
    now: Date,
  ): Promise<WindowStepOutcome> => {
    // `pay_by_at` is set with the offer (R-505; rule 76 sets `offered_at` in `offered`).
    if (facts.payByAt === null) throw new Error('advance-programmes: an offer without pay_by_at');
    if (!payByPassed(now, facts.payByAt)) return 'none';
    // 006:T015 («pending», A-1; Q-8 (a)): a first payment under way, or paid and not yet processed.
    if (orderPending(await dependencies.orders(tx, [facts.enrollmentId], now), facts)) {
      return 'none';
    }
    const openItem = await store.openRequestExists(tx, facts.enrollmentId, 'pay_blocked');
    const step = payWindowStep({
      now,
      payByAt: facts.payByAt,
      openItem,
      lastItemAt: await store.lastRequestAt(tx, facts.enrollmentId, 'pay_blocked'),
      // Read only when it decides: past `pay_by_at` with no item open (FR-706b, «at that instant»).
      unverifiedInLiveMode:
        !openItem && (await dependencies.payee.unverifiedInLiveMode(tx, facts.teacherUserId)),
    });
    if (step === 'raise_pay_blocked') {
      await store.insertItem(tx, { ...facts, kind: 'pay_blocked' });
      return 'pay_blocked_raised';
    }
    if (step === 'none') return 'none';
    const lapsed = await endProgramme(tx, facts.enrollmentId, 'offer_lapsed', {
      deleteProgrammeCard: dependencies.deleteProgrammeCard,
      paidAdditions: dependencies.paidAdditions,
      log: dependencies.log,
      clock,
      ...(dependencies.end === undefined ? {} : { end: dependencies.end }),
    });
    return lapsed ? 'lapsed' : 'none';
  };

  return {
    step: async (enrollmentId) => {
      // 006:T079: the step's own after-commit list, for the push it may record (R-409).
      let list = new RequestLive(unboundBus, NOTHING_PUBLISHED);
      const done = await dependencies.transactions.run(async (tx): Promise<WindowStepOutcome> => {
        list = new RequestLive(unboundBus, NOTHING_PUBLISHED);
        const seen = await store.programmeFactsOf(tx, enrollmentId);
        if (seen === null) return 'none';
        await store.keyShareTeacher(tx, seen.teacherUserId);
        await store.lockProgramme(tx, enrollmentId);
        await store.lockEnrollment(tx, enrollmentId);
        const facts = await store.programmeFactsOf(tx, enrollmentId);
        if (facts?.status !== 'confirmed') return 'none';
        // 006:T015 (R-508, N-1): a suspension pauses; read again under the locks the sweep chose by.
        if (await suspensionOpen(tx, enrollmentId, store.openCaseOf)) return 'none';
        const now = await clock(tx);
        let outcome: WindowStepOutcome = 'none';
        if (facts.state === 'awaiting_offer') outcome = await awaitingOffer(tx, facts, now, list);
        if (facts.state === 'offered') outcome = await offeredUnpaid(tx, facts, now);
        if (outcome !== 'none') {
          dependencies.log.info({ enrollmentId, reason: outcome }, 'A programme window acted');
          publisherOn(tx)?.afterCommit([facts.studentUserId, facts.teacherUserId], {
            type: 'enrollment',
            enrollmentId,
          });
        }
        return outcome;
      });
      // A transaction that rolled back threw above, its push never queued.
      list.flush();
      return done;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 006:T009: the first payment's checks (this file's head, THE FIRST PAYMENT).

/** What `programme.pay` creates its order from, read and checked under the locks (R-509). */
export interface ProgrammePayTarget {
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  readonly track: 'recitation' | 'ijazah_track';
  /** The offer + `programme_pay_rest_hours`: the order expires no later (R-509). */
  readonly payByAt: Date;
  /** The offer's count N, the assessment left out (R-501). */
  readonly offerSessionCount: number;
  /** 006:T040 (owner-decisions §H 52 (1); SRS DEC-122): the enrollment's current weekly times. */
  readonly weeklyTimes: number;
  /** The offer's total, N × the session price (R-506). */
  readonly total_piasters: Piasters;
  /**
   * 006:T026 (B-FA; W-1 (b), the owner, 2026-12-01; FR-746, FR-748): how the assessment was taken
   * (the fee 0 for `free` and `none`) and the programme's rates, every later order's (no
   * assessment order read for them).
   */
  readonly assessmentKind: AssessmentKind;
  /** 006:T080 (SRS DEC-186): the earlier enrollment whose assessment's fee it carries, or none. */
  readonly feeFrom?: string | null;
  readonly rates: ProgrammeRates;
}

/**
 * One enrollment's orders as a first payment reads them: `HeldOrders`, and (PR #158 r1 Major 1)
 * whether a programme order (`rest_in_full`, `instalment`) is paid and not yet processed by the
 * confirm step (`confirmed_at` NULL): the earlier payment «still being processed» (FR-BOOK-12).
 */
export interface ProgrammePayOrders extends HeldOrders {
  readonly programmeProcessing: boolean;
}

/**
 * Payments' answer for the enrollments a first payment touches, on the caller's transaction
 * holding their locks; it locks their orders after them (T005): each one's last payable order,
 * whether one is paid, and whether a programme order is paid and not yet confirmed.
 */
export type CheckoutOrdersAmong = (
  tx: Transaction,
  enrollmentIds: readonly string[],
  at: Date,
) => Promise<ReadonlyMap<string, ProgrammePayOrders>>;

/** What the check reads and locks, over booking's rows and moderation's entry. */
export interface ProgrammePayStore {
  payEnrollmentOf(tx: Transaction, enrollmentId: string): Promise<PayEnrollment | null>;
  lockRows(tx: Transaction, table: LockedTable, ids: readonly string[]): Promise<void>;
  ownActiveHold(tx: Transaction, studentUserId: string): Promise<HeldRow | null>;
  activeHoldsByIds(tx: Transaction, ids: readonly string[]): Promise<readonly HeldRow[]>;
  openCaseOf(tx: Transaction, enrollmentId: string, reason: string): Promise<string | null>;
  /** 003:T144: whether the pair's two declared genders differ. */
  gendersDiffer: typeof gendersDiffer;
  /** The database's clock on the transaction (`clock_timestamp()`). */
  clock(tx: Transaction): Promise<Date>;
  /** 006:T060: a renewal's total written again, priced for another country. */
  writeOfferTotal: WriteTotal;
}

export const programmePayStore: ProgrammePayStore = {
  payEnrollmentOf,
  writeOfferTotal,
  lockRows,
  ownActiveHold,
  activeHoldsByIds,
  openCaseOf,
  gendersDiffer,
  clock: clockTimestamp,
};

/** The suspensions a first payment waits out (PR #153 r1 Minor 2): a suspension pauses. */
const PAY_SUSPENSIONS = SWEEP_SUSPENSIONS;

/** `programme.pay`'s own refusals (contracts' `programmePayRefusal`), the check's part. */
type PayRefusal = Extract<
  ProgrammePayRefusal,
  'not_offered' | 'pay_by_passed' | 'party_suspended' | 'in_full_only' | 'gender_mismatch'
>;

/**
 * `programme.pay`'s check (this file's head, THE FIRST PAYMENT), run by payments' checkout before
 * the gateway and again on the record's transaction: the programme read with no lock for its
 * student (anyone else NOT_FOUND); then, in kernel.md's one order, both accounts, the student's
 * unexpired own hold, the programme, the enrollments (the programme's and the hold's), and, through
 * payments' `orders`, their orders; what it decides on read again under them, the instant the
 * database's clock.
 */
export async function checkedProgrammePay(
  tx: Transaction,
  {
    studentUserId,
    enrollmentId,
    plan,
    countryClaim,
    quotedTotal,
  }: {
    readonly studentUserId: string;
    readonly enrollmentId: string;
    /** 006:T028 (FR-753): the plan asked; a recitation offer is paid in full only. */
    readonly plan?: 'in_full' | 'monthly';
    /** 006:T056 (FR-805): the country the request claims, read for a renewal alone. */
    readonly countryClaim?: CountryClaim | null;
    /** 006:T060: the total the student saw, from an app that sends it. */
    readonly quotedTotal?: MoneyAmount;
  },
  dependencies: {
    readonly orders: CheckoutOrdersAmong;
    readonly log: ProgrammeLog;
    readonly store?: ProgrammePayStore;
    /** 006:T056: the country's check, pricing's; none bound, no refusal. */
    readonly countries?: Pick<PayableCountries, 'ofRequest'>;
    /** 006:T060: pricing's quotes; none bound, every offer is in pounds as before. */
    readonly quotes?: ProgrammeQuotes;
  },
): Promise<ProgrammePayTarget> {
  const store = dependencies.store ?? programmePayStore;
  const refused = (reason: PayRefusal | 'previous_checkout', error: DomainError): DomainError => {
    dependencies.log.info(
      { studentUserId, enrollmentId, reason },
      'A programme payment was refused',
    );
    return markRefusalLogged(error);
  };
  const cause = (reason: PayRefusal) =>
    refused(
      reason,
      new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: reason }] }),
    );
  const seen = await store.payEnrollmentOf(tx, enrollmentId);
  if (seen === null || seen.studentUserId !== studentUserId) throw new DomainError('NOT_FOUND');
  await store.lockRows(tx, 'users', [...new Set([studentUserId, seen.teacherUserId])].sort());
  // 003:T144: a gender corrected since the offer or the renewal opened, read under both accounts.
  if (await store.gendersDiffer(tx, seen)) throw cause('gender_mismatch');
  const at = await store.clock(tx);
  const heldEnrollment = await ownHeldEnrollment(tx, store, studentUserId, at);
  const enrollmentIds = [...new Set([enrollmentId, ...heldEnrollment])].sort();
  await store.lockRows(tx, 'programmes', [enrollmentId]);
  await store.lockRows(tx, 'enrollments', enrollmentIds);
  const programme = await store.payEnrollmentOf(tx, enrollmentId);
  if (programme === null || programme.studentUserId !== studentUserId) {
    throw new DomainError('NOT_FOUND');
  }
  if (programme.state !== 'offered' || programme.status !== 'confirmed' || !programme.payByAt) {
    throw cause('not_offered');
  }
  if (at.getTime() > programme.payByAt.getTime()) throw cause('pay_by_passed');
  // 006:T028 (B-FA; SRS DEC-116, FR-753; ERD §15 rule 92): recitation is paid in full only.
  if (programme.track === 'recitation' && plan === 'monthly') throw cause('in_full_only');
  // One query at a time on the one transaction (PR #156 r1 nit: pg's «already executing» warning).
  for (const reason of PAY_SUSPENSIONS) {
    if ((await store.openCaseOf(tx, enrollmentId, reason)) !== null) {
      throw cause('party_suspended');
    }
  }
  const orders = await dependencies.orders(tx, enrollmentIds, at);
  for (const held of heldEnrollment) {
    const standing = orders.get(held);
    if (standing?.paid === true) {
      throw refused('previous_checkout', previousCheckout(held, 'processing'));
    }
    if (standing?.payable) {
      const { expiresAt } = standing.payable;
      throw refused('previous_checkout', previousCheckout(held, 'payable', expiresAt));
    }
  }
  const own = orders.get(enrollmentId);
  if (own?.payable) {
    const { expiresAt } = own.payable;
    throw refused('previous_checkout', previousCheckout(enrollmentId, 'payable', expiresAt));
  }
  // PR #158 r1 Major 1: paid at the gateway, the confirm step not run yet (the programme still
  // `offered`), as the own hold's paid order above.
  if (own?.programmeProcessing === true) {
    throw refused('previous_checkout', previousCheckout(enrollmentId, 'processing'));
  }
  // 006:T056 (FR-805, FR-806): a renewal's payment alone; an offer after a held assessment is paid
  // whatever the country has become since, as a running programme's months are.
  // 006:T060: priced for the request's country, else its quote's, under the enrollment's lock; one with
  // no quote as before.
  const payer = { userId: studentUserId, claim: countryClaim ?? null };
  const renewal =
    programme.isRenewal === true
      ? await renewalToPay(
          tx,
          dependencies.quotes,
          payer,
          { enrollmentId, ratePercent: programme.rates.teacherSharePercent },
          store.writeOfferTotal,
        )
      : null;
  if (programme.isRenewal === true && renewal === null) {
    await dependencies.countries?.ofRequest(tx, payer);
  }
  // 006:T061 (the owner's decision 3): an app that sends no total has not shown the new price.
  if (quotedTotal !== undefined || renewal?.repriced === true) {
    const quote = renewal?.quote ?? (await dependencies.quotes?.quoteOf(tx, enrollmentId, 'offer'));
    if (quote != null) requireSeenTotal(quote, quotedTotal);
  }
  return {
    enrollmentId,
    studentUserId,
    teacherUserId: programme.teacherUserId,
    track: programme.track,
    payByAt: programme.payByAt,
    offerSessionCount: programme.offerSessionCount,
    weeklyTimes: programme.weeklyTimes,
    total_piasters: renewal === null ? programme.total_piasters : worthOf(renewal.quote),
    assessmentKind: programme.assessmentKind,
    feeFrom: programme.feeFrom ?? null,
    rates: programme.rates,
  };
}

/**
 * The enrollment of the student's own hold while it has not expired at `at`, its row locked and
 * read again (FR-BOOK-12); none for no hold, an expired one, or one with no enrollment yet.
 */
async function ownHeldEnrollment(
  tx: Transaction,
  store: Pick<ProgrammePayStore, 'ownActiveHold' | 'lockRows' | 'activeHoldsByIds'>,
  studentUserId: string,
  at: Date,
): Promise<string[]> {
  const own = await store.ownActiveHold(tx, studentUserId);
  if (own === null || own.expiresAt.getTime() <= at.getTime()) return [];
  await store.lockRows(tx, 'slot_holds', [own.id]);
  const [held] = await store.activeHoldsByIds(tx, [own.id]);
  if (held === undefined || held.expiresAt.getTime() <= at.getTime()) return [];
  return held.enrollmentId === null ? [] : [held.enrollmentId];
}

// ---------------------------------------------------------------------------------------------
// 006:T015 (FR-714, FR-717, FR-721; R-507, R-508, R-509; SRS DEC-110, DEC-113; B-P3's conflict
// check, Q-1 (a), Q-3 (a); Q-10 (a) adjusted): THE MONTHS, the sweep's steps on a paid programme
// (`active` or `paused`), for `advance-programmes`.
//
// THE SURVEY. One read with no lock (`survey`): the programme, its paid month's sessions, its weekly
// time and payments' answer of the month's orders, decided by `programmes.rules.ts`' `monthStepOf`:
// the steps that may act now (`item`, `retry`, `due`, `pause`, in that order; `due` also when the
// derived due point moved), and the month's automatic order the gateway is asked about on this
// minute (`inquiryDue`). The sweep asks (payments' `inquire`, never under a lock) before the steps.
//
// EACH STEP (`step`), a transaction of its own, in kernel.md's order: the teacher's `users` row
// key-shared (an item's insert key-shares it, as the windows' step), the programme's row, the
// enrollment's; read again under them; a programme whose enrollment is not `confirmed`, that is not
// `active` or `paused`, or that has an open `teacher_suspended` or `student_suspended` case (a
// suspension pauses, N-1) is left alone. Then the due point derived (Q-3 (a)) and written when it
// moved, payments' answer of the month's orders read under the enrollment's lock (every order's move
// takes it first), and the step's action decided again:
// - `withdraw_item` / `raise_item`: the `charge_unknown` item withdrawn, or opened once (Q-1 (a));
// - `failed`: the month's first failure written once (`first_failure_at`);
// - `due` / `retry`: payments' `record` writes the month's automatic order on this transaction
//   (`created`, no gateway id, expiring in `slot_hold_ttl_minutes`; or `failed`/`hard` with no payee
//   in live mode), and the programme its attempt (0: the failure and the retries cleared; n:
//   `retries_done` n); the gateway is called by the returned `charge`, which the sweep runs after the
//   commit, once, never under a lock (R-509);
// - `pause`: `paused` since the next occurrence's start, one `programme_paused` enrollment event on
//   the same transaction (FU-A1 (a)), and `enrollment` to both parties after the commit on the
//   transaction's bound publisher (N-15).
// One info line per action, ids and a reason only; nothing for no action.
// Double run (R-API-14): every step reads the state it moves from under the lock: a second run finds
// the order recorded, the failure written, the item open or withdrawn, or the programme paused, and
// does nothing; each write is a conditional update besides.

/** §3.14: the days after a soft-declined automatic charge it is retried on ([1, 3, 5, 7]). */
export const PROGRAMME_CHARGE_RETRY_DAYS_SETTING = 'programme_charge_retry_days';
/** §3.14 (DEC-113): the unanswered asks before the `charge_unknown` item (6). */
export const PROGRAMME_CHARGE_INQUIRY_TRIES_SETTING = 'programme_charge_inquiry_tries';
/** §3.14: the checkout's lifetime, an automatic order's and the asks' interval (10 minutes). */
const SLOT_HOLD_TTL_SETTING = 'slot_hold_ttl_minutes';

/**
 * Payments' answer of a programme's month `month` (its orders, and whether a card is saved), read
 * with no lock on the caller's transaction; under the step's enrollment lock, which every order's
 * move takes first, it cannot change before the commit. Handed in (booking imports no payments).
 */
export type MonthOrdersOf = (
  tx: Transaction,
  enrollmentId: string,
  month: number,
  at: Date,
) => Promise<MonthOrders>;

/** What the sweep hands payments for a month's automatic charge (payments' request's shape). */
export interface ProgrammeChargeRequest {
  readonly enrollmentId: string;
  readonly teacherUserId: string;
  readonly instalmentMonth: number;
  readonly attempt: number;
  readonly offerTotal_piasters: Piasters;
  readonly offerSessionCount: number;
  /** 006:T040 (owner-decisions §H 52 (1); SRS DEC-122): the enrollment's current weekly times. */
  readonly weeklyTimes: number;
  /** 006:T026 (W-1 (b)): how the assessment was taken, and the programme's rates (FR-746). */
  readonly assessmentKind: AssessmentKind;
  /** 006:T080 (SRS DEC-186): the earlier enrollment whose assessment's fee it carries, or none. */
  readonly feeFrom?: string | null;
  readonly rates: ProgrammeRates;
}

/** What payments' `record` wrote; `charge` is run once, after the step's commit. */
export type RecordedProgrammeCharge =
  | { readonly outcome: 'no_card' }
  | { readonly outcome: 'not_chargeable' }
  | { readonly outcome: 'refused'; readonly paymentId: string }
  | {
      readonly outcome: 'recorded';
      readonly paymentId: string;
      readonly charge: () => Promise<unknown>;
    };

/** Payments' automatic charge, as the sweep's steps record it (handed in). */
export interface ProgrammeCharges {
  record(tx: Transaction, request: ProgrammeChargeRequest): Promise<RecordedProgrammeCharge>;
}

/** What the month steps read and write, over booking's rows and the owners' entries. */
export interface ProgrammeMonthStore {
  programmeMonthOf(tx: Transaction, enrollmentId: string): Promise<ProgrammeMonthRow | null>;
  keyShareTeacher(tx: Transaction, teacherUserId: string): Promise<void>;
  lockProgramme(tx: Transaction, enrollmentId: string): Promise<void>;
  lockEnrollment(tx: Transaction, enrollmentId: string): Promise<void>;
  openCaseOf(tx: Transaction, enrollmentId: string, reason: string): Promise<string | null>;
  /** Sessions' entry: the enrollment's sessions with their months. */
  sessionsOf(tx: Transaction, enrollmentId: string): Promise<readonly MonthSession[]>;
  /** 006:T040: the current weekly times' slot ids (booking's `enrollmentTimes`), no lock. */
  timesOf(tx: Transaction, enrollmentId: string): Promise<readonly string[]>;
  readSlot(tx: Transaction, slotId: string): Promise<SlotRow | null>;
  openItemExists(tx: Transaction, enrollmentId: string): Promise<boolean>;
  lastItemAt(tx: Transaction, enrollmentId: string): Promise<Date | null>;
  insertItem(
    tx: Transaction,
    item: { readonly enrollmentId: string; readonly teacherUserId: string },
  ): Promise<string>;
  withdrawItem(tx: Transaction, enrollmentId: string): Promise<boolean>;
  writeNextDue(tx: Transaction, enrollmentId: string, nextDueAt: Date | null): Promise<void>;
  writeFirstFailure(tx: Transaction, enrollmentId: string, at: Date): Promise<boolean>;
  writeAttempt(tx: Transaction, enrollmentId: string, attempt: number): Promise<boolean>;
  writePaused(tx: Transaction, enrollmentId: string, pausedAt: Date): Promise<boolean>;
  /** FU-A1 (a): the pause's `programme_paused` row, on the pause's transaction. */
  recordPaused(tx: Transaction, enrollmentId: string, occurredAt: Date): Promise<void>;
}

export const programmeMonthStore: ProgrammeMonthStore = {
  programmeMonthOf,
  keyShareTeacher: (tx, teacherUserId) => keyShareRows(tx, 'users', [teacherUserId]),
  lockProgramme: (tx, enrollmentId) => lockRows(tx, 'programmes', [enrollmentId]),
  lockEnrollment: (tx, enrollmentId) => lockRows(tx, 'enrollments', [enrollmentId]),
  openCaseOf,
  sessionsOf: async (tx, enrollmentId) =>
    (await sessionsOfEnrollments(tx, [enrollmentId])).get(enrollmentId) ?? [],
  timesOf: programmeTimesStore.currentSlotIdsOf,
  readSlot,
  openItemExists: (tx, enrollmentId) => openRequestExists(tx, enrollmentId, 'charge_unknown'),
  lastItemAt: (tx, enrollmentId) => lastRequestAt(tx, enrollmentId, 'charge_unknown'),
  insertItem: (tx, { enrollmentId, teacherUserId }) =>
    insertRequest(tx, { enrollmentId, teacherUserId, kind: 'charge_unknown' }),
  withdrawItem: (tx, enrollmentId) => withdrawOpenItem(tx, enrollmentId, 'charge_unknown'),
  writeNextDue,
  writeFirstFailure,
  writeAttempt,
  writePaused,
  recordPaused: (tx, enrollmentId, occurredAt) =>
    recordEnrollmentEvents(tx, [{ kind: 'programme_paused', enrollmentId, occurredAt }]),
};

/** What the month steps are built over (`advance-programmes` in the worker). */
export interface ProgrammeMonthDependencies {
  readonly transactions: Transactions;
  readonly settings: SettingsReader;
  /** Payments' answer of the month's orders (handed in). */
  readonly orders: MonthOrdersOf;
  /** Payments' automatic charge's `record` (handed in). */
  readonly charges: ProgrammeCharges;
  readonly log: ProgrammeLog;
  /** The database's clock on the transaction (`clock_timestamp()`). */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  readonly store?: ProgrammeMonthStore;
}

/** The survey's answer (this section's head, THE SURVEY). */
export interface MonthSurvey {
  /** The month's automatic order the gateway is asked about on this minute; null for none. */
  readonly ask: string | null;
  /** The steps that may act now, in order. */
  readonly steps: readonly MonthStepKind[];
}

/** What a step did: its action, and the gateway's call to run after its commit, once. */
export interface MonthStepDone {
  readonly action: MonthAction['kind'] | 'none';
  readonly charge?: () => Promise<unknown>;
}

/** The month steps (this section's head). */
export interface ProgrammeMonths {
  survey(enrollmentId: string): Promise<MonthSurvey | null>;
  step(
    step: MonthStepKind,
    enrollmentId: string,
    context: { readonly askedNoAnswer: boolean },
  ): Promise<MonthStepDone>;
}

const MONTH_STEPS: readonly MonthStepKind[] = ['item', 'retry', 'due', 'pause'];

/** The settings the month steps read, once per step. */
interface MonthTerms {
  readonly retryDays: readonly number[];
  readonly ttlMinutes: number;
  readonly tries: number;
}

/** A programme the month steps act on: its enrollment `confirmed`, the programme paid. */
type SweptMonthRow = ProgrammeMonthRow & { readonly state: 'active' | 'paused' };

function swept(row: ProgrammeMonthRow): row is SweptMonthRow {
  return row.status === 'confirmed' && (row.state === 'active' || row.state === 'paused');
}

function sameInstant(one: Date | null, other: Date | null): boolean {
  return (one?.getTime() ?? null) === (other?.getTime() ?? null);
}

/** The month steps over `dependencies` (this section's head). */
export function createProgrammeMonths(dependencies: ProgrammeMonthDependencies): ProgrammeMonths {
  const store = dependencies.store ?? programmeMonthStore;
  const clock = dependencies.clock ?? clockTimestamp;
  const { settings, log } = dependencies;

  const termsOf = async (): Promise<MonthTerms> => {
    const [retryDays, ttlMinutes, tries] = await Promise.all([
      settings.read(PROGRAMME_CHARGE_RETRY_DAYS_SETTING, programmeChargeRetryDays),
      settings.read(SLOT_HOLD_TTL_SETTING, positiveWhole),
      settings.read(PROGRAMME_CHARGE_INQUIRY_TRIES_SETTING, positiveWhole),
    ]);
    return { retryDays, ttlMinutes, tries };
  };

  /** The month's facts on `tx`, with or without the step's locks; one query at a time. */
  const factsOf = async (
    tx: Transaction,
    row: SweptMonthRow,
    terms: MonthTerms,
    askedNoAnswer: boolean,
  ): Promise<MonthFacts> => {
    const now = await clock(tx);
    const sessions = await store.sessionsOf(tx, row.enrollmentId);
    const nextDueAt = nextDueOf({ ...row, sessions });
    let nextOccurrence: Date | null = null;
    if (nextDueAt !== null) {
      // 006:T040 (ADR 0028 D4; FR-773): the next occurrence of any current time; `enrollments.slot_id`
      // alone for an enrollment with no `enrollment_slots` row (a renewal's).
      const read = await store.timesOf(tx, row.enrollmentId);
      const slots: SlotRow[] = [];
      for (const slotId of read.length === 0 ? [row.slotId] : read) {
        const slot = await store.readSlot(tx, slotId);
        // `enrollments.slot_id` and `enrollment_slots.slot_id` are foreign keys to the slot (ERD).
        if (slot === null) throw new Error('advance-programmes: an enrollment without its slot');
        slots.push(slot);
      }
      nextOccurrence = nextOccurrenceOfAny(slots, row.timezone, nextDueAt);
    }
    const orders = await dependencies.orders(tx, row.enrollmentId, row.monthsPaid + 1, now);
    const open = await store.openItemExists(tx, row.enrollmentId);
    const lastAt = await store.lastItemAt(tx, row.enrollmentId);
    return {
      now,
      state: row.state,
      nextDueAt,
      nextOccurrenceAt: nextOccurrence,
      firstFailureAt: row.firstFailureAt,
      retriesDone: row.retriesDone,
      retryDays: terms.retryDays,
      orders,
      item: { open, lastAt },
      inquiry: { ttlMinutes: terms.ttlMinutes, tries: terms.tries },
      askedNoAnswer,
    };
  };

  /** The month's automatic charge recorded by payments, and its attempt on the programme. */
  const recordCharge = async (
    tx: Transaction,
    row: SweptMonthRow,
    attempt: number,
  ): Promise<MonthStepDone['charge']> => {
    const recorded = await dependencies.charges.record(tx, {
      enrollmentId: row.enrollmentId,
      teacherUserId: row.teacherUserId,
      instalmentMonth: row.monthsPaid + 1,
      attempt,
      offerTotal_piasters: row.offerTotal_piasters,
      offerSessionCount: row.offerSessionCount,
      weeklyTimes: row.weeklyTimes,
      assessmentKind: row.assessmentKind,
      feeFrom: row.feeFrom ?? null,
      rates: row.rates,
    });
    if (recorded.outcome === 'no_card' || recorded.outcome === 'not_chargeable') return undefined;
    await store.writeAttempt(tx, row.enrollmentId, attempt);
    return recorded.outcome === 'recorded' ? recorded.charge : undefined;
  };

  const apply = async (
    tx: Transaction,
    row: SweptMonthRow,
    action: MonthAction,
    now: Date,
  ): Promise<MonthStepDone> => {
    const { enrollmentId } = row;
    switch (action.kind) {
      case 'withdraw_item':
        await store.withdrawItem(tx, enrollmentId);
        return { action: action.kind };
      case 'raise_item':
        await store.insertItem(tx, row);
        return { action: action.kind };
      case 'failed':
        await store.writeFirstFailure(tx, enrollmentId, now);
        return { action: action.kind };
      case 'due':
      case 'retry': {
        const call = await recordCharge(tx, row, action.kind === 'due' ? 0 : action.attempt);
        return call === undefined ? { action: action.kind } : { action: action.kind, charge: call };
      }
      case 'pause':
        if (await store.writePaused(tx, enrollmentId, action.pausedAt)) {
          await store.recordPaused(tx, enrollmentId, action.pausedAt);
          publisherOn(tx)?.afterCommit([row.studentUserId, row.teacherUserId], {
            type: 'enrollment',
            enrollmentId,
          });
        }
        return { action: action.kind };
    }
  };

  return {
    survey: async (enrollmentId) => {
      const terms = await termsOf();
      return dependencies.transactions.run(async (tx): Promise<MonthSurvey | null> => {
        const row = await store.programmeMonthOf(tx, enrollmentId);
        if (row === null || !swept(row)) return null;
        const facts = await factsOf(tx, row, terms, true);
        const steps = MONTH_STEPS.filter(
          (step) =>
            monthStepOf(step, facts) !== null ||
            (step === 'due' && !sameInstant(facts.nextDueAt, row.nextDueAt)),
        );
        const automatic = facts.orders.automatic;
        const ask =
          automatic !== null && inquiryDue(facts.now, automatic, terms.ttlMinutes, terms.tries)
            ? automatic.paymentId
            : null;
        return { ask, steps };
      });
    },

    step: async (step, enrollmentId, { askedNoAnswer }) => {
      const terms = await termsOf();
      return dependencies.transactions.run(async (tx): Promise<MonthStepDone> => {
        const seen = await store.programmeMonthOf(tx, enrollmentId);
        if (seen === null) return { action: 'none' };
        await store.keyShareTeacher(tx, seen.teacherUserId);
        await store.lockProgramme(tx, enrollmentId);
        await store.lockEnrollment(tx, enrollmentId);
        const row = await store.programmeMonthOf(tx, enrollmentId);
        if (row === null || !swept(row)) return { action: 'none' };
        if (await suspensionOpen(tx, enrollmentId, store.openCaseOf)) return { action: 'none' };
        const facts = await factsOf(tx, row, terms, askedNoAnswer);
        if (!sameInstant(facts.nextDueAt, row.nextDueAt)) {
          await store.writeNextDue(tx, enrollmentId, facts.nextDueAt);
        }
        const action = monthStepOf(step, facts);
        if (action === null) return { action: 'none' };
        const done = await apply(tx, row, action, facts.now);
        log.info(
          {
            enrollmentId,
            instalmentMonth: row.monthsPaid + 1,
            reason: action.kind,
            ...(action.kind === 'retry' ? { attempt: action.attempt } : {}),
          },
          'A programme month step acted',
        );
        return done;
      });
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 006:T016 (FR-713a, FR-715, FR-716, FR-722, FR-724; R-508, R-509, R-510; SRS DEC-95, DEC-110,
// DEC-113; B-P3's conflict check, the owner's «موافق على الكل (أ)»): the automatic renewal off.
//
// THE AUTOMATIC RENEWAL OFF (`programme.autoRenewOff`, the student, at any time; DEC-95). Keyed
// (`programme.autoRenewOff`). The programme read once with no lock for its student, anyone else
// NOT_FOUND as an unknown id; then the programme's row and the enrollment's (kernel.md's order, the
// locks the sweep's due step reads the card under, 006:T015's row), read again under them; then
// payments' `deleteProgrammeCard` deletes the saved card, if any, on this transaction. An «off» that
// has answered is never followed by a new automatic order: a due step that took the programme first
// has committed its order (a charge already `created` stays, the review session's reading of
// DEC-95), and one that waits reads no card. Later months by hand (`programme.renew`). Refused
// `CONFLICT` with the cause, nothing deleted, one line of ids and a reason: `closed` (the programme
// closed or its enrollment no longer `confirmed`), `party_suspended` (an open `teacher_suspended` or
// `student_suspended` case; PR #153 r1 Minor 2). One info line of ids and the reason; `enrollment`
// to both parties after the commit.

/** What the «off» reads and locks, over booking's rows and moderation's entry. */
export interface AutoRenewOffStore {
  programmeFactsOf(tx: Transaction, enrollmentId: string): Promise<ProgrammeFacts | null>;
  lockProgramme(tx: Transaction, enrollmentId: string): Promise<void>;
  lockEnrollment(tx: Transaction, enrollmentId: string): Promise<void>;
  openCaseOf(tx: Transaction, enrollmentId: string, reason: string): Promise<string | null>;
}

export const autoRenewOffStore: AutoRenewOffStore = {
  programmeFactsOf,
  lockProgramme: (tx, enrollmentId) => lockRows(tx, 'programmes', [enrollmentId]),
  lockEnrollment: (tx, enrollmentId) => lockRows(tx, 'enrollments', [enrollmentId]),
  openCaseOf,
};

/** `programme.autoRenewOff` (this section's head, THE AUTOMATIC RENEWAL OFF). */
export function turnAutoRenewOff(
  studentUserId: string,
  { idempotencyKey, ...input }: ProgrammeActionInput,
  live: Pick<LivePublisher, 'afterCommit'>,
  dependencies: ProgrammeServiceDependencies & { readonly offStore?: AutoRenewOffStore },
): Promise<ProgrammeActionOutput> {
  const store = dependencies.offStore ?? autoRenewOffStore;
  const ids = { studentUserId, enrollmentId: input.enrollmentId };
  const refused = (cause: ProgrammeAutoRenewOffRefusal): DomainError => {
    dependencies.log.info({ ...ids, reason: cause }, 'The automatic renewal off was refused');
    return markRefusalLogged(
      new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: cause }] }),
    );
  };
  return dependencies.idempotency.run(
    { scope: 'programme.autoRenewOff', key: idempotencyKey, actorId: studentUserId, input },
    async (tx) => {
      const seen = await store.programmeFactsOf(tx, input.enrollmentId);
      if (seen === null || seen.studentUserId !== studentUserId) throw new DomainError('NOT_FOUND');
      await store.lockProgramme(tx, seen.enrollmentId);
      await store.lockEnrollment(tx, seen.enrollmentId);
      const facts = await store.programmeFactsOf(tx, seen.enrollmentId);
      if (facts === null) throw new DomainError('NOT_FOUND');
      if (facts.status !== 'confirmed' || facts.state === 'closed') throw refused('closed');
      if (await suspensionOpen(tx, facts.enrollmentId, store.openCaseOf)) {
        throw refused('party_suspended');
      }
      await (dependencies.deleteProgrammeCard ?? noProgrammeCardYet)(tx, facts.enrollmentId);
      dependencies.log.info(
        { ...ids, reason: 'auto_renew_off' },
        'The automatic renewal was turned off',
      );
      live.afterCommit([facts.studentUserId, facts.teacherUserId], {
        type: 'enrollment',
        enrollmentId: facts.enrollmentId,
      });
      return { ok: true as const };
    },
  );
}

// THE RENEWAL'S CHECK (`programme.renew`, FR-715, FR-716, FR-720; R-509; FR-BOOK-12), run by
// payments' checkout before the gateway and again on the record's transaction, as `programme.pay`'s
// (006:T009). The programme read with no lock for its student (anyone else NOT_FOUND); then both
// accounts, the student's unexpired own hold, the programme, the enrollments (the programme's and
// the hold's), the instant the database's clock; then, under them, the month's orders (payments'
// `monthOrders`, no lock: every order's move takes the enrollment first, held here) and FR-BOOK-12's
// orders (payments' `orders`, their rows locked after the enrollments'). The month by hand is the
// next one, `months_paid` + 1. Refused, with one line of ids and a reason: `closed` (closed, or the
// enrollment no longer `confirmed`); `nothing_due` (not `active` or `paused`, in full, or every month
// paid); `party_suspended` (a suspension case open); `charge_pending` (the month's automatic order
// `created`, answered or not: the gateway may still take it, DEC-113 (1)); `not_due_yet` with no
// failure of the month's automatic charge (failed, of either kind, or expired: «pay now» and «change
// card», FR-716) while a card is saved (the month is charged by itself), or, with none, before the
// due point (`lastToEnd`, derived from the sessions as the sweep derives it) less
// `programme_renew_early_days` whole days on the instant (FR-715); and FR-BOOK-12's
// `PREVIOUS_CHECKOUT` as `programme.pay`'s. A `no_payee` refusal is a hard failure, so once the
// payout account is verified the month is taken by hand (PR #153 r4 Minor 1); `payee_unverified` is
// the checkout's, before the gateway.

/** §3.14: the days before the due point a student without a saved card may renew by hand (3). */
export const PROGRAMME_RENEW_EARLY_DAYS_SETTING = 'programme_renew_early_days';

/** What `programme.renew` creates its order from, read and checked under the locks (R-509). */
export interface ProgrammeRenewTarget {
  readonly enrollmentId: string;
  readonly studentUserId: string;
  readonly teacherUserId: string;
  /**
   * The programme's track, the enrollment's (ADR 0027); 006:T028 (DEC-116): recitation's too, which
   * is never renewed by months (`nothing_due`, its plan in full).
   */
  readonly track: 'recitation' | 'ijazah_track';
  /** The month by hand, `months_paid` + 1. */
  readonly instalmentMonth: number;
  /** The offer's count N, the assessment left out (R-501). */
  readonly offerSessionCount: number;
  /** 006:T040 (owner-decisions §H 52 (1); SRS DEC-122): the enrollment's current weekly times. */
  readonly weeklyTimes: number;
  /** The offer's frozen total (R-506). */
  readonly total_piasters: Piasters;
  /** 006:T026 (W-1 (b)): how the assessment was taken, and the programme's rates (FR-746). */
  readonly assessmentKind: AssessmentKind;
  /** 006:T080 (SRS DEC-186): the earlier enrollment whose assessment's fee it carries, or none. */
  readonly feeFrom?: string | null;
  readonly rates: ProgrammeRates;
}

/** What the renewal's check reads and locks, over booking's rows and the owners' entries. */
export interface ProgrammeRenewStore extends Pick<
  ProgrammePayStore,
  'lockRows' | 'ownActiveHold' | 'activeHoldsByIds' | 'openCaseOf' | 'clock'
> {
  programmeMonthOf(tx: Transaction, enrollmentId: string): Promise<ProgrammeMonthRow | null>;
  /** Sessions' entry: the enrollment's sessions with their months. */
  sessionsOf(tx: Transaction, enrollmentId: string): Promise<readonly MonthSession[]>;
}

export const programmeRenewStore: ProgrammeRenewStore = {
  programmeMonthOf,
  lockRows,
  ownActiveHold,
  activeHoldsByIds,
  openCaseOf,
  clock: clockTimestamp,
  sessionsOf: async (tx, enrollmentId) =>
    (await sessionsOfEnrollments(tx, [enrollmentId])).get(enrollmentId) ?? [],
};

/** `programme.renew`'s own refusals (contracts' `programmeRenewRefusal`), the check's part. */
type RenewRefusal = Exclude<ProgrammeRenewRefusal, 'payee_unverified'>;

/** What a month by hand is decided on, each read only when the decision reaches it. */
export interface RenewalReads {
  /** A `teacher_suspended` or `student_suspended` case open. */
  suspended(): Promise<boolean>;
  /** The month's orders, `months_paid` + 1. */
  month(): Promise<MonthOrders>;
  /** The due point (`lastToEnd` over the paid month's sessions). */
  due(): Promise<Date | null>;
  readonly at: Date;
  /** `programme_renew_early_days`. */
  readonly earlyDays: number;
}

/**
 * 006:T018 (Q-f3 (a), the owner, 2026-11-24): whether `programme.renew` takes the month now, and
 * its refusal otherwise (this section's head): the renewal's check holds it under its locks, and
 * `programme.get`'s `renewOpen` reads it with none, so the two never disagree.
 */
export async function renewalRefusalOf(
  row: Pick<ProgrammeMonthRow, 'status' | 'state' | 'plan' | 'monthsPaid' | 'monthCount'>,
  reads: RenewalReads,
): Promise<RenewRefusal | null> {
  if (row.status !== 'confirmed' || row.state === 'closed') return 'closed';
  if (
    (row.state !== 'active' && row.state !== 'paused') ||
    row.plan !== 'monthly' ||
    row.monthCount === null ||
    row.monthsPaid >= row.monthCount
  ) {
    return 'nothing_due';
  }
  if (await reads.suspended()) return 'party_suspended';
  const month = await reads.month();
  const charge = month.automatic?.status;
  if (charge === 'created') return 'charge_pending';
  // «pay now» and «change card» after a failure of the month's charge (FR-716); otherwise «renew
  // now» only without a card, from the early days before the due point (FR-715).
  if (charge === 'failed' || charge === 'expired') return null;
  if (month.cardSaved) return 'not_due_yet';
  const due = await reads.due();
  return due === null || reads.at < new Date(addDays(due, -reads.earlyDays)) ? 'not_due_yet' : null;
}

/** `programme.renew`'s check (this section's head, THE RENEWAL'S CHECK). */
export async function checkedProgrammeRenew(
  tx: Transaction,
  {
    studentUserId,
    enrollmentId,
  }: { readonly studentUserId: string; readonly enrollmentId: string },
  dependencies: {
    readonly orders: CheckoutOrdersAmong;
    readonly monthOrders: MonthOrdersOf;
    /** `programme_renew_early_days`, read before the transaction. */
    readonly earlyDays: number;
    readonly log: ProgrammeLog;
    readonly store?: ProgrammeRenewStore;
  },
): Promise<ProgrammeRenewTarget> {
  const store = dependencies.store ?? programmeRenewStore;
  const refused = (reason: RenewRefusal | 'previous_checkout', error: DomainError): DomainError => {
    dependencies.log.info(
      { studentUserId, enrollmentId, reason },
      'A programme renewal was refused',
    );
    return markRefusalLogged(error);
  };
  const cause = (reason: RenewRefusal) =>
    refused(
      reason,
      new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: reason }] }),
    );
  const seen = await store.programmeMonthOf(tx, enrollmentId);
  if (seen === null || seen.studentUserId !== studentUserId) throw new DomainError('NOT_FOUND');
  await store.lockRows(tx, 'users', [...new Set([studentUserId, seen.teacherUserId])].sort());
  const at = await store.clock(tx);
  const heldEnrollment = await ownHeldEnrollment(tx, store, studentUserId, at);
  const enrollmentIds = [...new Set([enrollmentId, ...heldEnrollment])].sort();
  await store.lockRows(tx, 'programmes', [enrollmentId]);
  await store.lockRows(tx, 'enrollments', enrollmentIds);
  const row = await store.programmeMonthOf(tx, enrollmentId);
  if (row === null || row.studentUserId !== studentUserId) throw new DomainError('NOT_FOUND');
  const refusal = await renewalRefusalOf(row, {
    suspended: () => suspensionOpen(tx, enrollmentId, store.openCaseOf),
    month: () => dependencies.monthOrders(tx, enrollmentId, row.monthsPaid + 1, at),
    due: async () => nextDueOf({ ...row, sessions: await store.sessionsOf(tx, enrollmentId) }),
    at,
    earlyDays: dependencies.earlyDays,
  });
  if (refusal !== null) throw cause(refusal);
  const orders = await dependencies.orders(tx, enrollmentIds, at);
  for (const held of heldEnrollment) {
    const standing = orders.get(held);
    if (standing?.paid === true) {
      throw refused('previous_checkout', previousCheckout(held, 'processing'));
    }
    if (standing?.payable) {
      const { expiresAt } = standing.payable;
      throw refused('previous_checkout', previousCheckout(held, 'payable', expiresAt));
    }
  }
  const own = orders.get(enrollmentId);
  if (own?.payable) {
    const { expiresAt } = own.payable;
    throw refused('previous_checkout', previousCheckout(enrollmentId, 'payable', expiresAt));
  }
  if (own?.programmeProcessing === true) {
    throw refused('previous_checkout', previousCheckout(enrollmentId, 'processing'));
  }
  return {
    enrollmentId,
    studentUserId,
    teacherUserId: row.teacherUserId,
    track: row.track,
    instalmentMonth: row.monthsPaid + 1,
    offerSessionCount: row.offerSessionCount,
    weeklyTimes: row.weeklyTimes,
    total_piasters: row.offerTotal_piasters,
    assessmentKind: row.assessmentKind,
    feeFrom: row.feeFrom ?? null,
    rates: row.rates,
  };
}

// ---------------------------------------------------------------------------------------------
// 006:T018 (FR-726, FR-727; app-surface.md `programme.get`, admin-surface.md `programmes.queue`
// and `programmes.get`; B-P3's conflict check, the owner's «موافق على الكل (أ) مع تحسين س٢»): the
// reads. Each on one transaction with no lock: a read decides nothing.
//
// THE PROGRAMME (`programme.get`, either party). The programme read for its two parties only, anyone
// else NOT_FOUND as an unknown id (R-GENDER-2's shape; the parties are of one gender, R-GENDER-4).
// `card` (`last4`, brand) to the student alone, never its token (SC-707). `nextDueAt` derived from
// the paid month's sessions (`nextDueOf`, as the sweep and the renewal derive it, Q-3 (a)).
// `chargePending`: the month's automatic order `created`, until the gateway answers it, expired or
// not (Q-f2 (a), the owner, 2026-11-24).
// `payeePending`: payments' «unverified in live mode» (T008's entry), false in test mode.
// `payBlocked`: a `pay_blocked` item open (FR-706b). `teacherUnavailable`: the teacher's account
// gone, suspended or banned (FR-BOOK-19). `renewOpen` (Q-f3 (a), the owner, 2026-11-24): `programme.renew`
// would take the month now, its check's own rule (`renewalRefusalOf`): with a card saved only after
// the month's charge failed or expired («pay now», «change card»), with none «renew now» from
// `programme_renew_early_days` before the due point; false while `payeePending` (the checkout's
// `payee_unverified`), `chargePending` or a suspension holds.
//
// THE QUEUE (`programmes.queue`, an administrator). Oldest first in pages of `admin_list_page_size`
// (one row more read, a cursor only while more follow): `paused`, the longest paused first; every
// other filter, the open items of its kind by their time-ordered id (`refusal` has none since SRS
// DEC-112). Each row names the two parties, the programme's state and pause, and its item: a
// `no_offer` one with whether the assessment was held (PR #158 r1 Q-R1 (b)), a `pay_blocked` one
// with whether the payout account is verified now (FR-706b).
//
// THE PROGRAMME'S PAGE (`programmes.get`, an administrator). The programme, its orders by kind
// (payments', oldest first), its items with their reasons, `cardSaved` (a boolean, never a card
// detail; Q-9 (a)), and, on a closed programme with no `assessment` release, whether the assessment
// was held (PR #158 r2 Follow-up 2). An unknown or soft-deleted enrollment NOT_FOUND.

/** The student's saved card as `programme.get` shows it: never its token (SC-707). */
export interface ProgrammeCardView {
  readonly last4: string;
  readonly brand: string;
}

/** Payments' reads for `programme.get`, handed in by the composition root (R-208). */
export interface ProgrammeReadPayments {
  /** «Unverified in live mode» (T008's entry). */
  readonly payee: {
    unverifiedInLiveMode(tx: Transaction, teacherUserId: string): Promise<boolean>;
  };
  /** The month's orders and whether a card is saved, with no lock. */
  readonly monthOrders: MonthOrdersOf;
  /** The student's saved card, or null. */
  readonly cardOf: (tx: Transaction, enrollmentId: string) => Promise<ProgrammeCardView | null>;
  /**
   * B-MW lane h (Q-h2 / Q-h4 (a)): the paid assessment's fee as paid, its processed order's gross;
   * asked only of a `paid` assessment. Round 7: with none processed yet, its orders' ids instead.
   */
  readonly assessmentPaidOf: (
    tx: Transaction,
    enrollmentId: string,
  ) => Promise<Piasters | { readonly unprocessed: readonly string[] }>;
  /**
   * 006:T073: whether an order in the currency can be charged, in it or in pounds (ADR 0032). Every
   * one where the composition root hands none in.
   */
  readonly chargeable?: (currency: Currency) => boolean;
  /**
   * 006:T082 (SRS DEC-199): payments' `assessmentFeeReviewOf`: the case that asks for the assessment's
   * fee back whole, still `open` or `settled`; null for none. Unbound, nothing is said.
   */
  readonly feeReviewOf?: (
    tx: Transaction,
    enrollmentId: string,
  ) => Promise<'open' | 'settled' | null>;
}

/** What `programme.get` reads of booking's rows and the owners' entries; stood in by a spec. */
export interface ProgrammeReadStore {
  viewOf(tx: Transaction, enrollmentId: string): Promise<ProgrammeView | null>;
  sessionsOf(tx: Transaction, enrollmentId: string): Promise<readonly MonthSession[]>;
  payBlockedOpen(tx: Transaction, enrollmentId: string): Promise<boolean>;
  standingOf(tx: Transaction, userId: string): ReturnType<typeof readStanding>;
  clock(tx: Transaction): Promise<Date>;
  /** Moderation's entry: the enrollment's open case of `reason`. */
  openCaseOf(tx: Transaction, enrollmentId: string, reason: string): Promise<string | null>;
  /** B-P4 round 2 (Q-B2 (a)): sessions' entry: session 1's outcome chain, as the offer reads it. */
  /** 006:T029 (Q-s10 (a)): `waiting` while a claim holds, for at most `answerHours`. */
  assessmentOutcome(
    tx: Transaction,
    enrollmentId: string,
    answerHours: NotHeldAnswerHours,
  ): Promise<AssessmentOutcome>;
  /** B-P4 round 2 (Q-B2 (a)): the latest `no_offer` extension's instant, as the offer reads it. */
  lastExtendedAt(tx: Transaction, enrollmentId: string): Promise<Date | null>;
  /** B-P4 round 2 (Q-B2 (a)): the reserved weekly time's length and the package's three prices. */
  offerTermsOf(
    tx: Transaction,
    enrollmentId: string,
    quotes?: ProgrammeQuotes,
    /** 006:T080: payments' answer, so the share shown leaves out a fee refunded since the booking. */
    feeKept?: AssessmentFeeKeptOf,
  ): Promise<ProgrammeOfferTerms>;
  /** 006:T079 (SRS DEC-183): the open `no_offer` item, with the student's report of it. */
  openNoOfferItem: typeof openNoOfferItem;
  /** B-P4 round 2 (Q-B3 (a)): whether a `stop` request is open (rule 79: at most one). */
  stopRequestOpen(tx: Transaction, enrollmentId: string): Promise<boolean>;
  /** B-FA lane x (Q-p3): `programme.requestRefund`'s own read (`refundRequestOpenOf`). */
  refundRequestOpen(tx: Transaction, enrollmentId: string): Promise<boolean>;
  /** 006:T040 (§H 45): the offer's swaps, each from the old time to the new. */
  offerSwapsOf(tx: Transaction, enrollmentId: string, offeredAt: Date): Promise<OfferSwapsShown>;
  /** 006:T049 (SRS DEC-140): the pair's notes on the programme's own track. */
  pairNotesOf(tx: Transaction, pair: NotesPair): Promise<PairNotes | null>;
  /** 006:T049: whether a text the notes no longer hold was hidden when it last stood. */
  lastStoodHidden(tx: Transaction, notesId: string, text: string): Promise<boolean>;
  /** 006:T050: whether the student's own enrollment was cancelled because its offer lapsed. */
  offerLapsed(tx: Transaction, enrollmentId: string, studentUserId: string): Promise<boolean>;
  /** 006:T080 (SRS DEC-186): the pair's assessments' fees no package took, the last closed first. */
  readonly unusedFeesOf?: typeof unusedFeesOf;
  /** 006:T040 (§H 45): the teacher's active regular times free now, `exceptSlotIds` left out. */
  freeTimesOf(
    tx: Transaction,
    teacherUserId: string,
    exceptSlotIds: readonly string[],
    release: SlotRelease,
  ): Promise<WeeklyTimesShown>;
  /** 006:T048: the enrollment's current weekly times, in the student's order. */
  weeklyTimesOf(tx: Transaction, enrollmentId: string): Promise<WeeklyTimesShown>;
  /** 006:T048 (FR-799): what each time asked can stretch to (`offer-stretch.service.ts`). */
  stretchesOf(
    tx: Transaction,
    asked: StretchesAsked,
    reads: { readonly occupancy: OccupancyReads; readonly at: Date; readonly leadHours: number },
  ): ReturnType<typeof offerStretchesOf>;
}

/** 006:T040 (§H 45): weekly times as the offer's reads show them. */
type WeeklyTimesShown = ProgrammeWeeklyTime[];
type OfferSwapsShown = NonNullable<NonNullable<ProgrammeGetOutput['offer']>['swaps']>;

/** 006:T040 (§H 45): a slot as the offer's reads show it, its start `HH:MM`. */
function weeklyTimeOf(slot: SlotRow): WeeklyTimesShown[number] {
  return {
    slotId: slot.id,
    dayOfWeek: slot.dayOfWeek,
    startTimeLocal: slot.startTimeLocal.slice(0, HOURS_MINUTES.length),
    durationMinutes: slot.durationMinutes,
  };
}

/**
 * 006:T040 (owner-decisions §H 45, 2026-12-03): the offer's swaps as the student sees them
 * («تم تبديل [old] بـ [new]»), booking's pairs read with catalog's slot, one read at a time on the
 * one transaction (seven at most).
 */
async function offerSwapsShownOf(
  tx: Transaction,
  enrollmentId: string,
  offeredAt: Date,
): Promise<OfferSwapsShown> {
  const shown: OfferSwapsShown = [];
  for (const { fromSlotId, toSlotId } of await offerSwapsOf(tx, enrollmentId, offeredAt)) {
    const [from, to] = [await readSlot(tx, fromSlotId), await readSlot(tx, toSlotId)];
    // `enrollment_slots.slot_id` is a foreign key to the slot (ERD).
    if (from === null || to === null) throw new Error('programme.get: a swap without its slot');
    shown.push({ from: weeklyTimeOf(from), to: weeklyTimeOf(to) });
  }
  return shown;
}

/**
 * 006:T040 (owner-decisions §H 45, 2026-12-03): the offer form's free times: the teacher's active
 * regular times (catalog's `teacherSlotsOf`, bounded by his slots) other than `exceptSlotIds`, that
 * no hold or enrollment uses now (booking's occupancy, one read over them all), as `slotInUse`
 * decides one. No lock: the offer decides under the new slot's lock.
 */
async function freeTimesOf(
  tx: Transaction,
  teacherUserId: string,
  exceptSlotIds: readonly string[],
  release: SlotRelease,
): Promise<WeeklyTimesShown> {
  const slots = (await teacherSlotsOf(tx, teacherUserId)).filter(
    ({ id, isActive }) => isActive && !exceptSlotIds.includes(id),
  );
  if (slots.length === 0) return [];
  const occupancy = await occupancyOf(
    tx,
    slots.map(({ id }) => id),
    release,
  );
  const now = release.now();
  return slots
    .filter(({ id }) => {
      const used = occupancy.get(id);
      if (used === undefined) return true;
      if (used.kind === 'taken') return false;
      return isFreeOn(used, localDateIn(now, used.timezone));
    })
    .map(weeklyTimeOf);
}

/**
 * 006:T068 (SRS DEC-157; FR-705, FR-PROFILE-3): the dollars an offer is priced at, the one rule of the
 * offer and of the form its teacher fills: the booking's, or the package's as it is now on an
 * enrollment booked before they were kept.
 */
function offerDollarsOf(
  { bookedPrices }: Pick<OfferEnrollment, 'bookedPrices'>,
  { usdPrices }: { readonly usdPrices?: ProgrammeUsdPriceRow | null },
): ProgrammeUsdPriceRow | null | undefined {
  return bookedPrices ?? usdPrices;
}

/**
 * B-P4 round 2 (Q-B2 (a)): the offer form's terms over the owners' entries, no lock: the enrollment's
 * weekly time (catalog's `readSlot`) and its programme package's prices (catalog's
 * `teacherPackageOf`), the reads `programme.offer` decides on under its locks. 006:T040 (SRS
 * DEC-121; FR-771): every current weekly time (`enrollments.slot_id` alone with no `enrollment_slots`
 * row), in the student's order, `slotMinutes` the shortest (the length fits inside every kept time),
 * and the student's preferences, information only.
 */
async function offerTermsOf(
  tx: Transaction,
  enrollmentId: string,
  quotes?: ProgrammeQuotes,
  feeKept?: AssessmentFeeKeptOf,
): Promise<ProgrammeOfferTerms> {
  const enrollment = await offerEnrollmentOf(tx, enrollmentId);
  if (enrollment === null) throw new Error('programme.get: a programme without its enrollment');
  const times = await weeklyTimesOf(tx, enrollmentId);
  const [pkg, preferences] = await Promise.all([
    teacherPackageOf(tx, enrollment.teacherUserId, enrollment.packageId),
    programmePreferencesOf(tx, enrollmentId),
  ]);
  // A programme was booked on a programme package (R-504), never edited back (R-503).
  if (pkg === null || !pkg.isProgramme) {
    throw new Error('programme.get: a programme whose package has no programme prices');
  }
  const { assessmentKind, rates } = enrollment;
  // 006:T060 (FR-808): the form shows the teacher's expected share, never the price.
  const expectedShares =
    rates === undefined
      ? null
      : await offerSharesOf(tx, quotes, {
          enrollmentId,
          assessmentKind,
          feeFrom: await carriedFeeNow(tx, enrollment, feeKept),
          rates,
          usdPrices: offerDollarsOf(enrollment, pkg),
        });
  return {
    slotMinutes: Math.min(...times.map(({ durationMinutes }) => durationMinutes)),
    prices: pkg.prices,
    times,
    preferences,
    ...(expectedShares === null ? {} : { expectedShares }),
  };
}

/**
 * 006:T048: the enrollment's current weekly times as the reads show them, in the student's order
 * (`enrollments.slot_id` alone with no `enrollment_slots` row).
 */
async function weeklyTimesOf(tx: Transaction, enrollmentId: string): Promise<WeeklyTimesShown> {
  const enrollment = await offerEnrollmentOf(tx, enrollmentId);
  if (enrollment === null) throw new Error('programme.get: a programme without its enrollment');
  const read = await programmeTimesStore.currentSlotIdsOf(tx, enrollmentId);
  const times: WeeklyTimesShown = [];
  // One read at a time on the one transaction, the times being few (seven at most).
  for (const slotId of read.length === 0 ? [enrollment.slotId] : read) {
    const slot = await readSlot(tx, slotId);
    // `enrollments.slot_id` and `enrollment_slots.slot_id` are foreign keys to the slot (ERD).
    if (slot === null) throw new Error('programme.get: an enrollment without its slot');
    times.push(weeklyTimeOf(slot));
  }
  return times;
}

/** 006:T048 (FR-799, FR-800): each weekly time with what the offer's length and swaps did to it. */
function offeredTimesOf(
  times: WeeklyTimesShown,
  swaps: OfferSwapsShown,
  lessonMinutes: number,
): ProgrammeOfferedTime[] {
  return times.map((time) => ({
    ...time,
    stretchedMinutes:
      lessonMinutes > time.durationMinutes ? lessonMinutes - time.durationMinutes : null,
    swappedFrom: swaps.find(({ to }) => to.slotId === time.slotId)?.from ?? null,
  }));
}

/** A local time as the contract carries it, `HH:MM` (the column reads `HH:MM:SS`). */
const HOURS_MINUTES = 'HH:MM';

/**
 * 006:T040 (owner-decisions §H 45, 2026-12-03): the offer form's terms with the teacher's free
 * regular times to swap to, the terms' current times left out; none read where the occupancy's
 * settings are unbound.
 */
async function withFreeTimes(
  tx: Transaction,
  terms: ProgrammeOfferTerms,
  read: {
    readonly teacherUserId: string;
    readonly at: Date;
    readonly store: ProgrammeReadStore;
    readonly occupancy: OccupancyReads | undefined;
  },
): Promise<ProgrammeOfferTerms> {
  if (read.occupancy === undefined) return terms;
  const freeTimes = await read.store.freeTimesOf(
    tx,
    read.teacherUserId,
    (terms.times ?? []).map(({ slotId }) => slotId),
    { ...read.occupancy, now: () => read.at },
  );
  return { ...terms, freeTimes };
}

/**
 * 006:T048 (FR-799): the offer form's times, the student's and the free ones, each with the longer
 * lengths it can stretch to; the terms as they are while the switch is off.
 */
async function withStretches(
  tx: Transaction,
  terms: ProgrammeOfferTerms,
  read: {
    readonly view: ProgrammeView;
    readonly at: Date;
    readonly store: ProgrammeReadStore;
    readonly occupancy: OccupancyReads | undefined;
    readonly stretch: (() => Promise<{ readonly leadHours: number } | null>) | undefined;
  },
): Promise<ProgrammeOfferTerms> {
  const { view, at, store, occupancy } = read;
  const on = occupancy === undefined ? null : await read.stretch?.();
  if (occupancy === undefined || on === null || on === undefined) return terms;
  const { times = [], freeTimes = [] } = terms;
  const stretches = await store.stretchesOf(
    tx,
    {
      enrollmentId: view.enrollmentId,
      studentUserId: view.studentUserId,
      teacherUserId: view.teacherUserId,
      ownSlotIds: times.map(({ slotId }) => slotId),
      freeSlotIds: freeTimes.map(({ slotId }) => slotId),
    },
    { occupancy, at, leadHours: on.leadHours },
  );
  const stretched = (time: ProgrammeWeeklyTime) => ({
    ...time,
    stretches: stretches.get(time.slotId) ?? [],
  });
  return { ...terms, times: times.map(stretched), freeTimes: freeTimes.map(stretched) };
}

/**
 * 006:T035 (FR-765), 006:T040 (SRS DEC-122): the offer form's terms with the offer's own cap, 4 × N
 * on recitation, N the terms' current times (one where the store lists none).
 */
function withOfferCap(
  terms: ProgrammeOfferTerms,
  track: ProgrammeView['track'],
): ProgrammeOfferTerms {
  const weeklyTimes = Math.max(1, terms.times?.length ?? 0);
  return {
    ...terms,
    maxSessionCount: offerSessionCountMaxOf(track, weeklyTimes, MAX_PROGRAMME_SESSION_COUNT),
  };
}

/** 006:T049 (R4; SRS DEC-140; FR-801): a programme's pair and its own track, whose notes it shows. */
const notesPairOf = ({ studentUserId, teacherUserId, track }: ProgrammeView): NotesPair => ({
  studentUserId,
  teacherUserId,
  track,
});

export const programmeReadStore: ProgrammeReadStore = {
  viewOf: programmeViewOf,
  sessionsOf: async (tx, enrollmentId) =>
    (await sessionsOfEnrollments(tx, [enrollmentId])).get(enrollmentId) ?? [],
  payBlockedOpen: (tx, enrollmentId) => openRequestExists(tx, enrollmentId, 'pay_blocked'),
  standingOf: readStanding,
  clock: clockTimestamp,
  openCaseOf,
  assessmentOutcome: assessmentOutcomeHeld,
  lastExtendedAt: (tx, enrollmentId) => lastExtendedAt(tx, enrollmentId, 'no_offer'),
  offerTermsOf,
  openNoOfferItem,
  stopRequestOpen: (tx, enrollmentId) => openRequestExists(tx, enrollmentId, 'stop'),
  refundRequestOpen: (tx, enrollmentId) => refundRequestOpenOf(tx, enrollmentId),
  offerSwapsOf: offerSwapsShownOf,
  freeTimesOf,
  weeklyTimesOf,
  stretchesOf: (tx, asked, reads) =>
    offerStretchesOf(tx, asked, reads, stretchReadStoreOver(offerBusyTimesOf)),
  pairNotesOf,
  lastStoodHidden,
  unusedFeesOf,
  offerLapsed: async (tx, enrollmentId, studentUserId) =>
    (await studentEnrollment(tx, enrollmentId, studentUserId))?.cancellationReason ===
    'offer_lapsed',
};

/** The account states in which the teacher is unavailable to the student (FR-BOOK-19). */
const UNAVAILABLE_ACCOUNTS: ReadonlySet<string> = new Set(['suspended', 'banned']);

/** The offer as both reads show it, the session's price `packages/money`'s (R-MONEY-5). */
function offerOf(view: ProgrammeView): ProgrammeGetOutput['offer'] {
  const { offer } = view;
  if (offer === null) return null;
  return {
    assessmentNotes: offer.assessmentNotes,
    // 006:T046 (FR-797; the reviewer's ruling of 2026-12-03): still required on the reads, each
    // carrying the notes' text, so an old build parses and shows them.
    level: offer.assessmentNotes,
    readiness: offer.assessmentNotes,
    expectedLength: offer.assessmentNotes,
    durationMinutes: sessionLengthMinutes.parse(offer.durationMinutes),
    sessionCount: offer.sessionCount,
    total_piasters: offer.total_piasters,
    sessionPrice_piasters: perSession(offer.total_piasters, offer.sessionCount),
    offeredAt: offer.offeredAt.toISOString(),
  };
}

/**
 * 006:T060 (FR-808): the offer with the student's amounts in their currency, or with the teacher's
 * expected share in the two `_piasters` fields' place; unchanged on one from before the country batch.
 */
async function pricedOfferOf(
  tx: Transaction,
  view: ProgrammeView,
  {
    offer,
    quotes,
    reader,
  }: {
    readonly offer: ProgrammeGetOutput['offer'];
    readonly quotes: ProgrammeQuotes | undefined;
    readonly reader: 'teacher' | RenewalAsked;
  },
): Promise<ProgrammeGetOutput['offer']> {
  if (offer === null || view.teacherSharePercent === undefined) return offer;
  const programme = {
    enrollmentId: view.enrollmentId,
    assessmentKind: view.assessmentKind,
    feeFrom: view.feeFrom ?? null,
    teacherSharePercent: view.teacherSharePercent,
    sessionCount: offer.sessionCount,
    openRenewal: view.isRenewal === true && view.state === 'offered',
    // ERD §15 rule 92: recitation is paid in full only.
    monthlyTimes: view.track === 'recitation' ? null : (view.weeklyTimes ?? null),
  };
  if (reader === 'teacher') {
    const share = await teacherOfferOf(tx, quotes, programme);
    if (share === null) return offer;
    return {
      ...offer,
      total_piasters: share.expectedShare_piasters,
      sessionPrice_piasters: share.sessionShare_piasters,
      expectedShare_piasters: share.expectedShare_piasters,
    };
  }
  const amounts = await studentOfferOf(tx, quotes, programme, reader);
  if (amounts === null) return offer;
  return {
    ...offer,
    total_piasters: amounts.total_piasters,
    sessionPrice_piasters: perSession(amounts.total_piasters, offer.sessionCount),
    price: amounts.price,
  };
}

/** No order read: a programme with no month to pay (`renewalRefusalOf` answers before it). */
const NO_MONTH_ORDERS: MonthOrders = {
  cardSaved: false,
  payable: false,
  processing: false,
  automatic: null,
};

/** A month is still to pay on a monthly programme that runs (R-507). */
function monthDue(view: ProgrammeView): boolean {
  return (
    view.status === 'confirmed' &&
    (view.state === 'active' || view.state === 'paused') &&
    view.plan === 'monthly' &&
    view.monthCount !== null &&
    view.monthsPaid < view.monthCount
  );
}

/**
 * 006:T073: the month to pay is in a currency the gateway takes neither as it is nor in pounds. A month
 * of nothing needs no gateway; an offer with no price in a currency is in pounds.
 */
function monthNotChargeable(
  view: ProgrammeView,
  offer: ProgrammeGetOutput['offer'],
  { chargeable }: ProgrammeReadPayments,
): boolean {
  if (chargeable === undefined || !monthDue(view)) return false;
  const month = offer?.price?.months?.month ?? offer?.price?.total;
  return month?.amount_minor !== 0 && !chargeable(month?.currency ?? 'EGP');
}

const isoOrNull = (at: Date | null): string | null => (at === null ? null : at.toISOString());

/** §3.14 (SRS DEC-114): the hours before `payBy` the student's reminder line shows from (24). */
export const PROGRAMME_PAY_REMINDER_HOURS_SETTING = 'programme_pay_reminder_hours';

/**
 * 006:T019 (B-P4's conflict check, Q-5 (b), the owner, 2026-11-25; SRS DEC-114, FR-708): the instant
 * the «pay before» line shows from, `payBy` − `hours` whole hours on the instant (`packages/time`),
 * while the programme is `offered`; null otherwise. One rule for `programme.get` and the enrollment
 * reads' `programme` marker. Example: `payBy` Wed 18:00, 12 hours → Wed 06:00.
 */
export function payReminderFromOf(
  programme: { readonly state: ProgrammeState; readonly payByAt: Date | null },
  hours: number,
): Date | null {
  if (programme.state !== 'offered' || programme.payByAt === null) return null;
  return new Date(addHours(programme.payByAt, -hours));
}

/** A running programme's month as `programme.get` reads it, with no lock. */
interface MonthPayment {
  /** The due point (`nextDueOf`); null while no month is due. */
  readonly due: Date | null;
  /** The month's orders, `months_paid` + 1; null while no month is due. */
  readonly month: MonthOrders | null;
  /** The teacher's payment details unverified in live mode (FR-716). */
  readonly payeePending: boolean;
  /** `programme.renew` would take the month now (Q-f3 (a)): never while `payeePending`. */
  readonly renewOpen: boolean;
}

/**
 * The month of `view` as `programme.get` reads it at `at`: its due point, its orders, the payee's
 * state and whether it is open to pay by hand (`renewalRefusalOf`, the renewal's own check), so
 * `programme.get` and the student's home (`monthPaymentDueOf`) never disagree.
 */
async function monthPaymentOf(
  tx: Transaction,
  view: ProgrammeView,
  {
    payments,
    store,
    at,
    earlyDays,
  }: {
    readonly payments: ProgrammeReadPayments;
    readonly store: ProgrammeReadStore;
    readonly at: Date;
    readonly earlyDays: number;
  },
): Promise<MonthPayment> {
  const { enrollmentId } = view;
  const due = monthDue(view)
    ? nextDueOf({ ...view, sessions: await store.sessionsOf(tx, enrollmentId) })
    : null;
  const month = monthDue(view)
    ? await payments.monthOrders(tx, enrollmentId, view.monthsPaid + 1, at)
    : null;
  const payeePending = await payments.payee.unverifiedInLiveMode(tx, view.teacherUserId);
  // Q-f3 (a): `programme.renew` would take the month now; the checkout refuses it while
  // `payeePending` (`payee_unverified`).
  const renewOpen =
    !payeePending &&
    (await renewalRefusalOf(view, {
      suspended: () => suspensionOpen(tx, enrollmentId, store.openCaseOf),
      month: async () => month ?? NO_MONTH_ORDERS,
      due: async () => due,
      at,
      earlyDays,
    })) === null;
  return { due, month, payeePending, renewOpen };
}

/**
 * R3 integration (003:T137's «مطلوب منك», Q-D1 (a), the owner's word): the due point of the month the
 * student may pay by hand now, «a month's instalment», by `programme.get`'s own `renewOpen`
 * (`monthPaymentOf`): with no card saved from `programme_renew_early_days` before the due point,
 * after a failed or expired automatic charge; null otherwise, and for a programme with no month due.
 * Read-only, no lock, on the caller's transaction at the database's clock.
 */
export async function monthPaymentDueOf(
  tx: Transaction,
  enrollmentId: string,
  dependencies: {
    readonly payments: ProgrammeReadPayments;
    /** `programme_renew_early_days`, read before the transaction. */
    readonly earlyDays: number;
    readonly store?: ProgrammeReadStore;
  },
): Promise<Date | null> {
  const store = dependencies.store ?? programmeReadStore;
  const view = await store.viewOf(tx, enrollmentId);
  if (view === null || !monthDue(view)) return null;
  const { due, renewOpen } = await monthPaymentOf(tx, view, {
    payments: dependencies.payments,
    store,
    at: await store.clock(tx),
    earlyDays: dependencies.earlyDays,
  });
  return renewOpen ? due : null;
}

/** 006:T049: what the student's read carries in place of a withheld text, each field required. */
const WITHHELD = '—';

/**
 * 006:T049 (the owner's «أ» of 2026-12-15): the offer as the student reads it, its notes withheld when
 * they are a text the administration hides, or hid when another replaced it.
 */
async function offerShownToStudent(
  tx: Transaction,
  offer: ProgrammeGetOutput['offer'],
  notes: PairNotes | null,
  store: ProgrammeReadStore,
): Promise<ProgrammeGetOutput['offer']> {
  if (offer === null || notes === null) return offer;
  const withheld =
    offer.assessmentNotes === notes.text
      ? notes.hidden !== null
      : await store.lastStoodHidden(tx, notes.id, offer.assessmentNotes);
  if (!withheld) return offer;
  return {
    ...offer,
    assessmentNotes: WITHHELD,
    level: WITHHELD,
    readiness: WITHHELD,
    expectedLength: WITHHELD,
    notesWithheld: true,
  };
}

/** `programme.get` on `tx` for `userId` (this section's head, THE PROGRAMME). */
export async function readProgramme(
  tx: Transaction,
  userId: string,
  enrollmentId: string,
  dependencies: {
    readonly payments: ProgrammeReadPayments;
    /** B-MW lane h, round 7: the read's one line, a paid assessment not processed yet. */
    readonly log: ProgrammeLog;
    /** 006:T060: pricing's quotes, and the country the request claims (`programme.get`'s). */
    readonly quotes?: ProgrammeQuotes;
    readonly countryClaim?: CountryClaim | null;
    /** `programme_renew_early_days`, read before the transaction. */
    readonly earlyDays: number;
    /** 006:T020: `programme_stop_request_days` (7), read before the transaction. */
    readonly stopDays: number;
    /** 006:T019: `programme_pay_reminder_hours` (24, DEC-200), read before the transaction. */
    readonly reminderHours: number;
    /** B-P4 round 2 (Q-B2 (a)); 006:T079: the offer's settings, read before the transaction. */
    readonly offerTiming: OfferTiming;
    /** 006:T029 (Q-s10 (a)): `assessment_not_held_answer_hours`. */
    readonly answerHours: NotHeldAnswerHours;
    /** 006:T040 (§H 45): the occupancy's settings the offer form's free times read; none unbound. */
    readonly occupancy?: OccupancyReads;
    /** 006:T048: the first session's lead while the stretch is on, null while it is off; none unbound. */
    readonly stretch?: () => Promise<{ readonly leadHours: number } | null>;
    readonly store?: ProgrammeReadStore;
    /** 005:T043: whether the pair's notes may still be edited (`pair-notes-closed.ts`). */
    readonly notesClosed?: NotesClosed;
    /**
     * 006:T028 amended (B-FA lane r2): a recitation enrollment's renewal switch, its lock and the late
     * turn-on's outcome (`renewals.switchOf`), read for its teacher alone; none read where unbound.
     */
    readonly renewalSwitch?: (
      tx: Transaction,
      enrollmentId: string,
    ) => Promise<RenewalSwitchView | null>;
    /** 006:T050: `bookAgainOpenAmong` for the student's own pair; closed where unbound. */
    readonly bookAgainOpen?: (tx: Transaction, pair: BookAgainPair) => Promise<boolean>;
    /** 006:T080: payments' `assessmentFeeKeptOf`; unbound, no fee is said to carry. */
    readonly feeKept?: AssessmentFeeKeptOf;
  },
): Promise<ProgrammeGetOutput> {
  const store = dependencies.store ?? programmeReadStore;
  const notesClosed = dependencies.notesClosed ?? notesClosedOver(undefined);
  const { payments } = dependencies;
  const view = await store.viewOf(tx, enrollmentId);
  if (view === null || (userId !== view.studentUserId && userId !== view.teacherUserId)) {
    throw new DomainError('NOT_FOUND');
  }
  const at = await store.clock(tx);
  // R3 integration (Q-D1 (a)): the month's reads, the home's `monthPaymentDueOf`'s too.
  const { due, month, payeePending, renewOpen } = await monthPaymentOf(tx, view, {
    payments,
    store,
    at,
    earlyDays: dependencies.earlyDays,
  });
  // Q-f2 (a): pending until the gateway answers, expired or not.
  const chargePending = month?.automatic?.status === 'created';
  const payBlocked = await store.payBlockedOpen(tx, enrollmentId);
  const teacher = await store.standingOf(tx, view.teacherUserId);
  const card = userId === view.studentUserId ? await payments.cardOf(tx, enrollmentId) : null;
  const pausedAt = view.state === 'paused' ? view.pausedAt : null;
  // B-P4 round 2 (Q-B2 (a), Q-B3 (a)): the teacher's two fields, never read for the student.
  const isTeacher = userId === view.teacherUserId;
  // 006:T080: before the offer, the fee it will take off: one refunded since the booking is none.
  const priced =
    view.state === 'awaiting_offer'
      ? {
          ...view,
          feeFrom: await carriedFeeNow(tx, view, dependencies.feeKept, store.unusedFeesOf),
        }
      : view;
  const feeOf = feeEnrollmentOf(priced);
  // 006:T049 (SRS DEC-140; FR-796 as amended, FR-801): one read for the notes both parties see and
  // for the offer form's prefill, whatever the assessment was.
  const notes = await store.pairNotesOf(tx, notesPairOf(view));
  const window = await offerWindowNow(tx, view, dependencies, store);
  const offerTerms =
    isTeacher && window.delivered && offerInTime(window, at)
      ? {
          ...(await withStretches(
            tx,
            await withFreeTimes(
              tx,
              withOfferCap(
                await store.offerTermsOf(
                  tx,
                  enrollmentId,
                  dependencies.quotes,
                  dependencies.feeKept,
                ),
                view.track,
              ),
              { teacherUserId: view.teacherUserId, at, store, occupancy: dependencies.occupancy },
            ),
            {
              view,
              at,
              store,
              occupancy: dependencies.occupancy,
              stretch: dependencies.stretch,
            },
          )),
          // A hidden text is not prefilled, so it is not sent again by habit.
          lastNotes: notes === null || notes.hidden !== null ? null : notes.text,
        }
      : null;
  // 006:T040 (§H 45): the offer's swaps, to both parties.
  const offer = await pricedOfferOf(tx, view, {
    offer: isTeacher ? offerOf(view) : await offerShownToStudent(tx, offerOf(view), notes, store),
    quotes: dependencies.quotes,
    reader: isTeacher
      ? 'teacher'
      : { userId: view.studentUserId, claim: dependencies.countryClaim ?? null },
  });
  const swaps =
    offer === null || view.offer === null
      ? []
      : await store.offerSwapsOf(tx, enrollmentId, view.offer.offeredAt);
  const stopRequestOpen = isTeacher && (await store.stopRequestOpen(tx, enrollmentId));
  // B-FA lane x (Q-p3): the student's, never read for the teacher.
  const refundRequestOpen =
    userId === view.studentUserId && (await store.refundRequestOpen(tx, enrollmentId));
  // 006:T028 amended (B-FA lane r2; the owner's «موافق»): the teacher's switch, never the student's.
  const renewal =
    isTeacher && view.track === 'recitation' && dependencies.renewalSwitch !== undefined
      ? await dependencies.renewalSwitch(tx, enrollmentId)
      : null;
  // 006:T050: the one closing that is said, and to the student alone.
  const offerLapsed =
    !isTeacher &&
    view.state === 'closed' &&
    (await store.offerLapsed(tx, enrollmentId, view.studentUserId));
  const withoutSessions = isTeacher ? [] : await paidMonthsWithoutSessionsOf(tx, view, store);
  const { teacherUserId, track } = view;
  const mayBookAgain = async () =>
    (await dependencies.bookAgainOpen?.(tx, { teacherUserId, track })) ?? false;
  const bookAgainOpen = offerLapsed && (await mayBookAgain());
  // 006:T080 (SRS DEC-186): said while the offer may still be left unpaid, and once it was; 006:T083:
  // and while it is awaited with nothing paid, which the student may cancel.
  const unpaid =
    !isTeacher &&
    (offerLapsed ||
      view.state === 'offered' ||
      (view.state === 'awaiting_offer' && view.assessmentKind === 'none'));
  const feeCarries =
    unpaid &&
    feeOf !== null &&
    (offerLapsed
      ? bookAgainOpen &&
        (await carriedFeeOf(tx, view, dependencies.feeKept, store.unusedFeesOf)) === feeOf
      : ((await dependencies.feeKept?.(tx, feeOf)) ?? false) && (await mayBookAgain()));
  // 006:T082 (SRS DEC-199): asked only of a closed programme whose assessment was paid.
  const feeReview =
    !isTeacher && view.state === 'closed' && view.assessmentKind === 'paid'
      ? ((await payments.feeReviewOf?.(tx, enrollmentId)) ?? null)
      : null;
  return {
    state: view.state,
    ...(feeReview === null ? {} : { feeReview }),
    offerDueAt: isoOrNull(view.offerDueAt),
    ...(view.offerClosesAt === null ? {} : { offerClosesAt: view.offerClosesAt.toISOString() }),
    // 006:T079 (SRS DEC-183): the student's report of a late offer, by the procedure's own rule.
    ...(isTeacher || !window.delivered
      ? {}
      : {
          offerReport: {
            from: window.offerDueAt.toISOString(),
            reportedAt: isoOrNull(
              (await store.openNoOfferItem(tx, enrollmentId))?.reportedAt ?? null,
            ),
          },
        }),
    payBy: isoOrNull(view.payByAt),
    offer:
      offer === null
        ? null
        : {
            ...offer,
            ...(swaps.length === 0 ? {} : { swaps }),
            // 006:T048 (FR-799, FR-800): to both parties.
            times: offeredTimesOf(
              await store.weeklyTimesOf(tx, enrollmentId),
              swaps,
              offer.durationMinutes,
            ),
          },
    plan: view.plan,
    monthsPaid: view.monthsPaid,
    monthCount: view.monthCount,
    nextDueAt: isoOrNull(due),
    paused:
      pausedAt === null
        ? null
        : {
            since: pausedAt.toISOString(),
            ...(!isTeacher && monthNotChargeable(view, offer, payments)
              ? { cause: 'currency_not_chargeable' as const }
              : {}),
          },
    renewOpen,
    chargePending,
    payeePending,
    payBlocked,
    teacherUnavailable: teacher === null || UNAVAILABLE_ACCOUNTS.has(teacher.accountStatus),
    // The last four digits and the brand alone, to the student alone (SC-707).
    card: card === null ? null : { last4: card.last4, brand: card.brand },
    // 006:T020 (Q-2 (a)): `too_early`'s instant, the teacher's alone.
    stopRequestFrom:
      pausedAt === null || userId !== view.teacherUserId
        ? null
        : stopRequestFromOf(pausedAt, dependencies.stopDays).toISOString(),
    // 006:T019 (Q-5 (b), DEC-114): both parties'.
    payReminderFrom: isoOrNull(payReminderFromOf(view, dependencies.reminderHours)),
    offerTerms,
    stopRequestOpen,
    assessmentKind: view.assessmentKind,
    // B-MW lane h (Q-h2 / Q-h4 (a)): the fee as paid; a free or absent assessment paid nothing;
    // round 7: null, unknown, while the paid order is not processed yet.
    // 006:T060: the teacher's expected share has the fee's part off it already, and names no price;
    // 006:T073: so a quoted assessment's fee is 0 to him in every state. 006:T080: an earlier one's fee
    // that this package carries is read as its own.
    assessmentPaid_piasters:
      feeOf !== null && !(isTeacher && (await assessmentQuoted(tx, dependencies.quotes, priced)))
        ? await assessmentPaidRead(tx, feeOf, payments, dependencies.log)
        : piasters(0),
    refundRequestOpen,
    ...(withoutSessions.length === 0 ? {} : { paidMonthsWithoutSessions: withoutSessions }),
    // A hidden text is the teacher's alone to read, with no reason of the administration's.
    notes:
      notes === null || (notes.hidden !== null && !isTeacher)
        ? null
        : {
            text: notes.text,
            track: view.track,
            editedAt: notes.editedAt.toISOString(),
            // 005:T043: as `programme.notes.update` decides it.
            canEdit: isTeacher && (await notesClosed(tx, notesPairOf(view))) === null,
            hidden: notes.hidden !== null,
          },
    ...(renewal === null ? {} : renewalFieldsOf(renewal)),
    ...(offerLapsed ? { offerLapsed: { bookAgainOpen } } : {}),
    ...(unpaid ? { feeCarries } : {}),
  };
}

/** The cases the confirm step opens on a paid month it could not generate (its `#ungenerated`). */
const UNGENERATED_CASES = ['slot_unavailable', 'party_restricted'] as const;

/**
 * 006:T048's follow-up (1): a running programme's paid months that hold no session, while the case of
 * their refused generation is open; once the administration settles it, generated or by hand, none.
 */
async function paidMonthsWithoutSessionsOf(
  tx: Transaction,
  { enrollmentId, state, monthsPaid }: ProgrammeView,
  store: ProgrammeReadStore,
): Promise<number[]> {
  if (monthsPaid === 0 || (state !== 'active' && state !== 'paused')) return [];
  let open = false;
  for (const reason of UNGENERATED_CASES) {
    open ||= (await store.openCaseOf(tx, enrollmentId, reason)) !== null;
  }
  if (!open) return [];
  const held = new Set(
    (await store.sessionsOf(tx, enrollmentId)).map(({ programmeMonth }) => programmeMonth),
  );
  return Array.from({ length: monthsPaid }, (_, index) => index + 1).filter(
    (month) => !held.has(month),
  );
}

/**
 * B-MW lane h, round 7 (the reviewer's ruling): a paid assessment's fee as paid, or null (unknown)
 * while its order is not processed yet (a late webhook), with one line of ids and a reason, no amount.
 */
async function assessmentPaidRead(
  tx: Transaction,
  enrollmentId: string,
  payments: ProgrammeReadPayments,
  log: ProgrammeLog,
): Promise<Piasters | null> {
  const paid = await payments.assessmentPaidOf(tx, enrollmentId);
  if (typeof paid === 'number') return paid;
  const line = {
    enrollmentId,
    // A programme's id is its enrollment's (ERD §5 `programmes.enrollment_id`).
    programmeId: enrollmentId,
    paymentIds: paid.unprocessed,
    reason: 'assessment_order_unprocessed',
  };
  const message = 'A paid assessment has no processed order yet';
  if (log.warn === undefined) log.info(line, message);
  else log.warn(line, message);
  return null;
}

/** 006:T028 amended (B-FA lane r2): the teacher's switch fields, each only when it holds. */
function renewalFieldsOf(
  renewal: RenewalSwitchView,
): Pick<ProgrammeGetOutput, 'renewalEnabled' | 'renewalLockedUntil' | 'renewalLateOpen'> {
  return {
    renewalEnabled: renewal.renewalEnabled,
    ...(renewal.lockedUntil === null
      ? {}
      : { renewalLockedUntil: renewal.lockedUntil.toISOString() }),
    ...(renewal.lateOpen === null
      ? {}
      : {
          renewalLateOpen: {
            state: renewal.lateOpen.state,
            endedAt: renewal.lateOpen.endedAt.toISOString(),
            until: renewal.lateOpen.until.toISOString(),
          },
        }),
  };
}

/**
 * B-P4 round 2 (Q-B2 (a)); 006:T079: the awaited offer's window as `programme.offer` and
 * `programme.reportLateOffer` read it: `awaiting_offer`, the enrollment `confirmed`, session 1's
 * outcome chain delivered. Each decides again under its locks.
 */
async function offerWindowNow(
  tx: Transaction,
  view: ProgrammeView,
  {
    offerTiming,
    // 006:T029 (Q-s10 (a)): a claim holds the offer for at most these hours.
    answerHours,
  }: { readonly offerTiming: OfferTiming; readonly answerHours: NotHeldAnswerHours },
  store: Pick<ProgrammeReadStore, 'assessmentOutcome' | 'lastExtendedAt'>,
): Promise<OfferWindow> {
  if (view.state !== 'awaiting_offer' || view.status !== 'confirmed') return { delivered: false };
  return offerWindowOf(
    // 006:T028 (FR-761): a programme with no assessment counts from its booking.
    await offerBasisOf(view, () => store.assessmentOutcome(tx, view.enrollmentId, answerHours)),
    await store.lastExtendedAt(tx, view.enrollmentId),
    offerTiming,
  );
}

/** An order of the programme as payments answers it for the administrator's page. */
export interface ProgrammeOrderRow {
  readonly id: string;
  readonly kind: 'package' | 'assessment' | 'rest_in_full' | 'instalment';
  readonly instalmentMonth: number | null;
  readonly status: 'created' | 'paid' | 'failed' | 'expired' | 'refunded';
  readonly automatic: boolean;
  readonly declineKind: 'soft' | 'hard' | null;
  readonly createdAt: Date;
}

/** Payments' reads for the administrator's two reads, handed in by the composition root. */
export interface ProgrammeAdminReadPayments extends Pick<
  ProgrammeReadPayments,
  'payee' | 'monthOrders'
> {
  /** Every order of the enrollment, oldest first. */
  readonly ordersOf: (
    tx: Transaction,
    enrollmentId: string,
  ) => Promise<readonly ProgrammeOrderRow[]>;
  /** Whether an `assessment` release is written for the enrollment. */
  readonly assessmentReleased: (tx: Transaction, enrollmentId: string) => Promise<boolean>;
  /** 006:T079: `assessmentFeeStandsOf`, as the decision reads it. */
  readonly feeStands?: AssessmentFeeStandsOf;
  /** 006:T080: `assessmentFeeKeptOf`, as the offer reads it. */
  readonly feeKept?: AssessmentFeeKeptOf;
}

/** What the administrator's reads read of booking's rows and the owners' entries. */
export interface ProgrammeAdminReadStore {
  viewOf(tx: Transaction, enrollmentId: string): Promise<ProgrammeView | null>;
  /** 006:T080 (SRS DEC-186): the package that took this programme's assessment's fee, or null. */
  readonly feeTakenByOf?: typeof feeTakenByOf;
  /** 006:T080: `ProgrammeReadStore`'s own. */
  readonly unusedFeesOf?: typeof unusedFeesOf;
  sessionsOf(tx: Transaction, enrollmentId: string): Promise<readonly MonthSession[]>;
  requestsOf(tx: Transaction, enrollmentId: string): Promise<readonly ProgrammeRequestView[]>;
  openItemsPage(
    tx: Transaction,
    kind: ProgrammeRequestView['kind'],
    after: string | undefined,
    take: number,
  ): Promise<readonly ProgrammeRequestView[]>;
  pausedPage(
    tx: Transaction,
    after: string | undefined,
    take: number,
  ): Promise<readonly PausedProgramme[]>;
  programmesAmong(
    tx: Transaction,
    enrollmentIds: readonly string[],
  ): Promise<ReadonlyMap<string, QueuedProgramme>>;
  /** Sessions' entry: where session 1's outcome chain stands. */
  /** 006:T029 (Q-s10 (a)): `waiting` while a claim holds, for at most `answerHours`. */
  assessmentOutcome(
    tx: Transaction,
    enrollmentId: string,
    answerHours: NotHeldAnswerHours,
  ): Promise<AssessmentOutcome>;
  /** 006:T079: what the assessment waits for, a dispute's ruling or its review, if anything. */
  readonly assessmentWaitsFor: typeof assessmentWaitsForOf;
  /** 006:T079: the decision's own rule of the fee, and the latest `no_offer` extension. */
  readonly feeOnClose: typeof feeOnCloseOf;
  lastExtendedAt(tx: Transaction, enrollmentId: string): Promise<Date | null>;
  /** Identity's: display names by account. */
  namesOf(tx: Transaction, userIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
  clock(tx: Transaction): Promise<Date>;
  /** 006:T047: when the month's renewal opened, and when its weekly time was given back. */
  monthTraceOf(tx: Transaction, enrollmentId: string): Promise<MonthTrace>;
  /** B-FA lane x (Q-a1): the assessment's columns (both postponements, the claim and its answer). */
  assessmentOf(tx: Transaction, enrollmentId: string): Promise<AssessmentRow | null>;
  /** B-FA lane x (Q-a1): the free return's instant and reason. */
  freeReturnOf(
    tx: Transaction,
    enrollmentId: string,
  ): Promise<Pick<FreeProgrammeRow, 'freeReturnedAt' | 'freeReturnReason'> | null>;
  /** 006:T049 (SRS DEC-140): the pair's notes on the programme's track, and every change of them. */
  pairNotesOf(tx: Transaction, pair: NotesPair): Promise<PairNotes | null>;
  /** 006:T048: the weekly times and the offer's swaps, as `programme.get` reads them. */
  weeklyTimesOf: ProgrammeReadStore['weeklyTimesOf'];
  offerSwapsOf: ProgrammeReadStore['offerSwapsOf'];
  notesEditsOf(tx: Transaction, notesId: string): ReturnType<typeof notesEditsOf>;
}

export const programmeAdminReadStore: ProgrammeAdminReadStore = {
  assessmentOf: assessmentRowOf,
  freeReturnOf: freeProgrammeOf,
  viewOf: programmeViewOf,
  feeTakenByOf,
  unusedFeesOf,
  sessionsOf: programmeReadStore.sessionsOf,
  requestsOf: programmeRequestsOf,
  openItemsPage,
  pausedPage,
  programmesAmong: queuedProgrammesAmong,
  assessmentOutcome: assessmentOutcomeHeld,
  assessmentWaitsFor: assessmentWaitsForOf,
  feeOnClose: feeOnCloseOf,
  lastExtendedAt: (tx, enrollmentId) => lastExtendedAt(tx, enrollmentId, 'no_offer'),
  namesOf: displayNamesOf,
  clock: clockTimestamp,
  monthTraceOf,
  pairNotesOf,
  weeklyTimesOf,
  offerSwapsOf: offerSwapsShownOf,
  notesEditsOf,
};

/** The administrator's two reads on the call's transaction. */
export interface ProgrammeAdminReads {
  queue(tx: Transaction, input: ProgrammesQueueInput): Promise<ProgrammesQueueOutput>;
  get(tx: Transaction, enrollmentId: string): Promise<ProgrammesGetOutput>;
}

/** The page size of every admin list (SRS §3.14, FR-412). */
const LIST_PAGE_SIZE_SETTING = 'admin_list_page_size';

/** 006:T079 (SRS DEC-183): what an open `no_offer` item's decision rests on. */
type OpenNoOffer = Pick<ProgrammeRequestItem, 'offerStillOpen' | 'feeOnClose'>;

/** Whether the assessment was held, or what it waits for before anybody knows: its dispute's ruling, or
 *  its review (an item alone says that one). Nothing on a package without one. */
type AssessmentKnown = Pick<
  ProgrammeRequestItem,
  'assessmentHeld' | 'assessmentDisputed' | 'assessmentUnderReview'
>;

/** An item as the administrator's reads show it; what is known of the assessment on a `no_offer` one. */
function requestItemOf(
  item: ProgrammeRequestView,
  known: AssessmentKnown,
  /** 006:T079: the open item's, read by the programme's page only. */
  open?: OpenNoOffer,
): ProgrammeRequestItem {
  return {
    requestId: item.id,
    kind: item.kind,
    ...(item.reason === null ? {} : { reason: item.reason }),
    status: item.status,
    createdAt: item.createdAt.toISOString(),
    ...(item.decidedAt === null ? {} : { decidedAt: item.decidedAt.toISOString() }),
    ...(item.kind === 'no_offer' ? known : {}),
    ...(item.reportedAt === null ? {} : { reportedAt: item.reportedAt.toISOString() }),
    ...(item.kind === 'no_offer' && item.status === 'open' ? open : {}),
  };
}

/** An order of the programme as its page shows it: a month and a decline only where set. */
function orderItemOf(order: ProgrammeOrderRow): ProgrammeOrderItem {
  return {
    paymentId: order.id,
    kind: order.kind,
    ...(order.instalmentMonth === null ? {} : { instalmentMonth: order.instalmentMonth }),
    status: order.status,
    automatic: order.automatic,
    ...(order.declineKind === null ? {} : { declineKind: order.declineKind }),
    createdAt: order.createdAt.toISOString(),
  };
}

/** The administrator's reads over `dependencies` (this section's head). */
export function createProgrammeAdminReads(dependencies: {
  readonly settings: SettingsReader;
  readonly payments: ProgrammeAdminReadPayments;
  readonly store?: ProgrammeAdminReadStore;
  /** 003:T145: the renewals' own rule, over the same settings and payee unless a spec binds one. */
  readonly renewals?: Pick<Renewals, 'notOpenedOf'>;
}): ProgrammeAdminReads {
  const store = dependencies.store ?? programmeAdminReadStore;
  const { payments } = dependencies;
  const renewals =
    dependencies.renewals ??
    createRenewals({ settings: dependencies.settings, payee: payments.payee });
  /** What is known of the assessment; nothing on a package booked again, which has none (FR-761). */
  const known = async (
    tx: Transaction,
    { enrollmentId, assessmentKind }: Pick<ProgrammeView, 'enrollmentId' | 'assessmentKind'>,
  ): Promise<AssessmentKnown> => {
    if (assessmentKind === 'none') return {};
    const answerHours = await answerHoursOf(dependencies.settings);
    const { kind } = await store.assessmentOutcome(tx, enrollmentId, answerHours);
    if (kind === 'delivered') return { assessmentHeld: true };
    const waitsFor = await store.assessmentWaitsFor(tx, enrollmentId);
    if (waitsFor === 'ruling') return { assessmentDisputed: true };
    return waitsFor === 'review' ? { assessmentUnderReview: true } : { assessmentHeld: false };
  };
  const nameIn = (names: ReadonlyMap<string, string>, userId: string) => ({
    displayName: names.get(userId) ?? '',
  });
  // 006:T079 (SRS DEC-183): whether the teacher may still send the offer, by `programme.offer`'s own
  // window, and what approving the item does with the assessment's fee.
  const openNoOfferOf = async (
    tx: Transaction,
    view: ProgrammeView,
    at: Date,
  ): Promise<OpenNoOffer> => {
    const window = await offerWindowNow(
      tx,
      view,
      {
        offerTiming: await readOfferTiming(dependencies.settings),
        answerHours: await answerHoursOf(dependencies.settings),
      },
      store,
    );
    const feeOnClose = await store.feeOnClose(tx, view, payments.feeStands);
    return {
      offerStillOpen: window.delivered && offerInTime(window, at),
      ...(feeOnClose === null ? {} : { feeOnClose }),
    };
  };

  /** The queue's rows of a page: one per paused programme, or one per open item. */
  const rowsOf = async (
    tx: Transaction,
    filter: ProgrammesQueueInput['filter'],
    after: string | undefined,
    take: number,
  ): Promise<
    readonly {
      readonly cursor: string;
      readonly enrollmentId: string;
      readonly item?: ProgrammeRequestView;
    }[]
  > => {
    if (filter === 'paused') {
      return (await store.pausedPage(tx, after, take)).map(({ enrollmentId }) => ({
        cursor: enrollmentId,
        enrollmentId,
      }));
    }
    return (await store.openItemsPage(tx, filter, after, take)).map((item) => ({
      cursor: item.id,
      enrollmentId: item.enrollmentId,
      item,
    }));
  };

  return {
    queue: async (tx, { filter, cursor }) => {
      const pageSize = await dependencies.settings.read(LIST_PAGE_SIZE_SETTING, positiveWhole);
      const rows = await rowsOf(tx, filter, cursor, pageSize + 1);
      const page = rows.slice(0, pageSize);
      const programmes = await store.programmesAmong(tx, [
        ...new Set(page.map(({ enrollmentId }) => enrollmentId)),
      ]);
      const shown = page.flatMap((row) => {
        const programme = programmes.get(row.enrollmentId);
        return programme === undefined ? [] : [{ ...row, programme }];
      });
      const names = await store.namesOf(tx, [
        ...new Set(
          shown.flatMap(({ programme }) => [programme.studentUserId, programme.teacherUserId]),
        ),
      ]);
      // Bounded by the page: one read each where the item's kind needs it.
      const items: ProgrammesQueueOutput['items'] = [];
      for (const { programme, item } of shown) {
        const assessment = item?.kind === 'no_offer' ? await known(tx, programme) : {};
        const payeeVerifiedNow =
          item?.kind === 'pay_blocked'
            ? !(await payments.payee.unverifiedInLiveMode(tx, programme.teacherUserId))
            : null;
        items.push({
          enrollmentId: programme.enrollmentId,
          teacher: nameIn(names, programme.teacherUserId),
          student: nameIn(names, programme.studentUserId),
          state: programme.state,
          pausedSince: isoOrNull(programme.pausedAt),
          request: item === undefined ? null : requestItemOf(item, assessment),
          payeeVerifiedNow,
        });
      }
      const last = page.at(-1);
      return rows.length > pageSize && last !== undefined
        ? { items, nextCursor: last.cursor }
        : { items };
    },

    get: async (tx, enrollmentId) => {
      const view = await store.viewOf(tx, enrollmentId);
      if (view === null) throw new DomainError('NOT_FOUND');
      const at = await store.clock(tx);
      const sessions = monthDue(view) ? await store.sessionsOf(tx, enrollmentId) : [];
      const requests = await store.requestsOf(tx, enrollmentId);
      const orders = await payments.ordersOf(tx, enrollmentId);
      const month = await payments.monthOrders(tx, enrollmentId, view.monthsPaid + 1, at);
      const outcome =
        requests.some(({ kind }) => kind === 'no_offer') || view.state === 'closed'
          ? await known(tx, view)
          : {};
      const openNoOffer = requests.some(
        ({ kind, status }) => kind === 'no_offer' && status === 'open',
      )
        ? await openNoOfferOf(tx, view, at)
        : undefined;
      const unreleased =
        view.state === 'closed' && !(await payments.assessmentReleased(tx, enrollmentId));
      const feeCaseOpen =
        unreleased &&
        outcome.assessmentHeld === false &&
        (await store.feeOnClose(tx, view, payments.feeStands)) === 'asked_back';
      const names = await store.namesOf(tx, [view.studentUserId, view.teacherUserId]);
      // B-FA lane x (Q-a1): the assessment's lines, in turn on the one transaction.
      const assessment = await store.assessmentOf(tx, enrollmentId);
      const free = await store.freeReturnOf(tx, enrollmentId);
      const trace = await store.monthTraceOf(tx, enrollmentId);
      // 006:T049 (FR-801): the pair's notes as they stand, with every change, the newest first.
      const notes = await store.pairNotesOf(tx, notesPairOf(view));
      const edits = notes === null ? [] : await store.notesEditsOf(tx, notes.id);
      const offer = offerOf(view);
      const feeTakenBy = (await store.feeTakenByOf?.(tx, enrollmentId)) ?? null;
      // 006:T080 (SRS DEC-186): the fee as the offer to come will take it off; then as it did, if one came.
      const written = offer === null ? null : (view.feeFrom ?? null);
      const feeFrom =
        view.state === 'awaiting_offer'
          ? await carriedFeeNow(tx, view, payments.feeKept, store.unusedFeesOf)
          : written;
      return {
        enrollmentId,
        teacher: nameIn(names, view.teacherUserId),
        student: nameIn(names, view.studentUserId),
        state: view.state,
        offerDueAt: isoOrNull(view.offerDueAt),
        payBy: isoOrNull(view.payByAt),
        offer:
          offer === null || view.offer === null
            ? null
            : {
                ...offer,
                // 006:T048 (FR-799, FR-800): stretched and swapped times, one read at a time.
                times: offeredTimesOf(
                  await store.weeklyTimesOf(tx, enrollmentId),
                  await store.offerSwapsOf(tx, enrollmentId, view.offer.offeredAt),
                  offer.durationMinutes,
                ),
              },
        plan: view.plan,
        monthsPaid: view.monthsPaid,
        monthCount: view.monthCount,
        nextDueAt: isoOrNull(monthDue(view) ? nextDueOf({ ...view, sessions }) : null),
        pausedAt: isoOrNull(view.pausedAt),
        closedAt: isoOrNull(view.closedAt),
        renewalOpenedAt: isoOrNull(trace.renewalOpenedAt),
        // 003:T145 (L6-10 (a)): why it has not opened, worked out at this read.
        renewalNotOpened:
          trace.renewalOpenedAt === null ? await renewals.notOpenedOf(tx, enrollmentId) : null,
        weeklyTimeReleasedAt: isoOrNull(trace.weeklyTimeReleasedAt),
        orders: orders.map(orderItemOf),
        requests: requests.map((item) => requestItemOf(item, outcome, openNoOffer)),
        // Whether a card is saved, never a card detail (Q-9 (a), SC-707).
        cardSaved: month.cardSaved === true,
        ...(unreleased && outcome.assessmentUnderReview !== true ? outcome : {}),
        ...(feeCaseOpen ? { feeCaseOpen } : {}),
        assessmentKind: view.assessmentKind,
        ...(feeFrom === null ? {} : { feeFromEnrollmentId: feeFrom }),
        ...(feeTakenBy === null ? {} : { feeTakenByEnrollmentId: feeTakenBy }),
        freeReturn:
          free === null || free.freeReturnedAt === null || free.freeReturnReason === null
            ? null
            : { returnedAt: free.freeReturnedAt.toISOString(), reason: free.freeReturnReason },
        postponements: {
          studentPostponedAt: isoOrNull(assessment?.studentPostponedAt ?? null),
          teacherPostponedAt: isoOrNull(assessment?.teacherPostponedAt ?? null),
        },
        notHeld: notHeldLineOf(assessment?.claim ?? null),
        notes:
          notes === null
            ? null
            : {
                text: notes.text,
                editedAt: notes.editedAt.toISOString(),
                hidden:
                  notes.hidden === null
                    ? null
                    : { hiddenAt: notes.hidden.at.toISOString(), reason: notes.hidden.reason },
                edits: edits.map(({ editedAt, oldHiddenAt, ...texts }) => ({
                  ...texts,
                  oldHidden: oldHiddenAt !== null,
                  editedAt: editedAt.toISOString(),
                })),
              },
      };
    },
  };
}

/** B-FA lane x (Q-a1): the claim as the administrator's page shows it, or null when none was made. */
function notHeldLineOf(claim: AssessmentRow['claim']): ProgrammesGetOutput['notHeld'] {
  if (claim === null) return null;
  return {
    by: claim.by,
    reason: claim.reason,
    claimedAt: claim.at.toISOString(),
    sessionId: claim.sessionId,
    answer: claim.answer,
    answeredAt: isoOrNull(claim.answeredAt),
  };
}
