// T034, T051: the teacher's «طلابي» (FR-391, FR-393): the active tab and its empty state, the ended
// tab, and one enrollment with its sessions. The day (`../home`) draws the same session badges and
// zone line and opens the same enrollment.
export { enrollmentQueryKey, studentsQueryKey } from './api';
export { SessionStatusBadge, useSessionStatusWord } from './components/Badges';
export { openEnrollment } from './components/StudentList';
// 003:T140 B2 (the owner's (ب) of 2026-12-13): «كل الحلقات» and a past session's page, for its route.
export {
  openOffer,
  TEACHER_OFFER_ROUTE,
  TeacherEnrollment,
  TeacherEnrollmentSessions,
} from './screens/TeacherEnrollment';
// 002:T240: «طلب إجازة», for its route.
export { IjazahRequest } from './screens/IjazahRequest';
// 002:T244: «عرض البرنامج», for its route; `openOffer` for the day's «مطلوب منك».
export { TeacherOffer } from './screens/TeacherOffer';
export { TeacherStudents } from './screens/TeacherStudents';
export { TeacherStudentsEmpty } from './screens/TeacherStudentsEmpty';
export { TeacherStudentsEnded } from './screens/TeacherStudentsEnded';
export { useInViewerZone } from './zone';
