// T018 of specs/004-sessions (FR-434; screens.md `PreSession`): the student's pre-session screen.
// The student meets a teacher, so a deleted counterparty is «معلم محذوف» (T007); the join opens the
// student's room.
//
// B41 (the note under 004:T041, Q1 (a)): the student's panels in PreSessionScreen's one slot: the
// cancellation request (T041) and the dispute (T042), identical for both roles, and the student's
// remedy (T043). Each reads the session itself (`sessions.get`, cached) and draws nothing when it
// has nothing to show.
//
// 006:T030 (B-FA; SRS DEC-118; FR-755 to FR-757): the assessment's panel (`AssessmentPanel`): its
// postponement, «الجلسة لم تتم», and, after the teacher postponed it, «لا يوجد موعد مناسب» with the chat.
// Run 2 (Q-p2 (a)): from `noTimeCancelOpensAt` on, the cancel for no suitable time (`AssessmentEnd`).
//
// 002:T241 (frame st82): the enrollment, read as its own screens read it, for «الحلقة».
import { useLocalSearchParams } from 'expo-router';

import { STUDENT_CHAT_ROUTE } from '../../chat/api';
import { useEnrollment } from '../../enrollments/api';
import { AssessmentEnd } from '../../programme';
import { StudentRemedyPanel } from '../../remedies';
import { AssessmentPanel } from '../../../shared/assessment';
import { PreSessionScreen, useSessionRead } from '../../../shared/room';
import { CancellationPanel, DisputePanel } from '../../../shared/sessions';
import { STUDENT_ROOM_ROUTE } from '../api';

export function PreSession() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const sessionId = typeof id === 'string' ? id : '';
  const enrollmentId = useSessionRead(sessionId).data?.enrollmentId;
  const enrollment = useEnrollment(enrollmentId ?? '', false).data;
  return (
    <PreSessionScreen
      counterpartyRole="teacher"
      roomRoute={STUDENT_ROOM_ROUTE}
      enrollment={enrollment}
    >
      <CancellationPanel sessionId={sessionId} viewer="student" />
      <DisputePanel sessionId={sessionId} />
      <StudentRemedyPanel sessionId={sessionId} />
      <AssessmentPanel
        sessionId={sessionId}
        viewer="student"
        chatRoute={STUDENT_CHAT_ROUTE}
        {...(enrollmentId === undefined
          ? {}
          : {
              noTimeCancel: <AssessmentEnd enrollmentId={enrollmentId} action="noSuitableTime" />,
            })}
      />
    </PreSessionScreen>
  );
}
