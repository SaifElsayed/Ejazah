// T051 (FR-391, FR-393; screens.md §14): «اليوم», the teacher's tab root, read by `teacher.today`. It
// decides only on what it read since it opened (`shared/states/fresh.ts`): before that the shared
// states (002:T138), a failed read the retry state whatever is cached, and with no connection the
// cached day under the offline banner. The route hands it the identity request's card (T074), drawn
// first.
// R3 (005:T020's follow-up of #148 Saif r1; Q-4′ (b); FR-619, FR-623): the home is the teacher's
// only once approved (`teacher_home`, the server's landing), so each time it opens it asks for
// pushes and registers the device's token (`useAskForPush`). The system decides whether a prompt
// shows: on Android 11 and later it shows again after one denial and stops after a second, so a
// teacher may be asked twice, as a student is (PR #163 r1 nit 1). No in-app sheet before the
// system's prompt in v1 (Q-D2).
// 003:T139 (SRS DEC-134; FR-391, FR-415; the notes items 16, 17, 50ح, 55): the greeting over the date
// only (`DayHeading`); «مطلوب منك», the first `NEEDS_YOU_ROWS` as the server orders them (the nearest
// deadline first) and «عرض الكل (n)» for all; the hero, the session under way or the nearest today,
// green with «دخول الحلقة» only at join time, read again when it ends; «بقية اليوم», every other
// session of the day that has not taken place, however many; and one grey line «تمت اليوم: …» for
// the day's finished sessions. A day with no session is `TeacherHomeEmpty`.
// 002:T243 (diff D #12–#14; frames te15–te18): the hero with its countdown, range and place
// (`TodayHero`), «بقية اليوم» as stacked cards (`RestOfDay`), and a move request on one line, from its
// time to the new one, both in the teacher's zone; the session's zone under it when it differs.
import type { TeacherHomeRow, TeacherTodayOutput } from '@ijazah/contracts';
import { router } from 'expo-router';
import { type ReactNode, useCallback, useState } from 'react';
import { View } from 'react-native';

import { IconTile, List, ListRow, Section, Sheet, Text } from '../../../../design/primitives';
import type { IconName } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { NEEDS_YOU_ROWS } from '../../../../lib/display-counts';
import { useFormatters } from '../../../../lib/formatters';
import { useOnline } from '../../../../lib/online';
import { usePartyName } from '../../../../lib/party';
import { NotificationBell } from '../../../shared/notifications';
import { useAskForPush } from '../../../shared/push';
import { ZoneLines, zonesShown } from '../../../shared/room/components/ZoneLines';
import { TabScreen } from '../../../shared/screen';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { failedSinceMount, useAnsweredSinceMount } from '../../../shared/states/fresh';
import { TEACHER_PRE_SESSION_ROUTE } from '../../sessions';
import { openEnrollment, openOffer } from '../../students';
import { TEACHER_TODAY_QUERY_KEY, TRACK_LABEL, useTeacherToday } from '../api';
import { DayHeading } from '../components/DayHeading';
import { RestOfDay } from '../components/SessionCards';
import { TodayHero } from '../components/SessionHero';
import { TEACHER_NOTIFICATIONS_ROUTE } from '../notifications';
import { TeacherHomeEmpty } from './TeacherHomeEmpty';

export function TeacherHome({ notice }: { readonly notice?: ReactNode }) {
  const t = useT();
  const online = useOnline();
  const today = useTeacherToday();
  const account = useMe().data;
  useAskForPush(true);
  const answered = useAnsweredSinceMount(today, TEACHER_TODAY_QUERY_KEY);
  const failed = failedSinceMount(today, answered);
  const { refetch } = today;
  const retry = useCallback(() => void refetch(), [refetch]);
  const offlineCached = !answered && !failed && !online ? today.data : undefined;
  const day = answered ? today.data : offlineCached;

  if (day === undefined) {
    return (
      <TabScreen header={null}>
        {notice}
        <NotLoaded failed={failed} error={today.error} onRetry={retry} />
      </TabScreen>
    );
  }
  const teacher =
    account === undefined ? undefined : { name: account.displayName, gender: account.gender };
  const lead = (
    <>
      {offlineCached === undefined ? null : <OfflineNotice onRetry={retry} />}
      {notice}
    </>
  );
  const required = <RequiredSection rows={day.required ?? []} zone={day.timezone} />;
  const bell = <NotificationBell route={TEACHER_NOTIFICATIONS_ROUTE} />;
  if (day.sessions.length === 0) {
    return (
      <TeacherHomeEmpty notice={lead} day={day} teacher={teacher} required={required} bell={bell} />
    );
  }
  const { hero } = day;
  const done = day.sessions.filter(({ status }) => status === 'done');
  const rest = day.sessions.filter(
    ({ status, sessionId }) => status !== 'done' && sessionId !== hero?.sessionId,
  );
  return (
    <TabScreen header={null}>
      {lead}
      <DayHeading day={day} teacher={teacher} bell={bell} />
      {required}
      {hero === undefined ? null : <TodayHero hero={hero} zone={day.timezone} onEnded={retry} />}
      {rest.length === 0 ? null : (
        <Section title={t('teacher.today.rest')}>
          <RestOfDay sessions={rest} viewerZone={day.timezone} />
        </Section>
      )}
      <DoneLine day={day} done={done} />
    </TabScreen>
  );
}

