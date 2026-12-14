// R3 T094 of specs/004-sessions — the administrator surface's `chatBlocks` namespace as it is served
// (SRS FR-ADMIN-4 as amended; FR-518): `ofUser` and `ofEnrollment`, the blocks on a user's and on an
// enrollment's panel, every block and lift with its time; `lift`, an administrator's lift of a
// standing block with a typed reason. Every procedure is the administrator kind: an anonymous caller
// and an unverified second factor are refused, reaching nothing and writing nothing. Each read
// writes one `chat_blocks.viewed` entry on its user or enrollment; a lift writes one
// `chat_block.lifted` entry on the block's enrollment, the reason typed as the entry's reason; a
// block already lifted writes none (the lift on record stands). What the service decides is
// `chat-block.service.spec.ts`'. Red first.
import { describe, expect, it } from 'vitest';

import type { AuditRecord } from '../../platform/audit/audit-writer.js';
import { RateLimiter } from '../../platform/guards/rate-limit.guard.js';
import { createLogger } from '../../platform/logging/logger.js';
import {
  type AdminSession,
  type AdminSurfaceServices,
  createAdminContext,
} from '../../surfaces/context.js';
import {
  createAdminCallerFactory,
  createAdminRouter,
  toErrorShape,
} from '../../surfaces/procedures.js';
import { unusedAdminServices } from '../../surfaces/services.fixtures.js';
import { chatBlocksAdminRouter } from './chat.router.js';
import type { ChatBlockAdministration } from './chat.service.js';

const log = createLogger({ level: 'info', destination: { write: () => undefined } });
const router = createAdminRouter({ chatBlocks: chatBlocksAdminRouter });
const callerFor = createAdminCallerFactory(router);
type Caller = ReturnType<typeof callerFor>;

const ADMIN = '0199d0a0-0000-7000-8000-00000000ad01';
const USER = '0199d0a0-0000-7000-8000-00000000c001';
const OTHER = '0199d0a0-0000-7000-8000-00000000c002';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';
const BLOCK = '0199d0a0-0000-7000-8000-0000000000b1';
const REASON = 'طلب الطالب رفع الحظر بعد الصلح';
const TX = { stand: 'in' };

const RECORD = {
  blockId: BLOCK,
  enrollmentId: ENROLLMENT,
  blockerUserId: USER,
  blockedUserId: OTHER,
  blockedAt: '2026-12-14T10:00:00.000Z',
} as const;
const LIFTED = { ...RECORD, liftedAt: '2026-12-14T11:00:00.000Z', liftedBy: 'admin' } as const;

function servicesOver(reached: unknown[][], lifted: boolean): ChatBlockAdministration {
  return {
    ofUser: async (tx, input) => {
      reached.push(['ofUser', tx, input]);
      // A field no schema names, as a careless service might add it: stripped.
      return { blocks: [{ ...RECORD, extra: 'x' }] } as never;
    },
    ofEnrollment: async (tx, input) => {
      reached.push(['ofEnrollment', tx, input]);
      return { blocks: [RECORD], nextCursor: BLOCK };
    },
    lift: async (tx, adminId, input) => {
      reached.push(['lift', tx, adminId, input]);
      return { lifted, block: LIFTED };
    },
  };
}

interface Surface {
  readonly written: AuditRecord[];
  readonly reached: unknown[][];
  readonly as: (session: AdminSession | null) => Caller;
  readonly verified: () => Caller;
}

function surfaceOver({ lifted = true, bound = true } = {}): Surface {
  const reached: unknown[][] = [];
  const chatBlocks = servicesOver(reached, lifted);
  const services = new Proxy(unusedAdminServices, {
    get: (target, name, receiver) =>
      name === 'chatBlocks'
        ? bound
          ? chatBlocks
          : undefined
        : Reflect.get(target, name, receiver),
  }) as AdminSurfaceServices;
  const written: AuditRecord[] = [];
  const pending: AuditRecord[] = [];
  const administration = {
    transactions: {
      run: async <T>(work: (tx: typeof TX) => Promise<T>): Promise<T> => {
        pending.length = 0;
        const answer = await work(TX);
        written.push(...pending);
        return answer;
      },
    },
    auditWriter: {
      write: async (_tx: typeof TX, record: AuditRecord) => void pending.push(record),
    },
  };
  const rateLimiter = { check: async () => undefined } as unknown as RateLimiter;
  const as = (session: AdminSession | null) =>
    callerFor(
      createAdminContext({
        session,
        log,
        administration: administration as never,
        services,
        rateLimiter,
        clientAddress: '203.0.113.9',
      }),
    );
  return {
    written,
    reached,
    as,
    verified: () => as({ adminId: ADMIN, sessionId: ADMIN, mfaVerified: true }),
  };
}

