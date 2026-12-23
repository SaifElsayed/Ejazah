// R1 T205 as amended (the owner's Q1 (a) of 2026-12-13; SRS FR-AUTH-11, DEC-143, §3.14 as amended; the
// reviewer's refinements of 2026-12-13): what the hourly `mail-terms-notice` runs, identity's.
// ⚠️ Automatic, to every user, and a sent mail cannot be taken back: each account that has not
// accepted the Terms version in force is mailed, once per account and version, that the Terms change
// and when they take effect.
//
// THE SWITCH. `terms_notice_mail_enabled` 0: the run reads nothing and sends nothing (one info line);
// the app's notice still shows (`account.me`'s `pending.termsToAccept`).
//
// THE CAP. At most `terms_notice_mail_daily_cap` notice mails a day (the UTC day, on the database's
// clock), today's earlier runs' counted from the table (`mailedToday`); a run that reaches it stops
// with one info line and the next day's runs go on. It never retries in a loop: an account whose
// send failed waits for a later run, and counts against this run's share of the cap.
//
// THE CANDIDATES are the store's (`terms-notice.repository.ts`): live, neither banned nor stopped (a
// gender review's `verification_required` is mailed), no deletion pending, an address, no acceptance
// of the version and not mailed for it; read a page at a time by id, no lock. ONCE. Each is claimed
// before its mail (one conditional UPDATE writing the version and the instant), so two runs never
// mail one account twice for a version; a failed send gives the claim
// back (the values it replaced), is logged `{ userId, version, reason: 'terms_notice_failed' }` at
// error and reported, and the run goes on. A mail sent is logged `{ userId, version, reason:
// 'terms_notice_mailed' }`. Nothing of the person (the address, the zone) reaches a line.
//
// THE MAIL (`mail/terms-notice-mail.ts`): the version, the effective day in the account's zone
// (`terms-notice.ts`'s instant, `localDateIn`), the page's link. Without the page's address
// (`WEB_PUBLIC_ORIGIN`, else `API_PUBLIC_ORIGIN`) the run sends nothing (one warn line), as a
// notice without its link says too little.
//
// IDEMPOTENT (R-API-14): a second run finds every account mailed for the version and reads past it.
import { localDateIn } from '@ijazah/time';
import { z } from 'zod';

import { reportError } from '../../platform/errors/reporting.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { EmailPort } from '../../platform/ports/email/email.port.js';
import { TERMS_VERSION_SETTING } from '../../platform/settings/keys.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { renderTermsNoticeMail } from './mail/terms-notice-mail.js';
import { termsEffectiveOn } from './terms-notice.js';

/** SRS §3.14 «The Terms notice mail (switch)»: 1 on, 0 off. */
export const TERMS_NOTICE_MAIL_ENABLED_SETTING = 'terms_notice_mail_enabled';

/** SRS §3.14 «Terms notice mails a day, at most». */
export const TERMS_NOTICE_MAIL_DAILY_CAP_SETTING = 'terms_notice_mail_daily_cap';

/** The switch's schema: 0 or 1, as `programme_enabled`'s. */
export const termsNoticeMailEnabled = z.int().min(0).max(1);

/** The cap's schema: whole mails, at least one. */
export const termsNoticeMailDailyCap = z.int().positive();

const SWITCH_ON = 1;

/** An account the notice is due to: its id, its address and its zone. */
export interface TermsNoticeCandidate {
  readonly userId: string;
  readonly email: string;
  readonly timezone: string;
}

/** A claim the store wrote: what it replaced, so a failed send can give it back. */
export interface TermsNoticeClaim {
  readonly userId: string;
  readonly version: string;
  readonly mailedAt: Date;
  readonly previous: { readonly version: string | null; readonly mailedAt: Date | null };
}

