// R1 T205 as amended (the owner's Q1 (a) of 2026-12-13; SRS FR-AUTH-11, DEC-143; the reviewer's
// refinements (2) and «the cap's reach», 2026-12-13): the Terms notice on the settings page
// (`settings.list`'s `termsNotice`), by `terms_version`: when it takes effect, the live accounts
// mailed for it, those still to mail and the sweep's next run (none while the mail is switched off),
// read through identity's entry (`termsNoticeOutlook`, on the call's transaction). It warns when the
// count still to mail is above `terms_notice_mail_daily_cap` × the days left: the cap × the notice
// days is the most accounts mailed before the effective day. A notice whose settings cannot be read
// is left out (null): the page still lists every key, so the administrator can mend the store.
import { z } from 'zod';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { TERMS_VERSION_SETTING } from '../../platform/settings/keys.js';
import { SettingError, type SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  TERMS_NOTICE_MAIL_DAILY_CAP_SETTING,
  TERMS_NOTICE_MAIL_ENABLED_SETTING,
  TERMS_NOTICE_SCHEDULE,
  termsEffectiveOn,
  termsNoticeMailDailyCap,
  termsNoticeMailEnabled,
  type TermsNoticeOutlook,
} from '../identity/index.js';

/** `settings.list`'s `termsNotice` (contracts/admin/settings.ts, `adminTermsNotice`). */
export interface TermsNoticeView {
  readonly version: string;
  readonly effectiveOn: string;
  readonly mailed: number;
  readonly toMail: number;
  readonly dailyCap: number;
  readonly daysLeft: number;
  readonly nextRunAt: string | null;
  readonly capWarning: boolean;
}

export interface TermsNoticeViewDependencies {
  /** The admin module's reader: the values, and when `terms_version` last changed. */
  readonly settings: SettingsReader;
  /** Identity's `termsNoticeOutlook`, bound in `index.ts`. */
  readonly outlook: (
    tx: Transaction,
    asked: { readonly version: string; readonly effectiveOn: string; readonly schedule: string },
  ) => Promise<TermsNoticeOutlook>;
}

const SWITCH_ON = 1;

/** The notice of the version in force, or null when one of its settings cannot be read. */
export async function termsNoticeViewOf(
  tx: Transaction,
  { settings, outlook }: TermsNoticeViewDependencies,
): Promise<TermsNoticeView | null> {
  try {
    const [version, enabled, dailyCap, effectiveOn] = await Promise.all([
      settings.read(TERMS_VERSION_SETTING, z.string().min(1)),
      settings.read(TERMS_NOTICE_MAIL_ENABLED_SETTING, termsNoticeMailEnabled),
      settings.read(TERMS_NOTICE_MAIL_DAILY_CAP_SETTING, termsNoticeMailDailyCap),
      termsEffectiveOn(settings),
    ]);
    const { mailed, toMail, daysLeft, nextRunAt } = await outlook(tx, {
      version,
      effectiveOn,
      schedule: TERMS_NOTICE_SCHEDULE,
    });
    return {
      version,
      effectiveOn,
      mailed,
      toMail,
      dailyCap,
      daysLeft,
      nextRunAt: enabled === SWITCH_ON ? nextRunAt.toISOString() : null,
      capWarning: toMail > dailyCap * daysLeft,
    };
  } catch (error: unknown) {
    if (error instanceof SettingError) return null;
    throw error;
  }
}
