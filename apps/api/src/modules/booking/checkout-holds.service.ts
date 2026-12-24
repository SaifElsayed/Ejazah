// T036 (FR-BOOK-12, FR-351 to FR-358, FR-356; R-208; ARCHITECTURE §8.1): what `payments`' checkout asks
// of booking, each on the caller's transaction. Booking owns `slot_holds` and `enrollments` and is
// the only module that writes or reads them (R-API-6); payments owns the orders and the gateway
// calls, and hands in what booking needs of its orders as functions (booking never imports
// payments, R-208).
//
// A NEW CHECKOUT (`checkout.hold`, FR-BOOK-12). The package is read for its teacher alone, then both
// accounts are locked in one call and the slot after them (T005's order, the note under T033), and
// only then the student's own hold is looked at: while it has not expired it is locked and read
// again, its enrollment locked, and payments asked for that enrollment's orders (which locks them
// after the enrollment). An order still payable (`created`, before its `expires_at`) throws
// `PayableCheckout`, so the caller's transaction keeps nothing and the caller asks the gateway to
// cancel it outside any transaction, then starts again (FR-BOOK-12 (b)). A `paid` order refuses the
// new checkout as being processed: that payment is confirmed on its own hold by the confirm job,
// and releasing that hold would turn the student's payment into a refused confirmation (FR-362).
// Otherwise the hold is released with `checkout_abandoned` (FR-BOOK-12 (a), FR-363) and T033's
// placement runs in the same transaction: a refusal of the new hold throws and the release goes
// with it (FR-351). An expired own hold is the placement's to release with its expiry's reason.
//
// A NEW ORDER ON A HOLD (`checkout.retry`, FR-356). The enrollment and its hold are read without a
// lock before the gateway is called; inside the caller's transaction the hold is locked and read
// again, then the enrollment, in T005's order (the hold, then the enrollment, then the payment), and
// the order is refused unless the hold is still active, still the enrollment's and the student's,
// and an order can still be created on it, and the enrollment is still awaiting payment.
//
// 006:T005 (FR-701, R-504). A programme package's summary is its assessment's
// (`programmes.service.ts`' `purchaseTermsOf`): one session at the assessment's length, at the fee,
// read through the hold's terms; a programme closed between the placement and the summary refuses
// `CONFLICT` with its cause. Retry's target names the order's kind, `assessment` for a programme
// package's enrollment, read through catalog's entry.
//
// 006:T009 (FR-BOOK-12 both ways, R-509). A programme order has no hold: while one of the student's
// is still payable (`created`, before its `expires_at`), a new checkout is refused
// `PREVIOUS_CHECKOUT` `payable` with its enrollment and expiry, read through payments' answer under
// the student's account; `programme.pay` refuses the other way (`programmes.service.ts`).
//
// 006:T039 (ADR 0028 D2). A checkout of several weekly times is its group's lead: the student's
// current hold, Retry's and the order's are the lead's. A new checkout releases the old one's whole
// group, locked in one call, and places every time asked.
import type { CheckoutSummary, RiwayaSummary } from '@ijazah/contracts';
import { money, toPlainNumber } from '@ijazah/money';
import type { Occurrence } from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { LockedTable } from '../../platform/db/row-lock.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  assessmentFeeNow,
  assessmentPriceNow,
  type BookablePackage,
  bookablePackageOf,
  type PackageRow,
  packageRiwayasOf,
  publishedWorth,
  teacherPackageOf,
} from '../catalog/index.js';
import { visibleTeachers } from '../identity/index.js';
import type { PayableCountries, PriceTermsPort, PricingCountryPort } from '../pricing/index.js';
import {
  activeHoldOfEnrollment,
  type CheckoutEnrollmentRow,
  enrollmentStatus,
  ownActiveHold,
  studentEnrollment,
} from './checkout-holds.repository.js';
import {
  activeHoldsByIds,
  activeHoldsOn,
  groupMemberIds,
  type HeldRow,
  lockRows,
  type PlacementScope,
} from './holds.repository.js';
import type { PaymentOutcomeNotices } from './payment-outcome-notices.port.js';
import { activeProgrammeSlotsOf } from './programmes.repository.js';
import {
  type HoldRequest,
  type HoldStudent,
  type HoldTerms,
  type OrderStandings,
  type PlacedHold,
  placeHold,
  placementAccounts,
  type RefusalLog,
  type ReleasedHolds,
  releaseHolds,
} from './holds.service.js';
import {
  closedProgramme,
  type PurchaseTerms,
  purchaseTermsOf,
  refusedStart,
} from './programmes.service.js';

