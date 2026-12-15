// T050 (FR-390, FR-393; screens.md §6 `Enrollments`, `EnrollmentsEnded`): one enrollment as the
// tabs and the home draw it: the package line with its track, the teacher (with the day it
// completed on the ended tab), the status, the next session (the first while the enrollment has
// not started) in the student's zone and the teacher's, the upcoming, completed and remaining
// sessions the server counted (FR-392), and the day it runs until. No price and no photo: the
// summary carries neither (T049). 004:T083 (FR-514): one an administrator ended says so under the
// teacher, followed by its reason (`EndedByAdmin`). 006:T019 (FR-708, SRS DEC-114): a programme's
// offer awaiting payment says «ادفع قبل {date} {time}» from the server's `payReminderFrom` on.
// 006:T052 (SRS DEC-146; FR-803): with `onBookAgain`, «احجز مجددًا مع الشيخ» under the details, its
// own button in the pressable card, as the home's hero has.
import type { StudentEnrollmentItem } from '@ijazah/contracts';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Badge, Button, Card, Stats, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { usePackageName } from '../../../shared/packages';
import { useFormatters } from '../../../../lib/formatters';
import { usePartyName } from '../../../../lib/party';
import { PayReminder } from '../../programme';
import { ENROLLMENT_STATUS, PAUSED_ENROLLMENT } from '../status';
import { EndedByAdmin } from './EndedByAdmin';
import { SessionWhen } from './SessionWhen';

/** The active tab's statuses: an enrollment runs until its last session. */
const isActive = (status: StudentEnrollmentItem['status']) =>
  status === 'pending_payment' || status === 'confirmed';

const TRACK_LABEL: Readonly<Record<StudentEnrollmentItem['summary']['track'], MessageKey>> = {
  recitation: 'common.track.recitation',
  ijazah_track: 'common.track.ijazahTrack',
};

/** The package line and its track badge. */
export function PackageLine({ summary }: { readonly summary: StudentEnrollmentItem['summary'] }) {
  const t = useT();
  const nameOf = usePackageName();
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: tokens.space['2'],
      }}
    >
      <Text variant="headline">
        {t('common.format.packageFull', {
          subject: nameOf(summary),
          count: summary.sessionCount,
          minutes: summary.sessionDurationMinutes,
        })}
      </Text>
      <Badge
        label={t(TRACK_LABEL[summary.track])}
        tone={summary.track === 'ijazah_track' ? 'accent' : 'neutral'}
      />
    </View>
  );
}

/**
 * The enrollment's status badge; one awaiting payment draws `pending`, its order's badge
 * (`PendingOrderBadge`), or nothing.
 */
export function EnrollmentStatusBadge({
  status,
  paused,
  pending = null,
}: {
  readonly status: StudentEnrollmentItem['status'];
  /** 004:T074 (FR-506): «متوقف مؤقتًا» in place of the status's word. */
  readonly paused: boolean;
  readonly pending?: ReactNode;
}) {
  const t = useT();
  if (paused) return <Badge label={t(PAUSED_ENROLLMENT.label)} tone={PAUSED_ENROLLMENT.tone} />;
  if (status === 'pending_payment') return pending;
  const badge = ENROLLMENT_STATUS[status];
  return <Badge label={t(badge.label)} tone={badge.tone} />;
}

/** Upcoming, completed and remaining sessions, as the server counted them (FR-390, FR-392). */
export function SessionCounts({ item }: { readonly item: StudentEnrollmentItem }) {
  const t = useT();
  const format = useFormatters();
  return (
    <Stats
      items={[
        { value: format.number(item.completed), label: t('student.enrollments.stat.completed') },
        { value: format.number(item.upcoming), label: t('student.enrollments.stat.upcoming') },
        { value: format.number(item.remaining), label: t('student.enrollments.stat.remaining') },
      ]}
    />
  );
}

/** «احجز مجددًا مع الشيخ», or «المعلمة» to a student of hers, by the student's own gender (FR-803). */
function BookAgain({ onPress }: { readonly onPress: () => void }) {
  const t = useT();
  const gender = useMe().data?.gender ?? 'male';
  return (
    <Button
      label={t('student.enrollments.card.bookAgain', { gender })}
      variant="secondary"
      size="md"
      layout="block"
      icon={{ name: 'refresh-cw', size: 'sm' }}
      onPress={onPress}
    />
  );
}

export function EnrollmentCard({
  item,
  zone,
  onPress,
  onBookAgain,
  pendingBadge,
}: {
  readonly item: StudentEnrollmentItem;
  /** The student's own zone. */
  readonly zone: string;
  readonly onPress: () => void;
  /** 006:T052: opens the teacher's page; given only where the server says booking again is open. */
  readonly onBookAgain?: (() => void) | undefined;
  /** The badge of an enrollment awaiting payment (`PendingOrderBadge`). */
  readonly pendingBadge?: ReactNode;
}) {
  const t = useT();
  const format = useFormatters();
  const partyName = usePartyName();
  const teacher = partyName(item.teacher, 'teacher');
  const { next, last } = item;
  const completedOn =
    item.status === 'completed' && last !== undefined
      ? t('student.enrollments.card.completedOn', {
          teacher,
          date: format.date(last.startsAt, zone),
        })
      : undefined;
  return (
    <Card onPress={onPress}>
      <PackageLine summary={item.summary} />
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: tokens.space['2'],
        }}
      >
        <Text tone="muted">{completedOn ?? teacher}</Text>
        <EnrollmentStatusBadge status={item.status} paused={item.paused} pending={pendingBadge} />
      </View>
      <EndedByAdmin endedByAdmin={item.endedByAdmin} />
      <PayReminder programme={item.programme} zone={zone} />
      {next === undefined ? null : (
        <View style={{ gap: tokens.space['1'] }}>
          <Text variant="callout" weight="medium">
            {t(
              next.sequenceNumber === 1
                ? 'student.enrollments.card.firstSession'
                : 'student.enrollments.card.nextSession',
            )}
          </Text>
          <SessionWhen session={next} zone={zone} />
        </View>
      )}
      <SessionCounts item={item} />
      {last === undefined || !isActive(item.status) ? null : (
        <Text variant="caption" tone="muted">
          {t('student.enrollments.card.until', { date: format.date(last.startsAt, zone) })}
        </Text>
      )}
      {onBookAgain === undefined ? null : <BookAgain onPress={onBookAgain} />}
    </Card>
  );
}
