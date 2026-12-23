// 003:T137 (FR-390 as amended; the notes items 53, 56): «مواعيدك القادمة», the next sessions after the
// hero as the server answers them (at most `UPCOMING_ON_HOME`), the nearest first, each with its time
// in the student's zone and the teacher's (FR-494), opening its enrollment; no «عرض الكل», hidden when
// none.
// R3 integration, the owner's six subject-name lines (a) (003:T135, FR-358 as amended): the package
// is named «إجازة برواية …» on the ijazah track when it names an ijazah of the list, else by its track.
// 002:T233 (diff A G8, G10; frames st24, st30, `upC`): T231's stacked cards, each with a date tile (the
// day over the month in the student's zone), «{weekday} · {time}», then «{package} · {teacher}» (the
// teacher titled, T235); the teacher's time on a line under it only when it differs (FR-393 as
// amended, the one rule of `zonesShown`). With an offer awaited and nothing ahead, the section stays
// with its empty state («لا حلقات قادمة الآن»).
// 002:T273 (the owner's choice أ of 2026-12-23): one session alone is a white card, not a pile's top.
import type { StudentHomeSession } from '@ijazah/contracts';
import { localDateIn } from '@ijazah/time';
import { cityOf } from '@ijazah/time/cities';

import { EmptyState, Section, StackedCards } from '../../../../design/primitives';
import { useLocale, useT } from '../../../../i18n';
import { UPCOMING_ON_HOME } from '../../../../lib/display-counts';
import { useFormatters, weekdayIn } from '../../../../lib/formatters';
import { openPage } from '../../../../lib/navigate';
import { useTeacherName } from '../../../../lib/party';
import { usePackageName } from '../../../shared/packages';
import { ENROLLMENT_ROUTE } from '../../enrollments/api';
import { zonesOf } from '../../enrollments/components/SessionWhen';

/** `YYYY-MM-DD`'s month and day, as numbers. */
const MONTH = { from: 5, to: 7 } as const;
const DAY_FROM = 8;

export function HomeUpcoming({
  sessions,
  zone,
  emptyShown = false,
}: {
  readonly sessions: readonly StudentHomeSession[];
  /** The student's own zone. */
  readonly zone: string;
  /** 002:T233 (st30): with none, the section and its empty state, not nothing. */
  readonly emptyShown?: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const teacherName = useTeacherName();
  const packageName = usePackageName();
  if (sessions.length === 0) {
    if (!emptyShown) return null;
    return (
      <Section title={t('student.home.upcoming.title')}>
        <EmptyState
          icon={{ name: 'calendar' }}
          title={t('student.home.upcoming.emptyTitle')}
          text={t('student.home.upcoming.emptyText')}
        />
      </Section>
    );
  }
  return (
    <Section title={t('student.home.upcoming.title')}>
      <StackedCards
        whiteAlone
        cards={sessions.slice(0, UPCOMING_ON_HOME).map((session) => {
          const day = localDateIn(new Date(session.startsAt), zone);
          const lines = [
            t('student.home.required.package', {
              track: packageName(session.summary),
              teacher: teacherName(session.teacher),
            }),
            ...zonesOf(session, zone)
              .filter((one) => one !== zone)
              .map((other) =>
                t('student.home.upcoming.otherZone', {
                  time: format.time(session.startsAt, other),
                  city: cityOf(other, locale) ?? other,
                }),
              ),
          ];
          return {
            key: session.sessionId,
            tile: {
              top: format.number(Number(day.slice(DAY_FROM))),
              bottom: format.month(Number(day.slice(MONTH.from, MONTH.to))),
            },
            title: t('common.format.dateTime', {
              date: format.weekday(weekdayIn(session.startsAt, zone)),
              time: format.time(session.startsAt, zone),
            }),
            caption: lines.join('\n'),
            onPress: () =>
              openPage({ pathname: ENROLLMENT_ROUTE, params: { id: session.enrollmentId } }),
          };
        })}
      />
    </Section>
  );
}
