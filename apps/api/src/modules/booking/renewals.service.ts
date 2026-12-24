// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-754, FR-760; the conflict check's §2.4a; the
// owner's Q-r1 (a), additions 1 and 2, the amendment and «موافق عالكل» of 2026-12-01): a recitation
// package's renewal.
//
// THE RENEWAL (`openRenewal`). A new enrollment of the same student, teacher, package and weekly time,
// `confirmed` at its opening with no order, which holds the weekly time; its programme `offered` at
// once with `assessment_kind = 'none'` (no assessment, no session 1), the ended programme's count and
// length at the package's price for that length now (`packages/money`'s `programmeOfferAmounts`), its
// three texts copied, no month count (rule 92), the rates in force (FR-746), and `pay_by_at` = the
// opening + `renewal_pay_days` (5) whole days by `packages/time` (the amendment: from when it opens).
// Its quoted first session (PR #165 r1 Minor 1) is the first weekly occurrence at least
// `first_session_lead_hours` after the opening, the earliest the confirm step can start it
// (`programmeMonthStartOf`, T035: a payment's lead, with no session before). Its sessions are
// generated only once `programme.pay` is paid in full (the confirm step, as the rest in full); unpaid
// at `pay_by_at`, today's sweep lapses it (`offer_lapsed`), the time freed, nothing owed. It writes no
// order: R-HONEST-1's gate names it among the no-order confirm paths.
//
// THE MONTH'S END (006:T047, R4 lane B; SRS DEC-133; FR-754 as amended, FR-802; it replaces «the
// package's end, once completed» below). A renewal is due once the month's last regular session has
// ended at its scheduled end (`renewal-late-open.rules.ts`' `monthEndOf`), the enrollment `confirmed`
// or `completed`: a make-up, a moved or a postponed session stays with the old month and never delays
// it, so the old month and its renewal may run side by side. The step and the late turn-on read that
// instant under the same locks (`month_not_ended`), and neither opens past `renewal_late_open_days`
// after it (`late_open_passed`). The days to pay count from the opening itself, however late it comes
// (the owner's «(أ) للمهلة», 2026-12-15). Not renewed, or lapsed unpaid, the month gives its weekly
// time back whatever make-ups remain (`releasesDue`, `releaseEndedMonth`; `slot-release.service.ts`).
//
// AT THE END (`due`, `openAtEnd`; PR #165 r1 Major 1, the owner's «موافق» on the one-minute gap and
// «س٢ أ» on Follow-up 1, 2026-12-02; kernel.md's renewal-at-the-end row). The completion's transaction
// writes no renewal. The `advance-programmes` sweep reads the page of renewals due (`renewalsDue`: a
// recitation month ended within `renewal_late_open_days`, its switch on, not
// renewed since; B-FA lane r2: the switch is each enrollment's, `programmes.renewal_enabled`), then
// runs `openAtEnd` for each in a transaction of its own: `programme.setRenewal`'s locks
// (`renewal-locks.ts`), then, read again under them at the database's clock, its month ended
// (`month_not_ended`), the switch on (`switch_off`), no renewal since its end (`already_renewed`),
// Follow-up 1's parties and package (`partiesRefusal`), and the weekly time free of any other
// enrollment or live hold (`time_taken`: another student who booked it in the minute between the end
// and the step). A refusal writes nothing and returns its reason; the sweep logs it, once per row and
// reason where a later minute can clear it (the review session's decision 3 (b), 2026-12-02;
// `advance-programmes.ts`). An opening logs one `renewal_opened` line. The renewal's programme copies
// the switch.
//
// THE LATE TURN-ON (`lateOpenOf`, `openLate`; `programme.setRenewal` turned on for an enrollment
// whose month ended with it off, and `programme.get`'s `renewalLateOpen` beforehand, the owner's «موافق»
// of 2026-12-01). One rule for both (`renewal-late-open.rules.ts`): a recitation enrollment
// whose month ended, its switch off, not renewed or booked again since its end; within
// `renewal_late_open_days` of its end and with its weekly time free (no other enrollment awaiting
// payment or confirmed, no live hold) `can_open`; else `late_open_passed` or `time_taken`. The
// procedure decides it again under its locks (kernel.md's `programme.setRenewal` row) and opens the
// renewal (`openLate`); nothing of a refused outcome is stored.
//
// THE GUARD (addition 2). An open renewal (confirmed, `offered`, `none`, recitation, `pay_by_at` not
// passed) holds its weekly slot against a move or a deactivation (`renewal_open`, `openOnSlot`) and
// the switch of the enrollment it renews against a turn-off (`renewal_lock`, `lockedUntil`).
//
// THE NEXT MONTH'S TIMES (006:T042, B-MW lane e2; SRS DEC-124; FR-779 to FR-781; owner-decisions
// §C2 15 to 17, §C 25; kernel.md's T042 row). A renewal opens on the next month's times
// (`timesOf`): the ended enrollment's current weekly times (its `slot_id` alone with none) with its
// accepted next-month requests applied in the order accepted (`time-requests.rules.ts`), cut at
// `weekly_times_cap_recitation` keeping the first in week order from Saturday (a cut logged
// `times_cut_at_renewal` and written as one such `enrollment_events` row per cut time on the ended
// enrollment, §H 59 (3); a time not carried is freed once the renewal is paid, Q-e2-5 (a) in
// `slot-occupancy.repository.ts`); a time the student marked leaving (`leaves_at`, §H 59 (1)) is
// not carried, so his kept choice under a lowered cap wins the cut; its `slot_id` the ended one's
// when kept, else the first kept; its count exactly four a time (`nextSessionCountOf`, §H 54); its
// quoted first session the earliest of its times'; its times written as `enrollment_slots` rows
// when more than one (one is its `slot_id` alone, as before). Every kept
// time must be free (`time_taken`), read under the locks of all of them (`renewal-locks.ts`). A
// deactivated time still renews (§C 25: no `is_active` is read). 006:T047 (PR #175 r1 A1): free for
// the whole lesson. The teacher's week is read once as the renewal finds it (`anyTimeTaken`): another
// student's stretched lesson over a kept time, and anything in the minutes a longer lesson takes after
// it (`blockOf`), are `time_taken` too, or the paid month would generate no session. The ended enrollment's open time
// requests are closed `refused` at the opening, one `closed_at_renewal` line each.
import {
  type SessionLengthMinutes,
  sessionLengthMinutes,
  teacherSharePercent,
} from '@ijazah/contracts';
import { programmeMonthSessions, programmeOfferAmounts } from '@ijazah/money';
import {
  addDays,
  addWeeks,
  type DayOfWeek,
  firstOccurrenceAfter,
  type Occurrence,
} from '@ijazah/time';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import {
  assessmentTeacherSharePercent,
  positiveWhole,
  weeklyTimesCap,
} from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { priceForLength, readSlot, teacherPackageOf } from '../catalog/index.js';
import { readStanding } from '../identity/index.js';
import { makeupOriginsAmong, sessionsOfEnrollments, windowDaysOf } from '../sessions/index.js';
import type { ChatBlocks } from './chat-blocks.port.js';
import { type EnrollmentTime, enrollmentTimes } from './enrollment-slots.repository.js';
import { WEEKLY_TIMES_CAP_SETTING } from './holds.service.js';
import { FIRST_SESSION_LEAD_SETTING, firstSessionLeadHours } from './nearest-slot.service.js';
import { blockOf, lessonsFrom, type TeacherWeek, teacherWeekOf } from './offer-stretch.service.js';
import { gendersDiffer } from './pair-gender.js';
import type { ProgrammeNotices } from './programme-notices.js';
import { freezeRenewal, type ProgrammeQuotes } from './programme-quotes.service.js';
import { type ProgrammeRates, writeOfferTotal } from './programmes.repository.js';
import { lockedRenewalSource, type RenewalLockStore, renewalLockStore } from './renewal-locks.js';
import {
  monthEndOf,
  RENEWAL_LATE_OPEN_DAYS_SETTING,
  type RenewalLateOpen,
  renewalLateOpenOf,
  type RenewalPartiesRefusal,
} from './renewal-late-open.rules.js';
import {
  insertRenewal,
  type NewRenewal,
  type OpenRenewal,
  openRenewalOf,
  openRenewalOnSlot,
  notRenewedAmong,
  pairMonthsTo,
  recitationMonthsAfter,
  type RenewalsDuePage,
  type RenewalSource,
  renewalSourceOf,
  renewedAfter,
  slotTakenExcept,
} from './renewals.repository.js';
import {
  type OccupancyReads,
  SLOT_RELEASE_BUFFER_SETTING,
  slotReleaseBufferWeeks,
  standsAt,
} from './slot-occupancy.service.js';
import { type EndedMonthRelease, releaseEndedMonth } from './slot-release.service.js';
import {
  type AcceptedNextRow,
  acceptedNextChangesOf,
  closeTimeRequest,
} from './time-requests.repository.js';
import {
  capCutOf,
  nextMonthTimesOf,
  nextSessionCountOf,
  type NextTime,
} from './time-requests.rules.js';

