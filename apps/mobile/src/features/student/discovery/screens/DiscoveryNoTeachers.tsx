// T034 (FR-202): discovery before any teacher is available to the student (`DiscoveryNoTeachers`):
// no search and no section tabs, there is nothing to filter. T029: «تحديث» reads discovery again
// while the tab of all subjects counts none (FR-332).
// R2 T210 (frame «استكشف: لا يوجد معلمون»): the frame's words, «لا يوجد معلمون متاحون الآن».
import { AppHeader, EmptyState } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { TabScreen } from '../../../shared/screen';

export function DiscoveryNoTeachers({ onRefresh }: { readonly onRefresh?: () => void }) {
  const t = useT();
  return (
    <TabScreen pull header={<AppHeader title={t('student.discovery.title')} />}>
      <EmptyState
        icon={{ name: 'users' }}
        title={t('student.discovery.noTeachersNow.title')}
        text={t('student.discovery.noTeachersNow.text')}
        {...(onRefresh === undefined
          ? {}
          : {
              action: {
                variant: 'secondary',
                icon: { name: 'refresh-cw' },
                label: t('student.discovery.noTeachers.refresh'),
                onPress: onRefresh,
              },
            })}
      />
    </TabScreen>
  );
}
