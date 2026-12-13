// 003:T105 — `teacher.dues.get` as the user surface serves it (SRS DEC-89). The teacher kind admitting
// an approved teacher (R-106): an anonymous caller UNAUTHENTICATED, a student and an applicant
// FORBIDDEN, none reaching the service. The admitted call asks for the caller's own releases, never an
// id from the input, and the answer is the output schema's: no order, enrollment or student id and no
// name. A surface built without the service fails closed. What the service answers is
// `payouts.service.spec.ts`'s; another teacher's rows never answered over the real tables is
// `tests/adversarial/teacher-dues.spec.ts`'s. The dispute window crosses as the service read it (72 or 48).
// 003:T142 (FR-419; SRS DEC-134; the owner's C1 (أ), 2026-12-13): `teacher.dues.paid`, «وصلك» a page
// at a time, admitted as `get` admits: the same refusals, the caller's own id, the cursor from the
// input and nothing else; an item carrying more than its part, amount and date fails closed.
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
import { teacherDuesRouter } from './teacher-dues.router.js';

const CALLER = '0199d0a0-0000-7000-8000-0000000005c1';

const surfaceRouter = createAppRouter({ teacher: createAppRouter({ dues: teacherDuesRouter }) });
const callerFor = createAppCallerFactory(surfaceRouter);
type Caller = ReturnType<typeof callerFor>;

type Standing = 'student' | 'applicant' | 'approved';

function sessionOf(standing: Standing): UserSession {
  const base = {
    userId: CALLER,
    sessionId: '0199d0a0-0000-7000-8000-0000000005c9',
    gender: 'male' as const,
    preferredLanguage: 'ar' as const,
  };
  if (standing === 'student') return { ...base, role: 'student', accountStatus: 'active' };
  const applicant = standing === 'applicant';
  return {
    ...base,
    role: 'teacher',
    accountStatus: 'active',
    teacher: {
      verificationStatus: applicant ? 'pending' : 'approved',
      payoutVerified: true,
      applicationStatus: applicant ? 'in_review' : 'approved',
    },
  };
}

const ANSWER = {
  held_piasters: 700_000,
  paid_piasters: 0,
  releases: [
    {
      part: 'recitation_end',
      amount_piasters: 700_000,
      state: 'held',
      fallsDueAt: '2026-10-13T10:00:00.000Z',
      waitsForCase: false,
      enrollmentId: '0199d0a0-0000-7000-8000-000000000101',
      student: { displayName: 'آمال' },
    },
  ],
  deductions: [{ share_piasters: 70_000, paymentId: '0199d0a0-0000-7000-8000-000000000901' }],
  disputeWindowHours: 72,
};

let served: typeof ANSWER = ANSWER;

const PAGE = {
  items: [{ part: 'recitation_end', amount_piasters: 700_000, paidAt: '2026-11-02T09:00:00.000Z' }],
  nextCursor: 'MjAyNi0xMS0wMlQwOTowMDowMC4wMDBa',
};
let servedPage: unknown = PAGE;

let asked: string[];
let pagesAsked: unknown[];

beforeEach(() => {
  asked = [];
  pagesAsked = [];
  served = ANSWER;
  servedPage = PAGE;
});

function callerAs(session: UserSession | null, wired = true): Caller {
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
    catalog: unusedCatalogServices,
    ...(wired
      ? {
          teacherDues: {
            get: async (teacherUserId: string) => {
              asked.push(teacherUserId);
              return served as never;
            },
            paid: async (teacherUserId: string, input: unknown) => {
              pagesAsked.push({ teacherUserId, input });
              return servedPage as never;
            },
          },
        }
      : {}),
  };
  const log = createLogger({ level: 'info', destination: { write: () => undefined } });
  const rateLimiter = { check: vi.fn(async () => undefined) } as unknown as RateLimiter;
  return callerFor(
    createAppContext({ session, log, rateLimiter, clientAddress: '203.0.113.9', services }),
  );
}

const refused = (code: string) =>
  expect.objectContaining({ cause: expect.objectContaining({ code }) });

