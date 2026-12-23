// PUBLIC ENTRY of the booking module (T017). Other modules import this file and nothing below it (R-API-3).
import type { Database } from '../../platform/db/prisma.repository.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { CatalogUse } from '../catalog/index.js';
// T070 of specs/004-sessions: the window settings a closing's hold reads.
import { windowDaysOf } from '../sessions/index.js';
import {
  type AvailableTeacherReads,
  createAvailableTeachers,
} from './available-teachers.service.js';
import { packageEnrollmentCounts, packageHasEnrollment } from './catalog-use.repository.js';
import {
  type DiscoveryCatalog,
  DiscoveryService,
  type DiscoveryServices,
} from './discovery.service.js';
import { createNearestSlots } from './nearest-slot.service.js';
// 002:T245: the student and the last date of a booked slot.
import { slotBookingsOf } from './slot-bookings.service.js';
import {
  SLOT_RELEASE_BUFFER_SETTING,
  slotInUse,
  slotReleaseBufferWeeks,
  stretchHeld,
} from './slot-occupancy.service.js';
// 005:T011: the `Pairings` port's enrollment reads (at the end of this file).
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { PairingParty } from '../moderation/index.js';
import { enrollmentTermsById } from './enrollment-side.repository.js';
// 005:T013: `paired`'s one read on the pair (T011's follow-up).
import { pairedEnrollmentExists } from './enrollment-side.repository.js';
import { createRenewals } from './renewals.service.js';
// B-MW lane h, Q-h1 (§H 66 (1)): the teacher's schedule's held colour.
import { openRequestHoldsOn } from './time-requests.repository.js';
// B-FA lane x (Q-p4): the profile's `bookAgainOpen`, `bookAgain`'s own pair check and reads.
import { transactionsOver } from '../../platform/db/transaction.repository.js';
import { assessmentOutcome } from '../sessions/index.js';
import { pairProgrammesOf, wishedClosesAmong } from './book-again.repository.js';
import { bookAgainSwitchOn, heldAnAssessment, heldOnTrackOf } from './book-again.service.js';
// 006:T080 (SRS DEC-186): the profile's `carriedFee`, by the booking's own rule.
import { type AssessmentFeeKeptOf, carriedFeeOf } from './carried-fee.service.js';
import type { ProgrammeQuotes } from './programme-quotes.service.js';

/**
 * What catalog's `CatalogUse` port asks of booking (T020, R-207), on the caller's transaction:
 * whether a slot is in use and whether a package has an enrollment. `slotInUse` takes R-205's
 * release since T026: the clock, and the buffer when a confirmed enrollment needs it.
 */
export { packageHasEnrollment } from './catalog-use.repository.js';
export { type SlotRelease, slotInUse } from './slot-occupancy.service.js';
/** Each of a teacher's packages' enrollments, for catalog's list (T018). */
export { packageEnrollmentCounts } from './catalog-use.repository.js';
/** The `order_failed` outcome the payments module's order branch appends (T038, R-214). */
export { recordOrderFailed } from './order-failed.repository.js';

/**
 * Catalog's `CatalogUse` port over booking's answers (T020, T026), bound once by `main.ts`: a slot's
 * release reads the clock, and `slot_release_buffer_weeks` when it needs it.
 */
export function createCatalogUse({
  settings,
  now = () => new Date(),
}: {
  readonly settings: SettingsReader;
  readonly now?: () => Date;
}): CatalogUse {
  const release = {
    now,
    bufferWeeks: () => settings.read(SLOT_RELEASE_BUFFER_SETTING, slotReleaseBufferWeeks),
    // T070 of specs/004-sessions: a closing's hold keeps the slot in use; its window read when needed.
    windowDays: windowDaysOf(settings),
  };
  // 006:T028 (B-FA; SRS DEC-116): the renewal's slot read, over the same settings. B-FA lane r2
  // (2026-12-01): the switch's lock and the late open went with the package's switch (now each
  // enrollment's, `programme.setRenewal`).
  const renewals = createRenewals({ settings });
  return {
    slotInUse: (tx, slotId) => slotInUse(tx, slotId, release),
    packageHasEnrollment,
    packageEnrollmentCounts,
    openRenewalOnSlot: async (tx, slotId) => {
      const open = await renewals.openOnSlot(tx, slotId);
      return open === null ? null : { studentUserId: open.studentUserId, until: open.payByAt };
    },
    requestHoldsOf: openRequestHoldsOn,
    // 002:T245: the student and the last date of each booked slot.
    bookingsOf: slotBookingsOf,
    // 006:T048: a stretched time's minutes, by the occupancy's own rule.
    stretchHeld: (tx, reaches) => stretchHeld(tx, reaches, release),
  };
}

