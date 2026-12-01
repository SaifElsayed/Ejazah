// 006:T026 (B-FA; SRS DEC-115; FR-738 to FR-745, FR-760; R-GENDER-4) — `booking.assessment` as the
// user surface serves it. Both procedures are the student kind: an anonymous caller is
// UNAUTHENTICATED, a teacher FORBIDDEN, a suspended or banned student ACCOUNT_RESTRICTED, and none
// reaches the service. `bookFree` is counted under `rate_limit_payment_initiation` by the caller's
// own id before the service, as `checkout.pay` is; `freeStatus` under none of its own. The service is
// handed the session's account and gender, in both directions, never anything the input says; a
// surface built without the services fails closed. What the services answer is
// `free-assessment.service.spec.ts`' and the DB spec's. The authorization gate (R-MOBILE-13,
// `pnpm check:authz`) reads these cases by path. Red first.
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { RateLimiter } from '../../platform/guards/rate-limit.guard.js';
import { createLogger } from '../../platform/logging/logger.js';
import { type AppServices, createAppContext, type UserSession } from '../../surfaces/context.js';
import { createAppCallerFactory, createAppRouter } from '../../surfaces/procedures.js';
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
import { freeAssessmentRouter } from './free-assessment.router.js';
import type { FreeAssessmentServices } from './free-assessment.service.js';

const CALLER = '0199d0a0-0000-7000-8000-0000000000e1';
const HOLD = '0199d0a0-0000-7000-8000-0000000000e4';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e5';
const KEY = 'free-booking-key-0001';

const callerFor = createAppCallerFactory(
  createAppRouter({ booking: createAppRouter({ assessment: freeAssessmentRouter }) }),
);
type Caller = ReturnType<typeof callerFor>;

type Who = 'student' | 'teacher' | 'suspended student' | 'banned student';

