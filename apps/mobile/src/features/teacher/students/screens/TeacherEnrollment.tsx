// T051 (FR-391, FR-393, FR-392; screens.md §14): one of the teacher's enrollments, read by
// `teacher.students.get`. The card: the student by initial and name, the package line, the status
// and the track, whose accent badge is the ijazah track's state as far as this phase has data (its
// card and request are Phase 4's); what is done and what is to come, derived by the server; the
// weekly time as the slot holds it, in the sessions' zone with its city, until the last session, or
// from the first to the last once ended; and when the teacher's zone is now another, the next
// session there (ADR 0009 D5). Then the sessions by number (`session-rows.ts`), keyed by their id,
// each with its status after settlement (004:T020, FR-495): a disputed session reads «محل نزاع»,
// the outcome frozen beside it never answered nor drawn (R-308); a session with a pending
// cancellation request says so on its own row (004:T041, FR-495). It decides only on
// what it read since it opened (`shared/states/fresh.ts`). A link with no enrollment id is never read:
// it draws the load error, as the student's detail does, and its retry sends nothing (T091).
// Phase 3's parts are not drawn: the report, the no-show tile and banner, the
// cancellation and every session's sub-line. 004:T044 (FR-495): a session owing a remedy says where
// it stands under its row (`TeacherRemedyStatusLine`), the row its own (`session-rows.ts`).
// 004:T074 (FR-506): a paused enrollment reads «متوقف مؤقتًا», with no reason, in place of its
// status; the server answers it with no session, so none is drawn.
// 004:T083 (FR-514): one an administrator ended says so under the student, followed by its reason
// (`EndedByAdmin`).
// 005:T019 (FR-603, FR-608): an ijazah-track enrollment draws its ijazah under the chat's entry: the
// request's status and the way to its page (`IjazahRequestCard`), read again on the live channel's signal.
// 003:T112 (SRS FR-POSTPONE-1 to FR-POSTPONE-5, DEC-90): on a confirmed enrollment, the postponement
// of the teacher's coming week (`PostponePanel`); a postponed session says who postponed it and why
// on its row (`PostponementLine`).
// 006:T020 (FR-705, FR-706b, FR-723, FR-726; B-P4's conflict check, Q-3 (a)): an enrollment the
// read marks as a programme draws its panel beside the ijazah's (`TeacherProgrammePanel`): the offer
// after the delivered assessment, the months paid, «late since» and the stop request.
// 006:T030 (B-FA; FR-754's note of 2026-12-01; the owner's «لا انا عايز زر التجديد يكون لكل اشتراك»): a
// recitation programme's enrollment draws its own renewal switch under the panel (`RenewalSwitch`).
// 006:T044 (B-MW lane f; FR-779, FR-782, FR-786): on a confirmed programme's enrollment, its open time
// request with the in-app mark and the answers (`TeacherTimeRequestCard`), and the student's removal
// for the next month (`NextMonthNotice`). 006:T044 round 4 (Q-f1, Q-f5): the student's weekly times
// and the teacher's swap of one (`TeacherTimes`).
// 003:T140 (SRS DEC-134; FR-391, FR-392 as amended; Q2 (a); the notes items 20, 21, 23 → 50و, 50ط, 56):
// the redesigned details, the layout the student's shares (`shared/enrollment-details`): the tiles
// «تمت» and «القادمة» give way to one bar «{n} من {m}»; the two buttons «المحادثة» and «تغيير الموعد»,
// the latter opening what develop offers (the next session's cancellation request on its page; on a
// confirmed programme the student's weekly times with the swap, `TeacherTimes`); at most 4 upcoming
// sessions and «كل الحلقات», each session its own row by its day, never its stored number, so no range
// folds them (`session-rows.ts` no longer draws this screen). The postpone button is gone (T138
// draws today's entry under the two buttons while its switch is on).
// 004:T090 (SRS DEC-132): «تغيير الموعد» opens the choice: «حلقة واحدة فقط», the next session's move
// request on its page, left out while the move request's switch is off (`useMoveRequestOn`), and «موعدك
// كل أسبوع» above the weekly times. 003:T138 (SRS DEC-132; FR-418): the postpone entry
// (`PostponePanel`) under the two buttons, only while its switch is on (`usePostponementOn`); a
// postponed session keeps its line whatever the switch says.
// R3 integration, the owner's six subject-name lines (a) (003:T135, FR-358 as amended): the package
// is named «إجازة برواية …» on the ijazah track when it names an ijazah of the list, else by its track.
// `TeacherEnrollmentSessions` is «كل الحلقات», the teacher's page new, and with a `session`, a past
// session that took place.
// 002:T238 (diff D #41 to #43): «حلقة واحدة فقط» opens «طلب نقل حلقة واحدة» over the details with the
// session to move (`MoveOneSheet`); the coming sessions' move requests show under the card
// (`MoveRequestStates`), the student's opening its answer sheet, as his weekly request does.
// «موعدك كل أسبوع» opens the weekly times (`TeacherTimes`) in their own sheet (st75's row).
// 002:T239 (diff B #57, #58; D #40): «كل الحلقات» with its caption; a past session opens its page whatever
// its result (`hasPastPage`), titled by its day.
// 002:T244 (diff D #22, #33; te25, te35, te36): the card as drawn: the track's badge alone while it runs
// («متوقف مؤقتًا» while paused), every weekly time, «تمت {n} من {m}» (the sessions consumed, as «طلابي»
// counts them) with «حتى {date}», the two buttons inside; once ended, «انتهى · تمت … · آخرها …». Under
// it the panels, the ijazah's row, the notes, «الحلقات القادمة», and the renewal last. The offer has its
// own page (`TeacherOffer`).
import type { ListedSession, TeacherStudentsGetOutput } from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import {
  Badge,
  Beside,
  Card,
  ListRow,
  NavHeader,
  PersonHead,
  Progress,
  Sheet,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters, weekdayIn } from '../../../../lib/formatters';
