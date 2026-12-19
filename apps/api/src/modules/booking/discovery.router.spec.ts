// T026, T027 — the `discovery` namespace as the user surface serves it (app-surface.md "`discovery`
// — booking's router over catalog's service"; R-204, R-205, R-GENDER-4, R-GENDER-5, FR-331).
//
// The three procedures are the student kind: an anonymous caller is UNAUTHENTICATED, a teacher
// FORBIDDEN, a suspended or banned student ACCOUNT_RESTRICTED, and none of them reaches the service.
// Every admitted call is counted under `rate_limit_search` by the caller's own id before the service
// is reached, and a call past the limit is RATE_LIMITED with nothing read. The service is handed the
// session's gender, in both directions, never anything the input says. The authorization gate
// (R-MOBILE-13, `pnpm check:authz`) reads these cases by path. What the service answers is
// discovery.service.spec.ts's.
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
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
  unusedModerationServices,
  unusedChatServices,
  unusedCheckoutServices,
  unusedIdentityServices,
  unusedSessionsServices,
  unusedTeacherProfileServices,
  unusedVerificationServices,
} from '../../surfaces/services.fixtures.js';
import { discoveryRouter } from './discovery.router.js';
import type { DiscoveryServices } from './index.js';

const CALLER = '0199d0a0-0000-7000-8000-0000000000f1';
const SUBJECT = '0199d0a0-0000-7000-8000-0000000000f2';
const TEACHER = '0199d0a0-0000-7000-8000-0000000000f3';
const AVAILABLE = {
  teacherId: TEACHER,
  displayName: 'Teacher',
  nearestSlot: { startsAt: '2026-12-15T08:00:00Z', timezone: 'Africa/Cairo' },
};

const surfaceRouter = createAppRouter({ discovery: discoveryRouter });
const callerFor = createAppCallerFactory(surfaceRouter);
type Caller = ReturnType<typeof callerFor>;

type Who = 'student' | 'teacher' | 'suspended student' | 'banned student';

function sessionOf(who: Who, gender: 'male' | 'female' = 'female'): UserSession {
  const base = {
    userId: CALLER,
    sessionId: '0199d0a0-0000-7000-8000-0000000000f9',
    gender,
    preferredLanguage: 'ar' as const,
  };
  if (who === 'teacher') {
    return {
      ...base,
      role: 'teacher',
      accountStatus: 'active',
      teacher: {
        verificationStatus: 'approved',
        payoutVerified: true,
        applicationStatus: 'approved',
      },
    };
  }
  const accountStatus =
    who === 'suspended student' ? 'suspended' : who === 'banned student' ? 'banned' : 'active';
  return { ...base, role: 'student', accountStatus };
}

let calls: unknown[][];
let limited: unknown[][];
let refuseAtLimit: boolean;

const discovery: DiscoveryServices = {
  browse: async (...args) => {
    calls.push(['browse', ...args]);
    return { cards: [] };
  },
  filters: async (...args) => {
    calls.push(['filters', ...args]);
    return { riwayas: [] };
  },
  // 003:T137 (FR-416): «معلمون متاحون هذا الأسبوع», booking's read with the session's gender.
  available: async (...args) => {
    calls.push(['available', ...args]);
    return { teachers: [AVAILABLE] };
  },
  teacher: async (...args) => {
    calls.push(['teacher', ...args]);
    if (args[1].teacherId !== TEACHER) throw new DomainError('NOT_FOUND');
    return {
      teacherId: TEACHER,
      displayName: 'Teacher',
      gender: args[0],
      bio: 'Bio',
      qualificationSummary: 'Ijazah',
      subjects: [],
      reviewCount: 0,
      packages: [],
    };
  },
};

beforeEach(() => {
  calls = [];
  limited = [];
  refuseAtLimit = false;
});

const CLAIM = { code: 'SA', source: 'play' } as const;
const READER = { userId: CALLER, claim: CLAIM };

