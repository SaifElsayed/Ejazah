// T037 of specs/004-sessions — `chat.list` and `chat.send` as the user surface serves them
// (contracts/app-surface.md, "`chat`"; contracts/README.md, "Callers"; FR-488, FR-491).
//
// Both are the participant kind: an anonymous caller is UNAUTHENTICATED and a suspended or banned
// account, student or teacher, ACCOUNT_RESTRICTED, none of them reaching the service. The service
// is handed the caller's own account and the validated input, never anything else the input says
// (R-GENDER-4); what it answers is parsed by the output schema, which strips any field it does not
// name (no storage key, no sender id); its NOT_FOUND reaches the client with no field. `chat.send`
// is counted under its own limit, `rate_limit_chat_message`, per caller (FR-491); `chat.list`
// under the signed-in default. The authorization gate (R-MOBILE-13) reads these cases by path.
// What the service decides is chat.service.spec.ts'.
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import {
  type RateLimiter,
  SIGNED_IN_DEFAULT_RATE_LIMIT,
} from '../../platform/guards/rate-limit.guard.js';
import type { LiveBus, LiveMessage } from '../../platform/live/live-bus.js';
import type { LiveRegistry } from '../../platform/live/live-registry.js';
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
  unusedCheckoutServices,
  unusedDiscoveryServices,
  unusedIdentityServices,
  unusedSessionsServices,
  unusedTeacherProfileServices,
  unusedVerificationServices,
} from '../../surfaces/services.fixtures.js';
import { CHAT_MESSAGE_RATE_LIMIT, chatRouter } from './chat.router.js';
import type { ChatServices } from './chat.service.js';

const CALLER = '0199d0a0-0000-7000-8000-00000000d001';
const ENROLLMENT = '0199d0a0-0000-7000-8000-00000000d0e1';
const NOWHERE = '0199d0a0-0000-7000-8000-00000000d0ff';
const MESSAGE = '0199d0a0-0000-7000-8000-00000000d0f1';
const KEY = 'chat-send-key-0199d0a0';

const surfaceRouter = createAppRouter({ chat: chatRouter });
const callerFor = createAppCallerFactory(surfaceRouter);
type Caller = ReturnType<typeof callerFor>;

type Who =
  | 'student'
  | 'teacher'
  | 'suspended student'
  | 'banned student'
  | 'suspended teacher'
  | 'banned teacher';

function sessionOf(who: Who): UserSession {
  const base = {
    userId: CALLER,
    sessionId: '0199d0a0-0000-7000-8000-00000000d0f9',
    gender: 'female' as const,
    preferredLanguage: 'ar' as const,
  };
  const accountStatus = who.startsWith('suspended')
    ? 'suspended'
    : who.startsWith('banned')
      ? 'banned'
      : 'active';
  if (who.endsWith('teacher')) {
    return {
      ...base,
      role: 'teacher',
      accountStatus,
      teacher: {
        verificationStatus: accountStatus === 'active' ? 'approved' : accountStatus,
        payoutVerified: true,
        applicationStatus: 'approved',
      },
    };
  }
  return { ...base, role: 'student', accountStatus };
}

const item = {
  messageId: MESSAGE,
  mine: true,
  body: 'السلام عليكم',
  sentAt: '2026-11-11T10:00:00.000Z',
  purged: false,
};

let calls: unknown[][];
let limited: unknown[][];

const chat: ChatServices = {
  list: async (caller, input) => {
    calls.push(['list', caller, input]);
    if (input.enrollmentId !== ENROLLMENT) throw new DomainError('NOT_FOUND');
    // Fields no schema names, as a careless service might add them: stripped.
    return {
      messages: [{ ...item, senderUserId: CALLER, attachmentKey: 'chat/x.pdf' }],
      nextCursor: MESSAGE,
    } as never;
  },
  send: async (caller, input) => {
    calls.push(['send', caller, input]);
    if (input.enrollmentId !== ENROLLMENT) throw new DomainError('NOT_FOUND');
    return { ...item, body: input.body, senderUserId: CALLER } as never;
  },
  // R3 T094.
  block: async (caller, input) => {
    calls.push(['block', caller, input]);
    if (input.enrollmentId !== ENROLLMENT) throw new DomainError('NOT_FOUND');
    // A field no schema names, as a careless service might add it: stripped.
    return { blockedByMe: true, blockedUserId: CALLER } as never;
  },
  unblock: async (caller, input) => {
    calls.push(['unblock', caller, input]);
    if (input.enrollmentId !== ENROLLMENT) throw new DomainError('NOT_FOUND');
    return { blockedByMe: false };
  },
  // T038.
  attachmentLink: async (caller, input) => {
    calls.push(['attachmentLink', caller, input]);
    if (input.messageId !== MESSAGE) throw new DomainError('NOT_FOUND');
    // A field no schema names, as a careless service might add it: stripped.
    return { ...linked, attachmentKey: 'chat/x.pdf' } as never;
  },
};