export type { CheckoutEnrollmentRow };

/** An order still payable at the gateway: `created`, before its `expires_at` (FR-BOOK-12). */
export interface PayableOrder {
  readonly paymentId: string;
  readonly gatewayOrderId: string;
  readonly expiresAt: Date;
}

/** What a new checkout needs of the own hold's enrollment's orders. */
export interface HeldOrders {
  readonly payable: PayableOrder | null;
  readonly paid: boolean;
}

/**
 * Payments' answer for one enrollment, on the caller's transaction holding the enrollment's lock;
 * it locks the orders after it (T005).
 */
export type HeldOrdersOf = (tx: Transaction, enrollmentId: string, at: Date) => Promise<HeldOrders>;

/**
 * 006:T009 (FR-BOOK-12, R-509): payments' answer, among the student's programme enrollments, of a
 * programme order still payable (`created`, before its `expires_at` at `at`), or null; read with
 * no lock under the student's account, which every new order of the student takes first.
 */
export type PayableProgrammeOrderOf = (
  tx: Transaction,
  enrollmentIds: readonly string[],
  at: Date,
) => Promise<{ readonly enrollmentId: string; readonly expiresAt: Date } | null>;

/**
 * The student's own unexpired hold has an order the gateway must cancel first (FR-BOOK-12 (b)):
 * thrown so the caller's transaction keeps nothing; the caller cancels outside any transaction.
 */
export class PayableCheckout extends Error {
  readonly enrollmentId: string;
  readonly order: PayableOrder;

  constructor(enrollmentId: string, order: PayableOrder) {
    super('The previous checkout has an order still payable at the gateway (FR-BOOK-12)');
    this.name = 'PayableCheckout';
    this.enrollmentId = enrollmentId;
    this.order = order;
  }
}

/** FR-BOOK-12's refusal: `enrollmentId` and `state` in details, `expiresAt` when it is payable. */
export function previousCheckout(
  enrollmentId: string,
  state: 'processing' | 'payable',
  expiresAt?: Date,
): DomainError {
  return new DomainError('PREVIOUS_CHECKOUT', undefined, {
    details: [
      { path: 'enrollmentId', code: enrollmentId },
      { path: 'state', code: state },
      ...(expiresAt === undefined ? [] : [{ path: 'expiresAt', code: expiresAt.toISOString() }]),
    ],
  });
}

/** What a new checkout reads besides the placement's store, each through its owner's entry. */
export interface CheckoutHoldStore {
  lockRows(tx: Transaction, table: LockedTable, ids: readonly string[]): Promise<void>;
  packageOf(tx: Transaction, packageId: string): Promise<BookablePackage | null>;
  ownActiveHold(tx: Transaction, studentUserId: string): Promise<HeldRow | null>;
  activeHoldsByIds(tx: Transaction, ids: readonly string[]): Promise<readonly HeldRow[]>;
  /** 005:T016, 006:T039: the active holds on the slots and of the student, read with no lock. */
  activeHoldsOn(tx: Transaction, scope: PlacementScope): Promise<readonly HeldRow[]>;
  /** 006:T039 (ADR 0028 D2): the ids with every active hold of their groups. */
  groupMemberIds(tx: Transaction, holdIds: readonly string[]): Promise<readonly string[]>;
  teacherPackageOf(
    tx: Transaction,
    teacherUserId: string,
    packageId: string,
  ): Promise<PackageRow | null>;
  /** The teacher's display name when the requester may see the teacher, else null. */
  teacherName(
    tx: Transaction,
    requester: RequesterGender,
    teacherUserId: string,
  ): Promise<string | null>;
  /** 006:T009: the enrollments of the student's active programmes (booking's `programmes`). */
  programmeEnrollmentsOf(tx: Transaction, studentUserId: string): Promise<readonly string[]>;
  /** 003:T135: the riwaya of the approved ijazah each package names (catalog's), in one read. */
  packageRiwayasOf(
    tx: Transaction,
    packageIds: readonly string[],
  ): Promise<ReadonlyMap<string, RiwayaSummary>>;
}

