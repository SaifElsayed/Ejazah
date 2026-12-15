// T029 of specs/005-certification (FR-632): the teacher's «الإشعارات», pushed from the bell on «اليوم». A row
// opens the teacher's session.
import { NotificationCentre } from '../../shared/notifications';
import { TEACHER_PRE_SESSION_ROUTE } from '../sessions';

export const TEACHER_NOTIFICATIONS_ROUTE = '/(teacher)/notifications';

export function TeacherNotifications() {
  return <NotificationCentre viewer="teacher" targets={{ session: TEACHER_PRE_SESSION_ROUTE }} />;
}
