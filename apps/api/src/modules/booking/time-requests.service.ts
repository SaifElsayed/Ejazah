// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-123, DEC-125; FR-774 to FR-777, FR-782 to
// FR-786, FR-790; ADR 0028 D3, D4, D6; owner-decisions §C1 9 to 14, §C3 20 to 24, §D 27): the
// mid-subscription swap and the rules of every time request, `programme.timeRequests.*` on the user
// surface and `enrollments.cancelTimeRequest` / `.returnTimeRequest` on the administrator's, and the
// sweep `expire-time-requests` runs.
//
// WHO. A request names its enrollment, or itself, never a party (R-GENDER-4): the caller is one of
// the enrollment's two parties or the answer is `NOT_FOUND`, as an unknown id (R-GENDER-2). The
// sender edits or withdraws (`time_request_other` for the other party); the other party accepts or
// refuses (`time_request_own` for the sender).
//
// THE SUBSCRIPTION. A confirmed enrollment whose programme is `active` or `paused`
// (`not_in_subscription`). A swap only: no add, no removal (§C1 9); the next month's kinds are
// T042's, which reuse this file's checks (`#proposalChecked`, `#lockedRequest`) with their own kind.
//
// THE PROPOSAL (FR-786; §C1 10; §D 27). Under the locks: the switch `time_change_swap_enabled` on to
// send (`feature_off`; an open request runs to its end); one open request per enrollment
// (`time_request_open`, rule 97, the enrollment's lock serialising two sends); the sender's count
// (`time_request_wait`, `details.nextAllowedAt`); the replaced time one of the enrollment's current
// ones (`time_not_held`); the proposed one of the teacher's own active regular times, never a current
// one (`swap_time_not_offered`), in the enrollment's zone (`weekly_times_mixed_zones`), on no day of
// another current time, the replaced one's counting as free (`weekly_times_same_day`), used by no
// hold, enrollment or other open request (`SLOT_TAKEN` with its id, booking's occupancy); and every
// session the swap would move free of the student's and the teacher's other sessions and reserved
// times at its new time, by the booking's own overlap check (`session-overlap.service.ts`'
// `overlapsAny`; the reviewer's addition of 2026-12-03), `SLOT_TAKEN` with the proposed slot's id.
// Each refusal writes nothing and logs one line of ids and its reason.
// THE STUDENT'S OTHER PROGRAMMES (the owner's answer 9, 2026-12-15; FR-BOOK-5; U-1). That check reads
// the weekly times of his other active programmes too, at their lessons' length, in weeks not
// generated yet (the offer's own read, `offerBusyTimesOf`): a time accepted over one would leave a
// paid month of either with no session. The request's own enrollment is left out, its given-up time
// with it. A swap that moves no session is checked on its new time's next occurrence. Two acceptances
// at once in two programmes of one student meet on his `users` row, the first lock below.
// 006:T048 (R4; SRS DEC-139; the owner's answers of 2026-12-15): a proposed time shorter than the
// enrollment's sessions, in a swap or a next-month change, stretches over the minutes after it when
// the teacher's week leaves them free (`offer-stretch.service.ts`), at the proposal and again at the
// acceptance; otherwise `time_cannot_stretch` with its id. From the proposal the open request holds
// them too (booking's occupancy). While `offer_stretch_enabled` is off no such time is listed or
// taken in a new or edited proposal (`swap_time_not_offered`); a request open before may still be
// accepted, and a return is to a time the enrollment already has, so the switch does not stop it.
//
// THE WINDOW (DEC-125). `answer_due_at` is the send plus `time_request_answer_hours`; while a
// `teacher_suspended` or `student_suspended` case is open on the enrollment the window is paused
// (`paused_at`, no due instant) and the sweep restarts it in full on the restore. An answer while
// paused is `time_request_paused`; after the window, `time_request_expired` (the sweep closes it).
// The sender edits within `time_request_grace_minutes` (`time_request_grace_passed` after) and
// withdraws at any time, uncounted within the grace minutes and counted after. One nobody answered in
// its window is not counted either (003:T155, SRS DEC-191).
//
// THE ACCEPT (DEC-123; FR-775, FR-776; §C1 12 to 14). Under the locks, the proposal checked again;
// the plan (`time-requests.rules.ts`) from the enrollment's sessions read again under the moved
// sessions' locks, the swap applying from the accept plus `time_swap_start_hours`; the overlap
// check on the moves; the moves written (sessions' `moveSwapSessions`, an overlap the database still
// refuses answered `SLOT_TAKEN`); the old weekly time replaced and held until the last session still
// on it ends, the new one written current at its position; `enrollments.slot_id` moved when it was
// the replaced time (Q-d1 (a)); the request `accepted`. A session the hard guard keeps
// (`outside_month`) is logged at warn for the administrator. No amount moves, the count never changes.
//
// THE LOCKS (kernel.md's T041 rows). Read once with no lock for the parties; then both `users` rows
// in one call, the proposed `availability_slots` row, the `programmes` row, the `enrollments` row,
// the `enrollment_time_requests` row (when one is named) and, on the accept, the moved `sessions` in
// one call in id order; everything is read again under them and the instant is the database's.
//
// KEYED. Every mutation runs through the kernel's idempotency (`programme.timeRequests.*`, and the
// administrator's on the call's transaction with `runOn`); `enrollment` goes to both parties after
// the commit, added inside the keyed effect so a replay sends none. Logs carry ids and a reason only.
import type {
  TimeRequestActionInput,
  TimeRequestEditInput,
  TimeRequestGetInput,
  TimeRequestGetOutput,
  TimeRequestNextMonthInput,
  TimeRequestNextLeavingInput,
  TimeRequestNextMonthOutput,
  TimeRequestNextOptionsInput,
  TimeRequestOptionsInput,
  TimeRequestOptionsOutput,
  TimeRequestOutput,
  TimeRequestSendInput,
  TimeRequestSendNextInput,
  TimeRequestTime,
  TimeRequestView,
} from '@ijazah/contracts';
import {
  type SessionLengthMinutes,
  sessionLengthMinutes,
  teacherSharePercent,
} from '@ijazah/contracts';
import type {
  EnrollmentsCancelTimeRequestInput,
  EnrollmentsReturnTimeRequestInput,
  EnrollmentsTimeRequestActionOutput,
} from '@ijazah/contracts/admin';
import { perSession, programmeOfferAmounts } from '@ijazah/money';
import {
  addHours,
  addMinutes,
  dayOfWeekOfDate,
  type DayOfWeek,
  firstOccurrenceAfter,
  type LocalDate,
  localDateIn,
  type Occurrence,
  type RecurringSlot,
  resolveOccurrences,
  type TimeZoneId,
} from '@ijazah/time';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import { isExclusionViolation } from '../../platform/db/db-errors.js';
import { type LockedTable, lockRows } from '../../platform/db/row-lock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { DomainError, type FieldIssue } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { type LivePublisher, onList } from '../../platform/live/live-publisher.js';
import {
  nextMonthSectionDays,
  programmeEnabled,
  timeRequestCount,
  timeRequestGraceMinutes,
  timeRequestWaitDays,
  timeWindowHours,
  weeklyTimesCap,
} from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  priceForLength,
  type ProgrammeUsdPriceRow,
  type SlotRow,
  teacherPackageOf,
  teacherSlotsOf,
} from '../catalog/index.js';
import { openCaseOf, openComplaintOf } from '../moderation/index.js';
import { type CountryClaim, worthOf } from '../pricing/index.js';
import {
  lockSwapSessions,
  moveSwapSessions,
  pendingCancellationsAmong,
  type SessionTime,
  type SwapSession,
  type SwapSessionMove,
  swapSessionsOf,
  windowDaysOf,
} from '../sessions/index.js';
import {
  type EnrollmentTime,
  enrollmentTimes,
  insertEnrollmentTimes,
  markLeavingTimes,
  type NewEnrollmentTime,
} from './enrollment-slots.repository.js';
import { MULTIPLE_WEEKLY_TIMES_SETTING, WEEKLY_TIMES_CAP_SETTING } from './holds.service.js';
import { FIRST_SESSION_LEAD_SETTING, firstSessionLeadHours } from './nearest-slot.service.js';
import {
  blockOf,
  type StretchAsk,
  stretchOn,
  type TeacherWeek,
  teacherWeekOf,
} from './offer-stretch.service.js';
import type { ProgrammeNotices } from './programme-notices.js';
import { moveFirstTime, offerSessionCountOf } from './programmes.repository.js';
import {
  nextMonthOf,
  type NextMonthSide,
  type ProgrammeQuotes,
} from './programme-quotes.service.js';
import { offerBusyTimesOf, type ProgrammeOfferStore } from './programmes.service.js';
import { type RenewalSource, renewalSourceOf } from './renewals.repository.js';
import { overlapsAny, windowOfRuns } from './session-overlap.service.js';
import {
  isFreeOn,
  occupancyOf,
  type OccupancyReads,
  SLOT_RELEASE_BUFFER_SETTING,
  slotReleaseBufferWeeks,
} from './slot-occupancy.service.js';
import {
  type AdminTimeRequestsRead,
  createAdminTimeRequestsRead,
} from './time-requests-admin.read.js';
import {
  acceptedNextChangesOf,
  type AcceptedNextRow,
  type AcceptedSwapRow,
  acceptedSwapsOf,
  closeTimeRequest,
  countedRequestTimes,
  editProposedTime,
  insertTimeRequest,
  openTimeRequestOf,
  type OpenRequestRef,
  openTimeRequestsAfter,
  pauseTimeRequest,
  type RequestEnrollment,
  replaceEnrollmentTime,
  requestEnrollmentOf,
  restartTimeRequest,
  returnTimeRequest,
  type TimeRequestClose,
  type TimeRequestRow,
  type TimeRequestSender,
  timeRequestOf,
  type TimeRequestUndoCause,
  undoNextChange,
  undoneNextChangesOf,
} from './time-requests.repository.js';
import {
  type AcceptedSwap,
  capCutOf,
  monthAnchorsOf,
  nextAllowedAt,
  type NextMonthWindow,
  nextMonthStateOf,
  nextMonthTimesOf,
  nextMonthWindowOf,
  nextSessionCountOf,
  requestsLeftOf,
  type NextTime,
  type PlannedSession,
  SESSIONS_PER_TIME_A_MONTH,
  type SwapPlan,
  swapPlan,
  type TimeKey,
} from './time-requests.rules.js';

/** The settings the requests read (SRS §3.14, 006:T037). */
export const TIME_REQUEST_SETTINGS = {
  swapEnabled: 'time_change_swap_enabled',
  answerHours: 'time_request_answer_hours',
  swapStartHours: 'time_swap_start_hours',
  count: 'time_request_count',
  waitDays: 'time_request_wait_days',
  graceMinutes: 'time_request_grace_minutes',
} as const;

/** Finding 3 (a1): the cause of the student's undo of an accepted next-month change (rule 105). */
const UNDO_CAUSE = 'removed_by_student' satisfies TimeRequestUndoCause;

/** §H 67 (lane h): the cause of a swap undone by the teacher's accept of the student's return. */
const RETURN_CAUSE = 'returned_by_request' satisfies TimeRequestUndoCause;

/** The two suspensions that pause a request's window (DEC-125). */
const SUSPENSIONS = ['teacher_suspended', 'student_suspended'] as const;

/** A programme's states in which its enrollment is a subscription (§C1 9). */
const SUBSCRIBED_STATES: ReadonlySet<string> = new Set(['active', 'paused']);

/** Every refusal's cause (the contract's `timeRequestRefusal`, `timeRequestAdminRefusal`). */
type Refusal =
  | 'open_matter'
  | 'not_in_subscription'
  | 'feature_off'
  | 'time_request_open'
  | 'time_request_wait'
  | 'time_not_held'
  | 'swap_time_not_offered'
  | 'weekly_times_same_day'
  | 'weekly_times_mixed_zones'
  | 'time_request_not_open'
  | 'time_request_own'
  | 'time_request_other'
  | 'time_request_grace_passed'
  | 'time_request_paused'
  | 'time_request_expired'
  | 'time_request_returned'
  | 'time_request_not_counted'
  | 'next_month_not_open'
  | 'next_month_cutoff_passed'
  | 'weekly_times_above_cap'
  | 'next_leaving_student_only'
  | 'next_times_none_kept'
  | 'next_return_not_returnable'
  | 'next_return_student_only'
  | 'time_cannot_stretch';

/** What the requests read and write, over the owners' entries (catalog, sessions, moderation). */
export interface TimeRequestStore {
  enrollmentOf(tx: Transaction, enrollmentId: string): Promise<RequestEnrollment | null>;
  requestOf(tx: Transaction, requestId: string): Promise<TimeRequestRow | null>;
  openRequestOf(tx: Transaction, enrollmentId: string): Promise<TimeRequestRow | null>;
  countedTimes(
    tx: Transaction,
    enrollmentId: string,
    sentBy: TimeRequestSender,
  ): Promise<readonly Date[]>;
  acceptedSwaps(tx: Transaction, enrollmentId: string): Promise<readonly AcceptedSwapRow[]>;
  /** The enrollment's current weekly times (booking's `enrollment_slots` reader). */
  currentTimes(tx: Transaction, enrollmentId: string): Promise<readonly EnrollmentTime[]>;
  /** 006:T043/T044 (lane h, Q-f1): its replaced times still held at the database's clock. */
  heldTimes(tx: Transaction, enrollmentId: string): Promise<readonly EnrollmentTime[]>;
  insertTimes(
    tx: Transaction,
    enrollmentId: string,
    times: readonly NewEnrollmentTime[],
  ): Promise<void>;
  /** 006:T042 (§H 59 (1)): the current times leaving at `at`, the others taken back. */
  markLeaving: typeof markLeavingTimes;
  /** Every slot of the teacher, active or not (catalog's entry). */
  teacherSlots(tx: Transaction, teacherUserId: string): Promise<readonly SlotRow[]>;
  /** Whether another hold, enrollment or open request uses the slot now (booking's occupancy). */
  slotTaken(
    tx: Transaction,
    slotId: string,
    exceptEnrollmentId: string,
    reads: OccupancyReads & { readonly now: Date },
  ): Promise<boolean>;
  /** 006:T048: the teacher's week, the enrollment's own uses left out (`offer-stretch.service.ts`). */
  teacherWeekOf(
    tx: Transaction,
    teacherUserId: string,
    enrollmentId: string,
    reads: OccupancyReads,
  ): Promise<TeacherWeek>;
  /**
   * The parties' sessions and reserved times in a window, with the student's other programmes' weekly
   * times, the request's own enrollment left out (the offer's read).
   */
  busyBetween: ProgrammeOfferStore['busyTimesOf'];
  sessionsOf(tx: Transaction, enrollmentId: string): Promise<readonly SwapSession[]>;
  pendingCancellations(
    tx: Transaction,
    sessionIds: readonly string[],
    at: Date,
  ): Promise<ReadonlySet<string>>;
  openComplaint(tx: Transaction, enrollmentId: string): Promise<string | null>;
  /** Whether a `teacher_suspended` or `student_suspended` case is open on the enrollment. */
  suspended(tx: Transaction, enrollmentId: string): Promise<boolean>;
  lockRows(tx: Transaction, table: LockedTable, ids: readonly string[]): Promise<void>;
  lockSessions(tx: Transaction, sessionIds: readonly string[]): Promise<void>;
  moveSessions(tx: Transaction, moves: readonly SwapSessionMove[]): Promise<number>;
  insertRequest: typeof insertTimeRequest;
  editProposed: typeof editProposedTime;
  closeRequest: typeof closeTimeRequest;
  pause: typeof pauseTimeRequest;
  restart: typeof restartTimeRequest;
  returnRequest: typeof returnTimeRequest;
  replaceTime: typeof replaceEnrollmentTime;
  moveFirstTime: typeof moveFirstTime;
  openRequestsAfter: typeof openTimeRequestsAfter;
  /** 006:T042: the enrollment as its renewal reads it (track, switch, package, count, length). */
  renewalSource(tx: Transaction, enrollmentId: string): Promise<RenewalSource | null>;
  /** 006:T042: the accepted next-month requests, in the order accepted. */
  acceptedNextChanges(tx: Transaction, enrollmentId: string): Promise<readonly AcceptedNextRow[]>;
  /** 006:T042: the package's prices now (catalog's entry). */
  packageOf: typeof teacherPackageOf;
  /** Finding 3 (a1): an accepted next-month change undone, guarded (rule 105). */
  undoNextChange: typeof undoNextChange;
  /** Finding 3 (a1): the undone next-month changes, oldest first. */
  undoneNextChanges: typeof undoneNextChangesOf;
}

