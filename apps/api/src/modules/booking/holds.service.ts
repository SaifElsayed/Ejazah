// T033 (FR-351 to FR-353, FR-363, FR-PAYG-19, R-208, R-216, ADR 0010 D1–D7): holds, as functions of
// booking's entry taking the caller's transaction. The caller is `payments`' checkout (T036), the
// confirm job (T039) and the sweeps (T040); booking owns `slot_holds` and `enrollments` and is the
// only writer of both (R-208).
//
// PLACING A HOLD (FR-351, FR-353). The package is read for its teacher alone, then both accounts are
// locked in one `lockRows(tx, 'users', [student, teacher])` call (the note under T033: a hold
// references the student, and the enrollment later written beside it both accounts), and only then
// is anything decided: the predicate with the session's gender (`NOT_FOUND` for a teacher it hides,
// `NOT_BOOKABLE` for a visible teacher whose account is not active, T143), the student's account
// (`ACCOUNT_NOT_ACTIVE`, FR-VERIFY-10), the package again under its teacher's lock (a package edit
// locks that account first, T018), then the slot locked and read through catalog's entry: one of
// the teacher's active slots of exactly the package's length, or `NOT_FOUND` with nothing written
// (round 2 N2). The buyer who is the teacher is refused before any lock (FR-BOOK-11). Then, in
// FR-351's order: the slot's and the student's expired holds are released with FR-363's
// cancellations; a hold still active on the slot answers `SLOT_TAKEN`, the student's own unexpired
// hold `PREVIOUS_CHECKOUT` (FR-BOOK-12's release of it is the caller's, before this is called); the
// slot's occupancy (R-205) on its first session's date; the insert, for `slot_hold_ttl_minutes` plus
// `slot_hold_grace_minutes` from now (FR-BOOK-9); then every one of the package's sessions against
// the student's and the teacher's own and the times their open remedies reserve (T027 of
// specs/004-sessions, H3; the check `booking.slots` shares, FR-BOOK-5). A refusal is
// thrown, so the caller's transaction keeps nothing, the releases included (FR-351).
//
// 006:T005 (FR-701, R-504; U-1; Q-5 (a)). A programme package is held as its assessment
// (`programmes.service.ts`): its terms read after the package under the teacher's lock, a closed
// programme refused `CONFLICT` with its cause before the slot's lock, nothing written; one of the
// teacher's active weekly times at least the assessment's length, one session, checked at the
// assessment's length. The availability is read through `HoldTerms.programme`, which
// `readHoldTerms` binds; none bound reads as closed. Every placement also reads the student's own
// active programmes' weekly times as busy (`withProgrammeTimes`), `SLOT_TAKEN` as any overlap.
//
// RELEASING (FR-363, the owner's decision of 2026-11-03). One function serves the placement here,
// T040's sweep, FR-BOOK-12's new checkout and R-219's terminations. It locks the holds, reads them
// again, locks their enrollments, then asks payments for their orders (which locks the orders' rows,
// T005's order: hold, enrollment, payment). Each still-active hold is released; its enrollment, if
// it is still awaiting payment, is cancelled with the reason (an expiry's: `payment_failed` when its
// last order failed, `payment_expired` otherwise) and one `enrollment_events` row, in the same
// transaction. An enrollment with a `paid` order is left awaiting payment, with no row, for the
// confirm job, except under `slot_unavailable`, which is that job's own refusal of the paid order
// (FR-362).
//
// THE LOCKS (T005's rules, `platform/db/row-lock.ts`). Placement: users, the slot, the holds, the
// enrollments, the payments, each table's rows in id order in one call. A release locks from the
// holds on; its caller holds nothing after the slot. The re-hold expects its caller to hold both
// accounts and the slot, and takes the holds and then the enrollments, its own among them, in one
// call. Booking never reads a `payments` row (R-API-6) and never imports `payments` (which imports
// booking, R-208): the orders' standing is payments' answer, handed in by the caller.
//
// THE PUSHES (005:T016 of specs/005-certification; the note under T016, Q-N1 (a)). A release's
// cancellation for an expired payment (`payment_expired`) is pushed to its student through the
// notice port its caller passes (`notices`), with its record, on the caller's transaction: the
// placement's and the re-hold's releases of expired holds and the sweeps' pass it; a release under
// another reason pushes nothing and needs none (`recordEnrollmentEvents` refuses a payment outcome
// without it).
//
// 006:T057 (SRS DEC-153; FR-814). A release that cancels an enrollment with no paid order gives back
// the use it holds of a limited country discount, through pricing's entry, after its orders: no lock
// is added (kernel.md, the discount use's row). An enrollment cancelled under `slot_unavailable` with a
// paid order keeps its use.
//
// 006:T039 (SRS DEC-121; FR-766 to FR-768, FR-770; ADR 0028 D2, D5, D6). A booking holds one to
// seven weekly times, one `slot_holds` row per time: the first time asked is the group's lead
// (`group_id` its own id, by the trigger), the others carry its id; the student's one active
// checkout is the one active lead (rule 96). The refusals are `CONFLICT` with their cause, logged
// with ids and the cause and nothing written: `weekly_times_disabled` (more than one while the
// switch is off), `weekly_times_above_cap` (more than the track's cap, read before the slots' lock;
// more than the distinct days the teacher has a free time on, the chosen counted; a package that is
// no programme's has one), `weekly_times_mixed_zones` (ADR 0028 D5), `weekly_times_same_day`; a time
// held or occupied is `SLOT_TAKEN` naming its slot. All the times are locked in one call in id
// order (D6), the students around each among the users. The answer's first session is the earliest
// chosen time's after the lead (FR-770). A release takes the whole group of any hold it names,
// locked in one call; a time is never released alone.
import { type PackageTrack, type WeeklyTimesRefusal } from '@ijazah/contracts';
import { addMinutes, type Occurrence } from '@ijazah/time';
import { z } from 'zod';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { LockedTable } from '../../platform/db/row-lock.js';
import { isUniqueViolation } from '../../platform/db/db-errors.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { Logger } from '../../platform/logging/logger.js';
import { programmeEnabled, weeklyTimesCap } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  type BookablePackage,
  bookablePackageOf,
  type OfferedSlot,
  offeredSlotsOf,
  programmeAvailabilityOf,
} from '../catalog/index.js';
import { readStanding, type VisibilityPurpose, visibleTeachers } from '../identity/index.js';
import { type CountryClaim, giveBackDiscountUses, nothingPaid } from '../pricing/index.js';
import { type SessionTime, windowDaysOf } from '../sessions/index.js';
import {
  type EnrollmentCancellationReason,
  type EnrollmentOutcome,
  recordEnrollmentEvents,
} from './enrollment-events.repository.js';
import type { PaymentOutcomeNotices } from './payment-outcome-notices.port.js';
import {
  activeHoldsByIds,
  activeHoldsOf,
  cancelPending,
  activeHoldsOn,
  expiredHoldIds,
  expiredHoldIdsOn,
  groupMemberIds,
  type HeldRow,
  type HoldReleaseReason,
  type HoldScope,
  enrollmentTermsOf,
  insertHold,
  lockRows,
  markReleased,
  type NewHold,
  pendingAmong,
  type PlacementScope,
} from './holds.repository.js';
import {
  FIRST_SESSION_LEAD_SETTING,
  firstSessionLeadHours,
  offerableOccurrences,
} from './nearest-slot.service.js';
import {
  bookingTermsOf,
  closedProgramme,
  fitsSlot,
  type ProgrammeReader,
  refusedStart,
  withProgrammeTimes,
  type ProgrammeLog,
} from './programmes.service.js';
import {
  freeOfPartiesSessions,
  packageSessionsOn,
  partiesBusyBetween,
  type SessionParties,
} from './session-overlap.service.js';
import {
  type OccupancyReads,
  occupancyOf,
  SLOT_RELEASE_BUFFER_SETTING,
  type SlotOccupancy,
  slotReleaseBufferWeeks,
} from './slot-occupancy.service.js';