/** The notice's reads and writes on identity's table (`terms-notice.repository.ts`). */
export interface TermsNoticeStore {
  duePage(
    version: string,
    page: { readonly after: string | null; readonly take: number },
  ): Promise<readonly TermsNoticeCandidate[]>;
  mailedToday(): Promise<number>;
  claim(userId: string, version: string): Promise<TermsNoticeClaim | null>;
  release(claim: TermsNoticeClaim): Promise<void>;
}

/** What a run did, by user id. */
export interface TermsNoticeRun {
  readonly mailed: readonly string[];
  readonly failed: readonly string[];
  /** Why it stopped before reading every account due, if it did. */
  readonly stopped?: 'mail_off' | 'daily_cap' | 'no_link';
}

export interface TermsNoticeSweep {
  run(): Promise<TermsNoticeRun>;
}

export interface TermsNoticeSweepDependencies {
  readonly store: TermsNoticeStore;
  readonly settings: SettingsReader;
  readonly email: EmailPort;
  readonly log: Pick<Logger, 'info' | 'warn' | 'error'>;
  /** The Terms page's origin-qualified address (the site's origin, else the API's, + `/terms`); none, no mail. */
  readonly termsUrl: string | undefined;
  /** How many candidates a page reads at most. */
  readonly pageSize: number;
  /** Error tracking; `reportError` unless a spec sets one. */
  readonly report?: (error: Error) => void;
}

export function createTermsNoticeSweep({
  store,
  settings,
  email,
  log,
  termsUrl,
  pageSize,
  report = reportError,
}: TermsNoticeSweepDependencies): TermsNoticeSweep {
  return {
    async run() {
      const version = await settings.read(TERMS_VERSION_SETTING, z.string().min(1));
      const enabled = await settings.read(
        TERMS_NOTICE_MAIL_ENABLED_SETTING,
        termsNoticeMailEnabled,
      );
      if (enabled !== SWITCH_ON) {
        log.info({ version, reason: 'terms_notice_mail_off' }, 'The Terms notice mail is off');
        return { mailed: [], failed: [], stopped: 'mail_off' };
      }
      if (termsUrl === undefined) {
        log.warn(
          { version, reason: 'terms_notice_no_link' },
          'The Terms notice has no page to link',
        );
        return { mailed: [], failed: [], stopped: 'no_link' };
      }
      const [cap, effectiveOn, earlierToday] = await Promise.all([
        settings.read(TERMS_NOTICE_MAIL_DAILY_CAP_SETTING, termsNoticeMailDailyCap),
        termsEffectiveOn(settings),
        store.mailedToday(),
      ]);
      const mailed: string[] = [];
      const failed: string[] = [];
      let left = cap - earlierToday;
      let after: string | null = null;
      while (left > 0) {
        const page = await store.duePage(version, { after, take: Math.min(pageSize, left) });
        if (page.length === 0) return { mailed, failed };
        for (const candidate of page) {
          if (left <= 0) break;
          const claim = await store.claim(candidate.userId, version);
          if (claim === null) continue;
          left -= 1;
          try {
            await email.deliver({
              to: candidate.email,
              ...renderTermsNoticeMail({
                version,
                effectiveDay: localDateIn(new Date(effectiveOn), candidate.timezone),
                termsUrl,
              }),
            });
            mailed.push(candidate.userId);
            log.info(
              { userId: candidate.userId, version, reason: 'terms_notice_mailed' },
              'The Terms notice was mailed',
            );
          } catch (error: unknown) {
            await store.release(claim);
            failed.push(candidate.userId);
            log.error(
              { userId: candidate.userId, version, reason: 'terms_notice_failed' },
              'The Terms notice mail failed',
            );
            report(error instanceof Error ? error : new Error(String(error)));
          }
        }
        after = page.at(-1)?.userId ?? null;
      }
      log.info(
        { version, cap, reason: 'terms_notice_daily_cap' },
        'The Terms notice reached its cap',
      );
      return { mailed, failed, stopped: 'daily_cap' };
    },
  };
}
