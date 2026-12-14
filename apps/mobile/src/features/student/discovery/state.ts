// T029 (FR-332 to FR-334): what the discovery tab asks and which of its states it draws, from what
// the student chose. 003:T135 (SRS DEC-131): a track tab («الكل», «مسار الإجازة», «مسار الحفظ»), a
// search by the name across every track, and the filter holding the riwaya of the seeded list only,
// in force on every tab and under a search (screens.md §4, `DiscoveryFilter`, `DiscoverySearch`).
import {
  DISCOVERY_QUERY_MAX_LENGTH,
  type PackageTrack,
  packageTrack,
  type RiwayaSummary,
} from '@ijazah/contracts';

import type { BrowseQuery } from './api';

/** The filter of FR-334 as amended: the riwaya of the list, absent for «الكل». */
export interface DiscoveryFilters {
  readonly riwaya?: RiwayaSummary;
}

export const NO_FILTERS: DiscoveryFilters = {};

/** `filters` with one filter set, or removed when `value` is absent («الكل», a chip's ×). */
export function withFilter<K extends keyof DiscoveryFilters>(
  filters: DiscoveryFilters,
  key: K,
  value: DiscoveryFilters[K] | undefined,
): DiscoveryFilters {
  const rest: { -readonly [Key in keyof DiscoveryFilters]?: DiscoveryFilters[Key] } = {
    ...filters,
  };
  delete rest[key];
  return value === undefined ? rest : { ...rest, [key]: value };
}

/** What the student chose on the tab. */
export interface DiscoveryChoice {
  /** The track tab; null for «الكل». */
  readonly track: PackageTrack | null;
  /** The search as typed, once it settled; empty when not searching. */
  readonly search: string;
  readonly filters: DiscoveryFilters;
}

/** The search sent, trimmed and within the contract's bound; empty when not searching. */
export function searchOf(typed: string): string {
  return typed.trim().slice(0, DISCOVERY_QUERY_MAX_LENGTH).trim();
}

/** How many filters are in force: the filter trigger's count and the chips. */
export function filterCount(filters: DiscoveryFilters): number {
  return filters.riwaya === undefined ? 0 : 1;
}

/** `discovery.browse`'s input for the choice, without the cursor; a search spans every track. */
export function browseQueryOf(choice: DiscoveryChoice): BrowseQuery {
  const query = searchOf(choice.search);
  const { riwaya } = choice.filters;
  return {
    ...(query === '' ? (choice.track === null ? {} : { track: choice.track }) : { query }),
    ...(riwaya === undefined ? {} : { riwayaId: riwaya.id }),
  };
}

/** 003:T135: the track a link names (lane D's `params: { track }`); anything else is «الكل». */
export function trackOfParam(value: string | readonly string[] | undefined): PackageTrack | null {
  const parsed = packageTrack.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * The state the tab draws: not read yet; no teacher at all for the student (`DiscoveryNoTeachers`,
 * «الكل» counting none, whatever the filter); the cards; a search with none
 * (`DiscoverySearchEmpty`); else none for the track and its filter (`DiscoveryEmpty`).
 */
export type DiscoveryView = 'loading' | 'noTeachers' | 'cards' | 'searchEmpty' | 'filteredEmpty';

export function discoveryView({
  loaded,
  allCount,
  cardCount,
  searching,
}: {
  readonly loaded: boolean;
  /** The count of «الكل»; undefined until a first page said it. */
  readonly allCount: number | undefined;
  readonly cardCount: number;
  readonly searching: boolean;
}): DiscoveryView {
  if (!loaded) return 'loading';
  if (allCount === 0) return 'noTeachers';
  if (cardCount > 0) return 'cards';
  return searching ? 'searchEmpty' : 'filteredEmpty';
}
