// T019 of specs/004-sessions (FR-433, FR-435; screens.md `SessionRoom`): the teacher's room. The
// teacher meets a student, so a deleted counterparty is «طالب محذوف» (T007). 004:T093 (FR-517): the
// room's chat button opens the enrollment's chat over the room, which stays joined beneath it. Once the
// room has ended (Q-C4 (a)), the session's past screen replaces it: the enrollment's sessions route
// with `session` (`TeacherEnrollment.tsx`; named here, the enrollments feature exports no route).
import { router } from 'expo-router';

import { RoomScreen } from '../../../shared/room';
import { TEACHER_CHAT_ROUTE } from '../../chat';

const PAST_SESSION_ROUTE = '/(teacher)/students/[enrollmentId]/sessions';

export function TeacherRoom() {
  return (
    <RoomScreen
      counterpartyRole="student"
      onOpenChat={(enrollmentId) =>
        router.push({ pathname: TEACHER_CHAT_ROUTE, params: { enrollmentId } })
      }
      onEnded={({ enrollmentId, sessionId }) =>
        router.replace({
          pathname: PAST_SESSION_ROUTE,
          params: { enrollmentId, session: sessionId },
        })
      }
    />
  );
}
