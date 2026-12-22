// 002:T244 (diff D #24): «عرض البرنامج», the offer's own page, opened from the programme's card and from
// «مطلوب منك». The enrollment is read for its track; with no offer to write it returns to it.
import { router, useLocalSearchParams } from 'expo-router';

import { NavHeader } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded } from '../../../shared/states';
import { failedSinceMount, useAnsweredSinceMount } from '../../../shared/states/fresh';
import { ProgrammeOfferPage } from '../../programme';
import { enrollmentQueryKey, isEnrollmentId, useTeacherEnrollment } from '../api';
import { TEACHER_ENROLLMENT_ROUTE } from './TeacherEnrollment';

export function TeacherOffer() {
  const t = useT();
  const params = useLocalSearchParams<{ enrollmentId: string }>();
  const enrollmentId = typeof params.enrollmentId === 'string' ? params.enrollmentId : '';
  const valid = isEnrollmentId(enrollmentId);
  const query = useTeacherEnrollment(enrollmentId);
  const answered = useAnsweredSinceMount(query, enrollmentQueryKey(enrollmentId));
  const header = (
    <NavHeader
      title={t('programme.teacher.offer.title')}
      back={{ kind: 'back', onPress: () => router.back() }}
    />
  );
  const enrollment = answered ? query.data : undefined;
  if (enrollment === undefined) {
    return (
      <StackScreen header={header}>
        <NotLoaded
          failed={!valid || failedSinceMount(query, answered)}
          error={query.error}
          onRetry={() => {
            if (valid) void query.refetch();
          }}
        />
      </StackScreen>
    );
  }
  return (
    <ProgrammeOfferPage
      enrollment={enrollment}
      header={header}
      onDone={() =>
        router.dismissTo({ pathname: TEACHER_ENROLLMENT_ROUTE, params: { enrollmentId } })
      }
    />
  );
}
