// 002:T266 (PR #185 r1 M3, M9): a tab root stays in the pager, so a link that names what it shows is
// read each time it arrives, over the real router. The search opens on the track a home link names,
// the same one asked for again after the person chose another tab. «منتهية» and «السابقون» are the
// second half of their tab's own page: no page is added, whatever the presses; the tab bar stays;
// back leaves the ended half for the active one, then the tab; the old routes land on that half.
import type { MeOutput, StudentEnrollmentItem, TeacherStudentItem } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import type { ReactNode } from 'react';
import { BackHandler, Text } from 'react-native';

import { fakeApi } from '../features/shared/__tests__/api-double';
import { setLocale, translate } from '../i18n';
import { ME_QUERY_KEY } from '../lib/account';

const mockNone = 0;
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual<object>('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: mockNone, bottom: mockNone, left: mockNone, right: mockNone }),
}));
jest.mock('../features/teacher/application', () => ({ ApprovedOnce: () => null }));
let mockApi = fakeApi();
jest.mock('../lib/api', () => ({ useApi: () => mockApi.value }));

const ar = (key: Parameters<typeof translate>[1]) => translate('ar', key);
const stand = (name: string) => () => <Text>{name}</Text>;
const stack = () => <Stack screenOptions={{ headerShown: false }} />;

const student = {
  '(student)/_layout': stack,
  '(student)/(tabs)/_layout': require('../app/(student)/(tabs)/_layout').default,
  '(student)/(tabs)/index': stand('student home'),
  '(student)/(tabs)/discovery': require('../app/(student)/(tabs)/discovery').default,
  '(student)/(tabs)/enrollments': require('../app/(student)/(tabs)/enrollments').default,
  '(student)/(tabs)/account': stand('student account'),
  '(student)/enrollments/[id]': stand('one enrollment'),
  '(student)/enrollments/ended': require('../app/(student)/enrollments/ended').default,
};
const teacher = {
  '(teacher)/_layout': stack,
  '(teacher)/(tabs)/_layout': require('../app/(teacher)/(tabs)/_layout').default,
  '(teacher)/(tabs)/index': stand('today'),
  '(teacher)/(tabs)/students': require('../app/(teacher)/(tabs)/students').default,
  '(teacher)/(tabs)/availability': stand('availability'),
  '(teacher)/(tabs)/dues': stand('dues'),
  '(teacher)/(tabs)/account': stand('teacher account'),
  '(teacher)/students/[enrollmentId]': stand('one student'),
  '(teacher)/students/ended': require('../app/(teacher)/students/ended').default,
};

const me: MeOutput = {
  userId: '0193a6f0-0000-7000-8000-000000000001',
  role: 'student',
  displayName: 'خالد',
  email: 'khaled@example.com',
  gender: 'male',
  dateOfBirth: '2004-03-12',
  preferredLanguage: 'ar',
  timezone: 'Africa/Cairo',
  signInMethod: 'google',
  memberSince: '2026-02-02T09:00:00Z',
  accountStatus: 'active',
  landing: 'student_home',
};
const summary = {
  subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ', nameEn: 'Quran' },
  track: 'recitation',
  sessionCount: 8,
  sessionDurationMinutes: 45,
} as const;
const counts = { paused: false, upcoming: 0, completed: 3, remaining: 5 };
const enrollment = (
  id: string,
  displayName: string,
  status: StudentEnrollmentItem['status'],
): StudentEnrollmentItem => ({
  enrollmentId: `0193a6f0-0000-7000-8000-0000000000${id}`,
  teacher: {
    teacherId: '0193a6f0-0000-7000-8000-0000000000d1',
    displayName,
    displayNameOrNull: displayName,
    deleted: false,
  },
  summary,
  status,
  ...counts,
});
const taught = (
  id: string,
  displayName: string,
  status: TeacherStudentItem['status'],
): TeacherStudentItem => ({
  enrollmentId: `0193a6f0-0000-7000-8000-0000000000${id}`,
  student: {
    studentId: '0193a6f0-0000-7000-8000-0000000000b9',
    displayName,
    displayNameOrNull: displayName,
    deleted: false,
  },
  summary,
  status,
  ...counts,
});
const RUNNING = 'الشيخ أحمد';
const PAST = 'الشيخ يوسف';
const tabOf = (input: unknown) => (input as { tab: string }).tab;