export type { HeldRow, HoldScope, NewHold, PlacementScope };

/**
 * Why a hold is released without conversion (FR-363, ADR 0010 D7): its expiry, whose reason its
 * orders decide, or the reason the caller names (FR-BOOK-12's new checkout, FR-362's refusal,
 * R-219's terminations).
 */
export type ReleaseReason = HoldReleaseReason;

/** An enrollment's gateway orders as a release needs them: one is paid; the last one failed. */
export interface OrderStanding {
  readonly paid: boolean;
  readonly lastFailed: boolean;
}

/**
 * Payments' answer for `enrollmentIds`, on the caller's transaction, locking the orders' rows after
 * the enrollments' (T005); an enrollment with no order is absent.
 */
export type OrderStandings = (
  tx: Transaction,
  enrollmentIds: readonly string[],
) => Promise<ReadonlyMap<string, OrderStanding>>;

/** What a release reads and writes: booking's rows and the kernel's lock. */
export interface HoldRows {
  lockRows(tx: Transaction, table: LockedTable, ids: readonly string[]): Promise<void>;
  expiredHoldIds(tx: Transaction, scope: HoldScope, at: Date): Promise<readonly string[]>;
  /** 006:T039: the expired active holds on any of the slots or of the student. */
  expiredHoldIdsOn(tx: Transaction, scope: PlacementScope, at: Date): Promise<readonly string[]>;
  activeHoldsByIds(tx: Transaction, ids: readonly string[]): Promise<readonly HeldRow[]>;
  activeHoldsOf(tx: Transaction, scope: Required<HoldScope>): Promise<readonly HeldRow[]>;
  markReleased(
    tx: Transaction,
    ids: readonly string[],
    at: Date,
    reason: ReleaseReason,
  ): Promise<void>;
  pendingAmong(tx: Transaction, enrollmentIds: readonly string[]): Promise<readonly string[]>;
  cancelPending(
    tx: Transaction,
    enrollmentIds: readonly string[],
    reason: EnrollmentCancellationReason,
  ): Promise<void>;
  /** 005:T016: the outcomes' pushes through `notices` (`recordEnrollmentEvents`). */
  recordEvents(
    tx: Transaction,
    outcomes: readonly EnrollmentOutcome[],
    notices?: PaymentOutcomeNotices,
  ): Promise<void>;
  insertHold(tx: Transaction, hold: NewHold): Promise<string>;
  /**
   * 006:T039 (ADR 0028 D2): the ids with every active hold of their groups, which a release ends
   * together; a store with no groups (a spec's) leaves the ids as they are.
   */
  groupMemberIds?(tx: Transaction, holdIds: readonly string[]): Promise<readonly string[]>;
  /** 006:T057: the discount uses of unpaid, cancelled enrollments; a spec's store may have none. */
  giveBackDiscountUses?(
    tx: Transaction,
    enrollmentIds: readonly string[],
    cause: EnrollmentCancellationReason,
    log: ProgrammeLog | undefined,
  ): Promise<unknown>;
  /** The enrollment's package and snapshot count, read under its lock (the re-hold's). */
  enrollmentTerms(
    tx: Transaction,
    enrollmentId: string,
  ): Promise<{ readonly packageId: string; readonly sessionCount: number } | null>;
}

