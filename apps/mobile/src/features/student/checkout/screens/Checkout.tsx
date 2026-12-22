// T045 (FR-358, FR-354, FR-382, R-217; screens.md §5 `Checkout`): the order before Pay. The one
// payment summary `checkout.current` gives with the first and last session dates it answers (FR-386,
// T085), the track's caption (recitation only: the ijazah track's variant is not drawn) and the
// gateway's, and in the action bar the countdown and «ادفع».
//
// THE COUNTDOWN runs to `payBy`, the instant Pay stops being accepted (the hold's expiry minus the
// grace, the expiry of the order Pay would create: FR-355, FR-358), read every second from the
// phone's clock, so it continues offline; at zero the screen is `CheckoutExpired` in place.
//
// PAY sends the summary the screen shows. `SUMMARY_CHANGED` reads `checkout.current` again, draws
// the package as it now is with a line saying so, and pays nothing until a new press, which sends
// the new summary under a new key. `HOLD_EXPIRED` is `CheckoutExpired`. On success the hosted page
// opens, and whatever its session answers the phone goes to `processing`. A hold Pay already
// linked to an enrollment (the student came back) goes straight to `processing` for it.
// 003:T141 (SRS DEC-117; the notes item 25): opened by the booking sheet as a paid assessment's
// (`assessment`, that path only), the line before the remedy's: the fee is deducted from the
// package's price if the student continues and not refunded if not, and the times stay held until
// the teacher's offer. No other checkout draws it.
// 002:T236 (st44, st45; the owner's round 1, 8 and round 2, 1): the title in the bar; a programme's
// assessment (`hold.assessment`) reads «مواعيدك الأسبوعية» (`hold.weeklyTimes`) and «حلقة التقييم»
// in place of the first and last session; the times in the student's zone; no gateway line.
import type { CheckoutCurrentHold } from '@ijazah/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import {
  ActionBar,
  Banner,
  BarHeader,
  Button,
  Skeleton,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { errorCodeOf, pricingRefusalOf } from '../../../../lib/client';
import { pricingRefusalKey } from '../../../../lib/play-country';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { failedSinceMount, useAnsweredSinceMount } from '../../../shared/states/fresh';
import { CHECKOUT_CURRENT_QUERY_KEY, quotedOf, useCheckoutCurrent, usePay } from '../api';
import { useTurnedOffWhileBooking } from '../new-bookings';
import { OrderSummary } from '../components/OrderSummary';
import { PayWithin } from '../components/PayWithin';
import { useSecondsLeft } from '../countdown';
import { CHECKOUT_PROCESSING_ROUTE, openHostedCheckout } from '../hosted';
import { summaryPrice } from '../price';
import { useDateTimeLine, useWeeklyTimesLine } from '../weekly-times';
import { CheckoutExpired } from './CheckoutExpired';

export function Checkout() {
  const current = useCheckoutCurrent();
  const assessment = useLocalSearchParams<{ assessment?: string }>().assessment === '1';
  const retry = () => void current.refetch();
  // Only an answer read since this screen mounted decides where it goes: the cache may hold an
  // earlier checkout's answer (PR #121's review, round 1, the note under T045), and stays when the
  // read made on opening fails (T086).
  const answered = useAnsweredSinceMount(current, CHECKOUT_CURRENT_QUERY_KEY);
  const fresh = answered ? current.data : undefined;
  const hold = fresh?.hold;
  const enrollmentId = hold?.enrollmentId;
  useEffect(() => {
    if (enrollmentId !== undefined) {
      router.replace({ pathname: CHECKOUT_PROCESSING_ROUTE, params: { enrollmentId } });
    }
  }, [enrollmentId]);
  if (fresh !== undefined && hold === undefined) return <CheckoutExpired />;
  if (hold === undefined || enrollmentId !== undefined) {
    return (
      <StackScreen header={<CheckoutHeader />}>
        <NotLoaded
          failed={failedSinceMount(current, answered)}
          error={current.error}
          onRetry={retry}
          loading={<Skeleton shape="block" />}
        />
      </StackScreen>
    );
  }
  return (
    <OpenCheckout
      key={hold.holdId}
      hold={hold}
      assessment={assessment}
      refreshing={current.isFetching}
      onRefresh={retry}
    />
  );
}

function CheckoutHeader() {
  const t = useT();
  return (
    <BarHeader
      title={t('student.checkout.title')}
      back={{ kind: 'back', onPress: () => router.back() }}
    />
  );
}

