// 006:T080 of specs/006-programme (SRS DEC-186; FR-748, FR-761 as amended): what a package booked with no
// assessment says of it, on the teacher's page and in the booking sheet: the student has studied with the
// teacher on the track; and where they paid an assessment they did not go on from, its fee, in the money
// they paid it in, comes off this package (`discovery.teacher`'s `carriedFee`).
import type { MoneyAmount } from '@ijazah/contracts';

import { useLocale, useT } from '../../../i18n';
import { formatMoney } from '../../../lib/formatters';

export function useAgainLine(): (
  gender: 'female' | 'male',
  carriedFee: MoneyAmount | undefined,
) => string {
  const t = useT();
  const locale = useLocale();
  return (gender, carriedFee) =>
    carriedFee === undefined
      ? t('student.booking.againLine', { gender })
      : t('student.booking.againLineWithFee', { gender, amount: formatMoney(carriedFee, locale) });
}