/** Booking's occupancy of one slot, its own enrollment's use left out (`slotInUse`'s rule). */
async function slotTakenExcept(
  tx: Transaction,
  slotId: string,
  exceptEnrollmentId: string,
  reads: OccupancyReads & { readonly now: Date },
): Promise<boolean> {
  const occupancy = (await occupancyOf(tx, [slotId], reads, exceptEnrollmentId)).get(slotId);
  if (occupancy === undefined) return false;
  if (occupancy.kind === 'taken') return true;
  return !isFreeOn(occupancy, localDateIn(reads.now, occupancy.timezone));
}

export const timeRequestStore: TimeRequestStore = {
  enrollmentOf: requestEnrollmentOf,
  requestOf: timeRequestOf,
  openRequestOf: openTimeRequestOf,
  countedTimes: countedRequestTimes,
  acceptedSwaps: acceptedSwapsOf,
  currentTimes: async (tx, enrollmentId) => (await enrollmentTimes(tx, enrollmentId)).current,
  heldTimes: async (tx, enrollmentId) => (await enrollmentTimes(tx, enrollmentId)).held,
  insertTimes: insertEnrollmentTimes,
  markLeaving: markLeavingTimes,
  teacherSlots: teacherSlotsOf,
  slotTaken: slotTakenExcept,
  teacherWeekOf: (tx, teacherUserId, enrollmentId, reads) =>
    teacherWeekOf(tx, teacherUserId, enrollmentId, reads),
  busyBetween: offerBusyTimesOf,
  sessionsOf: swapSessionsOf,
  pendingCancellations: pendingCancellationsAmong,
  openComplaint: openComplaintOf,
  suspended: async (tx, enrollmentId) => {
    const open = await Promise.all(
      SUSPENSIONS.map((reason) => openCaseOf(tx, enrollmentId, reason)),
    );
    return open.some((id) => id !== null);
  },
  lockRows,
  lockSessions: lockSwapSessions,
  moveSessions: moveSwapSessions,
  insertRequest: insertTimeRequest,
  editProposed: editProposedTime,
  closeRequest: closeTimeRequest,
  pause: pauseTimeRequest,
  restart: restartTimeRequest,
  returnRequest: returnTimeRequest,
  replaceTime: replaceEnrollmentTime,
  moveFirstTime,
  openRequestsAfter: openTimeRequestsAfter,
  renewalSource: renewalSourceOf,
  acceptedNextChanges: acceptedNextChangesOf,
  packageOf: teacherPackageOf,
  undoNextChange,
  undoneNextChanges: undoneNextChangesOf,
};

/** The lines the requests write: ids and a reason. */
export interface TimeRequestLog {
  info(fields: Readonly<Record<string, unknown>>, message: string): void;
  /** The hard guard's line for the administrator; at info where a caller binds no warn. */
  warn?(fields: Readonly<Record<string, unknown>>, message: string): void;
}

/** What the requests are built over; `main.ts` and `worker.ts` bind them. */
export interface TimeRequestDependencies {
  /** The user surface's `run`, the administrator's `runOn` (the factories below require each). */
  readonly idempotency: Partial<Pick<IdempotencyService<Transaction>, 'run' | 'runOn'>>;
  readonly transactions: Transactions;
  readonly settings: SettingsReader;
  readonly log: TimeRequestLog;
  /** The database's clock on the transaction (`clock_timestamp()`). */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  readonly store?: TimeRequestStore;
  /** 006:T060: pricing's quotes; none bound, the next month is shown in pounds as before. */
  readonly quotes?: ProgrammeQuotes;
  /** 005:T054 (SRS DEC-201): the notifications module's writer; none bound, nobody is told. */
  readonly notices?: ProgrammeNotices;
}

type Live = Pick<LivePublisher, 'afterCommit'>;

/** SRS §3.14 (DEC-80): the teacher's share, payments' key (booking imports nothing of payments). */
const TEACHER_SHARE_SETTING = 'teacher_share_percent';

/** 006:T060: who reads the next month, and the country their request claims. */
interface SectionReader {
  readonly userId: string;
  readonly claim: CountryClaim | null;
}

/** `programme.timeRequests.*` on the user surface. */
export interface TimeRequestServices {
  send(userId: string, input: TimeRequestSendInput, live: Live): Promise<TimeRequestOutput>;
  edit(userId: string, input: TimeRequestEditInput, live: Live): Promise<TimeRequestOutput>;
  withdraw(userId: string, input: TimeRequestActionInput, live: Live): Promise<TimeRequestOutput>;
  accept(userId: string, input: TimeRequestActionInput, live: Live): Promise<TimeRequestOutput>;
  refuse(userId: string, input: TimeRequestActionInput, live: Live): Promise<TimeRequestOutput>;
  get(userId: string, input: TimeRequestGetInput): Promise<TimeRequestGetOutput>;
  options(userId: string, input: TimeRequestOptionsInput): Promise<TimeRequestOptionsOutput>;
  /** 006:T042: a next-month add or swap request. */
  sendNext(userId: string, input: TimeRequestSendNextInput, live: Live): Promise<TimeRequestOutput>;
  /** 006:T042: the times a next-month add or swap may propose. */
  nextOptions(
    userId: string,
    input: TimeRequestNextOptionsInput,
  ): Promise<TimeRequestOptionsOutput>;
  /** 006:T042: the «الشهر القادم» section. */
  /** 006:T060 (FR-805): with the country the request claims, for the student's own amounts. */
  nextMonth(
    userId: string,
    input: TimeRequestNextMonthInput,
    countryClaim?: CountryClaim | null,
  ): Promise<TimeRequestNextMonthOutput>;
  /** 006:T042 (§C2 16, §H 59 (1)): the student's next-month removal, no request. */
  nextLeaving(
    userId: string,
    input: TimeRequestNextLeavingInput,
    countryClaim?: CountryClaim | null,
  ): Promise<TimeRequestNextMonthOutput>;
}

/** The administrator's actions, keyed on the call's transaction (`runOn`). */
export interface TimeRequestAdmin {
  cancelTimeRequest(
    tx: Transaction,
    adminId: string,
    input: EnrollmentsCancelTimeRequestInput,
    live: Live,
  ): Promise<{ readonly answer: EnrollmentsTimeRequestActionOutput; readonly replayed: boolean }>;
  returnTimeRequest(
    tx: Transaction,
    adminId: string,
    input: EnrollmentsReturnTimeRequestInput,
    live: Live,
  ): Promise<{ readonly answer: EnrollmentsTimeRequestActionOutput; readonly replayed: boolean }>;
  /** 006:T045 (B-MW lane g; FR-785): the enrollment's times and every request (`time-requests-admin.read.ts`). */
  timeRequests: AdminTimeRequestsRead['timeRequests'];
}

/** What one sweep step did to an open request. */
export type SweepAction =
  | 'none'
  | 'paused'
  | 'restarted'
  | 'expired'
  | 'closed_enrollment_ended'
  | 'closed_time_inactive'
  | 'closed_renewal_off';

/** The sweep: every open request stepped once, each in its own transaction. */
export interface TimeRequestSweep {
  /** Every open request stepped, read in pages of `pageSize` (the job's). */
  sweep(pageSize: number): Promise<Readonly<Record<SweepAction, number>>>;
  step(requestId: string): Promise<SweepAction>;
}

/** The settings one call reads, before its transaction. */
interface RequestTerms {
  readonly answerHours: number;
  readonly swapStartHours: number;
  readonly count: number;
  readonly waitDays: number;
  readonly graceMinutes: number;
}

/** The ids a line carries. */
interface Ids {
  readonly userId?: string;
  readonly adminId?: string;
  readonly enrollmentId?: string;
  readonly requestId?: string;
  /** 006:T048: the time a refusal names. */
  readonly slotId?: string;
}

/** A proposal, read and checked under the locks. */
interface CheckedProposal {
  readonly replaced: EnrollmentTime;
  readonly replacedSlot: SlotRow;
  readonly proposed: SlotRow;
  readonly slots: ReadonlyMap<string, SlotRow>;
  readonly plan: SwapPlan;
}

/** The settings the next month reads beside the request's (SRS §3.14, 006:T042). */
export const NEXT_MONTH_SETTINGS = {
  addEnabled: 'time_change_add_enabled',
  removeEnabled: 'time_change_remove_enabled',
  sectionDays: 'next_month_section_days',
  cutoffHours: 'next_month_cutoff_hours',
} as const;

type NextKind = 'next_add' | 'next_swap';

/** §H 67: what the return's two steps carry from their procedure. */
interface ReturnContext {
  readonly terms: RequestTerms;
  readonly ids: Ids;
  readonly live: Live;
}

/** The settings a next-month call reads. */
interface NextTerms {
  readonly sectionDays: number;
  readonly cutoffHours: number;
  /** `weekly_times_cap_recitation`: the next month's times at most (FR-781). */
  readonly cap: number;
  /** `first_session_lead_hours`: the renewal's first session at least this after the month ends. */
  readonly leadHours: number;
}

/** The section of an enrollment: its renewal's source and the next month's window. */
interface NextSection {
  readonly source: RenewalSource;
  readonly window: NextMonthWindow;
}

/** A slot's use in the next month (`#nextUses`). */
type NextUse = 'free' | 'slot_taken' | 'sessions_overlap' | 'cannot_stretch';

/** Whether `source` renews by the month: a recitation programme with its renewal switch on. */
function renewsMonthly(source: RenewalSource | null): source is RenewalSource {
  return source !== null && source.track === 'recitation' && source.renewalEnabled;
}

const SECONDS = ':00';

/** A slot as the contract shows a weekly time (`HH:MM`). */
function timeOf(slot: SlotRow): TimeRequestTime {
  return {
    slotId: slot.id,
    dayOfWeek: slot.dayOfWeek as TimeRequestTime['dayOfWeek'],
    startTimeLocal: slot.startTimeLocal.endsWith(SECONDS)
      ? slot.startTimeLocal.slice(0, -SECONDS.length)
      : slot.startTimeLocal,
  };
}

/**
 * Round 3 (Q-h3 (b)): the start of the first session, not a make-up (a swap never moves one), at
 * `slot`'s weekday and local start from `from` on, in the enrollment's zone (a swap's proposal is in
 * it); null with none.
 */
function firstSessionOn(sessions: readonly SwapSession[], slot: SlotRow, from: Date): Date | null {
  const starts = sessions
    .filter(
      (session) =>
        !session.isMakeup &&
        session.startsAt.getTime() >= from.getTime() &&
        dayOfWeekOfDate(session.dateLocal) === slot.dayOfWeek &&
        session.startTimeLocal === slot.startTimeLocal,
    )
    .map(({ startsAt }) => startsAt.getTime());
  return starts.length === 0 ? null : new Date(Math.min(...starts));
}

const keyOf = (slot: SlotRow): TimeKey => ({
  dayOfWeek: slot.dayOfWeek,
  startTimeLocal: slot.startTimeLocal,
});

/** The caller's party on the enrollment, or null for anyone else. */
function partyOf(enrollment: RequestEnrollment, userId: string): TimeRequestSender | null {
  if (enrollment.studentUserId === userId) return 'student';
  if (enrollment.teacherUserId === userId) return 'teacher';
  return null;
}

/** The enrollment's lessons on `slot`: at their own length, in its zone (the snapshot's). */
const recurringOn = (enrollment: RequestEnrollment, slot: SlotRow): RecurringSlot => ({
  // `availability_slots.day_of_week` is 0 to 6 by its check (ERD §15 rule 37).
  dayOfWeek: slot.dayOfWeek as DayOfWeek,
  startTimeLocal: slot.startTimeLocal,
  durationMinutes: enrollment.durationMinutes,
  timezone: enrollment.timezone as TimeZoneId,
});

const isSubscription = (enrollment: RequestEnrollment): boolean =>
  enrollment.status === 'confirmed' &&
  enrollment.programmeState !== null &&
  SUBSCRIBED_STATES.has(enrollment.programmeState);

