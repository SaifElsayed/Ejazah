// 006:T065 (FR-813): under a set of figures, the releases they leave out because what their orders
// brought in pounds is not recorded, and the way to those orders; nothing where none is left out.
import { useNavigate } from 'react-router';

import { Banner, TextLink } from '../../design/components';
import { useT } from '../../i18n';

const AWAITING_HREF = '/payments?awaiting=egp';

export function AwaitingNote({ count }: { readonly count: number | undefined }) {
  const t = useT();
  const navigate = useNavigate();
  if (count === undefined) return null;
  return (
    <Banner icon={{ name: 'clock' }} tone="warning">
      <span className="stack gap-1">
        <span>{t('admin.money.payouts.awaiting.note', { count })}</span>
        <TextLink
          label={t('admin.money.payouts.awaiting.open')}
          href={AWAITING_HREF}
          onPress={() => void navigate(AWAITING_HREF)}
        />
      </span>
    </Banner>
  );
}
