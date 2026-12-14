// 004:T090 of specs/004-sessions (R3; the owner's B1 (a1) of 2026-12-14): the administrator's
// withdrawal of a pending move request and return of a closed one to its sender's weekly count, each
// with its reason, under the locks in kernel.md's order, keyed on the call's transaction. Written
// before the service, run red first against a stub.
import { beforeEach, describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { LivePublisher } from '../../platform/live/live-publisher.js';
import {
  createMoveRequestsAdmin,
  type MoveRequestToAct,
  type MoveRequestsAdminStore,
} from './move-requests-admin.service.js';

const tx = {} as Transaction;
const ADMIN = '0199d0a0-0000-7000-8000-0000000000ad';
const REQUEST = '0199d0a0-0000-7000-8000-0000000000c1';
const SESSION = '0199d0a0-0000-7000-8000-0000000000e1';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000d1';
const STUDENT = '0199d0a0-0000-7000-8000-0000000000a1';
const TEACHER = '0199d0a0-0000-7000-8000-0000000000a2';
const AT = new Date('2026-12-14T10:00:00Z');
const KEY = 'admin-key-1';

let request: MoveRequestToAct | null;
let trace: string[];
let lines: { fields: unknown; message: string }[];
let told: { to: readonly string[]; event: unknown }[];
let replay: boolean;

const store: MoveRequestsAdminStore = {
  requestToAct: async () => {
    trace.push('read request');
    return request;
  },
  lockAccounts: async (_tx, ids) => void trace.push(`lock users ${ids.join(',')}`),
  lockSessions: async (_tx, ids) => void trace.push(`lock sessions ${ids.join(',')}`),
  lockRequests: async (_tx, ids) => void trace.push(`lock requests ${ids.join(',')}`),
  withdraw: async (_tx, id, write) => {
    trace.push(`withdraw ${id} ${write.adminId} ${write.reason} ${write.at.toISOString()}`);
    return true;
  },
  returnToCount: async (_tx, id, write) => {
    trace.push(`return ${id} ${write.adminId} ${write.reason} ${write.at.toISOString()}`);
    return true;
  },
};

const live: LivePublisher = {
  afterCommit: (to, event) => void told.push({ to, event }),
};

function admin() {
  return createMoveRequestsAdmin({
    enrollments: {
      lockEnrollments: async (_tx, ids) => void trace.push(`lock enrollments ${ids.join(',')}`),
    },
    idempotency: {
      runOn: async (keyed, _request, effect) =>
        replay
          ? {
              outcome: {
                requestId: REQUEST,
                enrollmentId: ENROLLMENT,
                status: 'withdrawn',
                returned: false,
              } as never,
              replayed: true,
            }
          : { outcome: await effect(keyed), replayed: false },
    },
    log: {
      info: ((fields: unknown, message: string) => void lines.push({ fields, message })) as never,
    },
    clock: async () => AT,
    store,
  });
}

const refusalOf = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error: unknown) {
    if (error instanceof DomainError) return { code: error.code, details: error.details };
    throw error;
  }
  throw new Error('answered where it must be refused');
};

beforeEach(() => {
  request = {
    id: REQUEST,
    sessionId: SESSION,
    enrollmentId: ENROLLMENT,
    studentUserId: STUDENT,
    teacherUserId: TEACHER,
    status: 'pending',
    returnedAt: null,
  };
  trace = [];
  lines = [];
  told = [];
  replay = false;
});

const withdraw = () =>
  admin().withdraw(
    tx,
    ADMIN,
    { requestId: REQUEST, reason: 'طلب مكرر', idempotencyKey: KEY },
    live,
  );
const giveBack = () =>
  admin().returnToCount(
    tx,
    ADMIN,
    { requestId: REQUEST, reason: 'خطأ في النظام', idempotencyKey: KEY },
    live,
  );

