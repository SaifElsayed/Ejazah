// 003:T132 (SRS DEC-111, FR-PROFILE-4 as amended; B-MK's conflict check §2.5, Q-7 (a)): the warning
// home's empty day draws while the teacher keeps fewer make-up times than the minimum, leading to
// the availability, whose section adds them. A tappable warning is a warning card, as the payout's
// is (`UnpublishedBanner`, R-MOBILE-6). Nothing while the times are read, after a failed read, or
// once the minimum is kept.
import { router } from 'expo-router';
import { View } from 'react-native';

import { Card, Icon, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMakeupTimes } from '../api';
import { makeupTimesMissing } from '../makeup-times';

/** The availability tab, where the make-up times are added. */
export const AVAILABILITY_ROUTE = '/(teacher)/(tabs)/availability';

export function MakeupTimesWarning() {
  const t = useT();
  const kept = useMakeupTimes();
  const missing = kept.data === undefined ? 0 : makeupTimesMissing(kept.data);
  if (missing === 0) return null;
  return (
    <Card variant="warning" onPress={() => router.navigate(AVAILABILITY_ROUTE)}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: tokens.space['3'] }}>
        <Icon name="triangle-alert" size="sm" tone="warning" />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="caption">{t('teacher.makeupTimes.homeWarning', { count: missing })}</Text>
        </View>
      </View>
    </Card>
  );
}
