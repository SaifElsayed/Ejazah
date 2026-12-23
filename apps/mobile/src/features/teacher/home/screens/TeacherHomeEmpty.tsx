// T034 (FR-202), T051 (FR-391): the teacher's day with no session (`TeacherHomeEmpty`). T074: the
// route hands it the identity request's card, drawn first while the account is under one.
// 003:T132 (SRS DEC-111, Q-7 (a)): with the day read, the make-up times are read beside it, and
// while fewer than the minimum are kept the warning leads to the availability (`MakeupTimesWarning`);
// the shell drawn with no day (T034) reads nothing.
// 003:T139 (SRS DEC-134; FR-391; the notes items 17, 53, 55): under the greeting «{التاريخ} · لا حلقات
// اليوم» (`DayHeading`), «مطلوب منك» as the home draws it, the «حلقتك القادمة» card of the next session
// and «مواعيدك القادمة», the 3 after it, with no link; «مواعيدي المتاحة» is gone (the tab is below).
// 002:T243 (diff D #16; frame te19): the next session as the home's hero, with its day, and the 3 after it
// as stacked cards with a date tile.
import type { MeOutput, TeacherTodayOutput } from '@ijazah/contracts';
import type { ReactNode } from 'react';

import { EmptyState, Section } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { TabScreen } from '../../../shared/screen';
import { MakeupTimesWarning } from '../../availability';
import { DayHeading } from '../components/DayHeading';
import { UpcomingSessions } from '../components/SessionCards';
import { SessionHero } from '../components/SessionHero';

export function TeacherHomeEmpty({
  notice,
  day,
  teacher,
  required,
  bell,
}: {
  readonly notice?: ReactNode;
  /** The day read by `teacher.today`, whose date, next session and next 3 it draws. */
  readonly day?: TeacherTodayOutput;
  readonly teacher?: { readonly name: string; readonly gender: MeOutput['gender'] } | undefined;
  /** «مطلوب منك», drawn under the greeting. */
  readonly required?: ReactNode;
  /** 005:T029: the bell, drawn on the greeting's line. */
  readonly bell?: ReactNode;
}) {
  const t = useT();
  if (day === undefined) {
    return (
      <TabScreen pull header={null}>
        {notice}
        <EmptyState icon={{ name: 'calendar' }} title={t('teacher.today.empty.title')} />
      </TabScreen>
    );
  }
  const upcoming = day.upcoming ?? [];
  return (
    <TabScreen pull header={null}>
      {notice}
      <DayHeading day={day} teacher={teacher} bell={bell} />
      <MakeupTimesWarning />
      {required}
      {day.next === undefined ? null : <SessionHero session={day.next} zone={day.timezone} />}
      {upcoming.length === 0 ? null : (
        <Section title={t('teacher.today.upcoming')}>
          <UpcomingSessions sessions={upcoming} viewerZone={day.timezone} />
        </Section>
      )}
    </TabScreen>
  );
}
