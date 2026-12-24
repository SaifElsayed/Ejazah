// T050 (FR-390, FR-393, FR-383, FR-384; screens.md §6 `EnrollmentDetail`, `SessionStates`): one
// enrollment and its sessions. The teacher (the name's initial in the avatar, no photo), the
// package with its track, the status, the weekly time in the student's zone and the teacher's, the
// sessions held of the package's count and the day it runs until, the upcoming, completed and
// remaining sessions (FR-392); then every session by number, its day and time in both zones and its
// status's badge. One awaiting payment says what its last order says (`PendingOrderBadge`): a
// Confirming one is read on FR-383's schedule and, once the window ends unconfirmed, says FR-384's
// message. Drawn only on an answer read since the screen opened. The
// back arrow returns where it was opened from (the tab or the home). Each session's status after
// settlement is its badge (004:T020, FR-495): a disputed session reads «محل نزاع», the outcome
// frozen beside it never answered nor drawn (R-308); the sessions are keyed by their id. A session
// with a pending cancellation request says so on its row (004:T041, FR-495). On a confirmed
// enrollment, the complaint of the teacher's absence (004:T042, FR-452; `ComplaintPanel`).
// 004:T043 (FR-495): a session owing a remedy says where it stands under its time (`remedies/`).
// 004:T074 (FR-506): a paused enrollment reads «متوقف مؤقتًا», with no reason, in place of its
// status; the server answers it with no session, so none is drawn.
// 004:T083 (FR-514): one an administrator ended says so under the teacher, followed by its reason
// (`EndedByAdmin`).
// 005:T020 (FR-602, FR-607, FR-608, FR-623): the enrollment's ijazah request as the student reads it,
// with the way to the name's page while it awaits the name (`IjazahRequestPanel`); and, once the
// enrollment is read, the push permission asked (`useAskForPush`, never at sign-in).
// 003:T112 (SRS FR-POSTPONE-1 to FR-POSTPONE-5, DEC-90): on a confirmed enrollment, the postponement
// of the student's coming week (`PostponePanel`); a postponed session says who postponed it and why
// under its time (`PostponementLine`).
// 006:T019 (FR-706 to FR-726): a programme's enrollment, marked by the server (`programme`), shows
// its programme read from `programme.get` (`ProgrammePanel`), and from `payReminderFrom` the reminder
// «ادفع قبل {date} {time}» under the teacher (`PayReminder`, FR-708).
// 006:T043 (B-MW lane f; FR-774 to FR-786): on a confirmed programme's enrollment, its open time request
// (`TimeRequestCard`) and the «الشهر القادم» section while the server shows it (`NextMonthSection`).
// 006:T043 round 4 (Q-f1, Q-f4, Q-f5; owner-decisions §H 63): a programme's weekly times from
// `programme.timeRequests.get` in place of the one weekly line, with the swap on a confirmed one
// (`EnrollmentTimes`); their count N gives the student's offer its months split (`ProgrammePanel`).
// 003:T140 (SRS DEC-134; FR-390, FR-392 as amended; Q2 (a); the notes items 20, 21, 23 → 50و, 50ط, 56):
// the redesigned details, the layout the teacher's shares (`shared/enrollment-details`): the counts
// give way to one bar «{n} من {m}»; the two buttons «المحادثة» and «تغيير الموعد», the latter opening
// what develop offers (the next session's cancellation request on its page; on a confirmed programme
// the weekly times with their swap, shown in the card without it); at most 4 upcoming sessions and
// «كل الحلقات», each session by its day, never its stored number. The postpone button is gone (T138
// draws today's entry under the two buttons while its switch is on).
// 004:T090 (SRS DEC-132): «تغيير الموعد» opens the choice: «حلقة واحدة فقط», the next session's move
// request on its page, left out while the move request's switch is off (`useMoveRequestOn`), and «موعدك
// كل أسبوع» above the weekly times. 003:T138 (SRS DEC-132; FR-418): the postpone entry
// (`PostponePanel`) under the two buttons, only while its switch is on (`usePostponementOn`); a
// postponed session keeps its line whatever the switch says.
// 006:T049 (R4; SRS DEC-140; FR-795, FR-801): a programme's «ملاحظات التقييم» with its last edit, read
// only (`AssessmentNotes`); nothing while there is none or the administration hides it. 006:T050: the
// lapsed offer's «احجز من جديد» opens this enrollment's teacher's page.
// 006:T082 (SRS DEC-199): one the teacher did not go on with says its assessment's fee is reviewed
// (`AssessmentFeeReview`).
// `EnrollmentSessions` is «كل الحلقات» and, with a `session`, a past session that took place.
// 004:T105 (decision 6; M6), 002:T241: one whose room ended before it settled is «انتهت الحلقة»
// (`EndedSession`) while it is read again (`useSettling`), and stays so once «تمت»; settled as an absence,
// its past page; with no result, or still not after the window, its own page replaces this one.
// 002:T237 (diff B #24–#26, #31): a programme whose state has its own page (`programmePageOf`) opens
// it in place of the details: awaiting the offer (its held times, the assessment's day, and the link to
// «كل الحلقات»), the offer (with the pair's notes when edited since), or the offer not paid in time.
// 002:T238 (diff B #42 to #48): «حلقة واحدة فقط» opens «طلب نقل حلقة واحدة» over the details
// (`MoveOneSheet`), «موعدك كل أسبوع» the weekly change's sheet (`WeeklyChangeSheet`); the coming
// sessions' move requests show under the card (`MoveRequestStates`), and the teacher's weekly request
// opens its answer sheet.
// 002:T239 (diff B #39, #40, #52, #55, #64): «كل الحلقات» with its caption; a past session opens its page
// whatever its result (`hasPastPage`), titled by its day; an enrollment ended after a complaint says so
// in a banner with the note, in place of the administrator's line, and its row counts its sessions.
// 002:T266 (PR #185 r1): a time in one clock names no city, and in two the teacher's once (M11, M12); a
// closed complaint stands under the head card (m6); a state with its own page loads until
// `programme.get` is in (m11); an ended head keeps the track, then what was done and its last day (m16).
import type { EnrollmentsGetOutput, ListedSession } from '@ijazah/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import {
  Badge,
  Beside,
  Card,
  ListRow,
  NavHeader,
  PersonHead,
  Progress,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { openPage } from '../../../../lib/navigate';
