// 003:T137 (FR-390 as amended; the notes items 53, 56): «مواعيدك القادمة», the next sessions after the
// hero as the server answers them (at most `UPCOMING_ON_HOME`), the nearest first, each with its time
// in the student's zone and the teacher's (FR-494), opening its enrollment; no «عرض الكل», hidden when
// none.
// R3 integration, the owner's six subject-name lines (a) (003:T135, FR-358 as amended): the package
// is named «إجازة برواية …» on the ijazah track when it names an ijazah of the list, else by its track.
import type { StudentHomeSession } from '@ijazah/contracts';
import { router } from 'expo-router';
import { View } from 'react-native';

import { List, ListRow, Section, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { UPCOMING_ON_HOME } from '../../../../lib/display-counts';
import { usePartyName } from '../../../../lib/party';
import { usePackageName } from '../../../shared/packages';
import { ENROLLMENT_ROUTE } from '../../enrollments/api';
import { SessionWhen } from '../../enrollments/components/SessionWhen';

export function HomeUpcoming({
  sessions,
  zone,
}: {
  readonly sessions: readonly StudentHomeSession[];
  /** The student's own zone. */
  readonly zone: string;
}) {
  const t = useT();
  const partyName = usePartyName();
  const packageName = usePackageName();
  if (sessions.length === 0) return null;
  return (
    <Section title={t('student.home.upcoming.title')}>
      <List>
        {sessions.slice(0, UPCOMING_ON_HOME).map((session) => (
          <ListRow
            key={session.sessionId}
            label={
              <View style={{ gap: tokens.space['1'], minWidth: 0 }}>
                <Text weight="medium">
                  {t('student.home.hero.with', {
                    teacher: partyName(session.teacher, 'teacher'),
                    track: packageName(session.summary),
                  })}
                </Text>
                <SessionWhen session={session} zone={zone} />
              </View>
            }
            onPress={() =>
              router.push({ pathname: ENROLLMENT_ROUTE, params: { id: session.enrollmentId } })
            }
          />
        ))}
      </List>
    </Section>
  );
}
