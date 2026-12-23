// T052 (FR-PROFILE-6, FR-AUTH-5, FR-LOC-3, FR-AUTH-10, FR-GENDER-5, FR-AUTH-11, FR-AUTH-7): the
// teacher's account tab (TeacherAccount): sign-out in the header, the avatar and name with the
// approved badge, and the settings the student's tab has. The teaching list and the delete row are
// added with their screens (owner's decision, 2026-10-20): «إجازاتي» since B11b (T059), with the
// count waiting for review from `teacher.credentials.list`; «حساب الاستلام» since B15 (T078), for an
// approved teacher, to the payout's state, its badge each state of `teacher.payout.get` as
// PayoutSetup reads it (T115: `account.me` reads a rejection with no reason as pending); the danger row «حذف الحساب» since B16 (T084), after the settings, to
// the deletion; the signature and the rating with their phases; the notifications with theirs.
// T158: «الملف العام» leads the teaching list to the public profile, where the display name is
// edited; the board's hint names the subjects, which the profile does not edit, so it is left out
// (R-HONEST; the key stays in the catalogue).
// 003:T105 (DEC-89; the owner's «تمام موافق» of 2026-11-17): «مستحقاتي», for an approved teacher,
// directly under «حساب الاستلام», to the teacher's own share held, due and paid.
// 005:T019 (FR-601): «صورة التوقيع», for an approved teacher (the one `teacher.signature.get`
// admits), after the payout row, to the signature screen.
// 006:T020 (SRS DEC-112; B-P4's conflict check, Q-6 (a)): «تواصل مع الدعم», after the settings, a
// mail to the support address the public configuration serves, as the restricted screens write to it
// (`features/shared/account/components/Restricted.tsx` `useWriteToSupport`); its failure says so.
// R2 T211 (SRS DEC-134; FR-202 as amended; frame «حسابي» (المعلم)): rebuilt from its frame: the
// name alone (the frame drops the badge and the header's sign-out); «التدريس»: «الملف العام»,
// «باقاتي» (no longer a tab; its route stays under `(tabs)`), «إجازاتي», then for an approved
// teacher «حساب الاستلام» and «صورة التوقيع»; then the shared groups (T210): «الحساب» with
// «إعدادات الحساب», where the sign-in methods, the gender and the deletion went, «التطبيق»,
// «المساعدة» with «تواصل مع الدعم», and «تسجيل الخروج». «مستحقاتي» is a tab now (T198), not a row.
// 002:T255: no payout row with trial payments (`payout/shown.ts`).
import type { PayoutState } from '@ijazah/contracts';
import { router } from 'expo-router';
import { View } from 'react-native';

import { AppHeader, Avatar, Badge, Card, List, ListRow, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useTitledFor } from '../../../../lib/party';
import { AccountLoading, AccountSettings, initialOf } from '../../../shared/account';
import { TabScreen } from '../../../shared/screen';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { useCredentials } from '../../credentials';
import { PAYOUT_ROUTE, usePayout, usePayoutShown } from '../../payout';
import { PROFILE_ROUTE } from '../../profile';
import { SIGNATURE_ROUTE } from '../../signature';
import { PACKAGES_ROUTE, TEACHER_ACCOUNT_SETTINGS_ROUTE } from '../navigation';

/** The payout row's badge for each state; none while no account is configured (T115). */
const PAYOUT_BADGE = {
  not_configured: undefined,
  pending_verification: { label: 'status.payout.verifying', tone: 'warning' },
  verified: { label: 'status.payout.verified', tone: 'success' },
  rejected: { label: 'status.payout.rejected', tone: 'danger' },
} as const satisfies Record<
  PayoutState,
  { readonly label: MessageKey; readonly tone: 'warning' | 'success' | 'danger' } | undefined
>;

/** «حساب الاستلام», for an approved teacher, with the state `teacher.payout.get` answers. */
function PayoutRow() {
  const t = useT();
  const payout = usePayout();
  const badge = payout.data === undefined ? undefined : PAYOUT_BADGE[payout.data.state];
  return (
    <ListRow
      label={t('teacher.account.payout')}
      {...(badge === undefined
        ? {}
        : { trailing: <Badge label={t(badge.label)} tone={badge.tone} pill={false} /> })}
      onPress={() => router.push(PAYOUT_ROUTE)}
    />
  );
}

export function TeacherAccount() {
  const t = useT();
  const me = useMe();
  const credentials = useCredentials();
  const payoutShown = usePayoutShown();
  const account = me.data;
  const titled = useTitledFor(account?.gender);
  const waiting = (credentials.data ?? []).filter(({ status }) => status === 'pending').length;
  return (
    <TabScreen header={<AppHeader title={t('teacher.account.title')} />}>
      {account === undefined ? (
        <NotLoaded
          failed={me.isError}
          error={me.error}
          onRetry={() => void me.refetch()}
          loading={<AccountLoading />}
        />
      ) : (
        <>
          <OfflineNotice
            onRetry={() => {
              void me.refetch();
              void credentials.refetch();
            }}
          />
          <Card variant="row">
            <Avatar
              initials={initialOf(account.displayName)}
              size="lg"
              {...(account.photoUrl === undefined ? {} : { imageUri: account.photoUrl })}
            />
            <View style={{ flex: 1, minWidth: 0, gap: tokens.space['1'] }}>
              <Text variant="headline">{titled(account.displayName)}</Text>
            </View>
          </Card>
          <List header={t('teacher.account.teaching')}>
            <ListRow
              label={t('teacher.account.profile')}
              value={t('teacher.account.profileHint')}
              onPress={() => router.push(PROFILE_ROUTE)}
            />
            <ListRow
              label={t('teacher.packages.title')}
              onPress={() => router.push(PACKAGES_ROUTE)}
            />
            <ListRow
              label={t('teacher.account.credentials')}
              {...(waiting === 0
                ? {}
                : {
                    trailing: (
                      <Badge
                        label={t('teacher.account.credentialsPending', { count: waiting })}
                        tone="neutral"
                        pill={false}
                      />
                    ),
                  })}
              onPress={() => router.push('/(teacher)/credentials')}
            />
            {account.teacher?.verificationStatus === 'approved' ? (
              <>
                {payoutShown === true ? <PayoutRow /> : null}
                <ListRow
                  label={t('teacher.account.signature')}
                  onPress={() => router.push(SIGNATURE_ROUTE)}
                />
              </>
            ) : null}
          </List>
          <AccountSettings me={account} settingsRoute={TEACHER_ACCOUNT_SETTINGS_ROUTE} />
        </>
      )}
    </TabScreen>
  );
}