/** §3.14 (2026-12-01): a renewal's days to pay (5), from its opening however late it opens. */
export const RENEWAL_PAY_DAYS_SETTING = 'renewal_pay_days';
const TEACHER_SHARE_SETTING = 'teacher_share_percent';
const ASSESSMENT_TEACHER_SHARE_SETTING = 'assessment_teacher_share_percent';

/** `programme.get`'s teacher fields of a recitation enrollment (B-FA lane r2). */
export interface RenewalSwitchView {
  readonly renewalEnabled: boolean;
  /** While its renewal is open: the window's end (`renewal_lock`). */
  readonly lockedUntil: Date | null;
  /** Ended with the switch off and not renewed since: the late turn-on's outcome now. */
  readonly lateOpen: RenewalLateOpen | null;
}

/** Why the renewal at the end was not opened (this file's head, AT THE END). */
export type RenewalAtEndRefusal =
  | 'month_not_ended'
  | 'switch_off'
  | 'already_renewed'
  | 'late_open_passed'
  | 'package_inactive'
  | 'payee_unverified'
  | 'party_suspended'
  | 'gender_mismatch'
  | 'time_taken';

/** 003:T145 (L6-10): why an ended month's renewal has not opened, as the panel reads it. */
export type RenewalNotOpened = Exclude<RenewalAtEndRefusal, 'month_not_ended' | 'already_renewed'>;