/** What a placement reads besides booking's rows, each through its owner's entry (R-API-6). */
export interface PlacementReads {
  packageOf(tx: Transaction, packageId: string): Promise<BookablePackage | null>;
  visible(
    tx: Transaction,
    requester: RequesterGender,
    teacherUserId: string,
    purpose: VisibilityPurpose,
  ): Promise<boolean>;
  studentActive(tx: Transaction, userId: string): Promise<boolean>;
  /** 006:T039: the active holds on any of the placement's slots or of its student. */
  activeHoldsOn(tx: Transaction, scope: PlacementScope): Promise<readonly HeldRow[]>;
  /** 006:T039: of those, the ids expired at `at`, in id order. */
  expiredHoldIdsOn(tx: Transaction, scope: PlacementScope, at: Date): Promise<readonly string[]>;
  /** 006:T004: `programmeMinMinutes`, the assessment's length, offers a programme package's slots. */
  offeredSlotsOf(
    tx: Transaction,
    teacherIds: readonly string[],
    programmeMinMinutes?: number,
  ): Promise<OfferedSlot[]>;
  occupancyOf(
    tx: Transaction,
    slotIds: readonly string[],
    reads: OccupancyReads,
  ): Promise<ReadonlyMap<string, SlotOccupancy>>;
  sessionsBetween(
    tx: Transaction,
    parties: SessionParties,
    window: { readonly from: Date; readonly to: Date },
  ): Promise<readonly SessionTime[]>;
}

export type HoldsStore = HoldRows & PlacementReads;

/** Booking's rows over its repositories. */
export const holdRows: HoldRows = {
  lockRows,
  expiredHoldIds,
  expiredHoldIdsOn,
  activeHoldsByIds,
  activeHoldsOf,
  markReleased,
  pendingAmong,
  cancelPending,
  recordEvents: recordEnrollmentEvents,
  insertHold,
  enrollmentTerms: enrollmentTermsOf,
  groupMemberIds,
  giveBackDiscountUses: (tx, enrollmentIds, cause, log) =>
    giveBackDiscountUses(tx, enrollmentIds, cause, {
      paidAdditions: nothingPaid,
      ...(log === undefined ? {} : { log }),
    }),
};

/** The placement's store over booking's rows and catalog's, identity's and sessions' entries. */
export const holdsStore: HoldsStore = {
  ...holdRows,
  packageOf: bookablePackageOf,
  visible: async (tx, requester, teacherUserId, purpose) =>
    (await visibleTeachers(tx, requester, { purpose, teacherIds: [teacherUserId] })).length === 1,
  studentActive: async (tx, userId) => (await readStanding(tx, userId))?.accountStatus === 'active',
  activeHoldsOn,
  expiredHoldIdsOn,
  offeredSlotsOf,
  occupancyOf,
  // T027: the parties' sessions and the times their open remedies reserve (H3); 006:T005 (U-1):
  // and the student's own active programmes' weekly times.
  sessionsBetween: withProgrammeTimes(partiesBusyBetween),
};

/**
 * 005:T016 (the follow-up under T016, fixed in B48 on the owner's answer of 2026-11-18): the accounts
 * a placement locks first, in its one `users` call: the student, the teacher, and the students of
 * the slot's and the student's active holds, read with no lock (a hold's student never changes, and
 * the slot admits one active hold). The placement's release of an expired one records that
 * student's push, whose foreign-key key share then waits on nothing while the placement holds the
 * hold and its enrollment (kernel.md, «a push recorded by a producer»). A hold that expires is never
 * placed after this read: a new one expires after the placement's instant.
 */
export async function placementAccounts(
  tx: Transaction,
  store: Pick<PlacementReads, 'activeHoldsOn'>,
  {
    studentUserId,
    teacherUserId,
    slotIds,
  }: {
    readonly studentUserId: string;
    readonly teacherUserId: string;
    /** 006:T039: every weekly time the placement takes. */
    readonly slotIds: readonly string[];
  },
): Promise<string[]> {
  const around = await store.activeHoldsOn(tx, { slotIds, studentUserId });
  return sortedUnique([studentUserId, teacherUserId, ...around.map((hold) => hold.studentUserId)]);
}

/** The gateway checkout's minutes, which the hold lasts before its grace (FR-BOOK-9, FR-PAYG-6). */
export const HOLD_TTL_SETTING = 'slot_hold_ttl_minutes';
/** The minutes a hold outlives its order (FR-BOOK-9, ADR 0010 D4). */
export const HOLD_GRACE_SETTING = 'slot_hold_grace_minutes';

