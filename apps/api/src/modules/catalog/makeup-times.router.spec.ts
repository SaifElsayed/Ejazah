// 003:T129 — the `teacher.makeupTimes` namespace as the user surface serves it (SRS DEC-111; B-MK's
// conflict check §2.2). Every procedure is the teacher kind admitting an approved teacher, as
// `teacher.slots` is (FR-315): an anonymous caller is UNAUTHENTICATED, a student and an applicant
// FORBIDDEN, a suspended or banned teacher ACCOUNT_RESTRICTED, and none of them reaches the service;
// an input outside the contract is VALIDATION_FAILED before it does. An approved teacher's call is
// handed the caller's id, the input and the request's logger; the list the session's gender. What
// the service answers is makeup-times.service.spec.ts's.
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RateLimiter } from '../../platform/guards/rate-limit.guard.js';
import { createLogger } from '../../platform/logging/logger.js';
import { type AppServices, createAppContext, type UserSession } from '../../surfaces/context.js';
import {
  createAppCallerFactory,
  createAppRouter,
  toErrorShape,
} from '../../surfaces/procedures.js';
import {
  unusedBookingServices,
  unusedCatalogServices,
  unusedCertificationServices,
  unusedChatServices,
  unusedCheckoutServices,
  unusedDiscoveryServices,
  unusedIdentityServices,
  unusedModerationServices,
  unusedSessionsServices,
  unusedTeacherProfileServices,
  unusedVerificationServices,
} from '../../surfaces/services.fixtures.js';
import { makeupTimesRouter } from './makeup-times.router.js';
import type { TeacherMakeupTimes } from './makeup-times.service.js';

const CALLER = '0199d0a0-0000-7000-8000-0000000000b1';
const TIME = '0199d0a0-0000-7000-8000-0000000000d1';
const KEY = 'spec-makeup-key-00000001';

const router = createAppRouter({ teacher: createAppRouter({ makeupTimes: makeupTimesRouter }) });
const callerFor = createAppCallerFactory(router);

type Standing = 'student' | 'applicant' | 'approved' | 'suspended teacher' | 'banned teacher';

function sessionOf(standing: Standing): UserSession {
  const base = {
    userId: CALLER,
    sessionId: '0199d0a0-0000-7000-8000-0000000000c2',
    gender: 'female' as const,
    preferredLanguage: 'ar' as const,
  };
  if (standing === 'student') return { ...base, role: 'student', accountStatus: 'active' };
  const applicant = standing === 'applicant';
  return {
    ...base,
    role: 'teacher',
    accountStatus:
      standing === 'suspended teacher'
        ? 'suspended'
        : standing === 'banned teacher'
          ? 'banned'
          : 'active',
    teacher: {
      verificationStatus: applicant ? 'pending' : 'approved',
      payoutVerified: false,
      applicationStatus: applicant ? 'in_review' : 'approved',
    },
  };
}

const answered = {
  id: TIME,
  dayOfWeek: 3,
  startTimeLocal: '20:00',
  durationMinutes: 60,
  timezone: 'Africa/Cairo',
  nextBooked: null,
} as const;

const create = {
  dayOfWeek: 3,
  startTimeLocal: '20:00',
  durationMinutes: 60,
  idempotencyKey: KEY,
} as const;

let calls: unknown[][];
let makeupTimes: TeacherMakeupTimes;
beforeEach(() => {
  calls = [];
  makeupTimes = {
    list: async (...args) => {
      calls.push(['list', ...args]);
      return { times: [answered], minimum: 2, published: false };
    },
    create: async (...args) => {
      calls.push(['create', ...args]);
      return answered;
    },
    delete: async (...args) => {
      calls.push(['delete', ...args]);
      return {};
    },
  };
});

function as(session: UserSession | null) {
  const services: AppServices = {
    settings: { read: async () => Promise.reject(new Error('no setting in this spec')) },
    publicConfig: { supportEmail: 'support@ijazah.invalid' },
    subjects: { listActive: async () => [] },
    identity: unusedIdentityServices,
    verification: unusedVerificationServices,
    teacherProfile: unusedTeacherProfileServices,
    discovery: unusedDiscoveryServices,
    booking: unusedBookingServices,
    checkout: unusedCheckoutServices,
    sessions: unusedSessionsServices,
    chat: unusedChatServices,
    certification: unusedCertificationServices,
    moderation: unusedModerationServices,
    catalog: { ...unusedCatalogServices, makeupTimes },
  };
  return callerFor(
    createAppContext({
      session,
      log: createLogger({ level: 'info', destination: { write: () => undefined } }),
      rateLimiter: { check: vi.fn(async () => undefined) } as unknown as RateLimiter,
      clientAddress: '203.0.113.9',
      services,
    }),
  );
}

