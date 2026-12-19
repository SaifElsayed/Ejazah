// 002:T235 (diff B #2, #5, #6, #9, #34; frames st35 «الفلاتر والقائمة المنسدلة», st38 «استكشف بلا
// نتائج», st39 «صفحة المعلم», st42 «صفحة المعلم: احجز مجددًا», st67 «صفحة المعلمة»; the owner's yes,
// round 1, 6; round 2, 9): the search and the teacher's page in the frames' words, in Arabic and
// English. «الشيخ» / «المعلمة» before the teacher's name on the card and the page, by the teacher's
// gender (the student's own, sessions being same-gender), a name already titled not doubled; the
// filter as one dropdown row «الرواية» opening a menu; «اختيار مسار آخر»; the page's button
// «اختيار المواعيد · …», or «احجز مجددًا · …»; the fee line stays «رسوم التقييم: …».
import type {
  DiscoveryCard,
  DiscoveryTeacherOutput,
  DiscoveryTeacherPackage,
  MeOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { fakeApi } from '../../shared/__tests__/api-double';
import { DiscoveryEmpty, DiscoveryFilter, TeacherCard, TeacherProfile } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'key-1' }));
const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
  },
  useLocalSearchParams: () => ({ teacherId: TEACHER_ID }),
}));

const TEACHER_ID = '0193a6f0-0000-7000-8000-0000000000d1';
const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };
const HAFS = { id: '01a1231c-0000-7000-8000-000000000210', nameAr: 'حفص عن عاصم', nameEn: 'Hafs' };
const WARSH = {
  id: '01a1231c-0000-7000-8000-000000000220',
  nameAr: 'ورش عن نافع',
  nameEn: 'Warsh',
};

const meOf = (gender: 'male' | 'female') =>
  ({
    userId: '0193a6f0-0000-7000-8000-000000000001',
    gender,
    timezone: 'Africa/Cairo',
  }) as MeOutput;

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const titled = (direction: Direction, gender: 'male' | 'female', name: string) =>
  said(direction, 'common.party.titled', { gender, name });

const programme: DiscoveryTeacherPackage = {
  packageId: '0193a6f0-0000-7000-8000-0000000000b9',
  subject: QURAN,
  track: 'recitation',
  isProgramme: true,
  prices: { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 },
  priceRange: { lowest_piasters: 15_000, highest_piasters: 25_000 },
  assessmentPrice_piasters: 10_000,
  assessmentPrice: { price: { currency: 'EGP', amount_minor: 10_000 } },
};

const teacherOf = (displayName: string, item: DiscoveryTeacherPackage): DiscoveryTeacherOutput => ({
  teacherId: TEACHER_ID,
  displayName,
  gender: 'male',
  bio: 'أدرّس الحفظ والمراجعة.',
  qualificationSummary: 'ليسانس القراءات',
  subjects: [QURAN],
  reviewCount: 0,
  packages: [item],
  tracks: ['recitation'],
});

let queries: QueryClient;
const wrapped = (ui: ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui}</QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockNavigate.mockReset();
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, meOf('male'));
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

