// 006:T019 (FR-706, FR-706b, FR-710, FR-713, FR-713a, FR-715, FR-716, FR-726, FR-BOOK-19): the
// student's programme on the enrollment's page (`IjazahRequestPanel`'s pattern: a card, its badge,
// its lines and its buttons), read from `programme.get`; what it offers is `gates.ts`'s. The offer:
// the teacher's three texts, the sessions, the months, the deadline as a date and a time in the
// student's zone and the total; «pay in full» or «pay monthly», the consent (FR-713) on «monthly»
// only and unticked; the cancellation behind a dialog. A running programme: the months paid and the
// next due; «renew now», «pay now», «change card», the last behind the same consent line, unticked
// and required (PR #161 r1 Follow-up 1 (a)); the automatic renewal's off row behind a dialog.
// The lines: paused since when, the teacher unavailable, `payBlocked`, `payeePending`,
// `chargePending`. A payment opens the gateway's hosted page through the checkout's `hosted.ts`;
// `PREVIOUS_CHECKOUT` goes to `CheckoutPrevious` as the booking sheet does (FR-BOOK-12); any other
// refusal is said in place, and the panel is read again. Q-A1 (a) (the owner, 2026-11-25): once a
// payment's hosted page closes the student stays here (`openProgrammeCheckout`), never `processing`.
// The cancellation is worded as declining the offer; refused `payment_processing`, it says so.
// 006:T083 (SRS DEC-199): while the offer is awaited with nothing paid, «إلغاء الطلب» (`AwaitingCancel`).
// After lane s's contract (Q-3 (a)): the panel hangs on the enrollment's `programme` marker; an
// enrollment without one reads no `programme.get`, and a failed read says so.
// 006:T030 (B-FA; SRS DEC-116, FR-753; ERD §15 rule 92): a recitation offer has no months (`monthCount`
// null) and is paid in full only: «pay in full» alone, no plan to choose.
// 006:T030 (B-FA; FR-758; Q-p3 (a)): after the teacher's second absence at the assessment, the refund
// request of its kind while `refundRequestOpen` (`AssessmentEnd`).
// 006:T043 round 4 (Q-f4; owner-decisions §H 45, §H 54 to §H 56, §H 63): the offer says each time
// the teacher swapped, «تم تبديل [old] بـ [new]» (`offer.swaps`, the teacher's zone), and an ijazah
// offer's sessions by month for the enrollment's N weekly times: ⌈count ÷ 4N⌉ months of 4N, the last
// the remainder (`packages/money`). Round 6 (Q-f3): each month's amount beside its line, of the rest
// (the total less the assessment as paid, `assessmentPaid_piasters`), as the checkout charges it
// (`programmeMonthAmount`); unknown (null, or an older server that sends none), no amounts.
// 006:T050, the display part (R2; the decision under T050, Q2 (أ) of 2026-12-13): with the assessment
// paid (`assessmentPaid_piasters` > 0), «دفعت في التقييم − {المبلغ}» before the total, the total then
// the rest the checkout charges (`shareLeft`, `checkout.service.ts:206`); no line when it is 0 (free)
// or null (unknown), the total as served. A recitation offer (`monthCount` null) says under its rows
// «هذا الشهر الأول، ويتجدد كل شهر بسعره وقتها.».
// 006:T050's R2 frames (the owner's «موافق» on the second review, 2026-12-13): each part drawn to its
// frame, from served data only. The offer (`soffer`): «ملاحظات التقييم», the swaps under «مواعيدك
// الأسبوعية», the rows «مدة الحلقة», «عدد الحلقات», «سعر الحلقة» (the offer's own
// `sessionPrice_piasters`, the total being the count × it, `programmeOfferAmounts`), «دفعت في التقييم»
// and «الإجمالي»; then «طريقة الدفع» (in full: «تُحجز حلقاتك كلها بعد الدفع.»; monthly: the months and
// the consent), the deadline that frees the time (only while it can lapse, so not while
// `payBlocked` or `payeePending`), «ادفع {المبلغ}» (the rest in full, or the first month), and «رفض
// العرض» with its sheet. Awaiting the offer (`sasok`): when it comes and that the weekly times stay
// held. Running (`enrp`): «الدفع الشهري» with the months paid, the next month (due, or due since the
// pause) and the saved card; the renewal line «التجديد التلقائي مفعّل على بطاقة …», «إيقاف التجديد
// التلقائي» and its dialog as before the frames (PR #173 r1 Major 3), and no charge line (the
// owner's word of 2026-12-13 under 006:T051); paused, the banner until the next month is paid.
// The weekly times themselves are the details' card's.
// 006:T050's rest: on «شهريًا» the field says the total by instalments and over how many months, each
// month's sum being the rest the checkout charges (no surcharge: DEC-117, DEC-122); «تغيير البطاقة»
// opens its sheet (`ccard`): what the new card pays and replaces, the consent, «المتابعة إلى الدفع»; a
// programme closed because the offer was not paid in time (`soexp`) says so, after any assessment,
// from `programme.get`'s `offerLapsed`, with «احجز من جديد» while the server says booking is open.
// 006:T048 (R4; SRS DEC-139; FR-799): while a time stretched to the offer's length (`offer.times`), the
// weekly times as a list, each stretched one with its new end, and the line saying so; the price is the
// offer's own for that length. 006:T049 (FR-801): no notes section while the administration hides them
// (`notesWithheld`); the mark the server sends in their place is never drawn.
// 006:T051 (Batch R4; SRS DEC-145): the consent, on «شهريًا» and in `ccard`, is two ticks
// (`AutoRenewConsent.tsx`); the renewal's state, «إيقاف» and its dialog stay as they are.
// 006:T061 (FR-811; ADR 0031 D5): under «طريقة الدفع», what is left to pay each way, and beside the one
// by instalments its months in small type. On a quoted offer the months are the server's
// (`offer.price.months`), each amount the one its order charges, in the student's currency; nothing here
// says why the two totals differ. An offer from before the quotes computes them as before.
// 006:T075 (T067's app side; the owner's decision of 2026-12-16): never in pounds. An amount not served
// in the student's own currency is not drawn: an offer from before the quotes keeps its rows, its pay
// choices and its months' sessions, with no price, total or month's amount; a lapsed one no fee.
// 002:T266 (PR #185 r1): the weekly times name the teacher's city once while the student's clock differs
// (M11); a date with a time says its day (m20); the panel's heading stands only over something of its
// own, never over another heading (m7).
// Deep review 3 (the owner's word of 2026-12-23): a refusal on the offer's page is said in its pinned
// foot, over the button (L6-3); the pages awaiting the offer and of the offer have «المحادثة» in the
// head card, the details' own (L10-1); the page awaiting the offer says whether the assessment was
// held or missed, or that the offer is late (L2-4).
import {
  type EnrollmentProgramme,
  laterMonthFollows,
  type MoneyAmount,
  type PackageTrack,
  type ProgrammeCard,
  type ProgrammeCheckoutOutput,
  type ProgrammeConsents,
  type ProgrammeGetOutput,
  type ProgrammeOffer,
  type ProgrammePlan,
  type ProgrammeState,
} from '@ijazah/contracts';
import {
  money as moneyOf,
  piasters,
  programmeMonthAmount,
  programmeMonthCount,
  programmeMonthSessions,
  programmeSplitsByMonth,
  shareLeft,
} from '@ijazah/money';
import { router } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';

