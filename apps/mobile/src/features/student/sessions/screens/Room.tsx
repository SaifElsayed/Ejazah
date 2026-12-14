// T019 of specs/004-sessions (FR-433, FR-435; screens.md `SessionRoom`): the student's room. The
// student meets a teacher, so a deleted counterparty is «معلم محذوف» (T007). 004:T093 (FR-517): the
// room's chat button opens the enrollment's chat over the room, which stays joined beneath it.
import { router } from 'expo-router';

import { RoomScreen } from '../../../shared/room';
import { STUDENT_CHAT_ROUTE } from '../../chat';

export function Room() {
  return (
    <RoomScreen
      counterpartyRole="teacher"
      onOpenChat={(enrollmentId) =>
        router.push({ pathname: STUDENT_CHAT_ROUTE, params: { id: enrollmentId } })
      }
    />
  );
}