import { openPage } from '../../../../lib/navigate';
import { useOnline } from '../../../../lib/online';
import { avatarNameOf, usePartyName } from '../../../../lib/party';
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
} from '../../../shared/enrollment-details';
import { usePackageName } from '../../../shared/packages';
import {
  MoveOneSheet,
  MoveRequestStates,
  PostponementLine,
  PostponePanel,
  usePostponementOn,
} from '../../../shared/postponement';
import { useSettling } from '../../../shared/room';
import { ZoneLines } from '../../../shared/room/components/ZoneLines';
import { StackScreen } from '../../../shared/screen';
import { useMoveRequestOn } from '../../../shared/sessions';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { failedSinceMount, useAnsweredSinceMount } from '../../../shared/states/fresh';
import { TEACHER_CHAT_ROUTE } from '../../chat';
import { TrackBadge } from '../../packages';
import { TeacherAssessmentNotes, TeacherProgrammePanel } from '../../programme';
import { TeacherRemedyStatusLine } from '../../sessions';
import { TEACHER_PRE_SESSION_ROUTE } from '../../sessions/api';
import { enrollmentQueryKey, isEnrollmentId, useTeacherEnrollment } from '../api';
import { EnrollmentStatusBadge, SessionStatusBadge } from '../components/Badges';
import { DecidedComplaint } from '../components/DecidedComplaint';
import { EndedByAdmin } from '../components/EndedByAdmin';
import { IjazahRequestCard } from '../components/IjazahRequestCard';
import { NextMonthNotice } from '../components/NextMonthNotice';
import { RenewalSwitch } from '../components/RenewalSwitch';
import { initialOf } from '../../../shared/account';
import { TeacherTimeRequestCard } from '../components/TeacherTimeRequestCard';
import { TeacherTimes } from '../components/TeacherTimes';
import { useTeacherTimeRequest } from '../time-requests';
import { useInViewerZone } from '../zone';

