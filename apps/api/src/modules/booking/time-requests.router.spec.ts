// 006:T041 of specs/006-programme (B-MW lane e1): `programme.timeRequests.*` as the user surface
// serves it. The participant kind: an anonymous caller is UNAUTHENTICATED and a suspended or banned
// account ACCOUNT_RESTRICTED, and neither reaches the service; either role reaches it with the
// session's own account (anything the input says of a party dropped) and the request's after-commit
// list. Every mutation is counted under `rate_limit_time_request` by the caller's own id; the reads
// under the signed-in default. The authorization gate (R-MOBILE-13, `pnpm check:authz`) reads these
// cases by path.
import { describe, expect, it } from 'vitest';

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
import type { BookingServices } from './index.js';
import { timeRequestsRouter } from './time-requests.router.js';

const CALLER = '0199d0a0-0000-7000-8000-0000000e9001';
const OWN = '0199d0a0-0000-7000-8000-0000000e9002';
const OTHERS = '0199d0a0-0000-7000-8000-0000000e9003';
const REQUEST = '0199d0a0-0000-7000-8000-0000000e9004';
const OLD = '0199d0a0-0000-7000-8000-0000000e9011';
const NEW = '0199d0a0-0000-7000-8000-0000000e9012';
const KEY = 'time-request-key-0001';

const surfaceRouter = createAppRouter({
  programme: createAppRouter({ timeRequests: timeRequestsRouter }),
});
const callerFor = createAppCallerFactory(surfaceRouter);

type Who = 'student' | 'teacher' | 'suspended student' | 'banned teacher';

function sessionOf(who: Who): UserSession {
  const base = {
    userId: CALLER,
    sessionId: '0199d0a0-0000-7000-8000-0000000e9009',
    gender: 'male' as const,
    preferredLanguage: 'ar' as const,
  };
  if (who === 'student') return { ...base, role: 'student', accountStatus: 'active' };
  if (who === 'suspended student') return { ...base, role: 'student', accountStatus: 'suspended' };
  return {
    ...base,
    role: 'teacher',
    accountStatus: who === 'banned teacher' ? 'banned' : 'active',
    teacher: {
      verificationStatus: 'approved',
      payoutVerified: true,
      applicationStatus: 'approved',
    },
  };
}

const VIEW = {
  id: REQUEST,
  enrollmentId: OWN,
  kind: 'swap',
  sentBy: 'student',
  state: 'open',
  replaced: { slotId: OLD, dayOfWeek: 2, startTimeLocal: '18:00' },
  proposed: { slotId: NEW, dayOfWeek: 4, startTimeLocal: '18:00' },
  answerDueAt: '2026-08-05T10:00:00.000Z',
  pausedAt: null,
  graceEndsAt: '2026-08-03T10:10:00.000Z',
  createdAt: '2026-08-03T10:00:00.000Z',
  closedAt: null,
  proposedActive: true,
} as const;

const SEND = { enrollmentId: OWN, replacedSlotId: OLD, proposedSlotId: NEW, idempotencyKey: KEY };
/** 006:T042: a next-month add, which names no replaced time. */
const SEND_NEXT = {
  enrollmentId: OWN,
  kind: 'next_add',
  proposedSlotId: NEW,
  idempotencyKey: KEY,
} as const;
/** 006:T042: the section, 8 × 100 = 800 → 12 × 100 = 1,200. */
const SECTION = {
  shown: true,
  sendable: true,
  opensAt: '2026-08-18T16:00:00.000Z',
  cutoffAt: '2026-08-23T15:00:00.000Z',
  // 006:T047 (R4 lane B).
  monthEndsAt: '2026-08-25T16:00:00.000Z',
  times: [VIEW.replaced, VIEW.proposed],
  cap: 7,
  cut: [],
  leaving: [],
  current: { sessionCount: 8, total_piasters: 80_000 },
  next: { sessionCount: 12, sessionPrice_piasters: 10_000, total_piasters: 120_000 },
};
const ACTION = { requestId: REQUEST, idempotencyKey: KEY };
// 006:T042 (§H 59 (1)): the student's removal.
const LEAVING = { enrollmentId: OWN, leavingSlotIds: [OLD], idempotencyKey: KEY };

