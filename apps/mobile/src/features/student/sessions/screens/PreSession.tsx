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
// 002:T239 (diff B #50; `mkp`, app.js:171): while a make-up on the teacher's make-up times is to be chosen,
// the session's page is «موعد التعويض»: nothing is left to join, so only the panels, the choice first.
import type { SessionsGetOutput } from '@ijazah/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';

import { NavHeader } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useTeacherName } from '../../../../lib/party';
import { STUDENT_CHAT_ROUTE } from '../../chat/api';
import { useEnrollment } from '../../enrollments/api';
import { AssessmentEnd } from '../../programme';
import { StudentRemedyPanel, studentRemedyShown } from '../../remedies';
import { AssessmentPanel } from '../../../shared/assessment';
import { ReportEntry } from '../../../shared/reports';
import { PreSessionScreen, useSessionRead } from '../../../shared/room';
import { StackScreen } from '../../../shared/screen';
import { CancellationPanel, DisputePanel } from '../../../shared/sessions';
import { STUDENT_ROOM_ROUTE } from '../api';

/** The past session's page (003:T140), as the room opens it. */
const PAST_SESSION_ROUTE = '/(student)/enrollments/[id]/sessions';

export function PreSession() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const sessionId = typeof id === 'string' ? id : '';
  const session = useSessionRead(sessionId).data;
  const enrollmentId = session?.enrollmentId;
  const enrollment = useEnrollment(enrollmentId ?? '', false).data;
  const choosing =
    session?.remedy !== undefined &&
    studentRemedyShown(session.remedy, session.status)?.picksMakeupTime === true;
  const panels = (
    <>
      <CancellationPanel sessionId={sessionId} viewer="student" />
      <DisputePanel sessionId={sessionId} viewer="student" />
      {choosing ? null : <StudentRemedyPanel sessionId={sessionId} />}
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
    </>
  );
  if (choosing) {
    return (
      <MakeupPage session={session}>
        <StudentRemedyPanel sessionId={sessionId} />
        {panels}
      </MakeupPage>
    );
  }
  return (
    <PreSessionScreen
      counterpartyRole="teacher"
      roomRoute={STUDENT_ROOM_ROUTE}
      enrollment={enrollment}
      pastRoute={(past) => ({
        pathname: PAST_SESSION_ROUTE,
        params: { id: past.enrollmentId, session: past.sessionId },
      })}
    >
      {panels}
    </PreSessionScreen>
  );
}

function MakeupPage({
  session,
  children,
}: {
  readonly session: SessionsGetOutput;
  readonly children: ReactNode;
}) {
  const t = useT();
  const teacherName = useTeacherName();
  return (
    <StackScreen
      header={
        <NavHeader
          title={t('student.makeupTimes.page')}
          back={{ kind: 'back', onPress: () => router.back() }}
          trailing={
            <ReportEntry
              target={{
                userId: session.counterparty.userId,
                role: 'teacher',
                name: teacherName({
                  displayNameOrNull: session.counterparty.displayName,
                  deleted: session.counterparty.deleted,
                }),
                place: { context: 'session', sessionId: session.sessionId },
              }}
            />
          }
        />
      }
    >
      {children}
    </StackScreen>
  );
}
