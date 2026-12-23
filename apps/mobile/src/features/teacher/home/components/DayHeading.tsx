// T051 (FR-391, FR-393), 003:T139 (the owner's answers of 2026-12-13 to R0's second conflict check,
// R13): the top of «اليوم», scrolling with the page. «السلام عليكم يا شيخ {الاسم الأول}» (T272), for a
// woman teacher «يا معلمة», over the date only, in the teacher's zone now, the one the server took the day in; on a
// day with no session «{التاريخ} · لا حلقات اليوم». The bell it is handed is at the line's
// end (005:T029). Before the account is read, the date line alone.
import type { MeOutput, TeacherTodayOutput } from '@ijazah/contracts';
import type { ReactNode } from 'react';

import { PageIntro, Text } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { firstNameOf, untitledName } from '../../../../lib/party';
import { HomeTop } from '../../../shared/notifications';

export function DayHeading({
  day,
  teacher,
  bell,
}: {
  readonly day: TeacherTodayOutput;
  readonly teacher?: { readonly name: string; readonly gender: MeOutput['gender'] } | undefined;
  readonly bell?: ReactNode;
}) {
  const t = useT();
  const format = useFormatters();
  const date = format.calendarWeekdayDate(day.localDate);
  const line = day.sessions.length === 0 ? t('teacher.today.dateEmpty', { date }) : date;
  return (
    <HomeTop bell={bell}>
      {teacher === undefined ? (
        <Text variant="title-3">{line}</Text>
      ) : (
        <PageIntro
          title={t('teacher.today.greeting', {
            gender: teacher.gender,
            name: firstNameOf(untitledName(teacher.name, teacher.gender)),
          })}
          lede={line}
          small
        />
      )}
    </HomeTop>
  );
}
