// T030 (FR-336, FR-337, ADR 0018 D1/D2): one active package on the teacher's profile (screens.md
// §4): the subject and count with the track's badge, the session length, then the total and the
// price per session, both computed by the server in `packages/money` and drawn here in pounds. T200:
// no remedy line here; it is said once, at checkout. T044: the package the student chose is drawn
// selected, and a press chooses it (screens.md §4). 003:T135 (FR-358 as amended): named by its track,
// «إجازة برواية …» on the ijazah track, never by its subject.
// 006:T019 (FR-704): a programme package is drawn as the programme's card (`ProgrammePackage`).
import type { DiscoveryTeacherPackage } from '@ijazah/contracts';
import { piasters } from '@ijazah/money';
import { View } from 'react-native';

import { Badge, Card, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { formatPounds } from '../../../../lib/formatters';
import { ProgrammePackage } from '../../programme';
import { usePackageName } from '../../../shared/packages';
import { TRACK_LABEL } from '../tracks';

export function ProfilePackage({
  item,
  selected,
  onPress,
}: {
  readonly item: DiscoveryTeacherPackage;
  readonly selected: boolean;
  readonly onPress: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const nameOf = usePackageName();
  if (item.isProgramme === true) {
    return <ProgrammePackage item={item} selected={selected} onPress={onPress} />;
  }
  return (
    <Card variant={selected ? 'selected' : 'compact'} onPress={onPress}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: tokens.space['3'],
        }}
      >
        <View style={{ flex: 1, minWidth: 0, gap: tokens.space['1'] }}>
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: tokens.space['2'],
            }}
          >
            <Text variant="body" weight="bold">
              {t('common.format.packageShort', {
                subject: nameOf({ track: item.track, riwaya: item.ijazah?.riwaya }),
                count: item.sessionCount,
              })}
            </Text>
            <Badge
              label={t(TRACK_LABEL[item.track])}
              tone={item.track === 'ijazah_track' ? 'accent' : 'neutral'}
            />
          </View>
          <Text variant="caption" tone="muted">
            {t('student.teacherProfile.minutesPerSession', {
              minutes: item.sessionDurationMinutes,
            })}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: tokens.space['1'] }}>
          <Text variant="body" weight="bold">
            {formatPounds(piasters(item.price_piasters), locale)}
          </Text>
          <Text variant="caption" tone="muted">
            {t('student.teacherProfile.pricePerSession', {
              price: formatPounds(piasters(item.perSession_piasters), locale),
            })}
          </Text>
        </View>
      </View>
    </Card>
  );
}
