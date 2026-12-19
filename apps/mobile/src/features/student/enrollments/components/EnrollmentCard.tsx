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
// 002:T237 (diff B #20, #21; frames «اشتراكاتي», «اشتراكاتي المنتهية»; app.js `enr2`, `prog`): the
// card as drawn: the package and its badge, the teacher titled (or «… · اكتمل {date}»), «الحلقة
// القادمة: {date · time}» on one line, then «تمت n من m» and «حتى {date}» over one bar, in place of the
// three counts. No badge for a running or a completed one (the frame's words say it): «متوقف مؤقتًا», an
// awaiting payment's order badge, and an ended tab's terminated or cancelled one keep theirs (FR-495).
// «احجز مجددًا مع الشيخ» under the card, outside it.
import type { StudentEnrollmentItem } from '@ijazah/contracts';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Badge, Button, Card, Progress, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { usePackageName } from '../../../shared/packages';
import { useFormatters } from '../../../../lib/formatters';
import { useTeacherName } from '../../../../lib/party';
import { PayReminder } from '../../programme';
import { ENROLLMENT_STATUS, PAUSED_ENROLLMENT } from '../status';
import { EndedByAdmin } from './EndedByAdmin';

/** The active tab's statuses: an enrollment runs until its last session. */
const isActive = (status: StudentEnrollmentItem['status']) =>
  status === 'pending_payment' || status === 'confirmed';

export const TRACK_LABEL: Readonly<Record<StudentEnrollmentItem['summary']['track'], MessageKey>> = {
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
  const teacherName = useTeacherName();
  const teacher = teacherName(item.teacher);
  const { next, last } = item;
  const active = isActive(item.status);
  const completedOn =
    item.status === 'completed' && last !== undefined
      ? t('student.enrollments.card.completedOn', {
          teacher,
          date: format.date(last.startsAt, zone),
        })
      : undefined;
  // 002:T237: the frame draws no status for a running or a completed one; the others still say theirs.
  const badge =
    item.paused || (item.status !== 'confirmed' && item.status !== 'completed') ? (
      <EnrollmentStatusBadge status={item.status} paused={item.paused} pending={pendingBadge} />
    ) : null;
  const card = (
    <Card onPress={onPress}>
      <View style={{ gap: tokens.space['1'] }}>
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
          <Text variant="callout" tone="muted">
            {completedOn ?? teacher}
          </Text>
          {badge}
        </View>
      </View>
      <EndedByAdmin endedByAdmin={item.endedByAdmin} />
      <PayReminder programme={item.programme} zone={zone} />
      {next === undefined || !active ? null : (
        <Text variant="callout">
          {t('student.enrollments.card.nextLine', {
            when: t('common.format.dateTime', {
              date: format.date(next.startsAt, zone),
              time: format.time(next.startsAt, zone),
            }),
          })}
        </Text>
      )}
      <View style={{ gap: tokens.space['2'] }}>
        <View
          style={{ flexDirection: 'row', justifyContent: 'space-between', gap: tokens.space['2'] }}
        >
          <Text variant="caption" tone="muted">
            {t('student.enrollments.card.done', {
              done: item.completed,
              total: item.summary.sessionCount,
            })}
          </Text>
          {last === undefined || !active ? null : (
            <Text variant="caption" tone="muted">
              {t('student.enrollments.card.until', { date: format.date(last.startsAt, zone) })}
            </Text>
          )}
        </View>
        <Progress done={item.completed} total={item.summary.sessionCount} segments={false} />
      </View>
    </Card>
  );
  if (onBookAgain === undefined) return card;
  return (
    <View style={{ gap: tokens.space['2'] }}>
      {card}
      <BookAgain onPress={onBookAgain} />
    </View>
  );
}
