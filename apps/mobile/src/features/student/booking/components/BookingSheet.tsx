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
// then opens «حجز حلقة التقييم مجانًا» (002:T237's `FreeAssessmentConfirm`), which books it free on
// that hold (DC-A integration); a refused hold is said in place, the sheet open.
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
// 003:T141 (SRS DEC-134's display rules, no rule change; the notes items 24, 25, 50ب9): the sheet by
// days: one card a day with its times, Saturday first; a time chosen in a card chooses that day, one
// time a day (a second refused as before), up to `maxWeeklyTimes` days, so no count is chosen first.
// What is held (the times) and what is the preference (the length, information only) are drawn
// apart, the offer's line under the length. The tall sheet (`fixed`, 92 % of the screen) keeps the
// title, one summary line and the buttons where they are while the rest scrolls: «حلقتان أسبوعيًا ·
// التقييم السبت 12 ديسمبر · 10:00 ص»; on «احجز مجددًا» «حلقة واحدة أسبوعيًا · بلا دفع الآن», with
// its one line in the scroll. A paid assessment opens the checkout with `assessment`, which draws
// the line on its fee and its times there (the notes item 25); no other path passes it.
// 006:T059 (FR-805): where nothing can be paid from the student's country the reason stands in place
// of every button, the free assessment's with them, as the hold would be refused. An unknown country
// keeps them, and a hold refused for the country says its line.
// 002:T235 (frames st40, st41, st43; the mock-up's `NO.bookB`, app.js:358): «اختر مواعيدك الأسبوعية»;
// the seven days as tiles (date, a dot a time, a day with none disabled) in place of T141's cards; a
// tile opens its day with its first free time ticked, the day's times a radio list under its name
// (one a day, as before); the length a 30/45/60 switch, still optional; «بتوقيت {city}» only when the
// student lives in another zone (the notes item 32); «متابعة إلى دفع التقييم». On «احجز مجددًا»: «بلا
// حلقة تقييم», the length's own hint and «تُحجز مواعيدك الآن…» (no hours: that number is a setting the
// phone is not served).
import {
  type BookAgainRefusal,
  type BookingSlot,
  type CheckoutHoldOutput,
  type DiscoveryTeacherPackage,
  type FreeStatusOutput,
  SESSION_LENGTHS_MINUTES,
  type SessionLengthMinutes,
  type StudentPricing,
  type WeeklyTimesRefusal,
} from '@ijazah/contracts';
import { addDays, calendarDateOf, dateColumnOf, localDateIn } from '@ijazah/time';
import { cityOf } from '@ijazah/time/cities';
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import {
  Badge,
  Banner,
  Button,
  DayTiles,
  EmptyState,
  Field,
  List,
  ListRow,
  Segmented,
  Sheet,
  Skeleton,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { errorCodeOf, errorDetailsOf, pricingRefusalOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { useFormatters, weekdayIn } from '../../../../lib/formatters';
import { playCountry, pricingRefusalKey } from '../../../../lib/play-country';
import { zonesShown } from '../../../shared/room/components/ZoneLines';
import { usePackageName } from '../../../shared/packages';
import { NotLoaded } from '../../../shared/states';
import { quotedOf } from '../../checkout/api';
import { useWeeklyTimesLine } from '../../checkout/weekly-times';
import { useNewBookingsOpen, useTurnedOffWhileBooking } from '../../checkout/new-bookings';
import { usePublicConfig } from '../../checkout/outcome-api';
import { TRACK_LABEL } from '../../discovery/tracks';
import { ENROLLMENT_ROUTE } from '../../enrollments/api';
import { useBookAgain, useBookingSlots, useFreeStatus, useHold } from '../api';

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
  return errorCodeOf(caught) === 'CONFLICT' &&
    cause !== undefined &&
    Object.hasOwn(TIMES_REFUSAL, cause)
    ? (cause as WeeklyTimesRefusal)
    : undefined;
}

/** The chosen time that starts first: the assessment's (FR-770). */
function earliestOf(chosen: readonly BookingSlot[]): BookingSlot | undefined {
  return chosen.reduce<BookingSlot | undefined>(
    (first, slot) =>
      first === undefined || slot.firstSession.startsAt < first.firstSession.startsAt
        ? slot
        : first,
    undefined,
  );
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

/** 002:T235: the strip's days, a week. */
const DAYS_SHOWN = 7;

/** 002:T235: where a local date's day of the month starts (`YYYY-MM-DD`). */
const DAY_FROM = 8;

/** PR #181 r1 Minor 1: the zone a calendar day's UTC midnight is read in, for its weekday. */
const CALENDAR_ZONE = 'UTC';

/** 002:T237: «حجز حلقة التقييم مجانًا», the free assessment's confirm page (DC-A integration). */
const FREE_CONFIRM_ROUTE = '/(student)/programme/free-confirm';

/** 003:T141: the paid assessment's checkout, which draws the line on its fee (the notes item 25). */
const ASSESSMENT_CHECKOUT = {
  pathname: '/(student)/checkout',
  params: { assessment: '1' },
} as const;

export function BookingSheet({
  item,
  pricing,
  onClose,
}: {
  /** The package chosen on the teacher's page. */
  readonly item: DiscoveryTeacherPackage;
  /** 006:T059: whether the student can pay now, as the teacher's page answered it. */
  readonly pricing?: StudentPricing | undefined;
  readonly onClose: () => void;
}) {
  const t = useT();
  const slots = useBookingSlots(item.packageId);
  const answer = slots.data;
  const multiple = usePublicConfig().data?.weeklyTimes?.multiple ?? true;
  if (answer === undefined) {
    return (
      <Sheet open onClose={onClose} title={t('student.booking.title')}>
        <NotLoaded
          failed={slots.isError}
          error={slots.error}
          onRetry={() => void slots.refetch()}
          loading={<Skeleton shape="block" />}
        />
      </Sheet>
    );
  }
  return (
    <Booking
      item={item}
      pricing={pricing}
      teacherZone={answer.teacherTimezone}
      slots={answer.slots}
      maxTimes={multiple ? Math.max(1, answer.maxWeeklyTimes ?? 1) : 1}
      offerHours={answer.offerHours}
      onClose={onClose}
    />
  );
}

function Booking({
  item,
  pricing,
  teacherZone,
  slots,
  maxTimes,
  offerHours,
  onClose,
}: {
  readonly item: DiscoveryTeacherPackage;
  readonly pricing: StudentPricing | undefined;
  readonly teacherZone: string;
  readonly slots: readonly BookingSlot[];
  /** 006:T043: the most weekly times the student may pick (`maxWeeklyTimes`), one at least. */
  readonly maxTimes: number;
  /** 002:T235 (st43): the hours the teacher has to send the offer, when answered. */
  readonly offerHours: number | undefined;
  readonly onClose: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const hold = useHold();
  const programme = item.isProgramme === true;
  const again = item.isProgramme === true && item.bookAgainOpen === true;
  // An unknown country keeps the buttons (the owner's decision, T064): the tap is what asks again, and
  // a hold still refused says its line.
  const refusal =
    pricing?.payable === false && pricing.cause !== 'country_unknown' ? pricing.cause : undefined;
  const allowance = useFreeStatus(item.track, programme && !again && refusal === undefined).data;
  const bookAgain = useBookAgain();
  // 002:T250: new bookings turned off, before the sheet or while the student books.
  const newBookings = useNewBookingsOpen();
  const turnedOffBy = useTurnedOffWhileBooking();
  const me = useMe().data;
  const timesLine = useWeeklyTimesLine();
  const studentZone = me?.timezone;
  // 003:T137 Q2 (أ): the line names the teacher by the student's own gender.
  const gender = me?.gender ?? 'male';
  // 002:T235: the strip from today, read once with the sheet. DC-A integration (question 3): the
  // sheet opens on the strip's first day that has times, its first time ticked.
  const [strip] = useState(() => stripOf(teacherZone));
  const [initialDay] = useState(
    () => strip.find(({ day }) => slots.some(({ dayOfWeek }) => dayOfWeek === day))?.day,
  );
  const [choice, setChoice] = useState<Choice | null>(() => {
    const first = slots.find(({ dayOfWeek }) => dayOfWeek === initialDay);
    return first === undefined ? null : { slotIds: [first.slotId], key: Crypto.randomUUID() };
  });
  const [preferred, setPreferred] = useState<SessionLengthMinutes | null>(null);
  const [taken, setTaken] = useState<readonly string[]>([]);
  const [lastTaken, setLastTaken] = useState<BookingSlot | null>(null);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const [busy, setBusy] = useState<'pay' | 'free' | 'again' | null>(null);
  // `weekly_times_disabled` on the hold: one time from then on, whatever the read said (FR-787).
  const [single, setSingle] = useState(false);
  // 002:T235: the days open in the sheet, in the order opened; a day may stay open with no time (its
  // only one just taken).
  const [open, setOpen] = useState<readonly number[]>(initialDay === undefined ? [] : [initialDay]);
  const cap = single ? 1 : maxTimes;
  // The switch may turn several times off after times were chosen: the times follow it.
  const picked = (choice?.slotIds ?? []).filter((slotId) => !taken.includes(slotId)).slice(0, cap);
  const chosen = picked.flatMap((slotId) => slots.filter((slot) => slot.slotId === slotId));
  const complete = chosen.length > 0;
  const shown = open.slice(0, cap);
  // 003:T136 (32): the student's zone under a slot only when it gives another local time at the
  // slot's first session, by ZoneLines' rule (`zonesShown`).
  const otherZone = (startsAt: string): string | undefined =>
    studentZone === undefined ? undefined : zonesShown(startsAt, teacherZone, studentZone)[1];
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

  /** 002:T235: the day's first time still free, ticked when the day opens. */
  function firstFree(day: number): BookingSlot | undefined {
    return slots.find(({ dayOfWeek, slotId }) => dayOfWeek === day && !taken.includes(slotId));
  }

  /** The day a time is on, its stored day (the teacher's zone, §A 4). */
  const dayOf = (slotId: string): number | undefined =>
    slots.find((slot) => slot.slotId === slotId)?.dayOfWeek;

  /**
   * 002:T235: a day tile. An open day closes with its time; another opens with its first free time
   * ticked: in place of the open day when one time is allowed, else beside the others up to the
   * cap (003:T141: one time a day, up to `maxWeeklyTimes` days; a day past it is not taken).
   */
  function toggleDay(day: number): void {
    setFailure(null);
    if (shown.includes(day)) {
      setOpen(shown.filter((one) => one !== day));
      pick(picked.filter((slotId) => dayOf(slotId) !== day));
      return;
    }
    const first = firstFree(day);
    if (cap === 1) {
      setOpen([day]);
      pick(first === undefined ? [] : [first.slotId]);
      return;
    }
    if (shown.length >= cap) return;
    setOpen([...shown, day]);
    if (first !== undefined) pick([...picked, first.slotId]);
  }

  /** 002:T235: a time of an open day, in place of the day's other one (FR-766: one a day). */
  function choose(slot: BookingSlot): void {
    setFailure(null);
    if (picked.includes(slot.slotId)) return;
    pick([...picked.filter((slotId) => dayOf(slotId) !== slot.dayOfWeek), slot.slotId]);
  }

  /** The switch «تعدد المواعيد» off (FR-787): one time, the first chosen kept. */
  function keepFirst(): void {
    setSingle(true);
    if (picked.length > 1) pick(picked.slice(0, 1));
    const kept = chosen[0]?.dayOfWeek;
    setOpen(kept === undefined ? shown.slice(0, 1) : [kept]);
  }

  /** The times chosen as `CheckoutPrevious` writes them, in the student's zone (the teacher's, unknown). */
  function wantedOf(): string {
    return studentZone === undefined
      ? chosen
          .map((slot) =>
            t('student.checkout.weeklyTimeValue', {
              weekday: format.weekday(slot.dayOfWeek),
              time: format.wallClock(slot.startTimeLocal),
            }),
          )
          .join(t('student.checkout.timesJoin'))
      : timesLine(
          chosen.map((slot) => ({ ...slot, startsAt: slot.firstSession.startsAt })),
          studentZone,
        );
  }

  /** The chosen times held with the choice's key; undefined, said in place, when refused. */
  async function held(of: Choice): Promise<CheckoutHoldOutput | undefined> {
    try {
      // 006:T064: with no country yet Play is asked once more; the hold is sent either way.
      await playCountry.askBeforeBooking();
      return await hold.place({
        packageId: item.packageId,
        slotIds: picked,
        ...(programme && preferred !== null ? { preferences: { durationMinutes: preferred } } : {}),
        idempotencyKey: of.key,
      });
    } catch (caught: unknown) {
      const code = errorCodeOf(caught);
      const refusal = timesRefusalOf(caught);
      const turnedOff = turnedOffBy(caught);
      if (turnedOff !== undefined) {
        setLastTaken(null);
        setFailure(turnedOff);
      } else if (code === 'SLOT_TAKEN') {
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
        // DC-A integration (002:T236, st52): the times chosen, for the page's lede.
        router.push({ pathname: '/(student)/checkout/previous', params: { wanted: wantedOf() } });
      } else if (refusal !== undefined) {
        setLastTaken(null);
        // The switch «تعدد المواعيد» off: one time, the first chosen kept (FR-787).
        if (refusal === 'weekly_times_disabled') keepFirst();
        setFailure({ key: TIMES_REFUSAL[refusal] });
      } else {
        const country = pricingRefusalOf(caught);
        setFailure(
          country === undefined
            ? genericErrorKey(caught, 'common.state.actionError')
            : { key: pricingRefusalKey(country) },
        );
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
      router.push(programme ? ASSESSMENT_CHECKOUT : '/(student)/checkout');
    } finally {
      setBusy(null);
    }
  }

  /**
   * 006:T030: the chosen times held; DC-A integration (002:T237): then the confirm page, which books
   * them free on that hold (FR-743).
   */
  async function proceedFree(): Promise<void> {
    if (!complete || choice === null) return;
    setBusy('free');
    setFailure(null);
    try {
      if ((await held(choice)) === undefined) return;
      onClose();
      router.push({ pathname: FREE_CONFIRM_ROUTE, params: { track: item.track } });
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
      setFailure(turnedOffBy(caught) ?? againRefusalOf(caught));
    } finally {
      setBusy(null);
    }
  }

  if (slots.length === 0) {
    return (
      <Sheet open onClose={onClose} title={t('student.booking.title')}>
        <PackageLine item={item} teacherZone={teacherZone} studentZone={studentZone} />
        <EmptyState
          icon={{ name: 'calendar' }}
          title={t('student.booking.noSlots.title')}
          text={t('student.booking.noSlots.text')}
          action={{ label: t('student.booking.noSlots.action'), onPress: onClose }}
        />
      </Sheet>
    );
  }

  const actions = !newBookings ? (
    <Text variant="callout" align="center">
      {t('student.booking.newBookings.off')}
    </Text>
  ) : refusal !== undefined ? (
    <Text variant="callout" align="center">
      {t(pricingRefusalKey(refusal))}
    </Text>
  ) : (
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
          // 002:T235: «متابعة إلى دفع التقييم» on a programme package, its assessment paid next.
          label={t(
            programme
              ? 'student.booking.continueToAssessment'
              : 'student.booking.continueToPayment',
          )}
          variant={freeOpen ? 'secondary' : 'primary'}
          layout="block"
          loading={busy === 'pay'}
          disabled={busy !== null || !complete}
          onPress={() => void proceed()}
        />
      )}
    </View>
  );
  /**
   * The fixed summary (50ب9): how many times a week, then the assessment's day and time (the
   * earliest chosen, FR-770, in the teacher's zone), or on «احجز مجددًا» that nothing is paid now;
   * nothing before a time is chosen.
   */
  function summaryOf(times: readonly BookingSlot[]): string | undefined {
    const first = earliestOf(times);
    if (first === undefined) return undefined;
    const perWeek = t('student.booking.summary.perWeek', { count: times.length });
    if (again) return t('student.booking.summary.noPayment', { perWeek });
    if (!programme) return perWeek;
    return t('student.booking.summary.assessment', {
      perWeek,
      date: format.weekdayDate(first.firstSession.startsAt, teacherZone),
      time: format.time(first.firstSession.startsAt, teacherZone),
    });
  }

  const summary = summaryOf(chosen);

  return (
    <Sheet
      open
      onClose={onClose}
      title={t('student.booking.title')}
      fixed={summary === undefined ? { action: actions } : { summary, action: actions }}
    >
      <PackageLine item={item} teacherZone={teacherZone} studentZone={studentZone} />
      {again ? (
        <Banner icon={{ name: 'circle-check' }} tone="success">
          {t('student.booking.againLine', { gender })}
        </Banner>
      ) : null}
      {programme && !again ? (
        <FreeLines allowance={allowance} zone={studentZone ?? teacherZone} />
      ) : null}
      {failure !== null ? (
        <Alert text={t(failure.key, failure.values)} />
      ) : lastTaken !== null ? (
        <Alert text={t('student.booking.slotTaken', { slot: label(lastTaken) })} />
      ) : null}
      <View testID="booking-held" style={{ gap: tokens.space['4'] }}>
        {/* 002:T235: the seven days from today, each its date and a dot a time. */}
        <Field
          label={t(cap > 1 ? 'student.booking.days' : 'student.booking.oneDay')}
          {...(cap > 1 ? { hint: t('student.booking.oneADay') } : {})}
        >
          <DayTiles
            accessibilityLabel={t('student.booking.daysGroup')}
            days={strip.map(({ day, date }) => {
              const ofDay = slots.filter(({ dayOfWeek }) => dayOfWeek === day);
              const isOpen = shown.includes(day);
              return {
                key: String(day),
                day: format.weekday(day),
                date: format.number(date),
                dots: ofDay.length,
                selected: isOpen,
                disabled: !isOpen && firstFree(day) === undefined,
                onPress: () => toggleDay(day),
              };
            })}
          />
        </Field>
        {shown.length === 0 ? (
          <Text variant="callout" tone="muted" align="center">
            {t('student.booking.pickDay')}
          </Text>
        ) : (
          <>
            {strip
              .map(({ day }) => day)
              .filter((day) => shown.includes(day))
              .map((day) => (
                <Field key={day} label={format.weekday(day)}>
                  <List>
                    {slots
                      .filter(({ dayOfWeek }) => dayOfWeek === day)
                      .map((slot) => (
                        <TimeRow
                          key={slot.slotId}
                          slot={slot}
                          label={label(slot)}
                          minutes={programme ? slot.durationMinutes : undefined}
                          otherZone={otherZone(slot.firstSession.startsAt)}
                          taken={taken.includes(slot.slotId)}
                          checked={picked.includes(slot.slotId)}
                          onPress={() => choose(slot)}
                        />
                      ))}
                  </List>
                </Field>
              ))}
            {/* 006:T019 (FR-705): kept under the times, which the frame does not draw (asked). */}
            {programme && !again && chosen.length > 0 ? <UpToLine chosen={chosen} /> : null}
            {programme
              ? null
              : chosen.map((slot) => (
                  <Text key={slot.slotId} variant="callout" tone="muted">
                    {t('student.booking.range', {
                      firstDate: format.date(slot.firstSession.startsAt, teacherZone),
                      time: format.time(slot.firstSession.startsAt, teacherZone),
                      lastDate: format.date(slot.lastSession.startsAt, teacherZone),
                    })}
                  </Text>
                ))}
          </>
        )}
      </View>
      {programme && shown.length > 0 ? (
        <View testID="booking-preference" style={{ gap: tokens.space['4'] }}>
          <PreferenceLines
            preferred={preferred}
            onPrefer={setPreferred}
            again={again}
            offerHours={offerHours}
          />
        </View>
      ) : null}
    </Sheet>
  );
}

/**
 * 002:T235 (the owner's yes, 2026-12-19): the strip's days, from today for a week in the teacher's
 * zone (the days are the teacher's), each its weekday and its day of the month, in order. PR #181
 * r1 Minor 1 (R-TIME-2): calendar days, stepped from today's midnight in UTC, which has no clock
 * change, so the night the teacher's clocks go forward drops no day.
 */
function stripOf(zone: string): readonly { readonly day: number; readonly date: number }[] {
  const today = dateColumnOf(localDateIn(new Date(), zone));
  return Array.from({ length: DAYS_SHOWN }, (_, ahead) => {
    const at = addDays(today, ahead);
    return {
      day: weekdayIn(at, CALENDAR_ZONE),
      date: Number(calendarDateOf(new Date(at)).slice(DAY_FROM)),
    };
  });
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

/**
 * «{package} · حلقة التقييم أولًا» (or «بلا حلقة تقييم» on «احجز مجددًا»; «N × M دقيقة» on a package
 * of the shape before) with the track's badge. 002:T235 (the notes item 32): «بتوقيت {city}», the
 * teacher's city (D5), only when the student lives in another zone. The package is named «إجازة
 * برواية …» or by its track, never by its subject (003:T135, FR-358 as amended; the owner's six
 * subject-name lines (a), R3 integration).
 */
function PackageLine({
  item,
  teacherZone,
  studentZone,
}: {
  readonly item: DiscoveryTeacherPackage;
  readonly teacherZone: string;
  /** The student's zone; none while the account is not read, and then no city. */
  readonly studentZone: string | undefined;
}) {
  const t = useT();
  const locale = useLocale();
  const packageName = usePackageName();
  const name = packageName({ track: item.track, riwaya: item.ijazah?.riwaya });
  const line =
    item.isProgramme === true
      ? t(
          item.bookAgainOpen === true
            ? 'programme.student.booking.againLine'
            : 'programme.student.booking.packageLine',
          { subject: name },
        )
      : t('student.booking.packageLine', {
          subject: name,
          sessions: item.sessionCount,
          minutes: item.sessionDurationMinutes,
        });
  const away = studentZone !== undefined && studentZone !== teacherZone;
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: tokens.space['2'],
      }}
    >
      <Text variant="callout" tone="muted">
        {away
          ? t('student.booking.withCity', {
              line,
              city: cityOf(teacherZone, locale) ?? teacherZone,
            })
          : line}
      </Text>
      <Badge
        label={t(TRACK_LABEL[item.track])}
        tone={item.track === 'ijazah_track' ? 'accent' : 'neutral'}
      />
    </View>
  );
}

