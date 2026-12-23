// 002:T282 (SRS DEC-185; before, 002:T243, diff D #16; frame te19, `upC`): «مواعيدك القادمة», the
// teacher's next sessions as the student's home draws his: T231's stacked cards, today's sessions or
// later days', the date in the tile, «{اليوم} · {الوقت}», «{الباقة} · {الطالب}», each opening its
// enrollment; nothing with none.
// 002:T273 (the owner's choice أ of 2026-12-23): one session alone is a white card, not a pile's top.
// The session where the teacher is now is on a line of its own when its zone is another (FR-393, ADR
// 0009 D5).
import type { TeacherTodaySession } from '@ijazah/contracts';
import { localDateIn } from '@ijazah/time';

import { Section, StackedCards } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useFormatters, weekdayIn } from '../../../../lib/formatters';
import { usePartyName } from '../../../../lib/party';
import { usePackageName } from '../../../shared/packages';
import { openEnrollment, useInViewerZone } from '../../students';

/** `YYYY-MM-DD`'s month and day, as numbers. */
const MONTH = { from: 5, to: 7 } as const;
const DAY_FROM = 8;

export function UpcomingSessions({
  sessions,
  viewerZone,
}: {
  readonly sessions: readonly TeacherTodaySession[];
  /** The teacher's zone now. */
  readonly viewerZone: string;
}) {
  const t = useT();
  const format = useFormatters();
  const partyName = usePartyName();
  const packageName = usePackageName();
  const inViewerZone = useInViewerZone();
  if (sessions.length === 0) return null;
  return (
    <Section title={t('teacher.today.upcoming')}>
      <StackedCards
        whiteAlone
        cards={sessions.map((session) => {
          const { startsAt, timezone } = session;
          const day = localDateIn(new Date(startsAt), timezone);
          const line = t('teacher.today.upcomingLine', {
            track: packageName(session.summary),
            student: partyName(session.student, 'student'),
          });
          const elsewhere = inViewerZone(startsAt, timezone, viewerZone);
          return {
            key: session.sessionId,
            tile: {
              top: format.number(Number(day.slice(DAY_FROM))),
              bottom: format.month(Number(day.slice(MONTH.from, MONTH.to))),
            },
            title: t('common.format.dateTime', {
              date: format.weekday(weekdayIn(startsAt, timezone)),
              time: format.time(startsAt, timezone),
            }),
            caption:
              elsewhere === null
                ? line
                : t('teacher.today.moreLine', { above: line, next: elsewhere }),
            onPress: () => openEnrollment(session.enrollmentId),
          };
        })}
      />
    </Section>
  );
}
