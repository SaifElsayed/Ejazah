// 006:T020 (FR-705, FR-706a, R-506): the teacher's offer after the delivered assessment. 006:T046
// (SRS DEC-128; FR-794, FR-796; owner-decisions §I 47, §I 51): one field, «ملاحظات التقييم», 1 to
// 1,000 characters, its example by the track and «تظهر هذه الملاحظات للطالب.» under it; on a programme
// booked again, prefilled with the pair's last notes on the track (`offerTerms.lastNotes`). 006:T049
// (SRS DEC-140; FR-796 as amended): prefilled on every offer of the pair on the track, under the line
// that they come from the earlier subscription; notes the administration hides are not there, and a
// line says so (`notesHidden`, `programme.get`'s `notes.hidden`). The
// session length, 30, 45 or 60 minutes (the server refuses one longer than the reserved weekly time,
// `length_exceeds_slot`, said in its words); the count, 1 to 200. The deadline as a date and a time in
// the teacher's zone. The total and the months as `packages/money` computes them from the teacher's
// price for the length (`programmeOfferAmounts`), shown while that price is known; the server prices
// the offer itself at sending. Each refusal of `programme.offer` is said in its own words.
// B-P4 round 2 (Q-B2 (a)): the lengths are those that fit the reserved weekly time and the price is
// the programme package's, both from the terms the server answers (`offerTerms`); the panel passes
// the terms its gate checked, and with none nothing can be sent.
// 006:T035 (B-FA; FR-765; the owner's «موافق» on the lines, 2026-12-02): the count is at most
// `offerTerms.maxSessionCount` (a recitation month, 4 for one weekly time); below the ijazah track's 200
// the field says so before any press («الحد الأقصى {max} حلقات، أي شهر واحد.»), a count above it is the
// field's error and nothing is sent; `recitation_sessions_above_month` in a race is said in its words.
// Absent, today's 1 to 200.
// 006:T044 (B-MW lane f; SRS DEC-121, DEC-122; FR-771, FR-772; owner-decisions §A 2, §H 45, §H 54
// to §H 58): the student's weekly times (`offerTerms.times`), each kept, removed («إزالة»,
// at least one kept) or swapped to one of the teacher's free regular times (`offerTerms.freeTimes`,
// on a day no other kept time has, the teacher's zone); sent as `removedSlotIds` and
// `swappedTimes`. The student's preference shown is the length alone, information only. A recitation
// offer's count is not chosen: 4 × N, N the kept times, said with its sum; an ijazah offer's count
// is the teacher's, and the form shows live how it splits into months of 4N, the last the remainder.
// The new refusals in their words: `time_not_held`, `times_all_removed`, `swap_time_not_offered`,
// `weekly_times_same_day`, `weekly_times_mixed_zones`, and `SLOT_TAKEN` (the new time taken).
// Round 8 (§H 56): each month's amount beside its line, of the rest (the total less the assessment as
// paid, `programme.get`'s `assessmentPaid_piasters`), as the checkout charges it
// (`programmeMonthAmount`); unknown (null, or an older server that sends none), no amounts.
// 006:T048 (R4; SRS DEC-139; FR-799, FR-800): while the server answers what each time can stretch to
// (`stretches`; absent with the switch off, the lengths then those that fit, as before), the three
// lengths are offered. Each kept time shorter than the length says that it stretches, with its new
// end, or whose halaqa stands in the way; the length's line says which time does not hold it, and
// nothing is sent until every one does. «تبديل» lists in a sheet the free times that hold the length,
// by themselves or stretched. The server checks every week of the sessions again as it is sent
// (`time_cannot_stretch`, said in the same words with the time's day).
// The owner's answers of 2026-12-15 (the fourteen questions, 3 and 7): in the sheet a press selects,
// and «تبديل إلى {day} {time}» swaps; under the list, what is not there. A rest that does not split by
// months (006:T051, `programmeSplitsByMonth`) is paid in full only, as the student's offer says and
// the server refuses it, so no month is shown.
// 006:T060 (FR-808; ADR 0031 D3): where the server answers the teacher's expected shares
// (`expectedShares`), the form shows «نصيبك المتوقع» for the length and the count, and no total, month
// or amount of the student's: the teacher reads neither the student's price nor the country.
// 002:T244 (diff D #24, #26, #28; te27 to te34): the page «عرض البرنامج», «إرسال العرض» at its foot. Each
// of the student's times is a row: its length, that it stretches or what is in the way, then «تبديل»
// and «إزالة». The count is the `Stepper`, from a month of his times; a recitation's a row.
import type {
  PackageTrack,
  ProgrammeOfferTerms,
  ProgrammeStretch,
  SessionLengthMinutes,
} from '@ijazah/contracts';
import {
  MAX_PROGRAMME_SESSION_COUNT,
  PROGRAMME_NOTES_MAX_LENGTH,
  RECITATION_SESSIONS_PER_WEEKLY_TIME,
  SESSION_LENGTHS_MINUTES,
} from '@ijazah/contracts';
import {
  type Piasters,
  piasters,
  programmeMonthAmount,
  programmeOfferAmounts,
  programmeSplitsByMonth,
  shareLeft,
} from '@ijazah/money';
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';

