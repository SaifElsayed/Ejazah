// 006:T020 (FR-705, FR-706b, FR-723, FR-726; SRS DEC-112; B-P4's conflict check, Q-2 (a), Q-3 (a)):
// the teacher's programme on the enrollment's page (`IjazahRequestPanel`'s pattern: a card, its badge,
// its lines and its actions), read from `programme.get` only for an enrollment the read marks as a
// programme; what it offers is `gates.ts`'s. Awaiting the offer with the assessment delivered: the
// offer form (`OfferForm`). Once offered and while it runs: the offer as sent, its sessions, months,
// total and the student's deadline. While `payBlocked`: the line that the offer is with the
// administration because the payout account was not verified (FR-706b). While it runs: the months
// paid and the next due; paused, that the student is late and since when (FR-726). The stop request
// from `stopRequestFrom` on (`StopRequest`). No refusal request, button or hint (SRS DEC-112). Every
// date and time in the teacher's zone; money by `formatPounds`; a failed read says so.
// 006:T050's R2 frames (`tenrp`; the owner's «موافق» on the second review, 2026-12-13): «الدفع
// الشهري» as a section of rows, «الأشهر المدفوعة» and «الشهر التالي مستحق» (kept while paused, FR-726);
// paused, the banner that the student is late since the pause and the sessions wait; the stop request
// as `StopRequest` draws it (the line saying when, the button, the row «بانتظار قرار الإدارة»); the
// sent offer by the student's rows, «مدة الحلقة», «عدد الحلقات», «سعر الحلقة», then the total.
import type {
  ProgrammeGetOutput,
  ProgrammeOffer,
  ProgrammeState,
  TeacherStudentsGetOutput,
} from '@ijazah/contracts';
import { piasters } from '@ijazah/money';
import { View } from 'react-native';

import {
  Badge,
  type BadgeProps,
  Banner,
  Card,
  List,
  ListRow,
  Section,
  Summary,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { formatPounds, useFormatters } from '../../../../lib/formatters';
import { LoadError } from '../../../shared/states';
import { useTeacherProgramme, useTeacherProgrammeActions } from '../api';
import { teacherProgrammeViewOf } from '../gates';
import { OfferForm } from './OfferForm';
import { StopRequest } from './StopRequest';

const STATE_BADGE = {
  awaiting_offer: { label: 'programme.teacher.state.awaiting_offer', tone: 'neutral' },
  offered: { label: 'programme.teacher.state.offered', tone: 'warning' },
  active: { label: 'programme.teacher.state.active', tone: 'success' },
  paused: { label: 'programme.teacher.state.paused', tone: 'warning' },
  closed: { label: 'programme.teacher.state.closed', tone: 'neutral' },
} as const satisfies Readonly<
  Record<ProgrammeState, { label: MessageKey; tone: BadgeProps['tone'] }>
>;

export function TeacherProgrammePanel({
  enrollment,
}: {
  readonly enrollment: TeacherStudentsGetOutput;
}) {
  const marked = enrollment.programme !== undefined;
  const read = useTeacherProgramme(enrollment.enrollmentId, marked);
  if (!marked) return null;
  if (read.data !== undefined) {
    return <Programme enrollment={enrollment} programme={read.data} />;
  }
  if (read.isError) return <LoadError error={read.error} onRetry={() => void read.refetch()} />;
  return null;
}

/** An instant as a date and a time in the teacher's zone, else the sessions' (`common.format.dateTime`). */
function useWhen(fallbackZone: string): (instant: string) => string {
  const t = useT();
  const format = useFormatters();
  const zone = useMe().data?.timezone ?? fallbackZone;
  return (instant) =>
    t('common.format.dateTime', {
      date: format.date(instant, zone),
      time: format.time(instant, zone),
    });
}

/** An instant as its date in the teacher's zone, else the sessions'. */
function useDateOf(fallbackZone: string): (instant: string) => string {
  const format = useFormatters();
  const zone = useMe().data?.timezone ?? fallbackZone;
  return (instant) => format.date(instant, zone);
}

function Programme({
  enrollment,
  programme,
}: {
  readonly enrollment: TeacherStudentsGetOutput;
  readonly programme: ProgrammeGetOutput;
}) {
  const t = useT();
  const actions = useTeacherProgrammeActions(enrollment.enrollmentId);
  const view = teacherProgrammeViewOf(programme);
  const when = useWhen(enrollment.sessions[0]?.timezone ?? 'UTC');
  const dateOf = useDateOf(enrollment.sessions[0]?.timezone ?? 'UTC');
  const badge = STATE_BADGE[programme.state];
  return (
    <Card variant="surface">
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: tokens.space['3'],
        }}
      >
        <Text variant="headline">{t('programme.teacher.title')}</Text>
        <Badge label={t(badge.label)} tone={badge.tone} />
      </View>
      {view.payBlocked ? (
        <Banner icon={{ name: 'hourglass' }} tone="info">
          {t('programme.teacher.payBlocked')}
        </Banner>
      ) : null}
      {view.lateSince === null ? null : (
        <Banner icon={{ name: 'credit-card' }} tone="warning">
          {t('programme.teacher.lateSince', { date: dateOf(view.lateSince) })}
        </Banner>
      )}
      {view.offerForm ? (
        <OfferForm
          terms={programme.offerTerms}
          track={enrollment.summary.track}
          assessmentPaid={programme.assessmentPaid_piasters ?? null}
          offerDueAt={programme.offerDueAt}
          when={when}
          onSend={actions.offer}
        />
      ) : null}
      {view.running ? <Months programme={programme} dateOf={dateOf} /> : null}
      {view.sentOffer && programme.offer !== null ? (
        <SentOffer
          offer={programme.offer}
          monthCount={programme.monthCount}
          payBy={programme.payBy}
          when={when}
        />
      ) : null}
      <StopRequest programme={programme} dateOf={dateOf} onSend={actions.requestStop} />
    </Card>
  );
}