describe('teacher.dues.get (003:T105)', () => {
  it('refuses an anonymous caller, a student and an applicant, reaching nothing', async () => {
    await expect(callerAs(null).teacher.dues.get({})).rejects.toEqual(refused('UNAUTHENTICATED'));
    await expect(callerAs(sessionOf('student')).teacher.dues.get({})).rejects.toEqual(
      refused('FORBIDDEN'),
    );
    await expect(callerAs(sessionOf('applicant')).teacher.dues.get({})).rejects.toEqual(
      refused('FORBIDDEN'),
    );
    expect(asked).toEqual([]);
  });

  it('asks for the caller’s own releases and answers no id and no name', async () => {
    const answer = await callerAs(sessionOf('approved')).teacher.dues.get({});

    expect(asked).toEqual([CALLER]);
    expect(answer).toEqual({
      held_piasters: 700_000,
      paid_piasters: 0,
      releases: [
        {
          part: 'recitation_end',
          amount_piasters: 700_000,
          state: 'held',
          fallsDueAt: '2026-10-13T10:00:00.000Z',
          waitsForCase: false,
        },
      ],
      deductions: [{ share_piasters: 70_000 }],
      disputeWindowHours: 72,
    });
  });

  it('answers the dispute window the service read, 48 hours as well as 72 (the owner, 2026-11-18)', async () => {
    served = { ...ANSWER, disputeWindowHours: 48 };
    const dues = await callerAs(sessionOf('approved')).teacher.dues.get({});

    expect(dues.disputeWindowHours).toBe(48);
  });

  it('refuses an input naming another teacher', async () => {
    await expect(
      callerAs(sessionOf('approved')).teacher.dues.get({ teacherUserId: 'x' } as never),
    ).rejects.toEqual(expect.objectContaining({ code: 'BAD_REQUEST' }));
    expect(asked).toEqual([]);
  });

  it('fails closed on a surface built without the service', async () => {
    await expect(callerAs(sessionOf('approved'), false).teacher.dues.get({})).rejects.toEqual(
      refused('INTERNAL'),
    );
  });
});

describe('teacher.dues.paid: «وصلك» a page at a time (003:T142)', () => {
  it('refuses an anonymous caller, a student and an applicant, as get does, reaching nothing', async () => {
    await expect(callerAs(null).teacher.dues.paid({})).rejects.toEqual(refused('UNAUTHENTICATED'));
    await expect(callerAs(sessionOf('student')).teacher.dues.paid({})).rejects.toEqual(
      refused('FORBIDDEN'),
    );
    await expect(callerAs(sessionOf('applicant')).teacher.dues.paid({})).rejects.toEqual(
      refused('FORBIDDEN'),
    );
    expect(pagesAsked).toEqual([]);
  });

  it('asks for the caller’s own page, with the cursor it was given, and answers the page', async () => {
    const caller = callerAs(sessionOf('approved'));

    expect(await caller.teacher.dues.paid({})).toEqual(PAGE);
    await caller.teacher.dues.paid({ cursor: PAGE.nextCursor });

    expect(pagesAsked).toEqual([
      { teacherUserId: CALLER, input: {} },
      { teacherUserId: CALLER, input: { cursor: PAGE.nextCursor } },
    ]);
  });

  it.each([
    ['naming another teacher', { teacherUserId: '0199d0a0-0000-7000-8000-0000000005c2' }],
    ['a cursor that is not opaque text', { cursor: 'not a cursor' }],
  ])('refuses an input %s, reaching nothing', async (_case, input) => {
    await expect(callerAs(sessionOf('approved')).teacher.dues.paid(input as never)).rejects.toEqual(
      expect.objectContaining({ code: 'BAD_REQUEST' }),
    );
    expect(pagesAsked).toEqual([]);
  });

  it('fails closed on an item carrying more than its part, amount and date', async () => {
    servedPage = {
      items: [{ ...PAGE.items[0], enrollmentId: '0199d0a0-0000-7000-8000-000000000101' }],
    };
    await expect(callerAs(sessionOf('approved')).teacher.dues.paid({})).rejects.toEqual(
      expect.objectContaining({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Output validation failed',
      }),
    );
  });

  it('fails closed on a surface built without the service', async () => {
    await expect(callerAs(sessionOf('approved'), false).teacher.dues.paid({})).rejects.toEqual(
      refused('INTERNAL'),
    );
  });
});
