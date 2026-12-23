// 002:T243 (diff D #12, #16; frames te15, te19, `upC`): the teacher's sessions as T231's stacked cards,
// each opening its enrollment.
//   - «بقية اليوم»: the start in the tile, the time over its period; the student; «{الباقة} · الحلقة n
//     من m · {المدة} د», the place by T140's count (never the stored number), only on a session still
//     ahead and only from a server that answers it; a session with an outcome says it at the end;
//   - «مواعيدك القادمة»: the date in the tile, «{اليوم} · {الوقت}», «{الباقة} · {الطالب}».
// 002:T273 (the owner's choice أ of 2026-12-23): one session alone is a white card, not a pile's top.
// Kept from the rows these replace: the session where the teacher is now when its zone is another
// (FR-393, ADR 0009 D5), and which party postponed it and why (SRS FR-POSTPONE-5, DEC-90).
import type { SessionPostponement, TeacherTodaySession } from '@ijazah/contracts';
import { localDateIn } from '@ijazah/time';

import { StackedCards } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useFormatters, weekdayIn } from '../../../../lib/formatters';
import { usePartyName } from '../../../../lib/party';
import { enrollmentProgress } from '../../../shared/enrollment-details';
import { usePackageName } from '../../../shared/packages';
import { openEnrollment, useInViewerZone, useSessionStatusWord } from '../../students';

/** `YYYY-MM-DD`'s month and day, as numbers. */
const MONTH = { from: 5, to: 7 } as const;
const DAY_FROM = 8;

/** A time as the tile draws it: the hour and minutes over the period («7:30» over «م»). */
function timeTileOf(time: string): { readonly top: string; readonly bottom: string } {
  const [top = time, ...period] = time.split(/\s+/);
  return { top, bottom: period.join(' ') };
}

/** The lines a card adds under its own: the teacher's zone now, and the postponement. */
function useMoreLines(viewerZone: string): (line: string, session: TeacherTodaySession) => string {
  const t = useT();
  const inViewerZone = useInViewerZone();
  const postponed = ({ by, reason }: SessionPostponement) =>
    t(by === 'teacher' ? 'postponement.shown.byMe' : 'postponement.shown.byStudent', { reason });
  /** `line`, then what the session adds, each on its own line. */
  return (line, session) => {
    const elsewhere = inViewerZone(session.startsAt, session.timezone, viewerZone);
    return [
      ...(elsewhere === null ? [] : [elsewhere]),
      ...(session.postponement === undefined ? [] : [postponed(session.postponement)]),
    ].reduce((above, next) => t('teacher.today.moreLine', { above, next }), line);
  };
}

interface SessionCardsProps {
  readonly sessions: readonly TeacherTodaySession[];
  /** The teacher's zone now. */
  readonly viewerZone: string;
}

export function RestOfDay({ sessions, viewerZone }: SessionCardsProps) {
  const t = useT();
  const format = useFormatters();
  const partyName = usePartyName();
  const packageName = usePackageName();
  const statusWord = useSessionStatusWord();
  const moreLines = useMoreLines(viewerZone);
  const lineOf = (session: TeacherTodaySession): string => {
    const { summary, placed, status } = session;
    const values = { track: packageName(summary), minutes: summary.sessionDurationMinutes };
    const place =
      placed === undefined || status !== 'scheduled'
        ? null
        : enrollmentProgress(placed, summary.sessionCount, session);
    return place === null
      ? t('teacher.today.rowLine', values)
      : t('teacher.today.rowLinePlaced', {
          ...values,
          place: t('common.format.sessionOf', { n: place.n, total: place.m }),
        });
  };
  return (
    <StackedCards
      whiteAlone
      cards={sessions.map((session) => ({
        key: session.sessionId,
        tile: timeTileOf(format.time(session.startsAt, session.timezone)),
        title: partyName(session.student, 'student'),
        caption: moreLines(lineOf(session), session),
        ...(session.status === 'scheduled' ? {} : { trailing: statusWord(session.status) }),
        onPress: () => openEnrollment(session.enrollmentId),
      }))}
    />
  );
}

export function UpcomingSessions({ sessions, viewerZone }: SessionCardsProps) {
  const t = useT();
  const format = useFormatters();
  const partyName = usePartyName();
  const packageName = usePackageName();
  const moreLines = useMoreLines(viewerZone);
  return (
    <StackedCards
      whiteAlone
      cards={sessions.map((session) => {
        const day = localDateIn(new Date(session.startsAt), session.timezone);
        return {
          key: session.sessionId,
          tile: {
            top: format.number(Number(day.slice(DAY_FROM))),
            bottom: format.month(Number(day.slice(MONTH.from, MONTH.to))),
          },
          title: t('common.format.dateTime', {
            date: format.weekday(weekdayIn(session.startsAt, session.timezone)),
            time: format.time(session.startsAt, session.timezone),
          }),
          caption: moreLines(
            t('teacher.today.upcomingLine', {
              track: packageName(session.summary),
              student: partyName(session.student, 'student'),
            }),
            session,
          ),
          onPress: () => openEnrollment(session.enrollmentId),
        };
      })}
    />
  );
}
