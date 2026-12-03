// 006:T045 of specs/006-programme (B-MW lane g; SRS DEC-125; FR-785; owner-decisions §C3 23, §C1
// 14; ADR 0028 D1, D3): the administrator's read of one enrollment's weekly times and every time
// request with its outcome (`enrollments.timeRequests`), on the call's transaction, with no lock (it
// decides and writes nothing).
//
// A time is `current` (no replacement), `held` (replaced, its hold after the database's clock: the
// last session on it not yet ended, hidden from other students, as `enrollmentTimes` reads it) or
// `replaced` (its hold over or never set). An enrollment with no `enrollment_slots` row books on its
// `slot_id` alone: that one current time, no row id. Every request, newest first, with its state,
// its count and an administrator's return; the proposed time's `is_active` beside it. Unknown or
// soft-deleted → NOT_FOUND, one line of ids and a reason. The rules in force beside them (SRS §3.14), the
// panel's explanation's numbers, read as the requests read them (`TIME_REQUEST_SETTINGS`' keys).
import type { EnrollmentsTimeRequestsOutput, TimeRequestCloseCause } from '@ijazah/contracts/admin';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import {
  timeRequestCount,
  timeRequestGraceMinutes,
  timeRequestWaitDays,
  timeWindowHours,
} from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { type SlotRow, teacherSlotsOf } from '../catalog/index.js';
import {
  adminTimeRequestsOf,
  allEnrollmentTimesOf,
  type RequestEnrollment,
  requestEnrollmentOf,
  type TimeRequestSender,
  type TimeRequestUndoCause,
} from './time-requests.repository.js';

/** One `enrollment_slots` row, replaced or not. */
export interface AdminTimeRow {
  readonly id: string;
  readonly slotId: string;
  readonly dayOfWeek: number;
  readonly position: number;
  readonly replacedAt: Date | null;
  readonly heldUntilAt: Date | null;
}

/** One request with the administrator's return. */
export interface AdminRequestRow {
  readonly id: string;
  readonly sentBy: TimeRequestSender;
  readonly kind: 'swap' | 'next_add' | 'next_swap' | 'next_return';
  readonly replacedSlotId: string | null;
  readonly proposedSlotId: string;
  readonly state: 'open' | 'accepted' | 'refused' | 'withdrawn' | 'expired' | 'cancelled';
  readonly answerDueAt: Date | null;
  readonly pausedAt: Date | null;
  readonly isCounted: boolean;
  readonly closedAt: Date | null;
  /** `close_cause` (§H 59 (2)); null while open, and on a row closed before it was recorded. */
  readonly closeCause: TimeRequestCloseCause | null;
  readonly returnedAt: Date | null;
  readonly returnedByAdminId: string | null;
  readonly returnReason: string | null;
  /** B-MW lane h (§H 66 (3)): the student's undo of an accepted next-month change (rule 105). */
  readonly undoneAt: Date | null;
  readonly undoCause: TimeRequestUndoCause | null;
  /** §H 67 (ERD §15 rule 106): the accepted swap a return returns from; null otherwise. */
  readonly returnsRequestId: string | null;
  readonly createdAt: Date;
}

/** What the read reads, each on the call's transaction. */
export interface AdminTimeRequestReads {
  enrollmentOf(tx: Transaction, enrollmentId: string): Promise<RequestEnrollment | null>;
  timesOf(tx: Transaction, enrollmentId: string): Promise<readonly AdminTimeRow[]>;
  requestsOf(tx: Transaction, enrollmentId: string): Promise<readonly AdminRequestRow[]>;
  teacherSlots(tx: Transaction, teacherUserId: string): Promise<readonly SlotRow[]>;
  clock(tx: Transaction): Promise<Date>;
}

export const adminTimeRequestReads: AdminTimeRequestReads = {
  enrollmentOf: requestEnrollmentOf,
  timesOf: allEnrollmentTimesOf,
  requestsOf: adminTimeRequestsOf,
  teacherSlots: teacherSlotsOf,
  clock: clockTimestamp,
};

export interface AdminTimeRequestsLog {
  info(fields: Readonly<Record<string, unknown>>, message: string): void;
}

export interface AdminTimeRequestsRead {
  timeRequests(
    tx: Transaction,
    adminId: string,
    input: { readonly enrollmentId: string },
  ): Promise<EnrollmentsTimeRequestsOutput>;
}

type Time = EnrollmentsTimeRequestsOutput['times'][number];
type Request = EnrollmentsTimeRequestsOutput['requests'][number];
type WeeklyTime = Request['proposed'];

/** `TIME_REQUEST_SETTINGS`' keys of the four rules the panel explains (time-requests.service.ts). */
const TERMS = {
  answerHours: 'time_request_answer_hours',
  graceMinutes: 'time_request_grace_minutes',
  count: 'time_request_count',
  waitDays: 'time_request_wait_days',
} as const;

const SECONDS = ':00';
/** The order the times are listed in: current, then held, then replaced. */
const STATUS_ORDER: readonly Time['status'][] = ['current', 'held', 'replaced'];

/** A slot as the contract shows a weekly time: its stored day, `HH:MM`. */
function weeklyTimeOf(slot: SlotRow): WeeklyTime {
  return {
    slotId: slot.id,
    dayOfWeek: slot.dayOfWeek as WeeklyTime['dayOfWeek'],
    startTimeLocal: slot.startTimeLocal.endsWith(SECONDS)
      ? slot.startTimeLocal.slice(0, -SECONDS.length)
      : slot.startTimeLocal,
  };
}

