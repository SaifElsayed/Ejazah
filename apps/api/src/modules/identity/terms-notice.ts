// R1 T205 as amended (the owner's Q1 (a) of 2026-12-13; SRS FR-AUTH-11, DEC-143, §3.14 as amended;
// the reviewer's refinements of 2026-12-13): a new Terms version locks nothing. It takes effect
// `terms_notice_days` after `terms_version` last changed, that row's own `updated_at` on the
// database's clock (the admin module's writer dates only a change of the value, so a re-save never
// moves the day), never a date parsed from the audit.
import { addDays, type UtcInstant } from '@ijazah/time';
import { z } from 'zod';

import { TERMS_VERSION_SETTING } from '../../platform/settings/keys.js';
import { settingChangedAt, type SettingsReader } from '../../platform/settings/settings-reader.js';

/** SRS §3.14 «Days between raising the Terms version and its taking effect». */
export const TERMS_NOTICE_DAYS_SETTING = 'terms_notice_days';

/** Its schema: whole days, at least one (the registry's `positiveWhole`). */
export const termsNoticeDays = z.int().positive();

/** The instant the version in force takes effect: its last change plus the notice days. */
export async function termsEffectiveOn(settings: SettingsReader): Promise<UtcInstant> {
  const [changedAt, days] = await Promise.all([
    settingChangedAt(settings, TERMS_VERSION_SETTING),
    settings.read(TERMS_NOTICE_DAYS_SETTING, termsNoticeDays),
  ]);
  return addDays(changedAt, days);
}

/**
 * The notice sweep's schedule (`mail-terms-notice`): every hour at minute 20 (the hourly sweeps run at
 * minute 35), so a raise is mailed within the hour and a day's cap is spread over the day's runs. The
 * panel's next run reads the same pattern (`termsNoticeOutlook`).
 */
export const TERMS_NOTICE_SCHEDULE = '20 * * * *';
