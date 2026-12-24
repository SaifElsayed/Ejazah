// T036 (FR-354, FR-358, FR-386, R-208, R-209; ARCHITECTURE §8.1; the owner's decisions of
// 2026-11-03): what `checkout.pay` asks of booking, on the caller's transaction.
//
// THE HOLD'S PACKAGE. A hold records the package it was placed for and that package's session count
// at that moment (`slot_holds.package_id`, `slot_holds.session_count`; the owner's decision of
// 2026-11-03): Pay names the hold alone, a teacher may have several packages of the slot's length,
// and the hold's overlap check ran on that count (FR-351).
//
// BEFORE THE GATEWAY (`payTargetOf`), without a lock: the student's own hold (`NOT_FOUND` for an
// unknown one and another student's, M3), still open to Pay (`HOLD_EXPIRED` once released or
// expired; a hold Pay already linked answers it too: a new order on it is Retry's), and the package
// as it is now, compared with what the student saw (`SUMMARY_CHANGED`), so in the ordinary case no
// order is created for a summary that changed.
//
// UNDER THE LOCKS (`enrollOnHold`), in T005's order: both accounts in one call (an enrollment
// references both, the note under T033), the slot, the hold; then everything Pay decides on is read
// again: the teacher still visible and bookable and the student still active (FR-353), the package
// (read after the teacher's lock, so a package edit, which locks the teacher's account first, and a
// first enrollment never cross, T018 and the note under T036 of PR #115), compared again with what
// the student saw, with the count the hold checked and with the slot's length (`SUMMARY_CHANGED`,
// nothing written: the hold does not freeze the package); then the enrollment is written with the id the caller drew (the gateway was
// handed it), its snapshot and the first session's date the checkout shows by FR-368's rule from
// Pay's instant (R-209), and the hold linked to it by a conditional update that finds it still the
// student's, active, unexpired and unlinked (`HOLD_EXPIRED` otherwise, the transaction keeping
// nothing). The order is the caller's to insert after, referencing the enrollment.
//
// WHAT THE STUDENT SAW (the owner's decisions of 2026-11-03). `checkout.pay` sends the summary it
// showed: the price, the session count, the length and the track. `SUMMARY_CHANGED` when the package
// is inactive, when any of the four differs from the package now, when the package's count now
// differs from the count the hold's overlap check ran on (a student who read the new summary after
// the teacher changed the count still sends it, and is still refused: the hold was checked for the
// old one), or when its length differs from the held slot's. A refusal carries the package as it now
// is in `details` (`domain-error.ts`, `SUMMARY_CHANGED`).
//
// 006:T005 (FR-701, FR-702, R-504; Q-5 (a)). A programme package is bought as its assessment
// (`programmes.service.ts`): the student saw one session at the assessment's length, at the fee, on
// a weekly time at least that long. Before the gateway, the target answers the kind `assessment`
// with no price, all the rest checked as above, and `payTermsOf` reads the programme's availability
// and answers the order's gross, the fee: `SUMMARY_CHANGED` when the fee or the length is no longer
// what the student saw, `CONFLICT` with its cause while the programme is closed. Under the locks
// the same is read again through the enrolment's reader, and the enrollment's snapshot is the
// assessment's: count 1, the assessment's length, the fee.
//
// 006:T009 (the owner's Q-C5 (a), SRS DEC-112; FR-BOOK-12 every way). While a programme order of the
// student is still payable (`programme.pay`'s, which has no hold), Pay on the student's own hold is
// refused `PREVIOUS_CHECKOUT` `payable` with that enrollment and the order's expiry: before the
// gateway, and again under the student's account (the accounts' lock, first in `enrollOnHold`),
// the lock `programme.pay`'s check and a new hold take first, so the two cannot both pass.
//
// 006:T039 (FR-768, FR-770; ADR 0028 D1, D2; kernel.md). Pay on a checkout of several weekly times
// locks all its times in one call and then all its group's holds in one call, each in id order;
// checks the summary at the shortest time's length; writes the enrollment on the time whose first
// session comes first after the lead (its `slot_id`, the assessment's time) and its
// `enrollment_slots` rows in that order (positions 1 to N); and links the whole group by one
// conditional update, `HOLD_EXPIRED` unless every hold of it was still open. Only the lead is a
// hold Pay can be asked for; a follower is `NOT_FOUND`, as another's.
//
// 006:T060 (FR-807, FR-808; ADR 0031 D4): an assessment held in a country is priced in it. The fee
// as it is now is compared with what the student saw (`SUMMARY_CHANGED`), before the gateway and
// again under the locks; then it is frozen beside the enrollment just written, with its discount's
// use, and compared once more: the last use may have gone to another. Read and priced by the
// package's own track. A hold with no country is paid as before, with no quote.
import type { CheckoutQuotedSummary, PackageTrack } from '@ijazah/contracts';
import { type Money, money, type Piasters, piasters, usdCents } from '@ijazah/money';
import { type DayOfWeek, firstOccurrenceAfter } from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { LockedTable } from '../../platform/db/row-lock.js';
import { DomainError, type FieldIssue } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import {
  type AssessmentFees,
  bookablePackageOf,
  feeInCountryOf,
  type PackageRow,
  readSlot,
  type SlotRow,
  teacherPackageOf,
} from '../catalog/index.js';
import {
  isAsQuoted,
  type PayableCountries,
  type PricedAmounts,
  type Quotes,
  worthOf,
} from '../pricing/index.js';
import { type PayableProgrammeOrderOf, previousCheckout } from './checkout-holds.service.js';
import { lockRows } from './holds.repository.js';
import { holdsStore } from './holds.service.js';
import {
  closedProgramme,
  fitsSlot,
  type ProgrammeReader,
  type PurchaseTerms,
  purchaseTermsOf,
  refusedStart,
} from './programmes.service.js';
import { insertEnrollmentTimes, type NewEnrollmentTime } from './enrollment-slots.repository.js';
import { newBookingsOff } from './new-bookings.js';
import {
  type GroupHold,
  groupHoldsOf,
  insertEnrollment,
  linkActiveGroup,
  type NewEnrollment,
  type PayHoldRow,
  studentHold,
} from './pay.repository.js';
import { activeProgrammeSlotsOf } from './programmes.repository.js';

