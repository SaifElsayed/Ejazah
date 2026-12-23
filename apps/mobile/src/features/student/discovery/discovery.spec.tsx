// T029 (FR-332 to FR-335): the discovery tab against the boards (screens.md §4), in both languages.
// 003:T135 (SRS DEC-131; the frames «استكشف», «الفلاتر والقائمة المنسدلة», «استكشف بلا نتائج» and
// «استكشف: لا يوجد معلمون»): the track tabs «الكل», «مسار الإجازة» and «مسار الحفظ» with their counts,
// the one a home link names (`params: { track }`) chosen first; the cards with the photo beside the
// name (the first letter in a circle without one), the riwayat and the tracks, the nearest slot in the
// student's own zone and the lowest price per session, and no subject; the next page asked with the
// cursor the last answered; the search by the name only, its matched prefix marked (FR-333); the
// filter holding the riwaya of the list only, its chip removable (FR-334); the empty states, the
// state with no teacher at all, a failed read and no connection. 003:T136 (31): no rating, review
// count or «لا تقييمات بعد» on a card or in the filter. Each case waits for the loaded content
// itself, never for a header the loading state also draws (PR #117's review).
import type { DiscoveryBrowseInput, DiscoveryCard, MeOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { usdCents } from '@ijazah/money';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import {
  colour,
  inBothDirections,
  nodesOf,
  renderIn,
  styleOf,
  unmarked,
} from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import { formatDollars, formatMoney, formatTime, formatWeekdayDate } from '../../../lib/formatters';
import { fakeApi } from '../../shared/__tests__/api-double';
import { browseQueryKey } from './api';
import { Discovery } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { setParams: jest.fn(), push: (route: unknown) => mockPush(route), navigate: jest.fn() },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => undefined | (() => void)) =>
    jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));

const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };
const HAFS = {
  id: '01a1231c-0000-7000-8000-000000000210',
  nameAr: 'حفص عن عاصم',
  nameEn: 'Hafs from Asim',
};
const WARSH = {
  id: '01a1231c-0000-7000-8000-000000000202',
  nameAr: 'ورش عن نافع',
  nameEn: "Warsh from Nafi'",
};

/** The student lives in Riyadh; the teacher's slot is in Cairo's zone. */
const STUDENT_ZONE = 'Asia/Riyadh';

const me: MeOutput = {
  userId: '0193a6f0-0000-7000-8000-000000000001',
  role: 'student',
  displayName: 'أمل حسن',
  email: 'amal@example.com',
  gender: 'female',
  dateOfBirth: '2004-03-12',
  preferredLanguage: 'ar',
  timezone: STUDENT_ZONE,
  signInMethod: 'google',
  memberSince: '2026-02-02T09:00:00Z',
  accountStatus: 'active',
  landing: 'student_home',
};

// 002:T235: the names carry «المعلمة» already (a female student's teachers), so the cards draw them as
// stored, the title never doubled; `discovery-design.spec.tsx` covers the title added.
const ahmed: DiscoveryCard = {
  teacherId: '0193a6f0-0000-7000-8000-0000000000c1',
  displayName: 'المعلمة أمينة المصري',
  photoUrl: 'https://files.ijazah.test/photos/c1.jpg?signature=1',
  // Deprecated and drawn by no screen (003:T135): set to show the card never names it.
  subjects: [QURAN],
  tracks: ['recitation', 'ijazah_track'],
  riwayat: [WARSH, HAFS],
  bioExcerpt: 'أدرّس الحفظ والمراجعة للكبار منذ اثني عشر عامًا',
  // Set to show the card draws no rating (003:T136 (31)).
  rating: 4.96,
  reviewCount: 86,
  nearestSlot: { startsAt: '2026-11-08T17:30:00.000Z', timezone: 'Africa/Cairo' },
  lowestPerSession_piasters: 15_000,
  lowestPerSession: { price: { currency: 'EGP', amount_minor: 15_000 } },
};

