// T029 of specs/005-certification: `notifications.*` as the user surface serves it (FR-632; SRS DEC-142;
// R-MOBILE-13). The authorization-test gate (`scripts/authz-test-gate.ts`) reads module specs, so each
// path's refusals are named here, beside the attacks of `tests/adversarial/notifications.attacks.ts`.
//
// The user kind: an anonymous caller UNAUTHENTICATED, a suspended or banned account ACCOUNT_RESTRICTED,
// none reaching the service; a student and a teacher both reach it with the session's own account,
// never the input's (R-GENDER-4). The answer is parsed by its schema, so nothing else of a row leaves;
// a surface built without the service fails closed.
import { beforeEach, describe, expect, it } from 'vitest';

import type { RateLimiter } from '../../platform/guards/rate-limit.guard.js';
import { createLogger } from '../../platform/logging/logger.js';
import { type AppServices, createAppContext, type UserSession } from '../../surfaces/context.js';
import { createAppCallerFactory, createAppRouter } from '../../surfaces/procedures.js';
import { notificationsRouter } from './notifications.router.js';

const CALLER = '0199d0a0-0000-7000-8000-00000000c0a1';
const OTHER = '0199d0a0-0000-7000-8000-00000000c0a2';
const ROW = '0199d0a0-0000-7000-8000-00000000c0d1';
const AT = '2026-12-15T10:00:00.000Z';
const PAGE = {
  items: [
    { notificationId: ROW, kind: 'session_reminder', group: 'today', read: false, createdAt: AT },
  ],
  timezone: 'Africa/Cairo',
  answeredAt: AT,
};

const callerFor = createAppCallerFactory(createAppRouter({ notifications: notificationsRouter }));
type Caller = ReturnType<typeof callerFor>;
type Standing = 'student' | 'teacher' | 'suspended' | 'banned';

function sessionOf(standing: Standing): UserSession {
  const base = {
    userId: CALLER,
    sessionId: '0199d0a0-0000-7000-8000-00000000c0c9',
    gender: 'female' as const,
    preferredLanguage: 'ar' as const,
  };
  if (standing === 'student') return { ...base, role: 'student', accountStatus: 'active' };
  return {
    ...base,
    role: 'teacher',
    accountStatus: standing === 'teacher' ? 'active' : standing,
    teacher: {
      verificationStatus: 'approved',
      payoutVerified: true,
      applicationStatus: 'approved',
    },
  };
}

let reached: unknown[][];
let counted: string[];
beforeEach(() => {
  reached = [];
  counted = [];
});

function callerAs(session: UserSession | null, bound = true): Caller {
  // Each answer carries more than its schema, which the surface must drop.
  const answers =
    (name: string, answer: object) =>
    async (...args: unknown[]) => {
      reached.push([name, ...args.slice(0, -1)]);
      return { ...answer, title: 'x', userId: OTHER };
    };
  const notifications = {
    list: answers('list', { ...PAGE, items: [{ ...PAGE.items[0], studentName: 'أحمد' }] }),
    unreadCount: answers('unreadCount', { unread: 2 }),
    markRead: answers('markRead', { notificationId: ROW, readAt: AT }),
    markAllRead: answers('markAllRead', { marked: 2 }),
  };
  // The build gate reads one setting first, and admits a call while it cannot.
  const settings = { read: async () => Promise.reject(new Error('no setting in this spec')) };
  const services = {
    settings,
    ...(bound ? { notifications } : {}),
  } as unknown as AppServices;
  const rateLimiter = {
    check: async (key: string) => void counted.push(key),
  } as unknown as RateLimiter;
  const log = createLogger({ level: 'info', destination: { write: () => undefined } });
  return callerFor(
    createAppContext({ session, log, rateLimiter, clientAddress: '203.0.113.9', services }),
  );
}

const refused = (code: string) =>
  expect.objectContaining({ cause: expect.objectContaining({ code }) });

const CALLS = {
  'notifications.list': (caller: Caller, extra: object = {}) =>
    caller.notifications.list({ cursor: ROW, ...extra }),
  'notifications.unreadCount': (caller: Caller, extra: object = {}) =>
    caller.notifications.unreadCount({ ...extra }),
  'notifications.markRead': (caller: Caller, extra: object = {}) =>
    caller.notifications.markRead({ notificationId: ROW, ...extra }),
  'notifications.markAllRead': (caller: Caller, extra: object = {}) =>
    caller.notifications.markAllRead({ ...extra }),
} as const;
const PATHS = Object.keys(CALLS) as (keyof typeof CALLS)[];

describe('the notifications procedures (005:T029)', () => {
  it.each([
    'notifications.list',
    'notifications.unreadCount',
    'notifications.markRead',
    'notifications.markAllRead',
  ] as const)('%s refuses an anonymous caller UNAUTHENTICATED, reaching nothing', async (path) => {
    await expect(CALLS[path](callerAs(null))).rejects.toEqual(refused('UNAUTHENTICATED'));
    expect(reached).toEqual([]);
  });

  it.each(PATHS)('%s refuses a suspended or a banned account ACCOUNT_RESTRICTED', async (path) => {
    for (const standing of ['suspended', 'banned'] as const) {
      await expect(CALLS[path](callerAs(sessionOf(standing))), standing).rejects.toEqual(
        refused('ACCOUNT_RESTRICTED'),
      );
    }
    expect(reached).toEqual([]);
  });

  it.each(PATHS)('%s refuses another user, a gender or a size in its input', async (path) => {
    for (const extra of [{ userId: OTHER }, { gender: 'male' }, { limit: 500 }]) {
      await expect(CALLS[path](callerAs(sessionOf('student')), extra)).rejects.toMatchObject({
        code: 'BAD_REQUEST',
      });
    }
    expect(reached).toEqual([]);
  });

  it('hands the service the session’s own account, for either role, under the default limit', async () => {
    for (const standing of ['student', 'teacher'] as const) {
      reached = [];
      const caller = callerAs(sessionOf(standing));
      for (const path of PATHS) await CALLS[path](caller);
      expect(reached, standing).toEqual([
        ['list', { userId: CALLER }, { cursor: ROW }],
        ['unreadCount', { userId: CALLER }],
        ['markRead', { userId: CALLER }, { notificationId: ROW }],
        ['markAllRead', { userId: CALLER }],
      ]);
    }
    expect(new Set(counted)).toEqual(new Set(['rate_limit_signed_in_default']));
  });

  it('answers what its schemas hold and nothing else', async () => {
    const caller = callerAs(sessionOf('student'));
    expect(await caller.notifications.list({})).toEqual(PAGE);
    expect(await caller.notifications.unreadCount({})).toEqual({ unread: 2 });
    expect(await caller.notifications.markRead({ notificationId: ROW })).toEqual({
      notificationId: ROW,
      readAt: AT,
    });
    expect(await caller.notifications.markAllRead({})).toEqual({ marked: 2 });
  });

  it.each(PATHS)('%s fails closed on a surface built without the service', async (path) => {
    await expect(CALLS[path](callerAs(sessionOf('student'), false))).rejects.toEqual(
      refused('INTERNAL'),
    );
  });
});
