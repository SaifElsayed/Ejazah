// T050, 003:T137 (SRS DEC-134; FR-390, FR-415, FR-416 as amended and new; the notes items 15–18, 47,
// 53, 54): the student's home, one read (`enrollments.home`). From the top: the greeting and the date
// (`HomeGreeting`); «مطلوب منك» (`RequiredSection`), hidden when nothing waits; the hero, the one
// nearest session (`HomeHero`); «مواعيدك القادمة», the next 3 (`HomeUpcoming`). The old subscription
// cards are gone from here: an offer awaiting payment is «مطلوب منك»'s row, and a checkout being
// confirmed is the subscriptions tab's (FR-383, FR-384). With no enrollment the home is
// `StudentHomeEmpty`, handed «معلمون متاحون هذا الأسبوع» from `discovery.available`. Drawn only on
// an answer read since the home opened (the owner's decision of 2026-11-04); with no connection the
// cached home under the offline banner, with the time it was read when that was today (`MainOffline`). The bell is on the greeting's line (005:T029). The notice the route hands it (the identity request's
// card, 002:T074) is drawn first. 004:T106: «مطلوب منك» also draws the teacher's claim waiting on the
// student (`assessmentClaimWaiting`).
// 002:T227 (decision 23; m4): the home registers the phone's push when it is already allowed, and asks
// nothing (`useRegisterIfAllowed`).
// 005:T048 (decisions 11, 29; M11): «مطلوب منك» draws the certificate's name waiting on the student
// (`certificateNameWanted`), its teacher named by the student's gender.
import type { ReactNode } from 'react';
import { useCallback } from 'react';
import { View } from 'react-native';

import { Text } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { useOnline } from '../../../../lib/online';
import { NotificationBell } from '../../../shared/notifications';
import { useRegisterIfAllowed } from '../../../shared/push';
import { TabScreen } from '../../../shared/screen';
import { NotLoaded, OfflineBanner } from '../../../shared/states';
import { failedSinceMount, useAnsweredSinceMount } from '../../../shared/states/fresh';
import { STUDENT_HOME_QUERY_KEY, useAvailableTeachers, useStudentHome } from '../api';
import { HomeGreeting } from '../components/HomeGreeting';
import { HomeHero } from '../components/HomeHero';
import { HomeUpcoming } from '../components/HomeUpcoming';
import { RequiredSection } from '../components/RequiredSection';
import { STUDENT_NOTIFICATIONS_ROUTE } from '../notifications';
import { StudentHomeEmpty } from './StudentHomeEmpty';

export function Main({ notice }: { readonly notice?: ReactNode }) {
  const online = useOnline();
  const me = useMe();
  const read = useStudentHome();
  useRegisterIfAllowed();
  const answered = useAnsweredSinceMount(read, STUDENT_HOME_QUERY_KEY);
  const home = answered || !online ? read.data : undefined;
  // 003:T137 (FR-416): the first-time home's teachers, read only when the home has no enrollment.
  const available = useAvailableTeachers(home?.enrolled === false);
  const account = me.data;
  const { refetch } = read;
  const readAgain = useCallback(() => void refetch(), [refetch]);

  if (home === undefined || account === undefined) {
    return (
      <TabScreen header={null}>
        {notice}
        <NotLoaded
          failed={failedSinceMount(read, answered) || me.isError}
          error={read.error ?? me.error}
          onRetry={() => {
            readAgain();
            if (me.isError) void me.refetch();
          }}
        />
      </TabScreen>
    );
  }
  const zone = account.timezone;
  const bell = <NotificationBell route={STUDENT_NOTIFICATIONS_ROUTE} />;
  if (!home.enrolled) {
    return (
      <StudentHomeEmpty
        student={{ name: account.displayName, gender: account.gender, zone }}
        bell={bell}
        {...(available.data === undefined ? {} : { available: available.data.teachers })}
        {...(notice === undefined ? {} : { notice })}
      />
    );
  }
  return (
    <TabScreen header={null}>
      {online ? null : <OfflineBanner onRetry={readAgain} />}
      {notice}
      <HomeGreeting name={account.displayName} zone={zone} bell={bell} />
      <RequiredSection
        rows={home.required}
        claim={home.assessmentClaimWaiting}
        name={home.certificateNameWanted}
        gender={account.gender}
        zone={zone}
      />
      {home.hero === undefined ? null : (
        <HomeHero hero={home.hero} zone={zone} onEnded={readAgain} />
      )}
      <HomeUpcoming sessions={home.upcoming} zone={zone} />
      {online ? null : <LastUpdated updatedAt={read.dataUpdatedAt} zone={zone} />}
    </TabScreen>
  );
}

/** `MainOffline`'s «آخر تحديث اليوم {time}», when the home was last read today in `zone`. */
function LastUpdated({ updatedAt, zone }: { readonly updatedAt: number; readonly zone: string }) {
  const t = useT();
  const format = useFormatters();
  if (updatedAt === 0) return null;
  const read = new Date(updatedAt).toISOString();
  const today = format.fullDate(read, zone) === format.fullDate(new Date().toISOString(), zone);
  if (!today) return null;
  return (
    <View style={{ alignItems: 'center' }}>
      <Text variant="caption" tone="muted">
        {t('student.home.lastUpdated', { time: format.time(read, zone) })}
      </Text>
    </View>
  );
}
