// T029 (FR-332 to FR-335): the discovery tab (screens.md §4). It reads `discovery.browse` for what the
// student chose and draws its state: not read yet, the shared states (002:T138) under the search;
// no teacher at all, `DiscoveryNoTeachers`; else the search row with its filter trigger, the subject
// tabs with their counts (hidden while searching, `DiscoverySearch`), the applied filters' chips
// (`DiscoveryFiltered`), and the cards, or the empty state of a search (`DiscoverySearchEmpty`) or of
// the section and its filters (`DiscoveryEmpty`). The cards page as the list reaches its end, each
// page asked with the cursor the last answered (R-204). The filters open in `DiscoveryFilter`.
// 003:T135 (SRS DEC-131): the tabs are the tracks («الكل», «مسار الإجازة», «مسار الحفظ», the
// predicate's counts), the first the one a link names (`params: { track }`, lane D's home); the
// search is by the name only, its placeholder naming «الشيخ» or «المعلمة» by the student's gender;
// the filter holds the list's riwaya only.
import type { DiscoveryCard, PackageTrack } from '@ijazah/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';

import { AppHeader, CategoryTabs, SearchRow, useScrollEnd } from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useLinkedParam } from '../../../../lib/linked-param';
import { openPage } from '../../../../lib/navigate';
import { usePullDown } from '../../../shared/screen';
import { LoadError, NotLoaded, OfflineNotice } from '../../../shared/states';
import { useDiscoveryBrowse } from '../api';
import { DiscoveryFilter } from '../components/DiscoveryFilter';
import { DiscoveryFiltered } from '../components/DiscoveryFiltered';
import { LoadingCards } from '../components/LoadingCards';
import { TeacherCard } from '../components/TeacherCard';
import { useSettledSearch } from '../search';
import {
  browseQueryOf,
  type DiscoveryFilters,
  discoveryView,
  filterCount,
  NO_FILTERS,
  trackOfParam,
} from '../state';
import { TAB_LABEL } from '../tracks';
import { DiscoveryEmpty } from './DiscoveryEmpty';
import { DiscoveryNoTeachers } from './DiscoveryNoTeachers';
import { DiscoverySearchEmpty } from './DiscoverySearchEmpty';

/** «الكل», which has no track. */
const ALL = 'all';

/** The teacher's page (T030). */
function openTeacher(teacherId: string): void {
  openPage({ pathname: '/(student)/discovery/[teacherId]', params: { teacherId } });
}

export function Discovery() {
  const t = useT();
  const { color } = useTheme();
  const pull = usePullDown();
  const end = useScrollEnd(tokens.space['4']);
  const me = useMe();
  const linked = useLocalSearchParams<{ track?: string }>().track;
  const [track, setTrack] = useState<PackageTrack | null>(() => trackOfParam(linked));
  // 002:T266 (M9): and each link after the first, this tab staying mounted.
  useLinkedParam(
    'track',
    useCallback((value) => setTrack(trackOfParam(value)), []),
  );
  const [typed, setTyped] = useState('');
  const [filters, setFilters] = useState<DiscoveryFilters>(NO_FILTERS);
  const [filtering, setFiltering] = useState(false);
  const search = useSettledSearch(typed);
  const applied = filters;
  const browse = useDiscoveryBrowse(browseQueryOf({ track, search, filters }));
  const pages = browse.data?.pages;
  const tabs = pages?.[0]?.trackTabs;
  const cards = useMemo(() => pages?.flatMap((page) => page.cards) ?? [], [pages]);
  const searching = search !== '';
  const view = discoveryView({
    loaded: browse.data !== undefined,
    allCount: tabs?.find((tab) => tab.track === null)?.count,
    cardCount: cards.length,
    searching,
  });
  const retry = () => void browse.refetch();

  if (view === 'noTeachers') return <DiscoveryNoTeachers onRefresh={retry} />;

  function chooseTab(value: string): void {
    setTrack(trackOfParam(value));
  }

  function more(): void {
    if (browse.hasNextPage && !browse.isFetchingNextPage && !browse.isFetchNextPageError) {
      void browse.fetchNextPage();
    }
  }

  const header = (
    <View style={{ gap: tokens.space['4'] }}>
      {browse.data === undefined ? null : <OfflineNotice onRetry={retry} />}
      <SearchRow
        value={typed}
        onChangeText={setTyped}
        placeholder={t('student.discovery.searchPlaceholder', {
          gender: me.data?.gender ?? 'male',
        })}
        filters={{ count: filterCount(applied), onPress: () => setFiltering(true) }}
      />
      {searching || tabs === undefined ? null : (
        <CategoryTabs
          tabs={tabs.map((tab) =>
            tab.track === null
              ? { value: ALL, label: t('student.discovery.all'), count: tab.count }
              : { value: tab.track, label: t(TAB_LABEL[tab.track]), count: tab.count },
          )}
          value={track ?? ALL}
          onChange={chooseTab}
          accessibilityLabel={t('student.discovery.filter.a11y.section')}
        />
      )}
      <DiscoveryFiltered filters={applied} onChange={setFilters} />
    </View>
  );

  const empty =
    view === 'loading' ? (
      <NotLoaded
        failed={browse.isError}
        error={browse.error}
        onRetry={retry}
        loading={<LoadingCards />}
      />
    ) : view === 'searchEmpty' ? (
      <DiscoverySearchEmpty query={search} onClear={() => setTyped('')} />
    ) : (
      <DiscoveryEmpty
        {...(filterCount(applied) === 0 ? {} : { onClearFilters: () => setFilters(NO_FILTERS) })}
      />
    );

  const footer = browse.isFetchingNextPage ? (
    <LoadingCards count={1} />
  ) : browse.isFetchNextPageError ? (
    <LoadError error={browse.error} onRetry={() => void browse.fetchNextPage()} />
  ) : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <AppHeader title={t('student.discovery.title')} />
      <FlatList<DiscoveryCard>
        refreshControl={pull.control}
        data={view === 'cards' ? cards : []}
        keyExtractor={(card) => card.teacherId}
        renderItem={({ item }) => (
          <TeacherCard
            card={item}
            zone={me.data?.timezone}
            onPress={() => openTeacher(item.teacherId)}
          />
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        onEndReached={more}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          gap: tokens.space['3'],
          paddingTop: tokens.space['2'],
          paddingHorizontal: tokens.layout.gutter,
          paddingBottom: end,
        }}
      />
      {pull.said}
      {filtering ? (
        <DiscoveryFilter
          applied={applied}
          track={searching ? null : track}
          onApply={(chosen) => {
            setFilters(chosen);
            setFiltering(false);
          }}
          onClose={() => setFiltering(false)}
        />
      ) : null}
    </View>
  );
}
