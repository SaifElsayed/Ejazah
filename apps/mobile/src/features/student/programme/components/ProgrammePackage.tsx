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
// 006:T059 (FR-805, FR-807): each amount in the student's currency, in dollars where nothing is
// payable, with the amount before the discount where the server explains one. 006:T075: never in
// pounds; an amount not answered in the student's currency is not drawn.
// 002:T235 (st42; DC-A integration): booked again, the line that no assessment is needed, by the
// student's gender, in place of the fee.
import type { DiscoveryProgrammePackage, StudentPrice } from '@ijazah/contracts';
import { View } from 'react-native';

import { Card, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { formatPriceBefore, formatStudentPrice } from '../../../../lib/formatters';
import { usePackageName } from '../../../shared/packages';
import { useAgainLine } from '../../booking/again-line';
import { useFreeStatus } from '../../booking/api';
import { TrackTag } from '../../discovery/components/TrackTag';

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
  const shown = (price: StudentPrice) => formatStudentPrice(price, locale);
  const { lowest, highest } = item.sessionPriceRange ?? {};
  const [lowestBefore, highestBefore, feeBefore] = [lowest, highest, item.assessmentPrice].map(
    (price) => (price === undefined ? undefined : formatPriceBefore(price, locale)),
  );
  const again = item.bookAgainOpen === true;
  const againLine = useAgainLine();
  const gender = useMe().data?.gender ?? 'male';
  // Nothing is booked free from a country that cannot be paid from (006:T059, FR-805).
  const payable = item.assessmentPrice === undefined || 'price' in item.assessmentPrice;
  const free = useFreeStatus(item.track, !again && payable).data?.state === 'available';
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
        <TrackTag
          track={item.track}
          beside={packageName({ track: item.track, riwaya: item.ijazah?.riwaya })}
        />
      </View>
      {lowest === undefined || highest === undefined ? null : (
        <Text variant="body" weight="bold">
          {t('programme.student.profile.range', { lowest: shown(lowest), highest: shown(highest) })}
        </Text>
      )}
      {lowestBefore === undefined || highestBefore === undefined ? null : (
        <Text variant="caption" tone="muted">
          {t('pricing.before', {
            price: t('programme.student.profile.range', {
              lowest: lowestBefore,
              highest: highestBefore,
            }),
          })}
        </Text>
      )}
      {again ? (
        <Text variant="caption" tone="muted">
          {againLine(gender, item.carriedFee)}
        </Text>
      ) : (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: tokens.space['2'],
          }}
        >
          {item.assessmentPrice === undefined ? null : (
            <Text variant="caption" tone="muted">
              {t('programme.student.profile.fee', { fee: shown(item.assessmentPrice) })}
            </Text>
          )}
          {feeBefore === undefined ? null : (
            <Text variant="caption" tone="muted">
              {t('pricing.before', { price: feeBefore })}
            </Text>
          )}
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
