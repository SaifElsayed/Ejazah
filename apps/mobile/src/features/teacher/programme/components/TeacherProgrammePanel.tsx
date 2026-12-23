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
// 006:T049 (R4; SRS DEC-140; FR-794, FR-801): under the card, «ملاحظات التقييم» of the pair on this track
// with its last edit and «تعديل الملاحظات» (`tnotes`), in any state; while the offer may be written its
// page is where they are written, so the section waits. Hidden by the administration, it says so
// without the reason, and another text may be written. The sent offer leaves out its copy while it is
// the same text.
// 002:T244 (diff D #24): the offer is written on its own page, «عرض البرنامج» (`TeacherOffer`); while it
// may be written the card says until when and opens it. The notes are a section of their own
// (`TeacherAssessmentNotes`), which the enrollment's page places under the card (te25).
import type {
  ProgrammeGetOutput,
  ProgrammeNotes,
  ProgrammeOffer,
  ProgrammeState,
  TeacherStudentsGetOutput,
} from '@ijazah/contracts';
import { PROGRAMME_NOTES_MAX_LENGTH } from '@ijazah/contracts';
import { piasters } from '@ijazah/money';
import { type ReactNode, useEffect, useState } from 'react';
import { View } from 'react-native';

import {
  Badge,
  type BadgeProps,
  Banner,
  Beside,
  Button,
  Field,
  Input,
  List,
  ListRow,
  Note,
  Section,
  Sheet,
  Summary,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { errorCodeOf, errorDetailsOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { formatPounds, useFormatters } from '../../../../lib/formatters';
import { StackScreen } from '../../../shared/screen';
import { LoadError, NotLoaded } from '../../../shared/states';
import { failedSinceMount, useAnsweredSinceMount } from '../../../shared/states/fresh';
import { teacherProgrammeQueryKey, useTeacherProgramme, useTeacherProgrammeActions } from '../api';
import { offerNotesOf, teacherProgrammeViewOf } from '../gates';
import { ExpectedShare, OfferForm } from './OfferForm';
import { StopRequest } from './StopRequest';
import { NotesCard } from '../../../shared/enrollment-details';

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
  onWriteOffer,
}: {
  readonly enrollment: TeacherStudentsGetOutput;
  /** Opens «عرض البرنامج». */
  readonly onWriteOffer: () => void;
}) {
  const marked = enrollment.programme !== undefined;
  const read = useTeacherProgramme(enrollment.enrollmentId, marked);
  if (!marked) return null;
  if (read.data !== undefined) {
    return <Programme enrollment={enrollment} programme={read.data} onWriteOffer={onWriteOffer} />;
  }
  if (read.isError) return <LoadError error={read.error} onRetry={() => void read.refetch()} />;
  return null;
}

/** The pair's «ملاحظات التقييم» on this track; the offer's page is where they are written meanwhile. */
export function TeacherAssessmentNotes({
  enrollment,
}: {
  readonly enrollment: TeacherStudentsGetOutput;
}) {
  const programme = useTeacherProgramme(
    enrollment.enrollmentId,
    enrollment.programme !== undefined,
  ).data;
  const actions = useTeacherProgrammeActions(enrollment.enrollmentId);
  const dateOf = useDateOf(enrollment.sessions[0]?.timezone ?? 'UTC');
  if (enrollment.programme === undefined || programme?.notes == null) return null;
  if (teacherProgrammeViewOf(programme).offerForm) return null;
  return <AssessmentNotes notes={programme.notes} dateOf={dateOf} onSave={actions.updateNotes} />;
}

/**
 * «عرض البرنامج» (te27 to te34), its own page. Once there is no offer to write (sent, or its time
 * passed), `onDone` leaves it. It decides on what it read since it opened (`states/fresh.ts`).
 */
export function ProgrammeOfferPage({
  enrollment,
  header,
  onDone,
}: {
  readonly enrollment: TeacherStudentsGetOutput;
  readonly header: ReactNode;
  readonly onDone: () => void;
}) {
  const { enrollmentId } = enrollment;
  const read = useTeacherProgramme(enrollmentId, true);
  const answered = useAnsweredSinceMount(read, teacherProgrammeQueryKey(enrollmentId));
  const actions = useTeacherProgrammeActions(enrollmentId);
  const when = useWhen(enrollment.sessions[0]?.timezone ?? 'UTC');
  const programme = answered ? read.data : undefined;
  const done = programme !== undefined && !teacherProgrammeViewOf(programme).offerForm;
  useEffect(() => {
    if (done) onDone();
  }, [done]);
  if (programme === undefined || done) {
    return (
      <StackScreen header={header}>
        <NotLoaded
          failed={failedSinceMount(read, answered)}
          error={read.error}
          onRetry={() => void read.refetch()}
        />
      </StackScreen>
    );
  }
  return (
    <OfferForm
      header={header}
      terms={programme.offerTerms}
      track={enrollment.summary.track}
      assessmentPaid={programme.assessmentPaid_piasters ?? null}
      offerDueAt={programme.offerDueAt}
      when={when}
      notesHidden={programme.notes?.hidden === true}
      onSend={actions.offer}
    />
  );
}

