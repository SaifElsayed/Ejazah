// 006:T059 (FR-805, FR-807): the summary's price as the checkout's screens draw it, and the line that
// stands where a student whose country cannot be paid from would pay.
import {
  type CheckoutSummary,
  PRICING_COUNTRY_REFUSALS,
  type PricingCountryRefusal,
} from '@ijazah/contracts';
import { piasters, usdCents } from '@ijazah/money';

import type { Locale, MessageKey } from '../../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../../lib/client';
import { formatDollars, formatMoney, formatPounds } from '../../../lib/formatters';

/** The amount in the student's currency, in dollars where it cannot be paid, else in pounds. */
export function summaryPrice(
  { price, notPayable, price_piasters }: CheckoutSummary,
  locale: Locale,
): string {
  if (price !== undefined) return formatMoney(price, locale);
  if (notPayable !== undefined) return formatDollars(usdCents(notPayable.price_usd_cents), locale);
  return formatPounds(piasters(price_piasters), locale);
}

/**
 * The one place that picks the line for a refused country, on the teacher's page, the booking sheet
 * and the checkout. 006:T064 adds its third line here, by what the phone knows of the store.
 */
export function countryLine(cause: PricingCountryRefusal): MessageKey {
  return cause === 'country_unknown' ? 'pricing.installFromPlay' : 'pricing.unavailable';
}

/** The country's cause of a refused request, or undefined for any other refusal. */
export function countryRefusalOf(caught: unknown): PricingCountryRefusal | undefined {
  if (errorCodeOf(caught) !== 'CONFLICT') return undefined;
  const code = errorDetailsOf(caught).find(({ path }) => path === 'cause')?.code;
  return PRICING_COUNTRY_REFUSALS.find((cause) => cause === code);
}