export function TeacherEnrollment() {
  const t = useT();
  const online = useOnline();
  const params = useLocalSearchParams<{ enrollmentId: string }>();
  const enrollmentId = typeof params.enrollmentId === 'string' ? params.enrollmentId : '';
  const valid = isEnrollmentId(enrollmentId);
  const query = useTeacherEnrollment(enrollmentId);
  const answered = useAnsweredSinceMount(query, enrollmentQueryKey(enrollmentId));
  const failed = failedSinceMount(query, answered);
  const retry = () => {
    if (valid) void query.refetch();
  };
  const offlineCached = !answered && !failed && !online ? query.data : undefined;
  const enrollment = answered ? query.data : offlineCached;
  return (
    <StackScreen
      pull
      header={
        <NavHeader
          title={t('teacher.enrollment.title')}
          back={{ kind: 'back', onPress: () => router.back() }}
        />
      }
    >
      {offlineCached === undefined ? null : <OfflineNotice onRetry={retry} />}
      {enrollment === undefined ? (
        <NotLoaded failed={!valid || failed} error={query.error} onRetry={retry} />
      ) : (
        <EnrollmentBody enrollment={enrollment} />
      )}
    </StackScreen>
  );
}

/** 003:T140: «كل الحلقات», and a past session's page with its `session`. */
export const TEACHER_SESSIONS_ROUTE = '/(teacher)/students/[enrollmentId]/sessions';
/** 002:T241: the details «العودة إلى الاشتراك» returns to. */
export const TEACHER_ENROLLMENT_ROUTE = '/(teacher)/students/[enrollmentId]';

/** 002:T244: «عرض البرنامج» (`TeacherOffer`). */
export const TEACHER_OFFER_ROUTE = '/(teacher)/students/[enrollmentId]/offer';
export function openOffer(enrollmentId: string): void {
  openPage({ pathname: TEACHER_OFFER_ROUTE, params: { enrollmentId } });
}

function EnrollmentBody({ enrollment }: { readonly enrollment: TeacherStudentsGetOutput }) {
  const t = useT();
  const packageName = usePackageName();
  const partyName = usePartyName();
  const zone = useMe().data?.timezone ?? enrollment.sessions[0]?.timezone ?? 'UTC';
  const subscribed = enrollment.programme !== undefined && enrollment.status === 'confirmed';
  const postponementOn = usePostponementOn();
  const running = enrollment.status === 'confirmed';
  return (
    <>
      <Card>
        <PersonHead
          initials={initialOf(avatarNameOf(enrollment.student))}
          name={partyName(enrollment.student, 'student')}
          line={t('common.package.full', {
            subject: packageName(enrollment.summary),
            sessions: enrollment.summary.sessionCount,
            minutes: enrollment.summary.sessionDurationMinutes,
          })}
          badge={
            enrollment.paused ? (
              <EnrollmentStatusBadge status={enrollment.status} paused />
            ) : (
              <TrackBadge track={enrollment.summary.track} />
            )
          }
        />
        <EndedByAdmin endedByAdmin={enrollment.endedByAdmin} />
        {running ? (
          <>
            <Schedule enrollment={enrollment} subscribed={subscribed} />
            {enrollment.paused ? null : <Done enrollment={enrollment} />}
          </>
        ) : (
          <Ended enrollment={enrollment} />
        )}
        <Buttons enrollment={enrollment} zone={zone} subscribed={subscribed} />
      </Card>
      {postponementOn ? <PostponePanel enrollment={enrollment} /> : null}
      {running ? (
        <MoveRequestStates
          sessions={enrollment.sessions}
          next={enrollment.next}
          viewer="teacher"
          zone={zone}
        />
      ) : null}
      {/* R3 004:T095 (E10): the student's decided complaint of his absence, with the note. */}
      <DecidedComplaint enrollmentId={enrollment.enrollmentId} />
      <TeacherProgrammePanel
        enrollment={enrollment}
        onWriteOffer={() => openOffer(enrollment.enrollmentId)}
      />
      {subscribed ? (
        <>
          <TeacherTimeRequestCard
            enrollmentId={enrollment.enrollmentId}
            zone={zone}
            name={partyName(enrollment.student, 'student')}
          />
          <NextMonthNotice enrollmentId={enrollment.enrollmentId} />
        </>
      ) : null}
      <IjazahRequestCard enrollment={enrollment} />
      <TeacherAssessmentNotes enrollment={enrollment} />
      <UpcomingSessions
        sessions={enrollment.sessions}
        next={enrollment.next}
        renderRow={(session) => (
          <SessionLine
            key={session.sessionId}
            enrollmentId={enrollment.enrollmentId}
            next={enrollment.next}
            session={session}
            zone={zone}
          />
        )}
        onAll={() =>
          openPage({
            pathname: TEACHER_SESSIONS_ROUTE,
            params: { enrollmentId: enrollment.enrollmentId },
          })
        }
        {...(running ? {} : { count: resultCount(enrollment.sessions) })}
      />
      <RenewalSwitch enrollment={enrollment} />
    </>
  );
}