import {
  Banner,
  Button,
  Field,
  Icon,
  Input,
  List,
  ListRow,
  Note,
  Picker,
  Section,
  Segmented,
  Sheet,
  Stepper,
  StickyFooter,
  Summary,
  Text,
  TextLink,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { formatPoundAmount, formatPounds, useFormatters } from '../../../../lib/formatters';
import { StackScreen } from '../../../shared/screen';
import { type OfferTerms } from '../api';
import {
  expectedShareOf,
  offerLengthsOf,
  offerNotesOf,
  offerPriceOf,
  type OfferTime,
} from '../gates';
import {
  keptTimesOf,
  monthsSplitOf,
  type OfferTimesChoice,
  type ProgrammeWeeklyTime,
  recitationCountOf,
  swapChoicesOf,
} from '../offer-times';

/** The fewest sessions an offer has (`programmeOfferInput.sessionCount`). */
const MIN_OFFER_SESSIONS = 1;

/** `programme.offer`'s refusals, each in its own words; the count's is the field's own. */
const REFUSAL: Readonly<Record<string, ErrorMessage>> = {
  assessment_not_delivered: { key: 'programme.teacher.offer.refusal.assessment_not_delivered' },
  not_awaiting_offer: { key: 'programme.teacher.offer.refusal.not_awaiting_offer' },
  offer_due_passed: { key: 'programme.teacher.offer.refusal.offer_due_passed' },
  length_exceeds_slot: { key: 'programme.teacher.offer.refusal.length_exceeds_slot' },
  count_out_of_bounds: {
    key: 'programme.teacher.offer.countError',
    values: { min: MIN_OFFER_SESSIONS, max: MAX_PROGRAMME_SESSION_COUNT },
  },
  teacher_not_active: { key: 'programme.teacher.offer.refusal.teacher_not_active' },
  recitation_sessions_above_month: {
    key: 'programme.teacher.offer.refusal.recitation_sessions_above_month',
  },
  time_not_held: { key: 'weeklyTimes.offer.refusal.time_not_held' },
  times_all_removed: { key: 'weeklyTimes.offer.refusal.times_all_removed' },
  swap_time_not_offered: { key: 'weeklyTimes.offer.refusal.swap_time_not_offered' },
  weekly_times_same_day: { key: 'weeklyTimes.offer.refusal.weekly_times_same_day' },
  weekly_times_mixed_zones: { key: 'weeklyTimes.offer.refusal.weekly_times_mixed_zones' },
};

/** 006:T048: whether a time holds the chosen length: by itself, stretched, or not, and why. */
type Fit =
  | { readonly kind: 'holds' }
  | { readonly kind: 'stretches'; readonly added: number }
  | { readonly kind: 'blocked'; readonly by: ProgrammeStretch['blockedBy'] };

function fitOf(time: ProgrammeWeeklyTime, minutes: SessionLengthMinutes): Fit {
  if (time.durationMinutes >= minutes) return { kind: 'holds' };
  const stretch = time.stretches?.find(({ durationMinutes }) => durationMinutes === minutes);
  return stretch?.free === true
    ? { kind: 'stretches', added: stretch.addedMinutes }
    : { kind: 'blocked', by: stretch?.blockedBy ?? null };
}

const MINUTES_IN_HOUR = 60;
const HOURS_IN_DAY = 24;

/** The wall clock `minutes` after `start`, as the slot's own «HH:MM», past midnight from 00:00. */
function clockAfter(start: string, minutes: number): string {
  const [hour = 0, minute = 0] = start.split(':').map(Number);
  const at = hour * MINUTES_IN_HOUR + minute + minutes;
  const two = (value: number) => String(value).padStart(2, '0');
  return `${two(Math.floor(at / MINUTES_IN_HOUR) % HOURS_IN_DAY)}:${two(at % MINUTES_IN_HOUR)}`;
}

/** A weekly time in words: its day and start, and its new end while it stretches. */
function useTimeLabel(minutes: SessionLengthMinutes) {
  const t = useT();
  const format = useFormatters();
  return (time: ProgrammeWeeklyTime, stretched: boolean): string => {
    const start = format.wallClock(time.startTimeLocal);
    return t('common.format.dateTime', {
      date: format.weekday(time.dayOfWeek),
      time: stretched
        ? t('common.time.range', {
            start,
            end: format.wallClock(clockAfter(time.startTimeLocal, minutes)),
          })
        : start,
    });
  };
}

function offerRefusalOf(
  caught: unknown,
  lengthBlocked: (slotId: string | undefined) => ErrorMessage | null,
): ErrorMessage {
  if (errorCodeOf(caught) === 'SLOT_TAKEN') return { key: 'weeklyTimes.offer.refusal.slotTaken' };
  const details = errorDetailsOf(caught);
  const cause = details.find(({ path }) => path === 'cause')?.code;
  if (cause === 'time_cannot_stretch') {
    const blocked = lengthBlocked(details.find(({ path }) => path === 'slotId')?.code);
    if (blocked !== null) return blocked;
  }
  const worded = cause === undefined ? undefined : REFUSAL[cause];
  return errorCodeOf(caught) === 'CONFLICT' && worded !== undefined
    ? worded
    : genericErrorKey(caught, 'common.state.actionError');
}

/**
 * 006:T046 (FR-794): the offer's notes, its example by the track, the line that the student reads them,
 * and its error once typed and out of bounds. 006:T049: where the text it opened with comes from, or
 * that the administration hid the earlier one.
 */
function OfferNotes({
  track,
  value,
  origin,
  onChange,
}: {
  readonly track: PackageTrack;
  readonly value: string;
  readonly origin: 'earlier' | 'hidden' | null;
  readonly onChange: (text: string) => void;
}) {
  const t = useT();
  const wrong = value !== '' && offerNotesOf(value) === null;
  return (
    <View style={{ gap: tokens.space['1'] }}>
      {origin === null ? null : (
        <Note>
          {t(
            origin === 'hidden'
              ? 'programme.teacher.offer.notesHidden'
              : 'programme.teacher.offer.notesFromBefore',
          )}
        </Note>
      )}
      <Field
        label={t('programme.teacher.offer.notes')}
        hint={t(
          track === 'recitation'
            ? 'programme.teacher.offer.notesHintRecitation'
            : 'programme.teacher.offer.notesHintIjazah',
        )}
        {...(wrong
          ? { error: t('programme.teacher.offer.textError', { max: PROGRAMME_NOTES_MAX_LENGTH }) }
          : {})}
      >
        <Input value={value} onChangeText={onChange} multiline />
      </Field>
      <Note>{t('programme.teacher.offer.notesShown')}</Note>
    </View>
  );
}

/** 006:T079 (SRS DEC-183): until when the offer is taken, or that it is late and still taken. */
export function OfferTimeBanner({
  time,
  when,
}: {
  readonly time: OfferTime;
  readonly when: (instant: string) => string;
}) {
  const t = useT();
  if (time === null) return null;
  return (
    <Banner icon={{ name: 'clock' }} tone="warning">
      {time === 'late'
        ? t('programme.teacher.offer.stillOpen')
        : t('programme.teacher.offer.dueBy', { when: when(time.by) })}
    </Banner>
  );
}

export function OfferForm({
  header,
  terms,
  track,
  assessmentPaid,
  time,
  when,
  notesHidden = false,
  onSend,
}: {
  /** The page's bar. */
  readonly header: ReactNode;
  /** The offer's terms the server answers: the weekly time's length and the package's prices. */
  readonly terms: ProgrammeOfferTerms | null;
  /** 006:T044: the enrollment's track; a recitation offer's count is 4 × N, not chosen. */
  readonly track: PackageTrack;
  /** The assessment's fee as paid; null while unknown. */
  readonly assessmentPaid: number | null;
  /** 006:T079: what the page says of the offer's time (`offerTimeOf`). */
  readonly time: OfferTime;
  /** An instant as a date and a time in the teacher's zone. */
  readonly when: (instant: string) => string;
  /** 006:T049: the administration hides the pair's notes (`programme.get`'s `notes.hidden`). */
  readonly notesHidden?: boolean;
  readonly onSend: (terms: OfferTerms) => Promise<unknown>;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  // 006:T046 (FR-796): a programme booked again opens on the pair's last notes, editable.
  const [notes, setNotes] = useState(terms?.lastNotes ?? '');
  const [minutes, setMinutes] = useState<SessionLengthMinutes>(SESSION_LENGTHS_MINUTES[0]);
  const [choice, setChoice] = useState<OfferTimesChoice>({ removed: [], swaps: [] });
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);

  const times = terms?.times ?? [];
  const maxCount = terms?.maxSessionCount ?? MAX_PROGRAMME_SESSION_COUNT;
  const [count, setCount] = useState(() =>
    Math.min(maxCount, recitationCountOf(Math.max(1, times.length))),
  );
  // Deep review 3 (L10-2): the count's field stands empty, `count` still the number before it.
  const [countEmpty, setCountEmpty] = useState(false);
  const freeTimes = terms?.freeTimes ?? [];
  const kept = keptTimesOf(times, freeTimes, choice);
  // 006:T048: the lengths a time can stretch to are answered only while the switch is on.
  const stretching = times.some(({ stretches }) => stretches !== undefined);
  const blocked = kept.find((time) => fitOf(time, minutes).kind === 'blocked');
  const lengthBlocked = (time: ProgrammeWeeklyTime): ErrorMessage => ({
    key: 'weeklyTimes.offer.lengthBlocked',
    values: { minutes, day: format.weekday(time.dayOfWeek) },
  });
  // An answer of a server before 006:T040 names no times: one weekly time, as before.
  const weeklyTimes = times.length === 0 ? 1 : kept.length;
  const recitation = track === 'recitation';
  const notesText = offerNotesOf(notes);
  const monthCapped = !recitation && maxCount < MAX_PROGRAMME_SESSION_COUNT;
  const sessionCount = recitation ? recitationCountOf(weeklyTimes) : count;
  const lengths =
    terms === null ? [] : stretching ? SESSION_LENGTHS_MINUTES : offerLengthsOf(terms);
  const shares = terms?.expectedShares;
  const expected_piasters =
    shares === undefined ? null : expectedShareOf(shares, minutes, sessionCount);
  const price_piasters =
    terms === null || !lengths.includes(minutes) ? undefined : offerPriceOf(terms, minutes);
  const amounts =
    price_piasters !== undefined
      ? programmeOfferAmounts(price_piasters, sessionCount, weeklyTimes)
      : undefined;
  // What the checkout takes: the total less the assessment as paid; null while either is unknown.
  const rest_piasters =
    amounts === undefined || assessmentPaid === null || shares !== undefined
      ? null
      : shareLeft(amounts.total_piasters, [], piasters(assessmentPaid));
  // 006:T051: a rest too small to split by months is paid in full only.
  const byMonths =
    rest_piasters === null || programmeSplitsByMonth(rest_piasters, sessionCount, weeklyTimes);
  const ready =
    notesText !== null &&
    weeklyTimes > 0 &&
    lengths.includes(minutes) &&
    blocked === undefined &&
    !countEmpty &&
    !sending;

  async function send(): Promise<void> {
    if (notesText === null) return;
    setSending(true);
    setFailure(null);
    try {
      await onSend({
        assessmentNotes: notesText,
        durationMinutes: minutes,
        sessionCount,
        ...(choice.removed.length === 0 ? {} : { removedSlotIds: [...choice.removed] }),
        ...(choice.swaps.length === 0
          ? {}
          : { swappedTimes: choice.swaps.map((swap) => ({ ...swap })) }),
      });
    } catch (caught: unknown) {
      setFailure(
        offerRefusalOf(caught, (slotId) => {
          const time = kept.find((one) => one.slotId === slotId);
          return time === undefined ? null : lengthBlocked(time);
        }),
      );
    } finally {
      setSending(false);
    }
  }

  /** The length's line: which time does not hold it, what the stretch means, or the bound. */
  function durationLine(): { readonly hint: string } | { readonly error: string } {
    if (blocked !== undefined) {
      const { key, values } = lengthBlocked(blocked);
      return { error: t(key, values) };
    }
    const stretched = kept.filter((time) => fitOf(time, minutes).kind === 'stretches');
    if (stretched.length > 0) {
      const reserved = Math.min(...stretched.map(({ durationMinutes }) => durationMinutes));
      return { hint: t('weeklyTimes.offer.stretchNote', { reserved, minutes }) };
    }
    const shortest = Math.min(...kept.map(({ durationMinutes }) => durationMinutes));
    return {
      hint:
        stretching && shortest < Math.max(...SESSION_LENGTHS_MINUTES)
          ? t('weeklyTimes.offer.stretchHint', { minutes: shortest })
          : t('programme.teacher.offer.durationHint'),
    };
  }

  return (
    <StackScreen
      header={header}
      footer={
        <StickyFooter>
          <Button
            label={t('programme.teacher.offer.send')}
            layout="block"
            loading={sending}
            disabled={!ready}
            onPress={() => void send()}
          />
        </StickyFooter>
      }
    >
      <Text tone="muted">
        {t(recitation ? 'programme.teacher.offer.ledeRecitation' : 'programme.teacher.offer.lede')}
      </Text>
      <OfferTimeBanner time={time} when={when} />
      {times.length === 0 ? null : (
        <OfferTimes
          times={times}
          freeTimes={freeTimes}
          choice={choice}
          minutes={minutes}
          onChange={(next) => {
            setChoice(next);
            setFailure(null);
          }}
        />
      )}
      {terms?.preferences?.durationMinutes == null ? null : (
        <Note>
          {t('weeklyTimes.offer.preference', { minutes: terms.preferences.durationMinutes })}
        </Note>
      )}
      <OfferNotes
        track={track}
        value={notes}
        origin={notesHidden ? 'hidden' : (terms?.lastNotes ?? null) === null ? null : 'earlier'}
        onChange={setNotes}
      />
      <Field label={t('programme.teacher.offer.duration')} {...durationLine()}>
        <Segmented
          accessibilityLabel={t('programme.teacher.offer.duration')}
          options={lengths.map((value) => ({
            value: String(value),
            label: t('common.format.duration', { minutes: value }),
          }))}
          value={String(minutes)}
          onChange={(value) => {
            setMinutes(Number(value) as SessionLengthMinutes);
            setFailure(null);
          }}
        />
      </Field>
      {recitation ? (
        <List>
          <ListRow
            label={t('programme.teacher.offer.sessionCount')}
            value={t('weeklyTimes.offer.recitationCount', {
              count: sessionCount,
              perTime: RECITATION_SESSIONS_PER_WEEKLY_TIME,
            })}
          />
        </List>
      ) : (
        <Field
          label={t('programme.teacher.offer.sessionCount')}
          {...(monthCapped
            ? { hint: t('programme.teacher.offer.monthCap', { max: maxCount }) }
            : {})}
        >
          <Stepper
            value={count}
            min={MIN_OFFER_SESSIONS}
            max={maxCount}
            onChange={setCount}
            onEmpty={setCountEmpty}
            accessibilityLabel={t('programme.teacher.offer.sessionCount')}
          />
        </Field>
      )}
      {recitation || !byMonths ? null : (
        <MonthsLines
          sessionCount={sessionCount}
          weeklyTimes={weeklyTimes}
          rest_piasters={rest_piasters}
        />
      )}
      {amounts === undefined ? null : (
        <Summary
          rows={[
            ...(byMonths
              ? [
                  {
                    label: t('programme.teacher.offer.months'),
                    value: format.number(amounts.monthCount),
                  },
                ]
              : []),
            ...(shares === undefined
              ? [
                  {
                    label: t('programme.teacher.offer.total'),
                    value: formatPounds(amounts.total_piasters, locale),
                    kind: 'total' as const,
                  },
                ]
              : []),
          ]}
        />
      )}
      {expected_piasters === null ? null : <ExpectedShare share_piasters={expected_piasters} />}
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </StackScreen>
  );
}

/** 006:T060 (FR-808): the teacher's expected share in pounds, and that it may differ a little. */
export function ExpectedShare({ share_piasters }: { readonly share_piasters: Piasters }) {
  const t = useT();
  const locale = useLocale();
  return (
    <View style={{ gap: tokens.space['1'] }}>
      <View style={{ paddingHorizontal: tokens.space['4'] }}>
        <Text variant="callout">
          {t('programme.teacher.offer.expectedShare', {
            amount: formatPoundAmount(share_piasters, locale),
          })}
        </Text>
      </View>
      <Note>{t('programme.teacher.offer.expectedShareNote')}</Note>
    </View>
  );
}

/**
 * 006:T044 (§H 56): the count split into months as it is typed: the full months, then the last, each
 * with its month's amount of the rest while the fee is known.
 */
function MonthsLines({
  sessionCount,
  weeklyTimes,
  rest_piasters,
}: {
  readonly sessionCount: number;
  readonly weeklyTimes: number;
  /** The offer's total less the assessment as paid; null while either is unknown. */
  readonly rest_piasters: Piasters | null;
}) {
  const t = useT();
  const locale = useLocale();
  const split = monthsSplitOf(sessionCount, weeklyTimes);
  const months = split.last === null ? split.fullMonths : split.fullMonths + 1;
  const amountOf = (month: number) =>
    rest_piasters === null
      ? null
      : formatPounds(programmeMonthAmount(rest_piasters, sessionCount, month, weeklyTimes), locale);
  return (
    <View style={{ gap: tokens.space['1'] }}>
      {split.fullMonths === 0 ? null : (
        <MonthLine
          line={t('weeklyTimes.offer.monthsFull', {
            months: split.fullMonths,
            sessions: split.perMonth,
          })}
          amount={amountOf(1)}
        />
      )}
      {split.last === null ? null : (
        <MonthLine
          line={t('weeklyTimes.offer.monthsLast', { sessions: split.last })}
          amount={amountOf(months)}
        />
      )}
    </View>
  );
}

/** A months line, then its month's amount when known. */
function MonthLine({ line, amount }: { readonly line: string; readonly amount: string | null }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
      <Text variant="callout" tone="muted">
        {line}
      </Text>
      {amount === null ? null : (
        <Text variant="callout" weight="bold">
          {amount}
        </Text>
      )}
    </View>
  );
}

