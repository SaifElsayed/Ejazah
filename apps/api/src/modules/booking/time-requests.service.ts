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
// `partiesBusyBetween`, `overlapsAny`; the reviewer's addition of 2026-12-03), `SLOT_TAKEN` with the
// proposed slot's id. Each refusal writes nothing and logs one line of ids and its reason.
//
// THE WINDOW (DEC-125). `answer_due_at` is the send plus `time_request_answer_hours`; while a
// `teacher_suspended` or `student_suspended` case is open on the enrollment the window is paused
// (`paused_at`, no due instant) and the sweep restarts it in full on the restore. An answer while
// paused is `time_request_paused`; after the window, `time_request_expired` (the sweep closes it).
// The sender edits within `time_request_grace_minutes` (`time_request_grace_passed` after) and
// withdraws at any time, uncounted within the grace minutes and counted after.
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
  TimeRequestOptionsInput,
  TimeRequestOptionsOutput,
  TimeRequestOutput,
  TimeRequestSendInput,
  TimeRequestTime,
  TimeRequestView,
} from '@ijazah/contracts';
import type {
  EnrollmentsCancelTimeRequestInput,
  EnrollmentsReturnTimeRequestInput,
  EnrollmentsTimeRequestActionOutput,
} from '@ijazah/contracts/admin';
import { addHours, addMinutes, type LocalDate, localDateIn, type TimeZoneId } from '@ijazah/time';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import { isExclusionViolation } from '../../platform/db/db-errors.js';
import { type LockedTable, lockRows } from '../../platform/db/row-lock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { DomainError, type FieldIssue } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { LivePublisher } from '../../platform/live/live-publisher.js';
import {
  programmeEnabled,
  timeRequestCount,
  timeRequestGraceMinutes,
  timeRequestWaitDays,
  timeWindowHours,
} from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { type SlotRow, teacherSlotsOf } from '../catalog/index.js';
import { openCaseOf, openComplaintOf } from '../moderation/index.js';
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
  type NewEnrollmentTime,
} from './enrollment-slots.repository.js';
import { moveFirstTime } from './programmes.repository.js';
import { overlapsAny, partiesBusyBetween, type SessionsBetween } from './session-overlap.service.js';
import {
  isFreeOn,
  occupancyOf,
  type OccupancyReads,
  SLOT_RELEASE_BUFFER_SETTING,
  slotReleaseBufferWeeks,
} from './slot-occupancy.service.js';
import {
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
} from './time-requests.repository.js';
import {
  type AcceptedSwap,
  monthAnchorsOf,
  nextAllowedAt,
  type PlannedSession,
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

/** The two suspensions that pause a request's window (DEC-125). */
const SUSPENSIONS = ['teacher_suspended', 'student_suspended'] as const;

/** A programme's states in which its enrollment is a subscription (§C1 9). */
const SUBSCRIBED_STATES: ReadonlySet<string> = new Set(['active', 'paused']);

/** Every refusal's cause (the contract's `timeRequestRefusal`, `timeRequestAdminRefusal`). */
type Refusal =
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
  | 'time_request_not_counted';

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
  insertTimes(
    tx: Transaction,
    enrollmentId: string,
    times: readonly NewEnrollmentTime[],
  ): Promise<void>;
  /** Every slot of the teacher, active or not (catalog's entry). */
  teacherSlots(tx: Transaction, teacherUserId: string): Promise<readonly SlotRow[]>;
  /** Whether another hold, enrollment or open request uses the slot now (booking's occupancy). */
  slotTaken(
    tx: Transaction,
    slotId: string,
    exceptEnrollmentId: string,
    reads: OccupancyReads & { readonly now: Date },
  ): Promise<boolean>;
  /** The parties' sessions and reserved times in a window (the booking's overlap read). */
  busyBetween: SessionsBetween;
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
  insertTimes: insertEnrollmentTimes,
  teacherSlots: teacherSlotsOf,
  slotTaken: slotTakenExcept,
  busyBetween: partiesBusyBetween,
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
}

type Live = Pick<LivePublisher, 'afterCommit'>;

