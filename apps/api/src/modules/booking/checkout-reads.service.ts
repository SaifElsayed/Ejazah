// T037 (FR-358, FR-380 to FR-386, FR-BOOK-12 (c); R-208, M3): booking's reads for `checkout.current`
// and `checkout.status`, each on the caller's transaction. Read-only, no lock: nothing is decided
// on what they read, and each answers what the student is shown.
//
// THE CURRENT HOLD (`currentHoldOf`): the student's own active hold while it has not expired, with
// FR-358's summary of the package the hold names (`slot_holds.package_id`) as the package is now,
// so a student who comes back after the teacher changed it reads the new terms (the note under
// T045). The teacher's name is read through the visibility predicate with the session's gender: a
// teacher the student may no longer see answers no hold (R-GENDER-2); a termination releases such a
// hold (R-219). It carries the first and last session the student would get if confirmed at the
// read's instant (FR-386, FR-368; T085): the held slot, read through catalog's entry as Pay and the
// confirm job read it (`readSlot`), previewed by the booking sheet's own `sessionPreviewsOn` with the
// package's session count the summary shows and the lead the caller read. 006:T005 (R-504): a
// programme package's summary is its assessment's (`summaryTermsOf`), read through
// `rule.programme`, the hold's terms the caller passes; its one session is both previews. 006:T059
// (FR-807, FR-808): where `prices` is bound, its price now in the hold's country's currency, or the
// dollars and the cause where that country can no longer be paid from.
//
// THE STATUS (`enrollmentStatusOf`): only the student's own enrollment (`NOT_FOUND` otherwise, M3),
// its status and reason as the database holds them (R-HONEST-1), the snapshot's summary, its
// sessions once generated, each with its local date, local start, zone and instants (FR-393), and
// the first session's move when session 1 is not on the date the checkout showed (FR-386, R-209).
// 006:T061 (FR-807): its price as it was frozen for the student, in their currency: the offer's total
// once one is sent, else the assessment's; on one with no quote the pounds alone, as before.
// 002:T236 (the owner's round 2, 1): the current hold also carries its group's weekly times, each
// slot's day, start and next start by the same rule (`groupSlotIdsOf`, in id order, the order they
// were placed), and a programme package's assessment, its one session.
import type {
  CheckoutStatusOutput,
  CheckoutSummary,
  CheckoutWeeklyTime,
  RiwayaSummary,
  SubjectSummary,
} from '@ijazah/contracts';
import { money, piasters, type Piasters } from '@ijazah/money';
import { calendarDateOf } from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import {
  type PackageRow,
  packageOwnerOf,
  packageRiwayasOf,
  readSlot,
  type SlotRow,
  subjectSummariesOf,
  teacherPackageOf,
} from '../catalog/index.js';
import { readTargetPerson, visibleTeachers } from '../identity/index.js';
import { type PricingCountryPort, quoteOf, worthOf } from '../pricing/index.js';
import { type EnrollmentSessionRow, enrollmentSessionsOf } from '../sessions/index.js';
import { type SessionPreviews, sessionPreviewsOn } from './booking-slots.service.js';
import {
  type CheckoutEnrollmentRow,
  type CurrentHoldRow,
  enrollmentHoldCountry,
  ownCurrentHold,
  studentEnrollment,
} from './checkout-holds.repository.js';
import { type CheckoutPrices, summaryOf, summaryTermsOf } from './checkout-holds.service.js';
import type { HoldTerms } from './holds.service.js';
import type { FirstSessionRule } from './nearest-slot.service.js';
import { groupHoldsOf } from './pay.repository.js';
import { activeProgrammeSlotsOf } from './programmes.repository.js';

