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
// with the certificate-name sheet while it awaits the name (`IjazahRequestPanel`); and, once the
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
import type { EnrollmentsGetOutput, ListedSession } from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import { router, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import {
  Avatar,
  Badge,
  Card,
  List,
  ListRow,
  NavHeader,
  Section,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters, weekdayIn } from '../../../../lib/formatters';
import { initialsOf } from '../../../shared/account';
import { PostponePanel, PostponementLine } from '../../../shared/postponement';
import { useAskForPush } from '../../../shared/push';
import { StackScreen } from '../../../shared/screen';
import { LoadError, NotLoaded, OfflineNotice } from '../../../shared/states';
import { ChatEntry } from '../../chat';
import { PayReminder, ProgrammePanel } from '../../programme';
import { RemedyStatusLine } from '../../remedies';
import { STUDENT_PRE_SESSION_ROUTE } from '../../sessions/api';
import { useOnline } from '../../../../lib/online';
import { avatarNameOf, usePartyName } from '../../../../lib/party';
import { enrollmentQueryKey, isAwaitingPayment, useEnrollment } from '../api';
import { ComplaintPanel } from '../components/ComplaintPanel';
import { ConfirmingNotice } from '../components/ConfirmingNotice';
import { EnrollmentTimes } from '../components/EnrollmentTimes';
import { EndedByAdmin } from '../components/EndedByAdmin';
import { EnrollmentStatusBadge, PackageLine, SessionCounts } from '../components/EnrollmentCard';
import { IjazahRequestPanel } from '../components/IjazahRequestPanel';
import { NextMonthSection } from '../components/NextMonthSection';
import { PendingOrderBadge } from '../components/PendingOrderBadge';
import { SessionWhen, zonesOf } from '../components/SessionWhen';
import { TimeRequestCard } from '../components/TimeRequestCard';
import { useConfirmingSchedule, useScheduledRead } from '../confirming';
import { useOrderStates } from '../order-state';
import { useTimeRequest } from '../time-requests';
import { NOT_HELD_AGREED, SESSION_STATUS } from '../status';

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
  useAskForPush(read.data !== undefined);
  const header = (
    <NavHeader
      title={t('student.enrollmentDetail.title')}
      back={{ kind: 'back', onPress: () => router.back() }}
    />
  );
  if (read.data === undefined || zone === undefined) {
    return (
      <StackScreen header={header}>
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
  const shown = read.data;
  return (
    <StackScreen header={header}>
      <OfflineNotice onRetry={retry} />
      {failed && online ? (
        <LoadError error={read.error ?? orders.error([enrollmentId])} onRetry={retry} />
      ) : null}
      <Overview
        enrollment={shown}
        zone={zone}
        pendingBadge={
          isAwaitingPayment(shown) ? (
            <PendingOrderBadge
              enrollmentId={shown.enrollmentId}
              everyMs={schedule.everyMs}
              onReport={orders.report}
            />
          ) : undefined
        }
      />
      {read.over && isAwaitingPayment(shown) && orders.isConfirming(shown.enrollmentId) ? (
        <ConfirmingNotice enrollmentId={shown.enrollmentId} onCheckAgain={read.retry} />
      ) : null}
      <ProgrammePart enrollment={shown} zone={zone} />
      {shown.programme !== undefined && shown.status === 'confirmed' ? (
        <>
          <TimeRequestCard enrollmentId={shown.enrollmentId} zone={zone} />
          <NextMonthSection enrollmentId={shown.enrollmentId} zone={zone} />
        </>
      ) : null}
      <IjazahRequestPanel enrollment={shown} />
      <ComplaintPanel enrollment={shown} />
      <PostponePanel enrollment={shown} />
      <ChatEntry enrollmentId={shown.enrollmentId} status={shown.status} />
      {shown.sessions.length === 0 ? null : (
        <Section title={t('student.enrollmentDetail.sessions')}>
          <List>
            {shown.sessions.map((session) => (
              <SessionRow key={session.sessionId} session={session} zone={zone} />
            ))}
          </List>
        </Section>
      )}
    </StackScreen>
  );
}

function Overview({
  enrollment,
  zone,
  pendingBadge,
}: {
  readonly enrollment: EnrollmentsGetOutput;
  readonly zone: string;
  readonly pendingBadge: ReactNode;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const partyName = usePartyName();
  const { last } = enrollment;
  // The weekly time is the slot's, read on the next session, else the last.
  const weekly = enrollment.next ?? last;
  const weeklyLine =
    weekly === undefined ? null : (
      <View style={{ gap: tokens.space['1'] }}>
        {zonesOf(weekly, zone).map((shownIn) => (
          <Text key={shownIn} variant="callout" tone="muted">
            {t('student.enrollmentDetail.weekly', {
              weekday: format.weekday(weekdayIn(weekly.startsAt, shownIn)),
              time: format.time(weekly.startsAt, shownIn),
              city: cityOf(shownIn, locale) ?? shownIn,
            })}
          </Text>
        ))}
      </View>
    );
  return (
    <Card variant="surface">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space['3'] }}>
        <Avatar initials={initialsOf(avatarNameOf(enrollment.teacher))} size="lg" />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="headline">{partyName(enrollment.teacher, 'teacher')}</Text>
        </View>
        <EnrollmentStatusBadge
          status={enrollment.status}
          paused={enrollment.paused}
          pending={pendingBadge}
        />
      </View>
      <EndedByAdmin endedByAdmin={enrollment.endedByAdmin} />
      <PayReminder programme={enrollment.programme} zone={zone} />
      <PackageLine summary={enrollment.summary} />
      {enrollment.programme === undefined ? (
        weeklyLine
      ) : (
        <EnrollmentTimes
          enrollmentId={enrollment.enrollmentId}
          zone={zone}
          teacherZone={weekly?.timezone}
          sessions={enrollment.sessions}
          swappable={enrollment.status === 'confirmed'}
          fallback={weeklyLine}
        />
      )}
      {last === undefined ? null : (
        <Text variant="callout">
          {t('student.enrollmentDetail.progressUntil', {
            done: enrollment.completed,
            total: enrollment.summary.sessionCount,
            date: format.date(last.startsAt, zone),
          })}
        </Text>
      )}
      <SessionCounts item={enrollment} />
    </Card>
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
      zone={zone}
      weeklyTimes={weeklyTimes === 0 ? undefined : weeklyTimes}
    />
  );
}

/** «الجلسة {n} · {date}», its time in both zones, and its status's badge. */
function SessionRow({ session, zone }: { readonly session: ListedSession; readonly zone: string }) {
  const t = useT();
  const format = useFormatters();
  const badge = session.notHeldAgreed === true ? NOT_HELD_AGREED : SESSION_STATUS[session.status];
  return (
    <ListRow
      label={
        <View style={{ gap: tokens.space['1'] }}>
          <Text weight="medium">
            {t('student.enrollmentDetail.session.labelled', {
              n: session.sequenceNumber,
              date: format.date(session.startsAt, zone),
            })}
          </Text>
          <SessionWhen session={session} zone={zone} />
          {session.pendingCancellation ? (
            <Text variant="caption" tone="warning">
              {t('session.cancellation.row.pending')}
            </Text>
          ) : null}
          <PostponementLine postponement={session.postponement} viewer="student" />
          <RemedyStatusLine status={session.remedyStatus} />
        </View>
      }
      trailing={<Badge label={t(badge.label)} tone={badge.tone} />}
      onPress={() =>
        router.push({ pathname: STUDENT_PRE_SESSION_ROUTE, params: { id: session.sessionId } })
      }
    />
  );
}