/**
 * The teacher's display name when the requester may see the teacher, else null: identity's one
 * visibility predicate (SRS §3.7.1, R-GENDER-5). T175: also `checkout.hold`'s replay, whose key
 * stores no name.
 */
export async function checkoutTeacherName(
  tx: Transaction,
  requester: RequesterGender,
  teacherUserId: string,
): Promise<string | null> {
  const [teacher] = await visibleTeachers(tx, requester, {
    purpose: 'discover',
    teacherIds: [teacherUserId],
  });
  return teacher?.displayName ?? null;
}

export const checkoutHoldStore: CheckoutHoldStore = {
  lockRows,
  packageOf: bookablePackageOf,
  ownActiveHold,
  activeHoldsByIds,
  activeHoldsOn,
  groupMemberIds,
  teacherPackageOf,
  teacherName: checkoutTeacherName,
  packageRiwayasOf,
  programmeEnrollmentsOf: async (tx, studentUserId) =>
    (await activeProgrammeSlotsOf(tx, [studentUserId])).map(({ enrollmentId }) => enrollmentId),
};

/** The hold and what the checkout screen shows (FR-358, FR-386). */
export interface CheckoutHold {
  readonly holdId: string;
  readonly expiresAt: Date;
  readonly summary: CheckoutSummary;
  readonly firstSession: Occurrence;
  readonly lastSession: Occurrence;
}

export interface CheckoutHoldDependencies {
  readonly terms: HoldTerms;
  readonly orders: OrderStandings;
  readonly heldOrders: HeldOrdersOf;
  /** 006:T009: payments' read of the student's payable programme order (FR-BOOK-12). */
  readonly programmeOrders: PayableProgrammeOrderOf;
  /** 005:T016: the pushes of the expired holds the placement releases (`placeHold`). */
  readonly notices: PaymentOutcomeNotices;
  /** 006:T039: where the placement logs a refusal of the weekly times (`placeHold`). */
  readonly log?: RefusalLog;
  /** 006:T056 (FR-805): the country's check; none bound, a hold is placed with no country. */
  readonly countries?: PayableCountries;
  /** 006:T059 (FR-807): the summary's price in the student's currency; none bound, pounds alone. */
  readonly prices?: CheckoutPrices;
  readonly store?: CheckoutHoldStore;
  /** T033's placement and release; replaced in a spec. */
  readonly place?: typeof placeHold;
  readonly release?: (
    tx: Transaction,
    holdIds: readonly string[],
    reason: 'checkout_abandoned',
    dependencies: { readonly at: Date; readonly orders: OrderStandings },
  ) => Promise<ReleasedHolds>;
}

function sortedUnique(ids: readonly string[]): string[] {
  return [...new Set(ids)].sort();
}

/** What a summary shows: the subject, the track, the count, the length and the price (FR-358). */
export interface SummaryTerms extends Pick<
  PurchaseTerms,
  'sessionCount' | 'sessionDurationMinutes' | 'price_piasters'
> {
  readonly subject: PackageRow['subject'];
  readonly track: PackageRow['track'];
  /** 006:T059 (FR-805, FR-807): what the student pays, in their currency; or why they cannot. */
  readonly price?: CheckoutSummary['price'];
  readonly notPayable?: CheckoutSummary['notPayable'];
}

/**
 * 006:T059 (FR-805, FR-807, FR-808): what the summary's price is read by: the fees, the country the
 * hold is priced in and the day's terms there.
 */
export interface CheckoutPrices {
  readonly settings: SettingsReader;
  readonly countries: PricingCountryPort;
  readonly terms: PriceTermsPort;
}

/**
 * 006:T059: the summary's terms as the student of a hold priced in `country` reads them: the
 * assessment's price now by its own track's fee, and `price_piasters` its worth in pounds. Where the
 * country can no longer be paid from, the dollars and the cause. A package of the shape before has no
 * dollars, and a hold with no country none to read them in: both stay in pounds. 006:T075: a package of
 * the shape before, charged in pounds, carries them as its price only where the hold's country is a
 * payable one of the pound (Egypt), so Egypt's checkout draws its total; elsewhere no price is drawn.
 */
