// 003:T137 (FR-416; the notes items 17, 18; R12 (a)): «معلمون متاحون هذا الأسبوع» on the first-time
// home: the teachers the server answers (`discovery.available`, through the visibility predicate, at
// most `AVAILABLE_TEACHERS_ON_HOME`), each with the nearest free time in the student's zone as
// Explore's card says it, opening the teacher's page; «عرض الكل» opens Explore; hidden when none.
// The title follows the student's gender (Q2 (أ)): a woman's teachers are women.
import type { DiscoveryAvailableTeacher, Gender } from '@ijazah/contracts';
import { router } from 'expo-router';
import { View } from 'react-native';

import { Avatar, List, ListRow, Section, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { AVAILABLE_TEACHERS_ON_HOME } from '../../../../lib/display-counts';
import { useFormatters } from '../../../../lib/formatters';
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
  const format = useFormatters();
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
        {teachers.slice(0, AVAILABLE_TEACHERS_ON_HOME).map((teacher) => (
          <ListRow
            key={teacher.teacherId}
            leading={<Avatar initials={[...teacher.displayName][0] ?? ''} size="card-avatar" />}
            label={
              <View style={{ gap: tokens.space['1'], minWidth: 0 }}>
                <Text weight="medium">{teacher.displayName}</Text>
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
              router.push({
                pathname: TEACHER_PAGE_ROUTE,
                params: { teacherId: teacher.teacherId },
              })
            }
          />
        ))}
      </List>
    </Section>
  );
}
