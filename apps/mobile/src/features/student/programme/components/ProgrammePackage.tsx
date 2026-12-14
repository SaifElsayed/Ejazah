// 006:T019 (FR-701, FR-704; DEC-93): a programme package on the teacher's profile, beside today's
// packages (`ProfilePackage`): the subject with the track's badge, the per-session range (the lowest
// to the highest of its three prices) and the assessment's fee, the server's amounts drawn in
// pounds. Chosen and pressed as today's packages are. 006:T030 (B-FA; SRS DEC-116, FR-752): on either
// track, the badge its own and the fee the track's, as the server answers it; «مجاني» beside the fee
// while the student's free assessment on the track is available (FR-745; the conflict check's §2.8).
// 006:T030 (SRS DEC-116, FR-761; Q-p4 (a)): a package the student may book again with no assessment
// (`bookAgainOpen`) shows no assessment fee and reads no free allowance.
// 006:T050's R2 frame «حجز حلقة التقييم مجانًا» (`sfree`; the owner's «موافق» on the second review,
// 2026-12-13): the fee as «رسوم التقييم: {المبلغ}», and «مجانًا» beside it while the free assessment is
// open, in place of the badge.
// R3 integration, the owner's six subject-name lines (a) (003:T135, FR-358 as amended): the package
// is named «إجازة برواية …» on the ijazah track when it names an ijazah of the list, else by its track.
import type { DiscoveryProgrammePackage } from '@ijazah/contracts';
import { piasters } from '@ijazah/money';
import { View } from 'react-native';

import { Badge, Card, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { formatPounds } from '../../../../lib/formatters';
import { usePackageName } from '../../../shared/packages';
import { useFreeStatus } from '../../booking/api';
import { TRACK_LABEL } from '../../discovery/tracks';

export function ProgrammePackage({
  item,
  selected,
  onPress,
}: {
  readonly item: DiscoveryProgrammePackage;
  readonly selected: boolean;
  readonly onPress: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const packageName = usePackageName();
  const pounds = (amount: number) => formatPounds(piasters(amount), locale);
  const again = item.bookAgainOpen === true;
  const free = useFreeStatus(item.track, !again).data?.state === 'available';
  return (
    <Card variant={selected ? 'selected' : 'compact'} onPress={onPress}>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: tokens.space['2'],
        }}
      >
        <Text variant="body" weight="bold">
          {packageName({ track: item.track, riwaya: item.ijazah?.riwaya })}
        </Text>
        <Badge
          label={t(TRACK_LABEL[item.track])}
          tone={item.track === 'ijazah_track' ? 'accent' : 'neutral'}
        />
      </View>
      <Text variant="body" weight="bold">
        {t('programme.student.profile.range', {
          lowest: pounds(item.priceRange.lowest_piasters),
          highest: pounds(item.priceRange.highest_piasters),
        })}
      </Text>
      {again ? null : (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: tokens.space['2'],
          }}
        >
          <Text variant="caption" tone="muted">
            {t('programme.student.profile.fee', { fee: pounds(item.assessmentPrice_piasters) })}
          </Text>
          {free ? (
            <Text variant="caption" weight="bold" tone="success">
              {t('programme.student.profile.free')}
            </Text>
          ) : null}
        </View>
      )}
    </Card>
  );
}