async function pricedFor(
  tx: Transaction,
  terms: SummaryTerms,
  { isProgramme }: Pick<PackageRow, 'isProgramme'>,
  country: string | null | undefined,
  prices: CheckoutPrices | undefined,
): Promise<SummaryTerms> {
  if (prices === undefined || country === null || country === undefined) return terms;
  // The hold's country, without the user: one an administrator set since is for later prices.
  const answer = await prices.countries.countryOf(tx, {
    userId: null,
    claim: { code: country, source: 'play' },
  });
  if (!isProgramme) {
    return answer.payable && answer.currency === 'EGP'
      ? { ...terms, price: money('EGP', terms.price_piasters) }
      : terms;
  }
  const now = answer.payable ? await prices.terms.termsOf(tx, answer) : null;
  if (now === null) {
    const price_usd_cents = await assessmentFeeNow(prices.settings, terms.track, country);
    return {
      ...terms,
      notPayable: { cause: answer.payable ? 'rate_missing' : answer.cause, price_usd_cents },
    };
  }
  const { total, listTotal } = await assessmentPriceNow(prices.settings, now, terms.track);
  return { ...terms, price: total, price_piasters: publishedWorth(total, listTotal, now) };
}

/** FR-358's payment summary, in its order. */
export function summaryOf(
  teacher: { readonly teacherId: string; readonly displayName: string },
  terms: SummaryTerms,
  // 003:T135 (FR-358 as amended): the riwaya of the approved ijazah the package names, when listed.
  riwaya?: RiwayaSummary,
): CheckoutSummary {
  return {
    teacher,
    subject: terms.subject,
    track: terms.track,
    sessionCount: terms.sessionCount,
    // A length a package or the assessment's setting holds: 30, 45 or 60 (ERD section 15 rule 13).
    sessionDurationMinutes:
      terms.sessionDurationMinutes as CheckoutSummary['sessionDurationMinutes'],
    price_piasters: toPlainNumber(terms.price_piasters),
    ...(terms.price === undefined ? {} : { price: terms.price }),
    ...(terms.notPayable === undefined ? {} : { notPayable: terms.notPayable }),
    ...(riwaya === undefined ? {} : { riwaya }),
  };
}

/**
 * 006:T005: the summary's terms of `pkg` as it is now, its assessment's for a programme package.
 * 006:T059: priced for a hold of `country` where `prices` is bound.
 */
export async function summaryTermsOf(
  tx: Transaction,
  pkg: PackageRow,
  programme: HoldTerms['programme'],
  country?: string | null,
  prices?: CheckoutPrices,
): Promise<SummaryTerms> {
  const terms = await purchaseTermsOf(pkg, programme ?? closedProgramme);
  if ('refusal' in terms) throw refusedStart(terms.refusal);
  const inPounds: SummaryTerms = {
    subject: pkg.subject,
    track: pkg.track,
    sessionCount: terms.sessionCount,
    sessionDurationMinutes: terms.sessionDurationMinutes,
    price_piasters: terms.price_piasters,
  };
  return pricedFor(tx, inPounds, pkg, country, prices);
}

/**
 * Releases the student's own unexpired hold as FR-BOOK-12 says, or throws: `PayableCheckout` for an
 * order the gateway must cancel first, `PREVIOUS_CHECKOUT` (`processing`) for a paid one. Expects
 * the caller to hold both accounts and the new slot; takes the hold, its enrollment, its orders.
 */
