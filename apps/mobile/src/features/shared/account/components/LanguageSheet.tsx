// T201 (SRS DEC-135; FR-AUTH-5, FR-LOC-3, FR-131 as amended): «اختيار اللغة», opened from «اللغة»
// in the settings: «لغة الجهاز» (the default, the language it opens in under it), «العربية» and
// «English», then the line saying what «لغة الجهاز» does. A choice closes the sheet.
import { View } from 'react-native';

import { Picker, Sheet, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type LanguageChoice, localeOf, useLanguageChoice, useT } from '../../../../i18n';

const LANGUAGE_NAME = { ar: 'account.languages.ar', en: 'account.languages.en' } as const;

export function LanguageSheet({
  open,
  onClose,
  onChoose,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onChoose: (choice: LanguageChoice) => void;
}) {
  const t = useT();
  const choice = useLanguageChoice();
  return (
    <Sheet open={open} onClose={onClose} title={t('account.language')}>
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
          onChange={(next) => {
            onClose();
            onChoose(next);
          }}
        />
        <Text variant="caption" tone="muted">
          {t('account.languageChoice.note')}
        </Text>
      </View>
    </Sheet>
  );
}

/** The name «اللغة» shows for a choice. */
export function useLanguageChoiceName(): string {
  const t = useT();
  const choice = useLanguageChoice();
  return t(choice === 'device' ? 'account.languageChoice.device' : LANGUAGE_NAME[choice]);
}
