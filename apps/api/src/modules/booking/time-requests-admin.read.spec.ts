// 006:T045 of specs/006-programme (B-MW lane g; SRS DEC-125; FR-785; owner-decisions §C3 23, §C1
// 14; ADR 0028 D1): the administrator's read of one enrollment's weekly times (current, held,
// replaced) and every time request with its outcome, over fake reads. Each case run red first.
import { enrollmentsTimeRequestsOutput } from '@ijazah/contracts/admin';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { SlotRow } from '../catalog/index.js';
import {
  type AdminRequestRow,
  type AdminTimeRequestReads,
  type AdminTimeRow,
  createAdminTimeRequestsRead,
} from './time-requests-admin.read.js';
import type { RequestEnrollment } from './time-requests.repository.js';

const TX = {} as Transaction;
const ADMIN = '0199d0a0-0000-7000-8000-0000000e9021';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000e9001';
const TEACHER = '0199d0a0-0000-7000-8000-0000000e9031';
const STUDENT = '0199d0a0-0000-7000-8000-0000000e9032';
const SAT = '0199d0a0-0000-7000-8000-0000000e9016';
const TUE = '0199d0a0-0000-7000-8000-0000000e9012';
const THU = '0199d0a0-0000-7000-8000-0000000e9014';
const MON = '0199d0a0-0000-7000-8000-0000000e9011';
const NOW = new Date('2027-02-10T12:00:00.000Z');

const ENROLLED: RequestEnrollment = {
  id: ENROLLMENT,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
  slotId: TUE,
  status: 'confirmed',
  timezone: 'Africa/Cairo',
  durationMinutes: 60,
  programmeState: 'active',
};

function slot(id: string, dayOfWeek: number, isActive = true): SlotRow {
  return {
    id,
    dayOfWeek,
    startTimeLocal: '18:00:00',
    durationMinutes: 60,
    timezone: 'Africa/Cairo',
    isActive,
    createdAt: new Date('2027-01-01T00:00:00.000Z'),
  } as SlotRow;
}

const SLOTS = [slot(SAT, 6), slot(TUE, 2), slot(THU, 4), slot(MON, 1, false)];

function row(id: string, slotId: string, dayOfWeek: number, position: number, more: Partial<AdminTimeRow> = {}): AdminTimeRow {
  return { id, slotId, dayOfWeek, position, replacedAt: null, heldUntilAt: null, ...more };
}

const ROW_ID = (n: number) => `0199d0a0-0000-7000-8000-0000000e91${String(n).padStart(2, '0')}`;
const REQ_ID = (n: number) => `0199d0a0-0000-7000-8000-0000000e92${String(n).padStart(2, '0')}`;

/** Each request's sending instant, by its number. */
const SENT: Readonly<Record<number, Date>> = {
  1: new Date('2027-02-01T10:00:00.000Z'),
  2: new Date('2027-02-02T10:00:00.000Z'),
  3: new Date('2027-02-03T10:00:00.000Z'),
};

function request(n: number, more: Partial<AdminRequestRow> = {}): AdminRequestRow {
  return {
    id: REQ_ID(n),
    sentBy: 'student',
    kind: 'swap',
    replacedSlotId: TUE,
    proposedSlotId: THU,
    state: 'refused',
    answerDueAt: new Date('2027-02-06T10:00:00.000Z'),
    pausedAt: null,
    isCounted: true,
    closedAt: new Date('2027-02-05T10:00:00.000Z'),
    closeCause: 'closed_renewal_off',
    returnedAt: null,
    returnedByAdminId: null,
    returnReason: null,
    undoneAt: null,
    undoCause: null,
    returnsRequestId: null,
    createdAt: SENT[n] ?? NOW,
    ...more,
  };
}

