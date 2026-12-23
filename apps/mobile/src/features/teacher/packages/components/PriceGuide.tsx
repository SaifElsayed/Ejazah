// 006:T058 (FR-804, FR-704a; SRS DEC-148): what is said beside a price typed in dollars, in the owner's
// words: «≈ {المبلغ} بسعر اليوم» in the currency of the teacher's own country; «نصيبك من الحلقة: نحو
// {المبلغ} جنيه», always in pounds; one more line for each country whose discount the teacher shares,
// since a session of a student there brings less; and the other teachers' average. The rates and the
// discounts are served (`usePackagePricing`); while the pound has no rate, only the average is drawn.
// No line names a student, his price or a percent.
import {
  approximateMoney,
  type Money,
  moneyText,
  piasters,
  rateE8,
  type UsdCents,
} from '@ijazah/money';

import { Text } from '../../../../design/primitives';
import { type Locale, type MessageKey, useLocale, useT } from '../../../../i18n';
import { formatNumber, formatPoundAmount } from '../../../../lib/formatters';
import { type AveragePrice, usePackagePricing, useTeacherShareRate } from '../api';
import { dollarsOf, expectedShare } from '../price';
import { CURRENCY_NAME, SHARED_COUNTRY_NAME } from './currency-names';

/** An amount's digits, less the zeros its currency would end with: «250», «18.75», «1.535». */
function amountOf(amount: Money, locale: Locale): string {
  return amount.currency === 'EGP'
    ? formatPoundAmount(piasters(amount.amount_minor), locale)
    : formatNumber(Number(moneyText(amount)), locale);
}

/** The average of the other teachers, in dollars. */
export function AverageLine({ average }: { readonly average: AveragePrice }) {
  const t = useT();
  const locale = useLocale();
  if (average.state !== 'read') return null;
  const amount = dollarsOf(average.average_usd_cents);
  return (
    <Text variant="caption" tone="muted">
      {average.equivalent === undefined
        ? t('money.packageEditor.averageDollars', { amount })
        : t('money.packageEditor.averageDollarsAbout', {
            amount,
            equivalent: amountOf(average.equivalent, locale),
            currency: t(CURRENCY_NAME[average.equivalent.currency]),
          })}
    </Text>
  );
}

/** The equivalent of the price and the teacher's share of a session at it. */
export function PriceLines({ price_usd_cents }: { readonly price_usd_cents: UsdCents }) {
  const t = useT();
  const locale = useLocale();
  const pricing = usePackagePricing();
  const sharePercent = useTeacherShareRate();
  if (pricing === undefined) return null;
  const { own } = pricing;
  const equivalent = approximateMoney(price_usd_cents, own.currency, rateE8(own.rate_e8));
  const shareAt = (percent: number, discountPercent?: number): string =>
    formatPoundAmount(
      expectedShare(price_usd_cents, {
        egpRate: rateE8(pricing.egp_rate_e8),
        sharePercent: percent,
        ...(discountPercent === undefined ? {} : { discountPercent }),
      }),
      locale,
    );
  return (
    <>
      <Text variant="caption" tone="muted">
        {t('money.packageEditor.equivalent', {
          amount: amountOf(equivalent, locale),
          currency: t(CURRENCY_NAME[own.currency]),
        })}
      </Text>
      {sharePercent === undefined ? null : (
        <>
          <Text variant="caption" tone="muted">
            {t('money.packageEditor.sessionShare', { amount: shareAt(sharePercent) })}
          </Text>
          {pricing.sharedDiscounts.map(({ countryCode, percent }) => {
            const name: MessageKey | undefined = SHARED_COUNTRY_NAME[countryCode];
            return name === undefined ? null : (
              <Text key={countryCode} variant="caption" tone="muted">
                {t('money.packageEditor.sessionShareIn', {
                  country: t(name),
                  amount: shareAt(sharePercent, percent),
                })}
              </Text>
            );
          })}
        </>
      )}
    </>
  );
}
