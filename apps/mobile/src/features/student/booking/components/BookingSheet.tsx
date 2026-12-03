// T044 (FR-350, FR-351, FR-386; screens.md §5 BookingSheet and SlotTaken): the booking sheet over the
// teacher's page, for the package the student chose there. It shows the package with its track and
// the teacher's city, then the slots `booking.slots` offers: each as the teacher set it, in the
// teacher's zone, and, when the student lives in another zone, as its first session falls in the
// student's (ADR 0009 D5). The chosen slot's first and last session dates come from the answer
// (FR-368's rule, from now). «متابعة إلى الدفع» stays disabled until a free slot is chosen, then
// places the hold with the key kept for that choice (FR-106): a retry after a lost answer is one
// hold, another slot is a new key. On the hold it closes and goes to the checkout; `SLOT_TAKEN` keeps
// it open with the taken slot marked booked and disabled (`SlotTaken`); `PREVIOUS_CHECKOUT` goes to
// `CheckoutPrevious` (FR-BOOK-12); any other refusal is the generic failure. The sheet is a window of
// its own over every screen, so it closes before the next screen opens.
// 006:T019 (FR-701, DEC-94): a programme package books its assessment: the line names it, each
// weekly time `booking.slots` answers (at least the assessment's length, none overlapping the
// student's own programme's time) is offered with its own length, and the time chosen says the
// programme's sessions there last up to that length and when the assessment falls.
// 006:T030 (B-FA; SRS DEC-115; FR-738 to FR-745; the conflict check's §2.2 and §2.8): on a programme
// package, the student's free allowance on its track (`booking.assessment.freeStatus`): the free
// assessments left and until when, the next day another may be booked, or the day's places taken;
// nothing with no open offer, the allowance used up or the period over. While one is available,
// «احجز مجانًا» beside the pay option holds the time with the choice's key, as the pay option does,
// then books it free on that hold with the summary the hold answered, keyed once per choice
// (`booking.assessment.bookFree`): no gateway call; the enrollment opens. Each refusal of the free
// booking is said in its words and the sheet stays open, the pay option continuing on the same hold.
// 006:T030 (B-FA; SRS DEC-116, FR-761; Q-p4 (a)): a recitation package the profile answers
// `bookAgainOpen` on is booked with no assessment: no assessment line, no allowance read, «احجز
// مجددًا» alone, the time held with the choice's key then booked on that hold, keyed once per choice
// (`booking.programme.bookAgain`): no gateway call; the enrollment opens. A refusal in a race
// (`assessment_needed`, `feature_off`) is said in its words, the sheet open.
// 006:T043 (B-MW lane f; SRS DEC-121; FR-766 to FR-770; owner-decisions §A 1 to 4, §H 58): the
// student picks how many weekly times, one to `maxWeeklyTimes` (absent, one), then that many times;
// a second time on a day already chosen (the slot's stored day, the teacher's zone) is refused in
// place. Continue waits for the count. A programme package says what is held now (the times) and
// what goes to the teacher as information only (the preferred length, optional, the one preference
// left). The hold sends `slotIds`, keyed once per set of times; the assessment falls on the earliest
// chosen time. Each `CONFLICT` cause of the times is said in its words; `SLOT_TAKEN` marks the slot
// the server names. Q-f5 (owner-decisions §H 63: off = hidden): `platform.publicConfig.weeklyTimes.
// multiple` off, the sheet asks for one time; unread or not sent, `maxWeeklyTimes` alone decides.
import {
  type BookAgainRefusal,
  type BookFreeRefusal,
  type BookingSlot,
  type CheckoutHoldOutput,
  type DiscoveryTeacherPackage,
  type FreeStatusOutput,
  SESSION_LENGTHS_MINUTES,
  type SessionLengthMinutes,
  type WeeklyTimesRefusal,
} from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';

