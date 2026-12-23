// 002:T243 (diff D #12, #16; frames te15–te19, `hero2`): the teacher's hero. «حلقتك القادمة» with the
// countdown pill («بعد ساعتين») or «الدخول متاح الآن» at join time; «اليوم», or the day of a later
// session; the time from start to end (green once live) in the session's zone, and the teacher's now
// when another (ADR 0009 D5); the student's initial and name with the track's badge; «الحلقة n من m»
// by T140's count over the enrollment's sessions, nothing from an older server that answers none; and,
// today before the join opens, «يتاح الدخول قبل الموعد …», its minutes the join period's own lead.
// Tapping it opens the session. At join time it carries the soft green shadow and «دخول الحلقة», which
// opens the room; when it ends the day is read again, so the hero turns to the next. On a day with no
// session the next session is drawn by the same card, with no join period.
import type { TeacherTodayHero, TeacherTodaySession } from '@ijazah/contracts';
import { localDateIn } from '@ijazah/time';
import { calendarDaysBefore, secondsUntil } from '@ijazah/time/calendar';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Avatar, Beside, Button, Card, Progress, Text } from '../../../../design/primitives';
import { shadow } from '../../../../design/primitives/style';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { openPage } from '../../../../lib/navigate';
import { avatarNameOf, usePartyName } from '../../../../lib/party';
import { enrollmentProgress } from '../../../shared/enrollment-details';
import { useJoinWindow } from '../../../shared/room/join-window';
import { TrackBadge } from '../../packages';
import { TEACHER_PRE_SESSION_ROUTE, TEACHER_ROOM_ROUTE } from '../../sessions';
import { useInViewerZone } from '../../students';

const SECONDS_PER_MINUTE = 60;
const MINUTE_MS = 60_000;
const MINUTES_PER_HOUR = 60;
/** Further than any next session is shown: the days counted stop here. */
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

/** «بعد n أيام» by the days in the teacher's zone; today in hours, within the hour in minutes. */
function countdownOf(
  startsAt: string,
  days: number,
  now: Date,
): { readonly key: MessageKey; readonly count: number } {
  if (days > 0) return { key: 'teacher.today.hero.in.days', count: days };
  const minutes = Math.max(1, Math.ceil(secondsUntil(startsAt, now) / SECONDS_PER_MINUTE));
  return minutes < MINUTES_PER_HOUR
    ? { key: 'teacher.today.hero.in.minutes', count: minutes }
    : { key: 'teacher.today.hero.in.hours', count: Math.floor(minutes / MINUTES_PER_HOUR) };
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

/** Today's hero with its join period; the room opens and «يتاح الدخول …» shows by it. */
export function TodayHero({
  hero,
  zone,
  onEnded,
}: {
  readonly hero: TeacherTodayHero;
  /** The teacher's zone now. */
  readonly zone: string;
  /** Reads the day again once the session has ended. */
  readonly onEnded: () => void;
}) {
  const t = useT();
  const window = useJoinWindow(hero.join);
  useEffect(() => {
    if (window === 'closed') onEnded();
  }, [window, onEnded]);
  const leadMinutes = Math.round(
    secondsUntil(hero.startsAt, new Date(hero.join.opensAt)) / SECONDS_PER_MINUTE,
  );
  return (
    <SessionHero
      session={hero}
      zone={zone}
      live={window === 'open'}
      {...(window === 'before'
        ? { note: t('teacher.today.hero.joinEarly', { minutes: leadMinutes }) }
        : {})}
    />
  );
}

export function SessionHero({
  session,
  zone,
  live = false,
  note,
}: {
  readonly session: TeacherTodaySession;
  /** The teacher's zone now. */
  readonly zone: string;
  /** The room is open. */
  readonly live?: boolean;
  /** The quiet line under the card's rows. */
  readonly note?: string;
}) {
  const t = useT();
  const format = useFormatters();
  const partyName = usePartyName();
  const { color } = useTheme();
  const now = useMinute();
  const elsewhere = useInViewerZone()(session.startsAt, session.timezone, zone);
  const days = daysBetween(localDateIn(now, zone), localDateIn(new Date(session.startsAt), zone));
  const countdown = countdownOf(session.startsAt, days, now);
  const progress =
    session.placed === undefined
      ? null
      : enrollmentProgress(session.placed, session.summary.sessionCount, session);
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
          openPage({ pathname: TEACHER_PRE_SESSION_ROUTE, params: { id: session.sessionId } })
        }
      >
        <Beside
          end={
            <Pill
              live={live}
              label={
                live ? t('teacher.today.hero.live') : t(countdown.key, { count: countdown.count })
              }
            />
          }
        >
          <Text variant="callout" tone="muted">
            {t('teacher.today.next')}
          </Text>
        </Beside>
        <Text variant="hero-day">
          {days === 0
            ? t('teacher.today.hero.todayDate')
            : format.weekdayDate(session.startsAt, session.timezone)}
        </Text>
        <Text variant="hero-time" tone={live ? 'success' : 'default'}>
          {t('common.time.range', {
            start: format.time(session.startsAt, session.timezone),
            end: format.time(session.endsAt, session.timezone),
          })}
        </Text>
        {elsewhere === null ? null : (
          <Text variant="caption" tone="muted">
            {elsewhere}
          </Text>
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
            <Avatar initials={[...avatarNameOf(session.student).trim()][0] ?? ''} size="sm" />
            <View style={{ flexShrink: 1 }}>
              <Text weight="medium">{partyName(session.student, 'student')}</Text>
            </View>
          </View>
          <View>
            <TrackBadge track={session.summary.track} />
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
        {note === undefined ? null : (
          <Text variant="caption" tone="muted">
            {note}
          </Text>
        )}
        {live ? (
          <Button
            label={t('session.pre.join')}
            layout="block"
            onPress={() =>
              openPage({ pathname: TEACHER_ROOM_ROUTE, params: { id: session.sessionId } })
            }
          />
        ) : null}
      </Card>
    </View>
  );
}
