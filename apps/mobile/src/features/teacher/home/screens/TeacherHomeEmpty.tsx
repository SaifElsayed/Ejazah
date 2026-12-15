// T034 (FR-202), T051 (FR-391): the teacher's day with no session (`TeacherHomeEmpty`). T074: the
// route hands it the identity request's card, drawn first while the account is under one.
// 003:T132 (SRS DEC-111, Q-7 (a)): with the day read, the make-up times are read beside it, and
// while fewer than the minimum are kept the warning leads to the availability (`MakeupTimesWarning`);
// the shell drawn with no day (T034) reads nothing.
// 003:T139 (SRS DEC-134; FR-391; the notes items 17, 53, 55): under the greeting «{التاريخ} · لا حلقات
// اليوم» (`DayHeading`), «مطلوب منك» as the home draws it, the «حلقتك القادمة» card of the next session
// and «مواعيدك القادمة», the 3 after it, with no link; «مواعيدي المتاحة» is gone (the tab is below).
import type { MeOutput, TeacherTodayOutput, TeacherTodaySession } from '@ijazah/contracts';
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import { Card, EmptyState, List, Section, Text } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { usePartyName } from '../../../../lib/party';
import { TabScreen } from '../../../shared/screen';
import { MakeupTimesWarning } from '../../availability';
import { TEACHER_PRE_SESSION_ROUTE } from '../../sessions';
import { TRACK_LABEL } from '../api';
import { AgendaRow } from '../components/AgendaRow';
import { DayHeading } from '../components/DayHeading';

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
      <TabScreen header={null}>
        {notice}
        <EmptyState icon={{ name: 'calendar' }} title={t('teacher.today.empty.title')} />
      </TabScreen>
    );
  }
  const upcoming = day.upcoming ?? [];
  return (
    <TabScreen header={null}>
      {notice}
      <DayHeading day={day} teacher={teacher} bell={bell} />
      <MakeupTimesWarning />
      {required}
      {day.next === undefined ? null : <NextCard session={day.next} />}
      {upcoming.length === 0 ? null : (
        <Section title={t('teacher.today.upcoming')}>
          <List>
            {upcoming.map((session) => (
              <AgendaRow
                key={session.sessionId}
                session={session}
                viewerZone={day.timezone}
                showsDay
              />
            ))}
          </List>
        </Section>
      )}
    </TabScreen>
  );
}

/** «حلقتك القادمة»: the next session's day and time in its zone, the student and the track. */
function NextCard({ session }: { readonly session: TeacherTodaySession }) {
  const t = useT();
  const format = useFormatters();
  const partyName = usePartyName();
  return (
    <Card
      variant="hero"
      onPress={() =>
        router.push({ pathname: TEACHER_PRE_SESSION_ROUTE, params: { id: session.sessionId } })
      }
    >
      <Text variant="callout" tone="muted">
        {t('teacher.today.next')}
      </Text>
      <Text variant="hero-day">{format.weekdayDate(session.startsAt, session.timezone)}</Text>
      <Text variant="hero-time">{format.time(session.startsAt, session.timezone)}</Text>
      <Text variant="card-body">
        {t('teacher.today.heroLine', {
          student: partyName(session.student, 'student'),
          track: t(TRACK_LABEL[session.summary.track]),
        })}
      </Text>
    </Card>
  );
}