const mahmoud: DiscoveryCard = {
  teacherId: '0193a6f0-0000-7000-8000-0000000000c2',
  displayName: 'المعلمة مريم فتحي',
  subjects: [],
  tracks: ['recitation'],
  riwayat: [],
  bioExcerpt: 'نبدأ من مخارج الحروف',
  reviewCount: 0,
  lowestPerSession_piasters: 12_050,
  lowestPerSession: { price: { currency: 'EGP', amount_minor: 12_050 } },
};

const khadija: DiscoveryCard = {
  teacherId: '0193a6f0-0000-7000-8000-0000000000c3',
  displayName: 'المعلمة خديجة عبد العزيز',
  subjects: [],
  tracks: ['ijazah_track'],
  riwayat: [HAFS],
  bioExcerpt: 'عشرون عامًا في الإقراء',
  reviewCount: 12,
  lowestPerSession_piasters: 18_000,
  lowestPerSession: { price: { currency: 'EGP', amount_minor: 18_000 } },
};

const TRACK_TABS = [
  { track: null, count: 3 },
  { track: 'ijazah_track', count: 2 },
  { track: 'recitation', count: 7 },
] as const;

const CURSOR = 'opaque-cursor-1';

type Browse = (input?: unknown) => Promise<unknown>;

/** Every teacher in two pages, a track's in one, a search marking its prefix. */
const answer: Browse = async (raw) => {
  const input = (raw ?? {}) as DiscoveryBrowseInput;
  if (input.query !== undefined) {
    return {
      trackTabs: TRACK_TABS,
      cards: [{ ...ahmed, match: { length: 'المعلمة أ'.length } }],
    };
  }
  if (input.track === 'ijazah_track') return { trackTabs: TRACK_TABS, cards: [ahmed, khadija] };
  if (input.cursor === CURSOR) return { cards: [khadija] };
  return { trackTabs: TRACK_TABS, cards: [ahmed, mahmoud], nextCursor: CURSOR };
};

const said = (direction: 'rtl' | 'ltr', key: MessageKey, values?: MessageValues) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);

/** R2 T213 (FR-207): the filter sheet pulled down 400 px, taken at 10, and the 0.4 s after it. */
async function pullSheet() {
  await act(() => {
    fireGestureHandler(getByGestureTestId('sheet-pull'), [
      { state: State.BEGAN, translationY: 0, velocityY: 0 },
      { state: State.ACTIVE, translationY: 0, velocityY: 0 },
      { translationY: 10, velocityY: 0 },
      { translationY: 410, velocityY: 0 },
    ]);
  });
  await act(async () => {
    jest.advanceTimersByTime(400);
    await Promise.resolve();
  });
}

/** What the filter sheet holds, scrolled to `y`, then touched. */
async function touchScrolled(text: string, y: number) {
  let list = screen.getByText(text).parent;
  while (list !== null && list.type !== 'RCTScrollView') list = list.parent;
  if (list === null) throw new Error(`no scroll view holds ${text}`);
  await fireEvent.scroll(list, {
    nativeEvent: {
      contentOffset: { x: 0, y },
      contentSize: { width: 360, height: 2000 },
      layoutMeasurement: { width: 360, height: 600 },
    },
  });
  await fireEvent(list, 'touchStart');
}
const localeOf = (direction: 'rtl' | 'ltr') => (direction === 'rtl' ? 'ar' : 'en');
const named = (direction: 'rtl' | 'ltr', riwaya: typeof HAFS) =>
  direction === 'rtl' ? riwaya.nameAr : riwaya.nameEn;

/** The nearest slot's line, in the student's zone. */
const nearestLine = (direction: 'rtl' | 'ltr', startsAt: string) =>
  said(direction, 'student.discovery.card.nearestSlot', {
    slot: said(direction, 'common.format.dateTime', {
      date: formatWeekdayDate(startsAt, STUDENT_ZONE, localeOf(direction)),
      time: formatTime(startsAt, STUDENT_ZONE, localeOf(direction)),
    }),
  });

