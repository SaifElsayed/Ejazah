// T029 (FR-332 to FR-334): what the discovery tab asks for each choice, and which state it draws.
// 003:T135 (SRS DEC-131): a track tab, not a subject; the filter holds the list's riwaya only, in
// force on every tab and under a search; a link's `track` names the first tab, any other value «الكل».
import { describe, expect, it } from '@jest/globals';

import {
  browseQueryOf,
  type DiscoveryChoice,
  discoveryView,
  filterCount,
  NO_FILTERS,
  searchOf,
  trackOfParam,
  withFilter,
} from './state';

const HAFS = {
  id: '01a1231c-0000-7000-8000-000000000210',
  nameAr: 'حفص عن عاصم',
  nameEn: 'Hafs from Asim',
};

const choice = (over: Partial<DiscoveryChoice>): DiscoveryChoice => ({
  track: null,
  search: '',
  filters: NO_FILTERS,
  ...over,
});

describe('browseQueryOf', () => {
  it('asks «الكل» with nothing, and a track tab with its track', () => {
    expect(browseQueryOf(choice({}))).toEqual({});
    expect(browseQueryOf(choice({ track: 'recitation' }))).toEqual({ track: 'recitation' });
  });

  it('sends the riwaya of the list by its id, on any tab (FR-334 as amended)', () => {
    const filters = { riwaya: HAFS };
    expect(browseQueryOf(choice({ track: 'ijazah_track', filters }))).toEqual({
      track: 'ijazah_track',
      riwayaId: HAFS.id,
    });
    expect(browseQueryOf(choice({ filters }))).toEqual({ riwayaId: HAFS.id });
  });

  it('searches every track by the name: no track, the riwaya kept (FR-333 as amended)', () => {
    expect(
      browseQueryOf(choice({ track: 'recitation', search: '  أحمد ', filters: { riwaya: HAFS } })),
    ).toEqual({ query: 'أحمد', riwayaId: HAFS.id });
  });

  it('cuts a search at the contract bound and treats spaces alone as no search', () => {
    expect(searchOf('   ')).toBe('');
    expect(searchOf('ا'.repeat(150))).toHaveLength(100);
    expect(browseQueryOf(choice({ search: '   ' }))).toEqual({});
  });
});

describe('filterCount and withFilter', () => {
  it('counts the riwaya in force, and sets and removes it', () => {
    expect(filterCount({ riwaya: HAFS })).toBe(1);
    expect(filterCount(NO_FILTERS)).toBe(0);
    const set = withFilter(NO_FILTERS, 'riwaya', HAFS);
    expect(set).toEqual({ riwaya: HAFS });
    expect(withFilter(set, 'riwaya', undefined)).toEqual(NO_FILTERS);
  });
});

describe('trackOfParam', () => {
  it("takes a link's track, and nothing else", () => {
    expect(trackOfParam('ijazah_track')).toBe('ijazah_track');
    expect(trackOfParam('recitation')).toBe('recitation');
    expect(trackOfParam(undefined)).toBeNull();
    expect(trackOfParam('subject')).toBeNull();
    expect(trackOfParam(['recitation', 'ijazah_track'])).toBeNull();
  });
});

describe('discoveryView', () => {
  const view = (over: Partial<Parameters<typeof discoveryView>[0]>) =>
    discoveryView({ loaded: true, allCount: 3, cardCount: 2, searching: false, ...over });

  it('loads first, then says no teacher at all when «الكل» counts none', () => {
    expect(view({ loaded: false })).toBe('loading');
    expect(view({ allCount: 0, cardCount: 0 })).toBe('noTeachers');
    expect(view({ allCount: 0, cardCount: 0, searching: true })).toBe('noTeachers');
  });

  it('draws the cards, or the empty state of a search or of the track and its filter', () => {
    expect(view({})).toBe('cards');
    expect(view({ cardCount: 0, searching: true })).toBe('searchEmpty');
    expect(view({ cardCount: 0 })).toBe('filteredEmpty');
  });
});