const holdTtlMinutes = z.int().positive();
const holdGraceMinutes = z.int().nonnegative();

/**
 * When a hold is placed, how long it lasts, and FR-368's lead and R-205's buffer it previews with;
 * the buffer read only when a confirmed enrollment's release needs it (R-205), and (T070 of
 * specs/004-sessions) a window only when a closing's hold on the slot needs it.
 */
export interface HoldTerms extends OccupancyReads {
  readonly now: Date;
  readonly ttlMinutes: number;
  readonly graceMinutes: number;
  readonly leadHours: number;
  /**
   * 006:T005 (Q-5 (a)): the programme's availability, read for a programme package only; absent,
   * the programme reads as closed.
   */
  readonly programme?: ProgrammeReader;
  /**
   * 006:T039 (DEC-121; §3.14): a programme track's switch «تعدد المواعيد» and cap, read when a
   * booking asks for more than one time; absent, a booking takes one time.
   */
  readonly weeklyTimes?: (track: PackageTrack) => Promise<WeeklyTimesRule>;
}

/** 006:T039: whether a booking may take several weekly times, and the track's most. */
export interface WeeklyTimesRule {
  readonly enabled: boolean;
  readonly cap: number;
}

/** 006:T039 (SRS §3.14, DEC-121): the switch «تعدد المواعيد». */
export const MULTIPLE_WEEKLY_TIMES_SETTING = 'multiple_weekly_times_enabled';
/** 006:T039: each track's cap of weekly times per enrollment. */
export const WEEKLY_TIMES_CAP_SETTING: Readonly<Record<PackageTrack, string>> = {
  recitation: 'weekly_times_cap_recitation',
  ijazah_track: 'weekly_times_cap_ijazah',
};

/** 006:T039: the switch and the track's cap, read from settings when a booking needs them. */
export async function weeklyTimesRuleOf(
  settings: SettingsReader,
  track: PackageTrack,
): Promise<WeeklyTimesRule> {
  const [enabled, cap] = await Promise.all([
    settings.read(MULTIPLE_WEEKLY_TIMES_SETTING, programmeEnabled),
    settings.read(WEEKLY_TIMES_CAP_SETTING[track], weeklyTimesCap),
  ]);
  return { enabled: enabled === 1, cap };
}

/**
 * The programme's availability of a package's own track (006:T028, FR-752), for the hold, the checkout
 * and the booking sheet alike.
 */
export function programmeReaderOf(settings: SettingsReader): ProgrammeReader {
  return (track) => programmeAvailabilityOf(settings, track);
}

/** The hold's terms from settings, read before the caller's transaction (R-MONEY-12). */
export async function readHoldTerms(settings: SettingsReader, now: Date): Promise<HoldTerms> {
  const [ttlMinutes, graceMinutes, leadHours] = await Promise.all([
    settings.read(HOLD_TTL_SETTING, holdTtlMinutes),
    settings.read(HOLD_GRACE_SETTING, holdGraceMinutes),
    settings.read(FIRST_SESSION_LEAD_SETTING, firstSessionLeadHours),
  ]);
  return {
    now,
    ttlMinutes,
    graceMinutes,
    leadHours,
    bufferWeeks: () => settings.read(SLOT_RELEASE_BUFFER_SETTING, slotReleaseBufferWeeks),
    // T070 of specs/004-sessions: a closing's hold reads its window.
    windowDays: windowDaysOf(settings),
    // 006:T005: a programme package's assessment reads its fee and its length.
    programme: programmeReaderOf(settings),
    // 006:T039: the switch and the cap, read only for a booking of several times.
    weeklyTimes: (track) => weeklyTimesRuleOf(settings, track),
  };
}

/**
 * The instant Pay stops being accepted on a hold expiring at `holdExpiresAt`: its expiry minus the
 * grace (FR-355, FR-PAYG-6). It is the latest expiry an order created on the hold may take, Pay and
 * Retry are refused from it on, and `checkout.hold` and `checkout.current` answer it as `payBy`, the
 * instant the phone's countdown runs to (FR-358): one function, so the three never disagree.
 */
export function payByOf(holdExpiresAt: Date, terms: Pick<HoldTerms, 'graceMinutes'>): Date {
  return new Date(addMinutes(holdExpiresAt, -terms.graceMinutes));
}

/** A hold's expiry: the checkout time plus the grace from `now` (FR-BOOK-9). */
function expiryOf(terms: Pick<HoldTerms, 'now' | 'ttlMinutes' | 'graceMinutes'>): Date {
  return new Date(addMinutes(terms.now, terms.ttlMinutes + terms.graceMinutes));
}

/** What a release is given: its instant, payments' answer and, for a spec, the rows. */
export interface ReleaseDependencies {
  readonly at: Date;
  readonly orders: OrderStandings;
  readonly store?: HoldRows;
  /** 005:T016: the pushes, required of a release that can cancel for an expired payment. */
  readonly notices?: PaymentOutcomeNotices;
  /** 006:T057: the line of each discount use given back, ids and the cause; none where not bound. */
  readonly log?: ProgrammeLog;
}

