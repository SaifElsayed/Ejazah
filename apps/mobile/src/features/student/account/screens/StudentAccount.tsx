// T052 (FR-AUTH-5, FR-LOC-3, FR-AUTH-10, FR-GENDER-5, FR-AUTH-11, FR-AUTH-7): the student's account
// tab (StudentAccount): the profile row (avatar, name, address, «طالب · منذ …»), the shared
// settings, and sign-out behind its sheet. The rows whose screens land later are added with them
// (owner's decision, 2026-10-20): the notifications with their phase. Since B16 (T084) «الملف
// الشخصي» leads the first list to the profile editor, and the danger row «حذف الحساب» follows
// sign-out to the deletion, as the board draws them.
// R2 T210 (SRS DEC-134; FR-202 as amended; frame «حسابي»): rebuilt from its frame: the name and
// the address, then the shared groups: «الحساب» leads with «الملف الشخصي» and «إجازاتي» (no longer a
// tab; its route stays), then «إعدادات الحساب», which holds the sign-in methods, the birth date, the
// gender and the deletion; sign-out closes the groups. The frame drops the «طالب · منذ …» line.
import { View } from 'react-native';

import { AppHeader, Avatar, Card, ListRow, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { openPage } from '../../../../lib/navigate';
import { AccountLoading, AccountSettings, initialsOf } from '../../../shared/account';
import { TabScreen } from '../../../shared/screen';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { ACCOUNT_SETTINGS_ROUTE, CREDENTIALS_ROUTE, PROFILE_EDITOR_ROUTE } from '../navigation';

export function StudentAccount() {
  const t = useT();
  const me = useMe();
  const account = me.data;
  return (
    <TabScreen header={<AppHeader title={t('account.title')} />}>
      {account === undefined ? (
        <NotLoaded
          failed={me.isError}
          error={me.error}
          onRetry={() => void me.refetch()}
          loading={<AccountLoading />}
        />
      ) : (
        <>
          <OfflineNotice onRetry={() => void me.refetch()} />
          <Card variant="row">
            <Avatar
              initials={initialsOf(account.displayName)}
              size="lg"
              {...(account.photoUrl === undefined ? {} : { imageUri: account.photoUrl })}
            />
            <View style={{ flex: 1, minWidth: 0, gap: tokens.space['1'] }}>
              <Text variant="headline">{account.displayName}</Text>
              {account.email === null ? null : (
                // Its box hugs the address, so a left-to-right text still starts under the name.
                <View style={{ alignItems: 'flex-start' }}>
                  <Text variant="callout" tone="muted" ltr>
                    {account.email}
                  </Text>
                </View>
              )}
            </View>
          </Card>
          <AccountSettings
            me={account}
            settingsRoute={ACCOUNT_SETTINGS_ROUTE}
            accountRows={
              <>
                <ListRow
                  label={t('account.profile')}
                  value={t('account.profileValue')}
                  onPress={() => openPage(PROFILE_EDITOR_ROUTE)}
                />
                <ListRow
                  label={t('student.credentials.title')}
                  onPress={() => openPage(CREDENTIALS_ROUTE)}
                />
              </>
            }
          />
        </>
      )}
    </TabScreen>
  );
}