function world(
  over: {
    readonly enrollment?: RequestEnrollment | null;
    readonly times?: readonly AdminTimeRow[];
    readonly requests?: readonly AdminRequestRow[];
  } = {},
) {
  const lines: unknown[] = [];
  const asked: string[] = [];
  const reads: AdminTimeRequestReads = {
    enrollmentOf: async () => {
      asked.push('enrollment');
      return over.enrollment === undefined ? ENROLLED : over.enrollment;
    },
    timesOf: async () => {
      asked.push('times');
      return over.times ?? [];
    },
    requestsOf: async () => {
      asked.push('requests');
      return over.requests ?? [];
    },
    teacherSlots: async () => {
      asked.push('slots');
      return SLOTS;
    },
    clock: async () => NOW,
  };
  const settings = new Map<string, number>([
    ['time_request_answer_hours', 48],
    ['time_request_grace_minutes', 10],
    ['time_request_count', 2],
    ['time_request_wait_days', 7],
  ]);
  const read = createAdminTimeRequestsRead({
    log: { info: (fields) => lines.push(fields) },
    settings: {
      read: async (key, schema) => schema.parse(settings.get(key)),
    },
    reads,
  });
  return { lines, asked, ask: () => read.timeRequests(TX, ADMIN, { enrollmentId: ENROLLMENT }) };
}

