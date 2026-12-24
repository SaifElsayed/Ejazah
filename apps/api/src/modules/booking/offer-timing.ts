// 006:T079 of specs/006-programme (SRS §3.14, DEC-183): the offer's three settings, read together by
// every path that derives the offer's instants (`programmes.rules.ts`), so the offer, its reads, the
// sweep, the report and the administrator's decision never disagree.
import { positiveWhole, wholeNonNegative } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { OfferTiming } from './programmes.rules.js';

/** §3.14: the hours after which a missing offer is late (24 by default). */
export const PROGRAMME_OFFER_HOURS_SETTING = 'programme_offer_hours';
/** §3.14: the hours after which no offer is accepted (0 by default: the time is open). */
export const PROGRAMME_OFFER_LIMIT_HOURS_SETTING = 'programme_offer_limit_hours';
/** §3.14: the days after which a missing offer nobody reported reaches the administration (7). */
export const PROGRAMME_OFFER_QUIET_DAYS_SETTING = 'programme_offer_quiet_days';

export async function readOfferTiming(settings: SettingsReader): Promise<OfferTiming> {
  const [offerHours, limitHours, quietDays] = await Promise.all([
    settings.read(PROGRAMME_OFFER_HOURS_SETTING, positiveWhole),
    settings.read(PROGRAMME_OFFER_LIMIT_HOURS_SETTING, wholeNonNegative),
    settings.read(PROGRAMME_OFFER_QUIET_DAYS_SETTING, positiveWhole),
  ]);
  return { offerHours, limitHours, quietDays };
}