import {
  Badge,
  type BadgeProps,
  Banner,
  Beside,
  Button,
  Card,
  Field,
  Icon,
  IconTile,
  InlineLink,
  List,
  ListRow,
  NavHeader,
  Note,
  PersonHead,
  ResultScreen,
  Section,
  Segmented,
  Sheet,
  StickyFooter,
  Summary,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { isolate, type MessageKey, useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { errorCodeOf, errorDetailsOf, pricingRefusalOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { formatMoney, formatNumber, useFormatters } from '../../../../lib/formatters';
import { openPage } from '../../../../lib/navigate';
import { pricingRefusalKey } from '../../../../lib/play-country';
import { type TeacherClock, ZoneNote } from '../../../shared/room/components/ZoneLines';
import { StackScreen } from '../../../shared/screen';
import { LoadError } from '../../../shared/states';
import { ENROLLMENTS_ROUTE } from '../../checkout/outcome';
import { openProgrammeCheckout } from '../../checkout/hosted';
import { useNewBookingsOpen } from '../../checkout/new-bookings';
import { useProgramme, useProgrammeActions } from '../api';
import {
  type AssessmentTaken,
  awaitingLineOf,
  type OfferView,
  payInputOf,
  type ProgrammePage,
  programmeViewOf,
  type RenewalButton,
  type RenewalView,
  renewInputOf,
} from '../gates';
import { AssessmentEnd } from './AssessmentEnd';
import { AutoRenewConsent, useAutoRenewConsent } from './AutoRenewConsent';
import { AwaitingCancel } from './AwaitingCancel';
import { PayReminder } from './PayReminder';
import { DetailButtons, NotesCard } from '../../../shared/enrollment-details';

/** FR-BOOK-12's screen, as the booking sheet reaches it. */
const CHECKOUT_PREVIOUS_ROUTE = '/(student)/checkout/previous';

const STATE_BADGE = {
  awaiting_offer: { label: 'programme.student.state.awaiting_offer', tone: 'neutral' },
  offered: { label: 'programme.student.state.offered', tone: 'warning' },
  active: { label: 'programme.student.state.active', tone: 'success' },
  paused: { label: 'programme.student.state.paused', tone: 'warning' },
  closed: { label: 'programme.student.state.closed', tone: 'neutral' },
} as const satisfies Readonly<
  Record<ProgrammeState, { label: MessageKey; tone: BadgeProps['tone'] }>
>;

const RENEWAL_BUTTON = {
  renewNow: { label: 'programme.student.renew.now', variant: 'primary' },
  payNow: { label: 'programme.student.renew.payNow', variant: 'primary' },
  changeCard: { label: 'programme.student.renew.changeCard', variant: 'secondary' },
} as const satisfies Readonly<
  Record<RenewalButton, { label: MessageKey; variant: 'primary' | 'secondary' }>
>;

type Busy = 'pay' | RenewalButton | 'cancel' | 'autoRenewOff' | 'reportLateOffer' | null;

export function ProgrammePanel({
  enrollmentId,
  programme,
  track,
  zone,
  weeklyTimes,
  clock,
  onBookAgain,
}: {
  readonly enrollmentId: string;
  /** The enrollment's track, which names the card (002:T256). */
  readonly track: PackageTrack;
  /** The enrollment's marker (Q-3 (a)); absent on an enrollment that is no programme. */
  readonly programme: EnrollmentProgramme | undefined;
  /** The student's zone, every date and time is shown in. */
  readonly zone: string;
  /** The enrollment's current weekly times, N; unread, no months split. */
  readonly weeklyTimes?: number | undefined;
  /** A session of the enrollment, which carries the teacher's zone the weekly times are in. */
  readonly clock?: TeacherClock | undefined;
  /** Opens the teacher's page, to book again once the offer lapsed. */
  readonly onBookAgain?: (() => void) | undefined;
}) {
  const read = useProgramme(enrollmentId, programme !== undefined);
  if (programme === undefined) return null;
  if (read.data !== undefined) {
    return (
      <Programme
        enrollmentId={enrollmentId}
        programme={read.data}
        track={track}
        zone={zone}
        weeklyTimes={weeklyTimes}
        clock={clock}
        onBookAgain={onBookAgain}
      />
    );
  }
  if (read.isError) return <LoadError error={read.error} onRetry={() => void read.refetch()} />;
  return null;
}

function Programme({
  enrollmentId,
  programme,
  track,
  zone,
  weeklyTimes,
  clock,
  onBookAgain,
}: {
  readonly enrollmentId: string;
  readonly programme: ProgrammeGetOutput;
  readonly track: PackageTrack;
  readonly zone: string;
  readonly weeklyTimes: number | undefined;
  readonly clock: TeacherClock | undefined;
  readonly onBookAgain: (() => void) | undefined;
}) {
  const t = useT();
  const { actions, busy, failure, act, checkout } = useProgrammeAct(enrollmentId);
  const view = programmeViewOf(programme);
  const when = useWhen(zone);
  const dateOf = useDateOf(zone);
  const badge = STATE_BADGE[programme.state];
  // 003:T137 Q2 (أ): the offer's lines name the teacher by the student's own gender.
  const gender = useMe().data?.gender ?? 'male';
  // 002:T250: «احجز من جديد» only while new bookings are on.
  const newBookings = useNewBookingsOpen();
  // 002:T266 (PR #185 r1 m7): the offer, its lapse and «الدفع الشهري» are titled themselves, so the
  // panel's heading stands only with something of its own under it, or to say it is closed.
  const headed =
    view.unavailable ||
    view.pausedSince !== null ||
    programme.state === 'awaiting_offer' ||
    (programme.state === 'closed' && programme.offerLapsed === undefined) ||
    (view.renewal !== null &&
      programme.monthCount === null &&
      (view.autoRenewOff ||
        view.renewal.chargeLine ||
        view.renewal.payeeLine ||
        view.renewal.buttons.length > 0));

  return (
    // T260: a part of the page, titled as its others are; its lists are the cards.
    <View style={{ gap: tokens.space['3'] }}>
      {headed ? (
        <Beside end={<Badge label={t(badge.label)} tone={badge.tone} pill={false} />}>
          <View accessible accessibilityRole="header">
            <Text variant="headline">{t('programme.student.title', { track })}</Text>
          </View>
        </Beside>
      ) : null}
      {view.unavailable ? (
        <Banner icon={{ name: 'user-x' }} tone="warning">
          {t('programme.student.unavailable', { gender })}
        </Banner>
      ) : null}
      {view.pausedSince === null ? null : (
        <Banner icon={{ name: 'credit-card' }} tone="warning">
          {/* 006:T076 (T073): a pause for the currency says why; any other as before. */}
          {view.pausedForCurrency
            ? t('programme.student.pausedCurrency')
            : t('programme.student.paused', { date: dateOf(view.pausedSince) })}
        </Banner>
      )}
      {programme.state === 'awaiting_offer' && programme.refundRequestOpen !== true ? (
        <Text variant="callout" tone="muted">
          {/* 006:T079: an instant only where the administration sets the offer a limit. */}
          {programme.offerClosesAt === undefined
            ? t('programme.student.awaiting.after', { gender })
            : t('programme.student.awaiting.by', { when: when(programme.offerClosesAt), gender })}
        </Text>
      ) : null}
      {programme.offerLapsed === undefined || programme.payBy === null ? null : (
        <OfferLapsed
          payBy={when(programme.payBy)}
          assessmentPaid={programme.assessmentPaid_piasters ?? null}
          charged={programme.offer?.price?.assessmentPaid}
          feeCarries={programme.feeCarries === true}
          gender={gender}
          onBookAgain={newBookings && programme.offerLapsed.bookAgainOpen ? onBookAgain : undefined}
        />
      )}
      {view.offer === null || programme.offer === null ? null : (
        <OfferPart
          offer={programme.offer}
          assessed={programme.assessmentKind !== 'none'}
          gender={gender}
          payBy={programme.payBy}
          monthCount={programme.monthCount}
          weeklyTimes={weeklyTimes}
          assessmentPaid={programme.assessmentPaid_piasters ?? null}
          feeCarries={programme.feeCarries === true}
          view={view.offer}
          zone={zone}
          clock={clock}
          busy={busy}
          onPay={(plan, consents) =>
            void checkout('pay', () =>
              actions.pay(payInputOf(plan, consents, programme.offer?.price?.total)),
            )
          }
          onCancel={() => void act('cancel', actions.cancel)}
          frame="panel"
        />
      )}
      {view.renewal === null ? null : (
        <RenewalPart
          programme={programme}
          view={view.renewal}
          zone={zone}
          busy={busy}
          autoRenew={view.autoRenewOff}
          weeklyTimes={weeklyTimes}
          onRenew={(button, consents) =>
            void checkout(button, () => actions.renew(renewInputOf(button, consents)))
          }
          onTurnOff={() => void act('autoRenewOff', actions.autoRenewOff)}
        />
      )}
      {programme.refundRequestOpen === true ? (
        <AssessmentEnd enrollmentId={enrollmentId} action="requestRefund" />
      ) : null}
      {failure === null ? null : (
        <Banner icon={{ name: 'triangle-alert' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </View>
  );
}

/** The panel's actions, what is being sent and the last refusal, shared by the offer's own page. */
function useProgrammeAct(enrollmentId: string) {
  const actions = useProgrammeActions(enrollmentId);
  const [busy, setBusy] = useState<Busy>(null);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  async function act(what: Exclude<Busy, null>, send: () => Promise<unknown>): Promise<void> {
    setBusy(what);
    setFailure(null);
    try {
      await send();
    } catch (caught: unknown) {
      if (errorCodeOf(caught) === 'PREVIOUS_CHECKOUT') openPage(CHECKOUT_PREVIOUS_ROUTE);
      else setFailure(refusalOf(what, caught));
    } finally {
      setBusy(null);
    }
  }
  /**
   * A payment: the hosted page of the order the server made; once it closes the student stays here
   * and the panel is read again, the server alone saying the month is paid (Q-A1 (a), R-HONEST-1).
   */
  const checkout = (what: Exclude<Busy, null>, order: () => Promise<ProgrammeCheckoutOutput>) =>
    act(what, async () => {
      await openProgrammeCheckout(await order());
      await actions.readAgain();
    });
  return { actions, busy, failure, act, checkout };
}

/**
 * The words for a refused action (the owner, 2026-11-25): the declining refused `payment_processing`
 * says the payment is being confirmed; a payment or a renewal refused for the country says why (FR-805);
 * every other refusal is the generic error.
 */
function refusalOf(what: Exclude<Busy, null>, caught: unknown): ErrorMessage {
  const cause = errorDetailsOf(caught).find(({ path }) => path === 'cause')?.code;
  if (what === 'cancel' && errorCodeOf(caught) === 'CONFLICT' && cause === 'payment_processing') {
    return { key: 'programme.student.cancel.paymentProcessing' };
  }
  // 006:T060 (FR-808): the price moved since it was shown; the panel has read the new one.
  if (what === 'pay' && errorCodeOf(caught) === 'SUMMARY_CHANGED') {
    return { key: 'student.checkout.summaryChanged' };
  }
  const country = pricingRefusalOf(caught);
  if (country !== undefined) return { key: pricingRefusalKey(country) };
  return genericErrorKey(caught, 'common.state.actionError');
}

/** An instant as its date in `zone`. */
function useDateOf(zone: string): (instant: string) => string {
  const format = useFormatters();
  return (instant) => format.date(instant, zone);
}

/** An instant as its day, date and time in `zone` (`common.format.dateTime`). */
function useWhen(zone: string): (instant: string) => string {
  const t = useT();
  const format = useFormatters();
  return (instant) =>
    t('common.format.dateTime', {
      date: format.weekdayDate(instant, zone),
      time: format.time(instant, zone),
    });
}

/**
 * «انتهت مهلة دفع العرض» (`soexp`): the programme closed because the offer was not paid in time, which
 * frees the weekly times; the assessment's fee as paid is not refunded, and comes off the next package
 * with the teacher on the track (`feeCarries`, 006:T080). Drawn only while the server says so
 * (`offerLapsed`): it names no other reason.
 */
function OfferLapsed({
  payBy,
  assessmentPaid,
  charged,
  feeCarries,
  gender,
  onBookAgain,
}: {
  /** The pay-by instant as shown. */
  readonly payBy: string;
  /** The assessment's fee as paid, in pounds; null while unknown. */
  readonly assessmentPaid: number | null;
  /** The same in the currency the student paid in, where the offer was quoted in one. */
  readonly charged: MoneyAmount | undefined;
  readonly feeCarries: boolean;
  readonly gender: 'female' | 'male';
  /** Absent while the teacher cannot be booked again. */
  readonly onBookAgain: (() => void) | undefined;
}) {
  const t = useT();
  const locale = useLocale();
  return (
    <View style={{ gap: tokens.space['3'] }}>
      <IconTile icon={{ name: 'clock' }} tone="danger" />
      <Text variant="headline">{t('programme.student.lapsed.title')}</Text>
      <Text tone="muted">{t('programme.student.lapsed.text', { when: payBy, gender })}</Text>
      {assessmentPaid === null || assessmentPaid <= 0 || charged === undefined ? null : (
        <List>
          <ListRow
            label={t('programme.student.lapsed.fee')}
            value={t('programme.student.lapsed.feeValue', {
              amount: formatMoney(charged, locale),
            })}
          />
        </List>
      )}
      {feeCarries ? <Note>{t('programme.student.feeCarries', { gender })}</Note> : null}
      {onBookAgain === undefined ? null : (
        <Button
          label={t('programme.student.lapsed.bookAgain')}
          layout="block"
          onPress={onBookAgain}
        />
      )}
    </View>
  );
}

function OfferPart({
  offer,
  assessed,
  gender,
  payBy,
  monthCount,
  weeklyTimes,
  assessmentPaid,
  feeCarries,
  view,
  zone,
  clock,
  busy,
  onPay,
  onCancel,
  frame,
}: {
  readonly offer: ProgrammeOffer;
  /** Whether an assessment came before the offer, where the length was agreed. */
  readonly assessed: boolean;
  /** The student's own gender, the teacher named by it. */
  readonly gender: 'female' | 'male';
  readonly payBy: string | null;
  readonly monthCount: number | null;
  readonly weeklyTimes: number | undefined;
  /** The assessment's fee as paid; null while unknown. */
  readonly assessmentPaid: number | null;
  /** 006:T080 (SRS DEC-186): declined, the fee comes off the next package with the teacher. */
  readonly feeCarries: boolean;
  readonly view: OfferView;
  readonly zone: string;
  readonly clock: TeacherClock | undefined;
  readonly busy: Busy;
  readonly onPay: (plan: ProgrammePlan, consents: ProgrammeConsents | null) => void;
  readonly onCancel: () => void;
  /**
   * 002:T237: where the offer goes. The panel puts its buttons under it; the offer's own page
   * (`soffer`) takes its title in the bar and pins the buttons under the page.
   */
  readonly frame: 'panel' | ((body: ReactNode, footer: ReactNode) => ReactNode);
}) {
  const t = useT();
  const locale = useLocale();
  const when = useWhen(zone);
  const [cancelling, setCancelling] = useState(false);
  const total_piasters = piasters(offer.total_piasters);
  // 006:T060 (FR-808): the student's own currency, where the offer is quoted in one.
  const { price } = offer;
  const money = (amount: MoneyAmount) => formatMoney(amount, locale);
  // What the checkout charges for the whole: the total less the fee as paid; unknown while it is.
  const rest_piasters =
    assessmentPaid === null ? null : shareLeft(total_piasters, [], piasters(assessmentPaid));
  const months = monthsOfOffer(offer, assessmentPaid, weeklyTimes);
  // 006:T075: the amounts in the student's currency only; an offer with no quote draws none, its
  // months (computed in pounds, as the checkout splits them) kept for the choice alone.
  const shownMonths = price === undefined ? null : months;
  const paid =
    price === undefined || price.assessmentPaid.amount_minor === 0
      ? null
      : money(price.assessmentPaid);
  // 006:T051: a rest too small to split by months is paid in full only, as the server refuses it.
  const byMonths =
    monthCount !== null &&
    (months !== null ||
      (price === undefined && (rest_piasters === null || weeklyTimes === undefined)));
  const timeLabel = useTimeLabel();
  const rows: { readonly label: string; readonly value: string; readonly kind?: 'total' }[] = [
    {
      label: t('programme.student.offer.duration'),
      value: t('common.format.duration', { minutes: offer.durationMinutes }),
    },
    {
      label: t('programme.student.offer.sessionCount'),
      value: t('common.format.sessions', { count: offer.sessionCount }),
    },
    ...(price === undefined
      ? []
      : [{ label: t('programme.student.offer.sessionPrice'), value: money(price.unit) }]),
    ...(paid === null
      ? []
      : [
          {
            label: t('programme.student.offer.assessmentPaid'),
            value: t('programme.student.offer.assessmentPaidValue', {
              amount: paid,
            }),
          },
        ]),
    ...(price === undefined
      ? []
      : [
          {
            label: t('programme.student.offer.total'),
            value: money(price.rest),
            kind: 'total' as const,
          },
        ]),
  ];
  const swaps = offer.swaps ?? [];
  const stretched = (offer.times ?? []).filter(({ stretchedMinutes }) => stretchedMinutes !== null);
  const payChoice = usePayChoice({
    busy: busy === 'pay',
    inFullOnly: !byMonths,
    asksConsent: monthCount !== null && laterMonthFollows(1, monthCount),
    deadline: payBy === null ? null : when(payBy),
    inFullAmount: price === undefined ? null : money(price.rest),
    inFullTotal: price === undefined ? null : money(price.rest),
    split: shownMonths,
    shown: money,
    months:
      !byMonths || weeklyTimes === undefined ? null : (
        <MonthsSplit
          sessionCount={offer.sessionCount}
          weeklyTimes={weeklyTimes}
          amounts={
            shownMonths === null
              ? null
              : { month: money(shownMonths.month), last: money(shownMonths.last) }
          }
        />
      ),
    onPay,
  });
  const footer =
    view.pay || view.cancel ? (
      <>
        {view.pay ? payChoice.button : null}
        {view.cancel ? (
          <Button
            label={t('programme.student.cancel.action')}
            variant="ghost"
            layout="block"
            loading={busy === 'cancel'}
            onPress={() => setCancelling(true)}
          />
        ) : null}
      </>
    ) : null;
  const body = (
    <View style={{ gap: tokens.space['4'] }}>
      {frame === 'panel' ? (
        <Text variant="headline">{t('programme.student.offer.title', { gender })}</Text>
      ) : null}
      {/* 006:T046 (SRS DEC-128; FR-795): the teacher's assessment notes, as sent. */}
      {offer.notesWithheld === true ? null : (
        <NotesCard title={t('programme.student.offer.notes')} text={offer.assessmentNotes} />
      )}
      {swaps.length === 0 && stretched.length === 0 ? null : (
        <Section title={t('programme.student.offer.weekly')}>
          <ZoneNote clock={clock} viewerZone={zone} />
          {stretched.length === 0 ? null : (
            <List>
              {(offer.times ?? []).map((time) => (
                <ListRow
                  key={time.slotId}
                  leading={<Icon name="calendar" size="md" />}
                  label={timeLabel(time)}
                />
              ))}
            </List>
          )}
          {swaps.map(({ from, to }) => (
            <Text key={from.slotId} variant="callout">
              {t('weeklyTimes.studentOffer.swapped', { old: timeLabel(from), new: timeLabel(to) })}
            </Text>
          ))}
          {stretched.length === 0 ? null : (
            <Note>
              {t('weeklyTimes.studentOffer.stretched', {
                count: stretched.length,
                from: stretchedFromOf(stretched),
                to: `m${offer.durationMinutes}`,
                assessed: assessed ? 'yes' : 'no',
              })}
            </Note>
          )}
        </Section>
      )}
      <Summary rows={rows} />
      {monthCount === null ? <Note>{t('programme.student.offer.recitationRenews')}</Note> : null}
      {view.line === null ? null : (
        <Banner icon={{ name: view.line === 'payBlocked' ? 'hourglass' : 'info' }} tone="info">
          {t(`programme.student.${view.line}`)}
        </Banner>
      )}
      {view.pay ? payChoice.body : null}
      {cancelling ? (
        <Sheet
          open
          onClose={() => setCancelling(false)}
          title={t('programme.student.cancel.dialog.title')}
        >
          <Text tone="muted">{t('programme.student.cancel.dialog.text')}</Text>
          {feeCarries ? (
            <Text tone="muted">{t('programme.student.feeCarries', { gender })}</Text>
          ) : null}
          <Button
            label={t('programme.student.cancel.dialog.confirm')}
            variant="danger"
            layout="block"
            onPress={() => {
              setCancelling(false);
              onCancel();
            }}
          />
          <Button
            label={t('programme.student.cancel.dialog.keep')}
            variant="ghost"
            layout="block"
            onPress={() => setCancelling(false)}
          />
        </Sheet>
      ) : null}
    </View>
  );
  if (frame !== 'panel') return frame(body, footer);
  return (
    <View style={{ gap: tokens.space['4'] }}>
      {body}
      {footer}
    </View>
  );
}

type OfferTime = NonNullable<ProgrammeOffer['times']>[number];

/** The one length every stretched time had before («m30»), or «mixed» while they differ. */
function stretchedFromOf(stretched: readonly OfferTime[]): string {
  const [first, ...others] = new Set(stretched.map(({ durationMinutes }) => durationMinutes));
  return first === undefined || others.length > 0 ? 'mixed' : `m${first}`;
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

/**
 * A weekly time as its day and its start (the teacher's zone, as the swap was made), and its new end
 * while it stretched (006:T048).
 */
function useTimeLabel(): (
  time: Pick<OfferTime, 'dayOfWeek' | 'startTimeLocal'> &
    Partial<Pick<OfferTime, 'durationMinutes' | 'stretchedMinutes'>>,
) => string {
  const t = useT();
  const format = useFormatters();
  return ({ dayOfWeek, startTimeLocal, durationMinutes, stretchedMinutes }) => {
    const start = format.wallClock(startTimeLocal);
    return t('common.format.dateTime', {
      date: format.weekday(dayOfWeek),
      time:
        durationMinutes === undefined || stretchedMinutes == null
          ? start
          : t('common.time.range', {
              start,
              end: format.wallClock(clockAfter(startTimeLocal, durationMinutes + stretchedMinutes)),
            }),
    });
  };
}

/**
 * «3 أشهر، في كل شهر 12 حلقة» «ثم شهر أخير فيه 4 حلقات»: the count split by month for N weekly times,
 * each month 4N sessions (`programmeMonthSessions`), ⌈count ÷ 4N⌉ months (`programmeMonthCount`).
 */
function MonthsSplit({
  sessionCount,
  weeklyTimes,
  amounts,
}: {
  readonly sessionCount: number;
  readonly weeklyTimes: number;
  /** What a month and the last charge, as shown; null while unknown, or with nothing to charge. */
  readonly amounts: { readonly month: string; readonly last: string } | null;
}) {
  const t = useT();
  const perMonth = programmeMonthSessions(weeklyTimes);
  const months = programmeMonthCount(sessionCount, weeklyTimes);
  const last = sessionCount - perMonth * (months - 1);
  const full = last === perMonth ? months : months - 1;
  return (
    <View style={{ gap: tokens.space['1'] }}>
      {full === 0 ? null : (
        <MonthLine
          line={t('weeklyTimes.offer.monthsFull', { months: full, sessions: perMonth })}
          amount={amounts?.month ?? null}
        />
      )}
      {last === perMonth ? null : (
        <MonthLine
          line={t('weeklyTimes.offer.monthsLast', { sessions: last })}
          amount={amounts?.last ?? null}
        />
      )}
    </View>
  );
}

/** A months line, then its month's amount when known. */
function MonthLine({ line, amount }: { readonly line: string; readonly amount: string | null }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
      <Text variant="callout">{line}</Text>
      {amount === null ? null : (
        <Text variant="callout" weight="bold">
          {amount}
        </Text>
      )}
    </View>
  );
}

/**
 * «طريقة الدفع»: in full or monthly (the ijazah track; a recitation offer is paid in full alone); the
 * consent on «monthly» only, its two ticks unticked until the student ticks them, under the months
 * (006:T051): both save the card, neither pays this month by hand, one alone keeps «ادفع» off and
 * says why above it; no ticks where no later month follows (an offer of one month). Then the
 * deadline and «ادفع {المبلغ}»: the rest in full, or the first month; the plain words while the amount is
 * unknown.
 */
/** «طريقة الدفع» and its lines (`body`), and «ادفع …» (`button`), which the offer page pins under it. */
function usePayChoice({
  busy,
  inFullOnly,
  asksConsent,
  deadline,
  inFullAmount,
  inFullTotal,
  split,
  shown,
  months,
  onPay,
}: {
  readonly busy: boolean;
  readonly inFullOnly: boolean;
  /** A later month follows the first, so its card may be saved. */
  readonly asksConsent: boolean;
  /** The pay-by instant as shown; null when none is served. */
  readonly deadline: string | null;
  /** The whole rest as it is shown; null while unknown. */
  readonly inFullAmount: string | null;
  /** The programme's whole total, the assessment in it, as it is shown; null where none is (006:T075). */
  readonly inFullTotal: string | null;
  /** Its months; null while they are unknown. */
  readonly split: OfferMonths | null;
  readonly shown: (amount: MoneyAmount) => string;
  readonly months: ReactNode;
  readonly onPay: (plan: ProgrammePlan, consents: ProgrammeConsents | null) => void;
}): { readonly body: ReactNode; readonly button: ReactNode } {
  const t = useT();
  const [chosen, setPlan] = useState<ProgrammePlan>('in_full');
  const plan = inFullOnly ? 'in_full' : chosen;
  const consent = useAutoRenewConsent(asksConsent ? (split?.month ?? null) : null);
  const oneTick = plan === 'monthly' && consent.incomplete;
  const firstMonthAmount = split === null ? null : shown(split.month);
  const amount = plan === 'monthly' ? firstMonthAmount : inFullAmount;
  const body = (
    <View style={{ gap: tokens.space['4'] }}>
      {inFullOnly ? null : (
        <Field
          label={t('programme.student.pay.plan')}
          {...(plan === 'monthly' ? {} : { hint: t('programme.student.pay.inFullHint') })}
        >
          <Segmented
            accessibilityLabel={t('programme.student.pay.plan')}
            options={[
              { value: 'in_full', label: t('programme.student.pay.planInFull') },
              { value: 'monthly', label: t('programme.student.pay.planMonthly') },
            ]}
            value={plan}
            onChange={(value) => setPlan(value === 'monthly' ? 'monthly' : 'in_full')}
          />
        </Field>
      )}
      {inFullOnly ? null : (
        <View style={{ gap: tokens.space['1'] }}>
          {inFullTotal === null ? null : (
            <Text variant="callout">
              {t('programme.student.pay.inFullTotal', { total: inFullTotal })}
            </Text>
          )}
          {split === null ? null : <MonthlyTotal split={split} shown={shown} />}
        </View>
      )}
      {plan === 'monthly' ? (
        <View style={{ gap: tokens.space['3'] }}>
          {months}
          <AutoRenewConsent consent={consent} />
        </View>
      ) : null}
      {deadline === null ? null : (
        <Banner icon={{ name: 'clock' }} tone="warning">
          {t('programme.student.offer.deadline', { when: deadline })}
        </Banner>
      )}
      {oneTick ? (
        <Text variant="callout" tone="muted">
          {t('programme.student.pay.oneConsent')}
        </Text>
      ) : null}
    </View>
  );
  const button = (
    <Button
      label={
        amount === null
          ? t(plan === 'monthly' ? 'programme.student.pay.monthly' : 'programme.student.pay.inFull')
          : t('programme.student.pay.amount', { amount })
      }
      layout="block"
      loading={busy}
      disabled={oneTick}
      onPress={() => onPay(plan, consent.consents)}
    />
  );
  return { body, button };
}

/** «الإجمالي بالأقساط: …», and in small type beside it «(9 × …، والأخير …)», or «(10 × …)» while all are alike. */
function MonthlyTotal({
  split: { count, month, last, total },
  shown,
}: {
  readonly split: OfferMonths;
  readonly shown: (amount: MoneyAmount) => string;
}) {
  const t = useT();
  const locale = useLocale();
  const alike = last.amount_minor === month.amount_minor;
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
        {t('programme.student.pay.monthlyTotal', { total: shown(total) })}
      </Text>
      <Text variant="caption" tone="muted">
        {alike
          ? t('programme.student.pay.monthlySplit', {
              count: formatNumber(count, locale),
              month: shown(month),
            })
          : t('programme.student.pay.monthlySplitLast', {
              count: formatNumber(count - 1, locale),
              month: shown(month),
              last: shown(last),
            })}
      </Text>
    </View>
  );
}

/**
 * A running programme (`enrp`): «الدفع الشهري» with the months paid, the next month (due, or due
 * since the pause) and the saved card, the renewal's state; «إيقاف التجديد التلقائي» as before the
 * frames; the lines while a charge or the payee is pending; the buttons `gates.ts` offers. No charge
 * row or caption: the owner's word of 2026-12-13 under 006:T051 (no charge line on the card).
 */
function RenewalPart({
  programme,
  view,
  zone,
  busy,
  autoRenew,
  weeklyTimes,
  onRenew,
  onTurnOff,
}: {
  readonly programme: ProgrammeGetOutput;
  readonly view: RenewalView;
  readonly zone: string;
  readonly busy: Busy;
  /** A card is saved: the automatic charge runs and can be turned off (`gates.ts`). */
  readonly autoRenew: boolean;
  /** The enrollment's weekly times, undefined while unread; with them, the month's amount. */
  readonly weeklyTimes: number | undefined;
  readonly onRenew: (button: RenewalButton, consents: ProgrammeConsents | null) => void;
  readonly onTurnOff: () => void;
}) {
  const t = useT();
  const dateOf = useDateOf(zone);
  const [changing, setChanging] = useState(false);
  const { card, monthCount, nextDueAt } = programme;
  const nextLine = (due: string): string =>
    t(
      programme.state === 'paused'
        ? 'programme.student.monthly.dueSince'
        : 'programme.student.monthly.due',
      {
        date: dateOf(due),
      },
    );
  const autoLine = autoRenew ? (
    <AutoRenewOff card={card} busy={busy === 'autoRenewOff'} onTurnOff={onTurnOff} />
  ) : null;
  return (
    <View style={{ gap: tokens.space['3'] }}>
      {monthCount === null ? (
        autoLine
      ) : (
        <Section title={t('programme.student.monthly.title')}>
          <List>
            <ListRow
              label={t('programme.student.monthly.paid')}
              value={t('common.format.progress', { done: programme.monthsPaid, total: monthCount })}
            />
            {nextDueAt === null ? null : (
              <ListRow label={t('programme.student.monthly.next')} value={nextLine(nextDueAt)} />
            )}
            {card === null ? null : (
              <ListRow
                label={t('programme.student.monthly.card')}
                value={
                  <Text variant="callout" tone="muted" ltr>
                    {t('programme.student.monthly.cardValue', { last4: card.last4 })}
                  </Text>
                }
              />
            )}
          </List>
          {autoLine}
        </Section>
      )}
      {view.chargeLine ? (
        <Banner icon={{ name: 'hourglass' }} tone="info">
          {t('programme.student.chargePending')}
        </Banner>
      ) : null}
      {view.payeeLine ? (
        <Banner icon={{ name: 'info' }} tone="info">
          {t('programme.student.payeePending')}
        </Banner>
      ) : null}
      {view.buttons.map((button) => (
        <Button
          key={button}
          label={t(RENEWAL_BUTTON[button].label)}
          variant={RENEWAL_BUTTON[button].variant}
          layout="block"
          loading={busy === button}
          onPress={() => (button === 'changeCard' ? setChanging(true) : onRenew(button, null))}
        />
      ))}
      {changing && card !== null ? (
        <ChangeCardSheet
          card={card}
          month={nextMonthAmountOf(programme, weeklyTimes)}
          onClose={() => setChanging(false)}
          onContinue={(consents) => {
            setChanging(false);
            onRenew('changeCard', consents);
          }}
        />
      ) : null}
    </View>
  );
}

type OfferMonths = NonNullable<NonNullable<ProgrammeOffer['price']>['months']>;

/**
 * The offer by months: the server's on a quoted one; in pounds on one from before the quotes, as the
 * checkout charges them. Null where it is not split, or while anything it needs is unknown.
 */
function monthsOfOffer(
  { price, total_piasters, sessionCount }: ProgrammeOffer,
  paid: number | null,
  weeklyTimes: number | undefined,
): OfferMonths | null {
  if (price !== undefined) return price.months ?? null;
  if (paid === null || weeklyTimes === undefined) return null;
  const rest_piasters = shareLeft(piasters(total_piasters), [], piasters(paid));
  if (!programmeSplitsByMonth(rest_piasters, sessionCount, weeklyTimes)) return null;
  const count = programmeMonthCount(sessionCount, weeklyTimes);
  const amountOf = (month: number) =>
    moneyOf('EGP', programmeMonthAmount(rest_piasters, sessionCount, month, weeklyTimes));
  return {
    count,
    month: amountOf(1),
    last: amountOf(count),
    total: moneyOf('EGP', rest_piasters),
  };
}

/** 006:T051: what `programme.renew` charges for the next unpaid month; null while it is unknown. */
function nextMonthAmountOf(
  { offer, assessmentPaid_piasters, monthsPaid, monthCount }: ProgrammeGetOutput,
  weeklyTimes: number | undefined,
): MoneyAmount | null {
  // 006:T075: never in pounds; an offer with no quote has no month's amount to draw.
  if (offer?.price === undefined || monthCount === null) return null;
  const months = monthsOfOffer(offer, assessmentPaid_piasters ?? null, weeklyTimes);
  const month = monthsPaid + 1;
  if (months === null || month > months.count) return null;
  return month === months.count ? months.last : months.month;
}

/**
 * «تغيير البطاقة» (`ccard`): the next month paid now with a new card, which replaces the saved one; the
 * two ticks (006:T051), unticked at each opening, the first with that month's amount, and «المتابعة إلى
 * الدفع» only once both are ticked (FR-713).
 */
function ChangeCardSheet({
  card,
  month,
  onClose,
  onContinue,
}: {
  readonly card: ProgrammeCard;
  /** What the next month charges; null while unknown. */
  readonly month: MoneyAmount | null;
  readonly onClose: () => void;
  readonly onContinue: (consents: ProgrammeConsents) => void;
}) {
  const t = useT();
  const consent = useAutoRenewConsent(month);
  const { consents } = consent;
  return (
    <Sheet open onClose={onClose} title={t('programme.student.renew.changeCard')}>
      <Text tone="muted">
        {t('programme.student.renew.changeCardText', {
          card: t('programme.student.monthly.cardValue', { last4: card.last4 }),
        })}
      </Text>
      <AutoRenewConsent consent={consent} />
      <Button
        label={t('programme.student.renew.continue')}
        layout="block"
        disabled={consents === null}
        onPress={() => (consents === null ? undefined : onContinue(consents))}
      />
    </Sheet>
  );
}

/** Where the link stands in the card's sentence, as `translate` puts it there (between isolates). */
const OFF_LINK = '\u0000';
const OFF_MARK = isolate(OFF_LINK);

/**
 * «إيقاف التجديد التلقائي» behind its dialog, its label and confirmation as before the frames, which
 * 006:T051 keeps (R4). Drawn only where `gates.ts` says a card is saved.
 */
function AutoRenewOff({
  card,
  busy,
  onTurnOff,
}: {
  /** PR #173 r1 Major 3: the renewal's state line over «إيقاف», as before (only the charge line went). */
  readonly card: ProgrammeCard | null;
  readonly busy: boolean;
  readonly onTurnOff: () => void;
}) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const off = busy ? (
    t('programme.student.autoRenew.off')
  ) : (
    <InlineLink
      key="off"
      label={t('programme.student.autoRenew.off')}
      onPress={() => setAsking(true)}
    />
  );
  return (
    <View>
      <Note>
        {card === null
          ? off
          : t('programme.student.autoRenew.cardLine', {
              brand: card.brand,
              last4: card.last4,
              off: OFF_LINK,
            })
              .split(OFF_MARK)
              .flatMap((piece, at) => (at === 0 ? [piece] : [off, piece]))}
      </Note>
      <Sheet
        open={asking}
        onClose={() => setAsking(false)}
        title={t('programme.student.autoRenew.dialog.title')}
      >
        <Text tone="muted">{t('programme.student.autoRenew.dialog.text')}</Text>
        <View style={{ gap: tokens.space['2'] }}>
          <Button
            label={t('programme.student.autoRenew.dialog.confirm')}
            variant="danger"
            layout="block"
            onPress={() => {
              setAsking(false);
              onTurnOff();
            }}
          />
          <Button
            label={t('programme.student.autoRenew.dialog.keep')}
            variant="ghost"
            layout="block"
            onPress={() => setAsking(false)}
          />
        </View>
      </Sheet>
    </View>
  );
}

/** 002:T237: who the programme is with, as the page's head card draws it. */
export interface ProgrammePerson {
  /** The teacher's name, titled. */
  readonly name: string;
  readonly initials: string;
  /** The track's word («مسار الإجازة»). */
  readonly track: string;
}

/**
 * 002:T237 (diff B #24–#26, #31): a programme state's own page, in place of the details
 * (`programmePageOf`). «الاشتراك بانتظار العرض» and «احجز مجددًا: بانتظار العرض» (`enrw`): the head
 * card with «بانتظار العرض», the lede (`awaitingLineOf`), «الإبلاغ عن تأخر العرض» once it is late (006:T079), «المحادثة», «مواعيدك المحجوزة», and the closing line; under it the page's `more` (the link to
 * «كل الحلقات», where the assessment's own page keeps its requests). «عرض الشيخ بعد التقييم»
 * (`soffer`, st68–st71): titled in the bar, the head card «{track} · بعد حلقة التقييم», the offer as
 * the panel draws it, the deadline's banner last, and «ادفع …» / «رفض العرض» pinned under the page;
 * FR-708's «ادفع قبل …» stays under the teacher (SRS DEC-114).
 * «انتهت مهلة دفع العرض» (`soexp`): the result screen, the fee as paid, «احجز من جديد» while booking
 * again is open, and «اشتراكاتي». The words never carry a setting's number: the due and pay-by
 * instants are served.
 */
export function ProgrammeScreen({
  page,
  enrollmentId,
  programme,
  zone,
  weeklyTimes,
  person,
  reserved,
  assessment,
  clock,
  onChat,
  more,
  onBack,
  onBookAgain,
}: {
  readonly page: ProgrammePage;
  readonly enrollmentId: string;
  readonly programme: ProgrammeGetOutput;
  readonly zone: string;
  readonly weeklyTimes: number | undefined;
  readonly person: ProgrammePerson;
  /** The weekly times held, each as its row says it. */
  readonly reserved: readonly string[];
  /** The assessment as it was held or missed; null when no session says so. */
  readonly assessment: AssessmentTaken | null;
  /** A session of the enrollment, which carries the teacher's zone the weekly times are in. */
  readonly clock?: TeacherClock | undefined;
  /** Opens the chat, as the details do; absent while it cannot be reached. */
  readonly onChat: (() => void) | undefined;
  readonly more?: ReactNode;
  readonly onBack: () => void;
  readonly onBookAgain: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const when = useWhen(zone);
  const gender = useMe().data?.gender ?? 'male';
  // 002:T250: «احجز من جديد» only while new bookings are on.
  const newBookings = useNewBookingsOpen();
  const { actions, busy, failure, act, checkout } = useProgrammeAct(enrollmentId);
  const view = programmeViewOf(programme);
  const assessed = programme.assessmentKind !== 'none';

  if (page === 'lapsed') {
    const charged = programme.offer?.price?.assessmentPaid;
    const paid = programme.assessmentPaid_piasters ?? null;
    return (
      <ResultScreen
        icon="clock"
        tone="danger"
        title={t('programme.student.lapsed.title')}
        lede={t('programme.student.lapsed.text', {
          when: programme.payBy === null ? '' : when(programme.payBy),
          gender,
        })}
        actions={
          <>
            {newBookings && programme.offerLapsed?.bookAgainOpen === true ? (
              <Button
                label={t('programme.student.lapsed.bookAgain')}
                layout="block"
                onPress={onBookAgain}
              />
            ) : null}
            <Button
              label={t('student.enrollments.title')}
              variant="ghost"
              layout="block"
              onPress={() => router.replace(ENROLLMENTS_ROUTE)}
            />
          </>
        }
      >
        {paid === null || paid <= 0 || charged === undefined ? null : (
          <List>
            <ListRow
              label={t('programme.student.lapsed.fee')}
              value={t('programme.student.lapsed.feeValue', {
                amount: formatMoney(charged, locale),
              })}
            />
          </List>
        )}
        {programme.feeCarries === true ? (
          <Note>{t('programme.student.feeCarries', { gender })}</Note>
        ) : null}
      </ResultScreen>
    );
  }

  const due = programme.offerDueAt;
  const line =
    page !== 'awaiting' || due === null
      ? null
      : awaitingLineOf({ ...programme, offerDueAt: due }, assessment, new Date());
  /**
   * The state's sentence; none ever names a missing or a past date. 006:T079 (SRS DEC-183): an instant
   * only where the administration sets the offer a limit; its time is open otherwise.
   */
  function lede(closesAt: string | undefined): string {
    switch (line) {
      case 'closed':
        return t('programme.student.awaiting.ledeLate', { gender });
      case 'reported':
        return t('programme.student.awaiting.reported', { gender });
      case 'late':
        return t('programme.student.awaiting.notYet', { gender });
    }
    if (closesAt === undefined) {
      return line === 'again'
        ? t('programme.student.awaiting.openAgain', { gender })
        : line === 'missed'
          ? t('programme.student.awaiting.openMissed', { gender })
          : t('programme.student.awaiting.open', { gender });
    }
    switch (line) {
      case 'again':
        return t('programme.student.awaiting.ledeAgain', { gender, when: when(closesAt) });
      case 'missed':
        return t('programme.student.awaiting.ledeMissed', {
          gender,
          when: when(closesAt),
        });
      case 'held':
        return t('programme.student.awaiting.lede', {
          gender,
          date: assessment === null ? '' : format.weekdayDate(assessment.startsAt, zone),
          when: when(closesAt),
        });
      default:
        return t('student.home.awaitingOffer.text', {
          gender,
          when: when(closesAt),
        });
    }
  }

  const head = (subtitle: string, badge?: ReactNode) => (
    <Card variant="surface">
      <PersonHead initials={person.initials} name={person.name} line={subtitle} badge={badge} />
      {/* 006:T019 (FR-708, SRS DEC-114): «ادفع قبل …» under the teacher from `payReminderFrom` on. */}
      {page === 'offer' ? (
        <PayReminder
          programme={{
            state: programme.state,
            payBy: programme.payBy,
            payReminderFrom: programme.payReminderFrom,
          }}
          zone={zone}
        />
      ) : null}
      {line === null ? null : <Text variant="callout">{lede(programme.offerClosesAt)}</Text>}
      {line === 'again' && (programme.assessmentPaid_piasters ?? 0) > 0 ? (
        // 006:T080 (SRS DEC-186): the fee of an earlier assessment, taken off the offer to come.
        <Text variant="callout">{t('programme.student.awaiting.feeOff', { gender })}</Text>
      ) : null}
      {line === 'late' ? (
        <Button
          label={t('programme.student.awaiting.report')}
          layout="block"
          loading={busy !== null}
          onPress={() => void act('reportLateOffer', actions.reportLateOffer)}
        />
      ) : null}
      {page !== 'awaiting' || failure === null ? null : (
        <Banner icon={{ name: 'triangle-alert' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
      <DetailButtons onChat={onChat} change={{}} />
    </Card>
  );

  if (page === 'awaiting') {
    return (
      <StackScreen
        pull
        header={
          <NavHeader
            title={t('student.enrollmentDetail.title')}
            back={{ kind: 'back', onPress: onBack }}
          />
        }
      >
        {head(
          t('programme.student.awaiting.subtitle', {
            track: person.track,
            again: assessed ? 'no' : 'yes',
          }),
          <Badge label={t('programme.student.state.awaiting_offer')} tone="neutral" pill={false} />,
        )}
        {reserved.length === 0 ? null : (
          <Section title={t('programme.student.awaiting.reserved')}>
            <ZoneNote clock={clock} viewerZone={zone} />
            <List>
              {reserved.map((time) => (
                <ListRow key={time} label={time} leading={<Icon name="calendar" size="md" />} />
              ))}
            </List>
          </Section>
        )}
        <Note>
          {/* «If it is not sent in time» only where it has a time, and not past it (006:T079). */}
          {assessed || programme.offerClosesAt === undefined || line === 'closed'
            ? t('programme.student.awaiting.held')
            : t('programme.student.awaiting.heldAgain', { gender })}
        </Note>
        {more}
        <AwaitingCancel
          programme={programme}
          gender={gender}
          busy={busy === 'cancel' ? 'sending' : busy === null ? null : 'held'}
          onCancel={() => void act('cancel', actions.cancel)}
        />
      </StackScreen>
    );
  }

  if (programme.offer === null || view.offer === null) return null;
  const refusal =
    failure === null ? null : (
      <Banner icon={{ name: 'triangle-alert' }} tone="danger">
        {t(failure.key, failure.values)}
      </Banner>
    );
  return (
    <OfferPart
      offer={programme.offer}
      assessed={assessed}
      gender={gender}
      payBy={programme.payBy}
      monthCount={programme.monthCount}
      weeklyTimes={weeklyTimes}
      assessmentPaid={programme.assessmentPaid_piasters ?? null}
      feeCarries={programme.feeCarries === true}
      view={view.offer}
      zone={zone}
      clock={clock}
      busy={busy}
      onPay={(plan, consents) =>
        void checkout('pay', () =>
          actions.pay(payInputOf(plan, consents, programme.offer?.price?.total)),
        )
      }
      onCancel={() => void act('cancel', actions.cancel)}
      frame={(body, footer) => (
        <StackScreen
          header={
            <NavHeader
              title={t('programme.student.offer.title', { gender })}
              back={{ kind: 'back', onPress: onBack }}
            />
          }
          footer={
            footer === null ? undefined : (
              <View testID="sticky-footer">
                {/* Over the pinned button, where the student pressed. */}
                <StickyFooter>
                  {refusal}
                  {footer}
                </StickyFooter>
              </View>
            )
          }
        >
          {head(
            t('programme.student.offer.subtitle', {
              track: person.track,
              assessed: assessed ? 'yes' : 'no',
            }),
          )}
          {view.unavailable ? (
            <Banner icon={{ name: 'user-x' }} tone="warning">
              {t('programme.student.unavailable', { gender })}
            </Banner>
          ) : null}
          {body}
          {more}
          {footer === null ? refusal : null}
        </StackScreen>
      )}
    />
  );
}