/** 006:T047: the statuses whose month may have ended: running with make-ups to come, or completed. */
const MONTH_MAY_END: ReadonlySet<RenewalSource['status']> = new Set(['confirmed', 'completed']);

/** 006:T047: whether the ended month gave its weekly time back: no renewal opens on it after that. */
const released = ({ slotReleasedAt }: RenewalSource): boolean =>
  slotReleasedAt !== undefined && slotReleasedAt !== null;

/** `openAtEnd`'s outcome: opened, or the refusal's reason. */
export type RenewalAtEndOutcome = 'renewal_opened' | RenewalAtEndRefusal;

export interface Renewals {
  /** The sweep's page of renewals due at a package's end (no lock), after `after`, at most `take`. */
  due(tx: Transaction, after: string | undefined, take: number): Promise<RenewalsDuePage>;
  /** The sweep's step: the renewal at the end of `endedEnrollmentId`, under its locks, or the refusal. */
  openAtEnd(tx: Transaction, endedEnrollmentId: string): Promise<RenewalAtEndOutcome>;
  /**
   * 006:T047 (14): the sweep's page of ended recitation months whose weekly time is not released
   * (no lock), after `after`, at most `take`; the step decides each.
   */
  releasesDue(tx: Transaction, after: string | undefined, take: number): Promise<RenewalsDuePage>;
  /** 006:T047 (14): the sweep's step: the ended month's weekly time given back, or why not yet. */
  releaseEndedMonth(tx: Transaction, enrollmentId: string): Promise<EndedMonthRelease>;
  /** The late turn-on's outcome for `source` at `at` (this file's head), or null for none. */
  lateOpenOf(tx: Transaction, source: RenewalSource, at: Date): Promise<RenewalLateOpen | null>;
  /** The late renewal of `source` opened at `at`, its enrollment id; the caller decided `can_open`. */
  openLate(tx: Transaction, source: RenewalSource, at: Date): Promise<string>;
  /** The window's end of `source`'s open renewal at `at`, or null (`renewal_lock`). */
  lockedUntil(tx: Transaction, source: RenewalSource, at: Date): Promise<Date | null>;
  /** `programme.get`'s teacher fields, read with no lock; null for no recitation programme. */
  switchOf(tx: Transaction, enrollmentId: string): Promise<RenewalSwitchView | null>;
  /**
   * 003:T145 (L6-10 (a)): why the ended month's renewal has not opened, worked out now with no lock
   * and stored nowhere; null before the month's end, once one opened, and while it may open.
   */
  notOpenedOf(tx: Transaction, enrollmentId: string): Promise<RenewalNotOpened | null>;
  /** The open renewal holding the slot now, or null (addition 2, `renewal_open`). */
  openOnSlot(tx: Transaction, slotId: string): Promise<OpenRenewal | null>;
}