/**
 * 006:T044 (FR-771; §A 2, §H 45): the student's times, each with «تبديل» and «إزالة»; a removed or
 * swapped time says so with «تراجع». The last kept time cannot be removed. Swapping lists the
 * teacher's free times that pass the day rule. 006:T048 (FR-799, FR-800): in a sheet, those that hold the length alone, confirmed by its button; and each kept time says whether it does.
 */
function OfferTimes({
  times,
  freeTimes,
  choice,
  minutes,
  onChange,
}: {
  readonly times: readonly ProgrammeWeeklyTime[];
  readonly freeTimes: readonly ProgrammeWeeklyTime[];
  readonly choice: OfferTimesChoice;
  /** The session's length as chosen. */
  readonly minutes: SessionLengthMinutes;
  readonly onChange: (choice: OfferTimesChoice) => void;
}) {
  const t = useT();
  const [swapping, setSwapping] = useState<ProgrammeWeeklyTime | null>(null);
  const keptCount = keptTimesOf(times, freeTimes, choice).length;
  const label = useTimeLabel(minutes);
  const undo = (slotId: string) =>
    onChange({
      removed: choice.removed.filter((one) => one !== slotId),
      swaps: choice.swaps.filter(({ fromSlotId }) => fromSlotId !== slotId),
    });
  return (
    <>
      <Section title={t('weeklyTimes.offer.times')}>
        <List>
          {times.map((time) => {
            const removed = choice.removed.includes(time.slotId);
            const swap = choice.swaps.find(({ fromSlotId }) => fromSlotId === time.slotId);
            const swappedTo = freeTimes.find(({ slotId }) => slotId === swap?.toSlotId);
            const kept = swappedTo ?? time;
            const fit = fitOf(kept, minutes);
            const old = swappedTo === undefined ? null : label(time, false);
            return (
              <ListRow
                key={time.slotId}
                leading={<Icon name="calendar" size="md" />}
                label={
                  <View style={{ gap: tokens.space['1'] }}>
                    <Text tone={removed ? 'muted' : 'default'}>
                      {label(kept, !removed && fit.kind === 'stretches')}
                    </Text>
                    {removed ? (
                      <Text variant="caption" tone="muted">
                        {t('weeklyTimes.offer.removed')}
                      </Text>
                    ) : (
                      <>
                        {old === null ? null : (
                          <Text variant="caption" tone="muted">
                            {fit.kind === 'stretches'
                              ? t('weeklyTimes.offer.swappedStretched', { old, added: fit.added })
                              : t('weeklyTimes.offer.swapped', { old })}
                          </Text>
                        )}
                        {old !== null && fit.kind !== 'blocked' ? null : (
                          <FitLine fit={fit} own={kept.durationMinutes} />
                        )}
                      </>
                    )}
                  </View>
                }
                trailing={
                  <View style={{ flexDirection: 'row', gap: tokens.space['3'] }}>
                    {removed || swappedTo !== undefined ? (
                      <TextLink
                        label={t('weeklyTimes.offer.undo')}
                        role="button"
                        onPress={() => undo(time.slotId)}
                      />
                    ) : (
                      <>
                        <TextLink
                          label={t('weeklyTimes.offer.swap')}
                          role="button"
                          onPress={() => setSwapping(time)}
                        />
                        <TextLink
                          label={t('weeklyTimes.offer.remove')}
                          variant="danger"
                          role="button"
                          disabled={keptCount <= 1}
                          onPress={() => {
                            setSwapping(null);
                            onChange({ ...choice, removed: [...choice.removed, time.slotId] });
                          }}
                        />
                      </>
                    )}
                  </View>
                }
              />
            );
          })}
        </List>
      </Section>
      {swapping === null ? null : (
        <SwapSheet
          time={swapping}
          choices={swapChoicesOf(times, freeTimes, choice, swapping.slotId)}
          otherDays={[
            ...new Set(
              keptTimesOf(times, freeTimes, {
                ...choice,
                removed: [...choice.removed, swapping.slotId],
              }).map(({ dayOfWeek }) => dayOfWeek),
            ),
          ]}
          minutes={minutes}
          onClose={() => setSwapping(null)}
          onChoose={(toSlotId) => {
            setSwapping(null);
            onChange({
              ...choice,
              swaps: [...choice.swaps, { fromSlotId: swapping.slotId, toSlotId }],
            });
          }}
        />
      )}
    </>
  );
}