/** What the student saw on the checkout's summary when they pressed Pay. */
export interface QuotedSummary {
  readonly price_piasters: Piasters;
  /** 006:T060: the price in the student's currency, from an app that shows one; compared first. */
  readonly price?: Money | undefined;
  readonly sessionCount: number;
  readonly sessionDurationMinutes: number;
  readonly track: PackageTrack;
}

/** The summary as the app sent it, its amounts branded. */
export function quotedOf({
  price_piasters,
  price,
  ...rest
}: Omit<QuotedSummary, 'price_piasters' | 'price'> &
  Pick<CheckoutQuotedSummary, 'price_piasters' | 'price'>): QuotedSummary {
  return {
    ...rest,
    price_piasters: piasters(price_piasters),
    ...(price === undefined ? {} : { price: money(price.currency, price.amount_minor) }),
  };
}

function sameAsSeen(
  { priced, price_piasters }: Pick<PurchaseTerms, 'priced' | 'price_piasters'>,
  seen: QuotedSummary,
): boolean {
  return priced === undefined ? price_piasters === seen.price_piasters : isAsQuoted(priced, seen);
}

/** The price of `SUMMARY_CHANGED`'s details: its pounds, and its own currency where it has one. */
function priceIssues({
  priced,
  price_piasters,
}: Pick<PurchaseTerms, 'priced' | 'price_piasters'>): FieldIssue[] {
  if (priced === undefined) {
    return [{ path: 'summary.price_piasters', code: String(price_piasters) }];
  }
  const { currency, amount_minor } = priced.total;
  return [
    { path: 'summary.price_piasters', code: String(worthOf(priced)) },
    { path: 'summary.price', code: `${currency} ${String(amount_minor)}` },
  ];
}