/** What a release did: the holds it released, the enrollments it cancelled and those it kept. */
export interface ReleasedHolds {
  readonly released: readonly string[];
  readonly cancelled: readonly {
    readonly enrollmentId: string;
    readonly reason: EnrollmentCancellationReason;
  }[];
  /** Awaiting payment still, each with a paid order, for the confirm job (FR-363). */
  readonly keptPending: readonly string[];
}

const NOTHING_RELEASED: ReleasedHolds = { released: [], cancelled: [], keptPending: [] };

function sortedUnique(ids: readonly string[]): string[] {
  return [...new Set(ids)].sort();
}

async function lockAll(
  store: HoldRows,
  tx: Transaction,
  table: LockedTable,
  ids: readonly string[],
): Promise<void> {
  if (ids.length > 0) await store.lockRows(tx, table, ids);
}

/** The reason an enrollment of a released hold is cancelled with (FR-363, ADR 0010 D7). */
function cancellationOf(
  reason: ReleaseReason,
  standing: OrderStanding | undefined,
  enrollmentReason: EnrollmentCancellationReason | undefined,
): EnrollmentCancellationReason {
  if (enrollmentReason !== undefined) return enrollmentReason;
  if (reason !== 'expired') return reason;
  return standing?.lastFailed === true ? 'payment_failed' : 'payment_expired';
}

/** The release, its enrollments' lock widened by `alsoLocked` (the re-hold's own enrollment). */
async function release(
  tx: Transaction,
  holdIds: readonly string[],
  reason: ReleaseReason,
  dependencies: ReleaseDependencies,
  alsoLocked: readonly string[],
  enrollmentReason?: EnrollmentCancellationReason,
): Promise<ReleasedHolds> {
  const store = dependencies.store ?? holdRows;
  const { at } = dependencies;
  // 006:T039 (ADR 0028 D2): a checkout's times are released together, all locked in one call.
  const ids = sortedUnique(
    store.groupMemberIds === undefined ? holdIds : await store.groupMemberIds(tx, holdIds),
  );
  await lockAll(store, tx, 'slot_holds', ids);
  const held = (await store.activeHoldsByIds(tx, ids)).filter(
    (hold) => reason !== 'expired' || hold.expiresAt.getTime() <= at.getTime(),
  );
  const heldEnrollments = held.flatMap(({ enrollmentId }) =>
    enrollmentId === null ? [] : [enrollmentId],
  );
  await lockAll(store, tx, 'enrollments', sortedUnique([...heldEnrollments, ...alsoLocked]));
  if (held.length === 0) return NOTHING_RELEASED;
  const pending = await store.pendingAmong(tx, sortedUnique(heldEnrollments));
  const standings =
    pending.length === 0
      ? new Map<string, OrderStanding>()
      : await dependencies.orders(tx, pending);
  const released = held.map(({ id }) => id);
  await store.markReleased(tx, released, at, reason);
  const keepsPaid = (enrollmentId: string) =>
    reason !== 'slot_unavailable' && standings.get(enrollmentId)?.paid === true;
  const keptPending = pending.filter(keepsPaid);
  const cancelled = pending
    .filter((enrollmentId) => !keepsPaid(enrollmentId))
    .map((enrollmentId) => ({
      enrollmentId,
      reason: cancellationOf(reason, standings.get(enrollmentId), enrollmentReason),
    }));
  for (const why of new Set(cancelled.map((one) => one.reason))) {
    const ids = cancelled.filter((one) => one.reason === why).map((one) => one.enrollmentId);
    await store.cancelPending(tx, ids, why);
    const unpaid = ids.filter((enrollmentId) => standings.get(enrollmentId)?.paid !== true);
    await store.giveBackDiscountUses?.(tx, unpaid, why, dependencies.log);
  }
  await store.recordEvents(
    tx,
    cancelled.map(({ enrollmentId, reason: cancellationReason }) => ({
      kind: 'cancelled' as const,
      enrollmentId,
      cancellationReason,
      occurredAt: at,
    })),
    dependencies.notices,
  );
  return { released, cancelled, keptPending };
}

/**
 * Releases the still-active holds of `holdIds` without conversion, cancelling each one's enrollment
 * awaiting payment with `reason` and one `enrollment_events` row, on the caller's transaction (FR-363).
 * Under `'expired'` only a hold expired at `at` is released. An enrollment with a paid order stays
 * awaiting payment, with no row, except under `'slot_unavailable'`. Locks the holds, then their
 * enrollments, then (through `orders`) their orders; the caller holds nothing after the slot.
 * 005:T014 of B47 (the owner's Q-G2 (c)): `enrollmentReason`, when given, is the enrollment's
 * cancellation reason in place of the one the hold's reason gives (a gender correction releases its
 * holds `admin` and cancels their enrollments `gender_correction`); the hold's own reason is
 * unchanged, so `hold_release_reason` gains nothing.
 */
export function releaseHolds(
  tx: Transaction,
  holdIds: readonly string[],
  reason: ReleaseReason,
  dependencies: ReleaseDependencies,
  enrollmentReason?: EnrollmentCancellationReason,
): Promise<ReleasedHolds> {
  return release(tx, holdIds, reason, dependencies, [], enrollmentReason);
}

/**
 * Releases the expired holds on `scope.slotId` and of `scope.studentUserId` as `releaseHolds` does
 * under `'expired'` (FR-351, FR-BOOK-9); the locks as `releaseHolds`'.
 */