function OpenCheckout({
  hold,
  assessment,
  refreshing,
  onRefresh,
}: {
  readonly hold: CheckoutCurrentHold;
  /** 003:T141: a paid assessment's checkout, which draws the line on its fee and its times. */
  readonly assessment: boolean;
  readonly refreshing: boolean;
  readonly onRefresh: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  // 003:T137 Q2 (أ): the assessment line names the teacher by the student's own gender.
  const me = useMe().data;
  const gender = me?.gender ?? 'male';
  const zone = me?.timezone;
  const timesLine = useWeeklyTimesLine();
  const dateTimeLine = useDateTimeLine();
  const seconds = useSecondsLeft(hold.payBy);
  const pay = usePay(hold.holdId);
  const [refused, setRefused] = useState<'changed' | 'expired' | ErrorMessage | null>(null);
  const turnedOffBy = useTurnedOffWhileBooking();
  const { summary } = hold;
  const amount = summaryPrice(summary, locale);
  const assessed = hold.assessment !== undefined;
  // 002:T236: the times once the student's zone is read.
  const times =
    zone === undefined || hold.weeklyTimes === undefined
      ? []
      : [{ label: t('student.checkout.weeklyTimes'), value: timesLine(hold.weeklyTimes, zone) }];
  const assessmentRow =
    zone === undefined || hold.assessment === undefined
      ? []
      : [
          {
            label: t('student.checkout.assessment'),
            value: dateTimeLine(hold.assessment.startsAt, zone),
          },
        ];

  if (seconds === 0 || refused === 'expired') return <CheckoutExpired summary={summary} />;

  const onPay = () => {
    setRefused(null);
    pay.mutate(quotedOf(summary), {
      onSuccess: (handover) =>
        openHostedCheckout(handover, handover.enrollmentId).catch((caught: unknown) =>
          setRefused(genericErrorKey(caught, 'common.state.actionError')),
        ),
      onError: (error) => {
        const code = errorCodeOf(error);
        if (code === 'HOLD_EXPIRED') setRefused('expired');
        else if (code === 'SUMMARY_CHANGED') {
          setRefused('changed');
          onRefresh();
        } else {
          const country = pricingRefusalOf(error);
          setRefused(
            // 002:T250: new bookings turned off since the hold.
            turnedOffBy(error) ??
              (country === undefined
                ? genericErrorKey(error, 'common.state.actionError')
                : { key: pricingRefusalKey(country) }),
          );
        }
      },
    });
  };

  return (
    <StackScreen
      header={<CheckoutHeader />}
      footer={
        <ActionBar>
          {summary.notPayable === undefined ? (
            <>
              <PayWithin seconds={seconds} />
              <Button
                label={
                  amount === null
                    ? t('student.checkout.payNoAmount')
                    : t('student.checkout.pay', { amount })
                }
                layout="block"
                loading={pay.isPending}
                disabled={refreshing}
                onPress={onPay}
              />
            </>
          ) : (
            // 006:T059 (FR-805): the reason in place of the button.
            <Text variant="callout" align="center">
              {t(pricingRefusalKey(summary.notPayable.cause))}
            </Text>
          )}
        </ActionBar>
      }
    >
      <OfflineNotice onRetry={onRefresh} />
      {refused === 'changed' ? (
        <Banner icon={{ name: 'triangle-alert' }} tone="warning">
          {t('student.checkout.summaryChanged')}
        </Banner>
      ) : null}
      {typeof refused === 'object' && refused !== null ? (
        <Banner icon={{ name: 'triangle-alert' }} tone="danger">
          {t(refused.key, refused.values)}
        </Banner>
      ) : null}
      <OrderSummary
        summary={summary}
        label={t('student.checkout.a11y.order')}
        assessment={assessed}
        {...(assessed ? {} : { sessions: hold })}
        rows={[
          ...times,
          ...assessmentRow,
          ...(amount === null
            ? []
            : [{ label: t('student.checkout.total'), value: amount, kind: 'total' as const }]),
        ]}
      />
      <View style={{ gap: tokens.space['2'] }}>
        {assessment || assessed ? (
          <Text variant="caption" tone="muted">
            {t('student.checkout.note.assessment', { gender })}
          </Text>
        ) : null}
        <Text variant="caption" tone="muted">
          {t('student.checkout.note.remedy')}
        </Text>
      </View>
    </StackScreen>
  );
}