function callerAs(who: UserSession | null) {
  const calls: unknown[][] = [];
  const limited: unknown[][] = [];
  const mutation =
    (name: string) =>
    async (...args: unknown[]) => {
      calls.push([name, ...args]);
      const [, input] = args as [string, { enrollmentId?: string; requestId?: string }];
      if (input.enrollmentId === OTHERS) throw new DomainError('NOT_FOUND');
      // A field no schema names, as a careless service might add it: stripped.
      return { request: { ...VIEW, studentUserId: CALLER } } as never;
    };
  const booking = {
    timeRequests: {
      send: mutation('send'),
      edit: mutation('edit'),
      withdraw: mutation('withdraw'),
      accept: mutation('accept'),
      refuse: mutation('refuse'),
      get: async (...args: unknown[]) => {
        calls.push(['get', ...args]);
        return { open: VIEW, nextAllowedAt: null };
      },
      options: async (...args: unknown[]) => {
        calls.push(['options', ...args]);
        return { times: [{ ...VIEW.proposed, own: false }] };
      },
      // 006:T042: the next month's.
      sendNext: mutation('sendNext'),
      nextOptions: async (...args: unknown[]) => {
        calls.push(['nextOptions', ...args]);
        return { times: [{ ...VIEW.proposed, own: false }] };
      },
      nextMonth: async (...args: unknown[]) => {
        calls.push(['nextMonth', ...args]);
        // A field no schema names, as a careless service might add it: stripped.
        return { ...SECTION, teacherUserId: CALLER };
      },
      nextLeaving: async (...args: unknown[]) => {
        calls.push(['nextLeaving', ...args]);
        return { ...SECTION, teacherUserId: CALLER };
      },
    },
  } as unknown as BookingServices;
  const services: AppServices = {
    settings: { read: async () => Promise.reject(new Error('no setting in this spec')) },
    publicConfig: { supportEmail: 'support@ijazah.invalid' },
    subjects: { listActive: async () => [] },
    identity: unusedIdentityServices,
    verification: unusedVerificationServices,
    teacherProfile: unusedTeacherProfileServices,
    catalog: unusedCatalogServices,
    discovery: unusedDiscoveryServices,
    booking,
    checkout: unusedCheckoutServices,
    sessions: unusedSessionsServices,
    chat: unusedChatServices,
    certification: unusedCertificationServices,
    moderation: unusedModerationServices,
  };
  const log = createLogger({ level: 'info', destination: { write: () => undefined } });
  const rateLimiter = {
    check: async (...args: unknown[]) => void limited.push(args),
  } as unknown as RateLimiter;
  const caller = callerFor(
    createAppContext({ session: who, log, rateLimiter, clientAddress: '203.0.113.9', services }),
  );
  return { caller, calls, limited };
}

const refused = (code: string) =>
  expect.objectContaining({ cause: expect.objectContaining({ code }) });

type Caller = ReturnType<typeof callerAs>['caller'];

const MUTATIONS = [
  ['programme.timeRequests.send', (caller: Caller) => caller.programme.timeRequests.send(SEND)],
  [
    'programme.timeRequests.edit',
    (caller: Caller) =>
      caller.programme.timeRequests.edit({
        requestId: REQUEST,
        proposedSlotId: NEW,
        idempotencyKey: KEY,
      }),
  ],
  [
    'programme.timeRequests.withdraw',
    (caller: Caller) => caller.programme.timeRequests.withdraw(ACTION),
  ],
  [
    'programme.timeRequests.accept',
    (caller: Caller) => caller.programme.timeRequests.accept(ACTION),
  ],
  [
    'programme.timeRequests.refuse',
    (caller: Caller) => caller.programme.timeRequests.refuse(ACTION),
  ],
  [
    'programme.timeRequests.sendNext',
    (caller: Caller) => caller.programme.timeRequests.sendNext(SEND_NEXT),
  ],
  [
    'programme.timeRequests.nextLeaving',
    (caller: Caller) => caller.programme.timeRequests.nextLeaving(LEAVING),
  ],
] as const;

