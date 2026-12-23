// T050, 003:T137 (SRS DEC-134; FR-390, FR-415, FR-416 as amended and new; the notes items 15–18, 47,
// 53, 54): the student's home, one read (`enrollments.home`). From the top: the greeting and the date
// (`HomeGreeting`); «مطلوب منك» (`RequiredSection`), hidden when nothing waits; the hero, the one
// nearest session (`HomeHero`); «مواعيدك القادمة», the next 3 (`HomeUpcoming`). The old subscription
// cards are gone from here: an offer awaiting payment is «مطلوب منك»'s row, and a checkout being
// confirmed is the subscriptions tab's (FR-383, FR-384). With no enrollment the home is
// `StudentHomeEmpty`, handed «معلمون متاحون هذا الأسبوع» from `discovery.available`. Drawn only on
// an answer read since the home opened (the owner's decision of 2026-11-04); with no connection the
// cached home (`MainOffline`, its line 002:T233's below). The bell is on the greeting's line (005:T029).
// The notice the route hands it (the identity request's card, 002:T074) is drawn first. 004:T106:
// «مطلوب منك» also draws the teacher's claim waiting on the student (`assessmentClaimWaiting`).
// 002:T227 (decision 23; m4): the home registers the phone's push when it is already allowed, and asks
// nothing (`useRegisterIfAllowed`).
// 005:T048 (decisions 11, 29; M11): «مطلوب منك» draws the certificate's name waiting on the student
// (`certificateNameWanted`), its teacher named by the student's gender.
// 002:T233 (diff A G9, G10; frames st29, st30): with no connection, the quiet line under the greeting
// («لا يوجد اتصال بالإنترنت. تظهر آخر بيانات محفوظة.») in place of the banner, its retry and «آخر
// تحديث»; the programme waiting on the teacher's offer (`awaitingOffer`) as its card after «مطلوب
// منك», and «مواعيدك القادمة» with its empty state while it waits with nothing ahead.
import type { ReactNode } from 'react';
import { useCallback } from 'react';
import { View } from 'react-native';

import { Banner } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useOnline } from '../../../../lib/online';
import { NotificationBell } from '../../../shared/notifications';
import { useRegisterIfAllowed } from '../../../shared/push';
import { TabScreen } from '../../../shared/screen';
import { NotLoaded } from '../../../shared/states';
import { failedSinceMount, useAnsweredSinceMount } from '../../../shared/states/fresh';
import { STUDENT_HOME_QUERY_KEY, useAvailableTeachers, useStudentHome } from '../api';
import { AwaitingOffer } from '../components/AwaitingOffer';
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
      <TabScreen pull header={null}>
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
    <TabScreen pull header={null}>
      {notice}
      <HomeGreeting name={account.displayName} zone={zone} bell={bell} />
      {online ? null : <HomeOffline />}
      <RequiredSection
        rows={home.required}
        claim={home.assessmentClaimWaiting}
        name={home.certificateNameWanted}
        gender={account.gender}
        zone={zone}
      />
      {home.awaitingOffer === undefined ? null : (
        <AwaitingOffer awaiting={home.awaitingOffer} gender={account.gender} zone={zone} />
      )}
      {home.hero === undefined ? null : (
        <HomeHero hero={home.hero} zone={zone} onEnded={readAgain} />
      )}
      <HomeUpcoming
        sessions={home.upcoming}
        zone={zone}
        emptyShown={home.awaitingOffer !== undefined && home.hero === undefined}
      />
    </TabScreen>
  );
}

/** 002:T233 (st29, `.offl`): the cached home's quiet line, announced as a status. */
function HomeOffline() {
  const t = useT();
  return (
    <View accessibilityLiveRegion="polite" accessibilityRole="text">
      <Banner icon={{ name: 'wifi-off' }}>{t('student.home.offline')}</Banner>
    </View>
  );
}