/**
 * 006:T019: the programme's sessions on the times chosen last up to their length (FR-705); 006:T043:
 * the offer's length fits every time it keeps, so up to the shortest. 003:T141: the assessment's day
 * and time moved into the fixed summary.
 */
function UpToLine({ chosen }: { readonly chosen: readonly BookingSlot[] }) {
  const t = useT();
  const minutes = Math.min(...chosen.map(({ durationMinutes }) => durationMinutes));
  return <Text variant="callout">{t('programme.student.booking.upTo', { minutes })}</Text>;
}

/**
 * 006:T043 (FR-769; §A 3, §H 58): what goes to the teacher as information only, the preferred
 * length: optional, pressed again to clear. 002:T235 (frames st40, st43): «مدة الحلقة التي تفضّلها»
 * as a 30/45/60 switch with its hint, then the offer's line; on «احجز مجددًا» the hint without the
 * assessment and the line that the times are held now and nothing is paid before the offer.
 */
function PreferenceLines({
  preferred,
  onPrefer,
  again,
  offerHours,
}: {
  readonly preferred: SessionLengthMinutes | null;
  readonly onPrefer: (minutes: SessionLengthMinutes | null) => void;
  readonly again: boolean;
  /** 002:T235 (st43): `booking.slots`' `offerHours`, said on «احجز مجددًا» when answered. */
  readonly offerHours: number | undefined;
}) {
  const t = useT();
  const gender = useMe().data?.gender ?? 'male';
  const label = t('weeklyTimes.booking.preferredLength');
  return (
    <>
      <Field
        label={label}
        hint={t(again ? 'student.booking.lengthHintAgain' : 'student.booking.lengthHint', {
          gender,
        })}
      >
        <Segmented
          accessibilityLabel={label}
          options={SESSION_LENGTHS_MINUTES.map((minutes) => ({
            value: String(minutes),
            label: t('teacher.packages.editor.durationOption', { minutes }),
          }))}
          value={preferred === null ? '' : String(preferred)}
          onChange={(value) => {
            const minutes = SESSION_LENGTHS_MINUTES.find((one) => String(one) === value) ?? null;
            onPrefer(minutes === preferred ? null : minutes);
          }}
        />
      </Field>
      <Text variant="callout" tone="muted">
        {!again
          ? t('student.booking.offerAfter', { gender })
          : offerHours === undefined
            ? t('student.booking.againOffer', { gender })
            : t('student.booking.againOfferHours', { gender, hours: offerHours })}
      </Text>
    </>
  );
}

