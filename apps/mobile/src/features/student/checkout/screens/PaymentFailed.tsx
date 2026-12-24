// T046 (FR-356, FR-365, FR-PAYG-18; screens.md §5 `PaymentFailed`): drawn only when the server
// reports the enrollment's last order failed, its hold kept for a Retry. Retry asks for a new order
// on the same hold, opens its hosted page and goes on to Processing whatever the page ends with;
// past the last moment an order can be created on the hold (`ORDER_NOT_PAYABLE`) the checkout is
// over (`CheckoutExpired`). Another slot opens the teacher's page, where the booking sheet starts a
// new checkout (FR-BOOK-12). The summary carries no track badge, as the board draws it.
// 002:T236 (st49): on T231's result screen, the red `circle-x`; the row «أكمل الدفع خلال» counting to
// the hold's `payBy` (`checkout.current`, while the hold is this enrollment's; at zero the checkout
// is over, `CheckoutExpired`); Retry as «ادفع {amount}»; «اختر موعدًا آخر» as ghost; no package row.
// L2-5 (deep review 3): the failed payment's notification and the enrollment's card open it too.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { Banner, Button, List, ListRow, ResultScreen, Text } from '../../../../design/primitives';
import { useLocale, useT } from '../../../../i18n';
import { errorCodeOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { openPage } from '../../../../lib/navigate';
import { FROM_NOTIFICATION } from '../../../shared/notifications/kinds';
import { failedSinceMount, useAnsweredSinceMount } from '../../../shared/states/fresh';
import { ENROLLMENT_ROUTE } from '../../enrollments/api';
import { useCheckoutCurrent } from '../api';
import { OutcomeLoading, useEnrollmentParam, useLeaveFor } from '../components/OutcomeParts';
import { useSecondsLeft } from '../../../../lib/seconds-left';
import { outcomeOf, outcomeRoute } from '../outcome';
import { checkoutStatusQueryKey, useCheckoutStatus, useRetryCheckout } from '../outcome-api';
import { summaryPrice } from '../price';

export function PaymentFailed() {
  const t = useT();
  const enrollmentId = useEnrollmentParam();
  const status = useCheckoutStatus(enrollmentId);
  const retryOrder = useRetryCheckout(enrollmentId);
  const locale = useLocale();
  const current = useCheckoutCurrent();
  const held = current.data?.hold;
  const payBy = held?.enrollmentId === enrollmentId ? held.payBy : undefined;
  const [retrying, setRetrying] = useState(false);
  const [refused, setRefused] = useState<ErrorMessage | null>(null);
  // From a notification only an answer read since the page opened decides; paid or over by then, the
  // enrollment's own page says so (a programme's month too, whose enrollment stays confirmed).
  const noticed = useLocalSearchParams<{ from?: string }>().from === FROM_NOTIFICATION;
  const answered = useAnsweredSinceMount(status, checkoutStatusQueryKey(enrollmentId));
  const read = noticed && !answered ? undefined : status.data;
  const outcome = read === undefined ? undefined : outcomeOf(read);
  const settled = noticed && (outcome === 'confirmed' || outcome === 'ended');
  useLeaveFor(settled ? undefined : outcome, 'failed', enrollmentId);
  useEffect(() => {
    if (settled) router.replace({ pathname: ENROLLMENT_ROUTE, params: { id: enrollmentId } });
  }, [settled, enrollmentId]);

  if (read === undefined || outcome !== 'failed') {
    return (
      <OutcomeLoading
        failed={noticed ? failedSinceMount(status, answered) : status.isError}
        error={status.error}
        onRetry={() => void status.refetch()}
      />
    );
  }
  const { summary } = read;
  const amount = summaryPrice(summary, locale);

  async function retry(): Promise<void> {
    setRetrying(true);
    setRefused(null);
    // The screen stays busy once it leaves: the route it goes to replaces it.
    try {
      // The hosted page's opener goes on to `processing` once it closes.
      await retryOrder();
    } catch (error) {
      if (errorCodeOf(error) === 'ORDER_NOT_PAYABLE') {
        router.replace(outcomeRoute('expired', enrollmentId));
        return;
      }
      setRefused(genericErrorKey(error, 'common.state.actionError'));
      setRetrying(false);
    }
  }

  return (
    <ResultScreen
      icon="circle-x"
      tone="danger"
      title={t('student.checkoutFailed.title')}
      lede={t('student.checkoutFailed.lede')}
      actions={
        <>
          <Button
            label={
              amount === null
                ? t('student.checkout.payNoAmount')
                : t('student.checkout.pay', { amount })
            }
            layout="block"
            loading={retrying}
            disabled={retrying}
            onPress={() => void retry()}
          />
          <Button
            label={t('student.checkoutFailed.chooseAnotherSlot')}
            variant="ghost"
            layout="block"
            disabled={retrying}
            onPress={() =>
              openPage({
                pathname: '/(student)/discovery/[teacherId]',
                params: { teacherId: summary.teacher.teacherId },
              })
            }
          />
        </>
      }
    >
      {payBy === undefined ? null : <PayWithinRow payBy={payBy} enrollmentId={enrollmentId} />}
      {refused !== null ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(refused.key, refused.values)}
        </Banner>
      ) : null}
    </ResultScreen>
  );
}

/** «أكمل الدفع خلال» counting to `payBy`; at zero the checkout is over (`CheckoutExpired`). */
function PayWithinRow({
  payBy,
  enrollmentId,
}: {
  readonly payBy: string;
  readonly enrollmentId: string;
}) {
  const t = useT();
  const format = useFormatters();
  const seconds = useSecondsLeft(payBy);
  useEffect(() => {
    if (seconds === 0) router.replace(outcomeRoute('expired', enrollmentId));
  }, [seconds, enrollmentId]);
  return (
    <List>
      <ListRow
        label={t('student.checkoutFailed.payWithin')}
        value={
          <Text variant="body" weight="bold" tone="warning" ltr>
            {format.countdown(seconds)}
          </Text>
        }
      />
    </List>
  );
}