/** «تمت {n} من {m}» with «حتى {date}», its last session's, over the bar (`prog`). */
function Done({ enrollment }: { readonly enrollment: TeacherStudentsGetOutput }) {
  const t = useT();
  const format = useFormatters();
  const last = enrollment.sessions.at(-1);
  const total = enrollment.summary.sessionCount;
  return (
    <View style={{ gap: tokens.space['2'] }}>
      <Beside
        end={
          last === undefined ? undefined : (
            <Text variant="caption" tone="muted">
              {t('teacher.enrollment.until', { date: format.date(last.startsAt, last.timezone) })}
            </Text>
          )
        }
      >
        <Text variant="caption" tone="muted">
          {t('teacher.enrollment.done', { done: enrollment.completed, total })}
        </Text>
      </Beside>
      <Progress done={enrollment.completed} total={total} segments={false} />
    </View>
  );
}

/** te36: «انتهى» (or what ended it), what was held and the day of the last one held. */
function Ended({ enrollment }: { readonly enrollment: TeacherStudentsGetOutput }) {
  const t = useT();
  const format = useFormatters();
  const last = enrollment.sessions.findLast(({ counts, status }) => counts ?? status === 'done');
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
      ) : enrollment.paused ? null : (
        <EnrollmentStatusBadge status={enrollment.status} paused={false} />
      )}
      {last === undefined ? null : (
        <Text variant="callout">
          {t('teacher.enrollment.ended', {
            done: enrollment.completed,
            total: enrollment.summary.sessionCount,
            date: format.date(last.startsAt, last.timezone),
          })}
        </Text>
      )}
    </View>
  );
}

/**
 * «المحادثة» while the chat is reached, and «تغيير الموعد» on a confirmed enrollment not paused: the
 * next session's move request while its switch is on and, on a confirmed programme, the student's
 * weekly times with the swap (`TeacherTimes`).
 */
function Buttons({
  enrollment,
  zone,
  subscribed,
}: {
  readonly enrollment: TeacherStudentsGetOutput;
  readonly zone: string;
  readonly subscribed: boolean;
}) {
  const t = useT();
  const moveOn = useMoveRequestOn();
  const [moving, setMoving] = useState(false);
  const [weekly, setWeekly] = useState(false);
  const { next } = enrollment;
  const confirmed = enrollment.status === 'confirmed' && enrollment.paused !== true;
  return (
    <>
      <DetailButtons
        onChat={
          chatReachable(enrollment.status)
            ? () =>
                openPage({
                  pathname: TEACHER_CHAT_ROUTE,
                  params: { enrollmentId: enrollment.enrollmentId },
                })
            : undefined
        }
        change={{
          ...(confirmed && moveOn && next !== undefined
            ? {
                moveOne: { onPress: () => setMoving(true) },
              }
            : {}),
          ...(subscribed && enrollment.paused !== true
            ? {
                weekly: { onPress: () => setWeekly(true) },
              }
            : {}),
        }}
      />
      {weekly ? (
        // 002:T238 (st75): «موعدك كل أسبوع» opens the teacher's weekly times in their own sheet.
        <Sheet open onClose={() => setWeekly(false)} title={t('common.enrollmentDetails.weekly')}>
          <TeacherTimes
            enrollmentId={enrollment.enrollmentId}
            zone={zone}
            sessions={enrollment.sessions}
          />
        </Sheet>
      ) : null}
      {moving ? (
        <MoveOneSheet
          enrollmentId={enrollment.enrollmentId}
          sessions={enrollment.sessions}
          next={next}
          viewer="teacher"
          zone={zone}
          onClose={() => setMoving(false)}
        />
      ) : null}
    </>
  );
}