type Caller = ReturnType<typeof as>;

function procedures(caller: Caller) {
  return {
    'teacher.makeupTimes.list': () => caller.teacher.makeupTimes.list(),
    'teacher.makeupTimes.create': () => caller.teacher.makeupTimes.create(create),
    'teacher.makeupTimes.delete': () => caller.teacher.makeupTimes.delete({ id: TIME }),
  };
}

const refused = (code: string) =>
  expect.objectContaining({ cause: expect.objectContaining({ code }) });

/** The code the HTTP application answers a refused call with (the kernel's error filter, R-API-8). */
async function codeOf(call: Promise<unknown>): Promise<unknown> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  return (toErrorShape(thrown as Parameters<typeof toErrorShape>[0]).body as { code: string }).code;
}

const aLogger = expect.objectContaining({ info: expect.any(Function) });

describe('the namespace', () => {
  it("refuses an anonymous caller UNAUTHENTICATED: 'teacher.makeupTimes.list', 'teacher.makeupTimes.create', 'teacher.makeupTimes.delete'", async () => {
    for (const [path, call] of Object.entries(procedures(as(null)))) {
      await expect(call(), path).rejects.toEqual(refused('UNAUTHENTICATED'));
    }
    expect(calls).toEqual([]);
  });

  it("refuses a student FORBIDDEN: 'teacher.makeupTimes.list', 'teacher.makeupTimes.create', 'teacher.makeupTimes.delete'", async () => {
    for (const [path, call] of Object.entries(procedures(as(sessionOf('student'))))) {
      await expect(call(), path).rejects.toEqual(refused('FORBIDDEN'));
    }
    expect(calls).toEqual([]);
  });

  it("refuses an applicant FORBIDDEN, since times follow approval: 'teacher.makeupTimes.list', 'teacher.makeupTimes.create', 'teacher.makeupTimes.delete'", async () => {
    for (const [path, call] of Object.entries(procedures(as(sessionOf('applicant'))))) {
      await expect(call(), path).rejects.toEqual(refused('FORBIDDEN'));
    }
    expect(calls).toEqual([]);
  });

  it("refuses a suspended or a banned teacher ACCOUNT_RESTRICTED: 'teacher.makeupTimes.list', 'teacher.makeupTimes.create', 'teacher.makeupTimes.delete'", async () => {
    for (const standing of ['suspended teacher', 'banned teacher'] as const) {
      for (const [path, call] of Object.entries(procedures(as(sessionOf(standing))))) {
        await expect(call(), path).rejects.toEqual(refused('ACCOUNT_RESTRICTED'));
      }
    }
    expect(calls).toEqual([]);
  });
});

describe('an approved teacher, payout verified or not (FR-315)', () => {
  it("hands 'teacher.makeupTimes.list', '.create' and '.delete' the caller's id, the input and the request's logger", async () => {
    const caller = as(sessionOf('approved'));
    await expect(caller.teacher.makeupTimes.list()).resolves.toEqual({
      times: [answered],
      minimum: 2,
      published: false,
    });
    await expect(caller.teacher.makeupTimes.create(create)).resolves.toEqual(answered);
    await expect(caller.teacher.makeupTimes.delete({ id: TIME })).resolves.toEqual({});
    expect(calls).toEqual([
      ['list', CALLER, 'female'],
      ['create', CALLER, create, aLogger],
      ['delete', CALLER, { id: TIME }, aLogger],
    ]);
  });

  it("refuses a length, a start or a day outside the contract, and an id not a uuid, VALIDATION_FAILED: 'teacher.makeupTimes.create', 'teacher.makeupTimes.delete'", async () => {
    const caller = as(sessionOf('approved'));
    for (const bad of [
      { durationMinutes: 50 },
      { startTimeLocal: '20:00:00' },
      { startTimeLocal: '2026-12-02T18:00:00Z' },
      { dayOfWeek: 7 },
    ]) {
      expect(await codeOf(caller.teacher.makeupTimes.create({ ...create, ...bad } as never))).toBe(
        'VALIDATION_FAILED',
      );
    }
    expect(await codeOf(caller.teacher.makeupTimes.delete({ id: 'm1' }))).toBe('VALIDATION_FAILED');
    expect(calls).toEqual([]);
  });
});