/** What the reads read, each through its owner's entry; faked in a spec. */
export interface CheckoutReadsStore {
  ownCurrentHold(tx: Transaction, studentUserId: string): Promise<CurrentHoldRow | null>;
  /** A slot by its id, active or not: the held slot's weekday, local start, length and zone. */
  slotOf(tx: Transaction, slotId: string): Promise<SlotRow | null>;
  packageOwnerOf(tx: Transaction, packageId: string): Promise<string | null>;
  teacherPackageOf(
    tx: Transaction,
    teacherUserId: string,
    packageId: string,
  ): Promise<PackageRow | null>;
  /** The teacher's name when the requester may see the teacher, else null. */
  visibleTeacherName(
    tx: Transaction,
    requester: RequesterGender,
    teacherUserId: string,
  ): Promise<string | null>;
  /** The teacher's name as the enrollment's party, whatever the teacher's state now. */
  teacherName(tx: Transaction, teacherUserId: string): Promise<string>;
  studentEnrollment(
    tx: Transaction,
    enrollmentId: string,
    studentUserId: string,
  ): Promise<CheckoutEnrollmentRow | null>;
  subjectsOf(tx: Transaction, ids: readonly string[]): Promise<ReadonlyMap<string, SubjectSummary>>;
  sessionsOf(tx: Transaction, enrollmentId: string): Promise<readonly EnrollmentSessionRow[]>;
  /** 003:T135: the riwaya of the approved ijazah each package names (catalog's), in one read. */
  packageRiwayasOf(
    tx: Transaction,
    packageIds: readonly string[],
  ): Promise<ReadonlyMap<string, RiwayaSummary>>;
  /** 006:T061: pricing's frozen quotes; none bound, the price in pounds alone. */
  quoteOf?: typeof quoteOf;
  /** 006:T075: the pricing country of the holds the enrollment was paid from; none bound, none. */
  holdCountryOf?: (tx: Transaction, enrollmentId: string) => Promise<string | null>;
  /** 002:T236: the slots of the group the lead hold leads, in id order; none bound, none answered. */
  groupSlotIdsOf?: (tx: Transaction, leadId: string) => Promise<readonly string[]>;
}

export const checkoutReadsStore: CheckoutReadsStore = {
  ownCurrentHold,
  slotOf: readSlot,
  packageOwnerOf,
  teacherPackageOf,
  visibleTeacherName: async (tx, requester, teacherUserId) => {
    const [teacher] = await visibleTeachers(tx, requester, {
      purpose: 'discover',
      teacherIds: [teacherUserId],
    });
    return teacher?.displayName ?? null;
  },
  teacherName: async (tx, teacherUserId) =>
    (await readTargetPerson(tx, teacherUserId))?.displayName ?? '',
  studentEnrollment,
  subjectsOf: subjectSummariesOf,
  sessionsOf: enrollmentSessionsOf,
  packageRiwayasOf,
  quoteOf,
  holdCountryOf: enrollmentHoldCountry,
  groupSlotIdsOf: async (tx, leadId) =>
    (await groupHoldsOf(tx, leadId)).map(({ slotId }) => slotId),
};

/** The quote the snapshot's price was written from, in the student's currency; none, undefined. */
async function frozenPriceOf(
  tx: Transaction,
  enrollmentId: string,
  price_piasters: Piasters,
  read: CheckoutReadsStore['quoteOf'],
): Promise<CheckoutSummary['price']> {
  for (const stage of ['offer', 'assessment'] as const) {
    const quote = (await read?.(tx, enrollmentId, stage)) ?? null;
    if (quote !== null && worthOf(quote) === price_piasters) {
      return { currency: quote.total.currency, amount_minor: quote.total.amount_minor };
    }
  }
  return undefined;
}

/**
 * 006:T075 (T067's app side): an enrollment of a package of the shape before has no quote, its price
 * charged in pounds; it is answered as the price where its holds were placed in a country of the pound
 * (Egypt), as its checkout showed it, else none. The country read without the user, as the checkout's.
 */
