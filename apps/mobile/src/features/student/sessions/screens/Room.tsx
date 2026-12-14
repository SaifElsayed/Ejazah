// T019 of specs/004-sessions (FR-433, FR-435; screens.md `SessionRoom`): the student's room. The
// student meets a teacher, so a deleted counterparty is «معلم محذوف» (T007). 004:T093 (FR-517): the
// room's chat button opens the enrollment's chat over the room, which stays joined beneath it. Once the
// room has ended (Q-C4 (a)), the session's past screen replaces it: the enrollment's sessions route
// with `session` (`EnrollmentDetail.tsx`; named here, the enrollments feature exports no route).
import { router } from 'expo-router';

import { RoomScreen } from '../../../shared/room';
import { STUDENT_CHAT_ROUTE } from '../../chat';

const PAST_SESSION_ROUTE = '/(student)/enrollments/[id]/sessions';

export function Room() {
  return (
    <RoomScreen
      counterpartyRole="teacher"
      onOpenChat={(enrollmentId) =>
        router.push({ pathname: STUDENT_CHAT_ROUTE, params: { id: enrollmentId } })
      }
      onEnded={({ enrollmentId, sessionId }) =>
        router.replace({
          pathname: PAST_SESSION_ROUTE,
          params: { id: enrollmentId, session: sessionId },
        })
      }
    />
  );
}
