// T071: what the panel prints of a date and a zone (the admin's `useFormatters`, R-MOBILE-9's
// neighbour), in the page's language through `formattingTag`: Latin digits, the Gregorian calendar.
// An instant is printed as its day in the zone given; a calendar day (`YYYY-MM-DD`) as itself.
// The English boards print the day first with a short month («14 Oct 2026»), as British English
// does, so English dates are formatted in `en-GB` (AdminApplicationsEn). T009: an amount of
// piasters, in pounds. 006:T065: one of US cents, in dollars.
import type { MoneyAmount } from '@ijazah/contracts';
import {
  money,
  moneyText,
  type Piasters,
  piasters,
  toPlainNumber,
  type UsdCents,
  usdText,
} from '@ijazah/money';
import { cityOf } from '@ijazah/time/cities';

import { formattingTag, type Locale, translate } from '../i18n';

const ENGLISH_DATES = 'en-GB-u-ca-gregory-nu-latn';
const ENGLISH_TIMES = 'en-US-u-ca-gregory-nu-latn';

const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/;

function day(
  value: string,
  locale: Locale,
  zone: string,
  options: Intl.DateTimeFormatOptions,
): string {
  // A calendar day is that day wherever it is read: print it at noon UTC, in UTC.
  const calendar = CALENDAR_DAY.test(value);
  return new Intl.DateTimeFormat(locale === 'en' ? ENGLISH_DATES : formattingTag(locale), {
    ...options,
    ...(locale === 'en' && options.month !== undefined ? { month: 'short' } : {}),
    timeZone: calendar ? 'UTC' : zone,
  }).format(new Date(calendar ? `${value}T12:00:00Z` : value));
}

/** «14 أكتوبر»: a row's date. */
export function dayMonth(value: string, locale: Locale, zone: string): string {
  return day(value, locale, zone, { day: 'numeric', month: 'long' });
}

/** «14 أكتوبر 2026»: a detail's date. */
export function dayMonthYear(value: string, locale: Locale, zone: string): string {
  return day(value, locale, zone, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** A zone as its city in `locale`; the zone itself when the list holds no city for it. */
export function cityName(zone: string, locale: Locale): string {
  return cityOf(zone, locale) ?? zone;
}

/** «الخميس 15 أكتوبر 2026»: the home's day (B14d). */
export function weekdayDate(value: string, locale: Locale, zone: string): string {
  return new Intl.DateTimeFormat(locale === 'en' ? ENGLISH_DATES : formattingTag(locale), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: zone,
  })
    .format(new Date(value))
    .replace(/[،,]/u, '');
}

/** «11:20 ص», «5:40 PM» as the English boards print it: a moment's time of day in the zone (B14d). */
export function timeOfDay(value: string, locale: Locale, zone: string): string {
  return new Intl.DateTimeFormat(locale === 'en' ? ENGLISH_TIMES : formattingTag(locale), {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: zone,
  }).format(new Date(value));
}

const PIASTERS_PER_POUND = 100;

/**
 * «150.00 ج.م», "EGP 150.50": an amount in pounds, always to two decimals, in the panel's price
 * template `admin.common.amount`, the phone's `common.format.price` (T009, R-212). The amount
 * leaves the brand through `toPlainNumber` for display only.
 */
export function formatPounds(amount_piasters: Piasters, locale: Locale): string {
  const amount = new Intl.NumberFormat(formattingTag(locale), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(toPlainNumber(amount_piasters) / PIASTERS_PER_POUND);
  return translate(locale, 'admin.common.amount', { amount });
}

/**
 * «76.00 ريال سعودي», "76.00 Saudi riyals": an amount in its own currency, always to that currency's
 * decimals; pounds as every page writes them (006:T065; FR-817).
 */
export function formatMoney({ currency, amount_minor }: MoneyAmount, locale: Locale): string {
  if (currency === 'EGP') return formatPounds(piasters(amount_minor), locale);
  const text = moneyText(money(currency, amount_minor));
  const decimals = text.split('.')[1]?.length ?? 0;
  return translate(locale, 'admin.common.money', {
    amount: new Intl.NumberFormat(formattingTag(locale), {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(Number(text)),
    currency: translate(locale, `admin.pricing.currencyNames.${currency}`),
  });
}

/**
 * An amount in the student's currency beside its pounds: «76.00 ريال سعودي · 1,013.33 ج.م»; the pounds
 * alone where they are the currency. `pounds` is a formatted amount, or the words of one not known
 * (FR-813), never a 0.
 */
export function formatMoneyAndPounds(
  amount: MoneyAmount | undefined,
  pounds: string,
  locale: Locale,
): string {
  return amount === undefined || amount.currency === 'EGP'
    ? pounds
    : translate(locale, 'admin.common.moneyAndPounds', {
        money: formatMoney(amount, locale),
        pounds,
      });
}

/** «5.50 دولار», "$5.50": a price or a fee as it is typed, in US dollars (006:T065; DEC-148). */
export function formatDollars(amount_usd_cents: UsdCents, locale: Locale): string {
  return translate(locale, 'admin.settings.units.usdCents', { value: usdText(amount_usd_cents) });
}
