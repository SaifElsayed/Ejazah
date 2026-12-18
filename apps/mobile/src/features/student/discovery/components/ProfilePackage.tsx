// T030 (FR-336, FR-337, ADR 0018 D1/D2): one active package on the teacher's profile (screens.md
// §4): the subject and count with the track's badge, the session length, then the total and the
// price per session, both computed by the server in `packages/money`. T200:
// no remedy line here; it is said once, at checkout. T044: the package the student chose is drawn
// selected, and a press chooses it (screens.md §4). 003:T135 (FR-358 as amended): named by its track,
// «إجازة برواية …» on the ijazah track, never by its subject.
// 006:T019 (FR-704): a programme package is drawn as the programme's card (`ProgrammePackage`).
// 006:T075 (T067's app side; the owner's decision of 2026-12-16): a package of the shape before is
// priced in pounds alone; its price and a session's are drawn only as served in the student's own
// currency (`price`, `perSession`, answered to a student who reads pounds), else not at all: a student
// outside Egypt reads no pounds.
import type { DiscoveryTeacherPackage } from '@ijazah/contracts';
import { View } from 'react-native';

import { Badge, Card, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { formatStudentPrice } from '../../../../lib/formatters';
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
        {item.price === undefined ? null : (
          <View style={{ alignItems: 'flex-end', gap: tokens.space['1'] }}>
            <Text variant="body" weight="bold">
              {formatStudentPrice(item.price, locale)}
            </Text>
            {item.perSession === undefined ? null : (
              <Text variant="caption" tone="muted">
                {t('student.teacherProfile.pricePerSession', {
                  price: formatStudentPrice(item.perSession, locale),
                })}
              </Text>
            )}
          </View>
        )}
      </View>
    </Card>
  );
}
