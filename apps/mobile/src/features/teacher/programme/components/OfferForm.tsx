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
// the field says so before any press («الحد الأقصى {max} حصص، أي شهر واحد.»), a count above it is the
// field's error and nothing is sent; `recitation_sessions_above_month` in a race is said in its words.
// Absent, today's 1 to 200.
// 006:T044 (B-MW lane f; SRS DEC-121, DEC-122; FR-771, FR-772; owner-decisions §A 2, §H 45, §H 54
// to §H 58): the student's weekly times (`offerTerms.times`), each kept, removed («إزالة هذا الموعد»,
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
import type { PackageTrack, ProgrammeOfferTerms, SessionLengthMinutes } from '@ijazah/contracts';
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
  shareLeft,
  toPlainNumber,
} from '@ijazah/money';
import { useState } from 'react';
import { View } from 'react-native';

import {
  Banner,
  Button,
  Field,
  Input,
  Segmented,
  Slot,
  Summary,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { formatPounds, useFormatters } from '../../../../lib/formatters';
import { offerCountOf } from '../../packages';
import { type OfferTerms } from '../api';
import { offerLengthsOf, offerNotesOf, offerPriceOf } from '../gates';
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

function offerRefusalOf(caught: unknown): ErrorMessage {
  if (errorCodeOf(caught) === 'SLOT_TAKEN') return { key: 'weeklyTimes.offer.refusal.slotTaken' };
  const cause = errorDetailsOf(caught).find(({ path }) => path === 'cause')?.code;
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
        <Text variant="caption" tone="muted">
          {t(
            origin === 'hidden'
              ? 'programme.teacher.offer.notesHidden'
              : 'programme.teacher.offer.notesFromBefore',
          )}
        </Text>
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
      <Text variant="caption" tone="muted">
        {t('programme.teacher.offer.notesShown')}
      </Text>
    </View>
  );
}

