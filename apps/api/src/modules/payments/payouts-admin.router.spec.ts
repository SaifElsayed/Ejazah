// 003:T105 — the administrator surface's `payouts` namespace as it is served (SRS DEC-89; the note
// under T105). Every procedure is the administrator kind: each refuses an anonymous caller and one
// whose second factor is not verified, reaching no service and writing nothing. Each signed-in call
// writes exactly its one audit entry: `payouts.listed` naming the reader, `payouts.viewed` naming the
// teacher, `payout_release.marked` naming the marked release's teacher (`user`); a replayed mark
// writes none. The output schema strips what it does not name. What the reads answer and what the
// mark refuses are `payouts.service.spec.ts`'s; the mark once under a race is
// `tests/db-integrity/payout-mark-race.spec.ts`'s. 003:T126 (SRS DEC-96's last clause; Q15 (a)): the
// mark's and the unmark's entries carry the release the service answered as `after`, its id,
// enrollment, part and amount, the target staying the teacher; three releases of one teacher, 7,000,
// 1,750 and 2,800 EGP, each entry naming its own.
import { piasters } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { AuditRecord } from '../../platform/audit/audit-writer.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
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
import { payoutsAdminRouter } from './payouts-admin.router.js';

const log = createLogger({ level: 'info', destination: { write: () => undefined } });
const router = createAdminRouter({ payouts: payoutsAdminRouter });
const callerFor = createAdminCallerFactory(router);
type PayoutsCaller = ReturnType<typeof callerFor>;

const ADMIN = '0199d0a0-0000-7000-8000-00000000ad01';
const TEACHER = '0199d0a0-0000-7000-8000-0000000000a1';
const RELEASE = '0199d0a0-0000-7000-8000-0000000000b1';
/** 003:T126: three releases of TEACHER's, as the service answers each (ids and an amount). */
const RELEASES = {
  [RELEASE]: {
    releaseId: RELEASE,
    enrollmentId: '0199d0a0-0000-7000-8000-0000000000c1',
    milestone: 'recitation_end',
    amount_piasters: piasters(700_000),
  },
  '0199d0a0-0000-7000-8000-0000000000b2': {
    releaseId: '0199d0a0-0000-7000-8000-0000000000b2',
    enrollmentId: '0199d0a0-0000-7000-8000-0000000000c2',
    milestone: 'ijazah_half',
    amount_piasters: piasters(175_000),
  },
  '0199d0a0-0000-7000-8000-0000000000b3': {
    releaseId: '0199d0a0-0000-7000-8000-0000000000b3',
    enrollmentId: '0199d0a0-0000-7000-8000-0000000000c3',
    milestone: 'direct_end',
    amount_piasters: piasters(280_000),
  },
} as const;
const releaseOf = (releaseId: string) => RELEASES[releaseId as keyof typeof RELEASES];
/** 006:T032: an excused release of 385.00 EGP (006:T035's example) on the enrollment of a recitation teacher's dropout. */
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000c9';
const EXCUSED = {
  releaseId: '0199d0a0-0000-7000-8000-0000000000b9',
  enrollmentId: ENROLLMENT,
  milestone: 'dropout_excused',
  amount_piasters: piasters(38_500),
} as const;
const EXCUSE_REASON = 'the teacher fell ill';
const KEY = 'mark-key-0000000001';
const REASON = 'marked by mistake: the transfer did not go through';
const TX = { stand: 'in' };

const FIGURES = {
  held_piasters: 700_000,
  dueNow_piasters: 700_000,
  paid_piasters: 0,
  paidThisMonth_piasters: 0,
  takenOff_piasters: 70_000,
} as const;

interface Surface {
  readonly written: AuditRecord[];
  readonly reached: unknown[][];
  readonly as: (session: AdminSession | null) => PayoutsCaller;
  readonly verified: () => PayoutsCaller;
}