/** 006:T048 (FR-799): under a time, its own length, that it stretches or what is in the way. */
function FitLine({ fit, own }: { readonly fit: Fit; readonly own: number }) {
  const t = useT();
  const format = useFormatters();
  if (fit.kind !== 'blocked') {
    return (
      <Text variant="caption" tone="muted">
        {fit.kind === 'holds'
          ? t('common.format.duration', { minutes: own })
          : t('weeklyTimes.offer.stretches', { added: fit.added })}
      </Text>
    );
  }
  const name = fit.by?.studentName ?? null;
  return (
    <Text variant="caption" tone="danger">
      {name === null || fit.by === null
        ? t('weeklyTimes.offer.stretchBlocked')
        : t('weeklyTimes.offer.stretchBlockedBy', {
            name,
            time: format.wallClock(fit.by.startTimeLocal),
          })}
    </Text>
  );
}

/**
 * 006:T048 (FR-800): the free times that hold the length, by themselves or stretched. A press selects
 * one; the button swaps, off until then (the owner's answer 3 of 2026-12-15). Closing swaps nothing.
 */
function SwapSheet({
  time,
  choices,
  otherDays,
  minutes,
  onClose,
  onChoose,
}: {
  /** The student's time swapped. */
  readonly time: ProgrammeWeeklyTime;
  /** The teacher's free times that pass the day rule (`swapChoicesOf`). */
  readonly choices: readonly ProgrammeWeeklyTime[];
  /** The days of the student's other kept times, where no time is offered. */
  readonly otherDays: readonly number[];
  readonly minutes: SessionLengthMinutes;
  readonly onClose: () => void;
  readonly onChoose: (slotId: string) => void;
}) {
  const t = useT();
  const format = useFormatters();
  const label = useTimeLabel(minutes);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = choices.find(({ slotId }) => slotId === selectedId);
  const [otherDay, ...moreDays] = otherDays;
  const options = choices.flatMap((free) => {
    const fit = fitOf(free, minutes);
    if (fit.kind === 'blocked') return [];
    const own = free.durationMinutes;
    return [
      {
        value: free.slotId,
        label: label(free, fit.kind === 'stretches'),
        hint:
          fit.kind === 'stretches'
            ? t('weeklyTimes.offer.swapStretches', { minutes: own, added: fit.added })
            : t('weeklyTimes.offer.swapHolds', { minutes: own }),
      },
    ];
  });
  return (
    <Sheet
      open
      onClose={onClose}
      title={t('weeklyTimes.offer.swapTitle', {
        day: format.weekday(time.dayOfWeek),
        time: format.wallClock(time.startTimeLocal),
      })}
    >
      <View style={{ gap: tokens.space['3'] }}>
        <Text variant="callout" tone="muted">
          {options.length === 0
            ? t('weeklyTimes.request.noOptions')
            : t('weeklyTimes.offer.swapLede', { minutes })}
        </Text>
        {options.length === 0 ? null : (
          <>
            <Picker
              options={options}
              {...(selected === undefined ? {} : { value: selected.slotId })}
              onChange={setSelectedId}
            />
            <Note>
              {t('weeklyTimes.offer.swapHidden', {
                minutes,
                others: otherDay === undefined ? 'none' : moreDays.length === 0 ? 'one' : 'more',
                day: otherDay === undefined ? '' : format.weekday(otherDay),
              })}
            </Note>
            <Button
              label={
                selected === undefined
                  ? t('weeklyTimes.offer.swap')
                  : t('weeklyTimes.offer.swapConfirm', {
                      day: format.weekday(selected.dayOfWeek),
                      time: format.wallClock(selected.startTimeLocal),
                    })
              }
              layout="block"
              disabled={selected === undefined}
              onPress={() => {
                if (selected !== undefined) onChoose(selected.slotId);
              }}
            />
          </>
        )}
      </View>
    </Sheet>
  );
}