describe('sessions.moveRequests.withdraw (004:T090, B1 (a1))', () => {
  it('withdraws a pending request under the locks in order, tells both parties, one info line', async () => {
    expect(await withdraw()).toEqual({
      answer: {
        requestId: REQUEST,
        enrollmentId: ENROLLMENT,
        status: 'withdrawn',
        returned: false,
      },
      replayed: false,
    });
    expect(trace).toEqual([
      'read request',
      `lock users ${[STUDENT, TEACHER].sort().join(',')}`,
      `lock enrollments ${ENROLLMENT}`,
      `lock sessions ${SESSION}`,
      `lock requests ${REQUEST}`,
      'read request',
      `withdraw ${REQUEST} ${ADMIN} طلب مكرر ${AT.toISOString()}`,
    ]);
    expect(told).toEqual([
      {
        to: [STUDENT, TEACHER],
        event: { type: 'session', sessionId: SESSION, enrollmentId: ENROLLMENT },
      },
    ]);
    expect(lines).toEqual([
      {
        fields: {
          requestId: REQUEST,
          sessionId: SESSION,
          adminId: ADMIN,
          action: 'withdrawn_by_admin',
        },
        message: 'A move request was withdrawn by an administrator',
      },
    ]);
  });

  it.each(['accepted', 'declined', 'expired', 'withdrawn'] as const)(
    'refuses a %s request CONFLICT move_request_not_pending, writing nothing, one line',
    async (status) => {
      request = { ...request!, status };
      expect(await refusalOf(withdraw())).toEqual({
        code: 'CONFLICT',
        details: [{ path: 'cause', code: 'move_request_not_pending' }],
      });
      expect(trace.some((step) => step.startsWith('withdraw'))).toBe(false);
      expect(told).toEqual([]);
      expect(lines).toEqual([
        {
          fields: { requestId: REQUEST, adminId: ADMIN, reason: 'move_request_not_pending' },
          message: 'A move request action was refused',
        },
      ]);
    },
  );

  it('answers NOT_FOUND for no such request, with one line', async () => {
    request = null;
    expect((await refusalOf(withdraw())).code).toBe('NOT_FOUND');
    expect(lines).toEqual([
      {
        fields: { requestId: REQUEST, adminId: ADMIN, reason: 'not_found' },
        message: 'A move request action was refused',
      },
    ]);
  });

  it('answers a replayed key its first answer, writing nothing', async () => {
    replay = true;
    expect((await withdraw()).replayed).toBe(true);
    expect(trace).toEqual([]);
  });
});

describe('sessions.moveRequests.return (004:T090, B1 (a1))', () => {
  it('returns a closed request to its sender’s weekly count, one info line', async () => {
    request = { ...request!, status: 'declined' };
    expect(await giveBack()).toEqual({
      answer: { requestId: REQUEST, enrollmentId: ENROLLMENT, status: 'declined', returned: true },
      replayed: false,
    });
    expect(trace.at(-1)).toBe(`return ${REQUEST} ${ADMIN} خطأ في النظام ${AT.toISOString()}`);
    expect(trace.slice(1, 5)).toEqual([
      `lock users ${[STUDENT, TEACHER].sort().join(',')}`,
      `lock enrollments ${ENROLLMENT}`,
      `lock sessions ${SESSION}`,
      `lock requests ${REQUEST}`,
    ]);
    expect(lines).toEqual([
      {
        fields: {
          requestId: REQUEST,
          sessionId: SESSION,
          adminId: ADMIN,
          action: 'returned_by_admin',
        },
        message: 'A move request was returned to its sender’s count',
      },
    ]);
  });

  it('refuses a pending request CONFLICT move_request_pending, writing nothing', async () => {
    expect(await refusalOf(giveBack())).toEqual({
      code: 'CONFLICT',
      details: [{ path: 'cause', code: 'move_request_pending' }],
    });
    expect(trace.some((step) => step.startsWith('return'))).toBe(false);
  });

  it('refuses a request returned already CONFLICT move_request_returned, writing nothing', async () => {
    request = { ...request!, status: 'expired', returnedAt: AT };
    expect(await refusalOf(giveBack())).toEqual({
      code: 'CONFLICT',
      details: [{ path: 'cause', code: 'move_request_returned' }],
    });
    expect(trace.some((step) => step.startsWith('return'))).toBe(false);
  });
});
