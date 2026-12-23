// 003:T137 (FR-416; the notes items 17, 18; R12 (a)): «معلمون متاحون هذا الأسبوع» on the first-time
// home: the teachers the server answers (`discovery.available`, through the visibility predicate, at
// most `AVAILABLE_TEACHERS_ON_HOME`), each with the nearest free time in the student's zone as
// Explore's card says it, opening the teacher's page; «عرض الكل» opens Explore; hidden when none.
// The title follows the student's gender (Q2 (أ)): a woman's teachers are women.
// 002:T233 (diff A G7; frame st23, `home0`): each teacher titled (T235), with «{tracks} · من {price}
// للحلقة» from what `discovery.available` answers (the tracks; the lowest price per session as the
// student reads it, as Explore's card draws it); either left out where none is answered.
import type { DiscoveryAvailableTeacher, Gender } from '@ijazah/contracts';
import { router } from 'expo-router';
import { View } from 'react-native';

import { Avatar, List, ListRow, Section, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { AVAILABLE_TEACHERS_ON_HOME } from '../../../../lib/display-counts';
import { formatStudentPrice, useFormatters } from '../../../../lib/formatters';
import { openPage } from '../../../../lib/navigate';
import { useTitledFor } from '../../../../lib/party';
import { DISCOVERY_ROUTE, TEACHER_PAGE_ROUTE } from '../api';

export function AvailableTeachers({
  teachers,
  gender,
  zone,
}: {
  readonly teachers: readonly DiscoveryAvailableTeacher[];
  readonly gender: Gender;
  /** The student's own zone. */
  readonly zone: string;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const titled = useTitledFor(gender);
  /** «الإجازة والحفظ · من 45 ر.س للحلقة», or the one part answered; none without either. */
  const metaOf = ({ tracks = [], lowestPerSession }: DiscoveryAvailableTeacher) => {
    const [only] = tracks;
    const listed =
      only === undefined
        ? undefined
        : t('student.home.available.tracks', { tracks: tracks.length > 1 ? 'both' : only });
    const from =
      lowestPerSession === undefined
        ? undefined
        : t('student.home.available.from', {
            price: formatStudentPrice(lowestPerSession, locale),
          });
    return listed !== undefined && from !== undefined
      ? t('student.home.available.meta', { tracks: listed, price: from })
      : (listed ?? from);
  };
  if (teachers.length === 0) return null;
  return (
    <Section
      title={t('student.home.available.title', { gender })}
      action={{
        label: t('student.home.available.all'),
        onPress: () => router.navigate(DISCOVERY_ROUTE),
      }}
    >
      <List>
        {teachers.slice(0, AVAILABLE_TEACHERS_ON_HOME).map((teacher) => {
          const meta = metaOf(teacher);
          return (
            <ListRow
              key={teacher.teacherId}
              leading={<Avatar initials={[...teacher.displayName][0] ?? ''} size="card-avatar" />}
              label={
                <View style={{ gap: tokens.space['1'], minWidth: 0 }}>
                  <Text weight="medium">{titled(teacher.displayName)}</Text>
                  {meta === undefined ? null : (
                    <Text variant="caption" tone="muted">
                      {meta}
                    </Text>
                  )}
                  <Text variant="caption" tone="muted">
                    {t('student.discovery.card.nearestSlot', {
                      slot: t('common.format.dateTime', {
                        date: format.weekdayDate(teacher.nearestSlot.startsAt, zone),
                        time: format.time(teacher.nearestSlot.startsAt, zone),
                      }),
                    })}
                  </Text>
                </View>
              }
              onPress={() =>
                openPage({
                  pathname: TEACHER_PAGE_ROUTE,
                  params: { teacherId: teacher.teacherId },
                })
              }
            />
          );
        })}
      </List>
    </Section>
  );
}
