// 006:T059 (FR-805, FR-807): the summary's price as the checkout's screens draw it.
import type { CheckoutSummary } from '@ijazah/contracts';
import { piasters, usdCents } from '@ijazah/money';

import type { Locale } from '../../../i18n';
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
