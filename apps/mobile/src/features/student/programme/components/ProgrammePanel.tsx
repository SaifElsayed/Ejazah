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
import type {
  EnrollmentProgramme,
  ProgrammeCard,
  ProgrammeGetOutput,
  ProgrammeOffer,
  ProgrammePlan,
  ProgrammeState,
} from '@ijazah/contracts';
import {
  type Piasters,
  piasters,
  programmeMonthAmount,
  programmeMonthCount,
  programmeMonthSessions,
  shareLeft,
  toPlainNumber,
} from '@ijazah/money';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import {
  Badge,
  type BadgeProps,
  Banner,
  Button,
  Card,
  CheckRow,
  Dialog,
  Segmented,
  Summary,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useLocale, useT } from '../../../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { formatPounds, useFormatters } from '../../../../lib/formatters';
import { LoadError } from '../../../shared/states';
import { openProgrammeCheckout } from '../../checkout/hosted';
import { useProgramme, useProgrammeActions } from '../api';
import {
  type OfferView,
  payInputOf,
  programmeViewOf,
  type RenewalButton,
  type RenewalView,
  renewInputOf,
} from '../gates';
import { AssessmentEnd } from './AssessmentEnd';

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

type Busy = 'pay' | RenewalButton | 'cancel' | 'autoRenewOff' | null;

export function ProgrammePanel({
  enrollmentId,
  programme,
  zone,
  weeklyTimes,
}: {
  readonly enrollmentId: string;
  /** The enrollment's marker (Q-3 (a)); absent on an enrollment that is no programme. */
  readonly programme: EnrollmentProgramme | undefined;
  /** The student's zone, every date and time is shown in. */
  readonly zone: string;
  /** The enrollment's current weekly times, N; unread, no months split. */
  readonly weeklyTimes?: number | undefined;
}) {
  const read = useProgramme(enrollmentId, programme !== undefined);
  if (programme === undefined) return null;
  if (read.data !== undefined) {
    return (
      <Programme
        enrollmentId={enrollmentId}
        programme={read.data}
        zone={zone}
        weeklyTimes={weeklyTimes}
      />
    );
  }
  if (read.isError) return <LoadError error={read.error} onRetry={() => void read.refetch()} />;
  return null;
}

