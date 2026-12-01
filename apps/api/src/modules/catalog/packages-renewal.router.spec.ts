// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-754, FR-760; the conflict check's §2.5):
// `teacher.packages.setRenewal`, thin (R-API-1): the teacher kind admitting an approved teacher, so
// an anonymous caller is UNAUTHENTICATED, a student or an applicant FORBIDDEN and a suspended or
// banned teacher ACCOUNT_RESTRICTED before the service; one service call with the session's own id,
// the input and the request's logger; the output parsed; an input naming a teacher refused
// VALIDATION_FAILED before the service (R-GENDER-4). Red first against a stub procedure.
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
import type { CatalogServices } from './index.js';
import { packagesRouter } from './packages.router.js';

const CALLER = '0199d0a0-0000-7000-8000-0000000028e1';
const PACKAGE = '0199d0a0-0000-7000-8000-0000000028e2';
const INPUT = { packageId: PACKAGE, enabled: true, idempotencyKey: 'spec-renewal-key-0001' };

const callerFor = createAppCallerFactory(
  createAppRouter({ teacher: createAppRouter({ packages: packagesRouter }) }),
);
type Caller = ReturnType<typeof callerFor>;

type Standing = 'student' | 'applicant' | 'approved' | 'suspended teacher' | 'banned teacher';

function sessionOf(standing: Standing): UserSession {
  const base = {
    userId: CALLER,
    sessionId: '0199d0a0-0000-7000-8000-0000000028e9',
    gender: 'male' as const,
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

let calls: unknown[][];

beforeEach(() => {
  calls = [];
});

function callerAs(session: UserSession | null): Caller {
  const packages = {
    setRenewal: async (teacherUserId: string, input: unknown, log: unknown) => {
      calls.push(['setRenewal', teacherUserId, input, typeof log]);
      return { renewalEnabled: true, extra: 'stripped' };
    },
  } as unknown as CatalogServices['packages'];
  const catalog = new Proxy(unusedCatalogServices, {
    get: (target, service) => (service === 'packages' ? packages : Reflect.get(target, service)),
  });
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
    catalog,
  };
  const log = createLogger({ level: 'info', destination: { write: () => undefined } });
  const rateLimiter = { check: vi.fn(async () => undefined) } as unknown as RateLimiter;
  return callerFor(
    createAppContext({ session, log, rateLimiter, clientAddress: '203.0.113.9', services }),
  );
}

async function codeOf(call: Promise<unknown>): Promise<string> {
  const thrown: unknown = await call.catch((error: unknown) => error);
  return toErrorShape(thrown as Parameters<typeof toErrorShape>[0]).body.code;
}

describe('teacher.packages.setRenewal (006:T028, FR-754)', () => {
  it('refuses an anonymous caller, a student, an applicant and a suspended or banned teacher before the service', async () => {
    expect(await codeOf(callerAs(null).teacher.packages.setRenewal(INPUT))).toBe('UNAUTHENTICATED');
    for (const standing of ['student', 'applicant'] as const) {
      expect(await codeOf(callerAs(sessionOf(standing)).teacher.packages.setRenewal(INPUT))).toBe(
        'FORBIDDEN',
      );
    }
    for (const standing of ['suspended teacher', 'banned teacher'] as const) {
      expect(await codeOf(callerAs(sessionOf(standing)).teacher.packages.setRenewal(INPUT))).toBe(
        'ACCOUNT_RESTRICTED',
      );
    }
    expect(calls).toEqual([]);
  });

  it('calls the service once with the session’s own id, the input and the request’s logger, its answer parsed', async () => {
    await expect(
      callerAs(sessionOf('approved')).teacher.packages.setRenewal(INPUT),
    ).resolves.toStrictEqual({ renewalEnabled: true });
    expect(calls).toEqual([['setRenewal', CALLER, INPUT, 'object']]);
  });

  it('refuses an input naming a teacher, or with no key, VALIDATION_FAILED before the service', async () => {
    const caller = callerAs(sessionOf('approved'));
    expect(
      await codeOf(
        caller.teacher.packages.setRenewal({ ...INPUT, teacherUserId: CALLER } as never),
      ),
    ).toBe('VALIDATION_FAILED');
    const { idempotencyKey: _dropped, ...unkeyed } = INPUT;
    expect(await codeOf(caller.teacher.packages.setRenewal(unkeyed as never))).toBe(
      'VALIDATION_FAILED',
    );
    expect(calls).toEqual([]);
  });
});