export async function releaseExpiredHolds(
  tx: Transaction,
  scope: HoldScope,
  dependencies: ReleaseDependencies,
): Promise<ReleasedHolds> {
  const store = dependencies.store ?? holdRows;
  const ids = await store.expiredHoldIds(tx, scope, dependencies.at);
  return release(tx, ids, 'expired', dependencies, []);
}

/**
 * 006:T039: the expired holds on any of the placement's slots and of its student, released as
 * `releaseExpiredHolds` releases them (FR-351), their groups with them.
 */
export async function releaseExpiredHoldsOn(
  tx: Transaction,
  scope: PlacementScope,
  dependencies: ReleaseDependencies & { readonly store: HoldsStore },
): Promise<ReleasedHolds> {
  const ids = await dependencies.store.expiredHoldIdsOn(tx, scope, dependencies.at);
  return release(tx, ids, 'expired', dependencies, []);
}

/** The student placing a hold, from the session: never from input (R-GENDER-4). */
export interface HoldStudent {
  readonly userId: string;
  readonly gender: RequesterGender;
  /** 006:T056 (FR-805): the country the request claims; none claimed, none. */
  readonly countryClaim?: CountryClaim | null;
}

/**
 * The package and the weekly times the student chose (006:T039, FR-766): one to seven slots, each
 * once, in the order the student chose them (the contract's `slotIds`).
 */
export interface HoldRequest {
  readonly packageId: string;
  readonly slotIds: readonly string[];
  /** 006:T040 (owner-decisions §H 52 (3), Q-d2 (a)): the student's optional preferences. */
  readonly preferences?: HoldPreferences;
}

/**
 * 006:T040 (§H 52 (3); the owner's Q-9): a length, optional, information only. 006:T042 (§H 58): the
 * count preference removed.
 */
export interface HoldPreferences {
  readonly durationMinutes?: number | undefined;
}

/**
 * A placed hold, with what the checkout shows: the package, the held slots and the first and last
 * sessions. 006:T039: `holdId` is the group's lead; `slot` the time the earliest first session falls
 * on, `slots` every held time in the order asked.
 */
export interface PlacedHold {
  readonly holdId: string;
  readonly expiresAt: Date;
  readonly package: BookablePackage;
  readonly slot: OfferedSlot;
  readonly slots: readonly OfferedSlot[];
  readonly firstSession: Occurrence;
  readonly lastSession: Occurrence;
}

/** The one line a refusal of the weekly times logs: ids and the cause, never a name (FR-760's rule). */
export type RefusalLog = Pick<Logger, 'info'>;

export interface PlacementDependencies {
  readonly terms: HoldTerms;
  readonly orders: OrderStandings;
  readonly store?: HoldsStore;
  /** 005:T016: the pushes of the expired holds the placement releases. */
  readonly notices: PaymentOutcomeNotices;
  /** 006:T039: where a refusal of the weekly times is logged; none bound, it is not logged here. */
  readonly log?: RefusalLog;
  /** 006:T056 (FR-808): the pricing country the caller found payable, kept on every time's row. */
  readonly countryCode?: string;
}

/**
 * 006:T040 (§H 52 (3)): the lead hold's preference column, only when stated (rule 102: NULL
 * otherwise).
 */
function preferredColumnsOf(
  preferences: HoldPreferences | undefined,
): Pick<NewHold, 'preferredDurationMinutes'> {
  return preferences?.durationMinutes === undefined
    ? {}
    : { preferredDurationMinutes: preferences.durationMinutes };
}

/** Writes the hold, naming the database's refusal of a second active one (ERD §15 rules 17–18). */
async function insertNamed(store: HoldRows, tx: Transaction, hold: NewHold): Promise<string> {
  try {
    return await store.insertHold(tx, hold);
  } catch (error) {
    if (isUniqueViolation(error, 'slot_holds_slot_id_active_key')) {
      throw slotTaken(hold.slotId, error);
    }
    if (isUniqueViolation(error, 'slot_holds_student_user_id_active_key')) {
      throw new DomainError('PREVIOUS_CHECKOUT', undefined, { cause: error });
    }
    throw error;
  }
}

/** 006:T039 (FR-768): a taken time, `SLOT_TAKEN` with its slot's id in `details.slotId`. */
export function slotTaken(slotId: string, cause?: unknown): DomainError {
  return new DomainError('SLOT_TAKEN', undefined, {
    details: [{ path: 'slotId', code: slotId }],
    ...(cause === undefined ? {} : { cause }),
  });
}

/**
 * 006:T039 (FR-766, FR-767; ADR 0028 D5): the weekly times' refusal, `CONFLICT` with its cause,
 * logged once with the ids and the cause and marked so (`logged-refusal.ts`).
 */
function weeklyTimesRefused(
  cause: WeeklyTimesRefusal,
  ids: {
    readonly studentUserId: string;
    readonly teacherUserId: string;
    readonly slotIds: readonly string[];
  },
  log: RefusalLog | undefined,
): DomainError {
  const error = new DomainError('CONFLICT', undefined, {
    details: [{ path: 'cause', code: cause }],
  });
  if (log === undefined) return error;
  log.info({ ...ids, slotIds: [...ids.slotIds], cause }, 'A booking of weekly times was refused');
  return markRefusalLogged(error);
}

