// T045 of specs/004-sessions (FR-488 to FR-492): the teacher's chat with the student of one
// enrollment. It reads the enrollment (`teacher.students.get`) for the student's name and the status,
// deciding only on what it read since it opened (`shared/states/fresh.ts`), and draws the chat both
// roles share (`features/shared/chat`), read-only once the enrollment has ended. A link with no
// enrollment id is never read: it draws the load error, as the enrollment screen does (T091).
// 005:T021 (FR-611, FR-614; Q-T4 (a)): the student it read (`student.studentId`) is the one the
// chat reports.
// 002:T242: and the header's avatar letter, the track and the count of sessions.
import { useLocalSearchParams } from 'expo-router';

import { avatarNameOf, usePartyName } from '../../../../lib/party';
import { ChatScreen } from '../../../shared/chat';
import { failedSinceMount, useAnsweredSinceMount } from '../../../shared/states/fresh';
import { enrollmentQueryKey, isEnrollmentId, useTeacherEnrollment } from '../../students/api';

export function TeacherChat() {
  const params = useLocalSearchParams<{ enrollmentId: string }>();
  const enrollmentId = typeof params.enrollmentId === 'string' ? params.enrollmentId : '';
  const valid = isEnrollmentId(enrollmentId);
  const query = useTeacherEnrollment(enrollmentId);
  const answered = useAnsweredSinceMount(query, enrollmentQueryKey(enrollmentId));
  const partyName = usePartyName();
  const shown = answered ? query.data : undefined;
  const counterpart = shown === undefined ? undefined : partyName(shown.student, 'student');
  return (
    <ChatScreen
      enrollmentId={enrollmentId}
      counterpart={counterpart}
      about={
        shown === undefined
          ? undefined
          : {
              avatarName: avatarNameOf(shown.student),
              track: shown.summary.track,
              sessionCount: shown.summary.sessionCount,
            }
      }
      status={shown?.status}
      failed={!valid || failedSinceMount(query, answered)}
      error={query.error}
      onRetry={() => {
        if (valid) void query.refetch();
      }}
      report={
        shown === undefined || counterpart === undefined
          ? undefined
          : {
              userId: shown.student.studentId,
              role: 'student',
              name: counterpart,
              place: { context: 'chat', enrollmentId },
            }
      }
    />
  );
}
