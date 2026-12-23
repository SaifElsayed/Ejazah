// T029 of specs/005-certification (FR-632): the student's «الإشعارات», pushed from the home's bell. A row
// opens the student's session or enrollment.
import { NotificationCentre } from '../../shared/notifications';
import { CHECKOUT_FAILED_ROUTE } from '../checkout/outcome';
import { ENROLLMENT_ROUTE } from '../enrollments/api';
import { STUDENT_PRE_SESSION_ROUTE } from '../sessions/api';

export const STUDENT_NOTIFICATIONS_ROUTE = '/(student)/notifications';

export function StudentNotifications() {
  return (
    <NotificationCentre
      viewer="student"
      targets={{
        session: STUDENT_PRE_SESSION_ROUTE,
        enrollment: ENROLLMENT_ROUTE,
        failedPayment: CHECKOUT_FAILED_ROUTE,
      }}
    />
  );
}
