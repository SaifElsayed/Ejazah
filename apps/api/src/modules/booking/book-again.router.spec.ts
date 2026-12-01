// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-761, FR-760; the conflict check's §2.5):
// `booking.programme.bookAgain`, thin (R-API-1): the student kind (an anonymous caller
// UNAUTHENTICATED, a teacher FORBIDDEN, a suspended or banned student ACCOUNT_RESTRICTED, each before
// the service); the session's own account and gender handed in, in both directions (R-GENDER-4);
// `rate_limit_payment_initiation` by the caller's own id; the output parsed; unwired, INTERNAL.
// Red first against a stub procedure.
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
import { bookAgainRouter } from './book-again.router.js';
import type { BookAgainServices } from './book-again.service.js';

const CALLER = '0199d0a0-0000-7000-8000-0000000028f1';
const HOLD = '0199d0a0-0000-7000-8000-0000000028f4';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000028f5';
const INPUT = {
  holdId: HOLD,
  quoted: {
    price_piasters: 30_000,
    sessionCount: 1,
    sessionDurationMinutes: 30 as const,
    track: 'recitation' as const,
  },
  idempotencyKey: 'book-again-key-0001',
};

const callerFor = createAppCallerFactory(
  createAppRouter({ booking: createAppRouter({ programme: bookAgainRouter }) }),
);
type Caller = ReturnType<typeof callerFor>;

type Who = 'student' | 'teacher' | 'suspended student' | 'banned student';

function sessionOf(who: Who, gender: 'male' | 'female' = 'female'): UserSession {
  const base = {
    userId: CALLER,
    sessionId: '0199d0a0-0000-7000-8000-0000000028f9',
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

const bookAgain: BookAgainServices = {
  bookAgain: async (...args) => {
    calls.push(['bookAgain', ...args]);
    return { enrollmentId: ENROLLMENT, extra: 'stripped' } as never;
  },
};

beforeEach(() => {
  calls = [];
  limited = [];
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
    ...(wired ? { bookAgain } : {}),
  };
  const log = createLogger({ level: 'info', destination: { write: () => undefined } });
  const rateLimiter = {
    check: vi.fn(async (...args: unknown[]) => {
      limited.push(args);
    }),
  } as unknown as RateLimiter;
  return callerFor(
    createAppContext({ session, log, rateLimiter, clientAddress: '203.0.113.9', services }),
  );
}

const refused = (code: string) =>
  expect.objectContaining({ cause: expect.objectContaining({ code }) });

const call = (caller: Caller) => caller.booking.programme.bookAgain(INPUT);

describe("'booking.programme.bookAgain' (006:T028, FR-761)", () => {
  it("refuses an anonymous caller UNAUTHENTICATED, a teacher FORBIDDEN and a suspended or banned student ACCOUNT_RESTRICTED before the service: 'booking.programme.bookAgain'", async () => {
    await expect(call(callerAs(null))).rejects.toEqual(refused('UNAUTHENTICATED'));
    await expect(call(callerAs(sessionOf('teacher')))).rejects.toEqual(refused('FORBIDDEN'));
    for (const who of ['suspended student', 'banned student'] as const) {
      await expect(call(callerAs(sessionOf(who))), who).rejects.toEqual(
        refused('ACCOUNT_RESTRICTED'),
      );
    }
    expect(calls).toEqual([]);
  });

  it('hands the service the session’s account and gender, in both directions, and parses the answer', async () => {
    for (const gender of ['female', 'male'] as const) {
      calls = [];
      await expect(call(callerAs(sessionOf('student', gender)))).resolves.toStrictEqual({
        enrollmentId: ENROLLMENT,
      });
      expect(calls).toEqual([['bookAgain', { userId: CALLER, gender }, INPUT]]);
    }
  });

  it('counts the call under rate_limit_payment_initiation by the caller’s own id', async () => {
    await call(callerAs(sessionOf('student')));
    expect(JSON.stringify(limited)).toContain('rate_limit_payment_initiation');
    expect(JSON.stringify(limited)).toContain(CALLER);
  });

  it('fails closed INTERNAL where the services are not wired', async () => {
    await expect(call(callerAs(sessionOf('student'), false))).rejects.toEqual(refused('INTERNAL'));
  });
});