/**
 * Booking's reads for discovery (T026, R-205): the nearest free slot of each teacher of a page, on
 * the caller's transaction, exported for the probe of its queries
 * (`tests/db-integrity/discovery-slots.spec.ts`).
 */
export { createNearestSlots, type NearestSlot, nearestFreeSlots } from './nearest-slot.service.js';

/** The `booking` namespace, mounted by `app.router.ts` (T032). */
export { bookingRouter } from './booking.router.js';
/**
 * `booking.slots`' services over the process's client (T032), and its read on the caller's
 * transaction over the owners' entries, exported for the probe of its queries
 * (`tests/db-integrity/booking-slots.spec.ts`).
 */
export {
  type BookingServices,
  type BookingStudent,
  bookingSlotsOf,
  bookingSlotsStore,
  createBookingServices,
} from './booking-slots.service.js';

/**
 * The lists (T049, FR-390 to FR-393, FR-395): the `enrollments` namespace and the teacher's
 * `teacher.students` and `teacher.today`, mounted by `app.router.ts`; their services are part of
 * `BookingServices`. The reads on the caller's transaction over the owners' entries, exported for
 * the probe of their queries (`tests/db-integrity/enrollment-lists.spec.ts`).
 */
export { enrollmentsRouter } from './enrollments.router.js';
export { teacherStudentsRouter, teacherTodayProcedure } from './teacher-students.router.js';
export {
  createEnrollmentListServices,
  type EnrollmentListServices,
  type EnrollmentListsStore,
  enrollmentListsStore,
  studentEnrollmentOf,
  studentEnrollmentsOf,
  // 002:T233: the student's home, for its probe over the rows (`tests/db-integrity/student-home.spec.ts`).
  studentHomeOf,
  // 002:T243: the teacher's «اليوم», for its probe (`tests/db-integrity/teacher-today.spec.ts`).
  teacherHomeOf,
  teacherStudentOf,
  teacherStudentsOf,
  teacherTodayOf,
} from './enrollment-lists.service.js';

/** The `discovery` namespace, mounted by `app.router.ts` (T026). */
export { discoveryRouter } from './discovery.router.js';
export type {
  CatalogDiscoveryCard,
  CatalogDiscoveryPage,
  DiscoveryCatalog,
  DiscoveryServices,
} from './discovery.service.js';
/**
 * 003:T137 (FR-416): «معلمون متاحون هذا الأسبوع», `discovery.available`'s read: its factory over the
 * process's client, and the read on the caller's transaction with its owners' reads, exported for the
 * probe of its queries (`tests/db-integrity/available-teachers.spec.ts`; Q-D2, the owner's word).
 */
export {
  type AvailableTeacherReads,
  availableTeacherReads,
  type AvailableTeachers,
  availableTeachersOf,
  createAvailableTeachers,
} from './available-teachers.service.js';

/**
 * The `discovery` procedures' services (T026): catalog's discovery service through the seam, and
 * booking's nearest slots over the process's client. 003:T137 (FR-416): `available`, booking's
 * «معلمون متاحون هذا الأسبوع» over the same client (`createAvailableTeachers`).
 */
