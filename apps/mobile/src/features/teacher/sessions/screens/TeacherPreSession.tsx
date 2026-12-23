// T018 of specs/004-sessions (FR-434; screens.md `TeacherPreSession`): the teacher's pre-session
// screen. The teacher meets a student, so a deleted counterparty is «طالب محذوف» (T007); the join
// opens the teacher's room.
//
// B41 (the note under 004:T041, Q1 (a)): the teacher's panels in PreSessionScreen's one slot: the
// cancellation request (T041) and the dispute (T042), identical for both roles, and the teacher's
// answer to a counter-proposal (T044). Each reads the session itself (`sessions.get`, cached) and
// draws nothing when it has nothing to show.
//
// 006:T030 (B-FA; SRS DEC-118; FR-755, FR-756): the assessment's panel (`AssessmentPanel`): its
// postponement and «الجلسة لم تتم».
//
// 002:T241 (frame te2): the enrollment, read as the student's own screen reads it, for «الحلقة».
import { useLocalSearchParams } from 'expo-router';

import { AssessmentPanel } from '../../../shared/assessment';
import { PreSessionScreen, useSessionRead } from '../../../shared/room';
import { CancellationPanel, DisputePanel } from '../../../shared/sessions';
import { useTeacherEnrollment } from '../../students/api';
import { TEACHER_ROOM_ROUTE } from '../api';
import { CounterAnswerPanel } from '../components/CounterAnswerPanel';

/** The past session's page (003:T140), as the room opens it. */
const PAST_SESSION_ROUTE = '/(teacher)/students/[enrollmentId]/sessions';

export function TeacherPreSession() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const sessionId = typeof id === 'string' ? id : '';
  const enrollmentId = useSessionRead(sessionId).data?.enrollmentId;
  const enrollment = useTeacherEnrollment(enrollmentId ?? '').data;
  return (
    <PreSessionScreen
      counterpartyRole="student"
      roomRoute={TEACHER_ROOM_ROUTE}
      enrollment={enrollment}
      pastRoute={(past) => ({
        pathname: PAST_SESSION_ROUTE,
        params: { enrollmentId: past.enrollmentId, session: past.sessionId },
      })}
    >
      <CancellationPanel sessionId={sessionId} viewer="teacher" />
      <DisputePanel sessionId={sessionId} viewer="teacher" />
      <CounterAnswerPanel sessionId={sessionId} />
      <AssessmentPanel sessionId={sessionId} viewer="teacher" />
    </PreSessionScreen>
  );
}