import { initialOf } from '../../../shared/account';
import { chatReachable } from '../../../shared/chat';
import {
  AllSessions,
  DetailButtons,
  EndedSession,
  hasPastPage,
  PastSession,
  resultCount,
  SessionTime,
  UpcomingSessions,
  NotesCard,
} from '../../../shared/enrollment-details';
import {
  MoveOneSheet,
  MoveRequestStates,
  PostponementLine,
  PostponePanel,
  usePostponementOn,
} from '../../../shared/postponement';
import { usePackageName } from '../../../shared/packages';
import { useAskForPush } from '../../../shared/push';
import { useSettling } from '../../../shared/room';
import { StackScreen } from '../../../shared/screen';
import { useMoveRequestOn } from '../../../shared/sessions';
import { LoadError, NotLoaded, OfflineNotice } from '../../../shared/states';
import { STUDENT_CHAT_ROUTE } from '../../chat/api';
import {
  PayReminder,
  ProgrammePanel,
  ProgrammeScreen,
  AssessmentFeeReview,
  programmePageOf,
  useProgramme,
} from '../../programme';
import { RemedyStatusLine, StudentRemedyPanel } from '../../remedies';
import { STUDENT_PRE_SESSION_ROUTE } from '../../sessions/api';
import { useOnline } from '../../../../lib/online';
import { avatarNameOf, useTeacherName } from '../../../../lib/party';
import { ENROLLMENT_ROUTE, enrollmentQueryKey, isAwaitingPayment, useEnrollment } from '../api';
import {
  ComplaintContinued,
  ComplaintEnded,
  ComplaintPanel,
  useComplaintDecision,
} from '../components/ComplaintPanel';
import { ConfirmingNotice } from '../components/ConfirmingNotice';
import { EnrollmentTimes, WeeklySlot } from '../components/EnrollmentTimes';
import { EndedByAdmin } from '../components/EndedByAdmin';
import { EnrollmentStatusBadge, TRACK_LABEL } from '../components/EnrollmentCard';
import { IjazahRequestPanel } from '../components/IjazahRequestPanel';
import { NextMonthSection } from '../components/NextMonthSection';
import { PendingOrderBadge } from '../components/PendingOrderBadge';
import { SessionWhen } from '../components/SessionWhen';
import { TimeRequestCard } from '../components/TimeRequestCard';
import { useWeeklyChangeOpen, WeeklyChangeSheet } from '../components/WeeklyChangeSheet';
import { useConfirmingSchedule, useScheduledRead } from '../confirming';
import { useOrderStates } from '../order-state';
import { useTimeRequest } from '../time-requests';
import { NOT_HELD_AGREED, SESSION_STATUS } from '../status';

