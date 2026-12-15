// 006:T060 (FR-808): an amount in the student's own currency on the programme's and the renewal's rows.
// Pounds keep the app's one form; another currency is written as the phone's locale writes it.
// Until `lib/formatters.ts` has T059's one formatter by currency, which replaces this file.
import type { MoneyAmount } from '@ijazah/contracts';
import { CURRENCIES, piasters } from '@ijazah/money';

import { formattingTag, type Locale } from '../i18n';
import { formatPounds } from './formatters';

export function formatMoneyAmount({ currency, amount_minor }: MoneyAmount, locale: Locale): string {
  if (currency === 'EGP') return formatPounds(piasters(amount_minor), locale);
  const { decimals } = CURRENCIES[currency];
  const perUnit = 10 ** decimals;
  const shown = amount_minor % perUnit === 0 ? 0 : decimals;
  return new Intl.NumberFormat(formattingTag(locale), {
    style: 'currency',
    currency,
    minimumFractionDigits: shown,
    maximumFractionDigits: shown,
  }).format(amount_minor / perUnit);
}