/** What the package is held against: the count the hold checked and the held slot's length. */
export interface HeldTerms {
  readonly sessionCount: number;
  readonly slotLengthMinutes: number;
}

/** A package's terms as it is now: today's own, or (006:T005) its assessment's, given. */
function termsNow(pkg: PackageRow, assessment: PurchaseTerms | undefined): PurchaseTerms {
  if (!pkg.isProgramme) {
    return {
      kind: 'package',
      sessionCount: pkg.sessionCount,
      sessionDurationMinutes: pkg.sessionDurationMinutes,
      price_piasters: pkg.price_piasters,
    };
  }
  if (assessment === undefined) throw new Error('pay: a programme package without its assessment');
  return assessment;
}

/**
 * How the package now differs from what the student saw or from what it is held against, as
 * `SUMMARY_CHANGED`'s details: empty when it does not. A deactivated package is `package: inactive`;
 * otherwise every field of the package as it now is. 006:T005: a programme package is compared by
 * its assessment's terms, `assessment`, on a weekly time at least the assessment's length.
 */
export function summaryChanges(
  pkg: PackageRow | null,
  quoted: QuotedSummary,
  held: HeldTerms,
  assessment?: PurchaseTerms,
): FieldIssue[] {
  if (pkg?.isActive !== true) return [{ path: 'package', code: 'inactive' }];
  const terms = termsNow(pkg, assessment);
  if (
    sameAsSeen(terms, quoted) &&
    terms.sessionCount === quoted.sessionCount &&
    terms.sessionDurationMinutes === quoted.sessionDurationMinutes &&
    pkg.track === quoted.track &&
    terms.sessionCount === held.sessionCount &&
    fitsSlot(terms, held.slotLengthMinutes)
  ) {
    return [];
  }
  return [
    ...priceIssues(terms),
    { path: 'summary.sessionCount', code: String(terms.sessionCount) },
    { path: 'summary.sessionDurationMinutes', code: String(terms.sessionDurationMinutes) },
    { path: 'summary.track', code: pkg.track },
  ];
}

function refuseChanged(issues: readonly FieldIssue[]): void {
  if (issues.length > 0) throw new DomainError('SUMMARY_CHANGED', undefined, { details: issues });
}

/** What Pay reads and writes, each through its owner's entry; faked in a spec. */
export interface PayStore {
  lockRows(tx: Transaction, table: LockedTable, ids: readonly string[]): Promise<void>;
  studentHold(tx: Transaction, holdId: string, studentUserId: string): Promise<PayHoldRow | null>;
  /** The package's teacher, or null for an inactive package. */
  packageTeacher(tx: Transaction, packageId: string): Promise<string | null>;
  teacherPackageOf(
    tx: Transaction,
    teacherUserId: string,
    packageId: string,
  ): Promise<PackageRow | null>;
  slotById(tx: Transaction, slotId: string): Promise<SlotRow | null>;
  visible(
    tx: Transaction,
    requester: RequesterGender,
    teacherUserId: string,
    purpose: 'discover' | 'book',
  ): Promise<boolean>;
  studentActive(tx: Transaction, userId: string): Promise<boolean>;
  insertEnrollment(tx: Transaction, enrollment: NewEnrollment): Promise<void>;
  /** 006:T039: the hold's group, the lead's own included. */
  groupHoldsOf(tx: Transaction, leadId: string): Promise<readonly GroupHold[]>;
  /** 006:T039: links the whole group, or answers false and links none that counts. */
  linkActiveGroup(
    tx: Transaction,
    hold: { readonly id: string; readonly studentUserId: string },
    enrollmentId: string,
    at: Date,
    groupSize: number,
  ): Promise<boolean>;
  /** 006:T039 (ADR 0028 D1): the enrollment's weekly times. */
  insertEnrollmentTimes(
    tx: Transaction,
    enrollmentId: string,
    times: readonly NewEnrollmentTime[],
  ): Promise<void>;
  /**
   * 006:T009 (Q-C5 (a)): the student's programme order still payable at `at`, or null: booking's
   * active programmes of the student, then payments' answer among them (no lock).
   */
  programmeOrderOf(
    tx: Transaction,
    studentUserId: string,
    at: Date,
  ): Promise<{ readonly enrollmentId: string; readonly expiresAt: Date } | null>;
  /** 002:T250 (DEC-165): whether a new booking may start now (`new-bookings.ts`). */
  newBookingsOn(): Promise<boolean>;
  /** 006:T060: pricing's quotes; none bound, nothing is priced in a country. */
  readonly quotes?: Pick<Quotes, 'feeNow' | 'freezeFee'>;
}