const TEACHER_PROFILE_ROUTE = '/(student)/discovery/[teacherId]';

/** 003:T140: «كل الحلقات», and a past session's page with its `session`. */
export const STUDENT_SESSIONS_ROUTE = '/(student)/enrollments/[id]/sessions';

/** The route's `id`, or '' when the link carries none. */
function useEnrollmentParam(): string {
  const params = useLocalSearchParams<{ id: string }>();
  return typeof params.id === 'string' ? params.id : '';
}

export function EnrollmentDetail() {
  const t = useT();
  const online = useOnline();
  const enrollmentId = useEnrollmentParam();
  const me = useMe();
  const schedule = useConfirmingSchedule();
  const enrollment = useEnrollment(enrollmentId, schedule.everyMs);
  const orders = useOrderStates();
  const read = useScheduledRead(
    schedule,
    enrollment,
    enrollmentQueryKey(enrollmentId),
    (answer) => isAwaitingPayment(answer) && orders.isConfirming(answer.enrollmentId),
  );
  const failed = read.failed || orders.failed([enrollmentId]);
  const retry = () => {
    read.retry();
    orders.retry();
  };
  const zone = me.data?.timezone;
  const postponementOn = usePostponementOn();
  useAskForPush(read.data !== undefined);
  const programmeRead = useProgramme(enrollmentId, read.data?.programme !== undefined);
  const programme = programmeRead.data;
  const teacherName = useTeacherName();
  const decision = useComplaintDecision(enrollmentId).data?.decision;
  const state = read.data?.programme?.state;
  const header = (
    <NavHeader
      title={
        state === 'offered'
          ? t('programme.student.offer.title', { gender: me.data?.gender ?? 'male' })
          : t('student.enrollmentDetail.title')
      }
      back={{ kind: 'back', onPress: () => router.back() }}
    />
  );
  if (read.data === undefined || zone === undefined) {
    return (
      <StackScreen pull header={header}>
        <NotLoaded
          failed={read.failed || me.isError || enrollmentId === ''}
          error={read.error ?? me.error}
          onRetry={() => {
            read.retry();
            if (me.isError) void me.refetch();
          }}
        />
      </StackScreen>
    );
  }
  // The state's own page or the details: which one is known only once `programme.get` is in.
  if (
    state !== undefined &&
    state !== 'active' &&
    state !== 'paused' &&
    programmeRead.isPending &&
    online
  ) {
    return (
      <StackScreen pull header={header}>
        <NotLoaded failed={false} onRetry={() => void programmeRead.refetch()} />
      </StackScreen>
    );
  }
  const shown = read.data;
  // A session of the enrollment, which carries the teacher's zone the weekly times are in.
  const clock = shown.next ?? shown.last;
  const complaintNote =
    decision?.outcome === 'ended' && shown.status !== 'confirmed' ? decision.note : undefined;
  const page =
    shown.programme === undefined || programme === undefined ? null : programmePageOf(programme);
  if (page !== null && programme !== undefined) {
    return <ProgrammePage page={page} enrollment={shown} programme={programme} zone={zone} />;
  }
  return (
    <StackScreen pull header={header}>
      <OfflineNotice onRetry={retry} />
      {failed && online ? (
        <LoadError error={read.error ?? orders.error([enrollmentId])} onRetry={retry} />
      ) : null}
      <Overview
        enrollment={shown}
        zone={zone}
        complaintNote={complaintNote}
        pendingBadge={
          isAwaitingPayment(shown) ? (
            <PendingOrderBadge
              enrollmentId={shown.enrollmentId}
              everyMs={schedule.everyMs}
              onReport={orders.report}
            />
          ) : undefined
        }
      >
        <Buttons enrollment={shown} zone={zone} />
      </Overview>
      {complaintNote === undefined ? null : <ComplaintEnded note={complaintNote} />}
      {decision?.outcome === 'continued' ? <ComplaintContinued note={decision.note} /> : null}
      {read.over && isAwaitingPayment(shown) && orders.isConfirming(shown.enrollmentId) ? (
        <ConfirmingNotice enrollmentId={shown.enrollmentId} onCheckAgain={read.retry} />
      ) : null}
      {shown.status === 'confirmed' ? (
        <MoveRequestStates
          sessions={shown.sessions}
          next={shown.next}
          viewer="student"
          zone={zone}
        />
      ) : null}
      <ProgrammePart enrollment={shown} zone={zone} />
      <AssessmentFeeReview review={programme?.feeReview} />
      {shown.programme !== undefined && shown.status === 'confirmed' ? (
        <>
          <TimeRequestCard
            enrollmentId={shown.enrollmentId}
            zone={zone}
            clock={clock}
            name={teacherName(shown.teacher)}
          />
          <NextMonthSection enrollmentId={shown.enrollmentId} zone={zone} clock={clock} />
        </>
      ) : null}
      {/* 002:T240 (frames st150 to st153): «الإجازة» under the enrollment's card. */}
      <IjazahRequestPanel enrollment={shown} zone={zone} />
      {postponementOn ? <PostponePanel enrollment={shown} /> : null}
      <AssessmentNotes enrollment={shown} zone={zone} />
      <UpcomingSessions
        sessions={shown.sessions}
        next={shown.next}
        {...(shown.status === 'confirmed' || isAwaitingPayment(shown)
          ? {}
          : { count: resultCount(shown.sessions) })}
        renderRow={(session) => (
          <SessionRow
            key={session.sessionId}
            enrollmentId={shown.enrollmentId}
            next={shown.next}
            session={session}
            zone={zone}
          />
        )}
        onAll={() =>
          openPage({ pathname: STUDENT_SESSIONS_ROUTE, params: { id: shown.enrollmentId } })
        }
      />
      <ComplaintPanel enrollment={shown} />
    </StackScreen>
  );
}