describe('006:T045 the administrator’s read of an enrollment’s times and requests', () => {
  it('answers an unknown or soft-deleted enrollment NOT_FOUND, logged with ids and a reason', async () => {
    const { ask, lines, asked } = world({ enrollment: null });
    const thrown = await ask().then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(thrown).toBeInstanceOf(DomainError);
    expect((thrown as DomainError).code).toBe('NOT_FOUND');
    expect(lines).toEqual([{ adminId: ADMIN, enrollmentId: ENROLLMENT, reason: 'not_found' }]);
    expect(asked).toEqual(['enrollment']);
  });

  it('lists the current times by position, then the held, then the replaced, in the teacher’s zone', async () => {
    const { ask } = world({
      times: [
        row(ROW_ID(1), TUE, 2, 1, {
          replacedAt: new Date('2027-02-08T10:00:00.000Z'),
          heldUntilAt: new Date('2027-02-16T17:00:00.000Z'),
        }),
        row(ROW_ID(2), SAT, 6, 2),
        row(ROW_ID(3), MON, 1, 1, {
          replacedAt: new Date('2027-01-08T10:00:00.000Z'),
          heldUntilAt: new Date('2027-01-20T17:00:00.000Z'),
        }),
        row(ROW_ID(4), THU, 4, 1),
      ],
    });
    const answer = await ask();
    expect(answer.timezone).toBe('Africa/Cairo');
    expect(answer.terms).toEqual({ answerHours: 48, graceMinutes: 10, count: 2, waitDays: 7 });
    expect(answer.times.map(({ enrollmentSlotId, status }) => [enrollmentSlotId, status])).toEqual([
      [ROW_ID(4), 'current'],
      [ROW_ID(2), 'current'],
      [ROW_ID(1), 'held'],
      [ROW_ID(3), 'replaced'],
    ]);
    expect(answer.times[0]).toEqual({
      enrollmentSlotId: ROW_ID(4),
      slotId: THU,
      dayOfWeek: 4,
      startTimeLocal: '18:00',
      position: 1,
      status: 'current',
      replacedAt: null,
      heldUntilAt: null,
    });
    expect(answer.times[2]).toMatchObject({
      replacedAt: '2027-02-08T10:00:00.000Z',
      heldUntilAt: '2027-02-16T17:00:00.000Z',
    });
    expect(enrollmentsTimeRequestsOutput.parse(answer)).toEqual(answer);
  });

  it('reads a hold ending at the database’s clock as over (replaced), as the occupancy does', async () => {
    const { ask } = world({
      times: [
        row(ROW_ID(1), THU, 4, 1),
        row(ROW_ID(2), TUE, 2, 1, { replacedAt: new Date('2027-02-01T10:00:00.000Z'), heldUntilAt: NOW }),
        row(ROW_ID(3), SAT, 6, 2, { replacedAt: new Date('2027-02-01T10:00:00.000Z'), heldUntilAt: null }),
      ],
    });
    expect((await ask()).times.map(({ status }) => status)).toEqual(['current', 'replaced', 'replaced']);
  });

  it('answers an enrollment booked on its slot_id alone with that one current time and no row id', async () => {
    const { ask } = world({ times: [] });
    expect((await ask()).times).toEqual([
      {
        enrollmentSlotId: null,
        slotId: TUE,
        dayOfWeek: 2,
        startTimeLocal: '18:00',
        position: 1,
        status: 'current',
        replacedAt: null,
        heldUntilAt: null,
      },
    ]);
  });

  it('lists every request newest first with its outcome, its count and the administrator’s return', async () => {
    const { ask } = world({
      times: [row(ROW_ID(1), THU, 4, 1)],
      requests: [
        request(1, {
          returnedAt: new Date('2027-02-07T10:00:00.000Z'),
          returnedByAdminId: ADMIN,
          returnReason: 'خطأ في التطبيق',
        }),
        request(2, { state: 'withdrawn', closeCause: 'withdrawn', isCounted: false, answerDueAt: null }),
        request(3, {
          kind: 'next_add',
          sentBy: 'teacher',
          replacedSlotId: null,
          proposedSlotId: MON,
          state: 'open',
          closedAt: null,
          closeCause: null,
          answerDueAt: null,
        }),
      ],
    });
    const answer = await ask();
    expect(answer.requests.map(({ id }) => id)).toEqual([REQ_ID(3), REQ_ID(2), REQ_ID(1)]);
    expect(answer.requests[0]).toEqual({
      id: REQ_ID(3),
      kind: 'next_add',
      sentBy: 'teacher',
      state: 'open',
      replaced: null,
      proposed: { slotId: MON, dayOfWeek: 1, startTimeLocal: '18:00' },
      answerDueAt: null,
      pausedAt: null,
      createdAt: '2027-02-03T10:00:00.000Z',
      closedAt: null,
      closeCause: null,
      isCounted: true,
      returnedAt: null,
      returnedByAdminId: null,
      returnReason: null,
      proposedActive: false,
      undoneAt: null,
      undoCause: null,
      returnsRequestId: null,
    });
    expect(answer.requests[1]).toMatchObject({
      state: 'withdrawn',
      closeCause: 'withdrawn',
      isCounted: false,
    });
    expect(answer.requests[2]).toMatchObject({
      state: 'refused',
      closeCause: 'closed_renewal_off',
      replaced: { slotId: TUE, dayOfWeek: 2, startTimeLocal: '18:00' },
      proposedActive: true,
      returnedAt: '2027-02-07T10:00:00.000Z',
      returnedByAdminId: ADMIN,
      returnReason: 'خطأ في التطبيق',
    });
    expect(enrollmentsTimeRequestsOutput.parse(answer)).toEqual(answer);
  });

  // B-MW lane h (owner-decisions §H 66 (3)): an accepted next-month change the student later undid,
  // with the instant and the cause (ERD §15 rule 105), so the administrator sees why it no longer holds.
  it('answers an accepted next-month change the student undid, with the instant and the cause', async () => {
    const { ask } = world({
      times: [row(ROW_ID(1), THU, 4, 1)],
      requests: [
        request(1, {
          kind: 'next_add',
          replacedSlotId: null,
          proposedSlotId: MON,
          state: 'accepted',
          closeCause: 'accepted',
          answerDueAt: null,
          undoneAt: new Date('2027-02-06T12:00:00.000Z'),
          undoCause: 'removed_by_student',
        }),
      ],
    });
    const answer = await ask();
    expect(answer.requests[0]).toMatchObject({
      state: 'accepted',
      closeCause: 'accepted',
      undoneAt: '2027-02-06T12:00:00.000Z',
      undoCause: 'removed_by_student',
    });
    expect(enrollmentsTimeRequestsOutput.parse(answer)).toEqual(answer);
  });
});
