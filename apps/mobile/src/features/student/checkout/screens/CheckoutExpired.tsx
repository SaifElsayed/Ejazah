// T045 (FR-PAYG-6, FR-BOOK-9, FR-382; screens.md §5 `CheckoutExpired`): the time to pay ran out.
// The order was cancelled. L4-3 (deep review 3): the gateway was not asked, so the page never says
// nothing was charged; it names support. The summary, when the screen has it, with the
// status «ملغى» only: the enrollment's reason (`payment_expired`, `payment_failed`) is the
// server's and never shown. «ابدأ من جديد» goes back to the teacher's profile (to discovery when
// the screen has no teacher), «الرئيسية» to the home. The checkout and `CheckoutPrevious` draw it
// in place when their countdown ends; the route draws it for an enrollment it is given.
// 002:T236 (st50): on T231's result screen, the red round `clock` and the one button «ابدأ من جديد»;
// no order summary and no home button. The summary, when given, names the teacher to start over with.
import type { CheckoutSummary } from '@ijazah/contracts';
import { router, useLocalSearchParams } from 'expo-router';

import { Button, ResultScreen, Skeleton } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded } from '../../../shared/states';
import { isEnrollmentId, useCheckoutStatus } from '../api';

export function CheckoutExpired({ summary }: { readonly summary?: CheckoutSummary }) {
  const t = useT();
  const startOver = () => {
    if (summary === undefined) router.dismissTo('/(student)/(tabs)/discovery');
    else {
      router.dismissTo({
        pathname: '/(student)/discovery/[teacherId]',
        params: { teacherId: summary.teacher.teacherId },
      });
    }
  };
  return (
    <ResultScreen
      icon="clock"
      tone="danger"
      title={t('student.checkoutExpired.title')}
      lede={t('student.checkoutExpired.lede')}
      actions={
        <Button label={t('student.checkoutExpired.startOver')} layout="block" onPress={startOver} />
      }
    />
  );
}

/** The `expired` route: the enrollment named by `enrollmentId`, when one is given. */
export function CheckoutExpiredRoute() {
  const params = useLocalSearchParams<{ enrollmentId?: string }>();
  const enrollmentId = typeof params.enrollmentId === 'string' ? params.enrollmentId : '';
  const status = useCheckoutStatus(enrollmentId);
  if (!isEnrollmentId(enrollmentId)) return <CheckoutExpired />;
  if (status.data === undefined) {
    return (
      <StackScreen header={null}>
        <NotLoaded
          failed={status.isError}
          error={status.error}
          onRetry={() => void status.refetch()}
          loading={<Skeleton shape="block" />}
        />
      </StackScreen>
    );
  }
  return <CheckoutExpired summary={status.data.summary} />;
}