/** An instant as its day, date and time in the teacher's zone, else the sessions' (`common.format.dateTime`). */
function useWhen(fallbackZone: string): (instant: string) => string {
  const t = useT();
  const format = useFormatters();
  const zone = useMe().data?.timezone ?? fallbackZone;
  return (instant) =>
    t('common.format.dateTime', {
      date: format.weekdayDate(instant, zone),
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
  onWriteOffer,
}: {
  readonly enrollment: TeacherStudentsGetOutput;
  readonly programme: ProgrammeGetOutput;
  readonly onWriteOffer: () => void;
}) {
  const t = useT();
  const actions = useTeacherProgrammeActions(enrollment.enrollmentId);
  const view = teacherProgrammeViewOf(programme);
  const when = useWhen(enrollment.sessions[0]?.timezone ?? 'UTC');
  const dateOf = useDateOf(enrollment.sessions[0]?.timezone ?? 'UTC');
  const badge = STATE_BADGE[programme.state];
  // 002:T266 (PR #185 r1 m7): «الدفع الشهري» and the offer sent are titled themselves, so the panel's
  // heading stands over them only with a line of its own under it.
  const titled = (view.running && programme.monthCount !== null) || view.sentOffer;
  const headed = !titled || view.payBlocked || view.lateSince !== null;
  return (
    // T260: a part of the page, titled as its others are; its lists are the cards.
    <View style={{ gap: tokens.space['3'] }}>
      {headed ? (
        <Beside end={<Badge label={t(badge.label)} tone={badge.tone} pill={false} />}>
          <View accessible accessibilityRole="header">
            <Text variant="headline">
              {t('programme.teacher.title', { track: enrollment.summary.track })}
            </Text>
          </View>
        </Beside>
      ) : null}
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
        <>
          {programme.offerDueAt === null ? null : (
            <Banner icon={{ name: 'clock' }} tone="warning">
              {t('programme.teacher.offer.dueBy', { when: when(programme.offerDueAt) })}
            </Banner>
          )}
          <Button
            label={t('programme.teacher.offer.write')}
            layout="block"
            onPress={onWriteOffer}
          />
        </>
      ) : null}
      {view.offerLate ? (
        <Banner icon={{ name: 'hourglass' }} tone="info">
          {t('programme.teacher.offer.late')}
        </Banner>
      ) : null}
      {view.running ? <Months programme={programme} dateOf={dateOf} /> : null}
      {view.sentOffer && programme.offer !== null ? (
        <SentOffer
          offer={programme.offer}
          notesBelow={programme.notes?.text === programme.offer.assessmentNotes}
          monthCount={programme.monthCount}
          payBy={programme.payBy}
          when={when}
        />
      ) : null}
      <StopRequest programme={programme} dateOf={dateOf} onSend={actions.requestStop} />
    </View>
  );
}

/**
 * 006:T049: the pair's notes on this track, when they were last written, and their edit. Who reads
 * them is said under them, or that the administration hid them from the student.
 */
function AssessmentNotes({
  notes,
  dateOf,
  onSave,
}: {
  readonly notes: ProgrammeNotes;
  readonly dateOf: (instant: string) => string;
  readonly onSave: (text: string) => Promise<unknown>;
}) {
  const t = useT();
  const gender = useMe().data?.gender ?? 'male';
  const [editing, setEditing] = useState(false);
  return (
    <>
      <NotesCard
        title={t('programme.teacher.offer.notes')}
        text={notes.text}
        edited={t('programme.notes.lastEdit', { date: dateOf(notes.editedAt) })}
        onEdit={notes.canEdit ? () => setEditing(true) : undefined}
        note={t('programme.notes.teacherCaption', { gender })}
        warning={notes.hidden ? t('programme.teacher.offer.notesHidden') : undefined}
      />
      {editing ? (
        <NotesSheet notes={notes} onSave={onSave} onClose={() => setEditing(false)} />
      ) : null}
    </>
  );
}

/**
 * 005:T050 (T043): `programme.notes.update`'s refusals said in their words, `chat_blocked` after the
 * student's gender: the teacher's own, the two agreeing whenever that cause is answered (a gender
 * mismatch is answered first). Any other failure is the general one.
 */
