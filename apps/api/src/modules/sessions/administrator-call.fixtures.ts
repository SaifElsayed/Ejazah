// T085 of specs/004-sessions: one administrator call for a service's spec, through the real
// administrator kind (`surfaces/procedures.ts`): the kind binds the request's after-commit list to the
// transaction it opens, flushes it once that transaction has committed and drops it on a rollback.
// The transaction is the stand-in the spec's recorded store never reads. The call rolls back where
// `fails` says: its audit entry's write, or its commit, each after the service's work resolved.
import { z } from 'zod';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { RateLimiter } from '../../platform/guards/rate-limit.guard.js';
import { createLogger } from '../../platform/logging/logger.js';
import { SPEC_ADMIN, VERIFIED } from '../../surfaces/admin-surface.fixtures.js';
import { createAdminContext } from '../../surfaces/context.js';
import {
  adminProcedure,
  createAdminCallerFactory,
  createAdminRouter,
} from '../../surfaces/procedures.js';
import { unusedAdminServices } from '../../surfaces/services.fixtures.js';

/** Where a call that rolls back fails. */
export type CallFailure = 'the audit write' | 'the commit';

const log = createLogger({ level: 'fatal', destination: { write: () => undefined } });

/**
 * `work` as the handler of one administrator call. Resolves once the call has committed, and rejects
 * when it rolled back.
 */
export async function administratorCall(
  work: (tx: Transaction) => Promise<unknown>,
  fails?: CallFailure,
): Promise<void> {
  const router = createAdminRouter({
    act: adminProcedure({ input: z.void(), output: z.void() }).mutation(async ({ ctx }) => {
      await work(ctx.tx);
      ctx.audit.record({ action: 'spec.called', targetType: 'admin', targetId: SPEC_ADMIN });
    }),
  });
  const context = createAdminContext({
    session: VERIFIED,
    log,
    administration: {
      transactions: {
        run: async <T>(within: (tx: Transaction) => Promise<T>): Promise<T> => {
          const answer = await within({} as Transaction);
          if (fails === 'the commit') throw new Error('the commit was refused');
          return answer;
        },
      },
      auditWriter: {
        write: async () => {
          if (fails === 'the audit write') throw new Error('audit_logs refused the insert');
        },
      },
    },
    services: unusedAdminServices,
    rateLimiter: { check: async () => undefined } as unknown as RateLimiter,
    clientAddress: '203.0.113.9',
  });
  await createAdminCallerFactory(router)(context).act();
}