/** Opens the enrollment's chat; undefined while it cannot be reached. */
function chatOf({ enrollmentId, status }: EnrollmentsGetOutput): (() => void) | undefined {
  if (!chatReachable(status)) return undefined;
  return () => openPage({ pathname: STUDENT_CHAT_ROUTE, params: { id: enrollmentId } });
}

/**
 * «المحادثة» while the chat is reached, and «تغيير الموعد» on a confirmed enrollment not paused: the
 * next session's move request while its switch is on and, on a programme, the weekly times with their
 * swap.
 */
function Buttons({
  enrollment,
  zone,
}: {
  readonly enrollment: EnrollmentsGetOutput;
  readonly zone: string;
}) {
  const moveOn = useMoveRequestOn();
  const weeklyOpen = useWeeklyChangeOpen(enrollment.enrollmentId);
  const [moving, setMoving] = useState(false);
  const [weekly, setWeekly] = useState(false);
  const { next } = enrollment;
  const confirmed = enrollment.status === 'confirmed' && enrollment.paused !== true;
  return (
    <>
      <DetailButtons
        onChat={chatOf(enrollment)}
        change={{
          ...(confirmed && moveOn && next !== undefined
            ? {
                moveOne: { onPress: () => setMoving(true) },
              }
            : {}),
          ...(confirmed && enrollment.programme !== undefined && weeklyOpen
            ? { weekly: { onPress: () => setWeekly(true) } }
            : {}),
        }}
      />
      {weekly ? (
        <WeeklyChangeSheet
          enrollmentId={enrollment.enrollmentId}
          zone={zone}
          clock={next ?? enrollment.last}
          onClose={() => setWeekly(false)}
        />
      ) : null}
      {moving ? (
        <MoveOneSheet
          enrollmentId={enrollment.enrollmentId}
          sessions={enrollment.sessions}
          next={next}
          viewer="student"
          zone={zone}
          onClose={() => setMoving(false)}
        />
      ) : null}
    </>
  );
}

