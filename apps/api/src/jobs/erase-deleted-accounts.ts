// R1 T206 (SRS DEC-136; FR-AUTH-14, FR-AUTH-15 as amended; ADR 0015 as amended): the sweep, daily at
// 04:55 (03:30, 03:40, 04:10, 04:25 and 04:40 are other daily jobs'), registered by `worker.ts`
// through `scheduleSweeps` (`queue.upsertJobScheduler` under its name, as every sweep is).
// ⚠️ Automatic and final: once a closed account's `account_deletion_grace_days` have passed, T080's
// erasure runs on it (personal fields erased, the email freed, the consequences called, the
// confirmation mailed).
//
// Each run is identity's deletion sweep (`modules/identity/deletion.sweep.ts`, whose head holds the
// rules): each account on its own transaction under its lock, its failure caught on its own; every
// read paged by `DELETED_ACCOUNTS_PAGE_SIZE`. The job only builds and schedules it: it reads no table
// (R-API-6; B42b's `close-slot-holds` precedent, as `erase-kept-data`).
//
// Run twice, it leaves what one run leaves (R-API-14): an erased account is read past.
import { z } from 'zod';

import {
  createDeletionSweep,
  DELETION_GRACE_SETTING,
  type DeletionSweep,
  type DeletionSweepDependencies,
} from '../modules/identity/index.js';
import type { Database } from '../platform/db/prisma.repository.js';
import { transactionsOver } from '../platform/db/transaction.repository.js';
import type { Logger } from '../platform/logging/logger.js';
import type { SettingsReader } from '../platform/settings/settings-reader.js';
import { defineJob, type Job } from './job.js';

/** The job's name. */
export const ERASE_DELETED_ACCOUNTS = 'erase-deleted-accounts';

/** Every day at 04:55, after the other daily sweeps. */
export const DAILY_AT_04_55 = '55 4 * * *';

/** How many candidates each of the sweep's pages reads (as `KEPT_DATA_PAGE_SIZE`). */
export const DELETED_ACCOUNTS_PAGE_SIZE = 200;

const graceDaysSchema = z.int().positive();

/** What the job's sweep is built over, in `worker.ts`. */
export interface EraseDeletedAccountsDependencies {
  readonly database: Database;
  readonly settings: SettingsReader;
  /** The identity services' `deletion` (its `eraseDue`). */
  readonly deletion: DeletionSweepDependencies['deletion'];
  /** The sweep's lines: one info per account erased, one error per item failed. */
  readonly log: Pick<Logger, 'info' | 'error'>;
  /** Error tracking; `reportError` unless a spec sets one. */
  readonly report?: (error: Error) => void;
}

export function eraseDeletedAccounts(
  options: EraseDeletedAccountsDependencies | { readonly sweep: DeletionSweep },
): Job {
  const sweep =
    'sweep' in options
      ? options.sweep
      : createDeletionSweep({
          transactions: transactionsOver(options.database),
          deletion: options.deletion,
          graceDays: () => options.settings.read(DELETION_GRACE_SETTING, graceDaysSchema),
          log: options.log,
          pageSize: DELETED_ACCOUNTS_PAGE_SIZE,
          ...(options.report === undefined ? {} : { report: options.report }),
        });
  return defineJob({
    name: ERASE_DELETED_ACCOUNTS,
    payload: z.object({}),
    schedule: DAILY_AT_04_55,
    run: async () => {
      await sweep.run();
    },
  });
}