const READS = [
  [
    'programme.timeRequests.get',
    (caller: Caller) => caller.programme.timeRequests.get({ enrollmentId: OWN }),
  ],
  [
    'programme.timeRequests.options',
    (caller: Caller) =>
      caller.programme.timeRequests.options({ enrollmentId: OWN, replacedSlotId: OLD }),
  ],
  [
    'programme.timeRequests.nextOptions',
    (caller: Caller) =>
      caller.programme.timeRequests.nextOptions({
        enrollmentId: OWN,
        kind: 'next_swap',
        replacedSlotId: OLD,
      }),
  ],
  [
    'programme.timeRequests.nextMonth',
    (caller: Caller) => caller.programme.timeRequests.nextMonth({ enrollmentId: OWN }),
  ],
] as const;

const CALLS = new Map<string, (caller: Caller) => Promise<unknown>>([...MUTATIONS, ...READS]);

describe('006:T041 programme.timeRequests callers', () => {
  // The paths written out, so the authorization gate (`pnpm check:authz`) reads each one here.
  it.each([
    'programme.timeRequests.send',
    'programme.timeRequests.edit',
    'programme.timeRequests.withdraw',
    'programme.timeRequests.accept',
    'programme.timeRequests.refuse',
    'programme.timeRequests.get',
    'programme.timeRequests.options',
    'programme.timeRequests.sendNext',
    'programme.timeRequests.nextOptions',
    'programme.timeRequests.nextMonth',
    'programme.timeRequests.nextLeaving',
  ])("refuses an anonymous caller UNAUTHENTICATED before the service: '%s'", async (path) => {
    const call = CALLS.get(path);
    if (call === undefined) throw new Error(`no call for ${path}`);
    const { caller, calls } = callerAs(null);
    await expect(call(caller)).rejects.toEqual(refused('UNAUTHENTICATED'));
    expect(calls).toEqual([]);
  });

  it('calls every procedure of the namespace above', () => {
    expect([...CALLS.keys()].sort()).toEqual(
      Object.keys(timeRequestsRouter._def.procedures)
        .map((name) => `programme.timeRequests.${name}`)
        .sort(),
    );
  });

  it.each([...MUTATIONS, ...READS])(
    "refuses a suspended or banned account ACCOUNT_RESTRICTED before the service: '%s'",
    async (_path, call) => {
      for (const who of ['suspended student', 'banned teacher'] as const) {
        const { caller, calls } = callerAs(sessionOf(who));
        await expect(call(caller), who).rejects.toEqual(refused('ACCOUNT_RESTRICTED'));
        expect(calls).toEqual([]);
      }
    },
  );

  it.each([...MUTATIONS, ...READS])(
    "admits either party with the session's own account: '%s'",
    async (_path, call) => {
      for (const who of ['student', 'teacher'] as const) {
        const { caller, calls } = callerAs(sessionOf(who));
        await call(caller);
        expect(calls).toHaveLength(1);
        expect(calls[0]?.[1]).toBe(CALLER);
      }
    },
  );
});