function Programme({
  enrollmentId,
  programme,
  zone,
  weeklyTimes,
}: {
  readonly enrollmentId: string;
  readonly programme: ProgrammeGetOutput;
  readonly zone: string;
  readonly weeklyTimes: number | undefined;
}) {
  const t = useT();
  const actions = useProgrammeActions(enrollmentId);
  const view = programmeViewOf(programme);
  const [busy, setBusy] = useState<Busy>(null);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const when = useWhen(zone);
  const badge = STATE_BADGE[programme.state];

  async function act(what: Exclude<Busy, null>, send: () => Promise<unknown>): Promise<void> {
    setBusy(what);
    setFailure(null);
    try {
      await send();
    } catch (caught: unknown) {
      if (errorCodeOf(caught) === 'PREVIOUS_CHECKOUT') router.push(CHECKOUT_PREVIOUS_ROUTE);
      else setFailure(refusalOf(what, caught));
    } finally {
      setBusy(null);
    }
  }
  /**
   * A payment: the hosted page of the order the server made; once it closes the student stays here
   * and the panel is read again, the server alone saying the month is paid (Q-A1 (a), R-HONEST-1).
   */
  const checkout = (what: Exclude<Busy, null>, order: () => Promise<{ checkoutUrl: string }>) =>
    act(what, async () => {
      const { checkoutUrl } = await order();
      await openProgrammeCheckout(checkoutUrl);
      await actions.readAgain();
    });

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
        <Text variant="headline">{t('programme.student.title')}</Text>
        <Badge label={t(badge.label)} tone={badge.tone} />
      </View>
      {view.unavailable ? (
        <Banner icon={{ name: 'user-x' }} tone="warning">
          {t('programme.student.unavailable')}
        </Banner>
      ) : null}
      {view.pausedSince === null ? null : (
        <Banner icon={{ name: 'clock' }} tone="warning">
          {t('programme.student.paused', { when: when(view.pausedSince) })}
        </Banner>
      )}
      {view.offer === null || programme.offer === null ? null : (
        <OfferPart
          offer={programme.offer}
          payBy={programme.payBy}
          monthCount={programme.monthCount}
          weeklyTimes={weeklyTimes}
          assessmentPaid={programme.assessmentPaid_piasters ?? null}
          view={view.offer}
          zone={zone}
          busy={busy}
          onPay={(plan, consent) => {
            const input = payInputOf(plan, consent);
            void checkout('pay', () => actions.pay(input.plan, input.saveCard));
          }}
          onCancel={() => void act('cancel', actions.cancel)}
        />
      )}
      {view.renewal === null ? null : (
        <RenewalPart
          programme={programme}
          view={view.renewal}
          zone={zone}
          busy={busy}
          onRenew={(button, consent) =>
            void checkout(button, () => actions.renew(renewInputOf(button, consent).saveCard))
          }
        />
      )}
      {programme.refundRequestOpen === true ? (
        <AssessmentEnd enrollmentId={enrollmentId} action="requestRefund" />
      ) : null}
      {view.autoRenewOff ? (
        <AutoRenewRow
          card={programme.card}
          busy={busy === 'autoRenewOff'}
          onTurnOff={() => void act('autoRenewOff', actions.autoRenewOff)}
        />
      ) : null}
      {failure === null ? null : (
        <Banner icon={{ name: 'triangle-alert' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </Card>
  );
}

/**
 * The words for a refused action (the owner, 2026-11-25): the declining refused `payment_processing`
 * says the payment is being confirmed; every other refusal is the generic error.
 */
function refusalOf(what: Exclude<Busy, null>, caught: unknown): ErrorMessage {
  const cause = errorDetailsOf(caught).find(({ path }) => path === 'cause')?.code;
  if (what === 'cancel' && errorCodeOf(caught) === 'CONFLICT' && cause === 'payment_processing') {
    return { key: 'programme.student.cancel.paymentProcessing' };
  }
  return genericErrorKey(caught, 'common.state.actionError');
}

/** An instant as a date and a time in `zone` (`common.format.dateTime`). */
function useWhen(zone: string): (instant: string) => string {
  const t = useT();
  const format = useFormatters();
  return (instant) =>
    t('common.format.dateTime', {
      date: format.date(instant, zone),
      time: format.time(instant, zone),
    });
}

function OfferPart({
  offer,
  payBy,
  monthCount,
  weeklyTimes,
  assessmentPaid,
  view,
  zone,
  busy,
  onPay,
  onCancel,
}: {
  readonly offer: ProgrammeOffer;
  readonly payBy: string | null;
  readonly monthCount: number | null;
  readonly weeklyTimes: number | undefined;
  /** The assessment's fee as paid; null while unknown. */
  readonly assessmentPaid: number | null;
  readonly view: OfferView;
  readonly zone: string;
  readonly busy: Busy;
  readonly onPay: (plan: ProgrammePlan, consent: boolean) => void;
  readonly onCancel: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const when = useWhen(zone);
  const [cancelling, setCancelling] = useState(false);
  // The assessment's fee as paid, only when there is one to take off.
  const paid_piasters =
    assessmentPaid === null || assessmentPaid <= 0 ? null : piasters(assessmentPaid);
  const timeLabel = (time: { readonly dayOfWeek: number; readonly startTimeLocal: string }) =>
    t('common.format.dateTime', {
      date: format.weekday(time.dayOfWeek),
      time: format.wallClock(time.startTimeLocal),
    });
  const rows: { readonly label: string; readonly value: string; readonly kind?: 'total' }[] = [
    {
      label: t('programme.student.offer.sessions'),
      value: t('common.format.packageLine', {
        count: offer.sessionCount,
        minutes: offer.durationMinutes,
      }),
    },
    ...(monthCount === null
      ? []
      : [{ label: t('programme.student.offer.months'), value: format.number(monthCount) }]),
    ...(payBy === null ? [] : [{ label: t('programme.student.offer.payBy'), value: when(payBy) }]),
    ...(paid_piasters === null
      ? []
      : [
          {
            label: t('programme.student.offer.assessmentPaid'),
            value: t('programme.student.offer.assessmentPaidValue', {
              amount: formatPounds(paid_piasters, locale),
            }),
          },
        ]),
    {
      label: t('programme.student.offer.total'),
      value: formatPounds(
        paid_piasters === null
          ? piasters(offer.total_piasters)
          : shareLeft(piasters(offer.total_piasters), [], paid_piasters),
        locale,
      ),
      kind: 'total',
    },
  ];
  return (
    <View style={{ gap: tokens.space['3'] }}>
      <Text variant="headline">{t('programme.student.offer.title')}</Text>
      {/* 006:T046 (SRS DEC-128; FR-795): the teacher's assessment notes, as sent. */}
      <OfferText label={t('programme.student.offer.notes')} text={offer.assessmentNotes} />
      <Summary rows={rows} />
      {monthCount === null ? (
        <Text variant="callout" tone="muted">
          {t('programme.student.offer.recitationRenews')}
        </Text>
      ) : null}
      {(offer.swaps ?? []).map(({ from, to }) => (
        <Text key={from.slotId} variant="callout">
          {t('weeklyTimes.studentOffer.swapped', { old: timeLabel(from), new: timeLabel(to) })}
        </Text>
      ))}
      {monthCount === null || weeklyTimes === undefined ? null : (
        <MonthsSplit
          sessionCount={offer.sessionCount}
          weeklyTimes={weeklyTimes}
          rest_piasters={
            assessmentPaid === null
              ? null
              : shareLeft(piasters(offer.total_piasters), [], piasters(assessmentPaid))
          }
        />
      )}
      {view.line === null ? null : (
        <Banner icon={{ name: view.line === 'payBlocked' ? 'hourglass' : 'info' }} tone="info">
          {t(`programme.student.${view.line}`)}
        </Banner>
      )}
      {view.pay ? (
        <PayChoice busy={busy === 'pay'} inFullOnly={monthCount === null} onPay={onPay} />
      ) : null}
      {view.cancel ? (
        <Button
          label={t('programme.student.cancel.action')}
          variant="danger"
          layout="block"
          loading={busy === 'cancel'}
          onPress={() => setCancelling(true)}
        />
      ) : null}
      <Dialog
        open={cancelling}
        title={t('programme.student.cancel.dialog.title')}
        actions={[
          {
            label: t('programme.student.cancel.dialog.keep'),
            variant: 'secondary',
            onPress: () => setCancelling(false),
          },
          {
            label: t('programme.student.cancel.dialog.confirm'),
            variant: 'danger',
            onPress: () => {
              setCancelling(false);
              onCancel();
            },
          },
        ]}
      >
        {t('programme.student.cancel.dialog.text')}
      </Dialog>
    </View>
  );
}

/**
 * «3 أشهر، في كل شهر 12 حصة» «ثم شهر أخير فيه 4 حصص»: the count split by month for N weekly times,
 * each month 4N sessions (`programmeMonthSessions`), ⌈count ÷ 4N⌉ months (`programmeMonthCount`).
 */
function MonthsSplit({
  sessionCount,
  weeklyTimes,
  rest_piasters,
}: {
  readonly sessionCount: number;
  readonly weeklyTimes: number;
  /** The offer's total less the assessment as paid; null while the fee is unknown. */
  readonly rest_piasters: Piasters | null;
}) {
  const t = useT();
  const locale = useLocale();
  const perMonth = programmeMonthSessions(weeklyTimes);
  const months = programmeMonthCount(sessionCount, weeklyTimes);
  const last = sessionCount - perMonth * (months - 1);
  const full = last === perMonth ? months : months - 1;
  const amountOf = (month: number) =>
    rest_piasters === null || toPlainNumber(rest_piasters) === 0
      ? null
      : formatPounds(programmeMonthAmount(rest_piasters, sessionCount, month, weeklyTimes), locale);
  return (
    <View style={{ gap: tokens.space['1'] }}>
      {full === 0 ? null : (
        <MonthLine
          line={t('weeklyTimes.offer.monthsFull', { months: full, sessions: perMonth })}
          amount={amountOf(1)}
        />
      )}
      {last === perMonth ? null : (
        <MonthLine
          line={t('weeklyTimes.offer.monthsLast', { sessions: last })}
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
      <Text variant="callout">{line}</Text>
      {amount === null ? null : (
        <Text variant="callout" weight="bold">
          {amount}
        </Text>
      )}
    </View>
  );
}

/** One of the teacher's texts, under its label. */
function OfferText({ label, text }: { readonly label: string; readonly text: string }) {
  return (
    <View style={{ gap: tokens.space['1'] }}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="callout">{text}</Text>
    </View>
  );
}

/**
 * In full or monthly; the consent on «monthly» only, unticked until the student ticks it. An offer
 * with no months (recitation) is paid in full alone.
 */
function PayChoice({
  busy,
  inFullOnly,
  onPay,
}: {
  readonly busy: boolean;
  readonly inFullOnly: boolean;
  readonly onPay: (plan: ProgrammePlan, consent: boolean) => void;
}) {
  const t = useT();
  const [plan, setPlan] = useState<ProgrammePlan>('in_full');
  const [consent, setConsent] = useState(false);
  return (
    <View style={{ gap: tokens.space['3'] }}>
      {inFullOnly ? null : (
        <Segmented
          accessibilityLabel={t('programme.student.pay.plan')}
          options={[
            { value: 'in_full', label: t('programme.student.pay.planInFull') },
            { value: 'monthly', label: t('programme.student.pay.planMonthly') },
          ]}
          value={plan}
          onChange={(value) => setPlan(value === 'monthly' ? 'monthly' : 'in_full')}
        />
      )}
      {plan === 'monthly' ? (
        <CheckRow
          label={t('programme.student.consent')}
          checked={consent}
          onChange={setConsent}
          top
        />
      ) : null}
      <Button
        label={t(
          plan === 'monthly' ? 'programme.student.pay.monthly' : 'programme.student.pay.inFull',
        )}
        layout="block"
        loading={busy}
        onPress={() => onPay(plan, consent)}
      />
    </View>
  );
}

function RenewalPart({
  programme,
  view,
  zone,
  busy,
  onRenew,
}: {
  readonly programme: ProgrammeGetOutput;
  readonly view: RenewalView;
  readonly zone: string;
  readonly busy: Busy;
  readonly onRenew: (button: RenewalButton, consent: boolean) => void;
}) {
  const t = useT();
  const when = useWhen(zone);
  const [consent, setConsent] = useState(false);
  return (
    <View style={{ gap: tokens.space['3'] }}>
      {programme.monthCount === null ? null : (
        <Text variant="callout">
          {t('programme.student.months', {
            paid: programme.monthsPaid,
            count: programme.monthCount,
          })}
        </Text>
      )}
      {programme.nextDueAt === null ? null : (
        <Text variant="callout" tone="muted">
          {t('programme.student.nextDue', { when: when(programme.nextDueAt) })}
        </Text>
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
        <View key={button} style={{ gap: tokens.space['3'] }}>
          {button === 'changeCard' ? (
            <CheckRow
              label={t('programme.student.consent')}
              checked={consent}
              onChange={setConsent}
              top
            />
          ) : null}
          <Button
            label={t(RENEWAL_BUTTON[button].label)}
            variant={RENEWAL_BUTTON[button].variant}
            layout="block"
            loading={busy === button}
            disabled={button === 'changeCard' && !consent}
            onPress={() => onRenew(button, consent)}
          />
        </View>
      ))}
    </View>
  );
}

/**
 * The automatic renewal on the saved card, by its brand and last four; turned off behind a dialog.
 * Shown only where `gates.ts` says a card is saved, so the row's presence is the gate's alone.
 */
function AutoRenewRow({
  card,
  busy,
  onTurnOff,
}: {
  readonly card: ProgrammeCard | null;
  readonly busy: boolean;
  readonly onTurnOff: () => void;
}) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  return (
    <View style={{ gap: tokens.space['2'] }}>
      {card === null ? null : (
        <Text variant="callout" tone="muted">
          {t('programme.student.autoRenew.cardLine', { brand: card.brand, last4: card.last4 })}
        </Text>
      )}
      <Button
        label={t('programme.student.autoRenew.off')}
        variant="secondary"
        layout="block"
        loading={busy}
        onPress={() => setAsking(true)}
      />
      <Dialog
        open={asking}
        title={t('programme.student.autoRenew.dialog.title')}
        actions={[
          {
            label: t('programme.student.autoRenew.dialog.keep'),
            variant: 'secondary',
            onPress: () => setAsking(false),
          },
          {
            label: t('programme.student.autoRenew.dialog.confirm'),
            variant: 'danger',
            onPress: () => {
              setAsking(false);
              onTurnOff();
            },
          },
        ]}
      >
        {t('programme.student.autoRenew.dialog.text')}
      </Dialog>
    </View>
  );
}
