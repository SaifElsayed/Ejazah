// 002:T233 (diff A G10; frame st30 «الرئيسية والاشتراك بانتظار العرض», `.hwo`): the programme waiting
// on the teacher's offer, as `enrollments.home` answers it (`awaitingOffer`): the warning hourglass
// tile, «بانتظار عرض {teacher}» (titled, T235), the instant the offer is due by in the student's zone,
// and «تفاصيل الاشتراك», which opens the enrollment. Deep review 3 (L10-5): one sentence, true whether
// the assessment was held, missed or none. 006:T079 (SRS DEC-183): the offer's time is open, so it says
// the instant only where the administration sets a limit, none once a kept home's limit passed; past the
// due instant, that the offer has not arrived and where it is reported; then the student's own report.
import type { EnrollmentsHomeOutput, Gender } from '@ijazah/contracts';
import { secondsUntil } from '@ijazah/time/calendar';

import { Button, Card, IconTile, Text } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { openPage } from '../../../../lib/navigate';
import { useTeacherName } from '../../../../lib/party';
import { ENROLLMENT_ROUTE } from '../../enrollments/api';

export function AwaitingOffer({
  awaiting,
  gender,
  zone,
}: {
  readonly awaiting: NonNullable<EnrollmentsHomeOutput['awaitingOffer']>;
  /** The student's own gender, which their teachers share. */
  readonly gender: Gender;
  /** The student's own zone. */
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  const teacherName = useTeacherName();
  const { offerDueAt, offerClosesAt: closesAt, reportedAt } = awaiting;
  const passed = (instant: string) => secondsUntil(instant, new Date()) === 0;
  /** The card's sentence; null once the limit passed. */
  const line = (): string | null => {
    if (closesAt !== undefined && passed(closesAt)) return null;
    if (reportedAt !== undefined) return t('programme.student.awaiting.reported', { gender });
    if (passed(offerDueAt)) return t('student.home.awaitingOffer.notYet', { gender });
    return closesAt === undefined
      ? t('student.home.awaitingOffer.open', { gender })
      : t('student.home.awaitingOffer.text', {
          gender,
          when: t('common.format.dateTime', {
            date: format.weekdayDate(closesAt, zone),
            time: format.time(closesAt, zone),
          }),
        });
  };
  const text = line();
  return (
    <Card>
      <IconTile icon={{ name: 'hourglass', size: 'sm' }} tone="warning" size="sm" />
      <Text variant="title-3">
        {t('student.home.awaitingOffer.title', { teacher: teacherName(awaiting.teacher) })}
      </Text>
      {text === null ? null : <Text tone="muted">{text}</Text>}
      <Button
        label={t('student.home.awaitingOffer.details')}
        variant="secondary"
        layout="block"
        onPress={() =>
          openPage({ pathname: ENROLLMENT_ROUTE, params: { id: awaiting.enrollmentId } })
        }
      />
    </Card>
  );
}