export function createDiscoveryServices({
  catalog,
  database,
  settings,
  now,
  availableReads,
  assessmentFeeKept,
  quotes,
}: {
  readonly catalog: DiscoveryCatalog;
  readonly database: Database;
  readonly settings: SettingsReader;
  /** 006:T080 (SRS DEC-186): payments' read and pricing's quotes, for the profile's `carriedFee`. */
  readonly assessmentFeeKept?: AssessmentFeeKeptOf;
  readonly quotes?: Pick<ProgrammeQuotes, 'quoteOf'>;
  readonly now?: () => Date;
  /** 003:T137: the available teachers' owners' reads; a spec may stand them in. */
  readonly availableReads?: AvailableTeacherReads;
}): DiscoveryServices {
  const reads = transactionsOver(database);
  return new DiscoveryService({
    catalog,
    nearest: createNearestSlots({ database, settings, ...(now === undefined ? {} : { now }) }),
    available: createAvailableTeachers({
      database,
      settings,
      ...(now === undefined ? {} : { now }),
      ...(availableReads === undefined ? {} : { reads: availableReads }),
    }),
    // B-FA lane x (T030; Q-p4): the profile's `bookAgainOpen`, `bookAgain`'s own pair check over
    // its own reads (`book-again.service.ts`), on a read transaction of its own.
    bookAgain: {
      // 006:T046 (FR-791, FR-793): per track, on that track's rule and its own switch.
      heldWith: (studentUserId, teacherUserId, track) =>
        reads.run((tx) =>
          heldAnAssessment(
            tx,
            { studentUserId, teacherUserId, track: heldOnTrackOf(track) },
            {
              programmesOf: pairProgrammesOf,
              outcome: assessmentOutcome,
              wishedCloses: wishedClosesAmong,
            },
          ),
        ),
      // 006:T033 (FR-763): off, the button hidden, by `bookAgain`'s own switch read.
      switchOn: (track) => bookAgainSwitchOn(settings, track),
      // 006:T080: the fee the package booked now would carry, as the student paid it.
      carriedFee: (studentUserId, teacherUserId, track) =>
        reads.run(async (tx) => {
          const pair = { studentUserId, teacherUserId, track };
          const feeFrom = await carriedFeeOf(tx, pair, assessmentFeeKept);
          const paid = feeFrom === null ? null : await quotes?.quoteOf(tx, feeFrom, 'assessment');
          return paid == null ? null : paid.total;
        }),
    },
  });
}

/**
 * Holds (T033, FR-351 to FR-353, FR-363, FR-PAYG-19, R-208), each on the caller's transaction:
 * placing one (`checkout.hold`, T036), releasing holds with their reason (FR-BOOK-12's new checkout,
 * T036; the sweeps, T040; the terminations, T041), releasing a slot's and a student's expired holds,
 * and FR-PAYG-19's re-hold of a paid enrollment (T039). The orders' standing is payments'
 * `orderStandingsOf`, handed in by the caller (R-208). `readHoldTerms` reads the hold's settings
 * before the caller's transaction; `payByOf` is the instant Pay stops being accepted (B30, FR-355,
 * FR-358); `holdsStore` is the placement's store over the owners' entries,
 * exported for the probes (`tests/db-integrity/hold-concurrency.spec.ts`).
 */
export {
  type EnrollmentToHold,
  type HeldRow,
  type HoldRequest,
  type HoldScope,
  type HoldsStore,
  holdsStore,
  type HoldStudent,
  type HoldTerms,
  type OrderStanding,
  type OrderStandings,
  payByOf,
  type PlacedHold,
  placeHold,
  readHoldTerms,
  type ReleasedHolds,
  type ReleaseReason,
  releaseExpiredHolds,
  releaseHolds,
  reholdEnrollment,
} from './holds.service.js';
/**
 * Booking's one writer of `enrollment_events` rows (T033, R-216, FR-385), on the caller's transaction
 * holding the enrollment's lock (and the payment's when the row names one).
 */
export {
  type EnrollmentCancellationReason,
  type EnrollmentOutcome,
  recordEnrollmentEvents,
} from './enrollment-events.repository.js';
/**
 * T008 of specs/004-sessions (R-301, R-322, R-323 GAP-1, U3): sessions' `EnrollmentSide` port over
 * booking's rows, each function on the caller's transaction, each status move with its
 * `enrollment_events` row; bound once by `main.ts` and `worker.ts`.
 */
export { createEnrollmentSide } from './enrollment-side.service.js';
/**
 * The confirm job's booking (T039, R-215, FR-361, FR-362, FR-375, FR-PAYG-19), each on the job's
 * transaction: an enrollment's parties read with no lock; every lock the confirmation takes, in
 * T005's order, and the enrollment read under them; `confirmEnrollment`, the only writer of
 * `confirmed_at` (R-HONEST-1); and the refusal of a paid event.
 */
export {
  type Confirmation,
  confirmationPartiesOf,
  confirmEnrollment,
  type EnrollmentParties,
  type LockedEnrollment,
  lockForConfirmation,
  type Refusal,
  refuseEnrollment,
} from './confirmation.service.js';
/**
 * The expiry sweeps' reads (T040, FR-364), on the caller's transaction and with no lock, the release
 * locking what it decides on: a page of the expired active holds with no enrollment (`expire-holds`)
 * and with one (`expire-pending-payments`).
 */
