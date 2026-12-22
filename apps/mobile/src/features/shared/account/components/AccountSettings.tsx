// T052 (FR-AUTH-5, FR-LOC-3, FR-AUTH-10, FR-GENDER-5, FR-AUTH-11): the settings both account tabs
// draw alike (StudentAccount and TeacherAccount, lists 1 and 2): the language and the appearance
// (T201); the zone as its city, «من الجهاز» while it is the device's own; the sign-in method; the
// gender, read only; the Terms. Also the loading shapes of a tab that reads `account.me` (T138:
// its failed and offline states are the shared ones, `features/shared/states`).
// T084: a role may lead the first list with its own row (the student's «الملف الشخصي»).
// R3 T185: the privacy policy's row, right after the Terms'.
// T201 (SRS DEC-135; FR-AUTH-5, FR-LOC-3, NFR-USE-3; FR-131 as amended): «اللغة» names the choice
// and opens «اختيار اللغة»; «المظهر» names its own and opens «اختيار المظهر», both sheets.
// 003:T136 (the notes item 36): the zone's line is its city alone, «من الجهاز» removed.
// R2 T210 (SRS DEC-134; FR-202 as amended; frame «حسابي»): the settings take the frame's groups:
// «الحساب» (the role's rows, then «إعدادات الحساب», where the sign-in methods, the birth date, the
// gender and the deletion went), «التطبيق» (the language, the appearance, the zone), «المساعدة»
// («تواصل مع الدعم», a mail to the support address, the Terms and the privacy policy), then
// «تسجيل الخروج» behind its sheet.
// 002:T234 (frames st110, st111, design notes 26, 27; E's te54): «اللغة» pushes its own page
// (`LanguagePage`), and «المظهر» shows the choice's icon with `chevron-down` and opens a menu of
// three icons (`AppearanceRow`); the two sheets are gone.
import type { MeOutput } from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import { router } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';

import { Banner, Icon, List, ListRow, Skeleton } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useLocale, useT } from '../../../../i18n';
import { TestModeMark } from '../../test-mode';
import { useWriteToSupport } from '../support';
import { AppearanceRow } from './AppearanceRow';
import { ChatTextSizeRow } from './ChatTextSizeRow';
import { LANGUAGE_ROUTE, useLanguageChoiceName } from './LanguagePage';
import { SignOutSheet } from './SignOutSheet';

/** Each sign-in method's name (FR-123). */
export const PROVIDER: Readonly<Record<MeOutput['signInMethod'], MessageKey>> = {
  google: 'account.providers.google',
  apple: 'account.providers.apple',
  email: 'account.providers.email',
};

export function AccountSettings({
  me,
  accountRows,
  settingsRoute,
}: {
  readonly me: MeOutput;
  /** The rows the role draws first under «الحساب». */
  readonly accountRows?: ReactNode;
  /** The role's route to «إعدادات الحساب». */
  readonly settingsRoute?: string;
}) {
  const t = useT();
  const locale = useLocale();
  const support = useWriteToSupport();
  const city = cityOf(me.timezone, locale) ?? me.timezone;
  const chevron = <Icon name="chevron-right" size="sm" tone="subtle" />;
  const languageName = useLanguageChoiceName();
  const [signingOut, setSigningOut] = useState(false);
  return (
    <>
      {accountRows === undefined && settingsRoute === undefined ? null : (
        <List header={t('account.groups.account')}>
          {accountRows}
          {settingsRoute === undefined ? null : (
            <ListRow
              label={t('account.settings.title')}
              trailing={chevron}
              onPress={() => router.push(settingsRoute)}
            />
          )}
        </List>
      )}
      <List header={t('account.groups.app')}>
        <ListRow
          label={t('account.language')}
          value={languageName}
          trailing={chevron}
          onPress={() => router.push(LANGUAGE_ROUTE)}
        />
        <AppearanceRow />
        <ChatTextSizeRow />
        <ListRow
          label={t('account.timeZone')}
          // 003:T136 (36; frame «حسابي»): the city alone, never «من الجهاز».
          value={city}
          trailing={chevron}
          onPress={() => router.push('/time-zone')}
        />
      </List>
      <List header={t('account.groups.help')}>
        <ListRow
          label={t('account.restricted.contactSupport')}
          trailing={chevron}
          onPress={support.write}
        />
        <ListRow
          label={t('account.terms')}
          trailing={chevron}
          onPress={() => router.push('/terms')}
        />
        <ListRow
          label={t('account.privacy')}
          trailing={chevron}
          onPress={() => router.push('/privacy')}
        />
      </List>
      {support.failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(support.failure.key, support.failure.values)}
        </Banner>
      )}
      <List>
        <ListRow
          label={t('account.signOut')}
          leading={<Icon name="log-out" tone="muted" />}
          onPress={() => setSigningOut(true)}
        />
      </List>
      <TestModeMark />
      <SignOutSheet
        open={signingOut}
        method={me.signInMethod}
        onClose={() => setSigningOut(false)}
      />
    </>
  );
}

/** The tab while `account.me` is read: the shapes of the rows to come. */
export function AccountLoading() {
  return (
    <View style={{ gap: tokens.space['3'] }}>
      <Skeleton shape="avatar" />
      <Skeleton shape="title" width="1/2" />
      <Skeleton shape="block" />
      <Skeleton shape="block" />
    </View>
  );
}

/** The letter an avatar draws for another person: the first of the name, as the design's. */
export function initialOf(name: string): string {
  return [...name.trim()][0] ?? '';
}

const ARABIC_LETTER = /\p{Script=Arabic}/u;

/**
 * The initials a person's own avatar draws: the first letter of the name's first two words. Arabic
 * ones stand apart (T258: side by side they join into one shape, «عخ»).
 */
export function initialsOf(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 'AB'.length)
    .map((word) => [...word][0] ?? '');
  return letters.join(letters.some((letter) => ARABIC_LETTER.test(letter)) ? ' ' : '');
}