/**
 * «الدفع الشهري» (FR-726): the months paid of the programme's months, and when the next is due, also
 * while paused (FR-726 holds over the frame, which hides it then); nothing on a programme without months.
 */
function Months({
  programme,
  dateOf,
}: {
  readonly programme: ProgrammeGetOutput;
  readonly dateOf: (instant: string) => string;
}) {
  const t = useT();
  const { monthCount, nextDueAt } = programme;
  if (monthCount === null) return null;
  return (
    <Section title={t('programme.teacher.monthly.title')}>
      <List>
        <ListRow
          label={t('programme.teacher.monthly.paid')}
          value={t('common.format.progress', { done: programme.monthsPaid, total: monthCount })}
        />
        {nextDueAt === null ? null : (
          <ListRow label={t('programme.teacher.monthly.next')} value={dateOf(nextDueAt)} />
        )}
      </List>
    </Section>
  );
}

/**
 * The offer as sent: the notes; the length, the count and the price per session, as the student reads
 * them; the months, the student's deadline and the total.
 */
function SentOffer({
  offer,
  monthCount,
  payBy,
  when,
}: {
  readonly offer: ProgrammeOffer;
  readonly monthCount: number | null;
  readonly payBy: string | null;
  readonly when: (instant: string) => string;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const rows: { readonly label: string; readonly value: string; readonly kind?: 'total' }[] = [
    {
      label: t('programme.teacher.offer.duration'),
      value: t('common.format.duration', { minutes: offer.durationMinutes }),
    },
    {
      label: t('programme.teacher.offer.sessionCount'),
      value: t('common.format.sessions', { count: offer.sessionCount }),
    },
    {
      label: t('programme.teacher.sent.sessionPrice'),
      value: formatPounds(piasters(offer.sessionPrice_piasters), locale),
    },
    ...(monthCount === null
      ? []
      : [{ label: t('programme.teacher.offer.months'), value: format.number(monthCount) }]),
    ...(payBy === null ? [] : [{ label: t('programme.teacher.sent.payBy'), value: when(payBy) }]),
    {
      label: t('programme.teacher.offer.total'),
      value: formatPounds(piasters(offer.total_piasters), locale),
      kind: 'total',
    },
  ];
  return (
    <View style={{ gap: tokens.space['3'] }}>
      <Text variant="headline">{t('programme.teacher.sent.title')}</Text>
      {/* 006:T046 (SRS DEC-128; FR-795): the one notes field the teacher sent. */}
      <Section title={t('programme.teacher.offer.notes')}>
        <Text variant="callout">{offer.assessmentNotes}</Text>
      </Section>
      <Summary rows={rows} />
    </View>
  );
}