export { expiredCheckoutHoldIds, expiredEnrollmentHoldIds } from './hold-expiry.repository.js';
/**
 * What `payments`' checkout asks of booking (T036, FR-BOOK-12, FR-356, R-208), each on the caller's
 * transaction: a new checkout's hold with FR-BOOK-12's release of the student's own (its payable
 * order thrown as `PayableCheckout` for the caller to cancel outside any transaction), and a Retry's
 * enrollment and hold, read first and then locked in T005's order. T175: `checkoutTeacherName`, the
 * teacher's name through the visibility predicate, read again by `checkout.hold`'s replay.
 */
export {
  type CheckoutEnrollmentRow,
  type CheckoutHold,
  type CheckoutHoldDependencies,
  type CheckoutHoldStore,
  checkoutHoldStore,
  type CheckoutPrices,
  checkoutTeacherName,
  type HeldOrders,
  type HeldOrdersOf,
  lockOrderTarget,
  type OrderTargetStore,
  orderTargetStore,
  PayableCheckout,
  type PayableOrder,
  type PayableProgrammeOrderOf,
  placeCheckoutHold,
  previousCheckout,
  type RetryTarget,
  retryTargetOf,
  summaryOf,
} from './checkout-holds.service.js';
/**
 * `checkout.current`'s and `checkout.status`'s reads (T037, FR-358, FR-380 to FR-386), each on the
 * caller's transaction: the student's own unexpired hold with its package's summary now, and the
 * student's own enrollment as the server holds it.
 */
export {
  activeProgrammeEnrollmentsOf,
  type CheckoutReadsStore,
  checkoutReadsStore,
  type CurrentHold,
  currentHoldOf,
  type EnrollmentStatusAnswer,
  enrollmentStatusOf,
} from './checkout-reads.service.js';
/** The student's own enrollment of that id, or null (T037, M3), on the caller's transaction. */
export { studentEnrollment as studentCheckoutEnrollment } from './checkout-holds.repository.js';
/**
 * `checkout.pay`'s part (T036, FR-354, FR-386, R-209; the owner's decisions of 2026-11-03): the
 * checks before the gateway, and the transaction that writes the enrollment with the id the caller
 * drew and links the hold, each on the caller's transaction; `summaryChanges` is
 * `SUMMARY_CHANGED`'s comparison. The hold's package is its `slot_holds.package_id`, the count its
 * overlap check ran on its `session_count`.
 */
export {
  type Enrolment,
  enrollOnHold,
  type HeldTerms,
  type PayStore,
  payStoreOver,
  type PayOrderTerms,
  type PayTarget,
  payTargetOf,
  payTermsOf,
  feeInCountry,
  quotedOf,
  type QuotedSummary,
  summaryChanges,
} from './pay.service.js';
/**
 * Booking's consequence of an account's end (T041, R-219, FR-PAYG-6), subscribed to identity's
 * `AccountConsequences` by `main.ts` with payments' `orderStandingsOf`: the holds on an ended
 * teacher's slots and an ended student's own hold released, their enrollments awaiting payment
 * cancelled with one `enrollment_events` row each, on the termination's transaction after its
 * account lock.
 */
export {
  type ActiveHoldScope,
  type ConfirmedEnrollment,
  type TerminationDependencies,
  type TerminationStore,
  terminationStore,
  terminationSubscriber,
} from './termination.subscriber.js';
/**
 * T004 of specs/004-sessions (FR-487, R-327): of some people, those a party of an enrollment with an
 * open matter, whose files a deletion and `erase-deleted-files` leave in place; no lock. Bound by
 * `main.ts` to identity's `FileHold` port and by `worker.ts` to the job's `held`.
 */
export { heldFileOwnersAmong } from './held-files.service.js';
/**
 * T080 of specs/004-sessions (FR-511; SRS FR-AUTH-14 as amended, DEC-67; the note under T080,
 * Q-R11 (a), N4): how many ongoing enrollments an account has (R1 T206: a count), on the deletion's transaction after
 * the account's lock. Bound by `main.ts` to identity's `OngoingEnrollments` port, as `FileHold` is.
 */
export {
  createOngoingEnrollments,
  type OngoingEnrollmentsCount,
} from './ongoing-enrollments.repository.js';
/**
 * T034 of specs/004-sessions (kernel.md's `party_*` row; the owner's decision of 2026-11-11 on
 * lane A's questions, item 3): the account's active holds, the ones this subscriber releases,
 * locked in one call, and the enrollments they were placed for; a dispute's `party_*` ruling takes
 * them after the slots' keys and before the enrollments.
 */
export { type LockedHolds, lockActiveHoldsOf } from './termination.subscriber.js';
/**
 * Each enrollment's session length (T048, ADR 0009 D2), for the time zone re-resolution job, on the
 * caller's transaction and with no lock.
 */