function Overview({
  enrollment,
  zone,
  complaintNote,
  pendingBadge,
  children,
}: {
  readonly enrollment: EnrollmentsGetOutput;
  readonly zone: string;
  /** 002:T239 (st135): the note of the complaint that ended it, said by its own banner. */
  readonly complaintNote: string | undefined;
  readonly pendingBadge: ReactNode;
  /** «المحادثة» and «تغيير الموعد», at the card's foot (002:T258). */
  readonly children: ReactNode;
}) {
  const t = useT();
  const format = useFormatters();
  const teacherName = useTeacherName();
  const packageName = usePackageName();
  const { last, summary } = enrollment;
  // The weekly time is the slot's, read on the next session, else the last.
  const weekly = enrollment.next ?? last;
  // T260 (st135): an ended one keeps only what was done: no weekly time, no bar.
  const over =
    enrollment.status !== 'confirmed' && !enrollment.paused && !isAwaitingPayment(enrollment);
  // One ended after a complaint keeps its own head (st135).
  const ended = over && complaintNote === undefined;
  const weeklyLine =
    weekly === undefined ? null : (
      <View style={{ gap: tokens.space['1'] }}>
        <WeeklySlot session={weekly} zone={zone} />
      </View>
    );
  return (
    <Card variant="surface">
      <PersonHead
        initials={initialOf(avatarNameOf(enrollment.teacher))}
        name={teacherName(enrollment.teacher)}
        line={t('common.format.packageFull', {
          subject: packageName(summary),
          count: summary.sessionCount,
          minutes: summary.sessionDurationMinutes,
        })}
        badge={
          (enrollment.status === 'confirmed' && !enrollment.paused) || ended ? (
            // A running one says its track, as the design draws it, and an ended one, whose status is
            // beside what was done; every other, its status.
            <Badge
              label={t(TRACK_LABEL[summary.track])}
              tone={summary.track === 'ijazah_track' ? 'accent' : 'neutral'}
            />
          ) : complaintNote === undefined ? (
            <EnrollmentStatusBadge
              status={enrollment.status}
              paused={enrollment.paused}
              pending={pendingBadge}
            />
          ) : (
            <Badge label={t('status.enrollment.ended')} tone="neutral" pill={false} />
          )
        }
      />
      {complaintNote === undefined ? (
        <EndedByAdmin endedByAdmin={enrollment.endedByAdmin} />
      ) : enrollment.endedByAdmin === undefined ||
        enrollment.endedByAdmin.reason === complaintNote ? null : (
        <Text variant="callout" tone="muted">
          {enrollment.endedByAdmin.reason}
        </Text>
      )}
      <PayReminder programme={enrollment.programme} zone={zone} />
      {over ? null : enrollment.programme === undefined ? (
        weeklyLine
      ) : (
        <EnrollmentTimes
          enrollmentId={enrollment.enrollmentId}
          zone={zone}
          clock={weekly}
          sessions={enrollment.sessions}
          fallback={weeklyLine}
        />
      )}
      {ended ? (
        <EndedLine enrollment={enrollment} zone={zone} />
      ) : (
        <View style={{ gap: tokens.space['2'] }}>
          <Beside
            end={
              last === undefined || enrollment.status !== 'confirmed' ? undefined : (
                <Text variant="caption" tone="muted">
                  {t('student.enrollments.card.until', { date: format.date(last.startsAt, zone) })}
                </Text>
              )
            }
          >
            <Text variant="caption" tone="muted">
              {t(
                complaintNote === undefined
                  ? 'student.enrollments.card.done'
                  : 'student.enrollmentDetail.endedProgress',
                { done: enrollment.completed, total: summary.sessionCount },
              )}
            </Text>
          </Beside>
          {over ? null : (
            <Progress done={enrollment.completed} total={summary.sessionCount} segments={false} />
          )}
        </View>
      )}
      {children}
    </Card>
  );
}

