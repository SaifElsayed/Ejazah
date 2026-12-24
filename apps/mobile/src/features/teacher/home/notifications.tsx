// T029 of specs/005-certification (FR-632): the teacher's «الإشعارات», pushed from the bell on «اليوم». A row
// opens the teacher's session, the offer to write (006:T079), or the enrollment a request is on (005:T054).
import { NotificationCentre } from '../../shared/notifications';
import { TEACHER_PRE_SESSION_ROUTE } from '../sessions';
import { TEACHER_OFFER_ROUTE } from '../students';
import { TEACHER_ENROLLMENT_ROUTE } from '../students/screens/TeacherEnrollment';

export const TEACHER_NOTIFICATIONS_ROUTE = '/(teacher)/notifications';

export function TeacherNotifications() {
  return (
    <NotificationCentre
      viewer="teacher"
      targets={{
        session: TEACHER_PRE_SESSION_ROUTE,
        offer: TEACHER_OFFER_ROUTE,
        timeRequest: TEACHER_ENROLLMENT_ROUTE,
      }}
    />
  );
}