// 006:T045: the administrator's read lives in `time-requests-admin.read.ts` (`createTimeRequestAdmin`).
class TimeRequests
  implements TimeRequestServices, Omit<TimeRequestAdmin, 'timeRequests'>, TimeRequestSweep
{
  readonly #dependencies: TimeRequestDependencies;
  readonly #store: TimeRequestStore;
  readonly #clock: (tx: Transaction) => Promise<Date>;

  constructor(dependencies: TimeRequestDependencies) {
    this.#dependencies = dependencies;
    this.#store = dependencies.store ?? timeRequestStore;
    this.#clock = dependencies.clock ?? clockTimestamp;
  }

  // ---- the user surface --------------------------------------------------------------------

  async send(
    userId: string,
    { idempotencyKey, ...input }: TimeRequestSendInput,
    live: Live,
  ): Promise<TimeRequestOutput> {
    const terms = await this.#terms();
    return this.#run(
      { scope: 'programme.timeRequests.send', key: idempotencyKey, actorId: userId, input },
      async (tx) => {
        const ids: Ids = { userId, enrollmentId: input.enrollmentId };
        const seen = await this.#partyEnrollment(tx, input.enrollmentId, userId, ids);
        await this.#lockParties(tx, seen, [input.proposedSlotId]);
        const { enrollment, party } = await this.#lockedEnrollment(tx, seen.id, userId, ids);
        if (!(await this.#swapEnabled())) throw this.#refused(ids, 'feature_off');
        if ((await this.#store.openRequestOf(tx, enrollment.id)) !== null) {
          throw this.#refused(ids, 'time_request_open');
        }
        const now = await this.#clock(tx);
        await this.#waitPassed(tx, enrollment.id, party, terms, now, ids);
        const proposal = await this.#proposalChecked(tx, enrollment, ids, {
          replacedSlotId: input.replacedSlotId,
          proposedSlotId: input.proposedSlotId,
          cutAt: new Date(addHours(now, terms.swapStartHours)),
          now,
          materialize: true,
          sending: true,
        });
        const paused = await this.#store.suspended(tx, enrollment.id);
        const requestId = await this.#store.insertRequest(tx, {
          enrollmentId: enrollment.id,
          sentBy: party,
          replacedEnrollmentSlotId: proposal.replaced.id,
          proposedSlotId: proposal.proposed.id,
          answerDueAt: paused ? null : new Date(addHours(now, terms.answerHours)),
          pausedAt: paused ? now : null,
          createdAt: now,
        });
        this.#dependencies.log.info(
          { ...ids, requestId, paused, reason: 'sent' },
          'A time request was sent',
        );
        await this.#tellOther(tx, enrollment, party, live);
        return this.#answered(tx, enrollment, requestId, terms, live);
      },
    );
  }

  async edit(
    userId: string,
    { idempotencyKey, ...input }: TimeRequestEditInput,
    live: Live,
  ): Promise<TimeRequestOutput> {
    const terms = await this.#terms();
    return this.#run(
      { scope: 'programme.timeRequests.edit', key: idempotencyKey, actorId: userId, input },
      async (tx) => {
        const { enrollment, request, party, ids } = await this.#lockedRequest(
          tx,
          input.requestId,
          userId,
          [input.proposedSlotId],
        );
        if (request.sentBy !== party) throw this.#refused(ids, 'time_request_other');
        if (request.state !== 'open') throw this.#refused(ids, 'time_request_not_open');
        const now = await this.#clock(tx);
        if (now.getTime() >= this.#graceEndOf(request, terms).getTime()) {
          throw this.#refused(ids, 'time_request_grace_passed');
        }
        // §H 67: a return proposes the swap's old time and no other.
        if (request.kind === 'next_return') throw this.#refused(ids, 'swap_time_not_offered');
        this.#subscribed(enrollment, ids);
        if (request.kind !== 'swap') {
          const nextTerms = await this.#nextTerms();
          const section = await this.#nextOpen(tx, enrollment, nextTerms, now, ids, true);
          const next = await this.#nextProposalChecked(tx, enrollment, ids, {
            kind: request.kind,
            replacedSlotId: request.replacedSlotId ?? undefined,
            proposedSlotId: input.proposedSlotId,
            window: section.window,
            terms: nextTerms,
            materialize: false,
            sending: true,
          });
          if (!(await this.#store.editProposed(tx, request.id, next.proposed.id))) {
            throw new Error('timeRequests.edit: an open request read under its lock did not move');
          }
          this.#dependencies.log.info({ ...ids, reason: 'edited' }, 'A time request was edited');
          return this.#answered(tx, enrollment, request.id, terms, live);
        }
        const proposal = await this.#proposalChecked(tx, enrollment, ids, {
          replacedSlotId: this.#replacedSlotOf(request),
          proposedSlotId: input.proposedSlotId,
          cutAt: new Date(addHours(now, terms.swapStartHours)),
          now,
          materialize: false,
          sending: true,
        });
        if (!(await this.#store.editProposed(tx, request.id, proposal.proposed.id))) {
          throw new Error('timeRequests.edit: an open request read under its lock did not move');
        }
        this.#dependencies.log.info({ ...ids, reason: 'edited' }, 'A time request was edited');
        return this.#answered(tx, enrollment, request.id, terms, live);
      },
    );
  }

  async withdraw(
    userId: string,
    { idempotencyKey, ...input }: TimeRequestActionInput,
    live: Live,
  ): Promise<TimeRequestOutput> {
    const terms = await this.#terms();
    return this.#run(
      { scope: 'programme.timeRequests.withdraw', key: idempotencyKey, actorId: userId, input },
      async (tx) => {
        const { enrollment, request, party, ids } = await this.#lockedRequest(
          tx,
          input.requestId,
          userId,
          [],
        );
        if (request.sentBy !== party) throw this.#refused(ids, 'time_request_other');
        if (request.state !== 'open') throw this.#refused(ids, 'time_request_not_open');
        const now = await this.#clock(tx);
        // DEC-125: within the grace minutes a withdrawal counts nothing; after them it counts.
        const isCounted = now.getTime() >= this.#graceEndOf(request, terms).getTime();
        await this.#close(tx, request, {
          state: 'withdrawn',
          cause: 'withdrawn',
          at: now,
          isCounted,
        });
        this.#dependencies.log.info(
          { ...ids, isCounted, reason: 'withdrawn' },
          'A time request was withdrawn',
        );
        return this.#answered(tx, enrollment, request.id, terms, live);
      },
    );
  }

  async refuse(
    userId: string,
    { idempotencyKey, ...input }: TimeRequestActionInput,
    live: Live,
  ): Promise<TimeRequestOutput> {
    const terms = await this.#terms();
    return this.#run(
      { scope: 'programme.timeRequests.refuse', key: idempotencyKey, actorId: userId, input },
      async (tx) => {
        const { enrollment, request, ids, now } = await this.#answerable(
          tx,
          input.requestId,
          userId,
        );
        await this.#close(tx, request, { state: 'refused', cause: 'refused_by_receiver', at: now });
        this.#dependencies.log.info({ ...ids, reason: 'refused' }, 'A time request was refused');
        return this.#answered(tx, enrollment, request.id, terms, live);
      },
    );
  }

  async accept(
    userId: string,
    { idempotencyKey, ...input }: TimeRequestActionInput,
    live: Live,
  ): Promise<TimeRequestOutput> {
    const terms = await this.#terms();
    return this.#run(
      { scope: 'programme.timeRequests.accept', key: idempotencyKey, actorId: userId, input },
      async (tx) => {
        const { enrollment, request, ids, now } = await this.#answerable(
          tx,
          input.requestId,
          userId,
        );
        this.#subscribed(enrollment, ids);
        if (request.kind === 'next_return') {
          return this.#acceptReturn(tx, enrollment, request, { terms, ids, now, live });
        }
        if (request.kind !== 'swap') {
          // DEC-124: an accept after the cut-off stands (the request is open until the opening);
          // it moves no session and writes no weekly time, the renewal opens with it.
          const nextTerms = await this.#nextTerms();
          const section = await this.#nextOpen(tx, enrollment, nextTerms, now, ids, false);
          await this.#nextProposalChecked(tx, enrollment, ids, {
            kind: request.kind,
            replacedSlotId: request.replacedSlotId ?? undefined,
            proposedSlotId: request.proposedSlotId,
            window: section.window,
            terms: nextTerms,
            materialize: false,
            sending: false,
          });
          await this.#close(tx, request, { state: 'accepted', cause: 'accepted', at: now });
          this.#dependencies.log.info(
            { ...ids, kind: request.kind, reason: 'accepted' },
            'A time request was accepted',
          );
          return this.#answered(tx, enrollment, request.id, terms, live);
        }
        const cutAt = new Date(addHours(now, terms.swapStartHours));
        const unlocked = await this.#proposalChecked(tx, enrollment, ids, {
          replacedSlotId: this.#replacedSlotOf(request),
          proposedSlotId: request.proposedSlotId,
          cutAt,
          now,
          materialize: false,
          sending: false,
        });
        // kernel.md's T041 row: the moved sessions last, in one call in id order, then the plan read
        // again under their locks.
        await this.#store.lockSessions(
          tx,
          unlocked.plan.moves.map(({ sessionId }) => sessionId),
        );
        const proposal = await this.#proposalChecked(tx, enrollment, ids, {
          replacedSlotId: this.#replacedSlotOf(request),
          proposedSlotId: request.proposedSlotId,
          cutAt,
          now,
          materialize: false,
          sending: false,
        });
        await this.#applySwap(tx, enrollment, proposal, now, ids);
        await this.#close(tx, request, { state: 'accepted', cause: 'accepted', at: now });
        this.#dependencies.log.info(
          {
            ...ids,
            moved: proposal.plan.moves.length,
            kept: proposal.plan.kept.map(({ sessionId, reason }) => ({ sessionId, reason })),
            reason: 'accepted',
          },
          'A time request was accepted',
        );
        return this.#answered(tx, enrollment, request.id, terms, live);
      },
    );
  }

  async get(userId: string, { enrollmentId }: TimeRequestGetInput): Promise<TimeRequestGetOutput> {
    const terms = await this.#terms();
    return this.#dependencies.transactions.run(async (tx) => {
      const ids: Ids = { userId, enrollmentId };
      const enrollment = await this.#store.enrollmentOf(tx, enrollmentId);
      const party = enrollment === null ? null : partyOf(enrollment, userId);
      if (enrollment === null || party === null) throw this.#notFound(ids);
      const now = await this.#clock(tx);
      const [open, counted] = await Promise.all([
        this.#store.openRequestOf(tx, enrollmentId),
        this.#store.countedTimes(tx, enrollmentId, party),
      ]);
      const next = nextAllowedAt(counted, terms, now);
      return {
        open:
          open === null
            ? null
            : {
                ...(await this.#viewOf(tx, enrollment, open, terms)),
                ...(open.kind === 'swap'
                  ? { startsFrom: await this.#startsFrom(tx, enrollment, open, terms, now) }
                  : {}),
              },
        nextAllowedAt: next?.toISOString() ?? null,
        // B-MW lane h, round 6: «المتبقي لك: {left} من {total}», of the live count.
        requests: { left: requestsLeftOf(counted, terms, now), total: terms.count },
        ...(await this.#timesRead(tx, enrollment)),
      };
    });
  }

  async options(
    userId: string,
    { enrollmentId, replacedSlotId }: TimeRequestOptionsInput,
  ): Promise<TimeRequestOptionsOutput> {
    const terms = await this.#terms();
    const reads = this.#occupancyReads();
    return this.#dependencies.transactions.run(async (tx) => {
      const ids: Ids = { userId, enrollmentId };
      const enrollment = await this.#store.enrollmentOf(tx, enrollmentId);
      if (enrollment === null || partyOf(enrollment, userId) === null) throw this.#notFound(ids);
      this.#subscribed(enrollment, ids);
      const now = await this.#clock(tx);
      const current = await this.#currentTimes(tx, enrollment, false);
      const replaced = current.find(({ slotId }) => slotId === replacedSlotId);
      if (replaced === undefined) throw this.#refused(ids, 'time_not_held');
      const slots = await this.#slotsOf(tx, enrollment);
      const replacedSlot = this.#slotOf(slots, replaced.slotId);
      const otherDays = new Set(
        current.filter(({ id }) => id !== replaced.id).map(({ dayOfWeek }) => dayOfWeek),
      );
      const currentIds = new Set(current.map(({ slotId }) => slotId));
      const candidates = await this.#stretchable(
        enrollment,
        [...slots.values()].filter(
          (slot) =>
            slot.isActive &&
            !currentIds.has(slot.id) &&
            slot.timezone === enrollment.timezone &&
            !otherDays.has(slot.dayOfWeek),
        ),
      );
      const free: SlotRow[] = [];
      // One at a time on the one transaction: a teacher's regular times are few.
      for (const slot of candidates.toSorted((one, other) => (one.id < other.id ? -1 : 1))) {
        if (!(await this.#store.slotTaken(tx, slot.id, enrollment.id, { ...reads, now }))) {
          free.push(slot);
        }
      }
      const facts = await this.#planFacts(tx, enrollment, slots, now);
      const cutAt = new Date(addHours(now, terms.swapStartHours));
      const plans = free.map((slot) => ({
        slot,
        plan: this.#planOf(enrollment, facts, replacedSlot, slot, cutAt),
      }));
      const clear = await this.#clearOfParties(tx, enrollment, facts.sessions, plans, cutAt);
      const kept = current
        .filter(({ id }) => id !== replaced.id)
        .map(({ slotId }) => this.#slotOf(slots, slotId));
      const stretch = await this.#stretchFrom(
        tx,
        enrollment,
        plans.map(({ slot }) => slot),
      );
      const offered = plans
        .filter(
          ({ slot, plan }, index) =>
            clear[index] &&
            stretch({
              slot,
              own: [...kept, slot],
              weeks: plan.moves.map(({ occurrence }) => occurrence),
              at: now,
            }),
        )
        .map(({ slot }) => slot);
      const own = [...current]
        .map(({ slotId }) => slots.get(slotId))
        .filter((slot): slot is SlotRow => slot !== undefined);
      return {
        times: [
          ...own.map((slot) => ({ ...timeOf(slot), own: true })),
          ...offered
            .toSorted((one, other) =>
              one.dayOfWeek === other.dayOfWeek
                ? one.startTimeLocal.localeCompare(other.startTimeLocal)
                : one.dayOfWeek - other.dayOfWeek,
            )
            .map((slot) => ({ ...timeOf(slot), own: false })),
        ],
      };
    });
  }

  /**
   * 002:T238 (st81, te46): the open swap's «تبدأ من»: the accept's plan at `now` (`#planOf` with the
   * same cut), its moves put on the sessions, then `firstSessionOn` from `now` as `#timesRead` reads
   * `lastSwap.appliesFrom` after the accept; null when the plan moves none or a time is gone. Read
   * with no lock.
   */
  async #startsFrom(
    tx: Transaction,
    enrollment: RequestEnrollment,
    request: TimeRequestRow,
    terms: RequestTerms,
    now: Date,
  ): Promise<string | null> {
    const slots = await this.#slotsOf(tx, enrollment);
    const replacedId = request.replacedSlotId;
    const replaced = replacedId === null ? undefined : slots.get(replacedId);
    const proposed = slots.get(request.proposedSlotId);
    if (replaced === undefined || proposed === undefined) return null;
    const facts = await this.#planFacts(tx, enrollment, slots, now);
    const cutAt = new Date(addHours(now, terms.swapStartHours));
    const { moves } = this.#planOf(enrollment, facts, replaced, proposed, cutAt);
    const moved = new Map(moves.map((move) => [move.sessionId, move]));
    const after = facts.sessions.map((session) => {
      const move = moved.get(session.id);
      return move === undefined
        ? session
        : {
            ...session,
            dateLocal: move.toDate,
            startTimeLocal: move.startTimeLocal,
            startsAt: move.startsAt,
          };
    });
    return firstSessionOn(after, proposed, now)?.toISOString() ?? null;
  }

  /**
   * 006:T043/T044 (B-MW lane h, Q-f1; owner-decisions §H 63): the enrollment's times with their slot
   * ids, current in position order then the replaced ones still held, and the last accepted swap
   * with the first session at its new time (`firstSessionOn`; round 3, Q-h3 (b): the accept moved
   * the sessions by `time_swap_start_hours` as it was then, so a later change of the setting moves
   * nothing shown). Read with no lock.
   */
  async #timesRead(
    tx: Transaction,
    enrollment: RequestEnrollment,
  ): Promise<Pick<TimeRequestGetOutput, 'times' | 'lastSwap'>> {
    const slots = await this.#slotsOf(tx, enrollment);
    const [current, held, swaps, sessions] = await Promise.all([
      this.#currentTimes(tx, enrollment, false, slots),
      this.#store.heldTimes(tx, enrollment.id),
      this.#store.acceptedSwaps(tx, enrollment.id),
      this.#store.sessionsOf(tx, enrollment.id),
    ]);
    const asTime = ({ slotId, position, heldUntilAt }: EnrollmentTime) => ({
      ...timeOf(this.#slotOf(slots, slotId)),
      position,
      heldUntil: heldUntilAt?.toISOString() ?? null,
    });
    const last = swaps.at(-1);
    return {
      times: [...current.toSorted((one, other) => one.position - other.position), ...held].map(
        asTime,
      ),
      lastSwap:
        last === undefined
          ? null
          : {
              requestId: last.requestId,
              from: timeOf(this.#slotOf(slots, last.fromSlotId)),
              to: timeOf(this.#slotOf(slots, last.toSlotId)),
              acceptedAt: last.at.toISOString(),
              appliesFrom:
                firstSessionOn(
                  sessions,
                  this.#slotOf(slots, last.toSlotId),
                  last.at,
                )?.toISOString() ?? null,
            },
    };
  }

  // ---- the next month (006:T042) ---------------------------------------------------------------

  async sendNext(
    userId: string,
    { idempotencyKey, ...input }: TimeRequestSendNextInput,
    live: Live,
  ): Promise<TimeRequestOutput> {
    const [terms, nextTerms] = await Promise.all([this.#terms(), this.#nextTerms()]);
    return this.#run(
      { scope: 'programme.timeRequests.sendNext', key: idempotencyKey, actorId: userId, input },
      async (tx) => {
        const ids: Ids = { userId, enrollmentId: input.enrollmentId };
        const seen = await this.#partyEnrollment(tx, input.enrollmentId, userId, ids);
        if (input.kind === 'next_return') {
          return this.#sendReturn(tx, seen, userId, input, { terms, nextTerms, ids, live });
        }
        await this.#lockParties(tx, seen, [input.proposedSlotId]);
        const { enrollment, party } = await this.#lockedEnrollment(tx, seen.id, userId, ids);
        if (!(await this.#nextKindEnabled(input.kind))) throw this.#refused(ids, 'feature_off');
        if ((await this.#store.openRequestOf(tx, enrollment.id)) !== null) {
          throw this.#refused(ids, 'time_request_open');
        }
        const now = await this.#clock(tx);
        await this.#waitPassed(tx, enrollment.id, party, terms, now, ids);
        const section = await this.#nextOpen(tx, enrollment, nextTerms, now, ids, true);
        const proposal = await this.#nextProposalChecked(tx, enrollment, ids, {
          kind: input.kind,
          replacedSlotId: input.replacedSlotId,
          proposedSlotId: input.proposedSlotId,
          window: section.window,
          terms: nextTerms,
          // A swap names the replaced time's row (rule 98): a renewal's `slot_id` written as its row.
          materialize: input.kind === 'next_swap',
          sending: true,
        });
        const paused = await this.#store.suspended(tx, enrollment.id);
        const requestId = await this.#store.insertRequest(tx, {
          enrollmentId: enrollment.id,
          sentBy: party,
          kind: input.kind,
          replacedEnrollmentSlotId: proposal.replaced?.id ?? null,
          proposedSlotId: proposal.proposed.id,
          // Open until the renewal opens: no answer window (this block's head).
          answerDueAt: null,
          pausedAt: paused ? now : null,
          createdAt: now,
        });
        this.#dependencies.log.info(
          { ...ids, requestId, kind: input.kind, paused, reason: 'sent' },
          'A time request was sent',
        );
        await this.#tellOther(tx, enrollment, party, live);
        return this.#answered(tx, enrollment, requestId, terms, live);
      },
    );
  }

  async nextOptions(
    userId: string,
    { enrollmentId, kind, replacedSlotId }: TimeRequestNextOptionsInput,
  ): Promise<TimeRequestOptionsOutput> {
    const terms = await this.#nextTerms();
    return this.#dependencies.transactions.run(async (tx) => {
      const ids: Ids = { userId, enrollmentId };
      const enrollment = await this.#store.enrollmentOf(tx, enrollmentId);
      if (enrollment === null || partyOf(enrollment, userId) === null) throw this.#notFound(ids);
      this.#subscribed(enrollment, ids);
      const now = await this.#clock(tx);
      const section = await this.#nextOpen(tx, enrollment, terms, now, ids, true);
      const slots = await this.#slotsOf(tx, enrollment);
      const { times, leaving } = await this.#nextTimes(tx, enrollment, slots, false);
      if (kind === 'next_swap' && !times.some(({ slotId }) => slotId === replacedSlotId)) {
        throw this.#refused(ids, 'time_not_held');
      }
      const own = times.map(({ slotId }) => ({
        ...timeOf(this.#slotOf(slots, slotId)),
        own: true,
      }));
      if (kind === 'next_add' && times.length >= terms.cap) return { times: own };
      // §H 59 (1): a time the student took out is taken back by `nextLeaving`, never proposed.
      const held = new Set([...times.map(({ slotId }) => slotId), ...leaving]);
      const otherDays = new Set(
        times.filter(({ slotId }) => slotId !== replacedSlotId).map(({ dayOfWeek }) => dayOfWeek),
      );
      const candidates = await this.#stretchable(
        enrollment,
        [...slots.values()].filter(
          (slot) =>
            slot.isActive &&
            !held.has(slot.id) &&
            slot.timezone === enrollment.timezone &&
            !otherDays.has(slot.dayOfWeek),
        ),
      );
      const kept = times
        .filter(({ slotId }) => slotId !== replacedSlotId)
        .map(({ slotId }) => this.#slotOf(slots, slotId));
      const uses = await this.#nextUses(tx, enrollment, candidates, kept, section.window, terms);
      const offered = candidates
        .filter(({ id }) => uses.get(id) === 'free')
        .toSorted((one, other) =>
          one.dayOfWeek === other.dayOfWeek
            ? one.startTimeLocal.localeCompare(other.startTimeLocal)
            : one.dayOfWeek - other.dayOfWeek,
        );
      return { times: [...own, ...offered.map((slot) => ({ ...timeOf(slot), own: false }))] };
    });
  }

  async nextMonth(
    userId: string,
    { enrollmentId }: TimeRequestNextMonthInput,
    claim: CountryClaim | null = null,
  ): Promise<TimeRequestNextMonthOutput> {
    const terms = await this.#nextTerms();
    return this.#dependencies.transactions.run(async (tx) => {
      const ids: Ids = { userId, enrollmentId };
      const enrollment = await this.#store.enrollmentOf(tx, enrollmentId);
      if (enrollment === null || partyOf(enrollment, userId) === null) throw this.#notFound(ids);
      return this.#sectionOf(tx, enrollment, terms, { userId, claim });
    });
  }

  async nextLeaving(
    userId: string,
    { idempotencyKey, ...input }: TimeRequestNextLeavingInput,
    claim: CountryClaim | null = null,
  ): Promise<TimeRequestNextMonthOutput> {
    const terms = await this.#nextTerms();
    return this.#run(
      { scope: 'programme.timeRequests.nextLeaving', key: idempotencyKey, actorId: userId, input },
      async (tx) => {
        const ids: Ids = { userId, enrollmentId: input.enrollmentId };
        const seen = await this.#partyEnrollment(tx, input.enrollmentId, userId, ids);
        // Finding 3 (a1) (kernel.md's T042 row as amended): the named slots, in id order after both
        // accounts, since a time that exists only next month is released; no slot is taken, and the
        // opening reads the times under the enrollment's lock.
        await this.#lockParties(tx, seen, input.leavingSlotIds);
        const { enrollment, party } = await this.#lockedEnrollment(tx, seen.id, userId, ids);
        if (party !== 'student') throw this.#refused(ids, 'next_leaving_student_only');
        const enabled = await this.#dependencies.settings.read(
          NEXT_MONTH_SETTINGS.removeEnabled,
          programmeEnabled,
        );
        if (enabled !== 1) throw this.#refused(ids, 'feature_off');
        const now = await this.#clock(tx);
        // §C2 16: until the renewal opens, past the cut-off too.
        const section = await this.#nextOpen(tx, enrollment, terms, now, ids, false);
        const slots = await this.#slotsOf(tx, enrollment);
        const leaving = new Set(input.leavingSlotIds);
        const { current, carried, accepted } = await this.#nextTimes(
          tx,
          enrollment,
          slots,
          leaving.size > 0,
        );
        const own = new Set(current.map(({ slotId }) => slotId));
        const next = new Set(carried.map(({ slotId }) => slotId));
        // Every leaving time is one the next month has: a current one, or (finding 3 (a1)) one that
        // exists only next month, an accepted change's.
        if ([...leaving].some((slotId) => !next.has(slotId))) {
          throw this.#refused(ids, 'time_not_held');
        }
        // PR #167 r1 Major 1: a swap the student undid keeps its old time leaving whatever is sent
        // after; only the teacher's accept of a return brings it back (§H 67, `returned_by_request`).
        const swappedAway = (await this.#store.undoneNextChanges(tx, enrollment.id)).flatMap(
          ({ kind, cause, replacedSlotId }) =>
            kind === 'next_swap' &&
            cause === UNDO_CAUSE &&
            replacedSlotId !== null &&
            own.has(replacedSlotId)
              ? [replacedSlotId]
              : [],
        );
        const kept = new Set([...leaving, ...swappedAway]);
        if (carried.every(({ slotId }) => kept.has(slotId))) {
          throw this.#refused(ids, 'next_times_none_kept');
        }
        const undone = accepted.filter(
          ({ proposedSlotId }) => leaving.has(proposedSlotId) && !own.has(proposedSlotId),
        );
        // §H 67: the swap a return is open on is the teacher's to answer, not undone under it.
        const open = await this.#store.openRequestOf(tx, enrollment.id);
        if (
          open?.kind === 'next_return' &&
          undone.some(({ requestId }) => requestId === open.returnsRequestId)
        ) {
          throw this.#refused(ids, 'time_request_open');
        }
        await this.#undoNextChanges(tx, undone, now, ids, UNDO_CAUSE);
        // A swap undone: its old (current) time leaves like any removal.
        const swappedBack = undone.flatMap(({ replacedSlotId }) =>
          replacedSlotId === null ? [] : [replacedSlotId],
        );
        const currentLeaving = [
          ...new Set([
            ...input.leavingSlotIds.filter((slotId) => own.has(slotId)),
            ...swappedBack,
            ...swappedAway,
          ]),
        ];
        await this.#store.markLeaving(tx, enrollment.id, {
          slotIds: currentLeaving,
          at: section.window.lastSessionEndsAt,
        });
        this.#dependencies.log.info(
          { ...ids, leavingSlotIds: currentLeaving, reason: 'next_leaving_set' },
          'The student set the times leaving at the next month',
        );
        return this.#sectionOf(tx, enrollment, terms, { userId, claim });
      },
    );
  }

  /** The section (FR-778) of `enrollment`, read on `tx`. */
  async #sectionOf(
    tx: Transaction,
    enrollment: RequestEnrollment,
    terms: NextTerms,
    reader: SectionReader,
  ): Promise<TimeRequestNextMonthOutput> {
    const hidden: TimeRequestNextMonthOutput = {
      shown: false,
      sendable: false,
      opensAt: null,
      cutoffAt: null,
      monthEndsAt: null,
      times: [],
      cap: terms.cap,
      cut: [],
      leaving: [],
      current: null,
      next: null,
    };
    const section = await this.#nextSection(tx, enrollment, terms);
    if (section === null) return hidden;
    const state = nextMonthStateOf(section.window, await this.#clock(tx));
    if (state === 'before') return hidden;
    const slots = await this.#slotsOf(tx, enrollment);
    const { times, leaving, accepted } = await this.#nextTimes(tx, enrollment, slots, false);
    const { kept, cut } = capCutOf(times, terms.cap);
    return {
      shown: true,
      sendable: state === 'open',
      opensAt: section.window.opensAt.toISOString(),
      cutoffAt: section.window.cutoffAt.toISOString(),
      // 006:T047: the month's end the renewal opens from (`lastRegularSessionOf`, the one rule).
      monthEndsAt: section.window.lastSessionEndsAt.toISOString(),
      // B-MW lane h, round 6: a time an accepted change brought names it (an add's, a swap's new one).
      times: times.map(({ slotId }) => {
        const change = accepted.find(({ proposedSlotId }) => proposedSlotId === slotId);
        return {
          ...timeOf(this.#slotOf(slots, slotId)),
          ...(change === undefined
            ? {}
            : {
                acceptedChange: {
                  kind: change.kind,
                  requestId: change.requestId,
                  replaced:
                    change.replacedSlotId === null
                      ? null
                      : timeOf(this.#slotOf(slots, change.replacedSlotId)),
                },
              }),
        };
      }),
      cap: terms.cap,
      cut: cut.map(({ slotId }) => slotId),
      leaving: [...leaving],
      undone: await this.#undoneOf(tx, enrollment, slots),
      // §H 67: the accepted swaps not undone, each one the student may return from.
      returnable: accepted.flatMap(({ requestId, kind, replacedSlotId, proposedSlotId }) =>
        kind === 'next_swap' && replacedSlotId !== null
          ? [
              {
                requestId,
                from: timeOf(this.#slotOf(slots, replacedSlotId)),
                to: timeOf(this.#slotOf(slots, proposedSlotId)),
              },
            ]
          : [],
      ),
      ...(await this.#nextPrices(tx, section.source, kept.length, reader)),
    };
  }

  // ---- the administrator's ------------------------------------------------------------------

  async cancelTimeRequest(
    tx: Transaction,
    adminId: string,
    { idempotencyKey, ...input }: EnrollmentsCancelTimeRequestInput,
    live: Live,
  ): Promise<{ readonly answer: EnrollmentsTimeRequestActionOutput; readonly replayed: boolean }> {
    const { outcome, replayed } = await this.#runOn(
      tx,
      { scope: 'enrollments.cancelTimeRequest', key: idempotencyKey, actorId: adminId, input },
      async (keyed) => {
        const { request, enrollment, ids } = await this.#adminLocked(
          keyed,
          adminId,
          input.requestId,
        );
        if (request.state !== 'open') throw this.#refused(ids, 'time_request_not_open');
        const now = await this.#clock(keyed);
        // §C3 23: the administrator's cancel frees the proposed time; it stays counted (a return is
        // the administrator's other action).
        await this.#close(keyed, request, {
          state: 'cancelled',
          cause: 'cancelled_by_admin',
          at: now,
        });
        this.#dependencies.log.info(
          { ...ids, reason: 'cancelled_by_admin' },
          'A time request was cancelled',
        );
        live.afterCommit([enrollment.studentUserId, enrollment.teacherUserId], {
          type: 'enrollment',
          enrollmentId: enrollment.id,
        });
        return {
          requestId: request.id,
          enrollmentId: enrollment.id,
          state: 'cancelled',
          returned: false,
        };
      },
    );
    return { answer: outcome as EnrollmentsTimeRequestActionOutput, replayed };
  }

  async returnTimeRequest(
    tx: Transaction,
    adminId: string,
    { idempotencyKey, ...input }: EnrollmentsReturnTimeRequestInput,
    live: Live,
  ): Promise<{ readonly answer: EnrollmentsTimeRequestActionOutput; readonly replayed: boolean }> {
    const { outcome, replayed } = await this.#runOn(
      tx,
      { scope: 'enrollments.returnTimeRequest', key: idempotencyKey, actorId: adminId, input },
      async (keyed) => {
        const { request, enrollment, ids } = await this.#adminLocked(
          keyed,
          adminId,
          input.requestId,
        );
        if (request.state === 'open') throw this.#refused(ids, 'time_request_open');
        if (request.returnedAt !== null) throw this.#refused(ids, 'time_request_returned');
        if (!request.isCounted) throw this.#refused(ids, 'time_request_not_counted');
        const now = await this.#clock(keyed);
        const moved = await this.#store.returnRequest(keyed, request.id, {
          adminId,
          reason: input.reason,
          at: now,
        });
        if (!moved)
          throw new Error(
            'enrollments.returnTimeRequest: a request read under its lock did not move',
          );
        this.#dependencies.log.info(
          { ...ids, reason: 'returned_by_admin' },
          'A time request was returned to its sender’s count',
        );
        live.afterCommit([enrollment.studentUserId, enrollment.teacherUserId], {
          type: 'enrollment',
          enrollmentId: enrollment.id,
        });
        return {
          requestId: request.id,
          enrollmentId: enrollment.id,
          state: request.state,
          returned: true,
        };
      },
    );
    return { answer: outcome as EnrollmentsTimeRequestActionOutput, replayed };
  }

  // ---- the sweep --------------------------------------------------------------------------

  async sweep(pageSize: number): Promise<Readonly<Record<SweepAction, number>>> {
    const counts: Record<SweepAction, number> = {
      none: 0,
      paused: 0,
      restarted: 0,
      expired: 0,
      closed_enrollment_ended: 0,
      closed_time_inactive: 0,
      closed_renewal_off: 0,
    };
    let after: string | undefined;
    for (;;) {
      const page: readonly OpenRequestRef[] = await this.#dependencies.transactions.run((tx) =>
        this.#store.openRequestsAfter(tx, after, pageSize),
      );
      // Each request in its own transaction, one after another: a failure leaves the rest to run.
      for (const { id } of page) counts[await this.step(id)] += 1;
      if (page.length < pageSize) return counts;
      after = page.at(-1)?.id;
    }
  }

  async step(requestId: string): Promise<SweepAction> {
    const answerHours = await this.#dependencies.settings.read(
      TIME_REQUEST_SETTINGS.answerHours,
      timeWindowHours,
    );
    return this.#dependencies.transactions.run(async (tx) => {
      const seen = await this.#store.requestOf(tx, requestId);
      if (seen === null || seen.state !== 'open') return 'none';
      const enrollmentSeen = await this.#store.enrollmentOf(tx, seen.enrollmentId);
      if (enrollmentSeen === null) return 'none';
      await this.#lockParties(tx, enrollmentSeen, [seen.proposedSlotId]);
      await this.#store.lockRows(tx, 'enrollments', [enrollmentSeen.id]);
      await this.#store.lockRows(tx, 'enrollment_time_requests', [requestId]);
      const request = await this.#store.requestOf(tx, requestId);
      const enrollment = await this.#store.enrollmentOf(tx, enrollmentSeen.id);
      if (request === null || request.state !== 'open' || enrollment === null) return 'none';
      const ids: Ids = { enrollmentId: enrollment.id, requestId };
      const now = await this.#clock(tx);
      if (!isSubscription(enrollment)) {
        await this.#close(tx, request, {
          state: 'refused',
          cause: 'closed_enrollment_ended',
          at: now,
        });
        return this.#swept(ids, 'closed_enrollment_ended');
      }
      const proposed = (await this.#store.teacherSlots(tx, enrollment.teacherUserId)).find(
        ({ id }) => id === request.proposedSlotId,
      );
      if (proposed === undefined || !proposed.isActive) {
        await this.#close(tx, request, {
          state: 'refused',
          cause: 'closed_time_inactive',
          at: now,
        });
        return this.#swept(ids, 'closed_time_inactive');
      }
      // §C3 24: the renewal switch turned off closes a next-month request as refused.
      if (
        request.kind !== 'swap' &&
        !renewsMonthly(await this.#store.renewalSource(tx, enrollment.id))
      ) {
        await this.#close(tx, request, { state: 'refused', cause: 'closed_renewal_off', at: now });
        return this.#swept(ids, 'closed_renewal_off');
      }
      const suspended = await this.#store.suspended(tx, enrollment.id);
      if (suspended && request.pausedAt === null) {
        await this.#store.pause(tx, request.id, now);
        return this.#swept(ids, 'paused');
      }
      if (!suspended && request.pausedAt !== null) {
        // A next-month request has no answer window to restart (DEC-124).
        await this.#store.restart(
          tx,
          request.id,
          request.kind === 'swap' ? new Date(addHours(now, answerHours)) : null,
        );
        return this.#swept(ids, 'restarted');
      }
      if (
        request.pausedAt === null &&
        request.answerDueAt !== null &&
        now.getTime() >= request.answerDueAt.getTime()
      ) {
        // 003:T155 (SRS DEC-191): the silence is the receiver's, so the sender keeps the request.
        await this.#close(tx, request, {
          state: 'expired',
          cause: 'expired',
          at: now,
          isCounted: false,
        });
        return this.#swept(ids, 'expired');
      }
      return 'none';
    });
  }

  // ---- shared steps -------------------------------------------------------------------------

  get #run(): IdempotencyService<Transaction>['run'] {
    const { run } = this.#dependencies.idempotency;
    if (run === undefined)
      throw new Error('timeRequests: the user surface’s idempotency is not bound');
    return run.bind(this.#dependencies.idempotency);
  }

  get #runOn(): IdempotencyService<Transaction>['runOn'] {
    const { runOn } = this.#dependencies.idempotency;
    if (runOn === undefined)
      throw new Error('timeRequests: the administrator’s idempotency is not bound');
    return runOn.bind(this.#dependencies.idempotency);
  }

  async #terms(): Promise<RequestTerms> {
    const { settings } = this.#dependencies;
    const [answerHours, swapStartHours, count, waitDays, graceMinutes] = await Promise.all([
      settings.read(TIME_REQUEST_SETTINGS.answerHours, timeWindowHours),
      settings.read(TIME_REQUEST_SETTINGS.swapStartHours, timeWindowHours),
      settings.read(TIME_REQUEST_SETTINGS.count, timeRequestCount),
      settings.read(TIME_REQUEST_SETTINGS.waitDays, timeRequestWaitDays),
      settings.read(TIME_REQUEST_SETTINGS.graceMinutes, timeRequestGraceMinutes),
    ]);
    return { answerHours, swapStartHours, count, waitDays, graceMinutes };
  }

  async #swapEnabled(): Promise<boolean> {
    return (
      (await this.#dependencies.settings.read(
        TIME_REQUEST_SETTINGS.swapEnabled,
        programmeEnabled,
      )) === 1
    );
  }

  #occupancyReads(): OccupancyReads {
    const { settings } = this.#dependencies;
    return {
      bufferWeeks: () => settings.read(SLOT_RELEASE_BUFFER_SETTING, slotReleaseBufferWeeks),
      windowDays: windowDaysOf(settings),
    };
  }

  #graceEndOf(request: TimeRequestRow, terms: RequestTerms): Date {
    return new Date(addMinutes(request.createdAt, terms.graceMinutes));
  }

  #replacedSlotOf(request: TimeRequestRow): string {
    // Rule 98: a swap names the time it replaces.
    if (request.replacedSlotId === null) throw new Error('timeRequests: a swap without its time');
    return request.replacedSlotId;
  }

  /** The enrollment read with no lock, the caller one of its parties or NOT_FOUND. */
  async #partyEnrollment(
    tx: Transaction,
    enrollmentId: string,
    userId: string,
    ids: Ids,
  ): Promise<RequestEnrollment> {
    const enrollment = await this.#store.enrollmentOf(tx, enrollmentId);
    if (enrollment === null || partyOf(enrollment, userId) === null) throw this.#notFound(ids);
    return enrollment;
  }

  /** Both accounts in one call, then the proposed slots (kernel.md's T041 row). */
  async #lockParties(
    tx: Transaction,
    enrollment: RequestEnrollment,
    slotIds: readonly string[],
  ): Promise<void> {
    await this.#store.lockRows(
      tx,
      'users',
      [enrollment.studentUserId, enrollment.teacherUserId].sort(),
    );
    if (slotIds.length > 0) {
      await this.#store.lockRows(tx, 'availability_slots', [...new Set(slotIds)].sort());
    }
  }

  /** The programme and the enrollment locked, the enrollment read again, the caller's party. */
  async #lockedEnrollment(
    tx: Transaction,
    enrollmentId: string,
    userId: string,
    ids: Ids,
  ): Promise<{ readonly enrollment: RequestEnrollment; readonly party: TimeRequestSender }> {
    await this.#store.lockRows(tx, 'programmes', [enrollmentId]);
    await this.#store.lockRows(tx, 'enrollments', [enrollmentId]);
    const enrollment = await this.#store.enrollmentOf(tx, enrollmentId);
    const party = enrollment === null ? null : partyOf(enrollment, userId);
    if (enrollment === null || party === null) throw this.#notFound(ids);
    this.#subscribed(enrollment, ids);
    return { enrollment, party };
  }

  /** A named request locked in kernel.md's order and read again; a stranger NOT_FOUND. */
  async #lockedRequest(
    tx: Transaction,
    requestId: string,
    userId: string,
    slotIds: readonly string[],
  ): Promise<{
    readonly enrollment: RequestEnrollment;
    readonly request: TimeRequestRow;
    readonly party: TimeRequestSender;
    readonly ids: Ids;
  }> {
    const seen = await this.#store.requestOf(tx, requestId);
    const ids: Ids = {
      userId,
      requestId,
      ...(seen === null ? {} : { enrollmentId: seen.enrollmentId }),
    };
    if (seen === null) throw this.#notFound(ids);
    const enrollmentSeen = await this.#partyEnrollment(tx, seen.enrollmentId, userId, ids);
    // §H 67 (kernel.md's T042 row): a return's swap, its new time beside the old, its row with the
    // return's, in id order; read again under the locks by the accept.
    const swapSeen =
      seen.returnsRequestId === null
        ? null
        : await this.#store.requestOf(tx, seen.returnsRequestId);
    await this.#lockParties(tx, enrollmentSeen, [
      ...slotIds,
      seen.proposedSlotId,
      ...(swapSeen === null ? [] : [swapSeen.proposedSlotId]),
    ]);
    await this.#store.lockRows(tx, 'programmes', [enrollmentSeen.id]);
    await this.#store.lockRows(tx, 'enrollments', [enrollmentSeen.id]);
    await this.#store.lockRows(
      tx,
      'enrollment_time_requests',
      [requestId, ...(seen.returnsRequestId === null ? [] : [seen.returnsRequestId])].sort(),
    );
    const [enrollment, request] = await Promise.all([
      this.#store.enrollmentOf(tx, enrollmentSeen.id),
      this.#store.requestOf(tx, requestId),
    ]);
    const party = enrollment === null ? null : partyOf(enrollment, userId);
    if (enrollment === null || request === null || party === null) throw this.#notFound(ids);
    return { enrollment, request, party, ids };
  }

  /** The other party's answer: open, not paused, inside its window (DEC-125). */
  async #answerable(
    tx: Transaction,
    requestId: string,
    userId: string,
  ): Promise<{
    readonly enrollment: RequestEnrollment;
    readonly request: TimeRequestRow;
    readonly ids: Ids;
    readonly now: Date;
  }> {
    const locked = await this.#lockedRequest(tx, requestId, userId, []);
    const { request, party, ids } = locked;
    if (request.sentBy === party) throw this.#refused(ids, 'time_request_own');
    if (request.state !== 'open') throw this.#refused(ids, 'time_request_not_open');
    if (request.pausedAt !== null) throw this.#refused(ids, 'time_request_paused');
    const now = await this.#clock(tx);
    // A next-month request has no answer window: it is open until the renewal opens (DEC-124).
    if (
      request.kind === 'swap' &&
      (request.answerDueAt === null || now.getTime() >= request.answerDueAt.getTime())
    ) {
      throw this.#refused(ids, 'time_request_expired');
    }
    return { ...locked, now };
  }

  #subscribed(enrollment: RequestEnrollment, ids: Ids): void {
    if (!isSubscription(enrollment)) throw this.#refused(ids, 'not_in_subscription');
  }

  /** The party's count (FR-783): refused `time_request_wait` with the date it may send again. */
  async #waitPassed(
    tx: Transaction,
    enrollmentId: string,
    party: TimeRequestSender,
    terms: RequestTerms,
    now: Date,
    ids: Ids,
  ): Promise<void> {
    const next = nextAllowedAt(await this.#store.countedTimes(tx, enrollmentId, party), terms, now);
    if (next !== null) {
      throw this.#refused(ids, 'time_request_wait', [
        { path: 'nextAllowedAt', code: next.toISOString() },
      ]);
    }
  }

  /**
   * The enrollment's current times; one with none (an enrollment written with `enrollments.slot_id`
   * alone, a renewal's) reads its `slot_id` as its one time, written as its row when `materialize`
   * (the send, so the request can name it: ADR 0028 D1's backfill of T036).
   */
  async #currentTimes(
    tx: Transaction,
    enrollment: RequestEnrollment,
    materialize: boolean,
    slots?: ReadonlyMap<string, SlotRow>,
  ): Promise<readonly EnrollmentTime[]> {
    const current = await this.#store.currentTimes(tx, enrollment.id);
    if (current.length > 0) return current;
    const all = slots ?? (await this.#slotsOf(tx, enrollment));
    const first = this.#slotOf(all, enrollment.slotId);
    if (!materialize) {
      return [
        {
          id: '',
          enrollmentId: enrollment.id,
          slotId: first.id,
          dayOfWeek: first.dayOfWeek,
          position: 1,
          replacedAt: null,
          heldUntilAt: null,
          leavesAt: null,
        },
      ];
    }
    await this.#store.insertTimes(tx, enrollment.id, [
      { slotId: first.id, dayOfWeek: first.dayOfWeek, position: 1 },
    ]);
    return this.#store.currentTimes(tx, enrollment.id);
  }

  async #slotsOf(
    tx: Transaction,
    enrollment: RequestEnrollment,
  ): Promise<ReadonlyMap<string, SlotRow>> {
    const slots = await this.#store.teacherSlots(tx, enrollment.teacherUserId);
    return new Map(slots.map((slot) => [slot.id, slot]));
  }

  #slotOf(slots: ReadonlyMap<string, SlotRow>, slotId: string): SlotRow {
    const slot = slots.get(slotId);
    // An enrollment's times are foreign keys to the teacher's own slots (ERD).
    if (slot === undefined)
      throw new Error('timeRequests: an enrollment time that is not its teacher’s');
    return slot;
  }

  /** THE PROPOSAL (this file's head), checked under the locks; the plan it would apply. */
  async #proposalChecked(
    tx: Transaction,
    enrollment: RequestEnrollment,
    ids: Ids,
    proposal: {
      readonly replacedSlotId: string;
      readonly proposedSlotId: string;
      readonly cutAt: Date;
      readonly now: Date;
      readonly materialize: boolean;
      /** 006:T048: a new or edited proposal, which the stretch's switch may refuse; false to accept. */
      readonly sending: boolean;
    },
  ): Promise<CheckedProposal> {
    const slots = await this.#slotsOf(tx, enrollment);
    const current = await this.#currentTimes(tx, enrollment, proposal.materialize, slots);
    const replaced = current.find(({ slotId }) => slotId === proposal.replacedSlotId);
    if (replaced === undefined) throw this.#refused(ids, 'time_not_held');
    // PR #167 r1 Minor 1: a time an accepted next-month swap already replaces stays until the
    // renewal, or the next month would drop that change silently (`nextMonthTimesOf`). An open
    // next-month request cannot be beside a swap: one request is open at a time.
    const nextChanges = await this.#store.acceptedNextChanges(tx, enrollment.id);
    if (
      nextChanges.some(
        ({ kind, replacedSlotId }) => kind === 'next_swap' && replacedSlotId === replaced.slotId,
      )
    ) {
      throw this.#refused(ids, 'open_matter');
    }
    const proposed = slots.get(proposal.proposedSlotId);
    if (
      proposed === undefined ||
      !proposed.isActive ||
      current.some(({ slotId }) => slotId === proposed.id) ||
      (proposal.sending && (await this.#stretchable(enrollment, [proposed])).length === 0)
    ) {
      throw this.#refused(ids, 'swap_time_not_offered');
    }
    if (proposed.timezone !== enrollment.timezone) {
      throw this.#refused(ids, 'weekly_times_mixed_zones');
    }
    // §C1 10: the replaced time's day counts as free.
    if (
      current.some(({ id, dayOfWeek }) => id !== replaced.id && dayOfWeek === proposed.dayOfWeek)
    ) {
      throw this.#refused(ids, 'weekly_times_same_day');
    }
    const reads = { ...this.#occupancyReads(), now: proposal.now };
    if (await this.#store.slotTaken(tx, proposed.id, enrollment.id, reads)) {
      throw this.#slotTaken(ids, proposed.id, 'slot_taken');
    }
    const replacedSlot = this.#slotOf(slots, replaced.slotId);
    const facts = await this.#planFacts(tx, enrollment, slots, proposal.now);
    const plan = this.#planOf(enrollment, facts, replacedSlot, proposed, proposal.cutAt);
    const stretch = await this.#stretchFrom(tx, enrollment, [proposed]);
    const own = current
      .filter(({ id }) => id !== replaced.id)
      .map(({ slotId }) => this.#slotOf(slots, slotId));
    if (
      !stretch({
        slot: proposed,
        own: [...own, proposed],
        weeks: plan.moves.map(({ occurrence }) => occurrence),
        at: proposal.now,
      })
    ) {
      throw this.#cannotStretch(ids, proposed.id);
    }
    const [clear] = await this.#clearOfParties(
      tx,
      enrollment,
      facts.sessions,
      [{ slot: proposed, plan }],
      proposal.cutAt,
    );
    if (clear !== true) throw this.#slotTaken(ids, proposed.id, 'sessions_overlap');
    return { replaced, replacedSlot, proposed, slots, plan };
  }

  /**
   * 006:T048 (the owner's «أ: يقف في الاتنين» of 2026-12-15): `slots` a new proposal may take: while
   * `offer_stretch_enabled` is off, none shorter than the enrollment's sessions. Read only for one.
   */
  async #stretchable(
    enrollment: RequestEnrollment,
    slots: readonly SlotRow[],
  ): Promise<readonly SlotRow[]> {
    const holds = slots.filter(
      ({ durationMinutes }) => durationMinutes >= enrollment.durationMinutes,
    );
    if (holds.length === slots.length) return slots;
    return (await stretchOn(this.#dependencies.settings)) ? slots : holds;
  }

  /**
   * 006:T048 (SRS DEC-139; the owner's Q2 of 2026-12-15): whether a time holds the enrollment's
   * sessions: long enough, or stretched over minutes the teacher's week leaves free (`blockOf`). The
   * week is read once, and only when one of `slots` is shorter; the parties' own sessions are the
   * overlap check's, at the sessions' length.
   */
  async #stretchFrom(
    tx: Transaction,
    enrollment: RequestEnrollment,
    slots: readonly SlotRow[],
  ): Promise<(ask: Omit<StretchAsk, 'durationMinutes'>) => boolean> {
    const { durationMinutes } = enrollment;
    if (slots.every((slot) => slot.durationMinutes >= durationMinutes)) return () => true;
    const week = await this.#store.teacherWeekOf(
      tx,
      enrollment.teacherUserId,
      enrollment.id,
      this.#occupancyReads(),
    );
    return (ask) =>
      ask.slot.durationMinutes >= durationMinutes ||
      blockOf(week, { ...ask, durationMinutes }) === null;
  }

  /** The plan's facts: the enrollment's sessions with their open matters, and the months' anchors. */
  async #planFacts(
    tx: Transaction,
    enrollment: RequestEnrollment,
    slots: ReadonlyMap<string, SlotRow>,
    now: Date,
  ): Promise<{
    readonly sessions: readonly PlannedSession[];
    readonly anchors: ReadonlyMap<number, LocalDate>;
  }> {
    const [sessions, swaps, complaint] = await Promise.all([
      this.#store.sessionsOf(tx, enrollment.id),
      this.#store.acceptedSwaps(tx, enrollment.id),
      this.#store.openComplaint(tx, enrollment.id),
    ]);
    const pending = await this.#store.pendingCancellations(
      tx,
      sessions.filter(({ status }) => status === 'scheduled').map(({ id }) => id),
      now,
    );
    const planned: PlannedSession[] = sessions.map((session) => ({
      ...session,
      openMatter: complaint !== null || pending.has(session.id),
    }));
    const accepted: AcceptedSwap[] = swaps.flatMap(({ fromSlotId, toSlotId, at }) => {
      const from = slots.get(fromSlotId);
      const to = slots.get(toSlotId);
      return from === undefined || to === undefined
        ? []
        : [{ from: keyOf(from), to: keyOf(to), at }];
    });
    return { sessions: planned, anchors: monthAnchorsOf(planned, accepted) };
  }

  #planOf(
    enrollment: RequestEnrollment,
    facts: {
      readonly sessions: readonly PlannedSession[];
      readonly anchors: ReadonlyMap<number, LocalDate>;
    },
    replacedSlot: SlotRow,
    proposed: SlotRow,
    cutAt: Date,
  ): SwapPlan {
    return swapPlan({
      sessions: facts.sessions,
      anchors: facts.anchors,
      from: keyOf(replacedSlot),
      to: {
        ...keyOf(proposed),
        // The sessions' own length and zone, the enrollment's snapshot (ADR 0028 D5).
        durationMinutes: enrollment.durationMinutes,
        timezone: enrollment.timezone as TimeZoneId,
      },
      cutAt,
    });
  }

  /**
   * For each plan, whether every move is free of the student's and the teacher's other sessions and
   * reserved times and of the student's other programmes' weekly times (the booking's check,
   * `session-overlap.service.ts`), read once over the window all the moves span. A moved session's own
   * place now is left out of what it is checked against. A plan that moves none is checked on its
   * time's next occurrence from `cutAt`, the enrollment's own sessions left out, none being there.
   */
  async #clearOfParties(
    tx: Transaction,
    enrollment: RequestEnrollment,
    sessions: readonly PlannedSession[],
    plans: readonly { readonly slot: SlotRow; readonly plan: SwapPlan }[],
    cutAt: Date,
  ): Promise<readonly boolean[]> {
    if (plans.length === 0) return [];
    const runs = plans.map(({ slot, plan: { moves } }) =>
      moves.length > 0
        ? {
            lessons: moves.map(({ occurrence }) => occurrence),
            leftOut: new Set(moves.map(({ sessionId }) => sessionId)),
          }
        : {
            lessons: [firstOccurrenceAfter(recurringOn(enrollment, slot), cutAt, 0)],
            leftOut: new Set(sessions.map(({ id }) => id)),
          },
    );
    const busy = await this.#store.busyBetween(
      tx,
      { studentUserId: enrollment.studentUserId, teacherUserId: enrollment.teacherUserId },
      windowOfRuns(runs.map(({ lessons }) => lessons)),
      enrollment.id,
    );
    return runs.map(({ lessons, leftOut }) => {
      const own = sessions.filter(({ id }) => leftOut.has(id));
      const others: SessionTime[] = busy.filter(
        (time) =>
          !own.some(
            (place) =>
              place.startsAt.getTime() === time.startsAt.getTime() &&
              place.endsAt.getTime() === time.endsAt.getTime(),
          ),
      );
      return !overlapsAny(lessons, others);
    });
  }

  /** THE ACCEPT's writes (this file's head), under every lock. */
  async #applySwap(
    tx: Transaction,
    enrollment: RequestEnrollment,
    proposal: CheckedProposal,
    now: Date,
    ids: Ids,
  ): Promise<void> {
    const { plan, replaced, proposed } = proposal;
    try {
      const moved = await this.#store.moveSessions(
        tx,
        plan.moves.map(({ sessionId, toDate, startTimeLocal, startsAt, endsAt }) => ({
          sessionId,
          dateLocal: toDate,
          startTimeLocal,
          startsAt,
          endsAt,
        })),
      );
      if (moved !== plan.moves.length) {
        throw new Error('timeRequests.accept: a session read under its lock did not move');
      }
    } catch (error: unknown) {
      if (
        isExclusionViolation(error, 'sessions_teacher_no_overlap') ||
        isExclusionViolation(error, 'sessions_student_no_overlap')
      ) {
        throw this.#slotTaken(ids, proposed.id, 'sessions_overlap');
      }
      throw error;
    }
    for (const { sessionId, reason } of plan.kept) {
      if (reason === 'outside_month') {
        // §C1 13: the hard guard's refusal, logged for the administrator.
        (this.#dependencies.log.warn ?? this.#dependencies.log.info).call(
          this.#dependencies.log,
          { ...ids, sessionId, reason: 'outside_month' },
          'A swap kept a session at its old time: its new date is outside its month',
        );
      }
    }
    if (
      !(await this.#store.replaceTime(tx, replaced.id, { at: now, heldUntilAt: plan.heldUntilAt }))
    ) {
      throw new Error(
        'timeRequests.accept: a current weekly time read under its lock did not move',
      );
    }
    // After the replacement, so the one-per-day index reads the kept days only (rule 95).
    await this.#store.insertTimes(tx, enrollment.id, [
      { slotId: proposed.id, dayOfWeek: proposed.dayOfWeek, position: replaced.position },
    ]);
    // Q-d1 (a) (§H 52 (2)): the booking's first time follows the swap.
    if (enrollment.slotId === replaced.slotId) {
      if (!(await this.#store.moveFirstTime(tx, enrollment.id, replaced.slotId, proposed.id))) {
        throw new Error(
          'timeRequests.accept: the first weekly time read under its lock did not move',
        );
      }
    }
    this.#dependencies.log.info(
      {
        ...ids,
        fromSlotId: replaced.slotId,
        toSlotId: proposed.id,
        heldUntilAt: plan.heldUntilAt?.toISOString() ?? null,
        reason: 'time_swapped',
      },
      'A swap replaced a weekly time',
    );
  }

  // ---- the return (§H 67) ---------------------------------------------------------------------

  /**
   * §H 67 (B-MW lane h; runs/b-mw/lane-h/return-request-plan.md): the student's return from an
   * accepted next-month swap to the time it replaced. kernel.md's order (T042's row as amended):
   * `users` (both), the two slots (the old one proposed, the swap's new one), `programmes`,
   * `enrollments`, then the swap's row; under them the student alone, the swap's switch, one open
   * request, the count and the wait, the cut-off, and the swap still returnable.
   */
  async #sendReturn(
    tx: Transaction,
    seen: RequestEnrollment,
    userId: string,
    input: Omit<TimeRequestSendNextInput, 'idempotencyKey'>,
    { terms, nextTerms, ids, live }: ReturnContext & { readonly nextTerms: NextTerms },
  ): Promise<TimeRequestOutput> {
    const swapId = input.returnsRequestId;
    const swapSeen = swapId === undefined ? null : await this.#store.requestOf(tx, swapId);
    await this.#lockParties(tx, seen, [
      input.proposedSlotId,
      ...(swapSeen === null ? [] : [swapSeen.proposedSlotId]),
    ]);
    const { enrollment, party } = await this.#lockedEnrollment(tx, seen.id, userId, ids);
    if (swapId !== undefined) await this.#store.lockRows(tx, 'enrollment_time_requests', [swapId]);
    if (party !== 'student') throw this.#refused(ids, 'next_return_student_only');
    if (!(await this.#swapEnabled())) throw this.#refused(ids, 'feature_off');
    if ((await this.#store.openRequestOf(tx, enrollment.id)) !== null) {
      throw this.#refused(ids, 'time_request_open');
    }
    const now = await this.#clock(tx);
    await this.#waitPassed(tx, enrollment.id, party, terms, now, ids);
    const section = await this.#nextOpen(tx, enrollment, nextTerms, now, ids, true);
    const { swap } = await this.#returnChecked(tx, enrollment, ids, {
      returnsRequestId: swapId,
      proposedSlotId: input.proposedSlotId,
      window: section.window,
      terms: nextTerms,
    });
    const paused = await this.#store.suspended(tx, enrollment.id);
    const requestId = await this.#store.insertRequest(tx, {
      enrollmentId: enrollment.id,
      sentBy: party,
      kind: 'next_return',
      replacedEnrollmentSlotId: null,
      proposedSlotId: input.proposedSlotId,
      returnsRequestId: swap.id,
      // Open until the renewal opens, as every next-month request (DEC-124).
      answerDueAt: null,
      pausedAt: paused ? now : null,
      createdAt: now,
    });
    this.#dependencies.log.info(
      { ...ids, requestId, kind: 'next_return', returnsRequestId: swap.id, paused, reason: 'sent' },
      'A time request was sent',
    );
    await this.#tellOther(tx, enrollment, party, live);
    return this.#answered(tx, enrollment, requestId, terms, live);
  }

  /**
   * §H 67: the teacher's accept of a return, under `#lockedRequest`'s locks (the swap's row and both
   * slots among them), the swap read again: it undone (`returned_by_request`), the old time taken back
   * if marked leaving, the return closed `accepted`. Its new time is freed by the undo (occupancy and
   * the opening leave undone rows out).
   */
  async #acceptReturn(
    tx: Transaction,
    enrollment: RequestEnrollment,
    request: TimeRequestRow,
    { terms, ids, now, live }: ReturnContext & { readonly now: Date },
  ): Promise<TimeRequestOutput> {
    const nextTerms = await this.#nextTerms();
    const section = await this.#nextOpen(tx, enrollment, nextTerms, now, ids, false);
    const { swap, old } = await this.#returnChecked(tx, enrollment, ids, {
      returnsRequestId: request.returnsRequestId ?? undefined,
      proposedSlotId: request.proposedSlotId,
      window: section.window,
      terms: nextTerms,
    });
    await this.#undoNextChanges(
      tx,
      [
        {
          requestId: swap.id,
          kind: 'next_swap',
          replacedSlotId: old.id,
          proposedSlotId: swap.proposedSlotId,
        },
      ],
      now,
      ids,
      RETURN_CAUSE,
    );
    const current = await this.#store.currentTimes(tx, enrollment.id);
    const leavesAt = current.find(({ slotId }) => slotId === old.id)?.leavesAt ?? null;
    if (leavesAt !== null) {
      await this.#store.markLeaving(tx, enrollment.id, {
        slotIds: current
          .filter(({ slotId, leavesAt: at }) => at !== null && slotId !== old.id)
          .map(({ slotId }) => slotId),
        at: leavesAt,
      });
    }
    await this.#close(tx, request, { state: 'accepted', cause: 'accepted', at: now });
    this.#dependencies.log.info(
      { ...ids, kind: 'next_return', returnsRequestId: swap.id, reason: 'accepted' },
      'A time request was accepted',
    );
    return this.#answered(tx, enrollment, request.id, terms, live);
  }

  /**
   * §H 67: the swap a return names, read under the locks: this enrollment's accepted `next_swap`, not
   * undone (a removal of its new time undoes it: `next_return_not_returnable`); the return proposes
   * its old time (`swap_time_not_offered`), still one of the teacher's active times
   * (`swap_time_not_offered`) and used by no other enrollment, hold or request in the next month
   * (`SLOT_TAKEN`).
   */
  async #returnChecked(
    tx: Transaction,
    enrollment: RequestEnrollment,
    ids: Ids,
    proposal: {
      readonly returnsRequestId: string | undefined;
      readonly proposedSlotId: string;
      readonly window: NextMonthWindow;
      readonly terms: NextTerms;
    },
  ): Promise<{ readonly swap: TimeRequestRow; readonly old: SlotRow }> {
    const swap =
      proposal.returnsRequestId === undefined
        ? null
        : await this.#store.requestOf(tx, proposal.returnsRequestId);
    if (
      swap === null ||
      swap.enrollmentId !== enrollment.id ||
      swap.kind !== 'next_swap' ||
      swap.state !== 'accepted' ||
      swap.undoneAt !== null ||
      swap.replacedSlotId === null
    ) {
      throw this.#refused(ids, 'next_return_not_returnable');
    }
    if (proposal.proposedSlotId !== swap.replacedSlotId) {
      throw this.#refused(ids, 'swap_time_not_offered');
    }
    const slots = await this.#slotsOf(tx, enrollment);
    const old = slots.get(swap.replacedSlotId);
    if (old === undefined || !old.isActive) throw this.#refused(ids, 'swap_time_not_offered');
    const { times } = await this.#nextTimes(tx, enrollment, slots, false);
    const kept = times
      .filter(({ slotId }) => slotId !== swap.proposedSlotId)
      .map(({ slotId }) => this.#slotOf(slots, slotId));
    const use = (
      await this.#nextUses(tx, enrollment, [old], kept, proposal.window, proposal.terms)
    ).get(old.id);
    if (use !== 'free') throw this.#useRefused(ids, old.id, use);
    return { swap, old };
  }

  // ---- the next month's steps (006:T042) ------------------------------------------------------

  async #nextTerms(): Promise<NextTerms> {
    const { settings } = this.#dependencies;
    const [sectionDays, cutoffHours, cap, leadHours] = await Promise.all([
      settings.read(NEXT_MONTH_SETTINGS.sectionDays, nextMonthSectionDays),
      settings.read(NEXT_MONTH_SETTINGS.cutoffHours, timeWindowHours),
      settings.read(WEEKLY_TIMES_CAP_SETTING.recitation, weeklyTimesCap),
      settings.read(FIRST_SESSION_LEAD_SETTING, firstSessionLeadHours),
    ]);
    return { sectionDays, cutoffHours, cap, leadHours };
  }

  /** A swap under `time_change_swap_enabled`; an add under the add's and the multiple times' switches. */
  async #nextKindEnabled(kind: NextKind): Promise<boolean> {
    if (kind === 'next_swap') return this.#swapEnabled();
    const { settings } = this.#dependencies;
    const switches = await Promise.all([
      settings.read(NEXT_MONTH_SETTINGS.addEnabled, programmeEnabled),
      settings.read(MULTIPLE_WEEKLY_TIMES_SETTING, programmeEnabled),
    ]);
    return switches.every((on) => on === 1);
  }

  /** The section's source and window: a recitation subscription renewing, with a session held. */
  async #nextSection(
    tx: Transaction,
    enrollment: RequestEnrollment,
    terms: NextTerms,
  ): Promise<NextSection | null> {
    if (!isSubscription(enrollment)) return null;
    const source = await this.#store.renewalSource(tx, enrollment.id);
    if (!renewsMonthly(source)) return null;
    const window = nextMonthWindowOf(await this.#store.sessionsOf(tx, enrollment.id), terms);
    return window === null ? null : { source, window };
  }

  /** The section shown now (`next_month_not_open`), and before the cut-off when `sending`. */
  async #nextOpen(
    tx: Transaction,
    enrollment: RequestEnrollment,
    terms: NextTerms,
    now: Date,
    ids: Ids,
    sending: boolean,
  ): Promise<NextSection> {
    const section = await this.#nextSection(tx, enrollment, terms);
    if (section === null) throw this.#refused(ids, 'next_month_not_open');
    const state = nextMonthStateOf(section.window, now);
    if (state === 'before') throw this.#refused(ids, 'next_month_not_open');
    if (sending && state === 'past_cutoff') throw this.#refused(ids, 'next_month_cutoff_passed');
    return section;
  }

  /**
   * The current times; the next month's carried, the current with the accepted requests applied;
   * `times`, those the student did not take out (§H 59 (1)), and `leaving`, the ones he did.
   */
  async #nextTimes(
    tx: Transaction,
    enrollment: RequestEnrollment,
    slots: ReadonlyMap<string, SlotRow>,
    materialize: boolean,
  ): Promise<{
    readonly current: readonly EnrollmentTime[];
    readonly carried: readonly NextTime[];
    readonly times: readonly NextTime[];
    readonly leaving: readonly string[];
    /** The accepted next-month changes applied, undone ones left out (finding 3 (a1)). */
    readonly accepted: readonly AcceptedNextRow[];
  }> {
    const [current, accepted] = await Promise.all([
      this.#currentTimes(tx, enrollment, materialize, slots),
      this.#store.acceptedNextChanges(tx, enrollment.id),
    ]);
    const asTime = ({ id, dayOfWeek, startTimeLocal }: SlotRow) => ({
      slotId: id,
      dayOfWeek,
      startTimeLocal,
    });
    const carried = nextMonthTimesOf(
      current.map(({ slotId, position }) => ({ ...asTime(this.#slotOf(slots, slotId)), position })),
      accepted.map(({ kind, replacedSlotId, proposedSlotId }) => ({
        kind,
        replacedSlotId,
        proposed: asTime(this.#slotOf(slots, proposedSlotId)),
      })),
    );
    const leaving = current.filter(({ leavesAt }) => leavesAt !== null).map(({ slotId }) => slotId);
    const times = carried.filter(({ slotId }) => !leaving.includes(slotId));
    return { current, carried, times, leaving, accepted };
  }

  /**
   * The month a time would hold in the renewal: its first occurrence the lead after the last
   * session's end (the opening's rule, `renewals.service.ts`), and the weeks after it, each resolved
   * from its own local date in the enrollment's zone and length (R-TIME-1).
   */
  #nextOccurrences(
    enrollment: RequestEnrollment,
    slot: SlotRow,
    window: NextMonthWindow,
    terms: NextTerms,
  ): readonly Occurrence[] {
    const recurring = recurringOn(enrollment, slot);
    const first = firstOccurrenceAfter(recurring, window.lastSessionEndsAt, terms.leadHours);
    return resolveOccurrences(recurring, {
      fromLocalDate: first.requestedLocalDate,
      count: SESSIONS_PER_TIME_A_MONTH,
    });
  }

  /**
   * Of `slots`, each one's use in the next month: another hold, enrollment or open request on it from
   * its first date (`SLOT_TAKEN`, booking's occupancy), or one of its occurrences on the student's or
   * the teacher's other sessions and reserved times, or on a weekly time of another programme of the
   * student (the booking's overlap check), read once.
   * 006:T048: or, for one shorter than the sessions, minutes after it the teacher's week does not
   * leave free beside `kept`, the enrollment's other times of that month.
   */
  async #nextUses(
    tx: Transaction,
    enrollment: RequestEnrollment,
    slots: readonly SlotRow[],
    kept: readonly SlotRow[],
    window: NextMonthWindow,
    terms: NextTerms,
  ): Promise<ReadonlyMap<string, NextUse>> {
    const reads = this.#occupancyReads();
    const uses = new Map<string, NextUse>();
    const months = new Map(
      slots.map((slot) => [slot.id, this.#nextOccurrences(enrollment, slot, window, terms)]),
    );
    // One at a time on the one transaction: a teacher's regular times are few.
    for (const slot of slots.toSorted((one, other) => (one.id < other.id ? -1 : 1))) {
      const first = months.get(slot.id)?.[0];
      if (first === undefined) continue;
      const at = { ...reads, now: new Date(first.startsAt) };
      if (await this.#store.slotTaken(tx, slot.id, enrollment.id, at))
        uses.set(slot.id, 'slot_taken');
    }
    const rest = slots.filter(({ id }) => !uses.has(id));
    const occurrences = rest.flatMap(({ id }) => months.get(id) ?? []);
    if (occurrences.length === 0) return uses;
    const busy = await this.#store.busyBetween(
      tx,
      { studentUserId: enrollment.studentUserId, teacherUserId: enrollment.teacherUserId },
      {
        from: new Date(Math.min(...occurrences.map(({ startsAt }) => Date.parse(startsAt)))),
        to: new Date(Math.max(...occurrences.map(({ endsAt }) => Date.parse(endsAt)))),
      },
      enrollment.id,
    );
    const stretch = await this.#stretchFrom(tx, enrollment, rest);
    for (const slot of rest) {
      const weeks = months.get(slot.id) ?? [];
      const at = new Date(weeks[0]?.startsAt ?? window.lastSessionEndsAt);
      uses.set(
        slot.id,
        !stretch({ slot, own: [...kept, slot], weeks, at })
          ? 'cannot_stretch'
          : overlapsAny(weeks, busy)
            ? 'sessions_overlap'
            : 'free',
      );
    }
    return uses;
  }

  /** A next-month proposal (this block's head), checked under the locks. */
  async #nextProposalChecked(
    tx: Transaction,
    enrollment: RequestEnrollment,
    ids: Ids,
    proposal: {
      readonly kind: NextKind;
      readonly replacedSlotId: string | undefined;
      readonly proposedSlotId: string;
      readonly window: NextMonthWindow;
      readonly terms: NextTerms;
      readonly materialize: boolean;
      /** 006:T048: a new or edited proposal (`#proposalChecked`). */
      readonly sending: boolean;
    },
  ): Promise<{ readonly replaced: EnrollmentTime | null; readonly proposed: SlotRow }> {
    const slots = await this.#slotsOf(tx, enrollment);
    const { current, times, leaving } = await this.#nextTimes(
      tx,
      enrollment,
      slots,
      proposal.materialize,
    );
    let replaced: EnrollmentTime | null = null;
    if (proposal.kind === 'next_swap') {
      // A swap replaces one of the enrollment's own times the next month still has.
      const kept = times.some(({ slotId }) => slotId === proposal.replacedSlotId);
      replaced = kept
        ? (current.find(({ slotId }) => slotId === proposal.replacedSlotId) ?? null)
        : null;
      if (replaced === null) throw this.#refused(ids, 'time_not_held');
    } else if (times.length >= proposal.terms.cap) {
      throw this.#refused(ids, 'weekly_times_above_cap');
    }
    const proposed = slots.get(proposal.proposedSlotId);
    if (
      proposed === undefined ||
      !proposed.isActive ||
      times.some(({ slotId }) => slotId === proposed.id) ||
      leaving.includes(proposed.id) ||
      (proposal.sending && (await this.#stretchable(enrollment, [proposed])).length === 0)
    ) {
      throw this.#refused(ids, 'swap_time_not_offered');
    }
    if (proposed.timezone !== enrollment.timezone) {
      throw this.#refused(ids, 'weekly_times_mixed_zones');
    }
    // §C1 10: the replaced time's day counts as free.
    if (
      times.some(
        ({ slotId, dayOfWeek }) =>
          slotId !== proposal.replacedSlotId && dayOfWeek === proposed.dayOfWeek,
      )
    ) {
      throw this.#refused(ids, 'weekly_times_same_day');
    }
    const kept = times
      .filter(({ slotId }) => slotId !== proposal.replacedSlotId)
      .map(({ slotId }) => this.#slotOf(slots, slotId));
    const use = (
      await this.#nextUses(tx, enrollment, [proposed], kept, proposal.window, proposal.terms)
    ).get(proposed.id);
    if (use !== 'free') throw this.#useRefused(ids, proposed.id, use);
    return { replaced, proposed };
  }

  /** The price in numbers at the package's price now (FR-778); null on a package that is gone. */
  async #nextPrices(
    tx: Transaction,
    source: RenewalSource,
    nextTimes: number,
    reader: SectionReader,
  ): Promise<Pick<TimeRequestNextMonthOutput, 'current' | 'next'>> {
    const pkg = await this.#store.packageOf(tx, source.teacherUserId, source.packageId);
    if (pkg === null || !pkg.isProgramme || pkg.track !== 'recitation' || nextTimes === 0) {
      return { current: null, next: null };
    }
    const minutes = sessionLengthMinutes.parse(source.durationMinutes);
    const price_piasters = priceForLength(pkg.prices, minutes);
    const endedCount = offerSessionCountOf(source.snapshotSessionCount, source.assessmentKind);
    const nextCount = nextSessionCountOf(nextTimes);
    const quoted = await this.#quotedMonths(tx, source, pkg.usdPrices, {
      minutes,
      endedCount,
      nextCount,
      reader,
    });
    if (quoted !== null) return quoted;
    return {
      current: {
        sessionCount: endedCount,
        total_piasters: programmeOfferAmounts(price_piasters, endedCount).total_piasters,
      },
      next: {
        sessionCount: nextCount,
        sessionPrice_piasters: price_piasters,
        total_piasters: programmeOfferAmounts(price_piasters, nextCount).total_piasters,
      },
    };
  }

  /**
   * 006:T060 (FR-808): the two months from the enrollment's quote, each side reading its own: the
   * student their amounts, the teacher their expected share in pounds. Null with no quote.
   */
  async #quotedMonths(
    tx: Transaction,
    source: RenewalSource,
    usdPrices: ProgrammeUsdPriceRow | null | undefined,
    of: {
      readonly minutes: SessionLengthMinutes;
      readonly endedCount: number;
      readonly nextCount: number;
      readonly reader: SectionReader;
    },
  ): Promise<Pick<TimeRequestNextMonthOutput, 'current' | 'next'> | null> {
    const { settings, quotes } = this.#dependencies;
    if (quotes === undefined) return null;
    const { minutes, endedCount, nextCount, reader } = of;
    const isStudent = reader.userId === source.studentUserId;
    // The rate a renewal opened now would take (`createRenewals`).
    const nextRatePercent = await settings.read(TEACHER_SHARE_SETTING, teacherSharePercent);
    const months = await nextMonthOf(tx, quotes, {
      enrollmentId: source.enrollmentId,
      studentUserId: source.studentUserId,
      claim: isStudent ? reader.claim : null,
      usdPrices,
      minutes,
      nextCount,
      currentRatePercent: source.teacherSharePercent ?? nextRatePercent,
      nextRatePercent,
    });
    if (months === null) return null;
    const shown = ({ priced, expectedShare_piasters }: NextMonthSide) =>
      isStudent
        ? {
            total_piasters: worthOf(priced),
            total: { currency: priced.currency, amount_minor: priced.total.amount_minor },
          }
        : { total_piasters: expectedShare_piasters, expectedShare_piasters };
    const next = shown(months.next);
    const { currency, unit } = months.next.priced;
    return {
      current: { sessionCount: endedCount, ...shown(months.current) },
      next: {
        ...next,
        sessionCount: nextCount,
        sessionPrice_piasters: perSession(next.total_piasters, nextCount),
        ...(isStudent ? { unit: { currency, amount_minor: unit.amount_minor } } : {}),
      },
    };
  }

  /**
   * Finding 3 (a1) (owner-decisions §H 63 (1); ERD §15 rule 105): each accepted next-month change whose
   * time the student took out undone at `now`, read under the enrollment's lock and written guarded;
   * one line each of ids and the cause. Not a request: nothing is counted.
   */
  async #undoNextChanges(
    tx: Transaction,
    changes: readonly AcceptedNextRow[],
    now: Date,
    ids: Ids,
    cause: TimeRequestUndoCause,
  ): Promise<void> {
    for (const { requestId, kind, proposedSlotId } of changes) {
      if (!(await this.#store.undoNextChange(tx, requestId, { at: now, cause }))) {
        throw new Error(
          'timeRequests.nextLeaving: an accepted change read under its lock did not move',
        );
      }
      this.#dependencies.log.info(
        {
          ...ids,
          requestId,
          kind,
          slotId: proposedSlotId,
          cause,
          reason: 'next_change_undone',
        },
        'The student undid an accepted next-month change',
      );
    }
  }

  /** Finding 3 (a1): the undone next-month changes as both parties see them. */
  async #undoneOf(
    tx: Transaction,
    enrollment: RequestEnrollment,
    slots: ReadonlyMap<string, SlotRow>,
  ): Promise<NonNullable<TimeRequestNextMonthOutput['undone']>> {
    const rows = await this.#store.undoneNextChanges(tx, enrollment.id);
    return rows.map(({ requestId, kind, replacedSlotId, proposedSlotId, undoneAt, cause }) => ({
      requestId,
      kind,
      replaced: replacedSlotId === null ? null : timeOf(this.#slotOf(slots, replacedSlotId)),
      proposed: timeOf(this.#slotOf(slots, proposedSlotId)),
      undoneAt: undoneAt.toISOString(),
      cause,
    }));
  }

  async #close(tx: Transaction, request: TimeRequestRow, close: TimeRequestClose): Promise<void> {
    if (!(await this.#store.closeRequest(tx, request.id, close))) {
      throw new Error('timeRequests: an open request read under its lock did not close');
    }
  }

  /**
   * 005:T054 (SRS DEC-201): the push of a request just sent, to the party who must answer it, on the
   * request's own list. Both accounts are held by `#lockParties`, so its row waits for nothing.
   */
  async #tellOther(
    tx: Transaction,
    enrollment: RequestEnrollment,
    sentBy: TimeRequestSender,
    live: Live,
  ): Promise<void> {
    await onList(tx, live, async () =>
      this.#dependencies.notices?.record(tx, {
        userId: sentBy === 'student' ? enrollment.teacherUserId : enrollment.studentUserId,
        type: 'time_request_received',
        payload: { enrollmentId: enrollment.id },
      }),
    );
  }

  /** The request as both parties see it, and `enrollment` to both after the commit. */
  async #answered(
    tx: Transaction,
    enrollment: RequestEnrollment,
    requestId: string,
    terms: RequestTerms,
    live: Live,
  ): Promise<TimeRequestOutput> {
    const request = await this.#store.requestOf(tx, requestId);
    if (request === null)
      throw new Error('timeRequests: a request written on this transaction is gone');
    live.afterCommit([enrollment.studentUserId, enrollment.teacherUserId], {
      type: 'enrollment',
      enrollmentId: enrollment.id,
    });
    return { request: await this.#viewOf(tx, enrollment, request, terms) };
  }

  async #viewOf(
    tx: Transaction,
    enrollment: RequestEnrollment,
    request: TimeRequestRow,
    terms: RequestTerms,
  ): Promise<TimeRequestView> {
    const slots = await this.#slotsOf(tx, enrollment);
    const proposed = this.#slotOf(slots, request.proposedSlotId);
    const replaced = request.replacedSlotId === null ? null : slots.get(request.replacedSlotId);
    // §H 67: a return frees its swap's new time.
    const returned =
      request.returnsRequestId === null
        ? null
        : await this.#store.requestOf(tx, request.returnsRequestId);
    return {
      id: request.id,
      enrollmentId: request.enrollmentId,
      kind: request.kind,
      sentBy: request.sentBy,
      state: request.state,
      replaced: replaced === undefined || replaced === null ? null : timeOf(replaced),
      proposed: timeOf(proposed),
      answerDueAt: request.answerDueAt?.toISOString() ?? null,
      pausedAt: request.pausedAt?.toISOString() ?? null,
      graceEndsAt: this.#graceEndOf(request, terms).toISOString(),
      createdAt: request.createdAt.toISOString(),
      closedAt: request.closedAt?.toISOString() ?? null,
      proposedActive: proposed.isActive,
      ...(request.kind === 'next_return'
        ? {
            freed: returned === null ? null : timeOf(this.#slotOf(slots, returned.proposedSlotId)),
          }
        : {}),
    };
  }

  /** The administrator's request: read, its enrollment's and its own rows locked, read again. */
  async #adminLocked(
    tx: Transaction,
    adminId: string,
    requestId: string,
  ): Promise<{
    readonly request: TimeRequestRow;
    readonly enrollment: RequestEnrollment;
    readonly ids: Ids;
  }> {
    const ids: Ids = { adminId, requestId };
    const seen = await this.#store.requestOf(tx, requestId);
    if (seen === null) throw this.#notFound(ids);
    await this.#store.lockRows(tx, 'enrollments', [seen.enrollmentId]);
    await this.#store.lockRows(tx, 'enrollment_time_requests', [requestId]);
    const [request, enrollment] = await Promise.all([
      this.#store.requestOf(tx, requestId),
      this.#store.enrollmentOf(tx, seen.enrollmentId),
    ]);
    if (request === null || enrollment === null) throw this.#notFound(ids);
    return { request, enrollment, ids: { ...ids, enrollmentId: enrollment.id } };
  }

  #swept(ids: Ids, action: SweepAction): SweepAction {
    this.#dependencies.log.info({ ...ids, reason: action }, 'A time request was swept');
    return action;
  }

  #notFound(ids: Ids): DomainError {
    this.#dependencies.log.info({ ...ids, reason: 'not_found' }, 'A time request was refused');
    return markRefusalLogged(new DomainError('NOT_FOUND'));
  }

  /** 006:T048: the minutes after the proposed time are not free, with its id. */
  #cannotStretch(ids: Ids, slotId: string): DomainError {
    return this.#refused({ ...ids, slotId }, 'time_cannot_stretch', [
      { path: 'slotId', code: slotId },
    ]);
  }

  /** Why the next month cannot use a time. */
  #useRefused(ids: Ids, slotId: string, use: Exclude<NextUse, 'free'> | undefined): DomainError {
    return use === 'cannot_stretch'
      ? this.#cannotStretch(ids, slotId)
      : this.#slotTaken(ids, slotId, use ?? 'slot_taken');
  }

  #slotTaken(ids: Ids, slotId: string, reason: 'slot_taken' | 'sessions_overlap'): DomainError {
    this.#dependencies.log.info({ ...ids, slotId, reason }, 'A time request was refused');
    return markRefusalLogged(
      new DomainError('SLOT_TAKEN', undefined, { details: [{ path: 'slotId', code: slotId }] }),
    );
  }

  #refused(ids: Ids, refusal: Refusal, more: readonly FieldIssue[] = []): DomainError {
    this.#dependencies.log.info({ ...ids, reason: refusal }, 'A time request was refused');
    return markRefusalLogged(
      new DomainError('CONFLICT', undefined, {
        details: [{ path: 'cause', code: refusal }, ...more],
      }),
    );
  }
}

