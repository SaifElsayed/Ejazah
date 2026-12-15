// 006:T065 (FR-814; SRS DEC-153; ADR 0031 D7): «أقصى ما ستدفعه الإدارة» of a discount the platform bears
// alone, the server's own product (20 × 7,000 = 140,000 EGP), and the check that says it was seen. Its
// caller keeps the turn-on closed until it is checked, and sends the amount back with it.
import type { Piasters } from '@ijazah/money';

import { Banner, CheckRow } from '../../design/components';
import { useLocale, useT } from '../../i18n';
import { formatPounds } from '../../lib/format';

export function MostToPay({
  most_piasters,
  seen,
  onSeen,
}: {
  readonly most_piasters: Piasters;
  /** Absent where nothing is turned on: the amount is only told. */
  readonly seen?: boolean;
  readonly onSeen?: (seen: boolean) => void;
}) {
  const t = useT();
  const locale = useLocale();
  return (
    <>
      <Banner icon={{ name: 'triangle-alert' }} tone="warning">
        <span className="stack gap-1">
          <strong>
            {t('admin.pricing.discounts.most', {
              amount: formatPounds(most_piasters, locale),
            })}
          </strong>
          <span>{t('admin.pricing.discounts.mostHow')}</span>
        </span>
      </Banner>
      {seen === undefined || onSeen === undefined ? null : (
        <CheckRow label={t('admin.pricing.discounts.mostSeen')} checked={seen} onChange={onSeen} />
      )}
    </>
  );
}
