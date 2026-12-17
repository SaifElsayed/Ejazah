// 006:T065 (FR-805, FR-806, FR-809, FR-810, FR-817; ADR 0031 D1 to D4): the pricing page's words, in
// one place for the page, the user's country and the audit's entries. A country and a currency by
// their names (a code the catalogue does not name is shown as it is), a rate as «1 دولار = 50 جنيه
// مصري», a discount's state as the server's own flags say it. Nothing here computes a price.
// A refusal is the `details.cause` of a `CONFLICT` (`contracts/admin/pricing.ts`), each in its words;
// a `CONFLICT` with none is a reused key, and anything else the panel's generic words.
import {
  type DiscountBearer,
  type DiscountItem,
  type DiscountRefusal,
  type ExchangeRateItem,
  exchangeRatesRefusal,
  discountRefusal,
  pricingCountriesRefusal,
  type PricingCountriesRefusal,
  type PricingCountryItem,
} from '@ijazah/contracts/admin';
import { wholeHoursSince } from '@ijazah/time';

import { formattingTag, type Locale, type MessageKey, type MessageValues } from '../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../lib/client';
import { type ErrorMessage, errorMessageKey } from '../../lib/error-message';

export type Translate = (key: MessageKey, values?: MessageValues) => string;
type CountryRefusal = NonNullable<PricingCountryItem['refusal']>;
type RatesRefusal = (typeof exchangeRatesRefusal.options)[number];
type Currency = ExchangeRateItem['currency'];

const COUNTRY: Readonly<Record<string, MessageKey>> = {
  EG: 'admin.pricing.countryNames.EG',
  SA: 'admin.pricing.countryNames.SA',
  AE: 'admin.pricing.countryNames.AE',
  QA: 'admin.pricing.countryNames.QA',
  KW: 'admin.pricing.countryNames.KW',
  BH: 'admin.pricing.countryNames.BH',
  OM: 'admin.pricing.countryNames.OM',
  JO: 'admin.pricing.countryNames.JO',
  PS: 'admin.pricing.countryNames.PS',
  IQ: 'admin.pricing.countryNames.IQ',
  LB: 'admin.pricing.countryNames.LB',
  SY: 'admin.pricing.countryNames.SY',
  YE: 'admin.pricing.countryNames.YE',
  LY: 'admin.pricing.countryNames.LY',
  TN: 'admin.pricing.countryNames.TN',
  DZ: 'admin.pricing.countryNames.DZ',
  MA: 'admin.pricing.countryNames.MA',
  SD: 'admin.pricing.countryNames.SD',
  TR: 'admin.pricing.countryNames.TR',
  IR: 'admin.pricing.countryNames.IR',
};

/** A country by its name, or its code where the panel has no name for it. */
export function countryName(code: string, t: Translate): string {
  const key = COUNTRY[code];
  return key === undefined ? code : t(key);
}

/** A currency by its name («ريال سعودي»). */
export function currencyName(currency: Currency, t: Translate): string {
  return t(`admin.pricing.currencyNames.${currency}`);
}

/** «1 دولار = 3.75 ريال سعودي». */
export function rateLine(rate: string, currency: Currency, t: Translate): string {
  return t('admin.pricing.rateLine', { rate, currency: currencyName(currency, t) });
}

/** Why nothing can be paid in a country now. */
export const COUNTRY_REFUSAL: Readonly<Record<CountryRefusal, MessageKey>> = {
  country_off: 'admin.pricing.countries.refusal.country_off',
  rate_missing: 'admin.pricing.countries.refusal.rate_missing',
  currency_not_chargeable: 'admin.pricing.countries.refusal.currency_not_chargeable',
  country_unsupported: 'admin.pricing.countries.refusal.country_unsupported',
  country_unknown: 'admin.pricing.countries.refusal.country_unknown',
};

export const BEARER: Readonly<Record<DiscountBearer, MessageKey>> = {
  teacher_and_platform: 'admin.pricing.discounts.bearer.teacher_and_platform',
  platform: 'admin.pricing.discounts.bearer.platform',
};

/** Who did it, when, and why where the reason is known (FR-817). */
export function doneBy(
  {
    admin,
    date,
    reason,
  }: { readonly admin: string; readonly date: string; readonly reason?: string | undefined },
  t: Translate,
): string {
  return reason === undefined
    ? t('admin.pricing.by', { admin, date })
    : t('admin.pricing.byWhy', { admin, date, reason });
}

const HOURS_A_DAY = 24;
/** From two days on, an age is said in days. */
const SAID_IN_DAYS = 2 * HOURS_A_DAY;

/** «لم يصل سعر جديد منذ {المدة}»: in whole hours up to two days, in whole days after. */
export function staleText(hours: number, t: Translate): string {
  return hours < SAID_IN_DAYS
    ? t('admin.pricing.rates.staleHours', { hours })
    : t('admin.pricing.rates.staleDays', { days: Math.floor(hours / HOURS_A_DAY) });
}

/** 006:T072 (item 18): «محدَّد يدويًا منذ {n} يومًا», in whole days since the decision that set it. */
export function byHandText(decidedAt: string | undefined, t: Translate): string {
  return decidedAt === undefined
    ? t('admin.pricing.rates.byHand')
    : t('admin.pricing.rates.byHandSince', {
        days: Math.floor(wholeHoursSince(new Date(decidedAt), new Date()) / HOURS_A_DAY),
      });
}

