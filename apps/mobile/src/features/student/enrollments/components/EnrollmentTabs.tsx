// T050 (screens.md §6): «جارية» and «منتهية», the two halves of «اشتراكاتي», one page (002:T266): the control
// changes the half in place.
import type { EnrollmentListTab, StudentEnrollmentItem } from '@ijazah/contracts';
import { router } from 'expo-router';

import { CategoryTabs } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { ENROLLMENT_ROUTE } from '../api';

export function EnrollmentTabs({
  value,
  onChange,
}: {
  readonly value: EnrollmentListTab;
  readonly onChange: (half: EnrollmentListTab) => void;
}) {
  const t = useT();
  return (
    <CategoryTabs
      tabs={[
        { value: 'active', label: t('student.enrollments.tabs.active') },
        { value: 'ended', label: t('student.enrollments.tabs.ended') },
      ]}
      value={value}
      onChange={(chosen) => onChange(chosen === 'ended' ? 'ended' : 'active')}
      accessibilityLabel={t('student.enrollments.a11y.tabs')}
    />
  );
}

/** The enrollment's detail (`EnrollmentDetail`). */
export function openEnrollment(item: Pick<StudentEnrollmentItem, 'enrollmentId'>): void {
  router.push({ pathname: ENROLLMENT_ROUTE, params: { id: item.enrollmentId } });
}
