// R1 T206 (SRS DEC-136; FR-AUTH-14, FR-AUTH-15 as amended; ADR 0015 as amended): what the daily
// `erase-deleted-accounts` runs, identity's. ⚠️ Automatic and final: once a closed account's
// `account_deletion_grace_days` have passed, T080's erasure runs on it (`deletion.service.ts`,
// «THE TRANSACTION» and «AFTER THE COMMIT»): personal fields erased, the email freed, the
// consequences called, the confirmation mailed.
//
// THE CANDIDATES. Every live account whose pending instant is at or before the database's clock less
// the grace, a page at a time in id order, read with no lock (`dueDeletionsPage`).
//
// THE LOCK. Each candidate is handed to `eraseDue`, which takes the account's lock in its own
// transaction and reads and judges the instant again under it; a deletion cancelled meanwhile, or an
// erasure another run already made, erases nothing.
//
// THE LOG (the owner's rule). One info line `{ userId, reason: 'deletion_grace_ended' }` per account
// erased, after its commit. A refusal the service already logged (an enrollment ongoing or an
// ijazah request undecided at the grace's end: the account stays closed and pending) is counted and
// not logged again; the next run asks again. Any other failure is caught on its own, rolled back,
// logged by its id at error and reported, and the run goes on.
// IDEMPOTENT (R-API-14): a second run finds the account erased and reads past it.
import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { isRefusalLogged } from '../../platform/errors/logged-refusal.js';
import { reportError } from '../../platform/errors/reporting.js';
import type { Logger } from '../../platform/logging/logger.js';
import { dueBeforeOf, dueDeletionsPage } from './pending-deletion.repository.js';

/** A page of the accounts due, by id, after `after`. */
export type DueDeletionsPage = (
  tx: Transaction,
  page: { readonly dueBefore: Date; readonly after?: string; readonly take: number },
) => Promise<readonly string[]>;

/** What a run did, by user id. */
export interface DeletionSweepRun {
  /** The accounts this run erased. */
  readonly erased: readonly string[];
  /** The accounts an open matter kept closed and pending, for the next run. */
  readonly refused: readonly string[];
  /** The accounts whose erasure failed, left for the next run. */
  readonly failed: readonly string[];
}

export interface DeletionSweep {
  /** One run of the sweep (this file's head). */
  run(): Promise<DeletionSweepRun>;
}

export interface DeletionSweepDependencies {
  readonly transactions: Transactions;
  /** The erasure of one account under its lock (`DeletionService.eraseDue`). */
  readonly deletion: { eraseDue(userId: string): Promise<boolean> };
  /** `account_deletion_grace_days`, read once a run. */
  readonly graceDays: () => Promise<number>;
  /** The sweep's lines: one info per account erased, one error per item failed. */
  readonly log: Pick<Logger, 'info' | 'error'>;
  /** How many candidates each page reads (the job's). */
  readonly pageSize: number;
  /** Error tracking; `reportError` unless a spec sets one. */
  readonly report?: (error: Error) => void;
  /** The database's clock on the transaction (`clockTimestamp`). */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  readonly duePage?: DueDeletionsPage;
}

export function createDeletionSweep({
  transactions,
  deletion,
  graceDays,
  log,
  pageSize,
  report = reportError,
  clock = clockTimestamp,
  duePage = dueDeletionsPage,
}: DeletionSweepDependencies): DeletionSweep {
  const failedWith = (error: unknown): Error =>
    error instanceof Error ? error : new Error(String(error));

  return {
    run: async () => {
      const erased: string[] = [];
      const refused: string[] = [];
      const failed: string[] = [];
      const days = await graceDays();
      let after: string | undefined;
      for (;;) {
        const page = await transactions.run(async (tx) =>
          duePage(tx, {
            dueBefore: dueBeforeOf(await clock(tx), days),
            ...(after === undefined ? {} : { after }),
            take: pageSize,
          }),
        );
        for (const userId of page) {
          try {
            if (!(await deletion.eraseDue(userId))) continue;
            erased.push(userId);
            log.info(
              { userId, reason: 'deletion_grace_ended' },
              'A closed account was erased at the end of its grace',
            );
          } catch (error: unknown) {
            if (isRefusalLogged(error)) {
              refused.push(userId);
              continue;
            }
            failed.push(userId);
            log.error({ userId, reason: 'erasure_failed' }, 'An account erasure failed');
            report(failedWith(error));
          }
        }
        if (page.length < pageSize) break;
        after = page.at(-1);
      }
      return { erased, refused, failed };
    },
  };
}