async function fixedPriceOf(
  tx: Transaction,
  enrollment: CheckoutEnrollmentRow,
  price_piasters: Piasters,
  store: CheckoutReadsStore,
  countries: Pick<PricingCountryPort, 'countryOf'> | undefined,
): Promise<CheckoutSummary['price']> {
  if (countries === undefined || store.holdCountryOf === undefined) return undefined;
  const code = await store.holdCountryOf(tx, enrollment.id);
  if (code === null) return undefined;
  const pkg = await store.teacherPackageOf(tx, enrollment.teacherUserId, enrollment.packageId);
  if (pkg === null || pkg.isProgramme) return undefined;
  const answer = await countries.countryOf(tx, { userId: null, claim: { code, source: 'play' } });
  return answer.currency === 'EGP' ? money('EGP', price_piasters) : undefined;
}

/** The current hold as `checkout.current` answers it, before payments adds its last order. */
export interface CurrentHold extends SessionPreviews {
  readonly holdId: string;
  readonly expiresAt: Date;
  readonly enrollmentId: string | null;
  readonly summary: CheckoutSummary;
  /** 002:T236: the group's weekly times; absent where the store reads none. */
  readonly weeklyTimes?: readonly CheckoutWeeklyTime[];
  /** 002:T236: a programme package's assessment, its one session. */
  readonly assessment?: SessionPreviews['firstSession'];
}

/** 002:T236: each held slot's day, start and next start by `rule`, in the group's order. */
async function weeklyTimesOf(
  tx: Transaction,
  leadId: string,
  rule: FirstSessionRule,
  store: CheckoutReadsStore,
): Promise<readonly CheckoutWeeklyTime[]> {
  const slotIds = (await store.groupSlotIdsOf?.(tx, leadId)) ?? [];
  const slots = await Promise.all(slotIds.map((slotId) => store.slotOf(tx, slotId)));
  return slots.flatMap((slot) =>
    slot === null
      ? []
      : [
          {
            slotId: slot.id,
            dayOfWeek: slot.dayOfWeek,
            startTimeLocal: slot.startTimeLocal.slice(0, -SECONDS.length),
            startsAt: sessionPreviewsOn(slot, rule, 1).firstSession.startsAt,
          },
        ],
  );
}

/**
 * The student's own hold unexpired at `rule.now`, its package's summary now and the sessions it
 * would get if confirmed then by `rule`'s lead, or null (this file's head).
 */
export async function currentHoldOf(
  tx: Transaction,
  student: { readonly userId: string; readonly gender: RequesterGender },
  rule: FirstSessionRule & Pick<HoldTerms, 'programme'>,
  store: CheckoutReadsStore = checkoutReadsStore,
  prices?: CheckoutPrices,
): Promise<CurrentHold | null> {
  const hold = await store.ownCurrentHold(tx, student.userId);
  if (hold === null || hold.expiresAt.getTime() <= rule.now.getTime()) return null;
  const teacherUserId = await store.packageOwnerOf(tx, hold.packageId);
  if (teacherUserId === null) return null;
  const [pkg, displayName, slot, riwayas] = await Promise.all([
    store.teacherPackageOf(tx, teacherUserId, hold.packageId),
    store.visibleTeacherName(tx, student.gender, teacherUserId),
    store.slotOf(tx, hold.slotId),
    store.packageRiwayasOf(tx, [hold.packageId]),
  ]);
  if (pkg === null || displayName === null) return null;
  // `slot_holds.slot_id` is a foreign key to the slot (ERD `slot_holds`), as Pay reads it.
  if (slot === null) throw new Error('checkout: a hold without its slot');
  const terms = await summaryTermsOf(tx, pkg, rule.programme, hold.countryCode, prices);
  const previews = sessionPreviewsOn(slot, rule, terms.sessionCount);
  const weeklyTimes = await weeklyTimesOf(tx, hold.id, rule, store);
  return {
    holdId: hold.id,
    expiresAt: hold.expiresAt,
    enrollmentId: hold.enrollmentId,
    summary: summaryOf(
      { teacherId: teacherUserId, displayName },
      terms,
      riwayas.get(hold.packageId),
    ),
    ...previews,
    ...(weeklyTimes.length === 0 ? {} : { weeklyTimes }),
    ...(pkg.isProgramme ? { assessment: previews.firstSession } : {}),
  };
}