/**
 * The most times a booking may take before the slots are read: the switch and the track's cap;
 * `booking.slots` answers the same (006:T039).
 */
export async function weeklyTimesCapOf(
  pkg: BookablePackage,
  weeklyTimes: HoldTerms['weeklyTimes'],
): Promise<WeeklyTimesRule> {
  // A package that is no programme's has one weekly time (DEC-121 names the programme's booking).
  if (!pkg.isProgramme || weeklyTimes === undefined) return { enabled: false, cap: 1 };
  return weeklyTimes(pkg.track);
}

/**
 * Places the student's hold on the package's weekly times, on the caller's transaction (FR-351 to
 * FR-353; 006:T039, FR-766 to FR-768): the order and the refusals as this file's head says. Takes
 * every lock it needs; the caller holds none. A refusal is thrown, and the caller's transaction must
 * then keep nothing.
 */
export async function placeHold(
  tx: Transaction,
  student: HoldStudent,
  request: HoldRequest,
  dependencies: PlacementDependencies,
): Promise<PlacedHold> {
  const store = dependencies.store ?? holdsStore;
  const { terms } = dependencies;
  const slotIds = [...new Set(request.slotIds)];
  const named = await store.packageOf(tx, request.packageId);
  if (named === null) throw new DomainError('NOT_FOUND');
  const teacherUserId = named.teacherUserId;
  if (teacherUserId === student.userId) throw new DomainError('FORBIDDEN');
  await store.lockRows(
    tx,
    'users',
    await placementAccounts(tx, store, { studentUserId: student.userId, teacherUserId, slotIds }),
  );
  if (!(await store.visible(tx, student.gender, teacherUserId, 'discover'))) {
    throw new DomainError('NOT_FOUND');
  }
  if (!(await store.visible(tx, student.gender, teacherUserId, 'book'))) {
    throw new DomainError('NOT_BOOKABLE');
  }
  if (!(await store.studentActive(tx, student.userId))) {
    throw new DomainError('ACCOUNT_NOT_ACTIVE');
  }
  const pkg = await store.packageOf(tx, request.packageId);
  if (pkg === null) throw new DomainError('NOT_FOUND');
  const booking = await bookingTermsOf(pkg, terms.programme ?? closedProgramme);
  if ('refusal' in booking) throw refusedStart(booking.refusal);
  const ids = { studentUserId: student.userId, teacherUserId, slotIds };
  const refuse = (cause: WeeklyTimesRefusal) => weeklyTimesRefused(cause, ids, dependencies.log);
  if (slotIds.length > 1) {
    const { enabled, cap } = await weeklyTimesCapOf(pkg, terms.weeklyTimes);
    if (pkg.isProgramme && !enabled) throw refuse('weekly_times_disabled');
    if (slotIds.length > cap) throw refuse('weekly_times_above_cap');
  }
  // 006:T040 (§H 52 (3); Q-9): the preferred length, a programme package's only.
  const preferred = pkg.isProgramme ? preferredColumnsOf(request.preferences) : {};
  // kernel.md (006:T039): every time of the request in one call, in id order.
  await store.lockRows(tx, 'availability_slots', [...slotIds].sort());
  const fitting = (
    await store.offeredSlotsOf(
      tx,
      [teacherUserId],
      booking.kind === 'assessment' ? booking.sessionDurationMinutes : undefined,
    )
  ).filter(({ durationMinutes }) => fitsSlot(booking, durationMinutes));
  const chosen = slotIds.map((slotId) => fitting.find(({ id }) => id === slotId));
  if (chosen.some((slot) => slot === undefined)) throw new DomainError('NOT_FOUND');
  const slots = chosen as OfferedSlot[];
  if (new Set(slots.map(({ timezone }) => timezone)).size > 1) {
    throw refuse('weekly_times_mixed_zones');
  }
  await releaseExpiredHoldsOn(
    tx,
    { slotIds, studentUserId: student.userId },
    { at: terms.now, orders: dependencies.orders, store, notices: dependencies.notices },
  );
  const active = await store.activeHoldsOn(tx, { slotIds, studentUserId: student.userId });
  if (active.some(({ studentUserId }) => studentUserId === student.userId)) {
    throw new DomainError('PREVIOUS_CHECKOUT');
  }
  // A time another student holds is refused before any occupancy is read: under the slots' locks,
  // the many placements a popular time draws wait on the first, and each is answered at once.
  const heldByOther = active.find(({ slotId }) => slotIds.includes(slotId));
  if (heldByOther !== undefined) throw slotTaken(heldByOther.slotId);
  // One time reads its own occupancy; several read every fitting time's, for the free days.
  const read = slotIds.length === 1 ? slots : fitting;
  const occupancy = await store.occupancyOf(
    tx,
    read.map(({ id }) => id),
    terms,
  );
  const free = offerableOccurrences(read, occupancy, terms);
  // FR-767: at most as many times as the days the teacher has a free time on, the chosen counted.
  const days = new Set([
    ...free.map(({ slot }) => slot.dayOfWeek),
    ...slots.map((s) => s.dayOfWeek),
  ]);
  if (slotIds.length > days.size) throw refuse('weekly_times_above_cap');
  // FR-766: never two on one day, read as the slots' stored day (the teacher's zone).
  if (new Set(slots.map(({ dayOfWeek }) => dayOfWeek)).size < slots.length) {
    throw refuse('weekly_times_same_day');
  }
  const firsts = slots.map((slot) => {
    const one = free.find((offered) => offered.slot.id === slot.id);
    if (one === undefined) throw slotTaken(slot.id);
    return one;
  });
  const expiresAt = expiryOf(terms);
  const holds = {
    studentUserId: student.userId,
    packageId: pkg.id,
    sessionCount: booking.sessionCount,
    ...(dependencies.countryCode === undefined ? {} : { countryCode: dependencies.countryCode }),
  };
  const [lead, ...followers] = slots;
  if (lead === undefined) throw new DomainError('NOT_FOUND');
  const holdId = await insertNamed(store, tx, {
    ...holds,
    ...preferred,
    slotId: lead.id,
    enrollmentId: null,
    expiresAt,
  });
  for (const slot of followers) {
    await insertNamed(store, tx, {
      ...holds,
      slotId: slot.id,
      enrollmentId: null,
      expiresAt,
      groupId: holdId,
    });
  }
  const runs = firsts.map(({ slot, first }) => ({
    slot,
    first,
    sessions: packageSessionsOn(
      { ...slot, durationMinutes: booking.sessionDurationMinutes },
      first,
      booking.sessionCount,
    ),
  }));
  const parties = { studentUserId: student.userId, teacherUserId };
  const kept = await freeOfPartiesSessions(tx, store.sessionsBetween, parties, runs);
  const overlapping = runs.find((run) => !kept.includes(run));
  if (overlapping !== undefined) throw slotTaken(overlapping.slot.id);
  // FR-770: the assessment (or a package's run) on the earliest chosen time after the lead.
  const [earliest] = runs.toSorted((one, other) =>
    one.first.startsAt === other.first.startsAt
      ? one.slot.id < other.slot.id
        ? -1
        : 1
      : one.first.startsAt < other.first.startsAt
        ? -1
        : 1,
  );
  if (earliest === undefined) throw new DomainError('NOT_FOUND');
  return {
    holdId,
    expiresAt,
    package: pkg,
    slot: earliest.slot,
    slots,
    firstSession: earliest.first,
    lastSession: earliest.sessions.at(-1) ?? earliest.first,
  };
}