/**
 * Pay's store over booking's rows and catalog's and identity's entries; 006:T009 (Q-C5 (a)):
 * `programmeOrders`, payments' read of a payable programme order, handed in by the caller
 * (booking imports nothing of payments, R-208). 002:T250: `newBookings`, the switch read at the
 * decision.
 */
export function payStoreOver(
  programmeOrders: PayableProgrammeOrderOf,
  newBookings: PayStore['newBookingsOn'],
  quotes?: PayStore['quotes'],
): PayStore {
  return {
    ...(quotes === undefined ? {} : { quotes }),
    newBookingsOn: newBookings,
    programmeOrderOf: async (tx, studentUserId, at) => {
      const programmes = await activeProgrammeSlotsOf(tx, [studentUserId]);
      if (programmes.length === 0) return null;
      return programmeOrders(
        tx,
        programmes.map(({ enrollmentId }) => enrollmentId),
        at,
      );
    },
    lockRows,
    studentHold,
    packageTeacher: async (tx, packageId) =>
      (await bookablePackageOf(tx, packageId))?.teacherUserId ?? null,
    teacherPackageOf,
    slotById: readSlot,
    visible: holdsStore.visible,
    studentActive: holdsStore.studentActive,
    insertEnrollment,
    groupHoldsOf,
    linkActiveGroup,
    insertEnrollmentTimes,
  };
}

/**
 * The hold Pay is for, its package and teacher, read before the gateway; 006:T005: the order's
 * kind, and the package's price, null for an assessment, which `payTermsOf` prices at the fee.
 */
export type PayTarget = {
  readonly hold: PayHoldRow;
  readonly packageId: string;
  readonly teacherUserId: string;
} & (
  | { readonly kind: 'package'; readonly price_piasters: Piasters }
  | { readonly kind: 'assessment'; readonly price_piasters: null }
);

/** 006:T005: the assessment as the student saw it, checked by `payTermsOf` against the fee. */
function seenAssessment(quoted: QuotedSummary): PurchaseTerms {
  return {
    kind: 'assessment',
    sessionCount: 1,
    sessionDurationMinutes: quoted.sessionDurationMinutes,
    price_piasters: quoted.price_piasters,
  };
}

/** The count the hold checked and the held slots' length (006:T039: the shortest of them). */
function heldTermsOf(hold: PayHoldRow, slots: readonly SlotRow[]): HeldTerms {
  return {
    sessionCount: hold.sessionCount,
    slotLengthMinutes: Math.min(...slots.map(({ durationMinutes }) => durationMinutes)),
  };
}

/** 006:T039: the group's slots, read through catalog's entry; every hold names one. */
async function groupSlotsOf(
  tx: Transaction,
  store: PayStore,
  group: readonly GroupHold[],
): Promise<SlotRow[]> {
  const slotIds = [...new Set(group.map(({ slotId }) => slotId))].sort();
  const slots = await Promise.all(slotIds.map((slotId) => store.slotById(tx, slotId)));
  return slots.map((slot) => {
    if (slot === null) throw new Error('pay: a hold without its slot');
    return slot;
  });
}

