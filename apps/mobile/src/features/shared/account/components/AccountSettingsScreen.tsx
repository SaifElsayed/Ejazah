// R2 T210 (SRS DEC-134; FR-202 as amended; frame «إعدادات الحساب»; the design notes' item 28): the
// page both account tabs open from «إعدادات الحساب». «طريقة الدخول» is one row for each way the
// account signs in (the owner's Q1 (أ): `signInMethods`, or `signInMethod` from an older server);
// the date of birth and the gender, moved from the profile, are read only, with the note that
// support changes them (FR-GENDER-5); «حذف الحساب» stands apart, away from sign-out, and opens the
// role's deletion, whose re-check still reads `signInMethod`. 006:T064: «بلد التجربة» stands between
// them, in the test payment mode alone.
import { View } from 'react-native';

import { Icon, List, ListRow, NavHeader, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { StackScreen } from '../../screen';
import { NotLoaded } from '../../states';
import { signInMethodsOf } from '../sign-in-methods';
import { AccountLoading, PROVIDER } from './AccountSettings';
import { TrialCountry } from './TrialCountry';

export function AccountSettingsScreen({
  onLeave,
  onDelete,
}: {
  /** Back to the role's account tab. */
  readonly onLeave: () => void;
  /** The role's deletion. */
  readonly onDelete: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const me = useMe();
  const account = me.data;
  return (
    <StackScreen
      header={
        <NavHeader title={t('account.settings.title')} back={{ kind: 'back', onPress: onLeave }} />
      }
    >
      {account === undefined ? (
        <NotLoaded
          failed={me.isError}
          error={me.error}
          onRetry={() => void me.refetch()}
          loading={<AccountLoading />}
        />
      ) : (
        <>
          <View style={{ gap: tokens.space['2'] }}>
            <List>
              {signInMethodsOf(account).map((method) => (
                <ListRow
                  key={method}
                  label={t('account.signInMethod')}
                  value={t(PROVIDER[method])}
                />
              ))}
              <ListRow
                label={t('account.settings.birthDate')}
                value={format.calendarDate(account.dateOfBirth)}
              />
              <ListRow
                label={t('account.gender')}
                value={t(
                  account.gender === 'female' ? 'account.genders.female' : 'account.genders.male',
                )}
              />
            </List>
            <Text variant="caption" tone="muted">
              {t('account.settings.lockedNote')}
            </Text>
          </View>
          <TrialCountry />
          <List>
            <ListRow
              label={t('account.deleteAccount')}
              tone="danger"
              leading={<Icon name="trash" tone="danger" />}
              onPress={onDelete}
            />
          </List>
        </>
      )}
    </StackScreen>
  );
}
