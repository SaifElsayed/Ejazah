// T034 (FR-202), T051: the students tab before the first booking (`TeacherStudentsEmpty`), leading to
// the packages. No search field.
// 002:T243 (diff D #21; frame te24): the header and the empty state alone. The two tabs show only once
// the ended ones answered some, or could not be read, so a teacher whose students are all past keeps
// the way to them.
import { router } from 'expo-router';

import { AppHeader, EmptyState } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { TabScreen } from '../../../shared/screen';
import type { Half } from '../../../shared/screen/halves';
import { useTeacherStudents } from '../api';
import { StudentTabs } from '../components/StudentList';

export function TeacherStudentsEmpty({ onTab }: { readonly onTab: (half: Half) => void }) {
  const t = useT();
  const ended = useTeacherStudents({ tab: 'ended' });
  const past = ended.isError || (ended.data?.pages.some(({ items }) => items.length > 0) ?? false);
  return (
    <TabScreen pull header={<AppHeader title={t('teacher.students.title')} />}>
      {past ? <StudentTabs tab="active" onChange={onTab} /> : null}
      <EmptyState
        icon={{ name: 'users' }}
        title={t('teacher.students.empty.title')}
        text={t('teacher.students.empty.text')}
        action={{
          label: t('teacher.students.empty.packages'),
          variant: 'secondary',
          onPress: () => router.navigate('/(teacher)/packages'),
        }}
      />
    </TabScreen>
  );
}