/**
 * 006:T009 (the owner's Q-C5 (a), SRS DEC-112; FR-BOOK-12): Pay is refused `PREVIOUS_CHECKOUT`
 * `payable`, with that enrollment and the order's expiry, while a programme order of the student is
 * still payable, as a payable checkout refuses `programme.pay`.
 */
async function refuseOverProgrammeOrder(
  tx: Transaction,
  store: PayStore,
  studentUserId: string,
  at: Date,
): Promise<void> {
  const payable = await store.programmeOrderOf(tx, studentUserId, at);
  if (payable !== null) {
    throw previousCheckout(payable.enrollmentId, 'payable', payable.expiresAt);
  }
}

/** Whether the hold is still open to Pay at `at`: active, unexpired, not yet linked. */
function openToPay(hold: PayHoldRow, at: Date): boolean {
  return (
    hold.releasedAt === null &&
    hold.enrollmentId === null &&
    hold.expiresAt.getTime() > at.getTime()
  );
}

/**
 * Pay's checks before the gateway, without a lock (this file's head). 006:T056 (FR-805, FR-808): the
 * hold's country, through `countries` where it is bound, for Pay, the free assessment and a package
 * booked again alike.
 */
export async function payTargetOf(
  tx: Transaction,
  request: { readonly studentUserId: string; readonly holdId: string; readonly at: Date },
  quoted: QuotedSummary,
  store: PayStore,
  countries?: Pick<PayableCountries, 'ofHold'>,
): Promise<PayTarget> {
  const hold = await store.studentHold(tx, request.holdId, request.studentUserId);
  if (hold === null) throw new DomainError('NOT_FOUND');
  if (!openToPay(hold, request.at)) throw new DomainError('HOLD_EXPIRED');
  await countries?.ofHold(tx, {
    userId: request.studentUserId,
    country: hold.countryCode ?? null,
  });
  // 006:T009 (Q-C5 (a)): before the gateway, so no order is created for a refused Pay.
  await refuseOverProgrammeOrder(tx, store, request.studentUserId, request.at);
  const { packageId } = hold;
  const teacherUserId = await store.packageTeacher(tx, packageId);
  const [pkg, slots] = await Promise.all([
    teacherUserId === null ? null : store.teacherPackageOf(tx, teacherUserId, packageId),
    store.groupHoldsOf(tx, hold.id).then((group) => groupSlotsOf(tx, store, group)),
  ]);
  refuseChanged(summaryChanges(pkg, quoted, heldTermsOf(hold, slots), seenAssessment(quoted)));
  if (pkg === null || teacherUserId === null) throw new Error('pay: unreachable');
  return pkg.isProgramme
    ? { hold, packageId, teacherUserId, kind: 'assessment', price_piasters: null }
    : { hold, packageId, teacherUserId, kind: 'package', price_piasters: pkg.price_piasters };
}

/** The order Pay creates: its kind and its gross. */
export interface PayOrderTerms {
  readonly kind: PurchaseTerms['kind'];
  readonly price_piasters: Piasters;
  /** 006:T060: the amount in the hold's country, where it priced one. */
  readonly priced?: PricedAmounts;
}

/**
 * 006:T060: the fee in the hold's country now, that country's of the two (006:T085); undefined with no
 * country or no quotes bound.
 */
export async function feeInCountry(
  tx: Transaction,
  { countryCode }: Pick<PayHoldRow, 'countryCode'>,
  fees: AssessmentFees | undefined,
  quotes: PayStore['quotes'],
): Promise<PricedAmounts | undefined> {
  if (countryCode == null || fees === undefined) return undefined;
  return quotes?.feeNow(tx, {
    country: countryCode,
    unit_usd_cents: feeInCountryOf(fees, countryCode),
  });
}

/**
 * 006:T005: the order's kind and gross before the gateway: the package's total, or the assessment
 * at the fee, the fee and the length checked against what the student saw (`SUMMARY_CHANGED`), a
 * closed programme refused `CONFLICT` with its cause. No lock, nothing written. 006:T060: the fee and
 * the length of the package's own track (each track has its own), the one `payTargetOf` checked.
 */
