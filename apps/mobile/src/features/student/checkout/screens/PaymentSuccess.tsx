// T046 (FR-380, FR-386, FR-PAYG-17; screens.md §5 `PaymentSuccess`): drawn only when the server
// reports the enrollment confirmed (R-HONEST-1); any other status leaves for its own screen. The
// receipt: the enrollment with its track, the order reference (the one id a student sees, written
// left to right), the amount paid (the snapshot's price). The sessions in
// the student's own zone: the first two, then a line for the last. Where the confirmation came
// late and the first session is not the one the student was shown, it says so with both dates
// (the slot's local dates, FR-368). The board's date-time row and «view enrollment» wait: the
// status carries no confirmation instant, and the enrollment's page is T050's.
// 005:T020 (FR-623): a confirmed booking is where a push first matters, so the push permission is
// asked once the server reports it confirmed (`useAskForPush`, never at sign-in).
// 002:T236 (st47; the owner's round 1, 8 and round 2, 4): on T231's result screen, the lede names
// every weekly time the sessions fall on («كل سبت 10:00 ص وكل ثلاثاء 4:00 م»), the first three
// sessions then the last, and «عرض الاشتراك» opens the enrollment; no receipt rows (the receipt comes
// with «مدفوعاتي» in v1.1).
import type { CheckoutStatusOutput, EnrollmentSession } from '@ijazah/contracts';
import { router } from 'expo-router';
import { View } from 'react-native';

import {
  Banner,
  Button,
  List,
  ListRow,
  ResultScreen,
  Section,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters, weekdayIn } from '../../../../lib/formatters';
import { useAskForPush } from '../../../shared/push';
import { ENROLLMENT_ROUTE } from '../../enrollments/api';
import { OutcomeLoading, useEnrollmentParam, useLeaveFor } from '../components/OutcomeParts';
import { outcomeOf } from '../outcome';
import { useCheckoutStatus } from '../outcome-api';

/** The sessions the board lists by name; a line names the last of the rest. */
const LISTED_SESSIONS = 3;

export function PaymentSuccess() {
  const enrollmentId = useEnrollmentParam();
  const status = useCheckoutStatus(enrollmentId);
  const me = useMe();
  const outcome = status.data === undefined ? undefined : outcomeOf(status.data);
  useLeaveFor(outcome, 'confirmed', enrollmentId);
  useAskForPush(outcome === 'confirmed');

  const zone = me.data?.timezone;
  if (status.data === undefined || outcome !== 'confirmed' || zone === undefined) {
    return (
      <OutcomeLoading
        failed={status.isError || me.isError}
        error={status.error ?? me.error}
        onRetry={() => {
          void status.refetch();
          void me.refetch();
        }}
      />
    );
  }
  return <Receipt status={status.data} zone={zone} enrollmentId={enrollmentId} />;
}

/** The weekly times the sessions fall on, in the order they first come, in `zone`. */
function weeklyTimesOf(
  sessions: readonly EnrollmentSession[],
  zone: string,
  timeOf: (instant: string) => string,
): { readonly day: number; readonly time: string }[] {
  const seen = new Map<string, { readonly day: number; readonly time: string }>();
  for (const { startsAt } of sessions) {
    const time = { day: weekdayIn(startsAt, zone), time: timeOf(startsAt) };
    const key = `${time.day} ${time.time}`;
    if (!seen.has(key)) seen.set(key, time);
  }
  return [...seen.values()];
}

function Receipt({
  status,
  zone,
  enrollmentId,
}: {
  readonly status: CheckoutStatusOutput;
  readonly zone: string;
  readonly enrollmentId: string;
}) {
  const t = useT();
  const format = useFormatters();
  const sessions = status.sessions ?? [];
  const first = sessions[0];
  const times = weeklyTimesOf(sessions, zone, (instant) => format.time(instant, zone)).map(
    ({ day, time }) => t('student.checkoutConfirmed.every', { day, time }),
  );
  return (
    <ResultScreen
      icon="circle-check"
      tone="primary"
      title={t('student.checkoutConfirmed.title')}
      {...(first === undefined
        ? {}
        : {
            lede: t('student.checkoutConfirmed.ledeTimes', {
              times: times.reduce((list, next) =>
                t('student.checkoutConfirmed.everyJoin', { first: list, next }),
              ),
              date: format.date(first.startsAt, zone),
            }),
          })}
      actions={
        <Button
          label={t('student.checkoutConfirmed.viewEnrollment')}
          layout="block"
          onPress={() =>
            router.replace({ pathname: ENROLLMENT_ROUTE, params: { id: enrollmentId } })
          }
        />
      }
    >
      {status.firstSessionMoved === undefined ? null : (
        <Banner icon={{ name: 'calendar' }} tone="info">
          {t('student.checkoutConfirmed.firstSessionMoved', {
            quoted: format.calendarDate(status.firstSessionMoved.quoted),
            actual: format.calendarDate(status.firstSessionMoved.actual),
          })}
        </Banner>
      )}
      {sessions.length === 0 ? null : <Sessions sessions={sessions} zone={zone} />}
    </ResultScreen>
  );
}

function Sessions({
  sessions,
  zone,
}: {
  readonly sessions: readonly EnrollmentSession[];
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  const last = sessions[sessions.length - 1];
  return (
    <Section title={t('student.checkoutConfirmed.sessions')}>
      <List>
        {sessions.slice(0, LISTED_SESSIONS).map((session) => (
          <ListRow
            key={session.sequenceNumber}
            label={t('student.checkoutConfirmed.sessionN', { n: session.sequenceNumber })}
            value={t('student.checkoutConfirmed.sessionDate', {
              date: format.date(session.startsAt, zone),
              time: format.time(session.startsAt, zone),
            })}
          />
        ))}
      </List>
      {last === undefined || sessions.length <= LISTED_SESSIONS ? null : (
        <View style={{ paddingHorizontal: tokens.space['1'] }}>
          <Text variant="caption" tone="muted">
            {t('student.checkoutConfirmed.untilSession', {
              n: last.sequenceNumber,
              date: format.date(last.startsAt, zone),
            })}
          </Text>
        </View>
      )}
    </Section>
  );
}
