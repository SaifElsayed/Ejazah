// 005:T029 (the owner's item 8 of 2026-12-15; the frame «الإشعارات»): the bar over the rows while this
// phone's notifications are off: what will not arrive, and the way to the phone's settings.
import { View } from 'react-native';

import { Banner, Text, TextLink } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';

export function PhoneOffBar({ onOpenSettings }: { readonly onOpenSettings: () => void }) {
  const t = useT();
  return (
    <Banner icon={{ name: 'bell-off' }} tone="warning">
      <View style={{ gap: tokens.space['1'], alignItems: 'flex-start' }}>
        <Text variant="caption" weight="bold">
          {t('notifications.centre.phoneOff.title')}
        </Text>
        <Text variant="caption">{t('notifications.centre.phoneOff.text')}</Text>
        <TextLink label={t('notifications.centre.phoneOff.action')} onPress={onOpenSettings} />
      </View>
    </Banner>
  );
}
