// T050 (FR-390; screens.md §6 `EnrollmentsEnded`, `EnrollmentsEndedEmpty`): «اشتراكاتي» on the
// ended tab: the completed, ended and cancelled-after-confirmation enrollments, newest first, a page
// at a time as the list reaches its end, each page asked with the cursor the last one answered;
// each card opens its detail. Drawn only on answers read since the tab opened, the cached ones under
// the offline banner with no connection. 006:T052 (SRS DEC-146; FR-803): an item the server answers
// `bookAgainOpen` carries «احجز مجددًا مع الشيخ», which opens the teacher's page.
import type { StudentEnrollmentItem } from '@ijazah/contracts';
import { useMemo } from 'react';
import { FlatList, View } from 'react-native';

import { AppHeader, useScrollEnd } from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { openPage } from '../../../../lib/navigate';
import { useOnline } from '../../../../lib/online';
import type { Half } from '../../../shared/screen/halves';
import { LoadError, LoadingRows, NotLoaded, OfflineNotice } from '../../../shared/states';
import { useAnsweredSinceMount } from '../../../shared/states/fresh';
import { useNewBookingsOpen } from '../../checkout/new-bookings';
import { ENDED_ENROLLMENTS_QUERY_KEY, useEndedEnrollments } from '../api';
import { EnrollmentCard } from '../components/EnrollmentCard';
import { EnrollmentTabs, openEnrollment } from '../components/EnrollmentTabs';
import { EnrollmentsEndedEmpty } from './EnrollmentsEndedEmpty';

/** 006:T052: the teacher's page (003:T030), where the package of that track is booked again. */
function openTeacher(teacherId: string): void {
  openPage({ pathname: '/(student)/discovery/[teacherId]', params: { teacherId } });
}

export function EnrollmentsEnded({ onTab }: { readonly onTab: (half: Half) => void }) {
  const t = useT();
  const { color } = useTheme();
  const end = useScrollEnd(tokens.space['4']);
  const online = useOnline();
  const zone = useMe().data?.timezone;
  const newBookings = useNewBookingsOpen();
  const ended = useEndedEnrollments();
  const answered = useAnsweredSinceMount(ended, ENDED_ENROLLMENTS_QUERY_KEY);
  const pages = answered || !online ? ended.data?.pages : undefined;
  const items = useMemo(() => pages?.flatMap((page) => page.items), [pages]);
  const retry = () => void ended.refetch();

  function more(): void {
    if (ended.hasNextPage && !ended.isFetchingNextPage && !ended.isFetchNextPageError) {
      void ended.fetchNextPage();
    }
  }

  const header = (
    <View style={{ gap: tokens.space['4'] }}>
      {items === undefined ? null : <OfflineNotice onRetry={retry} />}
      {items !== undefined && ended.isRefetchError && online ? (
        <LoadError error={ended.error} onRetry={retry} />
      ) : null}
      <EnrollmentTabs value="ended" onChange={onTab} />
    </View>
  );
  const empty =
    items === undefined || zone === undefined ? (
      <NotLoaded failed={ended.isError} error={ended.error} onRetry={retry} />
    ) : (
      <EnrollmentsEndedEmpty />
    );
  const footer = ended.isFetchingNextPage ? (
    <LoadingRows rows={1} />
  ) : ended.isFetchNextPageError ? (
    <LoadError error={ended.error} onRetry={() => void ended.fetchNextPage()} />
  ) : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <AppHeader title={t('student.enrollments.title')} />
      <FlatList<StudentEnrollmentItem>
        testID="ended-enrollments"
        data={zone === undefined ? [] : (items ?? [])}
        keyExtractor={(item) => item.enrollmentId}
        renderItem={({ item }) =>
          zone === undefined ? null : (
            <EnrollmentCard
              item={item}
              zone={zone}
              onPress={() => openEnrollment(item)}
              onBookAgain={
                newBookings && item.bookAgainOpen === true
                  ? () => openTeacher(item.teacher.teacherId)
                  : undefined
              }
            />
          )
        }
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        onEndReached={more}
        contentContainerStyle={{
          flexGrow: 1,
          gap: tokens.space['4'],
          paddingTop: tokens.space['2'],
          paddingHorizontal: tokens.layout.gutter,
          paddingBottom: end,
        }}
      />
    </View>
  );
}
