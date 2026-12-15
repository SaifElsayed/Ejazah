// 006:T055 (SRS DEC-149, FR-PRICE-7; FR-809; ADR 0031 D8): the sweep, every hour at :15 (the other
// hourly job is at :35), registered by `worker.ts` through `scheduleSweeps`.
// ⚠️ Automatic: the first run of a UTC day that the source answers stores the day's exchange rates, and
// the prices frozen after it use them; a rate that moved past the setting waits for an administrator.
// The other runs of the day ask nothing; every run says once that a rate has gone stale.
//
// Hourly and not daily, so a source that was down is asked again within the hour. What is stored, and
// what is said, is pricing's `createExchangeRateFetch`, whose head holds the rules; the job reads no
// table (R-API-6).
//
// Run twice, it leaves what one run leaves (R-API-14): the day is read again under the rates' lock.
import { z } from 'zod';

import { createExchangeRateFetch, type ExchangeRateFetch } from '../modules/pricing/index.js';
import type { Database } from '../platform/db/prisma.repository.js';
import { transactionsOver } from '../platform/db/transaction.repository.js';
import { reportError } from '../platform/errors/reporting.js';
import { jobRunsOver } from '../platform/idempotency/job-runs.repository.js';
import type { Logger } from '../platform/logging/logger.js';
import type { ExchangeRatePort } from '../platform/ports/exchange-rate/exchange-rate.port.js';
import type { SettingsReader } from '../platform/settings/settings-reader.js';
import { defineJob, type Job } from './job.js';

/** The job's name. */
export const FETCH_EXCHANGE_RATES = 'fetch-exchange-rates';

/** Every hour at :15. */
export const EVERY_HOUR_AT_15 = '15 * * * *';

/** A stale alert is remembered a year, so one staleness is said once. */
const ALERT_KEPT_HOURS = 24 * 365;

/** What the job's fetch is built over, in `worker.ts`. */
export interface FetchExchangeRatesDependencies {
  readonly database: Database;
  readonly source: ExchangeRatePort;
  readonly settings: SettingsReader;
  readonly log: Pick<Logger, 'info' | 'warn' | 'error'>;
  /** Error tracking; `reportError` unless a spec sets one. */
  readonly report?: (error: Error) => void;
}

export function fetchExchangeRates(
  options: FetchExchangeRatesDependencies | { readonly fetch: ExchangeRateFetch },
): Job {
  const fetch =
    'fetch' in options
      ? options.fetch
      : createExchangeRateFetch({
          transactions: transactionsOver(options.database),
          source: options.source,
          settings: options.settings,
          runs: jobRunsOver(options.database),
          alertKeptHours: ALERT_KEPT_HOURS,
          log: options.log,
          report: options.report ?? ((error) => reportError(error)),
        });
  return defineJob({
    name: FETCH_EXCHANGE_RATES,
    payload: z.object({}),
    schedule: EVERY_HOUR_AT_15,
    run: () => fetch.run(),
  });
}
