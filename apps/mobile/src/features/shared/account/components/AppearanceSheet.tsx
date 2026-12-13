// T201 (SRS DEC-135; NFR-USE-3 as amended): «اختيار المظهر», opened from «المظهر» in the settings:
// the device's (the default), «فاتح» and «داكن», kept on the phone and applied at once
// (design/theme.tsx). A choice closes the sheet.
import { Picker, Sheet } from '../../../../design/primitives';
import { type AppearanceChoice, chooseAppearance, useAppearance } from '../../../../design/theme';
import { type MessageKey, useT } from '../../../../i18n';

export const APPEARANCE_NAME: Readonly<Record<AppearanceChoice, MessageKey>> = {
  device: 'account.appearance.device',
  light: 'account.appearance.light',
  dark: 'account.appearance.dark',
};

export function AppearanceSheet({
  open,
  onClose,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const t = useT();
  const choice = useAppearance();
  return (
    <Sheet open={open} onClose={onClose} title={t('account.appearance.title')}>
      <Picker<AppearanceChoice>
        options={(['device', 'light', 'dark'] as const).map((value) => ({
          value,
          label: t(APPEARANCE_NAME[value]),
        }))}
        value={choice}
        onChange={(next) => {
          onClose();
          chooseAppearance(next);
        }}
      />
    </Sheet>
  );
}