let queries: QueryClient;
const wrapper = ({ children }: { readonly children: ReactNode }) => (
  <QueryClientProvider client={queries}>{children}</QueryClientProvider>
);
const openAt = (routes: Record<string, () => ReactNode>, initialUrl: string) =>
  renderRouter(routes as never, { initialUrl, wrapper });

const tab = (name: string | RegExp) => screen.getByRole('tab', { name });
const selected = (name: string | RegExp) =>
  Boolean(tab(name).props['accessibilityState']?.selected);

/** The device's back key: the newest listener that takes it. */
const listeners: Parameters<typeof BackHandler.addEventListener>[1][] = [];
const pressBack = () =>
  act(async () => {
    [...listeners]
      .reverse()
      .some((listener) => listener({ type: 'hardwareBackPress', timeStamp: 0 }) === true);
  });

interface Route {
  readonly name: string;
  readonly state?: { readonly routes: readonly Route[] };
}
const flat = (routes: readonly Route[]): readonly Route[] =>
  routes.flatMap((route) => [route, ...flat(route.state?.routes ?? [])]);

/** The pages of the role's stack: 1 while the tabs stand alone. */
const pagesOf = () =>
  flat(
    (screen as unknown as { getRouterState(): { routes: readonly Route[] } }).getRouterState()
      .routes,
  ).find(({ name }) => name === '(student)' || name === '(teacher)')?.state?.routes.length;

beforeEach(() => {
  listeners.length = 0;
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    listeners.push(handler);
    return { remove: () => void listeners.splice(listeners.indexOf(handler), 1) };
  });
  setLocale('ar');
  onlineManager.setOnline(true);
  mockApi = fakeApi();
  mockApi.api.discovery.browse.query.mockResolvedValue({
    trackTabs: [
      { track: null, count: 3 },
      { track: 'ijazah_track', count: 2 },
      { track: 'recitation', count: 7 },
    ],
    cards: [],
  });
  mockApi.api.discovery.filters.query.mockResolvedValue({ riwayas: [], riwayat: [] });
  mockApi.api.enrollments.list.query.mockImplementation(async (input) => ({
    items:
      tabOf(input) === 'ended'
        ? [enrollment('e2', PAST, 'cancelled')]
        : [enrollment('e1', RUNNING, 'confirmed')],
  }));
  mockApi.api.teacher.students.list.query.mockImplementation(async (input) => ({
    items:
      tabOf(input) === 'ended'
        ? [taught('e2', 'يوسف', 'cancelled')]
        : [taught('e1', 'أحمد', 'confirmed')],
  }));
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('the search opens on the track a link names, each time it arrives (M9)', () => {
  const IJAZAH = /^مسار الإجازة/;
  const RECITATION = /^مسار الحفظ/;
  const link = (track: string) =>
    act(async () =>
      router.navigate({ pathname: '/(student)/(tabs)/discovery', params: { track } }),
    );

  it('follows the second link, and the same one again after a tab chosen by hand', async () => {
    await openAt(student, '/(student)/(tabs)');
    await link('ijazah_track');
    await waitFor(() => expect(selected(IJAZAH)).toBe(true));
    await act(async () => router.back());
    await link('recitation');
    await waitFor(() => expect(selected(RECITATION)).toBe(true));
    await fireEvent.press(tab(IJAZAH));
    await waitFor(() => expect(selected(IJAZAH)).toBe(true));
    await act(async () => router.back());
    await link('recitation');
    await waitFor(() => expect(selected(RECITATION)).toBe(true));
  }, 20000);
});