// 006:T075: an Egyptian card's cheapest as served, in pounds, its own currency.
const priceLine = (direction: 'rtl' | 'ltr', amount: number) =>
  said(direction, 'student.discovery.card.from', {
    price: formatMoney({ currency: 'EGP', amount_minor: amount }, localeOf(direction)),
  });

const tabLabel = (direction: 'rtl' | 'ltr', track: 'ijazah_track' | 'recitation') =>
  said(
    direction,
    track === 'ijazah_track'
      ? 'student.discovery.tabs.ijazahTrack'
      : 'student.discovery.tabs.recitation',
  );

let queries: QueryClient;
const withQueries = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);
const discovery = withQueries(() => <Discovery />);

const browse = () => mockApi.api.discovery.browse.query;
const browsedWith = () => browse().mock.calls.map(([input]) => input);

beforeEach(() => {
  mockApi = fakeApi();
  mockParams = {};
  mockApi.api.discovery.browse.query.mockImplementation(answer);
  mockApi.api.discovery.filters.query.mockResolvedValue({ riwayas: [], riwayat: [WARSH, HAFS] });
  mockPush.mockReset();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});
afterEach(() => onlineManager.setOnline(true));

// 006:T059 (FR-805, FR-807).
describe('the card’s price in the student’s currency (006:T059)', () => {
  const sar = (halalas: number) => ({ currency: 'SAR', amount_minor: halalas }) as const;
  const cardWith = (lowestPerSession: DiscoveryCard['lowestPerSession']) =>
    browse().mockResolvedValue({ cards: [{ ...ahmed, lowestPerSession }] });
  const from = (direction: 'rtl' | 'ltr', price: string) =>
    said(direction, 'student.discovery.card.from', { price });

  it('draws the amount served, and no pound of the published field', async () => {
    cardWith({ price: sar(1_900) });
    await inBothDirections(discovery, async (_rendered, direction) => {
      const amount = formatMoney(sar(1_900), localeOf(direction));
      expect(await screen.findByText(from(direction, amount))).toBeTruthy();
      expect(screen.queryByText(priceLine(direction, 15_000))).toBeNull();
      expect(screen.queryByText(/قبل الخصم|Before the discount/)).toBeNull();
    });
  });

  it('draws the price before an explained discount, and dollars where nothing is payable', async () => {
    cardWith({ price: sar(950), before: sar(1_900) });
    const first = await renderIn('rtl', discovery());
    expect(
      await screen.findByText(
        said('rtl', 'pricing.before', { price: formatMoney(sar(1_900), 'ar') }),
      ),
    ).toBeTruthy();
    await first.unmount();
    queries.clear();
    queries.setQueryData(ME_QUERY_KEY, me);
    cardWith({ price_usd_cents: 500 });
    await renderIn('rtl', discovery());
    expect(await screen.findByText(from('rtl', formatDollars(usdCents(500), 'ar')))).toBeTruthy();
  });
});