async function releaseOwnHold(
  tx: Transaction,
  store: CheckoutHoldStore,
  studentUserId: string,
  dependencies: CheckoutHoldDependencies,
): Promise<void> {
  const now = dependencies.terms.now;
  const own = await store.ownActiveHold(tx, studentUserId);
  if (own === null || own.expiresAt.getTime() <= now.getTime()) return;
  // 006:T039 (ADR 0028 D2): the checkout's whole group, in one call in id order.
  await store.lockRows(tx, 'slot_holds', await store.groupMemberIds(tx, [own.id]));
  const [held] = await store.activeHoldsByIds(tx, [own.id]);
  if (held === undefined) return;
  if (held.enrollmentId !== null) {
    await store.lockRows(tx, 'enrollments', [held.enrollmentId]);
    const orders = await dependencies.heldOrders(tx, held.enrollmentId, now);
    if (orders.paid) throw previousCheckout(held.enrollmentId, 'processing');
    if (orders.payable !== null) throw new PayableCheckout(held.enrollmentId, orders.payable);
  }
  await (dependencies.release ?? releaseHolds)(tx, [held.id], 'checkout_abandoned', {
    at: now,
    orders: dependencies.orders,
  });
}

/**
 * 006:T009 (FR-BOOK-12, R-509): a new checkout is refused while a programme order of the student is
 * still payable, as `PREVIOUS_CHECKOUT` `payable` with that enrollment and the order's expiry, so the
 * student continues it. Read after the student's account, which every new order of the student
 * takes first (`programme.pay`'s check), so the two cannot pass each other.
 */
async function refuseOverProgrammeOrder(
  tx: Transaction,
  store: CheckoutHoldStore,
  studentUserId: string,
  dependencies: CheckoutHoldDependencies,
): Promise<void> {
  const programmes = await store.programmeEnrollmentsOf(tx, studentUserId);
  if (programmes.length === 0) return;
  const payable = await dependencies.programmeOrders(tx, programmes, dependencies.terms.now);
  if (payable !== null) {
    throw previousCheckout(payable.enrollmentId, 'payable', payable.expiresAt);
  }
}

/**
 * `checkout.hold` on the caller's transaction (FR-BOOK-12, FR-351 to FR-353): the student's own
 * unexpired hold ended as FR-BOOK-12 says, then T033's placement, then the summary of the package
 * held. Takes both accounts and the slot before the own hold; the placement takes them again
 * (already held) and goes on in T005's order. Any refusal is thrown and the transaction must keep
 * nothing.
 */
export async function placeCheckoutHold(
  tx: Transaction,
  student: HoldStudent,
  request: HoldRequest,
  dependencies: CheckoutHoldDependencies,
): Promise<CheckoutHold> {
  const store = dependencies.store ?? checkoutHoldStore;
  // 006:T056 (FR-805): first, so a refusal ends no earlier checkout, and says the same whatever the
  // package named is (R-GENDER-2).
  const countryCode = await dependencies.countries?.ofRequest(tx, {
    userId: student.userId,
    claim: student.countryClaim ?? null,
  });
  const named = await store.packageOf(tx, request.packageId);
  if (named !== null && named.teacherUserId !== student.userId) {
    // 005:T016: with the students of the holds the placement may release (`placementAccounts`).
    await store.lockRows(
      tx,
      'users',
      await placementAccounts(tx, store, {
        studentUserId: student.userId,
        teacherUserId: named.teacherUserId,
        slotIds: request.slotIds,
      }),
    );
    // 006:T039 (kernel.md): every time of the request in one call, in id order.
    await store.lockRows(tx, 'availability_slots', [...new Set(request.slotIds)].sort());
    await refuseOverProgrammeOrder(tx, store, student.userId, dependencies);
    await releaseOwnHold(tx, store, student.userId, dependencies);
  }
  const placed: PlacedHold = await (dependencies.place ?? placeHold)(tx, student, request, {
    terms: dependencies.terms,
    orders: dependencies.orders,
    notices: dependencies.notices,
    ...(dependencies.log === undefined ? {} : { log: dependencies.log }),
    ...(countryCode === undefined ? {} : { countryCode }),
  });
  const teacherUserId = placed.package.teacherUserId;
  const [pkg, displayName, riwayas] = await Promise.all([
    store.teacherPackageOf(tx, teacherUserId, placed.package.id),
    store.teacherName(tx, student.gender, teacherUserId),
    store.packageRiwayasOf(tx, [placed.package.id]),
  ]);
  if (pkg === null || displayName === null) {
    throw new Error('checkout: the package or the teacher just held is not there to read');
  }
  const terms = await summaryTermsOf(
    tx,
    pkg,
    dependencies.terms.programme,
    countryCode,
    dependencies.prices,
  );
  return {
    holdId: placed.holdId,
    expiresAt: placed.expiresAt,
    summary: summaryOf(
      { teacherId: teacherUserId, displayName },
      terms,
      riwayas.get(placed.package.id),
    ),
    firstSession: placed.firstSession,
    lastSession: placed.lastSession,
  };
}

