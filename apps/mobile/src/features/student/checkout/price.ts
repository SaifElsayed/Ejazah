// 006:T059 (FR-805, FR-807): the summary's price as the checkout's screens draw it.
// 006:T075 (T067's app side; the owner's decision of 2026-12-16): never in pounds. A summary with no
// price in the student's own currency (a package of the shape before, a hold with no country) draws
// none, as a student outside Egypt must read no pounds and the app cannot tell where they are.
import type { CheckoutSummary } from '@ijazah/contracts';
import { usdCents } from '@ijazah/money';

import type { Locale } from '../../../i18n';
import { formatDollars, formatMoney } from '../../../lib/formatters';

/** The amount in the student's currency, in dollars where it cannot be paid; null with neither. */
export function summaryPrice(
  { price, notPayable }: CheckoutSummary,
  locale: Locale,
): string | null {
  if (price !== undefined) return formatMoney(price, locale);
  if (notPayable !== undefined) return formatDollars(usdCents(notPayable.price_usd_cents), locale);
  return null;
}

/** A summary's amount row, none while the amount is not drawn. */
export function amountRow(
  label: string,
  value: string | null,
  kind?: 'total',
): { readonly label: string; readonly value: string; readonly kind?: 'total' }[] {
  if (value === null) return [];
  return [kind === undefined ? { label, value } : { label, value, kind }];
}
