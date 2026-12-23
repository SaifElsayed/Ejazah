// T046: what the four outcome screens share. The enrollment named by the route's `enrollmentId`; the
// move to the screen of the outcome the server reports when it is not the screen's own (R-HONEST-1:
// no screen draws an outcome the server did not report); the package as one line and the
// enrollment as the receipts write it; and the frame while the status is read.
// DC-A integration (002:T237): on `confirmed` the enrollment is read (`enrollments.get`) first; a
// programme's goes to «تم حجز حلقة التقييم»; an unread one to the receipt as before.
import type { CheckoutSummary } from '@ijazah/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { type ReactNode, useEffect } from 'react';
import { View } from 'react-native';

import { Skeleton, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { readAgainAfterAct } from '../../../../lib/live-channel';
import { usePackageName } from '../../../shared/packages';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded } from '../../../shared/states';
import { useEnrollment } from '../../enrollments/api';
import { type CheckoutOutcome, outcomeRoute } from '../outcome';

/** The route's `enrollmentId`, or '' when the link carries none. */
export function useEnrollmentParam(): string {
  const params = useLocalSearchParams<{ enrollmentId: string }>();
  return typeof params.enrollmentId === 'string' ? params.enrollmentId : '';
}

/**
 * Replaces the screen with the outcome's own once the server reports one that is not `own`. L6-1
 * (deep review 3): no live signal tells of a payment, so the home and the enrollments' lists, open
 * under the checkout, are read again then.
 */
export function useLeaveFor(
  outcome: CheckoutOutcome | undefined,
  own: CheckoutOutcome,
  enrollmentId: string,
): void {
  const confirming = outcome === 'confirmed' && own !== 'confirmed';
  // '' reads nothing (`isEnrollmentId`): only a confirmed enrollment is read.
  const read = useEnrollment(confirming ? enrollmentId : '', false);
  const programme = read.data?.programme !== undefined;
  const waiting = confirming && read.data === undefined && !read.isError;
  const queries = useQueryClient();
  useEffect(() => {
    if (outcome === undefined || outcome === own || waiting) return;
    void readAgainAfterAct(queries, []);
    router.replace(outcomeRoute(outcome, enrollmentId, programme));
  }, [outcome, own, enrollmentId, waiting, programme, queries]);
}

/** «{subject} · N sessions». */
export function usePackageLine(): (summary: CheckoutSummary) => string {
  const t = useT();
  const nameOf = usePackageName();
  return (summary) =>
    t('common.format.packageShort', {
      subject: nameOf(summary),
      count: summary.sessionCount,
    });
}

/** An outcome screen: no back (the order is behind it), the body, and its actions at the foot. */
export function OutcomeScreen({
  children,
  footer,
}: {
  readonly children: ReactNode;
  readonly footer?: ReactNode;
}) {
  return (
    <StackScreen header={<View style={{ height: tokens.space['6'] }} />} footer={footer}>
      {children}
    </StackScreen>
  );
}

/** The status not read yet, its read failed, or the screen is leaving for another outcome. */
export function OutcomeLoading({
  failed,
  error,
  onRetry,
}: {
  readonly failed: boolean;
  /** The failed read's error, whose `RATE_LIMITED` says when to try again (T065). */
  readonly error?: unknown;
  readonly onRetry: () => void;
}) {
  return (
    <OutcomeScreen>
      <NotLoaded
        failed={failed}
        error={error}
        onRetry={onRetry}
        loading={<Skeleton shape="block" />}
      />
    </OutcomeScreen>
  );
}

/**
 * The order's reference in a receipt's row, written left to right and wrapped inside the row: a
 * value that is not plain text gets no room to shrink from `Summary`, so a long reference ran past
 * the card's edge (B30's device run).
 */
export function OrderReference({ reference }: { readonly reference: string }) {
  return (
    <View style={{ flexShrink: 1 }}>
      <Text weight="medium" ltr>
        {reference}
      </Text>
    </View>
  );
}