/**
 * Every weekly time, «السبت 6:00 م والثلاثاء 8:00 م», as the slot holds it: a programme's from its weekly
 * times (a replaced one still held is not one of them), another's from its first session. While the
 * sessions keep another zone than the teacher's, their city and the next session in his.
 */
function Schedule({
  enrollment,
  subscribed,
}: {
  readonly enrollment: TeacherStudentsGetOutput;
  readonly subscribed: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const inViewerZone = useInViewerZone();
  const viewerZone = useMe().data?.timezone;
  const weekly = useTeacherTimeRequest(enrollment.enrollmentId, subscribed).data?.times?.filter(
    ({ heldUntil }) => heldUntil === null,
  );
  const [first] = enrollment.sessions;
  const last = enrollment.sessions.at(-1);
  if (first === undefined || last === undefined) return null;
  const times =
    weekly === undefined || weekly.length === 0
      ? [
          {
            dayOfWeek: weekdayIn(first.startsAt, first.timezone),
            startTimeLocal: first.startTimeLocal,
          },
        ]
      : weekly;
  const line = times
    .map(({ dayOfWeek, startTimeLocal }) =>
      t('common.format.weekdayTime', {
        weekday: format.weekday(dayOfWeek),
        time: format.wallClock(startTimeLocal),
      }),
    )
    .reduce((list, next) => t('teacher.enrollment.timesJoin', { first: list, next }));
  const shown: ListedSession = enrollment.next ?? last;
  const elsewhere = inViewerZone(shown.startsAt, shown.timezone, viewerZone);
  return (
    <View style={{ gap: tokens.space['1'] }}>
      <Text variant="callout">{line}</Text>
      {elsewhere === null ? null : (
        <>
          <Text variant="caption" tone="muted">
            {t('common.format.timeZone', {
              city: cityOf(shown.timezone, locale) ?? shown.timezone,
            })}
          </Text>
          <Text variant="caption" tone="muted">
            {elsewhere}
          </Text>
        </>
      )}
    </View>
  );
}

/**
 * A session by its day and time in the session's zone and the teacher's (never its stored number),
 * its status's badge and its lines; one with a result opens its past page (`hasPastPage`), every other
 * its page.
 */
function SessionLine({
  enrollmentId,
  session,
  next,
  zone,
}: {
  readonly enrollmentId: string;
  readonly session: ListedSession;
  /** The enrollment's next session: the one still to come that says so (002:T258). */
  readonly next: ListedSession | undefined;
  /** The teacher's zone. */
  readonly zone: string;
}) {
  const t = useT();
  return (
    <ListRow
      label={
        <View style={{ gap: tokens.space['1'] }}>
          <SessionTime
            instant={session.startsAt}
            zone={session.timezone}
            otherZone={zone}
            next={session.sessionId === next?.sessionId}
          />
          {session.pendingCancellation ? (
            <Text variant="caption" tone="warning">
              {t('session.cancellation.row.pending')}
            </Text>
          ) : null}
          <PostponementLine postponement={session.postponement} viewer="teacher" />
          <TeacherRemedyStatusLine status={session.remedyStatus} />
        </View>
      }
      trailing={
        session.status !== 'scheduled' ? (
          <SessionStatusBadge status={session.status} notHeldAgreed={session.notHeldAgreed} />
        ) : session.sessionId === next?.sessionId ? (
          <Badge label={t('common.enrollmentDetails.upcoming')} tone="success" />
        ) : null
      }
      onPress={() =>
        hasPastPage(session, 'teacher')
          ? openPage({
              pathname: TEACHER_SESSIONS_ROUTE,
              params: { enrollmentId, session: session.sessionId },
            })
          : openPage({ pathname: TEACHER_PRE_SESSION_ROUTE, params: { id: session.sessionId } })
      }
    />
  );
}

/**
 * 003:T140: «كل الحلقات» («القادمة», «السابقة»), the teacher's page new, and with the route's
 * `session`, that past session's page: «تمت», its length, the time attended and when the window to
 * object closed.
 */
export function TeacherEnrollmentSessions() {
  const t = useT();
  const params = useLocalSearchParams<{ enrollmentId: string; session?: string }>();
  const enrollmentId = typeof params.enrollmentId === 'string' ? params.enrollmentId : '';
  const asked = typeof params.session === 'string' ? params.session : undefined;
  const query = useTeacherEnrollment(enrollmentId);
  const me = useMe();
  const format = useFormatters();
  const packageName = usePackageName();
  const partyName = usePartyName();
  const enrollment = query.data;
  const zone = me.data?.timezone;
  const past = enrollment?.sessions.find(
    (session) => session.sessionId === asked && hasPastPage(session, 'teacher'),
  );
  // 004:T105 (decision 6; M6): a session whose room ended before it settled, read again; settled as
  // anything but «تمت», or still not after the window, its own page replaces this one.
  const listed = enrollment?.sessions.find((session) => session.sessionId === asked);
  const settling = useSettling(
    asked ?? '',
    listed?.status === 'scheduled',
    () => void query.refetch(),
  );
  const toItsPage = listed !== undefined && !hasPastPage(listed, 'teacher') && !settling;
  useEffect(() => {
    if (toItsPage) {
      router.replace({ pathname: TEACHER_PRE_SESSION_ROUTE, params: { id: listed.sessionId } });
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
  if (enrollment !== undefined && zone !== undefined && ended !== undefined) {
    return (
      <EndedSession
        session={ended}
        sessions={enrollment.sessions}
        zone={zone}
        who={partyName(enrollment.student, 'student')}
        subject={packageName(enrollment.summary)}
        sessionCount={enrollment.summary.sessionCount}
        minutes={enrollment.summary.sessionDurationMinutes}
        when={<ZoneLines instant={ended.startsAt} sessionZone={ended.timezone} viewerZone={zone} />}
        badge={<SessionStatusBadge status={ended.status} />}
        settling={settling}
        viewer="teacher"
        onBack={() =>
          router.dismissTo({
            pathname: TEACHER_ENROLLMENT_ROUTE,
            params: { enrollmentId },
          })
        }
      />
    );
  }
  if (enrollment === undefined || zone === undefined || (asked !== undefined && !past)) {
    return (
      <StackScreen pull header={header}>
        <NotLoaded
          failed={
            query.isError ||
            me.isError ||
            !isEnrollmentId(enrollmentId) ||
            (enrollment !== undefined && asked !== undefined && !toItsPage)
          }
          error={query.error ?? me.error}
          onRetry={() => {
            if (isEnrollmentId(enrollmentId)) void query.refetch();
            if (me.isError) void me.refetch();
          }}
        />
      </StackScreen>
    );
  }
  if (past !== undefined) {
    return (
      <StackScreen pull header={header}>
        <PastSession
          session={past}
          zone={zone}
          who={partyName(enrollment.student, 'student')}
          when={<ZoneLines instant={past.startsAt} sessionZone={past.timezone} viewerZone={zone} />}
          badge={<SessionStatusBadge status={past.status} />}
          minutes={enrollment.summary.sessionDurationMinutes}
          viewer="teacher"
        />
      </StackScreen>
    );
  }
  return (
    <AllSessions
      header={header}
      sessions={enrollment.sessions}
      next={enrollment.next}
      caption={{
        subject: packageName(enrollment.summary),
        who: partyName(enrollment.student, 'student'),
        sessions: enrollment.summary.sessionCount,
      }}
      renderRow={(session) => (
        <SessionLine
          key={session.sessionId}
          enrollmentId={enrollment.enrollmentId}
          next={enrollment.next}
          session={session}
          zone={zone}
        />
      )}
    />
  );
}
