// T051 (FR-391, FR-393; screens.md §14): what both tabs of «طلابي» share. The header, the search by
// the student's name, the two tabs, and the tab's rows as `teacher.students.list` answers them: the
// active tab in one page by next session, the ended one paged as the list reaches its end (R-204).
// The search goes to the server once typing pauses; the rows are its answer as it is. The tab decides
// only on what it read since it opened (`shared/states/fresh.ts`): before that, the shared states
// (002:T138), a failed read the retry state whatever is cached, and with no connection the cached
// rows under the offline banner. A tab with nothing and no search has no search field (the shape of
// `TeacherStudentsEmpty`); a search with nothing says so under the field.
import type { EnrollmentListTab, TeacherStudentItem } from '@ijazah/contracts';
import { type ReactNode, useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';

import {
  AppHeader,
  CategoryTabs,
  EmptyState,
  List,
  Note,
  SearchRow,
  useScrollEnd,
} from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { openPage } from '../../../../lib/navigate';
import { useOnline } from '../../../../lib/online';
import { usePullDown } from '../../../shared/screen';
import { LoadError, LoadingRows, NotLoaded, OfflineNotice } from '../../../shared/states';
import { failedSinceMount, useAnsweredSinceMount } from '../../../shared/states/fresh';
import { type StudentsQuery, studentsQueryKey, useTeacherStudents } from '../api';
import { useSettledSearch } from '../search';
import { StudentRow } from './StudentRow';

/** The enrollment's page (`TeacherEnrollment`). */
export function openEnrollment(enrollmentId: string): void {
  openPage({ pathname: '/(teacher)/students/[enrollmentId]', params: { enrollmentId } });
}

/** «الحاليون» and «السابقون», the two halves of «طلابي», changed in place (screens.md §14; 002:T266). */
export function StudentTabs({
  tab,
  onChange,
}: {
  readonly tab: EnrollmentListTab;
  readonly onChange: (half: EnrollmentListTab) => void;
}) {
  const t = useT();
  return (
    <CategoryTabs
      tabs={[
        { value: 'active', label: t('teacher.students.tabs.active') },
        { value: 'ended', label: t('teacher.students.tabs.ended') },
      ]}
      value={tab}
      onChange={(chosen) => onChange(chosen === 'ended' ? 'ended' : 'active')}
      accessibilityLabel={t('teacher.students.tabs.a11y')}
    />
  );
}

export function StudentList({
  tab,
  onTab,
  whenNone,
}: {
  readonly tab: EnrollmentListTab;
  readonly onTab: (half: EnrollmentListTab) => void;
  /** The tab with nothing and no search: the whole screen for the active tab, else its state. */
  readonly whenNone: { readonly screen: ReactNode } | { readonly state: ReactNode };
}) {
  const t = useT();
  const { color } = useTheme();
  const pull = usePullDown();
  const end = useScrollEnd(tokens.space['4']);
  const online = useOnline();
  const viewerZone = useMe().data?.timezone;
  const [typed, setTyped] = useState('');
  const search = useSettledSearch(typed);
  const query: StudentsQuery = search === '' ? { tab } : { tab, query: search };
  const list = useTeacherStudents(query);
  const answered = useAnsweredSinceMount(list, studentsQueryKey(query));
  const failed = !list.isFetchNextPageError && failedSinceMount(list, answered);
  const offlineCached = !answered && !failed && !online && list.data !== undefined;
  const pages = answered || offlineCached ? list.data?.pages : undefined;
  const items = useMemo(() => pages?.flatMap((page) => page.items) ?? [], [pages]);
  const retry = () => void list.refetch();
  const none = pages !== undefined && items.length === 0;

  if (none && search === '' && 'screen' in whenNone) return whenNone.screen;

  function more(): void {
    if (list.hasNextPage && !list.isFetchingNextPage && !list.isFetchNextPageError) {
      void list.fetchNextPage();
    }
  }

  const header = (
    <View style={{ gap: tokens.space['4'] }}>
      {offlineCached ? <OfflineNotice onRetry={retry} /> : null}
      {none && search === '' ? null : (
        <SearchRow
          value={typed}
          onChangeText={setTyped}
          placeholder={t('teacher.students.search')}
        />
      )}
      <StudentTabs tab={tab} onChange={onTab} />
    </View>
  );

  const empty =
    pages === undefined ? (
      <NotLoaded failed={failed} error={list.error} onRetry={retry} />
    ) : search !== '' ? (
      <EmptyState
        icon={{ name: 'search' }}
        title={t('teacher.students.searchEmpty.title')}
        text={t('teacher.students.searchEmpty.text')}
      />
    ) : 'state' in whenNone ? (
      whenNone.state
    ) : null;

  const footer = list.isFetchingNextPage ? (
    <LoadingRows rows={1} />
  ) : list.isFetchNextPageError ? (
    <LoadError error={list.error} onRetry={() => void list.fetchNextPage()} />
  ) : tab === 'ended' && items.length > 0 ? (
    <Note>{t('teacher.students.endedNote')}</Note>
  ) : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <AppHeader title={t('teacher.students.title')} />
      <FlatList<readonly TeacherStudentItem[]>
        refreshControl={pull.control}
        data={items.length === 0 ? [] : [items]}
        keyExtractor={() => tab}
        renderItem={({ item: rows }) => (
          <List>
            {rows.map((row) => (
              <StudentRow
                key={row.enrollmentId}
                item={row}
                viewerZone={viewerZone}
                onPress={() => openEnrollment(row.enrollmentId)}
              />
            ))}
          </List>
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={<>{empty}</>}
        ListFooterComponent={footer}
        onEndReached={more}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          gap: tokens.space['4'],
          paddingTop: tokens.space['2'],
          paddingHorizontal: tokens.layout.gutter,
          paddingBottom: end,
        }}
      />
      {pull.said}
    </View>
  );
}