describe('«منتهية» is a half of «اشتراكاتي» (M3)', () => {
  const ACTIVE = () => ar('student.enrollments.tabs.active');
  const ENDED = () => ar('student.enrollments.tabs.ended');

  it('changes in place, the tab bar kept, no page added per press', async () => {
    await openAt(student, '/(student)/(tabs)/enrollments');
    expect(await screen.findByText(RUNNING)).toBeTruthy();
    for (let press = 0; press < 3; press += 1) {
      await fireEvent.press(tab(ENDED()));
      expect(await screen.findByText(PAST)).toBeTruthy();
      expect(screen.queryByText(RUNNING)).toBeNull();
      expect(screen.getByRole('tab', { name: /البحث/ })).toBeTruthy();
      await fireEvent.press(tab(ACTIVE()));
      expect(await screen.findByText(RUNNING)).toBeTruthy();
      expect(screen.queryByText(PAST)).toBeNull();
    }
    expect(pagesOf()).toBe(1);
  }, 20000);

  it('back leaves the ended half for the active one, and a page over it closes first', async () => {
    await openAt(student, '/(student)/(tabs)/enrollments');
    expect(await screen.findByText(RUNNING)).toBeTruthy();
    await fireEvent.press(tab(ENDED()));
    await fireEvent.press(await screen.findByText(PAST));
    expect(await screen.findByText('one enrollment')).toBeTruthy();
    await pressBack();
    expect(await screen.findByText(PAST)).toBeTruthy();
    await pressBack();
    expect(await screen.findByText(RUNNING)).toBeTruthy();
    expect(screen.queryByText(PAST)).toBeNull();
  }, 20000);

  it('the old route lands on the ended half, from a page over the tabs and cold', async () => {
    await openAt(student, '/(student)/(tabs)');
    await act(async () => router.push('/(student)/enrollments/ended'));
    expect(await screen.findByText(PAST)).toBeTruthy();
    expect(screen.getByRole('tab', { name: /البحث/ })).toBeTruthy();
    expect(pagesOf()).toBe(1);
    // The active half chosen by hand, then the link again.
    await fireEvent.press(tab(ACTIVE()));
    await act(async () => router.push('/(student)/enrollments/ended'));
    expect(await screen.findByText(PAST)).toBeTruthy();
    expect(pagesOf()).toBe(1);
  }, 20000);

  it('the old route opened first of all', async () => {
    await openAt(student, '/(student)/enrollments/ended');
    expect(await screen.findByText(PAST)).toBeTruthy();
    expect(selected(ENDED())).toBe(true);
  }, 20000);
});

describe('«السابقون» is a half of «طلابي» (M3)', () => {
  const ACTIVE = () => ar('teacher.students.tabs.active');
  const ENDED = () => ar('teacher.students.tabs.ended');

  it('changes in place, the tab bar kept; back returns to the active half', async () => {
    await openAt(teacher, '/(teacher)/(tabs)/students');
    expect(await screen.findByText('أحمد')).toBeTruthy();
    await fireEvent.press(tab(ENDED()));
    expect(await screen.findByText('يوسف')).toBeTruthy();
    expect(screen.queryByText('أحمد')).toBeNull();
    expect(screen.getByRole('tab', { name: /مواعيدي/ })).toBeTruthy();
    await fireEvent.press(tab(ACTIVE()));
    await fireEvent.press(tab(ENDED()));
    expect(await screen.findByText('يوسف')).toBeTruthy();
    expect(pagesOf()).toBe(1);
    await pressBack();
    expect(await screen.findByText('أحمد')).toBeTruthy();
  }, 20000);

  it('the old route lands on the ended half', async () => {
    await openAt(teacher, '/(teacher)/(tabs)');
    await act(async () => router.push('/(teacher)/students/ended'));
    expect(await screen.findByText('يوسف')).toBeTruthy();
    expect(pagesOf()).toBe(1);
  }, 20000);
});
