// 006:T031 (B-FA; FR-735 to FR-737, FR-759; the conflict check's §2.7 and §2.8; the owner's Q-2 (c),
// Q-f6 of 2026-12-01): what «العروض المجانية» says, each by what the server answered. A track by its
// name («مسار التسميع», «مسار الإجازة»); a period by the owner's three names, each with its dated
// example line (from today, through `packages/time`'s `addDays`, as the server counts a period: from
// the offer's start, or from an account made after it, for N days of 24 hours); a number whose 0 is
// «no limit» in those words; the typed word in the panel's language, read from the catalogue and
// checked against the contract's words (the server takes either language's, Q-f6). A refused
// turn-on or turn-off by its cause (`CONFLICT` `free_offer_open`, `assessment_fee_unset`,
// `free_offer_not_open`; `VALIDATION_FAILED` on `endsOn`), and `RATE_LIMITED` with when to try again
// through T058's `errorMessageKey`, which keeps the generic words for any other failure.
import type { FreeOfferPeriodMode } from '@ijazah/contracts/admin';
import { addDays } from '@ijazah/time';

import type { Locale, MessageKey, MessageValues } from '../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../lib/client';
import { type ErrorMessage, errorMessageKey } from '../../lib/error-message';
import { dayMonthYear } from '../../lib/format';
import type { FreeOfferTrack } from './queries';

type Translate = (key: MessageKey, values?: MessageValues) => string;

export const FREE_OFFER_TRACKS: readonly FreeOfferTrack[] = ['recitation', 'ijazah_track'];

export const TRACK_LABEL: Readonly<Record<FreeOfferTrack, MessageKey>> = {
  recitation: 'admin.freeOffers.track.recitation',
  ijazah_track: 'admin.freeOffers.track.ijazah',
};

/** The owner's three names of a period (Q-2 (c), the MSA list's items 3 to 5). */
export const PERIOD_MODES: readonly FreeOfferPeriodMode[] = [
  'same_day_for_all',
  'days_from_signup',
  'none',
];

export const PERIOD_LABEL: Readonly<Record<FreeOfferPeriodMode, MessageKey>> = {
  same_day_for_all: 'admin.freeOffers.period.sameDayForAll',
  days_from_signup: 'admin.freeOffers.period.daysFromSignup',
  none: 'admin.freeOffers.period.none',
};

const PERIOD_EXAMPLE: Readonly<Record<FreeOfferPeriodMode, MessageKey>> = {
  same_day_for_all: 'admin.freeOffers.period.example.sameDayForAll',
  days_from_signup: 'admin.freeOffers.period.example.daysFromSignup',
  none: 'admin.freeOffers.period.example.none',
};

/** The example's later account: ten days after today. */
const LATER_ACCOUNT_DAYS = 10;

/**
 * A period's dated example line, from `now`, with `days` as N: the day it is turned on, the day the
 * period ends, and for `days_from_signup` an account made ten days later and its own end.
 */
export function periodExample(
  t: Translate,
  locale: Locale,
  zone: string,
  mode: FreeOfferPeriodMode,
  days: number,
  now: Date,
): string {
  const day = (instant: string) => dayMonthYear(instant, locale, zone);
  const later = addDays(now, LATER_ACCOUNT_DAYS);
  return t(PERIOD_EXAMPLE[mode], {
    today: day(now.toISOString()),
    days,
    end: day(addDays(now, days)),
    later: day(later),
    laterEnd: day(addDays(new Date(later), days)),
  });
}

/** A number whose 0 is «no limit»: the days between two, or the daily cap. */
export function limitText(t: Translate, value: number, unit: 'days' | 'count'): string {
  if (value === 0) return t('admin.dialogs.confirm.changeSetting.noLimit');
  return unit === 'days' ? t('admin.settings.units.days', { value }) : String(value);
}

/** The typed word of each act, in the panel's language (Q-f6). */
export const TYPED_WORD: Readonly<Record<'start' | 'end', MessageKey>> = {
  start: 'admin.freeOffers.dialog.word.start',
  end: 'admin.freeOffers.dialog.word.end',
};

const START_REFUSED: Readonly<Record<string, MessageKey>> = {
  free_offer_open: 'admin.freeOffers.refused.open',
  assessment_fee_unset: 'admin.freeOffers.refused.feeUnset',
};

const END_REFUSED: Readonly<Record<string, MessageKey>> = {
  free_offer_not_open: 'admin.freeOffers.refused.notOpen',
};

function conflictOf(error: unknown, refused: Readonly<Record<string, MessageKey>>): MessageKey {
  const known = errorDetailsOf(error).find(({ code }) => Object.hasOwn(refused, code));
  return known === undefined ? 'admin.shared.keyReused' : (refused[known.code] as MessageKey);
}

/** The words of a refused turn-on. */
export function startFailure(error: unknown): ErrorMessage {
  switch (errorCodeOf(error)) {
    case 'CONFLICT':
      return { key: conflictOf(error, START_REFUSED) };
    case 'VALIDATION_FAILED':
      if (errorDetailsOf(error).some(({ path }) => path === 'endsOn')) {
        return { key: 'admin.freeOffers.refused.endsOnPast' };
      }
      break;
  }
  return errorMessageKey(error, 'admin.dialogs.submitError');
}

/** The words of a refused turn-off. */
export function endFailure(error: unknown): ErrorMessage {
  if (errorCodeOf(error) === 'CONFLICT') return { key: conflictOf(error, END_REFUSED) };
  return errorMessageKey(error, 'admin.dialogs.submitError');
}
