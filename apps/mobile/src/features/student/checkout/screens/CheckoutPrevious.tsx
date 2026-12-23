// T045 (FR-BOOK-12 (c), FR-382; screens.md §5 `CheckoutPrevious`): a new checkout was refused
// because an earlier payment is still payable. The message, the earlier order as `checkout.current`
// gives it (the teacher, the package with its track, the amount) and the time left on its order,
// counted by `secondsUntil`; «أكمل الدفع السابق» reopens that order's hosted page
// (`checkout.continue`) and then goes to `processing`, «سأنتظر» back to the teacher. The board's
// lede names the earlier and the new slot, which no answer carries, so it is not drawn.
//
// FR-BOOK-12 (b): an earlier payment that can no longer be continued (paid, or being processed)
// goes to its `processing`. With no earlier checkout left (it ended meanwhile) the screen goes back,
// where the new checkout can be started again. At zero the order has expired: `CheckoutExpired`.
//
// 006:T019 (Q-A2 (a), the owner, 2026-11-25; T009): the programme's own payable order
// (`checkout.current.programmeOrder`, `programme.pay`'s or `programme.renew`'s, which has no
// hold) is shown with the time left on it and continued the same way; its hosted page returns here
// and the screen goes back to the programme's page (`openProgrammeCheckout`, Q-A1 (a)), never to
// `processing`, which would report the programme's enrollment paid on its assessment. One that can
// no longer be continued goes back too; at zero the order is read again.
// 002:T236 (st52; the owner's round 2, 1): on T231's result screen, the orange round `clock`, the lede
// naming the earlier order's weekly times (`hold.weeklyTimes`) and the new time the booking sheet
// passes as `wanted` (drawn only with both), the earlier order as one row («الطلب السابق», the titled
// teacher and the package, its amount) and the time left; no bar title.
import type { CheckoutCurrentHold, CheckoutCurrentOutput } from '@ijazah/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import {
  Banner,
  BarHeader,
  Button,
  List,
  ListRow,
  ResultScreen,
  Skeleton,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { errorCodeOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { useTeacherTitle } from '../../../../lib/party';
import { usePackageName } from '../../../shared/packages';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { failedSinceMount, useAnsweredSinceMount } from '../../../shared/states/fresh';
import { CHECKOUT_CURRENT_QUERY_KEY, useCheckoutCurrent, useContinue } from '../api';
import { usePackageLine } from '../components/OutcomeParts';
import { useSecondsLeft } from '../../../../lib/seconds-left';
import { CHECKOUT_PROCESSING_ROUTE, openHostedCheckout, openProgrammeCheckout } from '../hosted';
import { summaryPrice } from '../price';
import { useWeeklyTimesLine } from '../weekly-times';
import { CheckoutExpired } from './CheckoutExpired';

/** The earlier order's enrollment and its expiry, when it can still be continued. */
interface Payable {
  readonly hold: CheckoutCurrentHold;
  readonly enrollmentId: string;
  readonly expiresAt: string;
}

/** The programme's own payable order (006:T019, Q-A2 (a)): its enrollment and its expiry. */
interface ProgrammePayable {
  readonly enrollmentId: string;
  readonly expiresAt: string;
}

type Next =
  | { readonly kind: 'loading' }
  | { readonly kind: 'gone' }
  | { readonly kind: 'processing'; readonly enrollmentId: string }
  | ({ readonly kind: 'payable' } & Payable)
  | ({ readonly kind: 'programme' } & ProgrammePayable);

function nextOf(current: CheckoutCurrentOutput | undefined): Next {
  if (current === undefined) return { kind: 'loading' };
  const { hold, programmeOrder } = current;
  if (hold?.enrollmentId === undefined) {
    if (programmeOrder?.canContinue !== true) return { kind: 'gone' };
    const { enrollmentId, expiresAt } = programmeOrder;
    return { kind: 'programme', enrollmentId, expiresAt };
  }
  const { enrollmentId, lastOrder } = hold;
  if (lastOrder?.canContinue !== true) return { kind: 'processing', enrollmentId };
  return { kind: 'payable', hold, enrollmentId, expiresAt: lastOrder.expiresAt };
}

export function CheckoutPrevious() {
  const current = useCheckoutCurrent();
  const { refetch } = current;
  // Stable, so the programme order's read at zero runs once (006:T019).
  const retry = useCallback(() => void refetch(), [refetch]);
  // Only an answer read since this screen mounted decides where it goes: the cache may hold an
  // earlier checkout's answer (PR #121's review, round 1, the note under T045), and stays when the
  // read made on opening fails (T086).
  const answered = useAnsweredSinceMount(current, CHECKOUT_CURRENT_QUERY_KEY);
  const fresh = answered ? current.data : undefined;
  const next = nextOf(fresh);
  const leaving = next.kind === 'gone' || next.kind === 'processing';
  const processingId = next.kind === 'processing' ? next.enrollmentId : undefined;
  useEffect(() => {
    if (processingId !== undefined) {
      router.replace({
        pathname: CHECKOUT_PROCESSING_ROUTE,
        params: { enrollmentId: processingId },
      });
    }
  }, [processingId]);
  useEffect(() => {
    if (next.kind === 'gone') router.back();
  }, [next.kind]);
  if (next.kind === 'programme') {
    return (
      <ProgrammeOrder
        key={`${next.enrollmentId}:${next.expiresAt}`}
        payable={next}
        onRefresh={retry}
      />
    );
  }
  if (next.kind !== 'payable') {
    return (
      <StackScreen header={<PreviousHeader />}>
        {leaving ? null : (
          <NotLoaded
            failed={failedSinceMount(current, answered)}
            error={current.error}
            onRetry={retry}
            loading={<Skeleton shape="block" />}
          />
        )}
      </StackScreen>
    );
  }
  return (
    <PreviousOrder
      key={`${next.enrollmentId}:${next.expiresAt}`}
      payable={next}
      onRefresh={retry}
    />
  );
}

function PreviousHeader() {
  const t = useT();
  return (
    <BarHeader
      title={t('student.checkout.title')}
      back={{ kind: 'back', onPress: () => router.back() }}
    />
  );
}

function PreviousOrder({
  payable,
  onRefresh,
}: {
  readonly payable: Payable;
  readonly onRefresh: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const seconds = useSecondsLeft(payable.expiresAt);
  const resume = useContinue();
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const { summary } = payable.hold;
  const wanted = useLocalSearchParams<{ wanted?: string }>().wanted;
  const zone = useMe().data?.timezone;
  const timesLine = useWeeklyTimesLine();
  const titled = useTeacherTitle();
  const nameOf = usePackageName();
  const packageLine = usePackageLine();
  const amount = summaryPrice(summary, locale);
  const times = payable.hold.weeklyTimes;
  const lede =
    typeof wanted === 'string' && wanted !== '' && times !== undefined && zone !== undefined
      ? t('student.checkoutPrevious.lede', {
          previousSlot: timesLine(times, zone),
          newSlot: wanted,
        })
      : undefined;
  const order = t('common.package.withTeacher', {
    teacher: titled(summary.teacher.displayName),
    package:
      payable.hold.assessment === undefined
        ? packageLine(summary)
        : t('student.checkout.assessmentPackage', { package: nameOf(summary) }),
  });
  if (seconds === 0) return <CheckoutExpired summary={summary} />;

  const onContinue = () => {
    setFailure(null);
    resume.mutate(payable.enrollmentId, {
      onSuccess: (handover) =>
        openHostedCheckout(handover, payable.enrollmentId).catch((caught: unknown) =>
          setFailure(genericErrorKey(caught, 'common.state.actionError')),
        ),
      onError: (error) => {
        if (errorCodeOf(error) === 'ORDER_NOT_PAYABLE') onRefresh();
        else setFailure(genericErrorKey(error, 'common.state.actionError'));
      },
    });
  };

  return (
    <ResultScreen
      icon="clock"
      tone="warning"
      title={t('student.checkoutPrevious.title')}
      {...(lede === undefined ? {} : { lede })}
      actions={
        <>
          <Button
            label={t('student.checkoutPrevious.continuePrevious')}
            layout="block"
            loading={resume.isPending}
            onPress={onContinue}
          />
          <Button
            label={t('student.checkoutPrevious.wait')}
            variant="ghost"
            layout="block"
            onPress={() => router.back()}
          />
        </>
      }
    >
      <OfflineNotice onRetry={onRefresh} />
      {failure !== null ? (
        <Banner icon={{ name: 'triangle-alert' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      ) : null}
      <View accessibilityLabel={t('student.checkoutPrevious.a11y.previousOrder')}>
        <List>
          <ListRow
            label={
              <View style={{ flexShrink: 1, gap: tokens.space['1'] }}>
                <Text weight="medium">{t('student.checkoutPrevious.previousOrder')}</Text>
                <Text variant="caption" tone="muted">
                  {order}
                </Text>
              </View>
            }
            {...(amount === null ? {} : { value: amount })}
          />
          <ListRow
            label={t('student.checkoutPrevious.payWithin')}
            value={
              <Text variant="body" weight="bold" tone="warning" ltr>
                {format.countdown(seconds)}
              </Text>
            }
          />
        </List>
      </View>
    </ResultScreen>
  );
}

/**
 * 006:T019 (Q-A2 (a)): the programme's own payable order. It has no hold, so no package summary:
 * the time left on it, continued through `checkout.continue`; once its hosted page closes the
 * student goes back to the programme's page (Q-A1 (a)). At zero the order is read again.
 */
function ProgrammeOrder({
  payable,
  onRefresh,
}: {
  readonly payable: ProgrammePayable;
  readonly onRefresh: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const seconds = useSecondsLeft(payable.expiresAt);
  const resume = useContinue();
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const expired = seconds === 0;
  useEffect(() => {
    if (expired) onRefresh();
  }, [expired, onRefresh]);

  const onContinue = () => {
    setFailure(null);
    resume.mutate(payable.enrollmentId, {
      onSuccess: (handover) =>
        openProgrammeCheckout(handover).then(
          () => router.back(),
          (caught: unknown) => setFailure(genericErrorKey(caught, 'common.state.actionError')),
        ),
      onError: (error) => {
        if (errorCodeOf(error) === 'ORDER_NOT_PAYABLE') onRefresh();
        else setFailure(genericErrorKey(error, 'common.state.actionError'));
      },
    });
  };

  return (
    <ResultScreen
      icon="clock"
      tone="warning"
      title={t('student.checkoutPrevious.title')}
      actions={
        <>
          <Button
            label={t('student.checkoutPrevious.continuePrevious')}
            layout="block"
            loading={resume.isPending}
            disabled={expired}
            onPress={onContinue}
          />
          <Button
            label={t('student.checkoutPrevious.wait')}
            variant="ghost"
            layout="block"
            onPress={() => router.back()}
          />
        </>
      }
    >
      <OfflineNotice onRetry={onRefresh} />
      {failure !== null ? (
        <Banner icon={{ name: 'triangle-alert' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      ) : null}
      <List>
        <ListRow
          label={t('student.checkoutPrevious.payWithin')}
          value={
            <Text variant="body" weight="bold" tone="warning" ltr>
              {format.countdown(seconds)}
            </Text>
          }
        />
      </List>
    </ResultScreen>
  );
}
