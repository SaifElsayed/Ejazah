// 003:T139 (FR-415): «مطلوب منك» on the teacher's «اليوم», the rows the server answers in its order,
// each with its real deadline and opening where it is done.
// 002:T266 (PR #185 r1 M21; P66): taken out of `TeacherHome`; «عرض الكل (n)» opens the page of them all
// (`RequiredAll`) in the same order.
// Review 3, L2-1: a student's claim that the assessment did not happen (`assessmentClaimsWaiting`, a
// field of its own) is a row too, at its deadline's place and counted with the rest; its button opens
// the lesson's page, where it is answered.
// 006:T079 (SRS DEC-183): an offer whose time is open has no deadline: none is said, and once it is late
// the row says so.
import type { TeacherHomeRow, TeacherTodayOutput } from '@ijazah/contracts';
import { secondsUntil } from '@ijazah/time/calendar';
import { View } from 'react-native';

import { Button, IconTile, List, ListRow, Section, Text } from '../../../../design/primitives';
import type { IconName } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { NEEDS_YOU_ROWS } from '../../../../lib/display-counts';
import { useFormatters } from '../../../../lib/formatters';
import { openPage } from '../../../../lib/navigate';
import { usePartyName } from '../../../../lib/party';
import { ZoneLines, zonesShown } from '../../../shared/room/components/ZoneLines';
import { TEACHER_PRE_SESSION_ROUTE } from '../../sessions';
import { openEnrollment, openOffer } from '../../students';
import { TRACK_LABEL } from '../api';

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
    openPage({ pathname: TEACHER_PRE_SESSION_ROUTE, params: { id: row.session.sessionId } });
    return;
  }
  if (row.kind === 'write_offer') openOffer(row.enrollmentId);
  else openEnrollment(row.enrollmentId);
}

/** A student's claim that the assessment did not happen, waiting on the teacher. */
type ClaimWaiting = NonNullable<TeacherTodayOutput['assessmentClaimsWaiting']>[number];

/** A row of the list: one of the server's, or a claim waiting on the teacher. */
export type RequiredItem = { readonly row: TeacherHomeRow } | { readonly claim: ClaimWaiting };

/** The day's rows and claims, the nearest deadline first, a row before a claim due with it. */
export function requiredItems(
  day: Pick<TeacherTodayOutput, 'required' | 'assessmentClaimsWaiting'> | undefined,
): readonly RequiredItem[] {
  const dueOf = (item: RequiredItem) =>
    Date.parse('claim' in item ? item.claim.answerBy : item.row.dueAt);
  return [
    ...(day?.required ?? []).map((row) => ({ row })),
    ...(day?.assessmentClaimsWaiting ?? []).map((claim) => ({ claim })),
  ].sort((a, b) => dueOf(a) - dueOf(b));
}

/** 002:T266: the page of every row, `RequiredAll`. */
const REQUIRED_ROUTE = '/(teacher)/required';

/** «مطلوب منك»: the first `NEEDS_YOU_ROWS`, «عرض الكل (n)» opening all; hidden when none. */
export function RequiredSection({
  rows,
  zone,
}: {
  readonly rows: readonly RequiredItem[];
  readonly zone: string;
}) {
  const t = useT();
  if (rows.length === 0) return null;
  const more = rows.length > NEEDS_YOU_ROWS;
  return (
    <Section
      title={t('teacher.today.required.title')}
      {...(more
        ? {
            action: {
              label: t('teacher.today.required.all', { count: rows.length }),
              onPress: () => openPage(REQUIRED_ROUTE),
            },
          }
        : {})}
    >
      <RequiredRows rows={rows.slice(0, NEEDS_YOU_ROWS)} zone={zone} />
    </Section>
  );
}

/** What a row's deadline reads, none ahead of an offer's due instant while its time is open. */
function dueKeyOf(row: TeacherHomeRow): MessageKey | null {
  if (row.kind !== 'write_offer') return 'teacher.today.required.due.answer';
  if (row.openEnded !== true) return 'teacher.today.required.due.write';
  return secondsUntil(row.dueAt, new Date()) === 0 ? 'teacher.today.required.due.late' : null;
}

/** The list's rows, on «اليوم» and on their own page. */
export function RequiredRows({
  rows,
  zone,
}: {
  readonly rows: readonly RequiredItem[];
  readonly zone: string;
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
      {rows.map((item) => {
        if ('claim' in item) {
          return <ClaimRow key={`claim:${item.claim.sessionId}`} claim={item.claim} when={when} />;
        }
        const { row } = item;
        const student = partyName(row.student, 'student');
        const { session, requested } = row;
        const due = dueKeyOf(row);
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
                {due === null ? null : (
                  <Text variant="caption" weight="medium" tone="warning">
                    {t(due, { when: when(row.dueAt) })}
                  </Text>
                )}
              </View>
            }
            onPress={() => openRow(row)}
          />
        );
      })}
    </List>
  );
}

/** «يقول {الاسم} إن حلقة التقييم لم تتم», until when to answer, and the button to the lesson's page. */
function ClaimRow({
  claim,
  when,
}: {
  readonly claim: ClaimWaiting;
  readonly when: (instant: string) => string;
}) {
  const t = useT();
  const partyName = usePartyName();
  // The student's gender is the teacher's own (ADR 0006).
  const gender = useMe().data?.gender ?? 'male';
  return (
    <ListRow
      leading={<IconTile icon={{ name: 'calendar', size: 'sm' }} size="sm" tone="warning" />}
      label={
        <View style={{ gap: tokens.space['1'], minWidth: 0 }}>
          <Text weight="medium">
            {t('teacher.today.required.notHeld.title', {
              gender,
              name: partyName(claim.student, 'student'),
            })}
          </Text>
          <Text variant="caption" weight="medium" tone="warning">
            {t('teacher.today.required.due.answer', { when: when(claim.answerBy) })}
          </Text>
          <View style={{ flexDirection: 'row', marginTop: tokens.space['1'] }}>
            <Button
              label={t('teacher.today.required.notHeld.answer')}
              variant="secondary"
              onPress={() =>
                openPage({
                  pathname: TEACHER_PRE_SESSION_ROUTE,
                  params: { id: claim.sessionId },
                })
              }
            />
          </View>
        </View>
      }
    />
  );
}
