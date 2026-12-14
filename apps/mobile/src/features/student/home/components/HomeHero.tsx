// 003:T137 (FR-390 as amended; the notes items 16, 47, 50ت; Q2 (a)): the hero, the one nearest
// session of all the student's enrollments. «حلقتك اليوم» on its day in the student's zone and «حلقتك
// القادمة» before; its day large, then its time in the student's zone and the teacher's (FR-494), the
// teacher and the track, and «الحلقة N من M» from T140's count over the enrollment's sessions (never
// the stored sequence number). Tapping it opens the session; at join time it carries the soft green
// shadow (`shadow.speaking`) and «دخول الحلقة», which opens the room. When the session ends the home
// reads again, so the hero turns to the next.
import type { StudentHomeHero } from '@ijazah/contracts';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';

import { Button, Card, Progress, Text } from '../../../../design/primitives';
import { shadow } from '../../../../design/primitives/style';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { usePartyName } from '../../../../lib/party';
import { enrollmentProgress } from '../../../shared/enrollment-details';
import { useJoinWindow } from '../../../shared/room/join-window';
import { TRACK_LABEL } from '../../discovery/tracks';
import { SessionWhen } from '../../enrollments/components/SessionWhen';
import { STUDENT_PRE_SESSION_ROUTE, STUDENT_ROOM_ROUTE } from '../../sessions/api';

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
  const partyName = usePartyName();
  const { color } = useTheme();
  const window = useJoinWindow(hero.join);
  useEffect(() => {
    if (window === 'closed') onEnded();
  }, [window, onEnded]);
  const today =
    format.fullDate(hero.startsAt, zone) === format.fullDate(new Date().toISOString(), zone);
  const progress = enrollmentProgress(hero.placed, hero.summary.sessionCount, hero);
  const live = window === 'open';
  return (
    <View
      style={{
        borderRadius: tokens.radius.xl,
        boxShadow: live ? shadow('speaking', color) : [],
      }}
    >
      <Card
        variant="hero"
        onPress={() =>
          router.push({ pathname: STUDENT_PRE_SESSION_ROUTE, params: { id: hero.sessionId } })
        }
      >
        <Text variant="callout" tone="muted">
          {t(today ? 'student.home.hero.today' : 'student.home.nextSession')}
        </Text>
        <Text variant="hero-day">{format.weekdayDate(hero.startsAt, zone)}</Text>
        <SessionWhen session={hero} zone={zone} />
        <Text variant="card-body">
          {t('student.home.hero.with', {
            teacher: partyName(hero.teacher, 'teacher'),
            track: t(TRACK_LABEL[hero.summary.track]),
          })}
        </Text>
        {progress === null ? null : (
          <View style={{ gap: tokens.space['1'] }}>
            <Progress done={progress.n} total={progress.m} segments={false} />
            <Text variant="caption" tone="muted">
              {t('common.format.sessionOf', { n: progress.n, total: progress.m })}
            </Text>
          </View>
        )}
        {live ? (
          <Button
            label={t('session.pre.join')}
            layout="block"
            onPress={() =>
              router.push({ pathname: STUDENT_ROOM_ROUTE, params: { id: hero.sessionId } })
            }
          />
        ) : null}
      </Card>
    </View>
  );
}
