// 003:T137 (FR-390 as amended; the notes items 16, 47, 50ت; Q2 (a)): the hero, the one nearest
// session of all the student's enrollments. «حلقتك اليوم» on its day in the student's zone and «حلقتك
// القادمة» before; its day large, then its time in the student's zone and the teacher's (FR-494), the
// teacher and the track, and «الحلقة N من M» from T140's count over the enrollment's sessions (never
// the stored sequence number). Tapping it opens the session; at join time it carries the soft green
// shadow (`shadow.speaking`) and «دخول الحلقة», which opens the room. When the session ends the home
// reads again, so the hero turns to the next.
// R3 integration, the owner's six subject-name lines (a) (003:T135, FR-358 as amended): the package
// is named «إجازة برواية …» on the ijazah track when it names an ijazah of the list, else by its track.
// 002:T233 (diff A G8; frames st24, st25, st28, `hero2`): the countdown pill on the label's line
// («بعد 3 أيام», in hours on its day, in minutes within the hour) or «الدخول متاح الآن» at join time;
// «اليوم» as the date on its day; the teacher's avatar and titled name (T235) with the package as a
// badge (gold on the ijazah track); on its day, before the join opens, «يتاح الدخول قبل الموعد …»,
// its minutes the join period's own lead (`join.opensAt`), never a number in the text.
import type { StudentHomeHero } from '@ijazah/contracts';
import { localDateIn } from '@ijazah/time';
import { calendarDaysBefore, secondsUntil } from '@ijazah/time/calendar';
import { cityOf } from '@ijazah/time/cities';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Avatar, Badge, Beside, Button, Card, Progress, Text } from '../../../../design/primitives';
import { shadow } from '../../../../design/primitives/style';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useLocale, useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { openPage } from '../../../../lib/navigate';
import { avatarNameOf, useTeacherName } from '../../../../lib/party';
import { enrollmentProgress } from '../../../shared/enrollment-details';
import { usePackageName } from '../../../shared/packages';
import { useJoinWindow } from '../../../shared/room/join-window';
import { useSessionTime, zonesOf } from '../../enrollments/components/SessionWhen';
import { STUDENT_PRE_SESSION_ROUTE, STUDENT_ROOM_ROUTE } from '../../sessions/api';

const SECONDS_PER_MINUTE = 60;
const MINUTE_MS = 60_000;
const MINUTES_PER_HOUR = 60;
/** Further than any hero is shown: the days counted stop here. */
const MOST_DAYS = 400;

/** The phone's clock, read again each minute, for the countdown. */
function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), MINUTE_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** The calendar days from `from` to the later `to`, two `YYYY-MM-DD` dates, by packages/time. */
function daysBetween(from: string, to: string): number {
  let days = 0;
  while (days < MOST_DAYS && calendarDaysBefore(to, days) > from) days += 1;
  return days;
}

/** «بعد n أيام» by the days in the student's zone; on the day in hours, within the hour in minutes. */
function countdownOf(
  startsAt: string,
  zone: string,
  now: Date,
): { readonly key: MessageKey; readonly count: number } {
  const days = daysBetween(localDateIn(now, zone), localDateIn(new Date(startsAt), zone));
  if (days > 0) return { key: 'student.home.hero.in.days', count: days };
  const minutes = Math.max(1, Math.ceil(secondsUntil(startsAt, now) / SECONDS_PER_MINUTE));
  return minutes < MINUTES_PER_HOUR
    ? { key: 'student.home.hero.in.minutes', count: minutes }
    : { key: 'student.home.hero.in.hours', count: Math.floor(minutes / MINUTES_PER_HOUR) };
}

/** The pill on the label's line (`.pl.hcd`): muted on a strong surface, green once live. */
function Pill({ label, live }: { readonly label: string; readonly live: boolean }) {
  const { color } = useTheme();
  return (
    <View
      style={{
        paddingVertical: tokens.space['1'],
        paddingHorizontal: tokens.space['3'],
        borderRadius: tokens.radius.full,
        backgroundColor: color[live ? 'primary-subtle' : 'surface-strong'],
      }}
    >
      <Text variant="caption" weight="bold" tone={live ? 'success' : 'muted'}>
        {label}
      </Text>
    </View>
  );
}