export async function payTermsOf(
  target: PayTarget,
  quoted: QuotedSummary,
  programme: ProgrammeReader,
  inCountry: (fees: AssessmentFees | undefined) => Promise<PricedAmounts | undefined> = () =>
    Promise.resolve(undefined),
): Promise<PayOrderTerms> {
  if (target.kind === 'package') {
    return { kind: 'package', price_piasters: target.price_piasters };
  }
  const availability = await programme(quoted.track);
  if (!availability.open) throw refusedStart(availability.refusal);
  const priced = await inCountry(availability.assessmentFees);
  const now = {
    price_piasters: priced === undefined ? availability.assessmentPrice_piasters : worthOf(priced),
    ...(priced === undefined ? {} : { priced }),
  };
  if (
    !sameAsSeen(now, quoted) ||
    availability.assessmentDurationMinutes !== quoted.sessionDurationMinutes
  ) {
    refuseChanged([
      ...priceIssues(now),
      { path: 'summary.sessionCount', code: '1' },
      {
        path: 'summary.sessionDurationMinutes',
        code: String(availability.assessmentDurationMinutes),
      },
      { path: 'summary.track', code: quoted.track },
    ]);
  }
  return { kind: 'assessment', ...now };
}

/** What `enrollOnHold` writes with, beside the target. */
export interface Enrolment {
  readonly student: { readonly userId: string; readonly gender: RequesterGender };
  readonly enrollmentId: string;
  readonly at: Date;
  readonly leadHours: number;
  readonly quoted: QuotedSummary;
  /** 006:T005: the programme's availability, read for a programme package only; none, closed. */
  readonly programme?: ProgrammeReader;
  /** 006:T060: a package booked again has no assessment, so no fee is frozen: the offer's is. */
  readonly noAssessment?: true;
}

/** What `enrollOnHold` wrote: the enrollment's first time, the assessment's (006:T039, FR-770). */
export interface Enrolled {
  readonly slotId: string;
}

/**
 * 006:T039 (FR-770; ADR 0028 D1): the times in the order their first sessions fall after `at`
 * with the lead, the earliest first (the enrollment's `slot_id`, the assessment's time); ties by
 * the slot's id.
 */
function timesInOrder(
  slots: readonly SlotRow[],
  at: Date,
  leadHours: number,
): { readonly slot: SlotRow; readonly first: ReturnType<typeof firstOccurrenceAfter> }[] {
  return slots
    .map((slot) => ({
      slot,
      first: firstOccurrenceAfter(
        // `availability_slots.day_of_week` is 0 to 6 by its check (ERD §15 rule 37).
        { ...slot, dayOfWeek: slot.dayOfWeek as DayOfWeek },
        at,
        leadHours,
      ),
    }))
    .toSorted((one, other) => {
      if (one.first.startsAt !== other.first.startsAt) {
        return one.first.startsAt < other.first.startsAt ? -1 : 1;
      }
      return one.slot.id < other.slot.id ? -1 : 1;
    });
}

/**
 * Pay's transaction on booking's side (this file's head): locks, reads again, writes the enrollment
 * and its weekly times, and links the hold's group. Takes every lock it needs, the caller holding
 * none; the caller inserts the order after it. Any refusal is thrown and the transaction must keep
 * nothing.
 */