export { sessionLengthsOf } from './session-lengths.repository.js';
/**
 * The admin's payments monitor's reads (T052, FR-400, R-220), on the caller's transaction with no
 * lock: a page of orders' enrollments, each one's student and status, and one enrollment's package,
 * status, progress and outcomes. `payments` reads them here and never reads `enrollments` itself.
 */
export {
  type MonitoredEnrollment,
  monitoredEnrollmentOf,
  type OrderEnrollmentParty,
  orderEnrollmentPartiesAmong,
} from './order-enrollments.service.js';
// 003:T105 (Q-B1-6 (a), the owner's answer of 2026-11-18): the same read of some enrollments in one
// statement (their parties, status, track and count), for payments' releases of the teacher's share.
export { enrollmentsAmong, type OrderEnrollmentRow } from './order-enrollments.repository.js';
// 003:T149 as amended (the owner, 2026-12-23): of some recitation months, those whose student went on
// with the same teacher, the next month paid, for the release at a month's end; no lock.
export { wentOnWithTeacherAmong } from './went-on.service.js';
/**
 * T070 of specs/004-sessions (FR-503; SRS FR-CANCEL-9, DEC-69; contracts/admin-surface.md,
 * `enrollments.releaseSlot`): the administrator surface's `enrollments` namespace, mounted by
 * `admin.router.ts` (the integration's line, N9), and the release it calls on the administrator call's
 * transaction, composed by the admin module.
 */
export { enrollmentsAdminRouter } from './enrollments-admin.router.js';
export {
  createHeldSlotRelease,
  type HeldSlotRelease,
  type SlotReleaseDependencies,
} from './slot-release.service.js';
/**
 * T074 of specs/004-sessions (FR-505; DEC-69; the note under T074, Q-R1 (a), N1, N2, Q-R4 (a)): the
 * hourly sweep that records, once, the end of each held closing's hold (one `enrollment_events` row
 * `slot_hold_ended`), each enrollment on its own transaction under its lock; built and scheduled by
 * `jobs/close-slot-holds.ts`.
 */
export {
  createSlotHoldEndSweep,
  type SlotHoldEndDependencies,
  type SlotHoldEndRun,
  type SlotHoldEndStore,
  slotHoldEndStore,
  type SlotHoldEndSweep,
} from './slot-hold-end.sweep.js';

// ---------------------------------------------------------------------------------------------
// 005:T006 (FR-603, FR-608; the note under T006, Q1 (a), Q4 (a), Q-A3 (a)): the enrollment an
// ijazah request is sent from, read by certification on its transaction (its parties, snapshot
// subject and track, status; no lock of its own), and the port `EnrollmentIjazahRequests` the
// enrollment reads' `ijazahRequest` comes through, which `main.ts` binds to certification's entry
// and hands to `createBookingServices` (booking imports no certification).
export { type IjazahEnrollmentRow, ijazahEnrollmentOf } from './ijazah-enrollment.repository.js';
export type { EnrollmentIjazahRequests } from './enrollment-lists.service.js';

// ---------------------------------------------------------------------------------------------
// 005:T011 (FR-611, FR-614; research R-408; the note under T011): moderation's
// `Pairings.partyOfEnrollment` and `Pairings.paired`, bound by `main.ts`, each on the caller's
// transaction with no lock (an enrollment's parties never change); a soft-deleted enrollment is
// absent from both reads (the client's extension, T148). The parties are compared, never their
// genders (Q-R5 (a)).

/** The enrollment and the other party when `userId` is one of its two; else null, as an unknown id. */
export async function partyOfEnrollment(
  tx: Transaction,
  enrollmentId: string,
  userId: string,
): Promise<PairingParty | null> {
  const terms = await enrollmentTermsById(tx, enrollmentId);
  if (terms === null) return null;
  if (terms.studentUserId === userId) {
    return { enrollmentId: terms.id, counterpartUserId: terms.teacherUserId };
  }
  if (terms.teacherUserId === userId) {
    return { enrollmentId: terms.id, counterpartUserId: terms.studentUserId };
  }
  return null;
}

/**
 * Whether an enrollment of any status joins the two people, either as the student (ADR 0006).
 * 005:T013 settles T011's follow-up: one read of at most one row on the pair
 * (`pairedEnrollmentExists`), no longer every enrollment of `userId`.
 */