function notesRefusal(error: unknown, gender: 'male' | 'female'): ErrorMessage {
  if (errorCodeOf(error) === 'CONFLICT') {
    const cause = errorDetailsOf(error).find(({ path }) => path === 'cause')?.code;
    if (cause === 'gender_mismatch') return { key: 'programme.notes.refused.gender_mismatch' };
    if (cause === 'chat_blocked') {
      return { key: 'programme.notes.refused.chat_blocked', values: { gender } };
    }
  }
  return genericErrorKey(error, 'common.state.actionError');
}

/** «تعديل ملاحظات التقييم» (`tnotes`): 1 to 1,000 characters, not blank, and not the same text again. */
function NotesSheet({
  notes,
  onSave,
  onClose,
}: {
  readonly notes: ProgrammeNotes;
  readonly onSave: (text: string) => Promise<unknown>;
  readonly onClose: () => void;
}) {
  const t = useT();
  const gender = useMe().data?.gender ?? 'male';
  const [text, setText] = useState(notes.text);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const written = offerNotesOf(text);

  async function save(): Promise<void> {
    if (written === null) return;
    setBusy(true);
    setFailure(null);
    try {
      await onSave(written);
      onClose();
    } catch (caught: unknown) {
      setFailure(notesRefusal(caught, gender));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onClose} title={t('programme.notes.editTitle')}>
      <Field
        label={t('programme.teacher.offer.notes')}
        labelHidden
        {...(written === null
          ? { error: t('programme.teacher.offer.textError', { max: PROGRAMME_NOTES_MAX_LENGTH }) }
          : {})}
      >
        <Input value={text} onChangeText={setText} multiline />
      </Field>
      <Note>
        {t(
          notes.track === 'recitation'
            ? 'programme.teacher.offer.notesHintRecitation'
            : 'programme.teacher.offer.notesHintIjazah',
        )}
      </Note>
      <Note>
        {t(
          notes.hidden
            ? 'programme.teacher.offer.notesHidden'
            : 'programme.teacher.offer.notesShown',
        )}
      </Note>
      <Note>
        {t('programme.notes.count', {
          count: String(text.trim().length),
          max: String(PROGRAMME_NOTES_MAX_LENGTH),
        })}
      </Note>
      {failure === null ? null : (
        <Banner icon={{ name: 'triangle-alert' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
      <Button
        label={t('common.action.save')}
        layout="block"
        loading={busy}
        disabled={written === null || written === notes.text}
        onPress={() => void save()}
      />
    </Sheet>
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
  notesBelow,
  monthCount,
  payBy,
  when,
}: {
  readonly offer: ProgrammeOffer;
  /** The notes' own section under the card shows this same text. */
  readonly notesBelow: boolean;
  readonly monthCount: number | null;
  readonly payBy: string | null;
  readonly when: (instant: string) => string;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const share = offer.expectedShare_piasters;
  const rows: { readonly label: string; readonly value: string; readonly kind?: 'total' }[] = [
    {
      label: t('programme.teacher.offer.duration'),
      value: t('common.format.duration', { minutes: offer.durationMinutes }),
    },
    {
      label: t('programme.teacher.offer.sessionCount'),
      value: t('common.format.sessions', { count: offer.sessionCount }),
    },
    // 006:T060 (FR-808): with an expected share the two amounts are not the price: the line below.
    ...(share === undefined
      ? [
          {
            label: t('programme.teacher.sent.sessionPrice'),
            value: formatPounds(piasters(offer.sessionPrice_piasters), locale),
          },
        ]
      : []),
    ...(monthCount === null
      ? []
      : [{ label: t('programme.teacher.offer.months'), value: format.number(monthCount) }]),
    ...(payBy === null ? [] : [{ label: t('programme.teacher.sent.payBy'), value: when(payBy) }]),
    ...(share === undefined
      ? [
          {
            label: t('programme.teacher.offer.total'),
            value: formatPounds(piasters(offer.total_piasters), locale),
            kind: 'total' as const,
          },
        ]
      : []),
  ];
  return (
    <View style={{ gap: tokens.space['3'] }}>
      <View accessible accessibilityRole="header">
        <Text variant="headline">{t('programme.teacher.sent.title')}</Text>
      </View>
      {/* The offer's own rows under its title, the notes, titled too, after them (002:T266). */}
      <Summary rows={rows} />
      {share === undefined ? null : <ExpectedShare share_piasters={piasters(share)} />}
      {/* 006:T046 (SRS DEC-128; FR-795): the one notes field the teacher sent. */}
      {notesBelow ? null : (
        <NotesCard title={t('programme.teacher.offer.notes')} text={offer.assessmentNotes} />
      )}
    </View>
  );
}