export async function enrollOnHold(
  tx: Transaction,
  target: PayTarget,
  enrolment: Enrolment,
  store: PayStore,
): Promise<Enrolled> {
  const { student, at } = enrolment;
  const { hold, teacherUserId, packageId } = target;
  await store.lockRows(tx, 'users', [...new Set([student.userId, teacherUserId])].sort());
  // 002:T250 (DEC-165): read under the accounts, so a switch turned off since the hold is honoured.
  if (!(await store.newBookingsOn())) throw newBookingsOff();
  // 006:T009 (Q-C5 (a)): read again under the student's account, which `programme.pay` takes first.
  await refuseOverProgrammeOrder(tx, store, student.userId, at);
  // 006:T039 (kernel.md): every time of the checkout in one call, then every hold of its group in
  // one call, each in id order.
  const group = await store.groupHoldsOf(tx, hold.id);
  await store.lockRows(
    tx,
    'availability_slots',
    [...new Set(group.map(({ slotId }) => slotId))].sort(),
  );
  await store.lockRows(tx, 'slot_holds', group.map(({ id }) => id).sort());
  if (!(await store.visible(tx, student.gender, teacherUserId, 'discover'))) {
    throw new DomainError('NOT_FOUND');
  }
  if (!(await store.visible(tx, student.gender, teacherUserId, 'book'))) {
    throw new DomainError('NOT_BOOKABLE');
  }
  if (!(await store.studentActive(tx, student.userId))) {
    throw new DomainError('ACCOUNT_NOT_ACTIVE');
  }
  const [pkg, slots] = await Promise.all([
    store.teacherPackageOf(tx, teacherUserId, packageId),
    groupSlotsOf(tx, store, group),
  ]);
  const now =
    pkg === null ? null : await purchaseTermsOf(pkg, enrolment.programme ?? closedProgramme);
  if (pkg?.isActive === true && now !== null && 'refusal' in now) throw refusedStart(now.refusal);
  const read = now === null || 'refusal' in now ? undefined : now;
  const priced = await feeInCountry(tx, hold, read?.fees, store.quotes);
  const terms: PurchaseTerms | undefined =
    read === undefined || priced === undefined
      ? read
      : { ...read, price_piasters: worthOf(priced), priced };
  refuseChanged(summaryChanges(pkg, enrolment.quoted, heldTermsOf(hold, slots), terms));
  if (pkg === null || terms === undefined) throw new Error('pay: unreachable');
  const times = timesInOrder(slots, at, enrolment.leadHours);
  const [earliest] = times;
  if (earliest === undefined) throw new Error('pay: a hold without its slot');
  const { slot, first } = earliest;
  await store.insertEnrollment(tx, {
    id: enrolment.enrollmentId,
    studentUserId: student.userId,
    teacherUserId,
    packageId,
    slotId: slot.id,
    price_piasters: terms.price_piasters,
    sessionCount: terms.sessionCount,
    sessionDurationMinutes: terms.sessionDurationMinutes,
    subjectId: pkg.subject.id,
    track: pkg.track,
    slotTimezone: slot.timezone,
    purchasedAt: at,
    quotedFirstSessionLocalDate: first.requestedLocalDate,
    ...(pkg.isProgramme ? { bookedPrices: pkg.usdPrices } : {}),
  });
  if (!(await store.linkActiveGroup(tx, hold, enrolment.enrollmentId, at, group.length))) {
    throw new DomainError('HOLD_EXPIRED');
  }
  await store.insertEnrollmentTimes(
    tx,
    enrolment.enrollmentId,
    times.map(({ slot: time }, index) => ({
      slotId: time.id,
      dayOfWeek: time.dayOfWeek,
      position: index + 1,
    })),
  );
  if (priced !== undefined && enrolment.noAssessment !== true) {
    const frozen = await store.quotes?.freezeFee(tx, {
      enrollmentId: enrolment.enrollmentId,
      country: priced.country,
      unit_usd_cents:
        terms.fees === undefined ? usdCents(0) : feeInCountryOf(terms.fees, priced.country),
      at,
    });
    // The discount's last use may have gone to another since the price above was read.
    if (frozen !== undefined) {
      refuseChanged(
        summaryChanges(pkg, enrolment.quoted, heldTermsOf(hold, slots), {
          ...terms,
          price_piasters: worthOf(frozen),
          priced: frozen,
        }),
      );
    }
  }
  return { slotId: slot.id };
}
