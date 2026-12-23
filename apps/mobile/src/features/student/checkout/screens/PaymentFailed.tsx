// T046 (FR-356, FR-365, FR-PAYG-18; screens.md §5 `PaymentFailed`): drawn only when the server
// reports the enrollment's last order failed, its hold kept for a Retry. Retry asks for a new order
// on the same hold, opens its hosted page and goes on to Processing whatever the page ends with;
// past the last moment an order can be created on the hold (`ORDER_NOT_PAYABLE`) the checkout is
// over (`CheckoutExpired`). Another slot opens the teacher's page, where the booking sheet starts a
// new checkout (FR-BOOK-12). The summary carries no track badge, as the board draws it.
// 002:T236 (st49): on T231's result screen, the red `circle-x`; the row «أكمل الدفع خلال» counting to
// the hold's `payBy` (`checkout.current`, while the hold is this enrollment's; at zero the checkout
// is over, `CheckoutExpired`); Retry as «ادفع {amount}»; «اختر موعدًا آخر» as ghost; no package row.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';

import { Banner, Button, List, ListRow, ResultScreen, Text } from '../../../../design/primitives';
import { useLocale, useT } from '../../../../i18n';
import { errorCodeOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { openPage } from '../../../../lib/navigate';
import { useCheckoutCurrent } from '../api';
import { OutcomeLoading, useEnrollmentParam, useLeaveFor } from '../components/OutcomeParts';
import { useSecondsLeft } from '../countdown';
import { outcomeOf, outcomeRoute } from '../outcome';
import { useCheckoutStatus, useRetryCheckout } from '../outcome-api';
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
  const outcome = status.data === undefined ? undefined : outcomeOf(status.data);
  useLeaveFor(outcome, 'failed', enrollmentId);

  if (status.data === undefined || outcome !== 'failed') {
    return (
      <OutcomeLoading
        failed={status.isError}
        error={status.error}
        onRetry={() => void status.refetch()}
      />
    );
  }
  const { summary } = status.data;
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