describe('Discovery by track (003:T135, FR-332, FR-335)', () => {
  // The phones day, 2026-12-06: a teacher who wrote no bio showed «» on the card.
  it('leaves the bio’s line out for a teacher who wrote none', async () => {
    browse().mockResolvedValue({ cards: [{ ...ahmed, bioExcerpt: '' }] });
    await inBothDirections(discovery, async (_rendered, direction) => {
      expect(await screen.findByText(ahmed.displayName)).toBeTruthy();
      expect(
        screen.queryByText(said(direction, 'student.discovery.card.bio', { bio: '' })),
      ).toBeNull();
    });
  });

  it('draws the track tabs with their counts and each card: photo, riwayat, tracks, no subject, no rating', async () => {
    await inBothDirections(discovery, async (rendered, direction) => {
      expect(await screen.findByText(ahmed.displayName)).toBeTruthy();
      expect(screen.getByText(mahmoud.displayName)).toBeTruthy();

      const tabs = screen.getAllByRole('tab');
      expect(tabs).toHaveLength(3);
      expect(screen.getByText(said(direction, 'student.discovery.all'))).toBeTruthy();
      expect(screen.getAllByText(tabLabel(direction, 'ijazah_track')).length).toBeGreaterThan(0);
      expect(screen.getByText('3')).toBeTruthy();
      expect(screen.getByText('2')).toBeTruthy();
      expect(screen.getByText('7')).toBeTruthy();
      expect(tabs[0]?.props.accessibilityState).toMatchObject({ selected: true });

      // The first card: its photo, its riwayat, both tracks, its bio, its slot, its price.
      const images = nodesOf(rendered).filter((node) => node.type === 'Image');
      expect(images).toHaveLength(1);
      expect(images[0]?.props.source).toMatchObject({ uri: ahmed.photoUrl });
      expect(
        screen.getByText(
          [WARSH, HAFS]
            .map((one) => named(direction, one))
            .join(said(direction, 'student.discovery.card.subjectsSeparator')),
        ),
      ).toBeTruthy();
      // The tab and the first card name مسار الإجازة; both cards مسار الحفظ, as does its tab.
      expect(screen.getAllByText(tabLabel(direction, 'ijazah_track'))).toHaveLength(2);
      expect(screen.getAllByText(tabLabel(direction, 'recitation'))).toHaveLength(3);
      const bio = screen.getByText(
        said(direction, 'student.discovery.card.bio', { bio: ahmed.bioExcerpt }),
      );
      expect(bio.props.numberOfLines).toBe(2);
      expect(screen.getByText(nearestLine(direction, ahmed.nearestSlot!.startsAt))).toBeTruthy();
      expect(screen.getByText(priceLine(direction, 15_000))).toBeTruthy();

      // The second card: the first letter in a circle, no riwaya line, no free slot.
      // 002:T235: the stored name's first letter (it opens with «المعلمة» here).
      expect(screen.getByText('ا')).toBeTruthy();
      expect(screen.getByText(priceLine(direction, 12_050))).toBeTruthy();
      const slotPrefix = unmarked(
        said(direction, 'student.discovery.card.nearestSlot', { slot: '' }),
      ).trim();
      expect(screen.queryAllByText(new RegExp(`^${slotPrefix}`))).toHaveLength(1);

      // No subject, no rating, no review count, no «لا تقييمات بعد».
      expect(screen.queryByText(QURAN.nameAr)).toBeNull();
      expect(screen.queryByText(QURAN.nameEn)).toBeNull();
      expect(screen.queryByText(said(direction, 'student.teacherProfile.noReviews'))).toBeNull();
      expect(screen.queryByText(/86/)).toBeNull();
    });
  });

  it('shows the nearest slot in the student’s zone, not the slot’s', async () => {
    await renderIn('rtl', discovery());
    expect(await screen.findByText(nearestLine('rtl', ahmed.nearestSlot!.startsAt))).toBeTruthy();
    expect(formatTime(ahmed.nearestSlot!.startsAt, STUDENT_ZONE, 'ar')).not.toBe(
      formatTime(ahmed.nearestSlot!.startsAt, 'Africa/Cairo', 'ar'),
    );
  });

  it('asks a track tab with its track and keeps the first page’s tabs', async () => {
    await renderIn('rtl', discovery());
    expect(await screen.findByText(ahmed.displayName)).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('tab')[1]!);
    await waitFor(() => expect(browsedWith()).toContainEqual({ track: 'ijazah_track' }));
    expect(await screen.findByText(khadija.displayName)).toBeTruthy();
    await waitFor(() =>
      expect(screen.getAllByRole('tab')[1]?.props.accessibilityState).toMatchObject({
        selected: true,
      }),
    );
    expect(screen.getAllByRole('tab')).toHaveLength(3);
  });

  it('opens on the track a link names (lane D’s `params: { track }`), and on «الكل» for any other', async () => {
    mockParams = { track: 'ijazah_track' };
    await renderIn('rtl', discovery());
    expect(await screen.findByText(khadija.displayName)).toBeTruthy();
    expect(browsedWith()[0]).toEqual({ track: 'ijazah_track' });
    expect(screen.getAllByRole('tab')[1]?.props.accessibilityState).toMatchObject({
      selected: true,
    });
    mockParams = { track: 'subject' };
    browse().mockClear();
    await renderIn('rtl', discovery());
    await waitFor(() => expect(browsedWith()[0]).toEqual({}));
  });

  it('asks the next page with the cursor the last page answered, the tabs on the first only', async () => {
    await renderIn('rtl', discovery());
    expect(await screen.findByText(ahmed.displayName)).toBeTruthy();
    expect(screen.queryByText(khadija.displayName)).toBeNull();
    await reachEnd(screen.getByText(ahmed.displayName));
    expect(await screen.findByText(khadija.displayName)).toBeTruthy();
    expect(browsedWith()).toContainEqual({ cursor: CURSOR });
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    expect(screen.getByText(ahmed.displayName)).toBeTruthy();
  });

  it('opens the teacher’s page from a card', async () => {
    await renderIn('rtl', discovery());
    await fireEvent.press(await screen.findByText(mahmoud.displayName));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(student)/discovery/[teacherId]',
      params: { teacherId: mahmoud.teacherId },
    });
  });
});

