// 006:T043 round 4 (B-MW lane f; Q-f1, Q-f5; owner-decisions §C 18, §E 30, §E 32, §H 63; FR-774,
// FR-782, FR-786): the enrollment's weekly times on the student's screen, read from
// `programme.timeRequests.get` `times`: each current one as the weekly line «كل يوم [اليوم] [الوقت]
// ([المدينة])», in his zone and the teacher's from the next session on it, else in the teacher's; a
// replaced time still held (`heldUntil` set) is not one of them. An older server that sends no `times`
// keeps the screen's own line (`fallback`). Inside a subscription, while no request is open and the
// swap switch is on (off = hidden), «تبديل موعد»: the time replaced first, then the options for it
// (his own faded), sent keyed (`programme.timeRequests.send`); past his count, faded with the date he
// may send again. Each refusal in its words. Round 5 (§H 66): after an accepted swap, «أول حصة على
// الموعد الجديد: [التاريخ والوقت]» from `lastSwap.appliesFrom` while it is to come; none when null.
// §H 68: each session to come on a replaced time still held, «هذه الحصة باقية على الموعد القديم.».
// 002:T238 (diff B #44): the swap left this list for its own sheet (`WeeklyChangeSheet`), and «حصة»
// is «حلقة» in its lines.
import type { ListedSession, TimeRequestEnrollmentTime } from '@ijazah/contracts';
import { secondsUntil } from '@ijazah/time/calendar';
import { cityOf } from '@ijazah/time/cities';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { useFormatters, weekdayIn } from '../../../../lib/formatters';
import { type TeacherClock, zonesShown } from '../../../shared/room/components/ZoneLines';
import { useTimeRequest } from '../time-requests';

/** The wall clock's `HH:MM`, whatever seconds a read carries. */
const HOUR_MINUTE = 5;

type WeeklyTime = Pick<TimeRequestEnrollmentTime, 'dayOfWeek' | 'startTimeLocal'>;

/** A session to come on `time`: its weekday and its wall clock in the session's own zone. */
function isOn(session: ListedSession, time: WeeklyTime): boolean {
  return (
    session.status === 'scheduled' &&
    session.startTimeLocal.slice(0, HOUR_MINUTE) === time.startTimeLocal.slice(0, HOUR_MINUTE) &&
    weekdayIn(session.startsAt, session.timezone) === time.dayOfWeek
  );
}

/** The next session still to come on `time`. */
function sessionOn(
  sessions: readonly ListedSession[],
  time: WeeklyTime,
): ListedSession | undefined {
  return sessions.find((session) => isOn(session, time));
}

export function EnrollmentTimes({
  enrollmentId,
  zone,
  clock,
  sessions,
  fallback,
}: {
  readonly enrollmentId: string;
  /** The student's zone. */
  readonly zone: string;
  /** A session of the enrollment, whose zone (the teacher's) a time with none to come is in. */
  readonly clock: TeacherClock | undefined;
  readonly sessions: readonly ListedSession[];
  /** The screen's own weekly line, for a server that sends no `times`. */
  readonly fallback: ReactNode;
}) {
  const read = useTimeRequest(enrollmentId, true).data;
  const times = read?.times?.filter(({ heldUntil }) => heldUntil === null);
  if (times === undefined || times.length === 0) return <>{fallback}</>;
  return (
    <View style={{ gap: tokens.space['1'] }}>
      {times.map((time) => (
        <WeeklyLine
          key={time.slotId}
          time={time}
          session={sessionOn(sessions, time)}
          zone={zone}
          clock={clock}
        />
      ))}
      <FirstOnNew appliesFrom={read?.lastSwap?.appliesFrom ?? null} zone={zone} />
      <OldTimeSessions
        sessions={sessions}
        held={read?.times?.filter(({ heldUntil }) => heldUntil !== null) ?? []}
        zone={zone}
      />
    </View>
  );
}

/** «أول حصة على الموعد الجديد: …» while the swap's first session at the new time is to come. */
function FirstOnNew({
  appliesFrom,
  zone,
}: {
  readonly appliesFrom: string | null;
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  if (appliesFrom === null || secondsUntil(appliesFrom, new Date()) === 0) return null;
  return (
    <Text variant="callout">
      {t('weeklyTimes.request.firstOnNew', {
        date: t('common.format.dateTime', {
          date: format.date(appliesFrom, zone),
          time: format.time(appliesFrom, zone),
        }),
      })}
    </Text>
  );
}

/** Each session to come on a replaced time still held, «هذه الحصة باقية على الموعد القديم.» */
function OldTimeSessions({
  sessions,
  held,
  zone,
}: {
  readonly sessions: readonly ListedSession[];
  readonly held: readonly WeeklyTime[];
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  return sessions
    .filter((session) => held.some((time) => isOn(session, time)))
    .map((session) => (
      <View
        key={session.sessionId}
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}
      >
        <Text variant="callout">
          {t('common.format.dateTime', {
            date: format.date(session.startsAt, zone),
            time: format.time(session.startsAt, zone),
          })}
        </Text>
        <Text variant="caption" tone="muted">
          {t('weeklyTimes.request.oldTimeSession')}
        </Text>
      </View>
    ));
}

/**
 * «كل يوم أحد 8:00 م»: from a session to come in each zone, else the teacher's; its city beside it
 * only while the two clocks differ (002:T266, P91).
 */
function WeeklyLine({
  time,
  session,
  zone,
  clock,
}: {
  readonly time: TimeRequestEnrollmentTime;
  readonly session: ListedSession | undefined;
  readonly zone: string;
  readonly clock: TeacherClock | undefined;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  if (session !== undefined) return <WeeklySlot session={session} zone={zone} tone="muted" />;
  const slot = {
    weekday: format.eachWeekday(time.dayOfWeek),
    time: format.wallClock(time.startTimeLocal),
  };
  const differs =
    clock !== undefined && zonesShown(clock.startsAt, clock.timezone, zone).length > 1;
  return (
    <Text variant="callout" tone="muted">
      {differs
        ? t('student.enrollmentDetail.weekly', {
            ...slot,
            city: cityOf(clock.timezone, locale) ?? clock.timezone,
          })
        : t('common.time.weeklySlot', slot)}
    </Text>
  );
}

/** `session`'s weekly time, a line in each zone to tell apart, each then named by its city. */
export function WeeklySlot({
  session,
  zone,
  tone = 'default',
}: {
  readonly session: Pick<ListedSession, 'startsAt' | 'timezone'>;
  /** The student's zone. */
  readonly zone: string;
  readonly tone?: 'default' | 'muted';
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const zones = zonesShown(session.startsAt, zone, session.timezone);
  return zones.map((shownIn) => {
    const slot = {
      weekday: format.eachWeekday(weekdayIn(session.startsAt, shownIn)),
      time: format.time(session.startsAt, shownIn),
    };
    return (
      <Text key={shownIn} variant="callout" tone={tone}>
        {zones.length === 1
          ? t('common.time.weeklySlot', slot)
          : t('student.enrollmentDetail.weekly', {
              ...slot,
              city: cityOf(shownIn, locale) ?? shownIn,
            })}
      </Text>
    );
  });
}
