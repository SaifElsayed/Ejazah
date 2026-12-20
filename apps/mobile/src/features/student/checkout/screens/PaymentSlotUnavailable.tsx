// T046 (FR-362, FR-PAYG-19, FR-DISPUTE-5; screens.md §5 `PaymentSlotUnavailable`): drawn only when
// the server reports the enrollment cancelled although its order was paid, the slot no longer
// available to it. The student is told only that the booking was cancelled and that they will be
// contacted about the amount paid; the compensation case is the administration's, never shown. The
// summary: the enrollment (no track badge, as the board draws it), the order reference, the amount
// paid and the enrollment's status.
// 002:T236 (st51; the owner's round 2, 4): on T231's result screen, the hero alone and «اشتراكاتي»;
// no receipt rows (the receipt comes with «مدفوعاتي» in v1.1).
import { router } from 'expo-router';

import { Button, ResultScreen } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { OutcomeLoading, useEnrollmentParam, useLeaveFor } from '../components/OutcomeParts';
import { ENROLLMENTS_ROUTE, outcomeOf } from '../outcome';
import { useCheckoutStatus } from '../outcome-api';

export function PaymentSlotUnavailable() {
  const t = useT();
  const enrollmentId = useEnrollmentParam();
  const status = useCheckoutStatus(enrollmentId);
  const outcome = status.data === undefined ? undefined : outcomeOf(status.data);
  useLeaveFor(outcome, 'slotUnavailable', enrollmentId);

  if (status.data === undefined || outcome !== 'slotUnavailable') {
    return (
      <OutcomeLoading
        failed={status.isError}
        error={status.error}
        onRetry={() => void status.refetch()}
      />
    );
  }
  return (
    <ResultScreen
      icon="triangle-alert"
      tone="warning"
      title={t('student.checkoutSlotUnavailable.title')}
      lede={t('student.checkoutSlotUnavailable.lede')}
      actions={
        <Button
          label={t('student.checkout.toEnrollments')}
          layout="block"
          onPress={() => router.replace(ENROLLMENTS_ROUTE)}
        />
      }
    />
  );
}