/** The enrollment FR-PAYG-19 holds again: its id, its slot and its student. */
export interface EnrollmentToHold {
  readonly id: string;
  readonly slotId: string;
  readonly studentUserId: string;
  /**
   * 006:T039 (ADR 0028 D2): every current weekly time of the enrollment, held as one group; absent,
   * its `slot_id` alone.
   */
  readonly slotIds?: readonly string[];
}

export interface Rehold {
  readonly terms: Pick<HoldTerms, 'now' | 'ttlMinutes' | 'graceMinutes'>;
  readonly orders: OrderStandings;
  readonly store?: HoldRows;
  /** 005:T016: the pushes of the expired holds the re-hold releases. */
  readonly notices: PaymentOutcomeNotices;
}

/**
 * FR-PAYG-19's new hold for a paid enrollment whose hold was released (for T039): the expired holds
 * on its slot and its student's own released with FR-363's cancellations, then an active hold for
 * the enrollment on its slot, its expiry as a placement's. Expects the caller to hold both accounts
 * (one `lockRows(tx, 'users', …)` call) and the slot; takes the holds, then the enrollments, this
 * one among them, in one call (T005). The database's refusal of a second active hold on the slot or
 * for the student is thrown as it is, for the caller to name (`isUniqueViolation`, R-215).
 * 006:T039 (ADR 0028 D2): every weekly time named (`slotIds`) is held, one group: the expired holds
 * on any of them and the student's own released first, then the enrollment's `slot_id` the lead and
 * each other time a hold naming it, all linked to the enrollment; the caller holds every time.
 */
export async function reholdEnrollment(
  tx: Transaction,
  enrollment: EnrollmentToHold,
  dependencies: Rehold,
): Promise<string> {
  const store = dependencies.store ?? holdRows;
  const at = dependencies.terms.now;
  const others = (enrollment.slotIds ?? []).filter((slotId) => slotId !== enrollment.slotId);
  const slotIds = [enrollment.slotId, ...new Set(others)];
  const ids = await store.expiredHoldIdsOn(
    tx,
    { slotIds, studentUserId: enrollment.studentUserId },
    at,
  );
  await release(
    tx,
    ids,
    'expired',
    { at, orders: dependencies.orders, store, notices: dependencies.notices },
    [enrollment.id],
  );
  const terms = await store.enrollmentTerms(tx, enrollment.id);
  if (terms === null) throw new Error('rehold: the enrollment is not there to read');
  const held = {
    studentUserId: enrollment.studentUserId,
    packageId: terms.packageId,
    sessionCount: terms.sessionCount,
    enrollmentId: enrollment.id,
    expiresAt: expiryOf(dependencies.terms),
  };
  const leadId = await store.insertHold(tx, { ...held, slotId: enrollment.slotId });
  await Promise.all(
    slotIds.slice(1).map((slotId) => store.insertHold(tx, { ...held, slotId, groupId: leadId })),
  );
  return leadId;
}