export function HomeHero({
  hero,
  zone,
  onEnded,
}: {
  readonly hero: StudentHomeHero;
  /** The student's own zone. */
  readonly zone: string;
  /** Reads the home again once the session has ended. */
  readonly onEnded: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const teacherName = useTeacherName();
  const packageName = usePackageName();
  const timeOf = useSessionTime(zone);
  const locale = useLocale();
  const { color } = useTheme();
  const window = useJoinWindow(hero.join);
  const now = useMinute();
  useEffect(() => {
    if (window === 'closed') onEnded();
  }, [window, onEnded]);
  const today = format.fullDate(hero.startsAt, zone) === format.fullDate(now.toISOString(), zone);
  const progress = enrollmentProgress(hero.placed, hero.summary.sessionCount, hero);
  const live = window === 'open';
  const countdown = countdownOf(hero.startsAt, zone, now);
  const leadMinutes = Math.round(
    secondsUntil(hero.startsAt, new Date(hero.join.opensAt)) / SECONDS_PER_MINUTE,
  );
  return (
    // Never flattened: Android would drop the plain wrapper and, once live, draw it anew from the
    // shadow alone, its corners square.
    <View
      collapsable={false}
      style={{
        borderRadius: tokens.radius.xl,
        boxShadow: live ? shadow('live', color) : [],
      }}
    >
      <Card
        variant="hero"
        onPress={() =>
          openPage({ pathname: STUDENT_PRE_SESSION_ROUTE, params: { id: hero.sessionId } })
        }
      >
        <Beside
          end={
            <Pill
              live={live}
              label={
                live ? t('student.home.hero.live') : t(countdown.key, { count: countdown.count })
              }
            />
          }
        >
          <Text variant="callout" tone="muted">
            {t(today ? 'student.home.hero.today' : 'student.home.nextSession')}
          </Text>
        </Beside>
        <Text variant="hero-day">
          {today ? t('student.home.hero.todayDate') : format.weekdayDate(hero.startsAt, zone)}
        </Text>
        <Text variant="hero-time" tone={live ? 'success' : 'default'}>
          {t('common.time.range', {
            start: format.time(hero.startsAt, zone),
            end: format.time(hero.endsAt, zone),
          })}
        </Text>
        {zonesOf(hero, zone).length < 2 ? null : (
          // Two lines: each names its city, the student's own first (002:T266, P91).
          <>
            <Text variant="caption" tone="muted">
              {t('common.format.timeZone', { city: cityOf(zone, locale) ?? zone })}
            </Text>
            <Text variant="caption" tone="muted">
              {timeOf(hero, hero.timezone)}
            </Text>
          </>
        )}
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: tokens.space['2'],
            marginTop: tokens.space['1'],
            paddingTop: tokens.space['3'],
            borderTopWidth: tokens.borderWidth.hairline,
            borderTopColor: color.border,
          }}
        >
          {/* The badge goes under the name when a narrow screen cannot hold both. */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: tokens.space['2'],
              flexGrow: 1,
              maxWidth: '100%',
            }}
          >
            <Avatar initials={[...avatarNameOf(hero.teacher).trim()][0] ?? ''} size="sm" />
            <View style={{ flexShrink: 1 }}>
              <Text weight="medium">{teacherName(hero.teacher)}</Text>
            </View>
          </View>
          <View>
            <Badge
              label={packageName(hero.summary)}
              tone={hero.summary.track === 'ijazah_track' ? 'accent' : 'neutral'}
            />
          </View>
        </View>
        {progress === null ? null : (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: tokens.space['stack-block'],
              marginTop: tokens.space['1'],
            }}
          >
            <View style={{ flex: 1 }}>
              <Progress done={progress.n} total={progress.m} segments={false} />
            </View>
            <Text variant="caption" tone="muted">
              {t('common.format.sessionOf', { n: progress.n, total: progress.m })}
            </Text>
          </View>
        )}
        {today && window === 'before' ? (
          <Text variant="caption" tone="muted">
            {t('student.home.hero.joinEarly', { minutes: leadMinutes })}
          </Text>
        ) : null}
        {live ? (
          <Button
            label={t('session.pre.join')}
            layout="block"
            onPress={() =>
              openPage({ pathname: STUDENT_ROOM_ROUTE, params: { id: hero.sessionId } })
            }
          />
        ) : null}
      </Card>
    </View>
  );
}
