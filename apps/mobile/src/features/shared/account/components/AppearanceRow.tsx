// T201 (SRS DEC-135; NFR-USE-3 as amended): «المظهر», the device's (the default), «فاتح» and «داكن»,
// kept on the phone and applied at once (design/theme.tsx).
// 002:T234 (frame st111, design note 27; E's te54): the row shows the current choice's icon with
// `chevron-down` and opens a menu of three icons under it (smartphone, sun, moon), each named for a
// screen reader; a choice applies at once and closes the menu. It replaces «اختيار المظهر»'s sheet.
import { useRef, useState } from 'react';
import { useWindowDimensions, View, type ViewInstance } from 'react-native';

import { Icon, ListRow, Menu, type MenuAnchor } from '../../../../design/primitives';
import type { IconName } from '../../../../design/icons';
import { type AppearanceChoice, chooseAppearance, useAppearance } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useDirection } from '../../../../lib/direction';

export const APPEARANCE_NAME: Readonly<Record<AppearanceChoice, MessageKey>> = {
  device: 'account.appearance.device',
  light: 'account.appearance.light',
  dark: 'account.appearance.dark',
};

/** Each choice's icon (`THM`, app.js). */
export const APPEARANCE_ICON: Readonly<Record<AppearanceChoice, IconName>> = {
  device: 'smartphone',
  light: 'sun',
  dark: 'moon',
};

const CHOICES = ['device', 'light', 'dark'] as const;

export function AppearanceRow() {
  const t = useT();
  const choice = useAppearance();
  const screen = useWindowDimensions();
  const { isRTL } = useDirection();
  const row = useRef<ViewInstance>(null);
  const [open, setOpen] = useState(false);
  // The menu opens under the row, at its end; measured on the press, as `DropRow` does.
  const [anchor, setAnchor] = useState<MenuAnchor>({
    top: 0,
    end: tokens.layout.gutter,
  });
  return (
    <View ref={row} collapsable={false}>
      <ListRow
        label={t('account.appearance.title')}
        trailing={
          <View
            accessibilityLabel={t(APPEARANCE_NAME[choice])}
            style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space['1'] }}
          >
            <Icon name={APPEARANCE_ICON[choice]} tone="muted" />
            <Icon name="chevron-down" size="sm" tone="muted" />
          </View>
        }
        onPress={() => {
          setOpen(true);
          row.current?.measureInWindow((x, y, width, height) => {
            setAnchor({ top: y + height, end: isRTL ? x : screen.width - x - width, over: y });
          });
        }}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        items={CHOICES.map((value) => ({
          label: t(APPEARANCE_NAME[value]),
          icon: APPEARANCE_ICON[value],
          checked: value === choice,
          onPress: () => chooseAppearance(value),
        }))}
      />
    </View>
  );
}