/** The renewal's writer's and `openAtEnd`'s reads, locks and write, stood in by a spec. */
export interface RenewalStore extends RenewalLockStore {
  /** 006:T047: the month's end (`renewal-late-open.rules.ts`), or null. */
  monthEndOf(tx: Transaction, enrollmentId: string): Promise<Date | null>;
  renewedAfter(
    tx: Transaction,
    ended: Pick<RenewalSource, 'enrollmentId' | 'studentUserId'>,
    packageId: string,
    after: Date,
  ): Promise<boolean>;
  /** T047's follow-up (8): the ended month and the student's earlier ones on its package. */
  pairMonthsTo(tx: Transaction, source: RenewalSource): Promise<readonly string[]>;
  slotTakenExcept(
    tx: Transaction,
    slotId: string,
    exceptEnrollmentIds: readonly string[],
    at: Date,
  ): Promise<boolean>;
  /** 006:T047: the teacher's week, the uses of the enrollments named left out. */
  teacherWeekOf(
    tx: Transaction,
    teacherUserId: string,
    exceptEnrollmentIds: readonly string[],
    reads: OccupancyReads,
  ): Promise<TeacherWeek>;
  packageOf(
    tx: Transaction,
    teacherUserId: string,
    packageId: string,
  ): ReturnType<typeof teacherPackageOf>;
  slotOf(tx: Transaction, slotId: string): ReturnType<typeof readSlot>;
  standingOf(tx: Transaction, userId: string): ReturnType<typeof readStanding>;
  /** 003:T144: whether the pair's two declared genders differ. */
  gendersDiffer: typeof gendersDiffer;
  insertRenewal(tx: Transaction, renewal: NewRenewal): Promise<string>;
  /** 006:T060: its total's worth written again where its quote differs from the pounds view's. */
  writeOfferTotal: typeof writeOfferTotal;
  /** 006:T042: the ended enrollment's current weekly times. */
  currentTimes(tx: Transaction, enrollmentId: string): Promise<readonly EnrollmentTime[]>;
  /** 006:T042: its accepted next-month requests, in the order accepted. */
  acceptedNextChanges(tx: Transaction, enrollmentId: string): Promise<readonly AcceptedNextRow[]>;
  /** 006:T042: an open time request closed. */
  closeRequest: typeof closeTimeRequest;
}

/**
 * 006:T047: of `enrollmentIds`, each one's month's end (`monthEndOf`, the one rule), read through
 * sessions' entry in two statements, no lock; one with no regular session is absent.
 */
export async function monthEndsAmong(
  tx: Transaction,
  enrollmentIds: readonly string[],
): Promise<ReadonlyMap<string, Date>> {
  if (enrollmentIds.length === 0) return new Map();
  const sessions = await sessionsOfEnrollments(tx, enrollmentIds);
  const makeups = await makeupOriginsAmong(tx, enrollmentIds);
  return new Map(
    [...sessions].flatMap(([enrollmentId, rows]) => {
      const end = monthEndOf(
        rows.map(({ id, sequenceNumber, programmeMonth, endsAt }) => ({
          sequenceNumber,
          programmeMonth: programmeMonth ?? null,
          endsAt,
          isMakeup: makeups.has(id),
        })),
      );
      return end === null ? [] : [[enrollmentId, end] as const];
    }),
  );
}

/** Every read of `RenewalStore`; its one write is added where the writer is built. */
const renewalReads: Omit<RenewalStore, 'insertRenewal'> = {
  ...renewalLockStore,
  monthEndOf: async (tx, enrollmentId) =>
    (await monthEndsAmong(tx, [enrollmentId])).get(enrollmentId) ?? null,
  renewedAfter,
  pairMonthsTo,
  slotTakenExcept,
  teacherWeekOf: (tx, teacherUserId, exceptEnrollmentIds, reads) =>
    teacherWeekOf(tx, teacherUserId, exceptEnrollmentIds, reads),
  packageOf: teacherPackageOf,
  slotOf: readSlot,
  standingOf: readStanding,
  gendersDiffer,
  currentTimes: async (tx, enrollmentId) => (await enrollmentTimes(tx, enrollmentId)).current,
  acceptedNextChanges: acceptedNextChangesOf,
  closeRequest: closeTimeRequest,
  writeOfferTotal,
};

/** 006:T042: the renewal's times (this file's head): the kept and the cut. */
interface RenewalTimes {
  readonly kept: readonly NextTime[];
  readonly cut: readonly NextTime[];
  readonly cap: number;
  readonly slots: ReadonlyMap<string, RenewalSlot>;
}

type RenewalSlot = NonNullable<Awaited<ReturnType<typeof readSlot>>>;

export interface RenewalDependencies {
  readonly settings: SettingsReader;
  readonly log?: RenewalLog;
  /**
   * Payments' «unverified in live mode» (`createProgrammePayee`), the read `programme.pay`'s
   * `payee_unverified` makes; `openAtEnd` needs it (bound by the sweep, `advance-programmes.ts`).
   */
  readonly payee?: {
    unverifiedInLiveMode(tx: Transaction, teacherUserId: string): Promise<boolean>;
  };
  readonly store?: RenewalStore;
  /** 006:T060: pricing's quotes; none bound, a renewal is priced as before. */
  readonly quotes?: ProgrammeQuotes;
  /** 004:T099: the chat's blocks, carried to the renewed month; none bound, none carried. */
  readonly chatBlocks?: Pick<ChatBlocks, 'carry'>;
  /**
   * 005:T054 (SRS DEC-201): the notifications module's writer, on a transaction an after-commit list is
   * bound to; none bound, the student is not told.
   */
  readonly notices?: ProgrammeNotices | undefined;
}