export function paired(tx: Transaction, userId: string, otherUserId: string): Promise<boolean> {
  return pairedEnrollmentExists(tx, userId, otherUserId);
}

// 005:T031 of specs/005-certification (FR-630; R-414; the note under T031, Q-D1 (a)): what an
// administrator's deletion of a teacher reads of booking, on the deletion's transaction after the
// account's lock: `live` is `createOngoingEnrollments`' second method (above), and the teacher's
// enrollment ids, which `main.ts` composes with moderation's `openCompensationCasesAmong` into
// identity's `OpenCases` port.
export { enrollmentIdsOfTeacher, hasLiveEnrollment } from './ongoing-enrollments.repository.js';

// ---------------------------------------------------------------------------------------------
// 005:T013 (FR-615; research R-409; contracts/admin-surface.md, `genderFlags.get`): a person's
// `confirmed` enrollments, as student or teacher, in id order, with no lock (a soft-deleted one
// left out), for the admin module's preview of what a gender correction would end.
export { confirmedEnrollmentsOf } from './termination.repository.js';

// ---------------------------------------------------------------------------------------------
// 005:T016 of specs/005-certification (FR-619; SRS DEC-70; the note under T016, Q-N1 (a) to Q-N3
// (a)): the payment pushes. `PaymentOutcomeNotices` is the port booking's one writer of
// `enrollment_events` rows hands each payment outcome to, on its transaction; `main.ts` and
// `worker.ts` bind it to the notifications module's `NotificationWriter`. `withOutcomeNotices` runs
// a payment transaction with an after-commit list of its own bound to it, so the writer queues the
// push once that transaction has committed.
export {
  type PaymentNotice,
  type PaymentNoticeKind,
  type PaymentOutcomeNotices,
  withOutcomeNotices,
} from './payment-outcome-notices.port.js';
// 005:T016 (the follow-up under T016, fixed in B48): the students a payment path pushes, key-shared
// first by a path that holds no lock yet (payments' order events, the sweeps).
export { keyShareStudentsOfEnrollments } from './enrollment-events.repository.js';
export { keyShareStudentsOfHolds } from './holds.repository.js';

// ---------------------------------------------------------------------------------------------
// 006:T005 of specs/006-programme (FR-701, R-504; U-1, N-12): the programme's side of a booking. A
// reader that answers the programme closed, for a caller with no settings bound; the confirmed
// assessment's programme row, written `awaiting_offer` by the confirm step on its transaction; and
// the student's active programmes' weekly times in a window, which `EnrollmentSide` answers to
// sessions.
export {
  closedProgramme,
  type ProgrammeRates,
  type ProgrammeReader,
  programmeTimesOf,
  startProgramme,
} from './programmes.service.js';

// 006:T007 of specs/006-programme (FR-705; R-505, R-506; K-5): the `programme` namespace's services
// (`programme.offer`, part of `BookingServices`), built over the kernel's idempotency, the settings
// and payments' `programmeOfferAmountsOf`, which `main.ts` hands in (booking imports nothing of
// payments, R-208); its router, mounted by `app.router.ts`. `offerWindowOf` is the offer's
// deadline from session 1's outcome, T008's seam.
export { programmesRouter } from './programmes.router.js';
export {
  createProgrammeServices,
  offerWindowOf,
  type ProgrammeServiceDependencies,
  type ProgrammeServices,
} from './programmes.service.js';

