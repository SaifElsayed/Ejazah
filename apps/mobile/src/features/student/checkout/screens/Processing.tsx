// T046 (FR-380, FR-381, FR-383, FR-384; screens.md §5 `Processing`, `ProcessingDelayed`): after
// the hosted checkout returns, the app reads the enrollment from the server every
// `processingPollSeconds` and leaves for the outcome the server reports; it never derives one from
// the return (R-HONEST-1). With no confirmation by `confirmationTimeoutSeconds` it releases the
// student with the Confirming state (`ProcessingDelayed`) and stops the schedule; the enrollments
// read it from then on (T050). While the screen stays open, a return to the foreground reads it
// again (T015's focus manager). Only an answer read since the screen opened decides an outcome: a
// status cached from an earlier order (a Retry's failure) never sends the student back, and when the
// read made on opening fails the screen shows its retry state (T086). A later failed read of the
// configuration changes nothing: its numbers are already known (PR #169's review, round 1, Minor 1).
// 002:T236 (st46): on T231's result screen, the orange hourglass with «جارٍ إتمام الدفع…» and
// «{package} · {amount}»; once released, the same hero with the orange banner (the delay, the push
// and «اشتراكاتي») and the secondary «اشتراكاتي».
import type { CheckoutSummary } from '@ijazah/contracts';
import { Redirect, router, useRootNavigationState } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, ResultScreen, Spinner, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { OfflineNotice } from '../../../shared/states';
import { failedSinceMount, useAnsweredSinceMount } from '../../../shared/states/fresh';
import {
  OutcomeLoading,
  OutcomeScreen,
  useEnrollmentParam,
  useLeaveFor,
  usePackageLine,
} from '../components/OutcomeParts';
import { ENROLLMENTS_ROUTE, outcomeOf } from '../outcome';
import { summaryPrice } from '../price';
import {
  checkoutStatusQueryKey,
  isEnrollmentId,
  SECOND_MS,
  useCheckoutStatus,
  usePublicConfig,
} from '../outcome-api';

/** True once `seconds` have passed since they were first known. */
function useTimedOut(seconds: number | undefined): boolean {
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    if (seconds === undefined) return undefined;
    const timer = setTimeout(() => setTimedOut(true), seconds * SECOND_MS);
    return () => clearTimeout(timer);
  }, [seconds]);
  return timedOut;
}

export function Processing() {
  const enrollmentId = useEnrollmentParam();
  const config = usePublicConfig();
  const numbers = config.data?.checkout;
  const released = useTimedOut(numbers?.confirmationTimeoutSeconds);
  const status = useCheckoutStatus(
    enrollmentId,
    numbers === undefined || released ? false : numbers.processingPollSeconds * SECOND_MS,
  );
  const answered = useAnsweredSinceMount(status, checkoutStatusQueryKey(enrollmentId));
  const outcome = status.data !== undefined && answered ? outcomeOf(status.data) : undefined;
  useLeaveFor(outcome, 'pending', enrollmentId);

  const retry = () => {
    void config.refetch();
    void status.refetch();
  };
  const unread = failedSinceMount(status, answered);
  const unconfigured = config.isError && numbers === undefined;
  if (!isEnrollmentId(enrollmentId) || unconfigured || unread) {
    return (
      <OutcomeLoading
        failed
        error={unconfigured ? config.error : unread ? status.error : undefined}
        onRetry={retry}
      />
    );
  }
  return <Completing summary={status.data?.summary} released={released} onRetry={retry} />;
}

/** «جارٍ إتمام الدفع…» with its line; released, the delay's banner and «اشتراكاتي» (FR-381, FR-384). */
function Completing({
  summary,
  released,
  onRetry,
}: {
  readonly summary: CheckoutSummary | undefined;
  readonly released: boolean;
  readonly onRetry: () => void;
}) {
  const t = useT();
  const line = useWaitingLine();
  return (
    <ResultScreen
      icon="hourglass"
      tone="warning"
      title={t('student.checkoutProcessing.title')}
      {...(summary === undefined ? {} : { lede: line(summary) })}
      {...(released
        ? {
            actions: (
              <Button
                label={t('student.checkout.toEnrollments')}
                variant="secondary"
                layout="block"
                onPress={() => router.replace(ENROLLMENTS_ROUTE)}
              />
            ),
          }
        : {})}
    >
      {released ? (
        <Banner icon={{ name: 'clock' }} tone="warning">
          <View style={{ gap: tokens.space['1'] }}>
            <Text weight="bold">{t('student.checkoutProcessing.delayed.title')}</Text>
            <Text>{t('student.checkoutProcessing.delayed.banner')}</Text>
          </View>
        </Banner>
      ) : (
        <View accessibilityState={{ busy: true }} accessibilityLiveRegion="polite">
          <OfflineNotice onRetry={onRetry} />
        </View>
      )}
    </ResultScreen>
  );
}

/**
 * 003:T151 (decision 4; M4): the hosted page's return link (`CHECKOUT_RETURN_URL`) as a route. Over
 * the screen the page was opened from it goes back there: the checkout moves to `processing` with
 * the order (`openHostedCheckout`), the programme's page stays (`openProgrammeCheckout`). With
 * nothing behind it (the app was closed meanwhile) it opens the subscriptions, where the order's
 * state is the server's. Meanwhile `Processing`'s words and look (approved as drawn).
 */
export function CheckoutReturn() {
  const root = useRootNavigationState();
  const [behind] = useState(() => hasScreenBehind(root));
  useEffect(() => {
    if (behind) router.back();
  }, [behind]);
  if (!behind) return <Redirect href={ENROLLMENTS_ROUTE} />;
  return (
    <OutcomeScreen>
      <View
        accessibilityState={{ busy: true }}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: tokens.space['4'] }}
      >
        <Spinner size="lg" />
        <Waiting summary={undefined} />
      </View>
    </OutcomeScreen>
  );
}

/** The navigation's state as far as `hasScreenBehind` reads it. */
interface StackState {
  readonly index?: number;
  readonly routes: readonly { readonly state?: StackState | undefined }[];
}

/**
 * True when a screen lies under the focused one in any stack on the way to it. Read from the root's
 * state at the first render: a screen pushed into a new nested stack is not yet a navigator's that
 * can go back when its effects run.
 */
function hasScreenBehind(state: StackState | undefined): boolean {
  if (state === undefined) return false;
  const index = state.index ?? 0;
  return index > 0 || hasScreenBehind(state.routes[index]?.state);
}

/** «{package} · {amount}», the package alone where no amount is drawn (006:T075). */
function useWaitingLine(): (read: CheckoutSummary) => string {
  const t = useT();
  const locale = useLocale();
  const packageLine = usePackageLine();
  return (read) => {
    const amount = summaryPrice(read, locale);
    return amount === null
      ? packageLine(read)
      : t('student.checkoutProcessing.summary', { package: packageLine(read), amount });
  };
}

/** The title, then «{package} · {amount}» once the enrollment is read. */
function Waiting({ summary }: { readonly summary: CheckoutSummary | undefined }) {
  const t = useT();
  const lineOf = useWaitingLine();
  return (
    <View accessibilityLiveRegion="polite" style={{ alignItems: 'center', gap: tokens.space['2'] }}>
      <Text variant="title-3" align="center">
        {t('student.checkoutProcessing.title')}
      </Text>
      {summary === undefined ? null : (
        <Text variant="callout" tone="muted" align="center">
          {lineOf(summary)}
        </Text>
      )}
    </View>
  );
}