// T038: what `chat.attachmentLink` answers.
const linked = { url: 'https://files.invalid/chat/x.pdf?sig=1', expiresAt: '2026-11-11T10:05:00Z' };

beforeEach(() => {
  calls = [];
  limited = [];
});

function callerAs(session: UserSession | null): Caller {
  const services = {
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
    chat,
    certification: unusedCertificationServices,
    moderation: unusedModerationServices,
  } satisfies AppServices;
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

/** The kernel's one shape of what `call` threw. */
async function shapeOf(call: Promise<unknown>): Promise<ReturnType<typeof toErrorShape>> {
  const thrown: unknown = await call.catch((error: unknown) => error);
  return toErrorShape(thrown as Parameters<typeof toErrorShape>[0]);
}

const procedures = {
  'chat.list': (caller: Caller, enrollmentId = ENROLLMENT) => caller.chat.list({ enrollmentId }),
  'chat.send': (caller: Caller, enrollmentId = ENROLLMENT) =>
    caller.chat.send({ enrollmentId, body: 'السلام عليكم', idempotencyKey: KEY }),
  // T038.
  'chat.attachmentLink': (caller: Caller, messageId = MESSAGE) =>
    caller.chat.attachmentLink({ messageId }),
  // R3 T094.
  'chat.block': (caller: Caller, enrollmentId = ENROLLMENT) => caller.chat.block({ enrollmentId }),
  'chat.unblock': (caller: Caller, enrollmentId = ENROLLMENT) =>
    caller.chat.unblock({ enrollmentId }),
} as const;

// R3 T094 (SRS DEC-137, FR-SESS-22; FR-518): the block and its lift, the participant kind, under the
// signed-in default; the service handed the caller's own account and the enrollment alone. The
// anonymous refusal names both paths in its own table, so the authorization gate (T028) reads it.
it.each(['chat.block', 'chat.unblock'] as const)(
  "refuses an anonymous caller UNAUTHENTICATED before the service: '%s' (R3 T094)",
  async (path) => {
    await expect(procedures[path](callerAs(null))).rejects.toEqual(refused('UNAUTHENTICATED'));
    expect(calls).toEqual([]);
  },
);

describe.each(['chat.block', 'chat.unblock'] as const)("'%s' (R3 T094)", (path) => {
  it.each(['suspended student', 'banned student', 'suspended teacher', 'banned teacher'] as const)(
    `refuses a %s ACCOUNT_RESTRICTED before the service: '${path}'`,
    async (who) => {
      await expect(procedures[path](callerAs(sessionOf(who)))).rejects.toEqual(
        refused('ACCOUNT_RESTRICTED'),
      );
      expect(calls).toEqual([]);
    },
  );

  it.each(['student', 'teacher'] as const)(
    `hands the service the %s's own account and the enrollment alone, the answer stripped: '${path}'`,
    async (who) => {
      const answer = await callerAs(sessionOf(who)).chat[
        path === 'chat.block' ? 'block' : 'unblock'
      ]({
        enrollmentId: ENROLLMENT,
        userId: '0199d0a0-0000-7000-8000-00000000dbad',
      } as never);
      expect(answer).toEqual({ blockedByMe: path === 'chat.block' });
      expect(calls).toEqual([
        [
          path === 'chat.block' ? 'block' : 'unblock',
          { userId: CALLER },
          { enrollmentId: ENROLLMENT },
        ],
      ]);
    },
  );

  it(`answers the service's NOT_FOUND with no field: '${path}'`, async () => {
    const { status, body } = await shapeOf(
      procedures[path](callerAs(sessionOf('student')), NOWHERE),
    );
    expect(status).toBe(404);
    expect(Object.keys(body).sort()).toEqual(['code', 'message']);
  });

  it(`is counted under the signed-in default: '${path}'`, async () => {
    await procedures[path](callerAs(sessionOf('student')));
    expect(limited.map(([key]) => key)).toEqual([SIGNED_IN_DEFAULT_RATE_LIMIT]);
  });
});

describe("'chat.list' (T037)", () => {
  it("refuses an anonymous caller UNAUTHENTICATED before the service: 'chat.list'", async () => {
    await expect(procedures['chat.list'](callerAs(null))).rejects.toEqual(
      refused('UNAUTHENTICATED'),
    );
    expect(calls).toEqual([]);
  });

  it.each(['suspended student', 'banned student', 'suspended teacher', 'banned teacher'] as const)(
    "refuses a %s ACCOUNT_RESTRICTED before the service: 'chat.list'",
    async (who) => {
      await expect(procedures['chat.list'](callerAs(sessionOf(who)))).rejects.toEqual(
        refused('ACCOUNT_RESTRICTED'),
      );
      expect(calls).toEqual([]);
    },
  );

  it.each(['student', 'teacher'] as const)(
    "hands the service the %s's own account and the enrollment, the answer stripped to the contract: 'chat.list'",
    async (who) => {
      expect(await procedures['chat.list'](callerAs(sessionOf(who)))).toEqual({
        messages: [item],
        nextCursor: MESSAGE,
      });
      expect(calls).toEqual([['list', { userId: CALLER }, { enrollmentId: ENROLLMENT }]]);
    },
  );

  it("answers the service's NOT_FOUND with no field: 'chat.list'", async () => {
    const { status, body } = await shapeOf(
      procedures['chat.list'](callerAs(sessionOf('student')), NOWHERE),
    );
    expect(status).toBe(404);
    expect(Object.keys(body).sort()).toEqual(['code', 'message']);
  });

  it("refuses an input that is not an enrollment id VALIDATION_FAILED before the service: 'chat.list'", async () => {
    const { body } = await shapeOf(
      callerAs(sessionOf('student')).chat.list({ enrollmentId: 'mine' }),
    );
    expect(body.code).toBe('VALIDATION_FAILED');
    expect(calls).toEqual([]);
  });

  it("is counted under the signed-in default: 'chat.list'", async () => {
    await procedures['chat.list'](callerAs(sessionOf('student')));
    expect(limited.map(([key]) => key)).toEqual([SIGNED_IN_DEFAULT_RATE_LIMIT]);
  });
});

describe("'chat.send' (T037)", () => {
  it("refuses an anonymous caller UNAUTHENTICATED before the service: 'chat.send'", async () => {
    await expect(procedures['chat.send'](callerAs(null))).rejects.toEqual(
      refused('UNAUTHENTICATED'),
    );
    expect(calls).toEqual([]);
  });

  it.each(['suspended student', 'banned student', 'suspended teacher', 'banned teacher'] as const)(
    "refuses a %s ACCOUNT_RESTRICTED before the service: 'chat.send'",
    async (who) => {
      await expect(procedures['chat.send'](callerAs(sessionOf(who)))).rejects.toEqual(
        refused('ACCOUNT_RESTRICTED'),
      );
      expect(calls).toEqual([]);
    },
  );

  it.each(['student', 'teacher'] as const)(
    "hands the service the %s's own account and the input with its key, the answer stripped: 'chat.send'",
    async (who) => {
      expect(await procedures['chat.send'](callerAs(sessionOf(who)))).toEqual(item);
      expect(calls).toEqual([
        [
          'send',
          { userId: CALLER },
          { enrollmentId: ENROLLMENT, body: 'السلام عليكم', idempotencyKey: KEY },
        ],
      ]);
    },
  );

  it("answers the service's NOT_FOUND with no field: 'chat.send'", async () => {
    const { status, body } = await shapeOf(
      procedures['chat.send'](callerAs(sessionOf('teacher')), NOWHERE),
    );
    expect(status).toBe(404);
    expect(Object.keys(body).sort()).toEqual(['code', 'message']);
  });

  it("refuses a blank body VALIDATION_FAILED before the service: 'chat.send'", async () => {
    const { body } = await shapeOf(
      callerAs(sessionOf('student')).chat.send({
        enrollmentId: ENROLLMENT,
        body: '   ',
        idempotencyKey: KEY,
      }),
    );
    expect(body.code).toBe('VALIDATION_FAILED');
    expect(calls).toEqual([]);
  });

  it("is counted under rate_limit_chat_message per caller, not the default: 'chat.send'", async () => {
    await procedures['chat.send'](callerAs(sessionOf('student')));
    expect(CHAT_MESSAGE_RATE_LIMIT).toBe('rate_limit_chat_message');
    expect(limited).toEqual([
      [CHAT_MESSAGE_RATE_LIMIT, { kind: 'user', userId: CALLER }, 'chat.send'],
    ]);
  });
});

// T038 of specs/004-sessions: `chat.attachmentLink`, the participant kind, a read under the signed-in
// default; the caller's own account and the message handed to the service; the link answered, a key
// stripped.
describe("'chat.attachmentLink' (T038)", () => {
  it("refuses an anonymous caller UNAUTHENTICATED before the service: 'chat.attachmentLink'", async () => {
    await expect(procedures['chat.attachmentLink'](callerAs(null))).rejects.toEqual(
      refused('UNAUTHENTICATED'),
    );
    expect(calls).toEqual([]);
  });

  it.each(['suspended student', 'banned student', 'suspended teacher', 'banned teacher'] as const)(
    "refuses a %s ACCOUNT_RESTRICTED before the service: 'chat.attachmentLink'",
    async (who) => {
      await expect(procedures['chat.attachmentLink'](callerAs(sessionOf(who)))).rejects.toEqual(
        refused('ACCOUNT_RESTRICTED'),
      );
      expect(calls).toEqual([]);
    },
  );

  it.each(['student', 'teacher'] as const)(
    "hands the service the %s's own account and the message, the link answered with no key: 'chat.attachmentLink'",
    async (who) => {
      expect(await procedures['chat.attachmentLink'](callerAs(sessionOf(who)))).toEqual(linked);
      expect(calls).toEqual([['attachmentLink', { userId: CALLER }, { messageId: MESSAGE }]]);
    },
  );

  it("answers the service's NOT_FOUND with no field: 'chat.attachmentLink'", async () => {
    const { status, body } = await shapeOf(
      procedures['chat.attachmentLink'](callerAs(sessionOf('student')), NOWHERE),
    );
    expect(status).toBe(404);
    expect(Object.keys(body).sort()).toEqual(['code', 'message']);
  });

  it("is counted under the signed-in default: 'chat.attachmentLink'", async () => {
    await procedures['chat.attachmentLink'](callerAs(sessionOf('teacher')));
    expect(limited.map(([key]) => key)).toEqual([SIGNED_IN_DEFAULT_RATE_LIMIT]);
  });
});

// T066 of specs/004-sessions (the note under T066, Q3 (a)): `chat.send` hands the service the
// request's own after-commit list, `ctx.live`, which the participant kind sends once the handler
// resolves and drops when it throws.
describe("'chat.send': the request's live list (T066)", () => {
  const EVENT = { type: 'chat', enrollmentId: ENROLLMENT, message: item } as const;

  function liveCaller(fails: boolean) {
    const published: LiveMessage[] = [];
    const bus: LiveBus = {
      publish: (message) => void published.push(message),
      subscribe: () => () => undefined,
    };
    const adding: ChatServices = {
      ...chat,
      send: async (caller, input, _log, live) => {
        calls.push(['send', caller, input]);
        live.afterCommit([caller.userId], EVENT);
        if (fails) throw new DomainError('CHAT_CLOSED');
        return item;
      },
    };
    const services = {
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
      chat: adding,
      certification: unusedCertificationServices,
      moderation: unusedModerationServices,
    } satisfies AppServices;
    const caller = callerFor(
      createAppContext({
        session: sessionOf('student'),
        log: createLogger({ level: 'info', destination: { write: () => undefined } }),
        rateLimiter: { check: async () => undefined } as unknown as RateLimiter,
        clientAddress: '203.0.113.9',
        services,
        live: { bus, registry: {} as LiveRegistry },
      }),
    );
    return { caller, published };
  }

  it('sends what the service added once the handler resolved', async () => {
    const { caller, published } = liveCaller(false);
    await procedures['chat.send'](caller);
    expect(published).toEqual([{ to: [CALLER], event: EVENT }]);
  });

  it('drops what the service added when it throws', async () => {
    const { caller, published } = liveCaller(true);
    await expect(procedures['chat.send'](caller)).rejects.toEqual(refused('CHAT_CLOSED'));
    expect(published).toEqual([]);
  });
});
