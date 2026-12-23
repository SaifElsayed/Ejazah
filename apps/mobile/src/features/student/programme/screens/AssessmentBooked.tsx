// 002:T237 (diff B #28; frame «تم حجز حلقة التقييم», app.js `sasok`): the result once the assessment is
// booked: the green tick, the title, that the teacher sends the offer after the session and the weekly
// times stay held (the existing line; the frame's «خلال 24 ساعة» is `programme_offer_hours`, a setting,
// never written in an app text), then the teacher, «حلقة التقييم» and «موعدك الأسبوعي», and
// «اشتراكاتي» / «الرئيسية». Read from the enrollment the booking answered (`enrollments.get`) and its
// weekly times (`programme.timeRequests.get`); the assessment is its next session.
// 002:T266 (PR #185 r1 M11, m20): the assessment says its day; the held times are the teacher's clock,
// its city named under them while the student's differs.
import type { EnrollmentsGetOutput } from '@ijazah/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { Button, List, ListRow, ResultScreen } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters, weekdayIn } from '../../../../lib/formatters';
import { usePartyName } from '../../../../lib/party';
import { ZoneNote } from '../../../shared/room/components/ZoneLines';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded } from '../../../shared/states';
import { ENROLLMENTS_ROUTE } from '../../checkout/outcome';
import { useEnrollment } from '../../enrollments/api';
import { useTimeRequest } from '../../enrollments/time-requests';

/** The student's home tab. */
const HOME_ROUTE = '/(student)/(tabs)';

export function AssessmentBooked() {
  const t = useT();
  const params = useLocalSearchParams<{ id?: string }>();
  const enrollmentId = typeof params.id === 'string' ? params.id : '';
  const me = useMe();
  const zone = me.data?.timezone;
  const gender = me.data?.gender ?? 'male';
  const enrollment = useEnrollment(enrollmentId, false);
  if (enrollment.data === undefined || zone === undefined) {
    return (
      <StackScreen header={null}>
        <NotLoaded
          failed={enrollment.isError || me.isError || enrollmentId === ''}
          error={enrollment.error ?? me.error}
          onRetry={() => void enrollment.refetch()}
        />
      </StackScreen>
    );
  }
  return (
    <ResultScreen
      icon="circle-check"
      tone="primary"
      title={t('programme.student.booked.title')}
      lede={t('programme.student.awaiting.after', { gender })}
      actions={
        <>
          <Button
            label={t('student.enrollments.title')}
            layout="block"
            onPress={() => router.replace(ENROLLMENTS_ROUTE)}
          />
          <Button
            label={t('common.action.home')}
            variant="ghost"
            layout="block"
            onPress={() => router.replace(HOME_ROUTE)}
          />
        </>
      }
    >
      <BookedRows enrollment={enrollment.data} zone={zone} gender={gender} />
    </ResultScreen>
  );
}

function BookedRows({
  enrollment,
  zone,
  gender,
}: {
  readonly enrollment: EnrollmentsGetOutput;
  readonly zone: string;
  readonly gender: 'female' | 'male';
}) {
  const t = useT();
  const format = useFormatters();
  const partyName = usePartyName();
  const locale = useLocale();
  const times = useTimeRequest(
    enrollment.enrollmentId,
    enrollment.programme !== undefined,
  ).data?.times?.filter(({ heldUntil }) => heldUntil === null);
  const { next } = enrollment;
  const held = times !== undefined && times.length > 0;
  const weekly = held
    ? times
        .map((time) =>
          t('common.format.weekdayTime', {
            weekday: format.weekday(time.dayOfWeek),
            time: format.wallClock(time.startTimeLocal),
          }),
        )
        .join(locale === 'ar' ? '، ' : ', ')
    : next === undefined
      ? undefined
      : t('common.format.weekdayTime', {
          weekday: format.weekday(weekdayIn(next.startsAt, zone)),
          time: format.time(next.startsAt, zone),
        });
  return (
    <View style={{ gap: tokens.space['2'] }}>
      <List>
        <ListRow
          label={t('common.party.teacherTitle', { gender })}
          value={partyName(enrollment.teacher, 'teacher')}
        />
        {next === undefined ? null : (
          <ListRow
            label={t('programme.student.freeConfirm.assessment')}
            value={t('common.format.dateTime', {
              date: format.weekdayDate(next.startsAt, zone),
              time: format.time(next.startsAt, zone),
            })}
          />
        )}
        {weekly === undefined ? null : (
          <ListRow label={t('programme.student.freeConfirm.weekly')} value={weekly} />
        )}
      </List>
      {held ? <ZoneNote clock={next ?? enrollment.last} viewerZone={zone} /> : null}
    </View>
  );
}