/**
 * 002:T235: one time of an open day, a radio row: the time as the teacher set it, its length on a
 * programme, read out with its day; under it, when the student's zone gives another local time at
 * its first session (003:T136 (32): `otherZone` is then the student's), the day and time that
 * session falls on there. A taken time is drawn booked and cannot be pressed.
 */
function TimeRow({
  slot,
  label,
  minutes,
  otherZone,
  taken,
  checked,
  onPress,
}: {
  readonly slot: BookingSlot;
  /** The time with its day (and length), what a screen reader says. */
  readonly label: string;
  readonly minutes: number | undefined;
  readonly otherZone: string | undefined;
  readonly taken: boolean;
  readonly checked: boolean;
  readonly onPress: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const time = format.wallClock(slot.startTimeLocal);
  const startsAt = slot.firstSession.startsAt;
  return (
    <ListRow
      label={
        <View style={{ gap: tokens.space['1'] }}>
          <Text weight={checked ? 'bold' : 'regular'}>
            {taken ? t('student.booking.slotBooked', { slot: time }) : time}
          </Text>
          {otherZone === undefined ? null : (
            <Text variant="caption" tone="muted">
              {t('student.booking.inYourZone', {
                slot: t('common.format.dateTime', {
                  date: format.weekday(weekdayIn(startsAt, otherZone)),
                  time: format.time(startsAt, otherZone),
                }),
              })}
            </Text>
          )}
        </View>
      }
      {...(minutes === undefined
        ? {}
        : { value: t('teacher.packages.editor.durationOption', { minutes }) })}
      checked={checked}
      disabled={taken}
      accessibilityLabel={taken ? t('student.booking.slotBooked', { slot: label }) : label}
      onPress={onPress}
    />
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
