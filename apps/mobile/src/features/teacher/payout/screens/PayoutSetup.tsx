// T078 (FR-193, FR-PAYG-14, FR-PAYG-16): the account registered and waiting for the gateway's
// verdict (PayoutSetup): «قيد التحقق», the day it was added in the account's zone, and that the
// teacher stays hidden meanwhile. The first setup and a replacement draw the same screen
// (open-items 17). No account detail is shown: the platform keeps only the gateway's reference
// (FR-190).
// R2 T211 (frame «حساب الاستلام: قيد التحقق»): the hero (the hourglass in a warning tile, the title
// and its line), the account as a row with «قيد التحقق», then the note.
// 002:T246 (diff E G7, te60; the owner's Q3; FR-193 as amended): the page's own name, the note with
// «واشتراكاتك الحالية مستمرة», and no «تغيير الحساب» while it is being verified. The frame's «يصلك
// إشعار عند انتهاء التحقق» is not said: no notification of it is sent (R-HONEST), so the line stays
// «تظهر النتيجة هنا عند انتهاء التحقق.».
import type { PayoutGetOutput } from '@ijazah/contracts';
import { View } from 'react-native';

import { Badge, IconTile, List, ListRow, PageIntro, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { StackScreen } from '../../../shared/screen';
import { PayoutHeader } from '../components/PayoutHeader';

export function PayoutSetup({ payout }: { readonly payout: PayoutGetOutput }) {
  const t = useT();
  const me = useMe();
  const format = useFormatters();
  const zone = me.data?.timezone;
  return (
    <StackScreen header={<PayoutHeader title={t('teacher.payout.start.title')} />}>
      <IconTile icon={{ name: 'hourglass' }} tone="warning" size="xl" />
      <PageIntro
        title={t('teacher.payout.setup.verifyingTitle')}
        lede={t('teacher.payout.honest.setupVerifying')}
      />
      <List>
        <ListRow
          leading={<IconTile icon={{ name: 'landmark', size: 'sm' }} tone="success" size="sm" />}
          label={
            <View style={{ flex: 1, minWidth: 0, gap: tokens.space.half }}>
              <Text weight="medium">{t('teacher.payout.setup.newBankAccount')}</Text>
              {payout.configuredAt === undefined || zone === undefined ? null : (
                <Text variant="caption" tone="muted">
                  {t('teacher.payout.setup.addedOn', {
                    date: format.weekdayDate(payout.configuredAt, zone),
                  })}
                </Text>
              )}
            </View>
          }
          trailing={<Badge label={t('status.payout.verifying')} tone="warning" />}
        />
      </List>
      <Text variant="caption" tone="muted">
        {t('teacher.payout.setup.note')}
      </Text>
    </StackScreen>
  );
}