function sessionOf(who: Who, gender: 'male' | 'female' = 'female'): UserSession {
  const base = {
    userId: CALLER,
    sessionId: '0199d0a0-0000-7000-8000-0000000000e9',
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

const quoted = {
  price_piasters: 50_000,
  sessionCount: 1,
  sessionDurationMinutes: 30 as const,
  track: 'ijazah_track' as const,
};

let calls: unknown[][];
let limited: unknown[][];
let refuseAtLimit: boolean;

const freeAssessment: FreeAssessmentServices = {
  bookFree: async (...args) => {
    calls.push(['bookFree', ...args]);
    return { enrollmentId: ENROLLMENT, extra: 'x' } as never;
  },
  freeStatus: async (...args) => {
    calls.push(['freeStatus', ...args]);
    return { state: 'available', remaining: 1, until: null };
  },
};

beforeEach(() => {
  calls = [];
  limited = [];
  refuseAtLimit = false;
});

function callerAs(session: UserSession | null, wired = true): Caller {
  const services: AppServices = {
    settings: { read: async () => Promise.reject(new Error('no setting in this spec')) },
    publicConfig: { supportEmail: 'support@ijazah.invalid' },
    subjects: { listActive: async () => [] },
    identity: unusedIdentityServices,
    verification: unusedVerificationServices,
    teacherProfile: unusedTeacherProfileServices,
    catalog: unusedCatalogServices,
    discovery: unusedDiscoveryServices,
    booking: unusedBookingServices,
    checkout: unusedCheckoutServices,
    sessions: unusedSessionsServices,
    chat: unusedChatServices,
    certification: unusedCertificationServices,
    moderation: unusedModerationServices,
    ...(wired ? { freeAssessment } : {}),
  };
  const log = createLogger({ level: 'info', destination: { write: () => undefined } });
  const rateLimiter = {
    check: vi.fn(async (...args: unknown[]) => {
      limited.push(args);
      if (refuseAtLimit) throw new DomainError('RATE_LIMITED');
    }),
  } as unknown as RateLimiter;
  return callerFor(
    createAppContext({ session, log, rateLimiter, clientAddress: '203.0.113.9', services }),
  );
}

const refused = (code: string) =>
  expect.objectContaining({ cause: expect.objectContaining({ code }) });

const procedures = {
  bookFree: (caller: Caller) =>
    caller.booking.assessment.bookFree({ holdId: HOLD, quoted, idempotencyKey: KEY }),
  freeStatus: (caller: Caller) => caller.booking.assessment.freeStatus({ track: 'ijazah_track' }),
};

describe.each(Object.entries(procedures))("'booking.assessment.%s' (006:T026)", (name, call) => {
  it(`refuses an anonymous caller UNAUTHENTICATED and a teacher FORBIDDEN before the service: 'booking.assessment.${name}'`, async () => {
    await expect(call(callerAs(null))).rejects.toEqual(refused('UNAUTHENTICATED'));
    await expect(call(callerAs(sessionOf('teacher')))).rejects.toEqual(refused('FORBIDDEN'));
    expect(calls).toEqual([]);
  });

  it(`refuses a suspended or a banned student ACCOUNT_RESTRICTED before the service: 'booking.assessment.${name}'`, async () => {
    for (const who of ['suspended student', 'banned student'] as const) {
      await expect(call(callerAs(sessionOf(who))), who).rejects.toEqual(
        refused('ACCOUNT_RESTRICTED'),
      );
    }
    expect(calls).toEqual([]);
  });

  it(`hands the service the session's account and gender, in both directions: 'booking.assessment.${name}'`, async () => {
    for (const gender of ['female', 'male'] as const) {
      calls = [];
      await call(callerAs(sessionOf('student', gender)));
      expect(calls[0]?.[1]).toEqual({ userId: CALLER, gender });
    }
  });

  it(`fails closed INTERNAL on a surface built without the services: 'booking.assessment.${name}'`, async () => {
    await expect(call(callerAs(sessionOf('student'), false))).rejects.toEqual(refused('INTERNAL'));
  });
});

describe("'booking.assessment.bookFree': its limit and its answer", () => {
  it("counts every call under rate_limit_payment_initiation by the caller's id, and refuses one past it RATE_LIMITED before the service", async () => {
    const caller = callerAs(sessionOf('student'));
    await procedures.bookFree(caller);
    expect(limited).toEqual([
      [
        'rate_limit_payment_initiation',
        { kind: 'user', userId: CALLER },
        'booking.assessment.bookFree',
      ],
    ]);
    refuseAtLimit = true;
    calls = [];
    await expect(procedures.bookFree(caller)).rejects.toEqual(refused('RATE_LIMITED'));
    expect(calls).toEqual([]);
  });

  it('answers the enrollment only, its schema stripping anything else', async () => {
    await expect(procedures.bookFree(callerAs(sessionOf('student')))).resolves.toEqual({
      enrollmentId: ENROLLMENT,
    });
  });
});

describe("'booking.assessment.freeStatus': no limit of its own", () => {
  it('declares no limit (the signed-in default stands)', async () => {
    await procedures.freeStatus(callerAs(sessionOf('student')));
    expect(limited.map(([key]) => key)).not.toContain('rate_limit_payment_initiation');
  });
});

// The authorization gate reads one path per test: each named here (R-MOBILE-13).
describe('the student kind on each procedure (R-MOBILE-13)', () => {
  it("refuses 'booking.assessment.bookFree' UNAUTHENTICATED and FORBIDDEN", async () => {
    await expect(
      callerAs(null).booking.assessment.bookFree({ holdId: HOLD, quoted, idempotencyKey: KEY }),
    ).rejects.toEqual(refused('UNAUTHENTICATED'));
    await expect(
      callerAs(sessionOf('teacher')).booking.assessment.bookFree({
        holdId: HOLD,
        quoted,
        idempotencyKey: KEY,
      }),
    ).rejects.toEqual(refused('FORBIDDEN'));
  });

  it("refuses 'booking.assessment.freeStatus' UNAUTHENTICATED and FORBIDDEN", async () => {
    await expect(
      callerAs(null).booking.assessment.freeStatus({ track: 'ijazah_track' }),
    ).rejects.toEqual(refused('UNAUTHENTICATED'));
    await expect(
      callerAs(sessionOf('teacher')).booking.assessment.freeStatus({ track: 'ijazah_track' }),
    ).rejects.toEqual(refused('FORBIDDEN'));
  });
});