describe('DiscoverySearch and DiscoverySearchEmpty (FR-333 as amended)', () => {
  it('searches by the name across every track, hides the tabs and marks the matched prefix', async () => {
    await inBothDirections(discovery, async (_rendered, direction) => {
      expect(await screen.findByText(mahmoud.displayName)).toBeTruthy();
      await fireEvent.press(screen.getAllByRole('tab')[1]!);
      await fireEvent.changeText(
        screen.getByPlaceholderText(
          said(direction, 'student.discovery.searchPlaceholder', { gender: 'female' }),
        ),
        'المعلمة أ',
      );
      await waitFor(() => expect(screen.queryByText(khadija.displayName)).toBeNull());
      expect(browsedWith()).toContainEqual({ query: 'المعلمة أ' });
      expect(screen.queryAllByRole('tab')).toHaveLength(0);
      const marked = screen.getByText('المعلمة أ');
      expect(styleOf(marked)['color']).toBe(colour('light', 'primary'));
      expect(screen.getByText(ahmed.displayName)).toBeTruthy();
    });
  });

  it('says a search found nobody, naming no subject, and clears it back to the tabs', async () => {
    mockApi.api.discovery.browse.query.mockImplementation(async (raw) => {
      const input = (raw ?? {}) as DiscoveryBrowseInput;
      return input.query === undefined ? answer(raw) : { trackTabs: TRACK_TABS, cards: [] };
    });
    await inBothDirections(discovery, async (_rendered, direction) => {
      expect(await screen.findByText(ahmed.displayName)).toBeTruthy();
      const field = screen.getByPlaceholderText(
        said(direction, 'student.discovery.searchPlaceholder', { gender: 'female' }),
      );
      await fireEvent.changeText(field, 'زيد');
      expect(
        await screen.findByText(said(direction, 'student.discovery.search.empty.title')),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'student.discovery.search.resultCount', { count: 0, query: 'زيد' }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.discovery.search.empty.text'))).toBeTruthy();
      // The subject search is gone (003:T135): no line or field offers it.
      const subjectWord = direction === 'rtl' ? /المادة/ : /subject/i;
      expect(screen.queryByText(subjectWord)).toBeNull();
      expect(screen.queryByPlaceholderText(subjectWord)).toBeNull();
      await fireEvent.press(
        screen.getByRole('button', {
          name: said(direction, 'student.discovery.search.empty.clear'),
        }),
      );
      expect(await screen.findByText(ahmed.displayName)).toBeTruthy();
      expect(screen.getAllByRole('tab')).toHaveLength(3);
    });
  });
});

describe('DiscoveryFilter, DiscoveryFiltered and DiscoveryEmpty (FR-334 as amended)', () => {
  async function openFilters(direction: 'rtl' | 'ltr') {
    await fireEvent.press(
      screen.getByRole('button', { name: said(direction, 'common.a11y.filters') }),
    );
  }
  /** 002:T235 (st35): a riwaya chosen in the dropdown row «الرواية» and its menu. */
  async function chooseRiwaya(direction: 'rtl' | 'ltr', riwaya: typeof HAFS) {
    await fireEvent.press(
      await screen.findByRole('button', {
        name: said(direction, 'student.discovery.filter.riwayaOnly'),
      }),
    );
    await fireEvent.press(await screen.findByRole('menuitem', { name: named(direction, riwaya) }));
  }

  it('holds the riwaya of the list only, asked for the tab’s track, its chip removable', async () => {
    await inBothDirections(discovery, async (_rendered, direction) => {
      expect(await screen.findByText(ahmed.displayName)).toBeTruthy();
      await fireEvent.press(screen.getAllByRole('tab')[1]!);
      await waitFor(() => expect(browsedWith()).toContainEqual({ track: 'ijazah_track' }));
      await openFilters(direction);
      expect(
        await screen.findByText(said(direction, 'student.discovery.filter.riwayaOnly')),
      ).toBeTruthy();
      // No rating and no track group (003:T136 (31); the track is the tab).
      expect(screen.queryByText(said(direction, 'student.discovery.filter.rating'))).toBeNull();
      expect(screen.queryByText(said(direction, 'student.discovery.filter.track'))).toBeNull();
      await chooseRiwaya(direction, HAFS);
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'student.discovery.filter.apply') }),
      );
      await waitFor(() =>
        expect(browsedWith()).toContainEqual({ track: 'ijazah_track', riwayaId: HAFS.id }),
      );
      expect(mockApi.api.discovery.filters.query).toHaveBeenCalledWith({ track: 'ijazah_track' });
      expect(
        screen.getByRole('button', {
          name: said(direction, 'common.a11y.filtersActive', { count: 1 }),
        }),
      ).toBeTruthy();

      // The chip removes it.
      await fireEvent.press(screen.getByRole('button', { name: named(direction, HAFS) }));
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: said(direction, 'common.a11y.filters') }),
        ).toBeTruthy(),
      );
      expect(browse().mock.calls.at(-1)?.[0]).toEqual({ track: 'ijazah_track' });
    });
  });

  it('asks the riwayat of every track on «الكل»', async () => {
    await renderIn('rtl', discovery());
    expect(await screen.findByText(ahmed.displayName)).toBeTruthy();
    await openFilters('rtl');
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('student.discovery.filter.riwayaOnly') }),
    );
    expect(await screen.findByRole('menuitem', { name: WARSH.nameAr })).toBeTruthy();
    expect(mockApi.api.discovery.filters.query).toHaveBeenCalledWith({});
  });

  // R2 T213, PR #173 r1 Major 2 (FR-207): the filters scroll in the sheet; a pull over them while
  // they are scrolled down scrolls them, and the same pull at their top closes the sheet.
  it('leaves a pull over the scrolled filters to them, and closes on one at their top', async () => {
    await renderIn('rtl', discovery());
    expect(await screen.findByText(ahmed.displayName)).toBeTruthy();
    await openFilters('rtl');
    const apply = ar('student.discovery.filter.apply');
    expect(await screen.findByRole('button', { name: apply })).toBeTruthy();
    const title = ar('student.discovery.filter.riwayaOnly');
    expect(await screen.findByText(title)).toBeTruthy();
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    try {
      await touchScrolled(title, 120);
      await pullSheet();
      expect(screen.getByRole('button', { name: apply })).toBeTruthy();
      await touchScrolled(title, 0);
      await pullSheet();
      expect(screen.queryByRole('button', { name: apply })).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('says no teacher matches the riwaya, and clears it', async () => {
    mockApi.api.discovery.browse.query.mockImplementation(async (raw) => {
      const input = (raw ?? {}) as DiscoveryBrowseInput;
      return input.riwayaId === undefined ? answer(raw) : { trackTabs: TRACK_TABS, cards: [] };
    });
    await inBothDirections(discovery, async (_rendered, direction) => {
      expect(await screen.findByText(ahmed.displayName)).toBeTruthy();
      await openFilters(direction);
      await chooseRiwaya(direction, WARSH);
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'student.discovery.filter.apply') }),
      );
      expect(
        await screen.findByText(said(direction, 'student.discovery.empty.title')),
      ).toBeTruthy();
      expect(screen.getByRole('button', { name: named(direction, WARSH) })).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('button', {
          name: said(direction, 'student.discovery.empty.clearFilters'),
        }),
      );
      expect(await screen.findByText(ahmed.displayName)).toBeTruthy();
    });
  });

  it('says a track with no teacher is empty, naming no filter and clearing none', async () => {
    mockApi.api.discovery.browse.query.mockImplementation(async (raw) => {
      const input = (raw ?? {}) as DiscoveryBrowseInput;
      return input.track === undefined ? answer(raw) : { cards: [] };
    });
    await inBothDirections(discovery, async (_rendered, direction) => {
      expect(await screen.findByText(ahmed.displayName)).toBeTruthy();
      await fireEvent.press(screen.getAllByRole('tab')[2]!);
      expect(
        await screen.findByText(said(direction, 'student.discovery.empty.trackTitle')),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'student.discovery.empty.title'))).toBeNull();
      expect(
        screen.queryByRole('button', {
          name: said(direction, 'student.discovery.empty.clearFilters'),
        }),
      ).toBeNull();
    });
  });
});

