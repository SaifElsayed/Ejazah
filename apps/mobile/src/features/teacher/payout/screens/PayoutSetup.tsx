// T078 (FR-193, FR-PAYG-14, FR-PAYG-16): the account registered and waiting for the gateway's
// verdict (PayoutSetup): «قيد التحقق», the day it was added in the account's zone, and that the
// teacher stays hidden meanwhile. The first setup and a replacement draw the same screen
// (open-items 17); «تغيير الحساب» registers another (`start`). No account detail is shown: the
// platform keeps only the gateway's reference (FR-190). The text says only what this phase does
// (R-HONEST, B15 integration): no notification is sent and no enrollment exists yet, so the
// board's notification line and its clause on current enrollments wait in the catalogue, and
// `teacher.payout.honest.*` is shown; the teacher stays hidden until verified (FR-193).
// R2 T211 (frame «حساب الاستلام: قيد التحقق»): the hero (the hourglass in a warning tile, the title
// and its line), the account as a row with «قيد التحقق», then the note. The frame draws no
// «تغيير الحساب» on this state; it stays at the foot, since a replacement is how a wrong account is
// put right (FR-193). The frame's lede names the gateway; the honest line is kept.
import type { PayoutGetOutput } from '@ijazah/contracts';
import { router } from 'expo-router';
import { View } from 'react-native';

import {
  ActionBar,
  Badge,
  Button,
  IconTile,
  List,
  ListRow,
  PageIntro,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { StackScreen } from '../../../shared/screen';
import { PayoutHeader } from '../components/PayoutHeader';
import { PAYOUT_START_ROUTE } from '../navigation';

export function PayoutSetup({ payout }: { readonly payout: PayoutGetOutput }) {
  const t = useT();
  const me = useMe();
  const format = useFormatters();
  const zone = me.data?.timezone;
  return (
    <StackScreen
      header={<PayoutHeader title={t('teacher.payout.setup.title')} />}
      footer={
        <ActionBar>
          <Button
            label={t('teacher.payout.setup.change')}
            variant="secondary"
            layout="block"
            onPress={() => router.push(PAYOUT_START_ROUTE)}
          />
        </ActionBar>
      }
    >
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
        {t('teacher.payout.honest.setupNote')}
      </Text>
    </StackScreen>
  );
}