async function codeOf(call: Promise<unknown>): Promise<string> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (thrown === undefined) throw new Error('expected a refusal');
  return (toErrorShape(thrown as Parameters<typeof toErrorShape>[0]).body as { code: string }).code;
}

const calls = {
  'chatBlocks.ofUser': (caller: Caller) => caller.chatBlocks.ofUser({ targetUserId: USER }),
  'chatBlocks.ofEnrollment': (caller: Caller) =>
    caller.chatBlocks.ofEnrollment({ enrollmentId: ENROLLMENT }),
  'chatBlocks.lift': (caller: Caller) => caller.chatBlocks.lift({ blockId: BLOCK, reason: REASON }),
} as const;

describe('the administrator kind (R3 T094)', () => {
  it.each(Object.keys(calls) as (keyof typeof calls)[])(
    '%s refuses an anonymous caller and an unverified second factor, reaching nothing and writing nothing',
    async (path) => {
      const surface = surfaceOver();
      expect(await codeOf(calls[path](surface.as(null)))).toBe('UNAUTHENTICATED');
      expect(
        await codeOf(
          calls[path](surface.as({ adminId: ADMIN, sessionId: ADMIN, mfaVerified: false })),
        ),
      ).toBe('MFA_REQUIRED');
      expect(surface.reached).toEqual([]);
      expect(surface.written).toEqual([]);
    },
  );

  it.each(Object.keys(calls) as (keyof typeof calls)[])(
    '%s fails closed INTERNAL on a surface built without the services, writing nothing',
    async (path) => {
      const surface = surfaceOver({ bound: false });
      expect(await codeOf(calls[path](surface.verified()))).toBe('INTERNAL');
      expect(surface.written).toEqual([]);
    },
  );
});

describe('chatBlocks.ofUser and .ofEnrollment (R3 T094)', () => {
  it('ofUser: reads on the call’s transaction, one chat_blocks.viewed on the user, stripped to the schema', async () => {
    const surface = surfaceOver();
    const page = await surface.verified().chatBlocks.ofUser({ targetUserId: USER });
    expect(surface.reached).toEqual([['ofUser', TX, { targetUserId: USER }]]);
    expect(page).toEqual({ blocks: [RECORD] });
    expect(surface.written).toEqual([
      { adminId: ADMIN, action: 'chat_blocks.viewed', targetType: 'user', targetId: USER },
    ]);
  });

  it('ofEnrollment: one chat_blocks.viewed on the enrollment, the cursor passed on', async () => {
    const surface = surfaceOver();
    const page = await surface.verified().chatBlocks.ofEnrollment({ enrollmentId: ENROLLMENT });
    expect(page).toEqual({ blocks: [RECORD], nextCursor: BLOCK });
    expect(surface.written).toEqual([
      {
        adminId: ADMIN,
        action: 'chat_blocks.viewed',
        targetType: 'enrollment',
        targetId: ENROLLMENT,
      },
    ]);
  });

  it('refuses an input naming anything else VALIDATION_FAILED, reaching nothing', async () => {
    const surface = surfaceOver();
    expect(
      await codeOf(
        surface.verified().chatBlocks.ofUser({ targetUserId: USER, gender: 'male' } as never),
      ),
    ).toBe('VALIDATION_FAILED');
    expect(surface.reached).toEqual([]);
  });
});

describe('chatBlocks.lift (R3 T094)', () => {
  it('lifts as the session’s administrator, one chat_block.lifted on the enrollment with the typed reason', async () => {
    const surface = surfaceOver();
    const answer = await surface.verified().chatBlocks.lift({ blockId: BLOCK, reason: REASON });
    expect(surface.reached).toEqual([['lift', TX, ADMIN, { blockId: BLOCK, reason: REASON }]]);
    expect(answer).toEqual(LIFTED);
    expect(surface.written).toEqual([
      {
        adminId: ADMIN,
        action: 'chat_block.lifted',
        targetType: 'enrollment',
        targetId: ENROLLMENT,
        reason: REASON,
        after: { blockId: BLOCK, liftedAt: LIFTED.liftedAt },
      },
    ]);
  });

  it('writes no entry for a block already lifted, answering it as it is', async () => {
    const surface = surfaceOver({ lifted: false });
    expect(await surface.verified().chatBlocks.lift({ blockId: BLOCK, reason: REASON })).toEqual(
      LIFTED,
    );
    expect(surface.written).toEqual([]);
  });

  it('refuses a blank reason VALIDATION_FAILED, reaching nothing', async () => {
    const surface = surfaceOver();
    expect(
      await codeOf(surface.verified().chatBlocks.lift({ blockId: BLOCK, reason: '   ' })),
    ).toBe('VALIDATION_FAILED');
    expect(surface.reached).toEqual([]);
  });
});