function slotIn(slots: ReadonlyMap<string, SlotRow>, slotId: string): SlotRow {
  const slot = slots.get(slotId);
  // A time names one of its enrollment's teacher's slots (the foreign keys, RESTRICT).
  if (slot === undefined) throw new Error('enrollments.timeRequests: a time names no slot of the teacher');
  return slot;
}

/** Two instants in order, earlier first, a missing one first; a comparison, no arithmetic on them. */
function instantOrder(a: Date | null, b: Date | null): number {
  const x = a?.getTime() ?? Number.NEGATIVE_INFINITY;
  const y = b?.getTime() ?? Number.NEGATIVE_INFINITY;
  if (x === y) return 0;
  return x < y ? -1 : 1;
}

function statusOf({ replacedAt, heldUntilAt }: AdminTimeRow, now: Date): Time['status'] {
  if (replacedAt === null) return 'current';
  return heldUntilAt !== null && heldUntilAt.getTime() > now.getTime() ? 'held' : 'replaced';
}

function timesOf(
  rows: readonly AdminTimeRow[],
  enrollment: RequestEnrollment,
  slots: ReadonlyMap<string, SlotRow>,
  now: Date,
): Time[] {
  if (rows.length === 0) {
    return [
      {
        ...weeklyTimeOf(slotIn(slots, enrollment.slotId)),
        enrollmentSlotId: null,
        position: 1,
        status: 'current',
        replacedAt: null,
        heldUntilAt: null,
      },
    ];
  }
  const times = rows.map((row) => ({ row, status: statusOf(row, now) }));
  times.sort(
    (a, b) =>
      STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
      (a.status === 'current'
        ? a.row.position - b.row.position
        : instantOrder(a.row.replacedAt, b.row.replacedAt)) ||
      a.row.id.localeCompare(b.row.id),
  );
  return times.map(({ row, status }) => ({
    ...weeklyTimeOf(slotIn(slots, row.slotId)),
    enrollmentSlotId: row.id,
    position: row.position,
    status,
    replacedAt: row.replacedAt?.toISOString() ?? null,
    heldUntilAt: row.heldUntilAt?.toISOString() ?? null,
  }));
}

function requestOf(row: AdminRequestRow, slots: ReadonlyMap<string, SlotRow>): Request {
  const proposed = slotIn(slots, row.proposedSlotId);
  return {
    id: row.id,
    kind: row.kind,
    sentBy: row.sentBy,
    state: row.state,
    replaced: row.replacedSlotId === null ? null : weeklyTimeOf(slotIn(slots, row.replacedSlotId)),
    proposed: weeklyTimeOf(proposed),
    answerDueAt: row.answerDueAt?.toISOString() ?? null,
    pausedAt: row.pausedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
    closeCause: row.closeCause,
    isCounted: row.isCounted,
    returnedAt: row.returnedAt?.toISOString() ?? null,
    returnedByAdminId: row.returnedByAdminId,
    returnReason: row.returnReason,
    proposedActive: proposed.isActive,
    undoneAt: row.undoneAt?.toISOString() ?? null,
    undoCause: row.undoCause,
    returnsRequestId: row.returnsRequestId,
  };
}

const newestFirst = (a: AdminRequestRow, b: AdminRequestRow): number =>
  instantOrder(b.createdAt, a.createdAt) || b.id.localeCompare(a.id);

async function termsOf(settings: SettingsReader): Promise<EnrollmentsTimeRequestsOutput['terms']> {
  const [answerHours, graceMinutes, count, waitDays] = await Promise.all([
    settings.read(TERMS.answerHours, timeWindowHours),
    settings.read(TERMS.graceMinutes, timeRequestGraceMinutes),
    settings.read(TERMS.count, timeRequestCount),
    settings.read(TERMS.waitDays, timeRequestWaitDays),
  ]);
  return { answerHours, graceMinutes, count, waitDays };
}

export function createAdminTimeRequestsRead({
  log,
  settings,
  reads = adminTimeRequestReads,
}: {
  readonly log: AdminTimeRequestsLog;
  readonly settings: SettingsReader;
  readonly reads?: AdminTimeRequestReads;
}): AdminTimeRequestsRead {
  return {
    async timeRequests(tx, adminId, { enrollmentId }) {
      const enrollment = await reads.enrollmentOf(tx, enrollmentId);
      if (enrollment === null) {
        log.info({ adminId, enrollmentId, reason: 'not_found' }, 'An enrollment’s times were refused');
        throw markRefusalLogged(new DomainError('NOT_FOUND'));
      }
      const [rows, requests, teacherSlots, now, terms] = await Promise.all([
        reads.timesOf(tx, enrollmentId),
        reads.requestsOf(tx, enrollmentId),
        reads.teacherSlots(tx, enrollment.teacherUserId),
        reads.clock(tx),
        termsOf(settings),
      ]);
      const slots = new Map(teacherSlots.map((slot) => [slot.id, slot]));
      return {
        enrollmentId,
        timezone: enrollment.timezone,
        times: timesOf(rows, enrollment, slots, now),
        requests: [...requests].sort(newestFirst).map((row) => requestOf(row, slots)),
        terms,
      };
    },
  };
}