/** The enrollment a Retry creates its order for, and its active hold, read without a lock. */
export interface RetryTarget {
  readonly enrollment: CheckoutEnrollmentRow;
  readonly hold: HeldRow | null;
  /** 006:T005: the order's kind, `assessment` for a programme package's enrollment (FR-701). */
  readonly kind: PurchaseTerms['kind'];
}

/** What the order reads and locks of booking's rows. */
export interface OrderTargetStore {
  lockRows(tx: Transaction, table: LockedTable, ids: readonly string[]): Promise<void>;
  studentEnrollment(
    tx: Transaction,
    enrollmentId: string,
    studentUserId: string,
  ): Promise<CheckoutEnrollmentRow | null>;
  activeHoldOfEnrollment(tx: Transaction, enrollmentId: string): Promise<HeldRow | null>;
  activeHoldsByIds(tx: Transaction, ids: readonly string[]): Promise<readonly HeldRow[]>;
  enrollmentStatus(
    tx: Transaction,
    enrollmentId: string,
  ): Promise<CheckoutEnrollmentRow['status'] | null>;
  /** 006:T005: the enrollment's package, active or not (catalog's entry). */
  packageOf(tx: Transaction, teacherUserId: string, packageId: string): Promise<PackageRow | null>;
}

export const orderTargetStore: OrderTargetStore = {
  lockRows,
  studentEnrollment,
  activeHoldOfEnrollment,
  activeHoldsByIds,
  enrollmentStatus,
  packageOf: teacherPackageOf,
};

/**
 * The student's own enrollment and its active hold, without a lock, for the checks made before the
 * gateway is called; `NOT_FOUND` for an unknown enrollment and another student's (M3).
 */
export async function retryTargetOf(
  tx: Transaction,
  studentUserId: string,
  enrollmentId: string,
  store: OrderTargetStore = orderTargetStore,
): Promise<RetryTarget> {
  const enrollment = await store.studentEnrollment(tx, enrollmentId, studentUserId);
  if (enrollment === null) throw new DomainError('NOT_FOUND');
  const [hold, pkg] = await Promise.all([
    store.activeHoldOfEnrollment(tx, enrollmentId),
    store.packageOf(tx, enrollment.teacherUserId, enrollment.packageId),
  ]);
  // `enrollments.package_id` is a foreign key to the package (ERD `enrollments`).
  if (pkg === null) throw new Error('checkout: an enrollment without its package');
  return { enrollment, hold, kind: pkg.isProgramme ? 'assessment' : 'package' };
}

/**
 * Locks the hold, then the enrollment (T005), and reads both again: the hold still active, still the
 * enrollment's and the student's, `stillPayable` of its expiry, and the enrollment still awaiting
 * payment; `ORDER_NOT_PAYABLE` otherwise (FR-356). The caller then inserts the order, which
 * references the enrollment it holds.
 */
export async function lockOrderTarget(
  tx: Transaction,
  target: {
    readonly holdId: string;
    readonly enrollmentId: string;
    readonly studentUserId: string;
  },
  stillPayable: (holdExpiresAt: Date) => boolean,
  store: OrderTargetStore = orderTargetStore,
): Promise<void> {
  await store.lockRows(tx, 'slot_holds', [target.holdId]);
  const [hold] = await store.activeHoldsByIds(tx, [target.holdId]);
  await store.lockRows(tx, 'enrollments', [target.enrollmentId]);
  const status = await store.enrollmentStatus(tx, target.enrollmentId);
  if (
    hold === undefined ||
    hold.enrollmentId !== target.enrollmentId ||
    hold.studentUserId !== target.studentUserId ||
    !stillPayable(hold.expiresAt) ||
    status !== 'pending_payment'
  ) {
    throw new DomainError('ORDER_NOT_PAYABLE');
  }
}