function callerAs(session: UserSession | null): Caller {
  const services: AppServices = {
    settings: { read: async () => Promise.reject(new Error('no setting in this spec')) },
    publicConfig: { supportEmail: 'support@ijazah.invalid' },
    subjects: { listActive: async () => [] },
    identity: unusedIdentityServices,
    verification: unusedVerificationServices,
    teacherProfile: unusedTeacherProfileServices,
    catalog: unusedCatalogServices,
    discovery,
    booking: unusedBookingServices,
    checkout: unusedCheckoutServices,
    sessions: unusedSessionsServices,
    chat: unusedChatServices,
    certification: unusedCertificationServices,
    moderation: unusedModerationServices,
  };
  const log = createLogger({ level: 'info', destination: { write: () => undefined } });
  const rateLimiter = {
    check: vi.fn(async (...args: unknown[]) => {
      limited.push(args);
      if (refuseAtLimit) throw new DomainError('RATE_LIMITED');
    }),
  } as unknown as RateLimiter;
  return callerFor(
    createAppContext({
      session,
      log,
      rateLimiter,
      clientAddress: '203.0.113.9',
      // 006:T059 (FR-805): the country the request claims, read from its header alone.
      countryClaim: CLAIM,
      services,
    }),
  );
}

function callsOf(caller: Caller) {
  return {
    'discovery.browse': () => caller.discovery.browse({}),
    'discovery.filters': () => caller.discovery.filters({ subjectId: SUBJECT }),
    'discovery.teacher': () => caller.discovery.teacher({ teacherId: TEACHER }),
    'discovery.available': () => caller.discovery.available({}),
  };
}

const refused = (code: string) =>
  expect.objectContaining({ cause: expect.objectContaining({ code }) });

describe('the namespace', () => {
  it("refuses an anonymous caller UNAUTHENTICATED: 'discovery.browse', 'discovery.filters', 'discovery.teacher', 'discovery.available'", async () => {
    for (const [path, call] of Object.entries(callsOf(callerAs(null)))) {
      await expect(call(), path).rejects.toEqual(refused('UNAUTHENTICATED'));
    }
    expect(calls).toEqual([]);
  });

  it("refuses a teacher FORBIDDEN: 'discovery.browse', 'discovery.filters', 'discovery.teacher', 'discovery.available'", async () => {
    for (const [path, call] of Object.entries(callsOf(callerAs(sessionOf('teacher'))))) {
      await expect(call(), path).rejects.toEqual(refused('FORBIDDEN'));
    }
    expect(calls).toEqual([]);
  });

  it("refuses a suspended or a banned student ACCOUNT_RESTRICTED: 'discovery.browse', 'discovery.filters', 'discovery.teacher', 'discovery.available'", async () => {
    for (const who of ['suspended student', 'banned student'] as const) {
      for (const [path, call] of Object.entries(callsOf(callerAs(sessionOf(who))))) {
        await expect(call(), `${who} ${path}`).rejects.toEqual(refused('ACCOUNT_RESTRICTED'));
      }
    }
    expect(calls).toEqual([]);
  });

  it("counts every call under rate_limit_search by the caller's id: 'discovery.browse', 'discovery.filters', 'discovery.teacher'", async () => {
    const caller = callerAs(sessionOf('student'));
    await caller.discovery.browse({ query: 'محمد' });
    await caller.discovery.filters({ subjectId: SUBJECT });
    await caller.discovery.teacher({ teacherId: TEACHER });
    // The caller the student kind authenticated, never a value computed by the endpoint (T062).
    const caller_ = { kind: 'user', userId: CALLER };
    expect(limited).toEqual([
      ['rate_limit_search', caller_, 'discovery.browse'],
      ['rate_limit_search', caller_, 'discovery.filters'],
      ['rate_limit_search', caller_, 'discovery.teacher'],
    ]);
  });

  it("refuses a call past the limit RATE_LIMITED before the service: 'discovery.browse', 'discovery.filters', 'discovery.teacher', 'discovery.available'", async () => {
    refuseAtLimit = true;
    for (const [path, call] of Object.entries(callsOf(callerAs(sessionOf('student'))))) {
      await expect(call(), path).rejects.toEqual(refused('RATE_LIMITED'));
    }
    expect(calls).toEqual([]);
  });

  it("hands the service the session's gender, in both directions, whatever the input says", async () => {
    for (const gender of ['female', 'male'] as const) {
      const caller = callerAs(sessionOf('student', gender));
      const other = gender === 'female' ? 'male' : 'female';
      await caller.discovery.browse({ subjectId: SUBJECT, gender: other } as never);
      await caller.discovery.filters({ subjectId: SUBJECT, gender: other } as never);
      await caller.discovery.teacher({ teacherId: TEACHER, gender: other } as never);
    }
    expect(calls).toEqual([
      ['browse', 'female', { subjectId: SUBJECT }, READER],
      ['filters', 'female', { subjectId: SUBJECT }],
      ['teacher', 'female', { teacherId: TEACHER }, CALLER, CLAIM],
      ['browse', 'male', { subjectId: SUBJECT }, READER],
      ['filters', 'male', { subjectId: SUBJECT }],
      ['teacher', 'male', { teacherId: TEACHER }, CALLER, CLAIM],
    ]);
  });
});