describe('the teacher’s page as drawn (002:T235, st39, st42, st67)', () => {
  it('titles the name «الشيخ …» and says «اختيار المواعيد · …», the fee line unchanged', async () => {
    mockApi.api.discovery.teacher.query.mockResolvedValue(teacherOf('أحمد المصري', programme));
    await inBothDirections(wrapped(<TeacherProfile />), async (_rendered, direction) => {
      expect(await screen.findByText(titled(direction, 'male', 'أحمد المصري'))).toBeTruthy();
      const track = said(direction, 'student.discovery.tabs.recitation');
      expect(
        screen.getByRole('button', {
          name: said(direction, 'programme.student.profile.chooseSlot', { subject: track }),
        }),
      ).toBeTruthy();
      expect(
        screen.getByText(new RegExp(direction === 'rtl' ? 'رسوم التقييم' : 'Assessment fee')),
      ).toBeTruthy();
    });
  });

  it('titles «المعلمة …» for a woman, and never doubles a title already there', async () => {
    queries.setQueryData(ME_QUERY_KEY, meOf('female'));
    mockApi.api.discovery.teacher.query.mockResolvedValue(teacherOf('المعلمة مريم', programme));
    await inBothDirections(wrapped(<TeacherProfile />), async (_rendered, direction) => {
      expect(await screen.findByText('المعلمة مريم')).toBeTruthy();
      expect(screen.queryByText(titled(direction, 'female', 'المعلمة مريم'))).toBeNull();
    });
  });

  it('says «احجز مجددًا · …» on a package the student may book again', async () => {
    mockApi.api.discovery.teacher.query.mockResolvedValue(
      teacherOf('أحمد المصري', { ...programme, bookAgainOpen: true }),
    );
    await inBothDirections(wrapped(<TeacherProfile />), async (_rendered, direction) => {
      const track = said(direction, 'student.discovery.tabs.recitation');
      expect(
        await screen.findByRole('button', {
          name: said(direction, 'programme.student.profile.bookAgain', { subject: track }),
        }),
      ).toBeTruthy();
    });
  });
});

describe('the search as drawn (002:T235, st34, st35, st38)', () => {
  const card: DiscoveryCard = {
    teacherId: TEACHER_ID,
    displayName: 'أحمد المصري',
    subjects: [],
    tracks: ['recitation'],
    riwayat: [HAFS],
    bioExcerpt: 'أدرّس الحفظ',
    reviewCount: 0,
    lowestPerSession_piasters: 15_000,
  };

  it('titles the card’s name, the searched prefix still marked on the name', async () => {
    await inBothDirections(
      wrapped(
        <TeacherCard
          card={{ ...card, match: { length: 'أحمد'.length } }}
          zone="Africa/Cairo"
          onPress={() => undefined}
        />,
      ),
      async (_rendered, direction) => {
        const whole = titled(direction, 'male', 'أحمد المصري');
        expect(screen.getByText(whole)).toBeTruthy();
        expect(screen.getByText('أحمد')).toBeTruthy();
      },
    );
  });

  it('offers the riwaya as one dropdown row opening a menu, applied on «عرض النتائج»', async () => {
    mockApi.api.discovery.filters.query.mockResolvedValue({ riwayat: [HAFS, WARSH] });
    const onApply = jest.fn();
    await inBothDirections(
      wrapped(
        <DiscoveryFilter
          applied={{}}
          track="recitation"
          onApply={onApply}
          onClose={() => undefined}
        />,
      ),
      async (_rendered, direction) => {
        const row = await screen.findByRole('button', {
          name: said(direction, 'student.discovery.filter.riwayaOnly'),
        });
        expect(row.props.accessibilityValue).toMatchObject({
          text: said(direction, 'student.discovery.all'),
        });
        // No chip group any more.
        expect(screen.queryByText(direction === 'rtl' ? HAFS.nameAr : HAFS.nameEn)).toBeNull();
        await fireEvent.press(row);
        await fireEvent.press(
          await screen.findByRole('menuitem', {
            name: direction === 'rtl' ? WARSH.nameAr : WARSH.nameEn,
          }),
        );
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'student.discovery.filter.apply') }),
        );
      },
    );
    expect(onApply).toHaveBeenCalledWith({ riwaya: WARSH });
  });

  it('says «اختيار مسار آخر» when the filters match nobody', async () => {
    expect(translate('ar', 'student.discovery.empty.text')).toBe(
      'جرّب إزالة فلتر أو اختيار مسار آخر.',
    );
    await inBothDirections(
      wrapped(<DiscoveryEmpty onClearFilters={() => undefined} />),
      (_r, direction) => {
        expect(screen.getByText(said(direction, 'student.discovery.empty.text'))).toBeTruthy();
      },
    );
  });
});