function surfaceOver(replayed = false): Surface {
  const reached: unknown[][] = [];
  const payouts: AdminSurfaceServices['payouts'] = {
    list: async (tx, adminId, input) => {
      reached.push(['list', tx, adminId, input]);
      return {
        totals: FIGURES,
        items: [{ ...FIGURES, teacher: { userId: TEACHER, displayName: 'سارة' }, extra: 'x' }],
      } as never;
    },
    get: async (tx, adminId, teacherUserId) => {
      reached.push(['get', tx, adminId, teacherUserId]);
      return {
        teacher: { userId: TEACHER, displayName: 'سارة' },
        figures: FIGURES,
        releases: [],
        deductions: [],
        payoutReference: 'rcp_secret',
      } as never;
    },
    mark: async (tx, adminId, input) => {
      reached.push(['mark', tx, adminId, input]);
      return { teacherUserId: TEACHER, release: releaseOf(input.releaseId), replayed };
    },
    unmark: async (tx, adminId, input) => {
      reached.push(['unmark', tx, adminId, input]);
      return { teacherUserId: TEACHER, release: releaseOf(input.releaseId), replayed };
    },
    // 006:T032: the excused release written at the cap of 385.00 EGP, and its cancel.
    addExcused: async (tx, adminId, input) => {
      reached.push(['addExcused', tx, adminId, input]);
      return { teacherUserId: TEACHER, release: EXCUSED, cap_piasters: piasters(38_500), replayed };
    },
    cancelExcused: async (tx, adminId, input) => {
      reached.push(['cancelExcused', tx, adminId, input]);
      return { teacherUserId: TEACHER, release: EXCUSED, replayed };
    },
    // 006:T062: the pounds an order brought, and their correction.
    recordReceived: async (tx, adminId, input) => {
      reached.push(['recordReceived', tx, adminId, input]);
      return { paymentId: ORDER, received_piasters: piasters(101_333), replayed };
    },
    correctReceived: async (tx, adminId, input) => {
      reached.push(['correctReceived', tx, adminId, input]);
      return {
        paymentId: ORDER,
        received_piasters: piasters(90_000),
        previous_piasters: piasters(101_333),
        replayed,
      };
    },
  };
  const services = new Proxy(unusedAdminServices, {
    get: (target, name, receiver) =>
      name === 'payouts' ? payouts : Reflect.get(target, name, receiver),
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
      write: async (_tx: typeof TX, record: AuditRecord) => {
        pending.push(record);
      },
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

// 006:T062 (SRS DEC-149; FR-813): the pounds an order in another currency brought.
const ORDER = '0199d0a0-0000-7000-8000-000000000077';
const RECEIVED = {
  paymentId: ORDER,
  received_piasters: 101_333,
  reason: REASON,
  idempotencyKey: KEY,
};
const CORRECTED = { ...RECEIVED, received_piasters: 90_000, current_piasters: 101_333 };

describe('payouts.recordReceived and payouts.correctReceived', () => {
  it('are audited on the order with the reason and the figure, the correction with the one it replaced', async () => {
    const surface = surfaceOver();
    await surface.verified().payouts.recordReceived(RECEIVED);
    await surface.verified().payouts.correctReceived(CORRECTED);
    expect(surface.reached).toEqual([
      ['recordReceived', TX, ADMIN, RECEIVED],
      ['correctReceived', TX, ADMIN, CORRECTED],
    ]);
    const entry = { adminId: ADMIN, targetType: 'payment', targetId: ORDER, reason: REASON };
    expect(surface.written).toEqual([
      {
        ...entry,
        action: 'payment.received_recorded',
        after: { paymentId: ORDER, received_piasters: 101_333 },
      },
      {
        ...entry,
        action: 'payment.received_corrected',
        after: { paymentId: ORDER, received_piasters: 90_000, previous_piasters: 101_333 },
      },
    ]);
  });

  it('write no second entry on a replay', async () => {
    const surface = surfaceOver(true);
    await surface.verified().payouts.recordReceived(RECEIVED);
    await surface.verified().payouts.correctReceived(CORRECTED);
    expect(surface.written).toEqual([]);
  });

  it('refuse no reason, a part of a piaster and nothing received, reaching nothing', async () => {
    const surface = surfaceOver();
    for (const wrong of [{ reason: '  ' }, { received_piasters: 0.5 }, { received_piasters: 0 }]) {
      const call = surface.verified().payouts.recordReceived({ ...RECEIVED, ...wrong });
      expect(await codeOf(call)).toBe('VALIDATION_FAILED');
    }
    expect(surface.reached).toEqual([]);
  });
});

describe('the administrator kind', () => {
  const calls = {
    'payouts.list': (caller: PayoutsCaller) => caller.payouts.list({}),
    'payouts.get': (caller: PayoutsCaller) => caller.payouts.get({ teacherUserId: TEACHER }),
    'payouts.mark': (caller: PayoutsCaller) =>
      caller.payouts.mark({ releaseId: RELEASE, idempotencyKey: KEY }),
    'payouts.unmark': (caller: PayoutsCaller) =>
      caller.payouts.unmark({ releaseId: RELEASE, reason: REASON, idempotencyKey: KEY }),
    // 006:T032 (SRS DEC-120).
    'payouts.addExcused': (caller: PayoutsCaller) =>
      caller.payouts.addExcused({
        enrollmentId: ENROLLMENT,
        amount_piasters: 38_500,
        reason: EXCUSE_REASON,
        idempotencyKey: KEY,
      }),
    'payouts.cancelExcused': (caller: PayoutsCaller) =>
      caller.payouts.cancelExcused({
        releaseId: EXCUSED.releaseId,
        reason: EXCUSE_REASON,
        idempotencyKey: KEY,
      }),
    // 006:T062 (FR-813).
    'payouts.recordReceived': (caller: PayoutsCaller) => caller.payouts.recordReceived(RECEIVED),
    'payouts.correctReceived': (caller: PayoutsCaller) => caller.payouts.correctReceived(CORRECTED),
  } as const;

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
});

describe('payouts.list', () => {
  it('reads on the call’s transaction, writes its payouts.listed entry naming the reader, and strips what its schema does not name', async () => {
    const surface = surfaceOver();
    const page = await surface.verified().payouts.list({ dueOnly: true });

    expect(surface.reached).toEqual([['list', TX, ADMIN, { dueOnly: true }]]);
    expect(surface.written).toEqual([
      { adminId: ADMIN, action: 'payouts.listed', targetType: 'admin', targetId: ADMIN },
    ]);
    expect(page.items[0]).not.toHaveProperty('extra');
  });
});

describe('payouts.get', () => {
  it('writes its payouts.viewed entry naming the teacher, and never answers the reference itself', async () => {
    const surface = surfaceOver();
    const detail = await surface.verified().payouts.get({ teacherUserId: TEACHER });

    expect(surface.written).toEqual([
      { adminId: ADMIN, action: 'payouts.viewed', targetType: 'user', targetId: TEACHER },
    ]);
    expect(detail).not.toHaveProperty('payoutReference');
  });
});

describe('payouts.mark («تم الصرف»)', () => {
  it('marks on the call’s transaction with the session’s administrator, audited on the teacher with the release', async () => {
    const surface = surfaceOver();
    await surface.verified().payouts.mark({ releaseId: RELEASE, idempotencyKey: KEY });

    expect(surface.reached).toEqual([
      ['mark', TX, ADMIN, { releaseId: RELEASE, idempotencyKey: KEY }],
    ]);
    expect(surface.written).toEqual([
      {
        adminId: ADMIN,
        action: 'payout_release.marked',
        targetType: 'user',
        targetId: TEACHER,
        after: RELEASES[RELEASE],
      },
    ]);
  });

  it('writes no second entry on a replay', async () => {
    const surface = surfaceOver(true);
    await surface.verified().payouts.mark({ releaseId: RELEASE, idempotencyKey: KEY });

    expect(surface.written).toEqual([]);
  });

  it('refuses a mark with no key as VALIDATION_FAILED, reaching nothing', async () => {
    const surface = surfaceOver();
    expect(await codeOf(surface.verified().payouts.mark({ releaseId: RELEASE } as never))).toBe(
      'VALIDATION_FAILED',
    );
    expect(surface.reached).toEqual([]);
  });
});

describe('payouts.unmark: a mark made in error undone (DEC-89)', () => {
  it('unmarks on the call’s transaction, audited on the teacher with its reason and the release', async () => {
    const surface = surfaceOver();
    await surface
      .verified()
      .payouts.unmark({ releaseId: RELEASE, reason: REASON, idempotencyKey: KEY });

    expect(surface.reached).toEqual([
      ['unmark', TX, ADMIN, { releaseId: RELEASE, reason: REASON, idempotencyKey: KEY }],
    ]);
    expect(surface.written).toEqual([
      {
        adminId: ADMIN,
        action: 'payout_release.unmarked',
        targetType: 'user',
        targetId: TEACHER,
        reason: REASON,
        after: RELEASES[RELEASE],
      },
    ]);
  });

  it('writes no second entry on a replay', async () => {
    const surface = surfaceOver(true);
    await surface
      .verified()
      .payouts.unmark({ releaseId: RELEASE, reason: REASON, idempotencyKey: KEY });

    expect(surface.written).toEqual([]);
  });

  it('refuses an unmark with no reason, or an empty one, as VALIDATION_FAILED, reaching nothing', async () => {
    const surface = surfaceOver();
    for (const reason of [undefined, '', '   ']) {
      expect(
        await codeOf(
          surface
            .verified()
            .payouts.unmark({ releaseId: RELEASE, reason, idempotencyKey: KEY } as never),
        ),
      ).toBe('VALIDATION_FAILED');
    }
    expect(surface.reached).toEqual([]);
  });
});

describe('003:T126: three releases of one teacher told apart by their entries', () => {
  it('each mark’s and each unmark’s entry names its own release and amount: 7,000, 1,750 and 2,800 EGP', async () => {
    const surface = surfaceOver();
    const ids = Object.keys(RELEASES);
    for (const releaseId of ids) {
      await surface.verified().payouts.mark({ releaseId, idempotencyKey: KEY });
    }
    for (const releaseId of ids) {
      await surface.verified().payouts.unmark({ releaseId, reason: REASON, idempotencyKey: KEY });
    }

    expect(surface.written).toEqual([
      ...ids.map((releaseId) => ({
        adminId: ADMIN,
        action: 'payout_release.marked',
        targetType: 'user',
        targetId: TEACHER,
        after: releaseOf(releaseId),
      })),
      ...ids.map((releaseId) => ({
        adminId: ADMIN,
        action: 'payout_release.unmarked',
        targetType: 'user',
        targetId: TEACHER,
        reason: REASON,
        after: releaseOf(releaseId),
      })),
    ]);
  });
});

describe('payouts.mark’s own limit (rate_limit_payout_mark, 10 per 60 s per administrator)', () => {
  it('refuses a call over the limit RATE_LIMITED before the transaction opens', async () => {
    const keysRead: string[] = [];
    const counts = new Map<string, number>();
    const rateLimiter = new RateLimiter({
      settings: {
        read: async (key, schema) => {
          keysRead.push(key);
          return schema.parse({ limit: 1, window_seconds: 60 });
        },
      },
      counter: {
        hit: async (key) => {
          const count = (counts.get(key) ?? 0) + 1;
          counts.set(key, count);
          return count;
        },
      },
      subjectKey: Buffer.alloc(32, 3),
    });
    let transactions = 0;
    const written: AuditRecord[] = [];
    const reached: unknown[] = [];
    const payouts: Pick<AdminSurfaceServices['payouts'], 'mark'> = {
      mark: async (_tx, adminId) => {
        reached.push(adminId);
        return { teacherUserId: TEACHER, release: RELEASES[RELEASE], replayed: false };
      },
    };
    const context = () =>
      createAdminContext({
        session: { adminId: ADMIN, sessionId: ADMIN, mfaVerified: true },
        log,
        administration: {
          transactions: {
            run: async <T>(work: (tx: Transaction) => Promise<T>): Promise<T> => {
              transactions += 1;
              return work({} as Transaction);
            },
          },
          auditWriter: { write: async (_tx, record) => void written.push(record) },
        },
        services: new Proxy(unusedAdminServices, {
          get: (target, name, receiver) =>
            name === 'payouts' ? payouts : Reflect.get(target, name, receiver),
        }),
        rateLimiter,
        clientAddress: '203.0.113.9',
      });
    await callerFor(context()).payouts.mark({ releaseId: RELEASE, idempotencyKey: KEY });
    expect(
      await codeOf(callerFor(context()).payouts.mark({ releaseId: RELEASE, idempotencyKey: KEY })),
    ).toBe('RATE_LIMITED');
    expect(keysRead).toContain('rate_limit_payout_mark');
    expect(transactions).toBe(1);
    expect(reached).toEqual([ADMIN]);
    expect(written).toHaveLength(1);
  });
});

describe('payouts.unmark’s limit, the same rate_limit_payout_mark', () => {
  it('refuses a call over the limit RATE_LIMITED before the transaction opens', async () => {
    const keysRead: string[] = [];
    const counts = new Map<string, number>();
    const rateLimiter = new RateLimiter({
      settings: {
        read: async (key, schema) => {
          keysRead.push(key);
          return schema.parse({ limit: 1, window_seconds: 60 });
        },
      },
      counter: {
        hit: async (key) => {
          const count = (counts.get(key) ?? 0) + 1;
          counts.set(key, count);
          return count;
        },
      },
      subjectKey: Buffer.alloc(32, 3),
    });
    let transactions = 0;
    const written: AuditRecord[] = [];
    const reached: unknown[] = [];
    const payouts: Pick<AdminSurfaceServices['payouts'], 'unmark'> = {
      unmark: async (_tx, adminId) => {
        reached.push(adminId);
        return { teacherUserId: TEACHER, release: RELEASES[RELEASE], replayed: false };
      },
    };
    const context = () =>
      createAdminContext({
        session: { adminId: ADMIN, sessionId: ADMIN, mfaVerified: true },
        log,
        administration: {
          transactions: {
            run: async <T>(work: (tx: Transaction) => Promise<T>): Promise<T> => {
              transactions += 1;
              return work({} as Transaction);
            },
          },
          auditWriter: { write: async (_tx, record) => void written.push(record) },
        },
        services: new Proxy(unusedAdminServices, {
          get: (target, name, receiver) =>
            name === 'payouts' ? payouts : Reflect.get(target, name, receiver),
        }),
        rateLimiter,
        clientAddress: '203.0.113.9',
      });
    await callerFor(context()).payouts.unmark({
      releaseId: RELEASE,
      reason: REASON,
      idempotencyKey: KEY,
    });
    expect(
      await codeOf(
        callerFor(context()).payouts.unmark({
          releaseId: RELEASE,
          reason: REASON,
          idempotencyKey: KEY,
        }),
      ),
    ).toBe('RATE_LIMITED');
    expect(keysRead).toContain('rate_limit_payout_mark');
    expect(transactions).toBe(1);
    expect(reached).toEqual([ADMIN]);
    expect(written).toHaveLength(1);
  });
});

// 006:T032 (B-FA; SRS DEC-120, FR-762; the owner's «ب» on DEC-119's excuse and his (b), 2026-12-01):
// the add is audited `payout_release.excused_added` on the teacher with its reason, the release and
// the cap in force then; the cancel `payout_release.excused_cancelled` with its reason and the
// release; a replay writes none; both under the mark's own limit (`rate_limit_payout_mark`).
describe('payouts.addExcused and payouts.cancelExcused (006:T032, DEC-120)', () => {
  const input = {
    enrollmentId: ENROLLMENT,
    amount_piasters: 38_500,
    reason: EXCUSE_REASON,
    idempotencyKey: KEY,
  };

  it('red first: adds on the call’s transaction, audited on the teacher with its reason, the release and the cap then', async () => {
    const surface = surfaceOver();
    await surface.verified().payouts.addExcused(input);

    expect(surface.reached).toEqual([['addExcused', TX, ADMIN, input]]);
    expect(surface.written).toEqual([
      {
        adminId: ADMIN,
        action: 'payout_release.excused_added',
        targetType: 'user',
        targetId: TEACHER,
        reason: EXCUSE_REASON,
        after: { ...EXCUSED, cap_piasters: 38_500 },
      },
    ]);
  });

  it('red first: cancels on the call’s transaction, audited on the teacher with its reason and the release', async () => {
    const surface = surfaceOver();
    const cancel = { releaseId: EXCUSED.releaseId, reason: 'wrong amount', idempotencyKey: KEY };
    await surface.verified().payouts.cancelExcused(cancel);

    expect(surface.reached).toEqual([['cancelExcused', TX, ADMIN, cancel]]);
    expect(surface.written).toEqual([
      {
        adminId: ADMIN,
        action: 'payout_release.excused_cancelled',
        targetType: 'user',
        targetId: TEACHER,
        reason: 'wrong amount',
        after: EXCUSED,
      },
    ]);
  });

  it('red first: writes no entry on a replay of either', async () => {
    const surface = surfaceOver(true);
    await surface.verified().payouts.addExcused(input);
    await surface
      .verified()
      .payouts.cancelExcused({ releaseId: EXCUSED.releaseId, reason: 'r', idempotencyKey: KEY });

    expect(surface.written).toEqual([]);
  });

  it('red first: refuses no reason, or an empty one, as VALIDATION_FAILED, reaching nothing', async () => {
    const surface = surfaceOver();
    for (const reason of [undefined, '', '   ']) {
      expect(
        await codeOf(surface.verified().payouts.addExcused({ ...input, reason } as never)),
      ).toBe('VALIDATION_FAILED');
      expect(
        await codeOf(
          surface.verified().payouts.cancelExcused({
            releaseId: EXCUSED.releaseId,
            reason,
            idempotencyKey: KEY,
          } as never),
        ),
      ).toBe('VALIDATION_FAILED');
    }
    expect(surface.reached).toEqual([]);
  });
});
