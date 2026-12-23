// 002:T237 (diff B #27; frame «حجز حلقة التقييم مجانًا», app.js `sfree`): the confirm page before the
// free assessment is booked. The booking sheet holds the chosen times and opens this page with the
// package's track; the page reads the student's open hold (`checkout.current`) and draws the teacher,
// «حلقة التقييم» (the hold's first session, the assessment, by its day), «مدة الحلقة», «موعدك الأسبوعي»
// (every weekly time held, as the paid checkout lists them: 002:T266), «رسوم التقييم» struck through
// beside «مجانًا», and the line under them.
// Nothing is sent until «تأكيد الحجز»: then the hold is booked free (`booking.assessment.bookFree`,
// keyed once for this page, so a retry after a lost answer is one booking) and «تم حجز حلقة التقييم»
// replaces the page. A refusal is said in place, in the sheet's words, the hold kept.
import type { PackageTrack } from '@ijazah/contracts';
import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import {
  Banner,
  Button,
  Card,
  List,
  ListRow,
  NavHeader,
  Note,
  PersonHead,
  StickyFooter,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { errorCodeOf, errorDetailsOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { formatMoney, useFormatters, weekdayIn } from '../../../../lib/formatters';
import { useTeacherTitle } from '../../../../lib/party';
import { initialOf } from '../../../shared/account';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded } from '../../../shared/states';
import { failedSinceMount, useAnsweredSinceMount } from '../../../shared/states/fresh';
import { useBookFree } from '../../booking';
import { CHECKOUT_CURRENT_QUERY_KEY, quotedOf, useCheckoutCurrent } from '../../checkout/api';
import { useTurnedOffWhileBooking } from '../../checkout/new-bookings';
import { useDateTimeLine, useWeeklyTimesLine } from '../../checkout/weekly-times';

/** «تم حجز حلقة التقييم», with the enrollment's id. */
export const ASSESSMENT_BOOKED_ROUTE = '/(student)/programme/assessment-booked';

const TRACK_WORD: Readonly<Record<PackageTrack, MessageKey>> = {
  recitation: 'common.track.recitation',
  ijazah_track: 'common.track.ijazahTrack',
};

/** The free booking's refusals, in the sheet's words (FR-738 to FR-742). */
const FREE_REFUSAL: Readonly<Record<string, MessageKey>> = {
  free_off: 'student.freeAssessment.refused.freeOff',
  free_used_up: 'student.freeAssessment.refused.usedUp',
  free_period_ended: 'student.freeAssessment.refused.periodEnded',
  free_cap_today: 'student.freeAssessment.capToday',
  assessment_fee_unset: 'student.freeAssessment.refused.feeUnset',
};

function refusalOf(caught: unknown, dateOf: (date: string) => string): ErrorMessage {
  const details = errorDetailsOf(caught);
  const cause = details.find(({ path }) => path === 'cause')?.code;
  if (errorCodeOf(caught) === 'CONFLICT' && cause !== undefined) {
    const nextDay = details.find(({ path }) => path === 'nextDay')?.code;
    if (cause === 'free_wait_days' && nextDay !== undefined) {
      return { key: 'student.freeAssessment.nextDay', values: { date: dateOf(nextDay) } };
    }
    const key = FREE_REFUSAL[cause];
    if (key !== undefined) return { key };
  }
  return genericErrorKey(caught, 'common.state.actionError');
}

function useTrackParam(): PackageTrack {
  const params = useLocalSearchParams<{ track?: string }>();
  return params.track === 'ijazah_track' ? 'ijazah_track' : 'recitation';
}

export function FreeAssessmentConfirm() {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const track = useTrackParam();
  const me = useMe();
  const zone = me.data?.timezone;
  const gender = me.data?.gender ?? 'male';
  const titled = useTeacherTitle();
  const timesLine = useWeeklyTimesLine();
  const dateTimeLine = useDateTimeLine();
  const current = useCheckoutCurrent();
  const bookFree = useBookFree(track);
  const turnedOffBy = useTurnedOffWhileBooking();
  const key = useRef(Crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const header = (
    <NavHeader
      title={t('programme.student.freeConfirm.title')}
      back={{ kind: 'back', onPress: () => router.back() }}
    />
  );
  // L10-3 (deep review 3): only an answer read since this page opened, as `Checkout`: the cache may
  // hold the time chosen before.
  const answered = useAnsweredSinceMount(current, CHECKOUT_CURRENT_QUERY_KEY);
  const fresh = answered ? current.data : undefined;
  const hold = fresh?.hold;
  if (hold === undefined || zone === undefined) {
    return (
      <StackScreen header={header}>
        <NotLoaded
          failed={failedSinceMount(current, answered) || me.isError || fresh !== undefined}
          error={current.error ?? me.error}
          onRetry={() => void current.refetch()}
        />
      </StackScreen>
    );
  }
  const { summary, firstSession } = hold;

  async function confirm(): Promise<void> {
    if (hold === undefined) return;
    setBusy(true);
    setFailure(null);
    try {
      const { enrollmentId } = await bookFree.book({
        holdId: hold.holdId,
        quoted: quotedOf(hold.summary),
        idempotencyKey: key.current,
      });
      router.replace({ pathname: ASSESSMENT_BOOKED_ROUTE, params: { id: enrollmentId } });
    } catch (caught: unknown) {
      setFailure(turnedOffBy(caught) ?? refusalOf(caught, format.calendarDate));
    } finally {
      setBusy(false);
    }
  }

  return (
    <StackScreen
      header={header}
      footer={
        <StickyFooter>
          <Button
            label={t('programme.student.freeConfirm.confirm')}
            layout="block"
            loading={busy}
            onPress={() => void confirm()}
          />
        </StickyFooter>
      }
    >
      <Card variant="surface">
        <PersonHead
          initials={initialOf(summary.teacher.displayName)}
          name={titled(summary.teacher.displayName)}
          line={t(TRACK_WORD[summary.track])}
        />
      </Card>
      <List>
        <ListRow
          label={t('programme.student.freeConfirm.assessment')}
          value={dateTimeLine(firstSession.startsAt, zone)}
        />
        <ListRow
          label={t('programme.student.offer.duration')}
          value={t('common.format.duration', { minutes: summary.sessionDurationMinutes })}
        />
        <ListRow
          label={t('programme.student.freeConfirm.weekly')}
          value={
            hold.weeklyTimes === undefined
              ? t('common.format.weekdayTime', {
                  weekday: format.weekday(weekdayIn(firstSession.startsAt, zone)),
                  time: format.time(firstSession.startsAt, zone),
                })
              : timesLine(hold.weeklyTimes, zone)
          }
        />
        <ListRow
          label={t('programme.student.freeConfirm.fee')}
          value={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space['2'] }}>
              {summary.price === undefined ? null : (
                <Text variant="callout" tone="muted" strike>
                  {formatMoney(summary.price, locale)}
                </Text>
              )}
              <Text variant="callout" weight="bold" tone="success">
                {t('programme.student.profile.free')}
              </Text>
            </View>
          }
        />
      </List>
      <Note>{t('programme.student.freeConfirm.note', { gender })}</Note>
      {failure === null ? null : (
        <Banner icon={{ name: 'triangle-alert' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </StackScreen>
  );
}
