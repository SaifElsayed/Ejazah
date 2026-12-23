// R1 T205 as amended (the owner's Q1 (a) of 2026-12-13; SRS FR-AUTH-11, DEC-143, §3.14 as amended; the
// reviewer's refinements of 2026-12-13): the Terms notice sweep, every hour at minute 20
// (`TERMS_NOTICE_SCHEDULE`), registered by `worker.ts` through `scheduleSweeps`
// (`queue.upsertJobScheduler` under its name, as every sweep is).
// ⚠️ Automatic, to every user, and a sent mail cannot be taken back: once `terms_version` is raised,
// each account neither banned nor stopped nor in its grace that has not accepted it is mailed once, at most
// `terms_notice_mail_daily_cap` a day, while `terms_notice_mail_enabled` is on.
//
// Each run is identity's sweep (`modules/identity/terms-notice.sweep.ts`, whose head holds the rules)
// over its store (`terms-notice.repository.ts`); every read paged by `TERMS_NOTICE_PAGE_SIZE`. The job
// only builds and schedules it: it reads no table (R-API-6; `erase-deleted-accounts`' precedent).
//
// Run twice, it leaves what one run leaves (R-API-14): an account mailed for the version is read past.
import { z } from 'zod';

import {
  createTermsNoticeSweep,
  TERMS_NOTICE_SCHEDULE,
  TermsNoticeRepository,
  type TermsNoticeSweep,
} from '../modules/identity/index.js';
import type { Database } from '../platform/db/prisma.repository.js';
import type { Logger } from '../platform/logging/logger.js';
import type { EmailPort } from '../platform/ports/email/email.port.js';
import type { SettingsReader } from '../platform/settings/settings-reader.js';
import { defineJob, type Job } from './job.js';

/** The job's name. */
export const MAIL_TERMS_NOTICE = 'mail-terms-notice';

/** How many candidates each of the sweep's pages reads at most (as `DELETED_ACCOUNTS_PAGE_SIZE`). */
export const TERMS_NOTICE_PAGE_SIZE = 200;

/** What the job's sweep is built over, in `worker.ts`. */
export interface MailTermsNoticeDependencies {
  readonly database: Database;
  /** The admin module's reader: the values, and when `terms_version` last changed. */
  readonly settings: SettingsReader;
  readonly email: EmailPort;
  /** The public site's origin, else the API's (`worker.ts`), whose `/terms` the mail links; none, no mail. */
  readonly origin: string | undefined;
  /** One info line per mail sent, one error per mail failed, the switch's and the cap's lines. */
  readonly log: Pick<Logger, 'info' | 'warn' | 'error'>;
  /** Error tracking; `reportError` unless a spec sets one. */
  readonly report?: (error: Error) => void;
}

export function mailTermsNotice(
  options: MailTermsNoticeDependencies | { readonly sweep: TermsNoticeSweep },
): Job {
  const sweep =
    'sweep' in options
      ? options.sweep
      : createTermsNoticeSweep({
          store: new TermsNoticeRepository(options.database),
          settings: options.settings,
          email: options.email,
          log: options.log,
          termsUrl: options.origin === undefined ? undefined : `${options.origin}/terms`,
          pageSize: TERMS_NOTICE_PAGE_SIZE,
          ...(options.report === undefined ? {} : { report: options.report }),
        });
  return defineJob({
    name: MAIL_TERMS_NOTICE,
    payload: z.object({}),
    schedule: TERMS_NOTICE_SCHEDULE,
    run: async () => {
      await sweep.run();
    },
  });
}