/** `programme.timeRequests.*` on the user surface. */
export interface TimeRequestServices {
  send(userId: string, input: TimeRequestSendInput, live: Live): Promise<TimeRequestOutput>;
  edit(userId: string, input: TimeRequestEditInput, live: Live): Promise<TimeRequestOutput>;
  withdraw(userId: string, input: TimeRequestActionInput, live: Live): Promise<TimeRequestOutput>;
  accept(userId: string, input: TimeRequestActionInput, live: Live): Promise<TimeRequestOutput>;
  refuse(userId: string, input: TimeRequestActionInput, live: Live): Promise<TimeRequestOutput>;
  get(userId: string, input: TimeRequestGetInput): Promise<TimeRequestGetOutput>;
  options(userId: string, input: TimeRequestOptionsInput): Promise<TimeRequestOptionsOutput>;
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
}

/** What one sweep step did to an open request. */
export type SweepAction =
  | 'none'
  | 'paused'
  | 'restarted'
  | 'expired'
  | 'closed_enrollment_ended'
  | 'closed_time_inactive';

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
}

/** A proposal, read and checked under the locks. */
interface CheckedProposal {
  readonly replaced: EnrollmentTime;
  readonly replacedSlot: SlotRow;
  readonly proposed: SlotRow;
  readonly slots: ReadonlyMap<string, SlotRow>;
  readonly plan: SwapPlan;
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

const isSubscription = (enrollment: RequestEnrollment): boolean =>
  enrollment.status === 'confirmed' &&
  enrollment.programmeState !== null &&
  SUBSCRIBED_STATES.has(enrollment.programmeState);

class TimeRequests implements TimeRequestServices, TimeRequestAdmin, TimeRequestSweep {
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
        this.#subscribed(enrollment, ids);
        const proposal = await this.#proposalChecked(tx, enrollment, ids, {
          replacedSlotId: this.#replacedSlotOf(request),
          proposedSlotId: input.proposedSlotId,
          cutAt: new Date(addHours(now, terms.swapStartHours)),
          now,
          materialize: false,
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
        await this.#close(tx, request, { state: 'withdrawn', at: now, isCounted });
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
        const { enrollment, request, ids, now } = await this.#answerable(tx, input.requestId, userId);
        await this.#close(tx, request, { state: 'refused', at: now });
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
        const { enrollment, request, ids, now } = await this.#answerable(tx, input.requestId, userId);
        this.#subscribed(enrollment, ids);
        const cutAt = new Date(addHours(now, terms.swapStartHours));
        const unlocked = await this.#proposalChecked(tx, enrollment, ids, {
          replacedSlotId: this.#replacedSlotOf(request),
          proposedSlotId: request.proposedSlotId,
          cutAt,
          now,
          materialize: false,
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
        });
        await this.#applySwap(tx, enrollment, proposal, now, ids);
        await this.#close(tx, request, { state: 'accepted', at: now });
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
        open: open === null ? null : await this.#viewOf(tx, enrollment, open, terms),
        nextAllowedAt: next?.toISOString() ?? null,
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
      const candidates = [...slots.values()].filter(
        (slot) =>
          slot.isActive &&
          !currentIds.has(slot.id) &&
          slot.timezone === enrollment.timezone &&
          !otherDays.has(slot.dayOfWeek),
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
      const clear = await this.#clearOfParties(
        tx,
        enrollment,
        facts.sessions,
        plans.map(({ plan }) => plan),
      );
      const offered = plans.filter((_, index) => clear[index]).map(({ slot }) => slot);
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
        const { request, enrollment, ids } = await this.#adminLocked(keyed, adminId, input.requestId);
        if (request.state !== 'open') throw this.#refused(ids, 'time_request_not_open');
        const now = await this.#clock(keyed);
        // §C3 23: the administrator's cancel frees the proposed time; it stays counted (a return is
        // the administrator's other action).
        await this.#close(keyed, request, { state: 'cancelled', at: now });
        this.#dependencies.log.info(
          { ...ids, reason: 'cancelled_by_admin' },
          'A time request was cancelled',
        );
        live.afterCommit([enrollment.studentUserId, enrollment.teacherUserId], {
          type: 'enrollment',
          enrollmentId: enrollment.id,
        });
        return { requestId: request.id, enrollmentId: enrollment.id, state: 'cancelled', returned: false };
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
        const { request, enrollment, ids } = await this.#adminLocked(keyed, adminId, input.requestId);
        if (request.state === 'open') throw this.#refused(ids, 'time_request_open');
        if (request.returnedAt !== null) throw this.#refused(ids, 'time_request_returned');
        if (!request.isCounted) throw this.#refused(ids, 'time_request_not_counted');
        const now = await this.#clock(keyed);
        const moved = await this.#store.returnRequest(keyed, request.id, {
          adminId,
          reason: input.reason,
          at: now,
        });
        if (!moved) throw new Error('enrollments.returnTimeRequest: a request read under its lock did not move');
        this.#dependencies.log.info(
          { ...ids, reason: 'returned_by_admin' },
          'A time request was returned to its sender’s count',
        );
        live.afterCommit([enrollment.studentUserId, enrollment.teacherUserId], {
          type: 'enrollment',
          enrollmentId: enrollment.id,
        });
        return { requestId: request.id, enrollmentId: enrollment.id, state: request.state, returned: true };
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
        await this.#close(tx, request, { state: 'refused', at: now });
        return this.#swept(ids, 'closed_enrollment_ended');
      }
      const proposed = (await this.#store.teacherSlots(tx, enrollment.teacherUserId)).find(
        ({ id }) => id === request.proposedSlotId,
      );
      if (proposed === undefined || !proposed.isActive) {
        await this.#close(tx, request, { state: 'refused', at: now });
        return this.#swept(ids, 'closed_time_inactive');
      }
      const suspended = await this.#store.suspended(tx, enrollment.id);
      if (suspended && request.pausedAt === null) {
        await this.#store.pause(tx, request.id, now);
        return this.#swept(ids, 'paused');
      }
      if (!suspended && request.pausedAt !== null) {
        await this.#store.restart(tx, request.id, new Date(addHours(now, answerHours)));
        return this.#swept(ids, 'restarted');
      }
      if (
        request.pausedAt === null &&
        request.answerDueAt !== null &&
        now.getTime() >= request.answerDueAt.getTime()
      ) {
        await this.#close(tx, request, { state: 'expired', at: now });
        return this.#swept(ids, 'expired');
      }
      return 'none';
    });
  }

  // ---- shared steps -------------------------------------------------------------------------

  get #run(): IdempotencyService<Transaction>['run'] {
    const { run } = this.#dependencies.idempotency;
    if (run === undefined) throw new Error('timeRequests: the user surface’s idempotency is not bound');
    return run.bind(this.#dependencies.idempotency);
  }

  get #runOn(): IdempotencyService<Transaction>['runOn'] {
    const { runOn } = this.#dependencies.idempotency;
    if (runOn === undefined) throw new Error('timeRequests: the administrator’s idempotency is not bound');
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
      (await this.#dependencies.settings.read(TIME_REQUEST_SETTINGS.swapEnabled, programmeEnabled)) ===
      1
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
    const ids: Ids = { userId, requestId, ...(seen === null ? {} : { enrollmentId: seen.enrollmentId }) };
    if (seen === null) throw this.#notFound(ids);
    const enrollmentSeen = await this.#partyEnrollment(tx, seen.enrollmentId, userId, ids);
    await this.#lockParties(tx, enrollmentSeen, [...slotIds, seen.proposedSlotId]);
    await this.#store.lockRows(tx, 'programmes', [enrollmentSeen.id]);
    await this.#store.lockRows(tx, 'enrollments', [enrollmentSeen.id]);
    await this.#store.lockRows(tx, 'enrollment_time_requests', [requestId]);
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
    if (request.answerDueAt === null || now.getTime() >= request.answerDueAt.getTime()) {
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
    if (slot === undefined) throw new Error('timeRequests: an enrollment time that is not its teacher’s');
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
    },
  ): Promise<CheckedProposal> {
    const slots = await this.#slotsOf(tx, enrollment);
    const current = await this.#currentTimes(tx, enrollment, proposal.materialize, slots);
    const replaced = current.find(({ slotId }) => slotId === proposal.replacedSlotId);
    if (replaced === undefined) throw this.#refused(ids, 'time_not_held');
    const proposed = slots.get(proposal.proposedSlotId);
    if (
      proposed === undefined ||
      !proposed.isActive ||
      current.some(({ slotId }) => slotId === proposed.id)
    ) {
      throw this.#refused(ids, 'swap_time_not_offered');
    }
    if (proposed.timezone !== enrollment.timezone) {
      throw this.#refused(ids, 'weekly_times_mixed_zones');
    }
    // §C1 10: the replaced time's day counts as free.
    if (current.some(({ id, dayOfWeek }) => id !== replaced.id && dayOfWeek === proposed.dayOfWeek)) {
      throw this.#refused(ids, 'weekly_times_same_day');
    }
    const reads = { ...this.#occupancyReads(), now: proposal.now };
    if (await this.#store.slotTaken(tx, proposed.id, enrollment.id, reads)) {
      throw this.#slotTaken(ids, proposed.id, 'slot_taken');
    }
    const replacedSlot = this.#slotOf(slots, replaced.slotId);
    const facts = await this.#planFacts(tx, enrollment, slots, proposal.now);
    const plan = this.#planOf(enrollment, facts, replacedSlot, proposed, proposal.cutAt);
    const [clear] = await this.#clearOfParties(tx, enrollment, facts.sessions, [plan]);
    if (clear !== true) throw this.#slotTaken(ids, proposed.id, 'sessions_overlap');
    return { replaced, replacedSlot, proposed, slots, plan };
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
      return from === undefined || to === undefined ? [] : [{ from: keyOf(from), to: keyOf(to), at }];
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
   * reserved times (the booking's check, `session-overlap.service.ts`), read once over the window
   * all the moves span. A moved session's own place now is left out of what it is checked against.
   */
  async #clearOfParties(
    tx: Transaction,
    enrollment: RequestEnrollment,
    sessions: readonly PlannedSession[],
    plans: readonly SwapPlan[],
  ): Promise<readonly boolean[]> {
    const moves = plans.flatMap(({ moves: planned }) => planned);
    if (moves.length === 0) return plans.map(() => true);
    const from = new Date(Math.min(...moves.map(({ startsAt }) => startsAt.getTime())));
    const to = new Date(Math.max(...moves.map(({ endsAt }) => endsAt.getTime())));
    const busy = await this.#store.busyBetween(
      tx,
      { studentUserId: enrollment.studentUserId, teacherUserId: enrollment.teacherUserId },
      { from, to },
    );
    const placeOf = new Map(sessions.map(({ id, startsAt, endsAt }) => [id, { startsAt, endsAt }]));
    return plans.map(({ moves: planned }) => {
      const own = planned.flatMap(({ sessionId }) => {
        const place = placeOf.get(sessionId);
        return place === undefined ? [] : [place];
      });
      const others: SessionTime[] = busy.filter(
        (time) =>
          !own.some(
            (place) =>
              place.startsAt.getTime() === time.startsAt.getTime() &&
              place.endsAt.getTime() === time.endsAt.getTime(),
          ),
      );
      return !overlapsAny(
        planned.map(({ occurrence }) => occurrence),
        others,
      );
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
    if (!(await this.#store.replaceTime(tx, replaced.id, { at: now, heldUntilAt: plan.heldUntilAt }))) {
      throw new Error('timeRequests.accept: a current weekly time read under its lock did not move');
    }
    // After the replacement, so the one-per-day index reads the kept days only (rule 95).
    await this.#store.insertTimes(tx, enrollment.id, [
      { slotId: proposed.id, dayOfWeek: proposed.dayOfWeek, position: replaced.position },
    ]);
    // Q-d1 (a) (§H 52 (2)): the booking's first time follows the swap.
    if (enrollment.slotId === replaced.slotId) {
      if (!(await this.#store.moveFirstTime(tx, enrollment.id, replaced.slotId, proposed.id))) {
        throw new Error('timeRequests.accept: the first weekly time read under its lock did not move');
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

  async #close(
    tx: Transaction,
    request: TimeRequestRow,
    close: TimeRequestClose,
  ): Promise<void> {
    if (!(await this.#store.closeRequest(tx, request.id, close))) {
      throw new Error('timeRequests: an open request read under its lock did not close');
    }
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
    if (request === null) throw new Error('timeRequests: a request written on this transaction is gone');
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
  return {
    cancelTimeRequest: (tx, adminId, input, live) =>
      requests.cancelTimeRequest(tx, adminId, input, live),
    returnTimeRequest: (tx, adminId, input, live) =>
      requests.returnTimeRequest(tx, adminId, input, live),
  };
}