describe('DiscoveryNoTeachers and the shared states', () => {
  // R2 T210 (frame «استكشف: لا يوجد معلمون»): the frame's words.
  it('says no teacher is available now, with no search or tabs, and refreshes', async () => {
    mockApi.api.discovery.browse.query.mockResolvedValue({
      trackTabs: [
        { track: null, count: 0 },
        { track: 'ijazah_track', count: 0 },
        { track: 'recitation', count: 0 },
      ],
      cards: [],
    });
    await inBothDirections(discovery, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'student.discovery.noTeachersNow.title')),
      ).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'student.discovery.noTeachersNow.text')),
      ).toBeTruthy();
      expect(
        screen.queryByPlaceholderText(
          said(direction, 'student.discovery.searchPlaceholder', { gender: 'female' }),
        ),
      ).toBeNull();
      expect(screen.queryAllByRole('tab')).toHaveLength(0);
      const before = browse().mock.calls.length;
      await fireEvent.press(
        screen.getByRole('button', {
          name: said(direction, 'student.discovery.noTeachers.refresh'),
        }),
      );
      await waitFor(() => expect(browse().mock.calls.length).toBeGreaterThan(before));
    });
  });

  it('says a failed read with its retry, then draws the cards', async () => {
    mockApi.api.discovery.browse.query.mockRejectedValueOnce(new Error('down'));
    await renderIn('rtl', discovery());
    expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.retry') }));
    expect(await screen.findByText(ahmed.displayName)).toBeTruthy();
  });

  it('says there is no connection when nothing is cached', async () => {
    onlineManager.setOnline(false);
    await renderIn('rtl', discovery());
    expect(await screen.findByText(ar('common.state.offline'))).toBeTruthy();
    expect(screen.queryByText(ahmed.displayName)).toBeNull();
  });

  it('keeps the cached cards under the offline banner', async () => {
    queries.setQueryData(browseQueryKey({}), {
      pages: [{ trackTabs: TRACK_TABS, cards: [ahmed] }],
      pageParams: [undefined],
    });
    onlineManager.setOnline(false);
    await renderIn('rtl', discovery());
    expect(await screen.findByText(ahmed.displayName)).toBeTruthy();
    expect(screen.getByText(ar('common.state.offline'))).toBeTruthy();
  });
});

type Instance = ReturnType<typeof screen.getByText>;

/** Brings the list holding `inside` to its end, as the student does scrolling to read the next page. */
async function reachEnd(inside: Instance) {
  let list: Instance | null = inside;
  while (list !== null && list.props['onEndReached'] === undefined) list = list.parent;
  if (list === null) throw new Error('no list pages');
  await fireEvent(list, 'endReached', { distanceFromEnd: 0 });
}