export function OfferForm({
  terms,
  track,
  assessmentPaid,
  offerDueAt,
  when,
  notesHidden = false,
  onSend,
}: {
  /** The offer's terms the server answers: the weekly time's length and the package's prices. */
  readonly terms: ProgrammeOfferTerms | null;
  /** 006:T044: the enrollment's track; a recitation offer's count is 4 × N, not chosen. */
  readonly track: PackageTrack;
  /** The assessment's fee as paid; null while unknown. */
  readonly assessmentPaid: number | null;
  /** The offer's deadline (`offerDueAt`), drawn while the server answers one. */
  readonly offerDueAt: string | null;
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
  const [countText, setCountText] = useState('');
  const [choice, setChoice] = useState<OfferTimesChoice>({ removed: [], swaps: [] });
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);

  const times = terms?.times ?? [];
  const freeTimes = terms?.freeTimes ?? [];
  const kept = keptTimesOf(times, freeTimes, choice);
  // An answer of a server before 006:T040 names no times: one weekly time, as before.
  const weeklyTimes = times.length === 0 ? 1 : kept.length;
  const recitation = track === 'recitation';
  const notesText = offerNotesOf(notes);
  const maxCount = terms?.maxSessionCount ?? MAX_PROGRAMME_SESSION_COUNT;
  const monthCapped = !recitation && maxCount < MAX_PROGRAMME_SESSION_COUNT;
  const typedCount = offerCountOf(countText);
  const sessionCount = recitation
    ? recitationCountOf(weeklyTimes)
    : typedCount !== null && typedCount <= maxCount
      ? typedCount
      : null;
  const countWrong = !recitation && countText.trim() !== '' && sessionCount === null;
  const lengths = terms === null ? [] : offerLengthsOf(terms);
  const price_piasters =
    terms === null || !lengths.includes(minutes) ? undefined : offerPriceOf(terms, minutes);
  const amounts =
    price_piasters !== undefined && sessionCount !== null
      ? programmeOfferAmounts(price_piasters, sessionCount, weeklyTimes)
      : undefined;
  const ready =
    notesText !== null &&
    sessionCount !== null &&
    weeklyTimes > 0 &&
    lengths.includes(minutes) &&
    !sending;

  async function send(): Promise<void> {
    if (notesText === null || sessionCount === null) return;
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
      setFailure(offerRefusalOf(caught));
    } finally {
      setSending(false);
    }
  }

  return (
    <View style={{ gap: tokens.space['3'] }}>
      <Text variant="headline">{t('programme.teacher.offer.title')}</Text>
      <Text tone="muted">{t('programme.teacher.offer.lede')}</Text>
      {offerDueAt === null ? null : (
        <Banner icon={{ name: 'clock' }} tone="info">
          {t('programme.teacher.offer.dueBy', { when: when(offerDueAt) })}
        </Banner>
      )}
      {times.length === 0 ? null : (
        <OfferTimes
          times={times}
          freeTimes={freeTimes}
          choice={choice}
          onChange={(next) => {
            setChoice(next);
            setFailure(null);
          }}
        />
      )}
      {terms?.preferences?.durationMinutes == null ? null : (
        <Text variant="callout" tone="muted">
          {t('weeklyTimes.offer.preference', { minutes: terms.preferences.durationMinutes })}
        </Text>
      )}
      <OfferNotes
        track={track}
        value={notes}
        origin={notesHidden ? 'hidden' : (terms?.lastNotes ?? null) === null ? null : 'earlier'}
        onChange={setNotes}
      />
      <Field
        label={t('programme.teacher.offer.duration')}
        hint={t('programme.teacher.offer.durationHint')}
      >
        <Segmented
          accessibilityLabel={t('programme.teacher.offer.duration')}
          options={lengths.map((value) => ({
            value: String(value),
            label: t('teacher.packages.editor.durationOption', { minutes: value }),
          }))}
          value={String(minutes)}
          onChange={(value) => setMinutes(Number(value) as SessionLengthMinutes)}
        />
      </Field>
      {recitation ? (
        <Text variant="callout">
          {t('weeklyTimes.offer.recitationCount', {
            count: recitationCountOf(weeklyTimes),
            times: weeklyTimes,
            perTime: RECITATION_SESSIONS_PER_WEEKLY_TIME,
          })}
        </Text>
      ) : (
        <Field
          label={t('programme.teacher.offer.sessionCount')}
          {...(monthCapped
            ? { hint: t('programme.teacher.offer.monthCap', { max: maxCount }) }
            : {})}
          {...(countWrong
            ? {
                error: t('programme.teacher.offer.countError', {
                  min: MIN_OFFER_SESSIONS,
                  max: maxCount,
                }),
              }
            : {})}
        >
          <Input value={countText} onChangeText={setCountText} keyboard="numeric" />
        </Field>
      )}
      {recitation || sessionCount === null ? null : (
        <MonthsLines
          sessionCount={sessionCount}
          weeklyTimes={weeklyTimes}
          rest_piasters={
            amounts === undefined || assessmentPaid === null
              ? null
              : shareLeft(amounts.total_piasters, [], piasters(assessmentPaid))
          }
        />
      )}
      {amounts === undefined ? null : (
        <Summary
          rows={[
            {
              label: t('programme.teacher.offer.months'),
              value: format.number(amounts.monthCount),
            },
            {
              label: t('programme.teacher.offer.total'),
              value: formatPounds(amounts.total_piasters, locale),
              kind: 'total',
            },
          ]}
        />
      )}
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
      <Button
        label={t('programme.teacher.offer.send')}
        layout="block"
        loading={sending}
        disabled={!ready}
        onPress={() => void send()}
      />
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
    rest_piasters === null || toPlainNumber(rest_piasters) === 0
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
 * 006:T044 (FR-771; §A 2, §H 45): the student's times, each with «إزالة هذا الموعد» and «تبديل هذا
 * الموعد»; a removed or swapped time says so with «تراجع». The last kept time cannot be removed.
 * Swapping lists the teacher's free times that pass the day rule; one press chooses.
 */
function OfferTimes({
  times,
  freeTimes,
  choice,
  onChange,
}: {
  readonly times: readonly ProgrammeWeeklyTime[];
  readonly freeTimes: readonly ProgrammeWeeklyTime[];
  readonly choice: OfferTimesChoice;
  readonly onChange: (choice: OfferTimesChoice) => void;
}) {
  const t = useT();
  const format = useFormatters();
  const [swapping, setSwapping] = useState<string | null>(null);
  const keptCount = keptTimesOf(times, freeTimes, choice).length;
  const label = (time: ProgrammeWeeklyTime) =>
    t('common.format.dateTime', {
      date: format.weekday(time.dayOfWeek),
      time: format.wallClock(time.startTimeLocal),
    });
  const undo = (slotId: string) =>
    onChange({
      removed: choice.removed.filter((one) => one !== slotId),
      swaps: choice.swaps.filter(({ fromSlotId }) => fromSlotId !== slotId),
    });
  return (
    <View style={{ gap: tokens.space['2'] }}>
      <Text variant="callout" weight="medium">
        {t('weeklyTimes.offer.times')}
      </Text>
      {times.map((time) => {
        const removed = choice.removed.includes(time.slotId);
        const swap = choice.swaps.find(({ fromSlotId }) => fromSlotId === time.slotId);
        const swappedTo = freeTimes.find(({ slotId }) => slotId === swap?.toSlotId);
        const choices =
          swapping === time.slotId ? swapChoicesOf(times, freeTimes, choice, time.slotId) : [];
        return (
          <View key={time.slotId} style={{ gap: tokens.space['2'] }}>
            {removed ? (
              <Slot label={label(time)} state="disabled" />
            ) : swappedTo !== undefined ? (
              <Text variant="callout">
                {t('weeklyTimes.offer.swapped', { old: label(time), new: label(swappedTo) })}
              </Text>
            ) : (
              <Slot label={label(time)} state="selected" />
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
              {removed || swappedTo !== undefined ? (
                <Button
                  label={t('weeklyTimes.offer.undo')}
                  variant="ghost"
                  onPress={() => undo(time.slotId)}
                />
              ) : (
                <>
                  <Button
                    label={t('weeklyTimes.offer.remove')}
                    variant="ghost"
                    disabled={keptCount <= 1}
                    onPress={() => {
                      setSwapping(null);
                      onChange({ ...choice, removed: [...choice.removed, time.slotId] });
                    }}
                  />
                  <Button
                    label={t('weeklyTimes.offer.swap')}
                    variant="ghost"
                    onPress={() => setSwapping(swapping === time.slotId ? null : time.slotId)}
                  />
                </>
              )}
            </View>
            {swapping === time.slotId ? (
              <View style={{ gap: tokens.space['2'] }}>
                <Text variant="caption" tone="muted">
                  {choices.length === 0
                    ? t('weeklyTimes.request.noOptions')
                    : t('weeklyTimes.offer.chooseNew')}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
                  {choices.map((free) => (
                    <Slot
                      key={free.slotId}
                      label={label(free)}
                      onPress={() => {
                        setSwapping(null);
                        onChange({
                          ...choice,
                          swaps: [
                            ...choice.swaps,
                            { fromSlotId: time.slotId, toSlotId: free.slotId },
                          ],
                        });
                      }}
                    />
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