/** The renewals' info lines: ids and a reason only. */
export interface RenewalLog {
  info(fields: Readonly<Record<string, unknown>>, message: string): void;
}

const SILENT: RenewalLog = { info: () => undefined };

/** The renewals over booking's rows and catalog's package and slot (this file's head). */
export function createRenewals({
  settings,
  log = SILENT,
  payee,
  store = { ...renewalReads, insertRenewal },
  quotes,
  chatBlocks,
  notices,
}: RenewalDependencies): Renewals {
  const ratesInForce = async (): Promise<ProgrammeRates> => {
    const [share, assessment] = await Promise.all([
      settings.read(TEACHER_SHARE_SETTING, teacherSharePercent),
      settings.read(ASSESSMENT_TEACHER_SHARE_SETTING, assessmentTeacherSharePercent),
    ]);
    return {
      teacherSharePercent: share,
      assessmentTeacherPercent: assessment,
      halfReleasePercent: null,
    };
  };

  /** 006:T042: the next month's times of `source` (this file's head, THE NEXT MONTH'S TIMES). */
  const timesOf = async (tx: Transaction, source: RenewalSource): Promise<RenewalTimes> => {
    const [current, accepted] = await Promise.all([
      store.currentTimes(tx, source.enrollmentId),
      store.acceptedNextChanges(tx, source.enrollmentId),
    ]);
    const ended: readonly Pick<EnrollmentTime, 'slotId' | 'position'>[] =
      current.length === 0 ? [{ slotId: source.slotId, position: 1 }] : current;
    // §H 59 (1): a time the student marked leaving is not carried (this file's head).
    const leaving = new Set(
      current.filter(({ leavesAt }) => leavesAt !== null).map(({ slotId }) => slotId),
    );
    const slotIds = [
      ...new Set([
        ...ended.map(({ slotId }) => slotId),
        ...accepted.map(({ proposedSlotId }) => proposedSlotId),
      ]),
    ];
    const slots = new Map<string, RenewalSlot>();
    // One query at a time on the one transaction: an enrollment's weekly times are few.
    for (const slotId of slotIds) {
      const slot = await store.slotOf(tx, slotId);
      // An enrollment's and a request's times are foreign keys to the slots (ERD).
      if (slot === null) throw new Error('renewal: a weekly time without its slot');
      slots.set(slotId, slot);
    }
    const asTime = (slotId: string) => {
      const { dayOfWeek, startTimeLocal } = slots.get(slotId) as RenewalSlot;
      return { slotId, dayOfWeek, startTimeLocal };
    };
    const times = nextMonthTimesOf(
      ended.map(({ slotId, position }) => ({ ...asTime(slotId), position })),
      accepted.map(({ kind, replacedSlotId, proposedSlotId }) => ({
        kind,
        replacedSlotId,
        proposed: asTime(proposedSlotId),
      })),
    ).filter(({ slotId }) => !leaving.has(slotId));
    // The cap is read only when it can cut: it is one time at least (`weeklyTimesCap`).
    const cap =
      times.length > 1
        ? await settings.read(WEEKLY_TIMES_CAP_SETTING.recitation, weeklyTimesCap)
        : times.length;
    return { ...capCutOf(times, cap), cap, slots };
  };

  const occupancyReads: OccupancyReads = {
    bufferWeeks: () => settings.read(SLOT_RELEASE_BUFFER_SETTING, slotReleaseBufferWeeks),
    windowDays: windowDaysOf(settings),
  };

  /**
   * 006:T042: whether another enrollment, hold or request takes a kept time at `at`; 006:T047 (PR
   * #175 r1 A1): or any minute of the renewal's lessons on it, from the first (this file's head). The
   * student's own earlier months on the package are no other's (T047's follow-up (8)).
   */
  const anyTimeTaken = async (
    tx: Transaction,
    source: RenewalSource,
    times: RenewalTimes,
    at: Date,
  ): Promise<boolean> => {
    // One query at a time on the one transaction.
    const months = await store.pairMonthsTo(tx, source);
    for (const { slotId } of times.kept) {
      if (await store.slotTakenExcept(tx, slotId, months, at)) return true;
    }
    const { teacherUserId, durationMinutes } = source;
    const week = await store.teacherWeekOf(tx, teacherUserId, months, occupancyReads);
    const leadHours = await settings.read(FIRST_SESSION_LEAD_SETTING, firstSessionLeadHours);
    const own = times.kept.map(({ slotId }) => times.slots.get(slotId) as RenewalSlot);
    return own.some((slot) => {
      const weeks = lessonsFrom(slot, durationMinutes, at, {
        leadHours,
        count: programmeMonthSessions(1),
      });
      const first = new Date((weeks[0] as Occurrence).startsAt);
      return (
        standsAt(week.occupancy.get(slot.id), first) ||
        (durationMinutes > slot.durationMinutes &&
          blockOf(week, { slot, durationMinutes, own, weeks, at: first }) !== null)
      );
    });
  };

  /** Writes the renewal of `source` opened at `at`; its enrollment id, or null when none is due. */
  const openRenewal = async (
    tx: Transaction,
    source: RenewalSource,
    at: Date,
    whenSwitchOn: boolean,
    times: RenewalTimes,
  ): Promise<string | null> => {
    if (source.track !== 'recitation') return null;
    if (whenSwitchOn && !source.renewalEnabled) return null;
    const pkg = await store.packageOf(tx, source.teacherUserId, source.packageId);
    if (pkg === null || !pkg.isProgramme || pkg.track !== 'recitation') return null;
    const length: SessionLengthMinutes = sessionLengthMinutes.parse(source.durationMinutes);
    const sessionCount = nextSessionCountOf(times.kept.length);
    const amounts = programmeOfferAmounts(priceForLength(pkg.prices, length), sessionCount);
    const [payDays, leadHours, rates] = await Promise.all([
      settings.read(RENEWAL_PAY_DAYS_SETTING, positiveWhole),
      settings.read(FIRST_SESSION_LEAD_SETTING, firstSessionLeadHours),
      ratesInForce(),
    ]);
    const payByAt = new Date(addDays(at, payDays));
    // PR #165 r1 Minor 1: the earliest start, the lead after the opening (T035's rule at payment);
    // 006:T042: the earliest of the kept times'.
    const firsts = times.kept.map(({ slotId }): Occurrence => {
      const slot = times.slots.get(slotId) as RenewalSlot;
      // `availability_slots.day_of_week` is 0 to 6 by its check (ERD §15 rule 37).
      return firstOccurrenceAfter(
        { ...slot, dayOfWeek: slot.dayOfWeek as DayOfWeek },
        at,
        leadHours,
      );
    });
    const first = firsts.reduce((earliest, one) =>
      Date.parse(one.startsAt) < Date.parse(earliest.startsAt) ? one : earliest,
    );
    const slotId = times.kept.some((time) => time.slotId === source.slotId)
      ? source.slotId
      : (times.kept[0]?.slotId ?? source.slotId);
    const enrollmentId = await store.insertRenewal(tx, {
      source,
      slotId,
      times: times.kept.map((time, index) => ({
        slotId: time.slotId,
        dayOfWeek: time.dayOfWeek,
        position: index + 1,
      })),
      sessionCount,
      total_piasters: amounts.total_piasters,
      cutSlotIds: times.cut.map((time) => time.slotId),
      openedAt: at,
      payByAt,
      quotedFirstSessionLocalDate: first.requestedLocalDate,
      rates,
      renewalEnabled: source.renewalEnabled,
    });
    // 004:T099 (decision 21): the chat's standing blocks, under both accounts' locks.
    const blocks = await chatBlocks?.carry(tx, { from: source.enrollmentId, to: enrollmentId });
    if (blocks !== undefined && blocks > 0) {
      log.info(
        {
          endedEnrollmentId: source.enrollmentId,
          enrollmentId,
          blocks,
          reason: 'chat_blocks_carried',
        },
        'A renewal kept the chat’s standing blocks',
      );
    }
    // 006:T060 (FR-808): frozen in the renewed quote's country, its worth in pounds the snapshot's.
    const worth_piasters = await freezeRenewal(tx, quotes, {
      renewedEnrollmentId: source.enrollmentId,
      enrollmentId,
      usdPrices: pkg.usdPrices,
      minutes: length,
      sessionCount,
      ratePercent: rates.teacherSharePercent,
      at,
    });
    if (worth_piasters !== null && worth_piasters !== amounts.total_piasters) {
      await store.writeOfferTotal(tx, enrollmentId, worth_piasters);
    }
    if (times.cut.length > 0) {
      log.info(
        {
          endedEnrollmentId: source.enrollmentId,
          enrollmentId,
          cutSlotIds: times.cut.map((time) => time.slotId),
          cap: times.cap,
          reason: 'times_cut_at_renewal',
        },
        'A renewal opened with fewer weekly times: the recitation cap',
      );
    }
    // §C2 16: the ended enrollment's open requests close as refused at the opening.
    for (const requestId of await store.openRequestIdsOf(tx, source.enrollmentId)) {
      if (
        !(await store.closeRequest(tx, requestId, {
          state: 'refused',
          cause: 'closed_at_renewal',
          at,
        }))
      ) {
        throw new Error('renewal: an open time request read under its lock did not close');
      }
      log.info(
        {
          endedEnrollmentId: source.enrollmentId,
          enrollmentId,
          requestId,
          reason: 'closed_at_renewal',
        },
        'A time request was closed at the renewal’s opening',
      );
    }
    // 005:T054 (SRS DEC-201): the student is told; their account is held by the opening's own locks.
    await notices?.record(tx, {
      userId: source.studentUserId,
      type: 'renewal_opened',
      payload: { enrollmentId },
    });
    return enrollmentId;
  };

  /**
   * Follow-up 1 (the owner's «س٢ أ», 2026-12-02), the one function the step at the end and the late
   * turn-on both take (his «موافق ب», 2026-12-02): the package and both parties, read under the
   * `users` locks each caller holds, which each of their writers takes first (the package's edit, the
   * payout verdict, a standing move, 003:T144: a gender's correction). `programme.get` reads it with
   * no lock. Null when they pass. 003:T145 (SRS DEC-156): a hidden package renews for its students, a
   * deleted one does not.
   */
  const partiesRefusal = async (
    tx: Transaction,
    source: RenewalSource,
  ): Promise<RenewalPartiesRefusal | null> => {
    const pkg = await store.packageOf(tx, source.teacherUserId, source.packageId);
    if (pkg === null) return 'package_inactive';
    if (payee === undefined) throw new Error('renewal: the renewals are bound without the payee');
    if (await payee.unverifiedInLiveMode(tx, source.teacherUserId)) return 'payee_unverified';
    // One query at a time on the one transaction.
    for (const userId of [source.studentUserId, source.teacherUserId]) {
      if ((await store.standingOf(tx, userId))?.accountStatus !== 'active') {
        return 'party_suspended';
      }
    }
    if (await store.gendersDiffer(tx, source)) return 'gender_mismatch';
    return null;
  };

  /**
   * 006:T047: the month's end of a recitation `source` once it has come at `at`, its enrollment
   * `confirmed` (its make-ups may still be to come) or `completed`; null before it, on the ijazah
   * track and on any other status.
   */
  const endedMonthOf = async (
    tx: Transaction,
    source: RenewalSource,
    at: Date,
  ): Promise<Date | null> => {
    if (source.track !== 'recitation' || !MONTH_MAY_END.has(source.status)) return null;
    const endedAt = await store.monthEndOf(tx, source.enrollmentId);
    return endedAt === null || endedAt.getTime() > at.getTime() ? null : endedAt;
  };

  /** `openAtEnd`'s re-reads under the locks at `at` (this file's head); null when it may open. */
  const refusalAtEnd = async (
    tx: Transaction,
    source: RenewalSource | null,
    at: Date,
    times: () => Promise<RenewalTimes>,
  ): Promise<RenewalAtEndRefusal | null> => {
    if (source === null) return 'month_not_ended';
    const endedAt = await endedMonthOf(tx, source, at);
    if (endedAt === null) return 'month_not_ended';
    if (!source.renewalEnabled) return 'switch_off';
    if (await store.renewedAfter(tx, source, source.packageId, endedAt)) return 'already_renewed';
    const lateDays = await settings.read(RENEWAL_LATE_OPEN_DAYS_SETTING, positiveWhole);
    // A time given back is past its days, whatever the setting says since (a lowered one raised).
    if (released(source) || at.getTime() > new Date(addDays(endedAt, lateDays)).getTime()) {
      return 'late_open_passed';
    }
    const parties = await partiesRefusal(tx, source);
    if (parties !== null) return parties;
    if (await anyTimeTaken(tx, source, await times(), at)) return 'time_taken';
    return null;
  };

  /** The late turn-on's one rule over `source`'s rows at `at` (this file's head). */
  const lateOpenOf = async (
    tx: Transaction,
    source: RenewalSource,
    at: Date,
  ): Promise<RenewalLateOpen | null> => {
    if (source.renewalEnabled) return null;
    const endedAt = await endedMonthOf(tx, source, at);
    if (endedAt === null) return null;
    if (await store.renewedAfter(tx, source, source.packageId, endedAt)) return null;
    return renewalLateOpenOf({
      endedAt,
      at,
      lateDays: await settings.read(RENEWAL_LATE_OPEN_DAYS_SETTING, positiveWhole),
      released: released(source),
      refusal: () => partiesRefusal(tx, source),
      timeTaken: async () => anyTimeTaken(tx, source, await timesOf(tx, source), at),
    });
  };

  return {
    due: async (tx, after, take) => {
      const at = await store.clock(tx);
      const lateDays = await settings.read(RENEWAL_LATE_OPEN_DAYS_SETTING, positiveWhole);
      const since = new Date(addDays(at, -lateDays));
      const { months, next } = await recitationMonthsAfter(
        tx,
        { closedSince: since, renewalEnabled: true },
        after,
        take,
      );
      const ends = await monthEndsAmong(
        tx,
        months.map(({ enrollmentId }) => enrollmentId),
      );
      const ended = months.flatMap((month) => {
        const endedAt = ends.get(month.enrollmentId);
        return endedAt === undefined || endedAt > at || endedAt < since
          ? []
          : [{ ...month, endedAt }];
      });
      return { due: await notRenewedAmong(tx, ended), next };
    },

    openAtEnd: async (tx, endedEnrollmentId) => {
      const seen = await store.sourceOf(tx, endedEnrollmentId);
      const source = seen === null ? null : await lockedRenewalSource(tx, seen, store);
      const at = await store.clock(tx);
      let times: RenewalTimes | undefined;
      const timesOnce = async (of: RenewalSource): Promise<RenewalTimes> =>
        (times ??= await timesOf(tx, of));
      const refusal = await refusalAtEnd(tx, source, at, async () =>
        timesOnce(source as RenewalSource),
      );
      // The refusal's line is the sweep's, once per row and reason (decision 3 (b), this file's head).
      if (refusal !== null || source === null) return refusal ?? 'month_not_ended';
      const enrollmentId = await openRenewal(tx, source, at, true, await timesOnce(source));
      // A recitation programme's package stays a programme one (R-503: never edited back).
      if (enrollmentId === null)
        throw new Error('renewal: an ended programme with no programme package');
      log.info(
        { endedEnrollmentId, enrollmentId, packageId: source.packageId, reason: 'renewal_opened' },
        'A recitation renewal was opened at the package’s end',
      );
      return 'renewal_opened';
    },

    releasesDue: async (tx, after, take) => {
      const at = await store.clock(tx);
      const [lateDays, bufferWeeks] = [
        await settings.read(RENEWAL_LATE_OPEN_DAYS_SETTING, positiveWhole),
        await settings.read(SLOT_RELEASE_BUFFER_SETTING, slotReleaseBufferWeeks),
      ];
      // A completed month is asked about for longer than its release may take to fall due: the days
      // a renewal may open, then FR-BOOK-10's week and its buffer, the two counted one after the other.
      const since = new Date(addWeeks(new Date(addDays(at, -lateDays)), -(bufferWeeks + 1)));
      const { months, next } = await recitationMonthsAfter(
        tx,
        { closedSince: since, unreleased: true },
        after,
        take,
      );
      const ids = months.map(({ enrollmentId }) => enrollmentId);
      const ends = await monthEndsAmong(tx, ids);
      return { due: ids.filter((id) => (ends.get(id) ?? at) < at), next };
    },

    releaseEndedMonth: (tx, enrollmentId) => releaseEndedMonth(tx, enrollmentId, { settings, log }),

    lateOpenOf,

    openLate: async (tx, source, at) => {
      const enrollmentId = await openRenewal(
        tx,
        { ...source, renewalEnabled: true },
        at,
        false,
        await timesOf(tx, source),
      );
      // A recitation programme's package stays a programme one (R-503: never edited back).
      if (enrollmentId === null)
        throw new Error('renewal: a late renewal with no programme package');
      return enrollmentId;
    },

    lockedUntil: async (tx, source, at) => (await openRenewalOf(tx, source, at))?.payByAt ?? null,

    switchOf: async (tx, enrollmentId) => {
      const source = await renewalSourceOf(tx, enrollmentId);
      if (source === null || source.track !== 'recitation') return null;
      const at = await clockTimestamp(tx);
      const [lockedUntil, lateOpen] = await Promise.all([
        openRenewalOf(tx, source, at),
        lateOpenOf(tx, source, at),
      ]);
      return {
        renewalEnabled: source.renewalEnabled,
        lockedUntil: lockedUntil?.payByAt ?? null,
        lateOpen,
      };
    },

    notOpenedOf: async (tx, enrollmentId) => {
      const source = await store.sourceOf(tx, enrollmentId);
      const at = await store.clock(tx);
      const refusal = await refusalAtEnd(tx, source, at, async () =>
        timesOf(tx, source as RenewalSource),
      );
      if (source === null || refusal === 'month_not_ended' || refusal === 'already_renewed') {
        return null;
      }
      // Its days over, what stands between the two parties says more than the days do.
      if (refusal === 'late_open_passed') return (await partiesRefusal(tx, source)) ?? refusal;
      return refusal;
    },

    openOnSlot: async (tx, slotId) => openRenewalOnSlot(tx, slotId, await clockTimestamp(tx)),
  };
}