describe("'discovery.teacher' (T027, FR-331, FR-336)", () => {
  it("answers the service's profile, parsed by its schema, with the session's gender", async () => {
    const caller = callerAs(sessionOf('student', 'male'));
    await expect(caller.discovery.teacher({ teacherId: TEACHER })).resolves.toMatchObject({
      teacherId: TEACHER,
      gender: 'male',
    });
  });

  it('sends an excluded or unknown teacher NOT_FOUND with no field: the code and its message alone', async () => {
    const caller = callerAs(sessionOf('student'));
    const thrown: unknown = await caller.discovery
      .teacher({ teacherId: SUBJECT })
      .catch((error: unknown) => error);
    expect(toErrorShape(thrown as Parameters<typeof toErrorShape>[0])).toEqual({
      status: 404,
      body: { code: 'NOT_FOUND', message: 'Not found.' },
      unexpected: false,
    });
  });

  it('refuses a teacher id that is not a UUID VALIDATION_FAILED before the service', async () => {
    const caller = callerAs(sessionOf('student'));
    const thrown: unknown = await caller.discovery
      .teacher({ teacherId: 'not-an-id' })
      .catch((error: unknown) => error);
    expect(toErrorShape(thrown as Parameters<typeof toErrorShape>[0]).body.code).toBe(
      'VALIDATION_FAILED',
    );
    expect(calls).toEqual([]);
  });
});

// B-FA lane x (T030; Q-p4, the owner's «موافق», 2026-12-01): the profile's `bookAgainOpen` is the
// asking student's, so the service is handed the session's own user id, never one from the input.
describe("'discovery.teacher' hands the session's own id (B-FA lane x, Q-p4)", () => {
  it('hands the caller’s user id from the session, whatever the input carries', async () => {
    const caller = callerAs(sessionOf('student', 'female'));
    await caller.discovery.teacher({ teacherId: TEACHER, studentUserId: TEACHER } as never);
    expect(calls.at(-1)).toEqual(['teacher', 'female', { teacherId: TEACHER }, CALLER, CLAIM]);
  });
});

// 003:T137 (FR-416; the notes items 17, 18; R-GENDER-4, R-GENDER-5): «معلمون متاحون هذا الأسبوع»
// on the first-time home. The student kind (its refusals are the namespace's cases above), counted
// under `rate_limit_search` by the caller's own id, the input strictly empty, the service handed the
// session's gender in both directions, its answer parsed by `discoveryAvailableOutput`.
describe("'discovery.available' (003:T137, FR-416)", () => {
  it("counts 'discovery.available' under rate_limit_search by the caller's id", async () => {
    const caller = callerAs(sessionOf('student'));
    await caller.discovery.available({});
    expect(limited).toEqual([
      ['rate_limit_search', { kind: 'user', userId: CALLER }, 'discovery.available'],
    ]);
  });

  // 002:T233 (diff A G7): priced for the caller, by the account and the country the request claims.
  it("hands 'discovery.available' the session's gender, in both directions, and the reader, and answers its teachers", async () => {
    for (const gender of ['female', 'male'] as const) {
      const caller = callerAs(sessionOf('student', gender));
      await expect(caller.discovery.available({})).resolves.toEqual({ teachers: [AVAILABLE] });
    }
    expect(calls).toEqual([
      ['available', 'female', READER],
      ['available', 'male', READER],
    ]);
  });

  it("refuses an input to 'discovery.available' VALIDATION_FAILED before the service: a gender sent is never read", async () => {
    const caller = callerAs(sessionOf('student', 'female'));
    const thrown: unknown = await caller.discovery
      .available({ gender: 'male' } as never)
      .catch((error: unknown) => error);
    expect(toErrorShape(thrown as Parameters<typeof toErrorShape>[0]).body.code).toBe(
      'VALIDATION_FAILED',
    );
    expect(calls).toEqual([]);
  });
});