/** The user surface's requests and the sweep over `dependencies` (this file's head). */
export function createTimeRequests(
  dependencies: TimeRequestDependencies & {
    readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  },
): TimeRequestServices & TimeRequestSweep {
  const requests = new TimeRequests(dependencies);
  return {
    send: (userId, input, live) => requests.send(userId, input, live),
    edit: (userId, input, live) => requests.edit(userId, input, live),
    withdraw: (userId, input, live) => requests.withdraw(userId, input, live),
    accept: (userId, input, live) => requests.accept(userId, input, live),
    refuse: (userId, input, live) => requests.refuse(userId, input, live),
    get: (userId, input) => requests.get(userId, input),
    options: (userId, input) => requests.options(userId, input),
    sendNext: (userId, input, live) => requests.sendNext(userId, input, live),
    nextOptions: (userId, input) => requests.nextOptions(userId, input),
    nextMonth: (userId, input, claim) => requests.nextMonth(userId, input, claim),
    nextLeaving: (userId, input, claim) => requests.nextLeaving(userId, input, claim),
    sweep: (pageSize) => requests.sweep(pageSize),
    step: (requestId) => requests.step(requestId),
  };
}

/** The administrator's cancel and return over `dependencies`, keyed on the call's transaction. */
export function createTimeRequestAdmin(
  dependencies: TimeRequestDependencies & {
    readonly idempotency: Pick<IdempotencyService<Transaction>, 'runOn'>;
  },
): TimeRequestAdmin {
  const requests = new TimeRequests(dependencies);
  const read = createAdminTimeRequestsRead({
    log: dependencies.log,
    settings: dependencies.settings,
  });
  return {
    timeRequests: (tx, adminId, input) => read.timeRequests(tx, adminId, input),
    cancelTimeRequest: (tx, adminId, input, live) =>
      requests.cancelTimeRequest(tx, adminId, input, live),
    returnTimeRequest: (tx, adminId, input, live) =>
      requests.returnTimeRequest(tx, adminId, input, live),
  };
}
