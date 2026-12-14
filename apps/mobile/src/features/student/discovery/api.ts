// T029 (FR-332 to FR-335): `discovery.browse` and `discovery.filters` (T024, T026) as the discovery
// tab calls them. One browse is one input without its cursor: its pages are an infinite query whose
// next page is asked with the cursor the last page answered, handed back unread (R-204). The tabs
// come on the first page only. A new input keeps the last answer on screen until its own arrives, so
// the tabs and the search field stay while a tab, a filter or a search loads. 003:T135: the tabs are
// the tracks' (`trackTabs`), and the filter's riwayat are the list's, asked for the tab's track.
import type {
  DiscoveryBrowseInput,
  DiscoveryBrowseOutput,
  DiscoveryCursor,
  DiscoveryFiltersOutput,
  PackageTrack,
} from '@ijazah/contracts';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { useApi } from '../../../lib/api';

/** What one browse asks: everything but the cursor, which the pages carry. */
export type BrowseQuery = Omit<DiscoveryBrowseInput, 'cursor'>;

/** The query key of one browse's pages. */
export function browseQueryKey(query: BrowseQuery) {
  return ['student', 'discovery', 'browse', query] as const;
}

/** The query key of a track's riwaya filter (003:T135); «الكل» is null. */
export function filtersQueryKey(track: PackageTrack | null) {
  return ['student', 'discovery', 'filters', track ?? 'all'] as const;
}

export function useDiscoveryBrowse(query: BrowseQuery) {
  const { client } = useApi();
  return useInfiniteQuery({
    queryKey: browseQueryKey(query),
    queryFn: ({ pageParam }): Promise<DiscoveryBrowseOutput> =>
      client.api.discovery.browse.query(
        pageParam === undefined ? query : { ...query, cursor: pageParam },
      ),
    initialPageParam: undefined as DiscoveryCursor | undefined,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
  });
}

/** 003:T135: the riwayat of the list the filter offers on the track's tab, every track on «الكل». */
export function useDiscoveryFilters(track: PackageTrack | null) {
  const { client } = useApi();
  return useQuery<DiscoveryFiltersOutput>({
    queryKey: filtersQueryKey(track),
    queryFn: () => client.api.discovery.filters.query(track === null ? {} : { track }),
  });
}