import {
  Badge,
  Banner,
  Button,
  Chip,
  EmptyState,
  Field,
  Segmented,
  Sheet,
  Skeleton,
  Slot,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { errorCodeOf, errorDetailsOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { useFormatters, weekdayIn } from '../../../../lib/formatters';
import { useSubjectName } from '../../../../lib/subjects';
import { NotLoaded } from '../../../shared/states';
import { quotedOf } from '../../checkout/api';
import { usePublicConfig } from '../../checkout/outcome-api';
import { TRACK_LABEL } from '../../discovery/tracks';
import { ENROLLMENT_ROUTE } from '../../enrollments/api';
import { useBookAgain, useBookFree, useBookingSlots, useFreeStatus, useHold } from '../api';

/** The weekly times chosen, in the order chosen, and the idempotency key their hold is sent with. */
interface Choice {
  readonly slotIds: readonly string[];
  readonly key: string;
}

/** 006:T043: the times' `CONFLICT` causes on the hold (FR-766 to FR-768), each in its words. */
const TIMES_REFUSAL: Readonly<Record<WeeklyTimesRefusal, MessageKey>> = {
  weekly_times_same_day: 'weeklyTimes.booking.sameDay',
  weekly_times_above_cap: 'weeklyTimes.booking.aboveCap',
  weekly_times_disabled: 'weeklyTimes.booking.disabled',
  weekly_times_mixed_zones: 'weeklyTimes.booking.mixedZones',
};

function timesRefusalOf(caught: unknown): WeeklyTimesRefusal | undefined {
  const cause = errorDetailsOf(caught).find(({ path }) => path === 'cause')?.code;
  return errorCodeOf(caught) === 'CONFLICT' && cause !== undefined && Object.hasOwn(TIMES_REFUSAL, cause)
    ? (cause as WeeklyTimesRefusal)
    : undefined;
}

/** The chosen time that starts first: the assessment's (FR-770). */
function earliestOf(chosen: readonly BookingSlot[]): BookingSlot | undefined {
  return chosen.reduce<BookingSlot | undefined>(
    (first, slot) =>
      first === undefined || slot.firstSession.startsAt < first.firstSession.startsAt ? slot : first,
    undefined,
  );
}

/** `booking.assessment.bookFree`'s refusals, each in its words (FR-738 to FR-742). */
const FREE_REFUSAL: Readonly<Record<Exclude<BookFreeRefusal, 'free_wait_days'>, MessageKey>> = {
  free_off: 'student.freeAssessment.refused.freeOff',
  free_used_up: 'student.freeAssessment.refused.usedUp',
  free_period_ended: 'student.freeAssessment.refused.periodEnded',
  free_cap_today: 'student.freeAssessment.capToday',
  assessment_fee_unset: 'student.freeAssessment.refused.feeUnset',
};

function isFreeRefusal(cause: string): cause is keyof typeof FREE_REFUSAL {
  return Object.hasOwn(FREE_REFUSAL, cause);
}

/**
 * The words for a refused free booking: its cause's, `free_wait_days` with the next day the server
 * names (a calendar date); any other refusal the generic failure.
 */
function freeRefusalOf(caught: unknown, calendarDate: (date: string) => string): ErrorMessage {
  const details = errorDetailsOf(caught);
  const cause = details.find(({ path }) => path === 'cause')?.code;
  if (errorCodeOf(caught) === 'CONFLICT' && cause !== undefined) {
    const nextDay = details.find(({ path }) => path === 'nextDay')?.code;
    if (cause === 'free_wait_days' && nextDay !== undefined) {
      return { key: 'student.freeAssessment.nextDay', values: { date: calendarDate(nextDay) } };
    }
    if (isFreeRefusal(cause)) return { key: FREE_REFUSAL[cause] };
  }
  return genericErrorKey(caught, 'common.state.actionError');
}

/**
 * `booking.programme.bookAgain`'s refusals in a race, each in its words; `feature_off` is the switch
 * of FR-763.
 */
const AGAIN_REFUSAL: Readonly<Record<BookAgainRefusal, MessageKey>> = {
  assessment_needed: 'student.bookAgain.refused.assessmentNeeded',
  feature_off: 'student.bookAgain.refused.off',
};

function againRefusalOf(caught: unknown): ErrorMessage {
  const cause = errorDetailsOf(caught).find(({ path }) => path === 'cause')?.code;
  if (
    errorCodeOf(caught) === 'CONFLICT' &&
    cause !== undefined &&
    Object.hasOwn(AGAIN_REFUSAL, cause)
  ) {
    return { key: AGAIN_REFUSAL[cause as keyof typeof AGAIN_REFUSAL] };
  }
  return genericErrorKey(caught, 'common.state.actionError');
}

/** The fraction of the screen the sheet may take; the slots scroll inside it. */
const SHEET_HEIGHT = 0.9;

export function BookingSheet({
  item,
  onClose,
}: {
  /** The package chosen on the teacher's page. */
  readonly item: DiscoveryTeacherPackage;
  readonly onClose: () => void;
}) {
  const t = useT();
  const slots = useBookingSlots(item.packageId);
  const answer = slots.data;
  const multiple = usePublicConfig().data?.weeklyTimes?.multiple ?? true;
  return (
    <Sheet open onClose={onClose} title={t('student.booking.title')} snapPoints={[SHEET_HEIGHT]}>
      {answer === undefined ? (
        <NotLoaded
          failed={slots.isError}
          error={slots.error}
          onRetry={() => void slots.refetch()}
          loading={<Skeleton shape="block" />}
        />
      ) : (
        <Booking
          item={item}
          teacherZone={answer.teacherTimezone}
          slots={answer.slots}
          maxTimes={multiple ? Math.max(1, answer.maxWeeklyTimes ?? 1) : 1}
          onClose={onClose}
        />
      )}
    </Sheet>
  );
}

function Booking({
  item,
  teacherZone,
  slots,
  maxTimes,
  onClose,
}: {
  readonly item: DiscoveryTeacherPackage;
  readonly teacherZone: string;
  readonly slots: readonly BookingSlot[];
  /** 006:T043: the most weekly times the student may pick (`maxWeeklyTimes`), one at least. */
  readonly maxTimes: number;
  readonly onClose: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const hold = useHold();
  const programme = item.isProgramme === true;
  const again = item.isProgramme === true && item.bookAgainOpen === true;
  const allowance = useFreeStatus(item.track, programme && !again).data;
  const bookFree = useBookFree(item.track);
  const bookAgain = useBookAgain();
  const studentZone = useMe().data?.timezone;
  const [wanted, setCount] = useState(1);
  // The switch may turn several times off after a count was chosen: the count follows it.
  const count = Math.min(wanted, maxTimes);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [preferred, setPreferred] = useState<SessionLengthMinutes | null>(null);
  const [taken, setTaken] = useState<readonly string[]>([]);
  const [lastTaken, setLastTaken] = useState<BookingSlot | null>(null);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const [busy, setBusy] = useState<'pay' | 'free' | 'again' | null>(null);
  const picked = (choice?.slotIds ?? []).filter((slotId) => !taken.includes(slotId));
  const chosen = picked.flatMap((slotId) => slots.filter((slot) => slot.slotId === slotId));
  const complete = chosen.length === count;
  const otherZone =
    studentZone === undefined || studentZone === teacherZone ? undefined : studentZone;
  const freeOpen = programme && !again && allowance?.state === 'available';
  // 006:T030: the free booking's (or the booking again's) key, drawn on its first send for the choice and kept for it, so a
  // retry after a lost answer is one booking and another slot is a new one.
  const freeKeyed = useRef<{ readonly choice: Choice; readonly key: string } | null>(null);
  const freeKeyOf = (of: Choice): string => {
    if (freeKeyed.current?.choice !== of)
      freeKeyed.current = { choice: of, key: Crypto.randomUUID() };
    return freeKeyed.current.key;
  };
  const label = (slot: BookingSlot) => {
    const when = t('common.format.dateTime', {
      date: format.weekday(slot.dayOfWeek),
      time: format.wallClock(slot.startTimeLocal),
    });
    return programme
      ? t('programme.student.booking.slot', { slot: when, minutes: slot.durationMinutes })
      : when;
  };

  /** A new set of times: a new key, so another set is another hold (FR-106). */
  function pick(slotIds: readonly string[]): void {
    setChoice(slotIds.length === 0 ? null : { slotIds, key: Crypto.randomUUID() });
  }

  function choose(slot: BookingSlot): void {
    setFailure(null);
    if (picked.includes(slot.slotId)) {
      if (count > 1) pick(picked.filter((slotId) => slotId !== slot.slotId));
      return;
    }
    if (count === 1) {
      pick([slot.slotId]);
      return;
    }
    // FR-766: never two times on one day, the slot's stored day (the teacher's zone, §A 4).
    if (chosen.some(({ dayOfWeek }) => dayOfWeek === slot.dayOfWeek)) {
      setFailure({ key: 'weeklyTimes.booking.sameDay' });
      return;
    }
    if (picked.length < count) pick([...picked, slot.slotId]);
  }

  function chooseCount(next: number): void {
    setCount(next);
    setFailure(null);
    if (picked.length > next) pick(picked.slice(0, next));
  }

  /** The chosen times held with the choice's key; undefined, said in place, when refused. */
  async function held(of: Choice): Promise<CheckoutHoldOutput | undefined> {
    try {
      return await hold.place({
        packageId: item.packageId,
        slotIds: picked,
        ...(programme && preferred !== null ? { preferences: { durationMinutes: preferred } } : {}),
        idempotencyKey: of.key,
      });
    } catch (caught: unknown) {
      const code = errorCodeOf(caught);
      const refusal = timesRefusalOf(caught);
      if (code === 'SLOT_TAKEN') {
        const named = errorDetailsOf(caught).find(({ path }) => path === 'slotId')?.code;
        const slotId = named ?? (picked.length === 1 ? picked[0] : undefined);
        const slot = slots.find((one) => one.slotId === slotId);
        if (slot === undefined) {
          setFailure(genericErrorKey(caught, 'common.state.actionError'));
        } else {
          setTaken((before) => [...before, slot.slotId]);
          setLastTaken(slot);
          pick(picked.filter((one) => one !== slot.slotId));
        }
      } else if (code === 'PREVIOUS_CHECKOUT') {
        onClose();
        router.push('/(student)/checkout/previous');
      } else if (refusal !== undefined) {
        setLastTaken(null);
        // The switch «تعدد المواعيد» off: one time, the first chosen kept (FR-787).
        if (refusal === 'weekly_times_disabled') chooseCount(1);
        setFailure({ key: TIMES_REFUSAL[refusal] });
      } else {
        setFailure(genericErrorKey(caught, 'common.state.actionError'));
      }
      return undefined;
    }
  }

  async function proceed(): Promise<void> {
    if (!complete || choice === null) return;
    setBusy('pay');
    setFailure(null);
    try {
      if ((await held(choice)) === undefined) return;
      onClose();
      router.push('/(student)/checkout');
    } finally {
      setBusy(null);
    }
  }

  /** 006:T030: the chosen times held, then booked free on that hold; no gateway call (FR-743). */
  async function proceedFree(): Promise<void> {
    if (!complete || choice === null) return;
    setBusy('free');
    setFailure(null);
    try {
      const answer = await held(choice);
      if (answer === undefined) return;
      const { enrollmentId } = await bookFree.book({
        holdId: answer.holdId,
        quoted: quotedOf(answer.summary),
        idempotencyKey: freeKeyOf(choice),
      });
      onClose();
      router.push({ pathname: ENROLLMENT_ROUTE, params: { id: enrollmentId } });
    } catch (caught: unknown) {
      setFailure(freeRefusalOf(caught, format.calendarDate));
    } finally {
      setBusy(null);
    }
  }

  /** 006:T030: the chosen times held, then booked with no assessment on that hold; no gateway call. */
  async function proceedAgain(): Promise<void> {
    if (!complete || choice === null) return;
    setBusy('again');
    setFailure(null);
    try {
      const answer = await held(choice);
      if (answer === undefined) return;
      const { enrollmentId } = await bookAgain.book({
        holdId: answer.holdId,
        quoted: quotedOf(answer.summary),
        idempotencyKey: freeKeyOf(choice),
      });
      onClose();
      router.push({ pathname: ENROLLMENT_ROUTE, params: { id: enrollmentId } });
    } catch (caught: unknown) {
      setFailure(againRefusalOf(caught));
    } finally {
      setBusy(null);
    }
  }

  if (slots.length === 0) {
    return (
      <>
        <PackageLine item={item} teacherZone={teacherZone} />
        <EmptyState
          icon={{ name: 'calendar' }}
          title={t('student.booking.noSlots.title')}
          text={t('student.booking.noSlots.text')}
          action={{ label: t('student.booking.noSlots.action'), onPress: onClose }}
        />
      </>
    );
  }

  return (
    <>
      <PackageLine item={item} teacherZone={teacherZone} />
      {programme && !again ? (
        <FreeLines allowance={allowance} zone={studentZone ?? teacherZone} />
      ) : null}
      {failure !== null ? (
        <Alert text={t(failure.key, failure.values)} />
      ) : lastTaken !== null ? (
        <Alert text={t('student.booking.slotTaken', { slot: label(lastTaken) })} />
      ) : null}
      <ScrollView style={{ flexGrow: 0, flexShrink: 1 }}>
        <View style={{ gap: tokens.space['3'] }}>
          {maxTimes > 1 ? (
            <Field label={t('weeklyTimes.booking.count')}>
              <Segmented
                accessibilityLabel={t('weeklyTimes.booking.count')}
                options={Array.from({ length: maxTimes }, (_unused, index) => ({
                  value: String(index + 1),
                  label: format.number(index + 1),
                }))}
                value={String(count)}
                onChange={(value) => chooseCount(Number(value))}
              />
            </Field>
          ) : null}
          <Text variant="headline">{t('student.booking.availableSlots')}</Text>
          {count > 1 ? (
            <Text variant="callout" tone="muted">
              {t('weeklyTimes.booking.choose', { count })}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
            {slots.map((slot) => (
              <SlotChoice
                key={slot.slotId}
                label={label(slot)}
                startsAt={slot.firstSession.startsAt}
                otherZone={otherZone}
                state={
                  taken.includes(slot.slotId)
                    ? 'taken'
                    : picked.includes(slot.slotId)
                      ? 'selected'
                      : 'available'
                }
                onPress={() => choose(slot)}
              />
            ))}
          </View>
          {chosen.length === 0 || again ? null : programme ? (
            <AssessmentLines chosen={chosen} teacherZone={teacherZone} />
          ) : (
            chosen.map((slot) => (
              <Text key={slot.slotId} variant="callout" tone="muted">
                {t('student.booking.range', {
                  firstDate: format.date(slot.firstSession.startsAt, teacherZone),
                  time: format.time(slot.firstSession.startsAt, teacherZone),
                  lastDate: format.date(slot.lastSession.startsAt, teacherZone),
                })}
              </Text>
            ))
          )}
          {programme ? <HeldLines preferred={preferred} onPrefer={setPreferred} /> : null}
        </View>
      </ScrollView>
      <View style={{ gap: tokens.space['2'] }}>
        {again ? (
          <Button
            label={t('student.bookAgain.action')}
            layout="block"
            loading={busy === 'again'}
            disabled={busy !== null || !complete}
            onPress={() => void proceedAgain()}
          />
        ) : null}
        {freeOpen ? (
          <Button
            label={t('student.freeAssessment.bookFree')}
            layout="block"
            loading={busy === 'free'}
            disabled={busy !== null || !complete}
            onPress={() => void proceedFree()}
          />
        ) : null}
        {again ? null : (
          <Button
            label={t('student.booking.continueToPayment')}
            variant={freeOpen ? 'secondary' : 'primary'}
            layout="block"
            loading={busy === 'pay'}
            disabled={busy !== null || !complete}
            onPress={() => void proceed()}
          />
        )}
      </View>
    </>
  );
}

/**
 * 006:T030 (FR-745): the free allowance's lines while the track's offer is open: the free
 * assessments left and, when the period or the offer's end date ends them, until when, in the
 * student's zone; the next day another may be booked; or the day's places taken. Nothing otherwise.
 */
function FreeLines({
  allowance,
  zone,
}: {
  readonly allowance: FreeStatusOutput | undefined;
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  if (allowance?.state === 'available') {
    return (
      <View style={{ gap: tokens.space['1'] }}>
        <Text variant="callout" weight="medium">
          {t('student.freeAssessment.remaining', { count: allowance.remaining })}
        </Text>
        {allowance.until === null ? null : (
          <Text variant="caption" tone="muted">
            {t('student.freeAssessment.until', { date: format.date(allowance.until, zone) })}
          </Text>
        )}
      </View>
    );
  }
  if (allowance?.state === 'wait') {
    return (
      <Text variant="callout" tone="muted">
        {t('student.freeAssessment.nextDay', { date: format.calendarDate(allowance.nextDay) })}
      </Text>
    );
  }
  if (allowance?.state === 'cap_today') {
    return (
      <Text variant="callout" tone="muted">
        {t('student.freeAssessment.capToday')}
      </Text>
    );
  }
  return null;
}

/** «{subject} · N × M دقيقة · بتوقيت {city}» with the track's badge, in the teacher's city (D5). */
function PackageLine({
  item,
  teacherZone,
}: {
  readonly item: DiscoveryTeacherPackage;
  readonly teacherZone: string;
}) {
  const t = useT();
  const locale = useLocale();
  const nameOf = useSubjectName();
  const city = cityOf(teacherZone, locale) ?? teacherZone;
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: tokens.space['2'],
      }}
    >
      <Text variant="callout">
        {item.isProgramme === true
          ? t('programme.student.booking.packageLine', { subject: nameOf(item.subject), city })
          : t('student.booking.packageLine', {
              subject: nameOf(item.subject),
              sessions: item.sessionCount,
              minutes: item.sessionDurationMinutes,
              city,
            })}
      </Text>
      <Badge
        label={t(TRACK_LABEL[item.track])}
        tone={item.track === 'ijazah_track' ? 'accent' : 'neutral'}
      />
    </View>
  );
}

/**
 * 006:T019: the weekly time chosen for an assessment: the programme's sessions there last up to its
 * length (FR-705), and the one session it books, in the teacher's zone.
 */
function AssessmentLines({
  chosen,
  teacherZone,
}: {
  readonly chosen: readonly BookingSlot[];
  readonly teacherZone: string;
}) {
  const t = useT();
  const format = useFormatters();
  const first = earliestOf(chosen);
  if (first === undefined) return null;
  // 006:T043: the offer's length fits every time it keeps, so the sessions last up to the shortest.
  const minutes = Math.min(...chosen.map(({ durationMinutes }) => durationMinutes));
  const date = format.date(first.firstSession.startsAt, teacherZone);
  const time = format.time(first.firstSession.startsAt, teacherZone);
  return (
    <>
      <Text variant="callout">{t('programme.student.booking.upTo', { minutes })}</Text>
      <Text variant="callout" tone="muted">
        {chosen.length > 1
          ? t('weeklyTimes.booking.assessmentEarliest', {
              when: t('common.format.dateTime', { date, time }),
            })
          : t('programme.student.booking.assessmentAt', { date, time })}
      </Text>
    </>
  );
}

/**
 * 006:T043 (FR-769; §A 3, §H 58): what the booking holds now, the times, and what goes to the
 * teacher as information only, the preferred length: optional, pressed again to clear.
 */
function HeldLines({
  preferred,
  onPrefer,
}: {
  readonly preferred: SessionLengthMinutes | null;
  readonly onPrefer: (minutes: SessionLengthMinutes | null) => void;
}) {
  const t = useT();
  return (
    <View style={{ gap: tokens.space['2'] }}>
      <Text variant="callout">{t('weeklyTimes.booking.held')}</Text>
      <Text variant="callout" tone="muted">
        {t('weeklyTimes.booking.info')}
      </Text>
      <Field label={t('weeklyTimes.booking.preferredLength')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
          {SESSION_LENGTHS_MINUTES.map((minutes) => (
            <Chip
              key={minutes}
              label={t('teacher.packages.editor.durationOption', { minutes })}
              selected={preferred === minutes}
              onPress={() => onPrefer(preferred === minutes ? null : minutes)}
            />
          ))}
        </View>
      </Field>
    </View>
  );
}

/**
 * One slot: as the teacher set it, and under it, when the student lives in another zone, the day
 * and time its first session falls on there. A taken slot is drawn booked and cannot be pressed.
 */
function SlotChoice({
  label,
  startsAt,
  otherZone,
  state,
  onPress,
}: {
  readonly label: string;
  /** The slot's first session, the instant shown in the student's zone. */
  readonly startsAt: string;
  readonly otherZone: string | undefined;
  readonly state: 'available' | 'selected' | 'taken';
  readonly onPress: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const button =
    state === 'taken' ? (
      <Slot label={t('student.booking.slotBooked', { slot: label })} state="disabled" />
    ) : (
      <Slot label={label} state={state} onPress={onPress} />
    );
  if (otherZone === undefined) return button;
  return (
    <View style={{ gap: tokens.space['1'] }}>
      {button}
      <Text variant="caption" tone="muted">
        {t('student.booking.inYourZone', {
          slot: t('common.format.dateTime', {
            date: format.weekday(weekdayIn(startsAt, otherZone)),
            time: format.time(startsAt, otherZone),
          }),
        })}
      </Text>
    </View>
  );
}

/** The danger banner, read out as soon as it appears (`role=alert` on the board). */
function Alert({ text }: { readonly text: string }) {
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <Banner icon={{ name: 'alert-circle' }} tone="danger">
        {text}
      </Banner>
    </View>
  );
}
