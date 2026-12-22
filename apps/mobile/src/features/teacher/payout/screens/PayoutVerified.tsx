// T078 (FR-191, FR-PAYG-15): the gateway verified the account. No screen names the gateway.
// 002:T246 (diff E G7; frames te61, te63; the owner's Q2): two pages. «تم التحقق من حساب الاستلام», the
// result, the first time the payout is opened after the verification (`outcome-shown.ts`): the day,
// the packages students see and the weekly times, «مراجعة باقاتي» and «إلى صفحة اليوم». Every other
// visit, «حساب الاستلام»: the account with the day it was added (no name or number of it: the
// platform keeps the gateway's reference alone, FR-190), the day it was verified, the two counts, and
// «تغيير الحساب» (FR-193).
// «أصبحت تظهر للطلاب …» is said only while a package of his reaches them (R-HONEST); otherwise the
// account is said to be verified, no more.
import type { PayoutGetOutput } from '@ijazah/contracts';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import {
  Button,
  IconTile,
  List,
  ListRow,
  ResultScreen,
  StickyFooter,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { StackScreen } from '../../../shared/screen';
import { PACKAGES_ROUTE } from '../../account/navigation';
import { PayoutHeader } from '../components/PayoutHeader';
import { PublishedRows, usePublished } from '../components/PublishedRows';
import { PAYOUT_START_ROUTE } from '../navigation';
import { keepOutcomeShown, outcomeShown } from '../outcome-shown';

interface VerifiedProps {
  readonly payout: PayoutGetOutput;
  /** The account's zone. */
  readonly zone: string;
}

export function PayoutVerified({
  payout,
  zone,
  userId,
}: VerifiedProps & { readonly userId: string }) {
  const verification = payout.verifiedAt ?? '';
  // Read once a visit: the outcome stays while the page it opened on does.
  const [first] = useState(() => !outcomeShown(userId, verification));
  useEffect(() => {
    if (first) keepOutcomeShown(userId, verification);
  }, [first, userId, verification]);
  return first ? (
    <VerifiedOutcome payout={payout} zone={zone} />
  ) : (
    <PayoutSettled payout={payout} zone={zone} />
  );
}

function VerifiedOutcome({ payout, zone }: VerifiedProps) {
  const t = useT();
  const format = useFormatters();
  const published = usePublished();
  const visible = published.packages !== undefined && published.packages > 0;
  return (
    <ResultScreen
      icon="circle-check"
      tone="primary"
      title={t('teacher.payout.verified.title')}
      lede={t(visible ? 'teacher.payout.verified.lede' : 'teacher.payout.honest.verifiedLede')}
      actions={
        <>
          <Button
            label={t('teacher.payout.verified.reviewPackages')}
            layout="block"
            onPress={() => router.navigate(PACKAGES_ROUTE)}
          />
          <Button
            label={t('teacher.payout.verified.toToday')}
            variant="ghost"
            layout="block"
            onPress={() => router.navigate('/(teacher)/(tabs)')}
          />
        </>
      }
    >
      <View accessibilityLabel={t('teacher.payout.verified.a11y.published')}>
        <List>
          <ListRow
            label={t('teacher.payout.verified.payoutAccount')}
            {...(payout.verifiedAt === undefined
              ? {}
              : {
                  value: t('teacher.payout.verified.verifiedOn', {
                    date: format.date(payout.verifiedAt, zone),
                  }),
                })}
          />
          <PublishedRows {...published} />
        </List>
      </View>
    </ResultScreen>
  );
}

function PayoutSettled({ payout, zone }: VerifiedProps) {
  const t = useT();
  const format = useFormatters();
  const published = usePublished();
  const counted = published.packages !== undefined || published.weeklyTimes !== undefined;
  return (
    <StackScreen
      header={<PayoutHeader title={t('teacher.payout.start.title')} />}
      footer={
        <StickyFooter>
          <Button
            label={t('teacher.payout.setup.change')}
            variant="secondary"
            layout="block"
            onPress={() => router.push(PAYOUT_START_ROUTE)}
          />
        </StickyFooter>
      }
    >
      <View style={{ gap: tokens.space['3'] }}>
        <List>
          <ListRow
            leading={<IconTile icon={{ name: 'landmark', size: 'sm' }} tone="success" size="sm" />}
            label={
              <View style={{ flex: 1, minWidth: 0, gap: tokens.space.half }}>
                <Text weight="medium">{t('teacher.payout.settled.bankAccount')}</Text>
                {payout.configuredAt === undefined ? null : (
                  <Text variant="caption" tone="muted">
                    {t('teacher.payout.setup.addedOn', {
                      date: format.date(payout.configuredAt, zone),
                    })}
                  </Text>
                )}
              </View>
            }
          />
        </List>
        {payout.verifiedAt === undefined ? null : (
          <Text variant="caption" tone="muted">
            {t('teacher.payout.settled.verifiedOn', { date: format.date(payout.verifiedAt, zone) })}
          </Text>
        )}
      </View>
      {counted ? (
        <List>
          <PublishedRows {...published} />
        </List>
      ) : null}
    </StackScreen>
  );
}