// ---------------------------------------------------------------------------------------------
// 006:T008 of specs/006-programme (FR-706, FR-706a, FR-706b, FR-709; R-505, R-508, R-510, R-513;
// B-P2's conflict check, Q-2 (a), Q-3 (a) amended, Q-7 (a)): the windows as pure functions and their
// step for T015's sweep (`advance-programmes` runs `createProgrammeWindows`' step under each
// programme's row lock); the administrators' `programmes.decide` (`programmes-admin.router.ts`,
// mounted under `programmes` by `admin.router.ts`), over the services `main.ts` builds; and the close
// hook's payments' entry, which the composition root hands in (booking imports no payments, R-208).
export {
  type NoOfferFacts,
  noOfferStep,
  offerDueOf,
  type OfferTiming,
  payByPassed,
  type PayStep,
  type PayWindowFacts,
  payWindowStep,
} from './programmes.rules.js';
export {
  createProgrammeWindows,
  type ProgrammeWindowDependencies,
  type ProgrammeWindows,
  type WindowStepOutcome,
} from './programmes.service.js';
// 006:T015 of specs/006-programme (FR-714, FR-717, FR-721; R-507, R-508; SRS DEC-110, DEC-113; Q-1
// (a), Q-3 (a)): the sweep's page and its month steps for `advance-programmes`, with payments'
// answer of the month's orders and its automatic charge handed in (booking imports no payments).
export {
  type AutomaticOrderFacts,
  type MonthOrders,
  type MonthStepKind,
} from './programmes.rules.js';
export {
  createProgrammeMonths,
  type MonthOrdersOf,
  type MonthStepDone,
  type MonthSurvey,
  type ProgrammeChargeRequest,
  type ProgrammeCharges,
  type ProgrammeMonthDependencies,
  type ProgrammeMonths,
  type RecordedProgrammeCharge,
  SWEEP_SUSPENSIONS,
} from './programmes.service.js';
export { programmesToSweep, type SweptProgramme } from './programmes.repository.js';
// 006:T026 (B-FA; the owner's W-1 (b) of 2026-12-01): the programme's rows payments' targets are built
// from, each carrying the assessment's kind and the programme's rates; read with no lock by
// `tests/db-integrity/programme-targets.spec.ts`, under the callers' locks by booking's checks.
export {
  type AssessmentKind,
  type PayEnrollment,
  payEnrollmentOf,
  programmeMonthOf,
  type ProgrammeMonthRow,
} from './programmes.repository.js';
export {
  createProgrammeDecisions,
  // 006:T021 (B-P4, Q-1 (a) amended): payments' entries a `charge_unknown` decision is handed.
  type ProgrammeChargeDecisionPayments,
  type ProgrammeDecision,
  type ProgrammeDecisionDependencies,
  type ProgrammeDecisions,
} from './programme-requests.service.js';
export { type DeleteProgrammeCard } from './programme-close.service.js';
export { programmesAdminRouter } from './programmes-admin.router.js';
// 005:T043, 004:T099 (batch A1): chat's blocks as booking reads them, which chat implements.
export type { ChatBlocks } from './chat-blocks.port.js';
// 003:T144 (batch A1): the pair's two declared genders compared, for the confirm job too.
export { type GenderPair, gendersDiffer } from './pair-gender.js';