/** «تمت اليوم: {الاسم} · {الوقت}، …», grey, for the day's finished sessions; none, nothing. */
function DoneLine({
  day,
  done,
}: {
  readonly day: TeacherTodayOutput;
  readonly done: TeacherTodayOutput['sessions'];
}) {
  const t = useT();
  const format = useFormatters();
  const partyName = usePartyName();
  if (done.length === 0) return null;
  const sessions = done
    .map((session) =>
      t('teacher.today.done.entry', {
        name: partyName(session.student, 'student'),
        time: format.time(session.startsAt, day.timezone),
      }),
    )
    .join(t('teacher.today.done.separator'));
  return (
    <Text variant="caption" tone="muted">
      {t('teacher.today.done.line', { sessions })}
    </Text>
  );
}

const KIND: Readonly<Record<TeacherHomeRow['kind'], MessageKey>> = {
  write_offer: 'teacher.today.required.kind.write_offer',
  answer_move: 'teacher.today.required.kind.answer_move',
  answer_time_change: 'teacher.today.required.kind.answer_time_change',
};

const ICON: Readonly<Record<TeacherHomeRow['kind'], IconName>> = {
  write_offer: 'file-text',
  answer_move: 'calendar',
  answer_time_change: 'refresh-cw',
};

/**
 * Where a row is done: a move on its session, the offer on its page (002:T244), a weekly-time change on
 * the enrollment.
 */
function openRow(row: TeacherHomeRow): void {
  if (row.session !== undefined) {
    router.push({ pathname: TEACHER_PRE_SESSION_ROUTE, params: { id: row.session.sessionId } });
    return;
  }
  if (row.kind === 'write_offer') openOffer(row.enrollmentId);
  else openEnrollment(row.enrollmentId);
}

/** «مطلوب منك»: the first `NEEDS_YOU_ROWS`, «عرض الكل (n)» opening all; hidden when none. */
function RequiredSection({
  rows,
  zone,
}: {
  readonly rows: readonly TeacherHomeRow[];
  readonly zone: string;
}) {
  const t = useT();
  const [all, setAll] = useState(false);
  if (rows.length === 0) return null;
  const more = rows.length > NEEDS_YOU_ROWS;
  return (
    <>
      <Section
        title={t('teacher.today.required.title')}
        {...(more
          ? {
              action: {
                label: t('teacher.today.required.all', { count: rows.length }),
                onPress: () => setAll(true),
              },
            }
          : {})}
      >
        <RequiredRows rows={rows.slice(0, NEEDS_YOU_ROWS)} zone={zone} />
      </Section>
      <Sheet open={all} onClose={() => setAll(false)} title={t('teacher.today.required.title')}>
        <RequiredRows rows={rows} zone={zone} onOpen={() => setAll(false)} />
      </Sheet>
    </>
  );
}

function RequiredRows({
  rows,
  zone,
  onOpen,
}: {
  readonly rows: readonly TeacherHomeRow[];
  readonly zone: string;
  readonly onOpen?: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const partyName = usePartyName();
  const when = (instant: string) =>
    t('common.format.dateTime', {
      date: format.weekdayDate(instant, zone),
      time: format.time(instant, zone),
    });
  return (
    <List>
      {rows.map((row) => {
        const student = partyName(row.student, 'student');
        const { session, requested } = row;
        const about =
          session === undefined
            ? t('teacher.today.required.package', {
                student,
                track: t(TRACK_LABEL[row.summary.track]),
              })
            : requested === undefined
              ? t('teacher.today.required.session', {
                  student,
                  date: format.weekdayDate(session.startsAt, zone),
                })
              : t('teacher.today.required.move', {
                  student,
                  fromDate: format.weekdayDate(session.startsAt, zone),
                  fromTime: format.time(session.startsAt, zone),
                  toDate: format.weekdayDate(requested.startsAt, zone),
                  toTime: format.time(requested.startsAt, zone),
                });
        return (
          <ListRow
            key={`${row.kind}:${session?.sessionId ?? row.enrollmentId}`}
            leading={
              <IconTile icon={{ name: ICON[row.kind], size: 'sm' }} size="sm" tone="warning" />
            }
            label={
              <View style={{ gap: tokens.space['1'], minWidth: 0 }}>
                <Text weight="medium">{t(KIND[row.kind])}</Text>
                <Text variant="caption" tone="muted">
                  {about}
                </Text>
                {requested === undefined ||
                zonesShown(requested.startsAt, requested.timezone, zone).length === 1 ? null : (
                  // The new time in its zone and the teacher's, when the two differ (FR-494).
                  <ZoneLines
                    instant={requested.startsAt}
                    sessionZone={requested.timezone}
                    viewerZone={zone}
                  />
                )}
                <Text variant="caption" weight="medium" tone="warning">
                  {t(
                    row.kind === 'write_offer'
                      ? 'teacher.today.required.due.write'
                      : 'teacher.today.required.due.answer',
                    { when: when(row.dueAt) },
                  )}
                </Text>
              </View>
            }
            onPress={() => {
              onOpen?.();
              openRow(row);
            }}
          />
        );
      })}
    </List>
  );
}