/**
 * 006:T009 (the owner's Q-C2 (a); R-509): the enrollments of the student's active programmes, for
 * `checkout.current` to ask payments which of them has an order still payable. No lock.
 */
export async function activeProgrammeEnrollmentsOf(
  tx: Transaction,
  studentUserId: string,
): Promise<string[]> {
  const programmes = await activeProgrammeSlotsOf(tx, [studentUserId]);
  return programmes.map(({ enrollmentId }) => enrollmentId);
}

/** The status as `checkout.status` answers it, before payments adds its last order. */
export type EnrollmentStatusAnswer = Omit<CheckoutStatusOutput, 'lastOrder'> & {
  readonly enrollmentId: string;
};

/** The seconds a `time` column's local time carries, which the contract's `HH:MM` leaves out. */
const SECONDS = ':00';

/** The student's own enrollment as the server holds it (this file's head); `NOT_FOUND` otherwise. */
export async function enrollmentStatusOf(
  tx: Transaction,
  studentUserId: string,
  enrollmentId: string,
  store: CheckoutReadsStore = checkoutReadsStore,
  countries?: Pick<PricingCountryPort, 'countryOf'>,
): Promise<EnrollmentStatusAnswer> {
  const enrollment = await store.studentEnrollment(tx, enrollmentId, studentUserId);
  if (enrollment === null) throw new DomainError('NOT_FOUND');
  const [displayName, subjects, sessions, riwayas] = await Promise.all([
    store.teacherName(tx, enrollment.teacherUserId),
    store.subjectsOf(tx, [enrollment.snapshotSubjectId]),
    store.sessionsOf(tx, enrollment.id),
    store.packageRiwayasOf(tx, [enrollment.packageId]),
  ]);
  const subject = subjects.get(enrollment.snapshotSubjectId);
  if (subject === undefined) throw new Error('checkout: an enrollment without its subject');
  const price_piasters = piasters(Number(enrollment.snapshotPricePiasters));
  const price =
    (await frozenPriceOf(tx, enrollment.id, price_piasters, store.quoteOf)) ??
    (await fixedPriceOf(tx, enrollment, price_piasters, store, countries));
  const summary = summaryOf(
    { teacherId: enrollment.teacherUserId, displayName },
    {
      subject,
      track: enrollment.snapshotTrack,
      sessionCount: enrollment.snapshotSessionCount,
      sessionDurationMinutes: enrollment.snapshotDurationMinutes,
      price_piasters,
      ...(price === undefined ? {} : { price }),
    },
    riwayas.get(enrollment.packageId),
  );
  const quoted = calendarDateOf(enrollment.quotedFirstSessionLocalDate);
  const [first] = sessions;
  return {
    enrollmentId: enrollment.id,
    status: enrollment.status,
    ...(enrollment.cancellationReason === null
      ? {}
      : { cancellationReason: enrollment.cancellationReason }),
    summary,
    ...(sessions.length === 0
      ? {}
      : {
          sessions: sessions.map((one) => ({
            sequenceNumber: one.sequenceNumber,
            localDate: one.localDate,
            startTimeLocal: one.startTimeLocal.slice(0, -SECONDS.length),
            timezone: one.timezone,
            startsAt: one.startsAt.toISOString(),
            endsAt: one.endsAt.toISOString(),
          })),
        }),
    ...(first === undefined || first.localDate === quoted
      ? {}
      : { firstSessionMoved: { quoted, actual: first.localDate } }),
  };
}
