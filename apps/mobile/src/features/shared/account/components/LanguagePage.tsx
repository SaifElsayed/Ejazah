// T201 (SRS DEC-135; FR-AUTH-5, FR-LOC-3, FR-131 as amended): the language choice: «لغة الجهاز» (the
// default, the language it opens in under it), «العربية» and «English», then the line saying what
// «لغة الجهاز» does.
// 002:T234 (frame st110, design note 26 «اللغة صفحة لوحدها»; E's te54): a page of its own, pushed from
// «اللغة» in the settings (the `language` route), in place of the sheet: the nav header «اللغة», the
// same rows with the chosen one checked, and the note. A choice applies at once; the page stays.
import { router } from 'expo-router';
import { View } from 'react-native';

import { NavHeader, Picker, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type LanguageChoice, localeOf, useLanguageChoice, useT } from '../../../../i18n';
import { StackScreen } from '../../screen';
import { useAccountActions } from '../hooks';

const LANGUAGE_NAME = { ar: 'account.languages.ar', en: 'account.languages.en' } as const;

/** The route «اللغة» pushes. */
export const LANGUAGE_ROUTE = '/language';

export function LanguagePage() {
  const t = useT();
  const choice = useLanguageChoice();
  const actions = useAccountActions();
  return (
    <StackScreen
      header={
        <NavHeader title={t('account.language')} back={{ kind: 'back', onPress: router.back }} />
      }
    >
      <View style={{ gap: tokens.space['2'] }}>
        <Picker<LanguageChoice>
          options={[
            {
              value: 'device',
              label: t('account.languageChoice.device'),
              hint: t(LANGUAGE_NAME[localeOf('device')]),
            },
            { value: 'ar', label: t(LANGUAGE_NAME.ar) },
            { value: 'en', label: t(LANGUAGE_NAME.en) },
          ]}
          value={choice}
          onChange={(next) => void actions.setLanguage(next).catch(() => undefined)}
        />
        <Text variant="caption" tone="muted">
          {t('account.languageChoice.note')}
        </Text>
      </View>
    </StackScreen>
  );
}

/** The name «اللغة» shows for a choice. */
export function useLanguageChoiceName(): string {
  const t = useT();
  const choice = useLanguageChoice();
  return t(choice === 'device' ? 'account.languageChoice.device' : LANGUAGE_NAME[choice]);
}