// 006:T009 of specs/006-programme (FR-710 to FR-713; R-507, R-509; FR-BOOK-12): `programme.pay`'s
// check, run by payments' checkout before the gateway and again under the record's locks, with
// payments' read of the orders it touches handed in (booking imports nothing of payments, R-208).
export {
  type CheckoutOrdersAmong,
  checkedProgrammePay,
  type ProgrammeLog,
  type ProgrammePayment,
  type ProgrammePayOrders,
  type ProgrammePayTarget,
  recordProgrammePaid,
} from './programmes.service.js';
// 006:T016 of specs/006-programme (FR-715, FR-716; R-509; FR-BOOK-12; the owner's approval of lane
// d's stop, 2026-11-24): `programme.renew`'s check, run by payments' checkout as `programme.pay`'s is,
// with payments' reads of the orders handed in, and the early-renewal days' setting it reads.
export {
  checkedProgrammeRenew,
  PROGRAMME_RENEW_EARLY_DAYS_SETTING,
  type ProgrammeRenewTarget,
} from './programmes.service.js';
// 006:T018 of specs/006-programme (FR-726, FR-727; the owner's approval of lane f's stop,
// 2026-11-24): the administrator's `programmes.queue` and `programmes.get`, and the payments reads
// `main.ts` hands to them and to `programme.get` (booking imports nothing of payments, R-208).
export {
  createProgrammeAdminReads,
  type ProgrammeAdminReadPayments,
  type ProgrammeAdminReads,
  type ProgrammeReadPayments,
} from './programmes.service.js';
// 006:T025 of specs/006-programme (B-FA; SRS DEC-115; FR-735 to FR-737, FR-759): a track's free
// assessment offer, the administrators' `freeOffers` (mounted under `freeOffers` by
// `admin.router.ts`, its `006:` block), over the services `main.ts` builds; and the end-date step
// `end-free-offers` runs, with the admin module's audit writer `worker.ts` hands in.
export { freeOffersAdminRouter } from './free-offers.router.js';
export {
  createFreeOfferAdmin,
  createFreeOfferEnds,
  type FreeOfferAdmin,
  type FreeOfferEnds,
} from './free-offers.service.js';
// 006:T026 of specs/006-programme (B-FA; SRS DEC-115; FR-738 to FR-745): the student's free
// assessment, `booking.assessment.bookFree` and `.freeStatus` (merged into `booking` by
// `app.router.ts`, its `006:` block), over the services `main.ts` builds with sessions' generation
// and payments' payable programme order handed in.
export { freeAssessmentRouter } from './free-assessment.router.js';
export {
  createFreeAssessmentServices,
  type FreeAssessmentSchedule,
  type FreeAssessmentServices,
  type GenerateAssessment,
} from './free-assessment.service.js';
// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-761): a later recitation package with the
// same teacher, booked with no assessment, `booking.programme.bookAgain` (merged into `booking` by
// `app.router.ts`, its `006:` block), over the services `main.ts` builds with payments' payable
// programme order handed in; `offerSessionCountOf`, the offer's N from the snapshot (the confirm
// step's count).
export { bookAgainRouter } from './book-again.router.js';
export {
  // 006:T052 (FR-803): the one rule «احجز مجددًا مع الشيخ» is drawn by, for one pair or a page's.
  assessmentsHeldAmong,
  BOOK_AGAIN_SETTING,
  type BookAgainOpen,
  bookAgainOpenAmong,
  type BookAgainPair,
  bookAgainSwitchOn,
  // 006:T046 (FR-793): the ijazah track's own switch, a top switch.
  IJAZAH_BOOK_AGAIN_SETTING,
  type BookAgainServices,
  createBookAgainServices,
  heldAnAssessment,
} from './book-again.service.js';
// 002:T250 (SRS DEC-165): the switch of every new booking and its refusal, asked by `checkout.hold` and
// `checkout.pay` (payments) and read by `platform.publicConfig`.
export { NEW_BOOKINGS_SETTING, newBookingsOff, newBookingsOn } from './new-bookings.js';
export { offerSessionCountOf } from './programmes.repository.js';
// 006:T080 (SRS DEC-186): the enrollment whose assessment's fee is taken off a programme's offer.
export type { AssessmentFeeKeptOf } from './carried-fee.service.js';
export { feeEnrollmentOf } from './programmes.repository.js';
// 006:T028 (SRS DEC-116, FR-754): the recitation renewal; at the package's end its page (`due`) and its
// step (`openAtEnd`), run by the `advance-programmes` sweep (PR #165 r1 Major 1, not the close hook).
// B-FA lane r2 (006:T028 amended): and the renewal's days to pay, read by `platform.publicConfig`.
export {
  createRenewals,
  type RenewalDependencies,
  RENEWAL_PAY_DAYS_SETTING,
  type Renewals,
  type RenewalSwitchView,
} from './renewals.service.js';
// 006:T026 (B-FA; SRS DEC-115, FR-743): the programme's own end (`offer_declined`, `offer_lapsed`,
// `assessment_refused`, `programme_stopped`), booking's one close of a programme's enrollment, the
// caller holding the programme's row, then the enrollment's; `free-booking.spec.ts` closes a free
// assessment «not continued» through it, as the programme's own paths do.
export { endProgramme, type ProgrammeEndReason } from './programme-close.service.js';
// 006:T039 (B-MW lane c1; ADR 0028 D1; SRS DEC-121): an enrollment's weekly times from
// `enrollment_slots`, current in the student's order and the replaced ones still held; sessions'
// generation, restore and make-up read them through this entry (lane c2).
export {
  type EnrollmentTime,
  type EnrollmentTimes,
  enrollmentTimes,
} from './enrollment-slots.repository.js';

// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-123, DEC-125; ADR 0028 D3, D4): the time
// requests. `createTimeRequestAdmin`, the administrator's cancel and return, bound by `main.ts`;
// `createTimeRequests`' sweep, `expire-time-requests`, bound by `worker.ts` (the user surface's are
// `createBookingServices`' own).
export {
  createTimeRequestAdmin,
  createTimeRequests,
  type SweepAction,
  type TimeRequestAdmin,
  type TimeRequestServices,
  type TimeRequestSweep,
} from './time-requests.service.js';

// 004:T102: the admin home's counts of this module's queues, read on the home's transaction.
export { readProgrammeItemQueue } from './programmes.repository.js';

// 002:T248 (SRS DEC-163; FR-NOTIF-2 as amended): the names and the times of the notification centre's
// rows, read from the ids they carry; `main.ts` binds it to `createNotificationCentre`'s `detailsOf`.
export {
  createNotificationDetails,
  type NotificationDetails,
  type NotificationDetailsReader,
  type NotificationDetailsStore,
  notificationDetailsStore,
  type NotifiedRow,
} from './notification-details.service.js';