/** How far a waiting rate moved, signed as the server says it: «+22%», «-10.4%». */
export function movedText(movedPercent: number, locale: Locale): string {
  const moved = new Intl.NumberFormat(formattingTag(locale), {
    signDisplay: 'exceptZero',
    maximumFractionDigits: 1,
  }).format(movedPercent);
  return `${moved}%`;
}

/** «مصر: خصم 50%». */
export function discountName(
  { countryCode, percent }: Pick<DiscountItem, 'countryCode' | 'percent'>,
  t: Translate,
): string {
  return t('admin.pricing.discounts.name', { country: countryName(countryCode, t), percent });
}

export interface DiscountState {
  readonly key: MessageKey;
  readonly tone: 'success' | 'warning' | 'neutral';
}

/**
 * A discount's state, by the server's own flags: ended, off, in force; else on and outside its dates,
 * which `now` only tells apart, not started or past.
 */
export function discountState(item: DiscountItem, now: Date): DiscountState {
  if (item.closedAt !== null) {
    return { key: 'admin.pricing.discounts.state.closed', tone: 'neutral' };
  }
  if (!item.enabled) return { key: 'admin.pricing.discounts.state.off', tone: 'warning' };
  if (item.inForce) return { key: 'admin.pricing.discounts.state.inForce', tone: 'success' };
  return item.endsAt !== null && new Date(item.endsAt) <= now
    ? { key: 'admin.pricing.discounts.state.expired', tone: 'neutral' }
    : { key: 'admin.pricing.discounts.state.scheduled', tone: 'warning' };
}

const COUNTRY_ACT_REFUSED: Readonly<Partial<Record<PricingCountriesRefusal, MessageKey>>> = {
  country_unsupported: 'admin.pricing.countries.refused.country_unsupported',
  country_unchanged: 'admin.pricing.countries.refused.country_unchanged',
};
const USER_COUNTRY_REFUSED: Readonly<Record<PricingCountriesRefusal, MessageKey>> = {
  country_unsupported: 'admin.users.pricingCountry.refused.country_unsupported',
  country_unchanged: 'admin.users.pricingCountry.refused.country_unchanged',
  user_country_not_set: 'admin.users.pricingCountry.refused.user_country_not_set',
};
const RATE_REFUSED: Readonly<Record<RatesRefusal, MessageKey>> = {
  rate_not_waiting: 'admin.pricing.rates.refused.rate_not_waiting',
  rate_not_set_by_hand: 'admin.pricing.rates.refused.rate_not_set_by_hand',
  no_source_rate: 'admin.pricing.rates.refused.no_source_rate',
  rate_far: 'admin.pricing.rates.refused.rate_far',
};
const DISCOUNT_REFUSED: Readonly<Record<DiscountRefusal, MessageKey>> = {
  discount_exists: 'admin.pricing.discounts.refused.discount_exists',
  discount_closed: 'admin.pricing.discounts.refused.discount_closed',
  already_on: 'admin.pricing.discounts.refused.already_on',
  already_off: 'admin.pricing.discounts.refused.already_off',
  most_not_shown: 'admin.pricing.discounts.refused.most_not_shown',
};
/** The refusals of a discount's dates, `details.terms.end`. */
const DATES_REFUSED: Readonly<Record<string, MessageKey>> = {
  not_after_start: 'admin.pricing.discounts.refused.not_after_start',
  already_past: 'admin.pricing.discounts.refused.already_past',
};

/** The cause of a `CONFLICT`, if the server named one. */
function causeOf(error: unknown): string | undefined {
  if (errorCodeOf(error) !== 'CONFLICT') return undefined;
  return errorDetailsOf(error).find(({ path }) => path === 'cause')?.code;
}

/** A refused act of a keyed procedure: its cause's words, the reused key's, or the generic ones. */
function keyedFailure(error: unknown, own: MessageKey | undefined): ErrorMessage {
  if (own !== undefined) return { key: own };
  if (errorCodeOf(error) === 'CONFLICT') return { key: 'admin.shared.keyReused' };
  return errorMessageKey(error, 'admin.dialogs.submitError');
}

export function countryFailure(error: unknown): ErrorMessage {
  const cause = pricingCountriesRefusal.safeParse(causeOf(error));
  return keyedFailure(error, cause.success ? COUNTRY_ACT_REFUSED[cause.data] : undefined);
}

export function userCountryFailure(error: unknown): ErrorMessage {
  const cause = pricingCountriesRefusal.safeParse(causeOf(error));
  return keyedFailure(error, cause.success ? USER_COUNTRY_REFUSED[cause.data] : undefined);
}

/** Whether a rate typed by hand was refused only until it is confirmed as far from the one in force. */
export function isFarRate(error: unknown): boolean {
  return causeOf(error) === exchangeRatesRefusal.enum.rate_far;
}

export function rateFailure(error: unknown): ErrorMessage {
  const cause = exchangeRatesRefusal.safeParse(causeOf(error));
  return keyedFailure(error, cause.success ? RATE_REFUSED[cause.data] : undefined);
}

export function discountFailure(error: unknown): ErrorMessage {
  const cause = discountRefusal.safeParse(causeOf(error));
  if (cause.success) return { key: DISCOUNT_REFUSED[cause.data] };
  if (errorCodeOf(error) === 'VALIDATION_FAILED') {
    const end = errorDetailsOf(error).find(({ path }) => path === 'terms.end');
    const words = end === undefined ? undefined : DATES_REFUSED[end.code];
    if (words !== undefined) return { key: words };
  }
  return errorMessageKey(error, 'admin.dialogs.submitError');
}
