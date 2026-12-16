// 006:T065 (FR-817): what an entry of the pricing module holds, in words: a country's switch and a
// user's country (`pricing_country.*`), a rate (`exchange_rate.*`) and a discount (`discount.*`), as
// `apps/api/src/modules/pricing/*-admin.router.ts` writes them. A value with no word is left to the
// page, which shows it as stored.
import { discountBearer, exchangeRateSource } from '@ijazah/contracts/admin';
import { paymentCurrency } from '@ijazah/contracts';
import { isPiasters } from '@ijazah/money';

import type { Locale, MessageKey } from '../../i18n';
import { dayMonthYear, formatPounds, timeOfDay } from '../../lib/format';
import { BEARER, countryName, currencyName, type Translate } from '../pricing/words';

const PREFIXES = ['pricing_country.', 'exchange_rate.', 'discount.'] as const;

export function isPricingEntry(action: string): boolean {
  return PREFIXES.some((prefix) => action.startsWith(prefix));
}

/** The fields, named only on the pricing entries. */
export const PRICING_FIELD_TEXT: Readonly<Record<string, MessageKey>> = {
  country: 'admin.audit.fields.pricing.country',
  countryCode: 'admin.audit.fields.pricing.country',
  enabled: 'admin.audit.fields.pricing.enabled',
  currency: 'admin.audit.fields.pricing.currency',
  rate: 'admin.audit.fields.pricing.rate',
  source: 'admin.audit.fields.pricing.source',
  rateId: 'admin.audit.fields.pricing.rateId',
  discountId: 'admin.audit.fields.pricing.discountId',
  percent: 'admin.audit.fields.pricing.percent',
  bearer: 'admin.audit.fields.pricing.bearer',
  startsAt: 'admin.audit.fields.pricing.startsAt',
  endsAt: 'admin.audit.fields.pricing.endsAt',
  explained: 'admin.audit.fields.pricing.explained',
  maxSubscriptions: 'admin.audit.fields.pricing.maxSubscriptions',
  maxAddition_piasters: 'admin.audit.fields.pricing.maxAddition',
  closedAt: 'admin.audit.fields.pricing.closedAt',
};

const SOURCE: Readonly<Record<(typeof exchangeRateSource.options)[number], MessageKey>> = {
  provider: 'admin.audit.values.rateSource.provider',
  admin: 'admin.audit.values.rateSource.admin',
};

export function pricingText(
  field: string,
  value: unknown,
  t: Translate,
  locale: Locale,
  zone: string,
): string | undefined {
  if (typeof value === 'number') {
    if (field === 'percent') return t('admin.settings.units.percent', { value });
    if (field === 'maxAddition_piasters' && isPiasters(value)) return formatPounds(value, locale);
    return undefined;
  }
  if (typeof value !== 'string') return undefined;
  switch (field) {
    case 'country':
    case 'countryCode':
      return countryName(value, t);
    case 'currency': {
      const currency = paymentCurrency.safeParse(value);
      return currency.success ? currencyName(currency.data, t) : undefined;
    }
    case 'source': {
      const source = exchangeRateSource.safeParse(value);
      return source.success ? t(SOURCE[source.data]) : undefined;
    }
    case 'bearer': {
      const bearer = discountBearer.safeParse(value);
      return bearer.success ? t(BEARER[bearer.data]) : undefined;
    }
    case 'startsAt':
    case 'endsAt':
    case 'closedAt':
      return t('admin.common.dateTime', {
        date: dayMonthYear(value, locale, zone),
        time: timeOfDay(value, locale, zone),
      });
    default:
      return undefined;
  }
}