/** 002:T266 (frames st152 to st155): «انتهى», or how it ended, then what was held and its last day. */
function EndedLine({
  enrollment,
  zone,
}: {
  readonly enrollment: EnrollmentsGetOutput;
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  const held = enrollment.sessions.findLast(({ counts, status }) => counts ?? status === 'done');
  const total = enrollment.summary.sessionCount;
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: tokens.space['2'],
      }}
    >
      {enrollment.status === 'completed' ? (
        <Badge label={t('status.enrollment.ended')} tone="neutral" pill={false} />
      ) : (
        <EnrollmentStatusBadge status={enrollment.status} paused={false} />
      )}
      <Text variant="callout">
        {held === undefined
          ? t('student.enrollments.card.done', { done: enrollment.completed, total })
          : t('student.enrollmentDetail.ended', {
              done: enrollment.completed,
              total,
              date: format.date(held.startsAt, zone),
            })}
      </Text>
    </View>
  );
}

/** 002:T237: the programme state's own page, with the enrollment's teacher, track and held times. */
function ProgrammePage({
  page,
  enrollment,
  programme,
  zone,
}: {
  readonly page: Parameters<typeof ProgrammeScreen>[0]['page'];
  readonly enrollment: EnrollmentsGetOutput;
  readonly programme: Parameters<typeof ProgrammeScreen>[0]['programme'];
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  const teacherName = useTeacherName();
  const times = useTimeRequest(enrollment.enrollmentId, true).data?.times?.filter(
    ({ heldUntil }) => heldUntil === null,
  );
  // The assessment as it ended, a make-up after the one it stands for.
  const taken = enrollment.sessions.findLast(
    ({ status }) => status === 'done' || status === 'student_no_show',
  );
  return (
    <ProgrammeScreen
      page={page}
      enrollmentId={enrollment.enrollmentId}
      programme={programme}
      zone={zone}
      weeklyTimes={times === undefined || times.length === 0 ? undefined : times.length}
      person={{
        name: teacherName(enrollment.teacher),
        initials: initialOf(avatarNameOf(enrollment.teacher)),
        track: t(TRACK_LABEL[enrollment.summary.track]),
      }}
      reserved={(times ?? []).map((time) =>
        t('common.format.weekdayTime', {
          weekday: format.weekday(time.dayOfWeek),
          time: format.wallClock(time.startTimeLocal),
        }),
      )}
      assessment={
        taken === undefined
          ? null
          : { startsAt: taken.startsAt, missed: taken.status === 'student_no_show' }
      }
      clock={enrollment.next ?? enrollment.last}
      onChat={chatOf(enrollment)}
      more={
        page === 'offer' ? (
          // 006:T049: the pair's notes as the teacher last edited them, when they differ from the offer's.
          <AssessmentNotes enrollment={enrollment} zone={zone} />
        ) : (
          <UpcomingSessions
            sessions={enrollment.sessions}
            next={enrollment.next}
            renderRow={(session) => (
              <SessionRow
                key={session.sessionId}
                enrollmentId={enrollment.enrollmentId}
                next={enrollment.next}
                session={session}
                zone={zone}
              />
            )}
            onAll={() =>
              openPage({
                pathname: STUDENT_SESSIONS_ROUTE,
                params: { id: enrollment.enrollmentId },
              })
            }
          />
        )
      }
      onBack={() => router.back()}
      onBookAgain={() =>
        openPage({
          pathname: TEACHER_PROFILE_ROUTE,
          params: { teacherId: enrollment.teacher.teacherId },
        })
      }
    />
  );
}

/** The programme, its offer's months split by the enrollment's current weekly times (Q-f4). */
function ProgrammePart({
  enrollment,
  zone,
}: {
  readonly enrollment: EnrollmentsGetOutput;
  readonly zone: string;
}) {
  const times = useTimeRequest(enrollment.enrollmentId, enrollment.programme !== undefined).data
    ?.times;
  const weeklyTimes = times?.filter(({ heldUntil }) => heldUntil === null).length;
  return (
    <ProgrammePanel
      enrollmentId={enrollment.enrollmentId}
      programme={enrollment.programme}
      track={enrollment.summary.track}
      zone={zone}
      weeklyTimes={weeklyTimes === 0 ? undefined : weeklyTimes}
      clock={enrollment.next ?? enrollment.last}
      onBookAgain={() =>
        openPage({
          pathname: TEACHER_PROFILE_ROUTE,
          params: { teacherId: enrollment.teacher.teacherId },
        })
      }
    />
  );
}

/**
 * 006:T049: the pair's notes on this track as they stand, when the teacher last wrote them, and that
 * the teacher writes them. Not drawn while the offer on this page shows the same text.
 */
function AssessmentNotes({
  enrollment,
  zone,
}: {
  readonly enrollment: EnrollmentsGetOutput;
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  const gender = useMe().data?.gender ?? 'male';
  const programme = useProgramme(enrollment.enrollmentId, enrollment.programme !== undefined).data;
  const notes = programme?.notes;
  if (programme === undefined || notes == null) return null;
  if (programme.state === 'offered' && programme.offer?.assessmentNotes === notes.text) return null;
  return (
    <NotesCard
      title={t('programme.student.offer.notes')}
      text={notes.text}
      edited={t('programme.notes.lastEdit', { date: format.date(notes.editedAt, zone) })}
      note={t('programme.notes.studentCaption', { gender })}
    />
  );
}

/**
 * A session by its day and time in both zones (never its stored number), its status's badge and its
 * lines; one with a result opens its past page (`hasPastPage`), every other its session's page.
 */
function SessionRow({
  enrollmentId,
  session,
  next,
  zone,
}: {
  readonly enrollmentId: string;
  readonly session: ListedSession;
  /** The enrollment's next session: the one still to come that says so (002:T258). */
  readonly next: ListedSession | undefined;
  readonly zone: string;
}) {
  const t = useT();
  const badge = session.notHeldAgreed === true ? NOT_HELD_AGREED : SESSION_STATUS[session.status];
  return (
    <ListRow
      label={
        <View style={{ gap: tokens.space['1'] }}>
          <SessionTime
            instant={session.startsAt}
            zone={zone}
            otherZone={session.timezone}
            next={session.sessionId === next?.sessionId}
          />
          {session.pendingCancellation ? (
            <Text variant="caption" tone="warning">
              {t('session.cancellation.row.pending')}
            </Text>
          ) : null}
          <PostponementLine postponement={session.postponement} viewer="student" />
          <RemedyStatusLine status={session.remedyStatus} />
        </View>
      }
      trailing={
        session.status !== 'scheduled' ? (
          <Badge label={t(badge.label)} tone={badge.tone} pill={false} />
        ) : session.sessionId === next?.sessionId ? (
          <Badge label={t('common.enrollmentDetails.upcoming')} tone="success" />
        ) : null
      }
      onPress={() =>
        hasPastPage(session, 'student')
          ? openPage({
              pathname: STUDENT_SESSIONS_ROUTE,
              params: { id: enrollmentId, session: session.sessionId },
            })
          : openPage({ pathname: STUDENT_PRE_SESSION_ROUTE, params: { id: session.sessionId } })
      }
    />
  );
}

/**
 * 003:T140: «كل الحلقات» («القادمة», «السابقة»), and with the route's `session`, that past session's
 * page: «تمت», its length, the time attended and when the window to object closed.
 */
export function EnrollmentSessions() {
  const t = useT();
  const enrollmentId = useEnrollmentParam();
  const params = useLocalSearchParams<{ session?: string }>();
  const me = useMe();
  const enrollment = useEnrollment(enrollmentId, false);
  const format = useFormatters();
  const packageName = usePackageName();
  const teacherName = useTeacherName();
  const zone = me.data?.timezone;
  const asked = typeof params.session === 'string' ? params.session : undefined;
  const past = enrollment.data?.sessions.find(
    (session) => session.sessionId === asked && hasPastPage(session, 'student'),
  );
  const listed = enrollment.data?.sessions.find((session) => session.sessionId === asked);
  const settling = useSettling(
    asked ?? '',
    listed?.status === 'scheduled',
    () => void enrollment.refetch(),
  );
  const toItsPage = listed !== undefined && !hasPastPage(listed, 'student') && !settling;
  useEffect(() => {
    if (toItsPage) {
      router.replace({ pathname: STUDENT_PRE_SESSION_ROUTE, params: { id: listed.sessionId } });
    }
  }, [toItsPage]);
  const header = (
    <NavHeader
      title={
        past !== undefined && zone !== undefined
          ? format.weekdayDate(past.startsAt, zone)
          : t(
              asked === undefined
                ? 'common.enrollmentDetails.allSessions'
                : 'common.enrollmentDetails.pastSession',
            )
      }
      back={{ kind: 'back', onPress: () => router.back() }}
    />
  );
  // 002:T241: a session opened from its room keeps «انتهت الحلقة» once it settled as «تمت».
  const fromRoom = useRef(false);
  if (settling) fromRoom.current = true;
  const ended = settling || (fromRoom.current && past?.status === 'done') ? listed : undefined;
  if (enrollment.data !== undefined && zone !== undefined && ended !== undefined) {
    const of = enrollment.data;
    const badge = SESSION_STATUS[ended.status];
    return (
      <EndedSession
        session={ended}
        sessions={of.sessions}
        zone={zone}
        who={teacherName(of.teacher)}
        subject={packageName(of.summary)}
        sessionCount={of.summary.sessionCount}
        minutes={of.summary.sessionDurationMinutes}
        when={<SessionWhen session={ended} zone={zone} />}
        badge={<Badge label={t(badge.label)} tone={badge.tone} pill={false} />}
        settling={settling}
        viewer="student"
        onBack={() =>
          router.dismissTo({
            pathname: ENROLLMENT_ROUTE,
            params: { id: enrollmentId },
          })
        }
      />
    );
  }
  if (enrollment.data === undefined || zone === undefined || (asked !== undefined && !past)) {
    return (
      <StackScreen pull header={header}>
        <NotLoaded
          failed={
            enrollment.isError ||
            me.isError ||
            enrollmentId === '' ||
            (enrollment.data !== undefined && asked !== undefined && !toItsPage)
          }
          error={enrollment.error ?? me.error}
          onRetry={() => {
            void enrollment.refetch();
            if (me.isError) void me.refetch();
          }}
        />
      </StackScreen>
    );
  }
  if (past !== undefined) {
    const badge = SESSION_STATUS[past.status];
    return (
      <StackScreen pull header={header}>
        <PastSession
          session={past}
          zone={zone}
          who={teacherName(enrollment.data.teacher)}
          when={<SessionWhen session={past} zone={zone} />}
          badge={<Badge label={t(badge.label)} tone={badge.tone} pill={false} />}
          minutes={enrollment.data.summary.sessionDurationMinutes}
          viewer="student"
        >
          <StudentRemedyPanel sessionId={past.sessionId} />
        </PastSession>
      </StackScreen>
    );
  }
  const shown = enrollment.data;
  return (
    <AllSessions
      header={header}
      sessions={shown.sessions}
      next={shown.next}
      caption={{
        subject: packageName(shown.summary),
        who: teacherName(shown.teacher),
        sessions: shown.summary.sessionCount,
      }}
      renderRow={(session) => (
        <SessionRow
          key={session.sessionId}
          enrollmentId={shown.enrollmentId}
          next={shown.next}
          session={session}
          zone={zone}
        />
      )}
    />
  );
}