describe('006:T041 programme.timeRequests (FR-774 to FR-786)', () => {
  it("hands send the validated input and the after-commit list, dropping a party the input names: 'programme.timeRequests.send'", async () => {
    const { caller, calls } = callerAs(sessionOf('student'));
    await caller.programme.timeRequests
      .send({ ...SEND, sentBy: 'teacher' } as never)
      .catch(() => undefined);
    // A strict input refuses the named party outright (R-GENDER-4).
    expect(calls).toEqual([]);
    await caller.programme.timeRequests.send(SEND);
    const [name, account, input, live] = calls[0] ?? [];
    expect([name, account, input]).toEqual(['send', CALLER, SEND]);
    expect(live).toHaveProperty('afterCommit');
  });

  it.each(MUTATIONS)(
    "counts '%s' under rate_limit_time_request by the caller",
    async (_path, call) => {
      const { caller, limited } = callerAs(sessionOf('teacher'));
      await call(caller);
      expect(JSON.stringify(limited)).toContain('rate_limit_time_request');
    },
  );

  it('answers the request alone: a field the schema does not name is stripped', async () => {
    const { caller } = callerAs(sessionOf('student'));
    await expect(caller.programme.timeRequests.send(SEND)).resolves.toStrictEqual({
      request: VIEW,
    });
  });

  it("sends an enrollment the caller is no party of NOT_FOUND with no field: 'programme.timeRequests.send'", async () => {
    const { caller } = callerAs(sessionOf('student'));
    const thrown: unknown = await caller.programme.timeRequests
      .send({ ...SEND, enrollmentId: OTHERS })
      .catch((error: unknown) => error);
    expect(toErrorShape(thrown as Parameters<typeof toErrorShape>[0])).toEqual({
      status: 404,
      body: { code: 'NOT_FOUND', message: 'Not found.' },
      unexpected: false,
    });
  });
});

describe('006:T042 programme.timeRequests, the next month (FR-778 to FR-781)', () => {
  it("hands sendNext the validated input and the after-commit list, refusing a party the input names: 'programme.timeRequests.sendNext'", async () => {
    const { caller, calls } = callerAs(sessionOf('teacher'));
    await caller.programme.timeRequests
      .sendNext({ ...SEND_NEXT, sentBy: 'student' } as never)
      .catch(() => undefined);
    expect(calls).toEqual([]);
    await caller.programme.timeRequests.sendNext(SEND_NEXT);
    const [name, account, input, live] = calls[0] ?? [];
    expect([name, account, input]).toEqual(['sendNext', CALLER, SEND_NEXT]);
    expect(live).toHaveProperty('afterCommit');
  });

  it("refuses an add that names a replaced time before the service: 'programme.timeRequests.sendNext'", async () => {
    const { caller, calls } = callerAs(sessionOf('student'));
    await expect(
      caller.programme.timeRequests.sendNext({ ...SEND_NEXT, replacedSlotId: OLD }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(calls).toEqual([]);
  });

  it("answers the section alone, the price in numbers: 'programme.timeRequests.nextMonth'", async () => {
    const { caller, calls } = callerAs(sessionOf('student'));
    await expect(
      caller.programme.timeRequests.nextMonth({ enrollmentId: OWN }),
    ).resolves.toStrictEqual(SECTION);
    expect(calls[0]?.slice(0, 3)).toEqual(['nextMonth', CALLER, { enrollmentId: OWN }]);
  });

  // 006:T042 (§H 59 (1); red first): keyed, counted, the section answered alone.
  it("hands nextLeaving the validated set and answers the section alone: 'programme.timeRequests.nextLeaving'", async () => {
    const { caller, calls } = callerAs(sessionOf('student'));
    await expect(
      caller.programme.timeRequests.nextLeaving({ ...LEAVING, leavingSlotIds: [OLD, OLD] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(calls).toEqual([]);
    await expect(caller.programme.timeRequests.nextLeaving(LEAVING)).resolves.toStrictEqual(
      SECTION,
    );
    // 006:T060 (rule d): and the request's country, none here.
    expect(calls[0]).toEqual(['nextLeaving', CALLER, LEAVING, null]);
  });

  it("hands nextOptions the kind and the replaced time: 'programme.timeRequests.nextOptions'", async () => {
    const { caller, calls } = callerAs(sessionOf('teacher'));
    await caller.programme.timeRequests.nextOptions({ enrollmentId: OWN, kind: 'next_add' });
    expect(calls[0]).toEqual(['nextOptions', CALLER, { enrollmentId: OWN, kind: 'next_add' }]);
  });
});
