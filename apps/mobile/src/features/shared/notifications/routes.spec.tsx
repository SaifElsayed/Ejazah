// T029 of specs/005-certification: the two role pages the bells push, over the real route modules: each
// hands the centre its own role's screens, and each group's Stack draws its page inside the device's
// insets, as its other pushed screens, keeping the Stack's own transition (002:T214).
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import StudentLayout from '../../../app/(student)/_layout';
import StudentRoute from '../../../app/(student)/notifications';
import TeacherLayout from '../../../app/(teacher)/_layout';
import TeacherRoute from '../../../app/(teacher)/notifications';
import { renderIn } from '../../../design/primitives/__tests__/harness';
import { translate } from '../../../i18n';
import { fakeApi } from '../__tests__/api-double';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-notifications', () => ({ getPermissionsAsync: async () => ({ granted: true }) }));
const mockPush = jest.fn();
/** What each layout gave its named screens. */
const mockScreens = new Map<string, object>();
jest.mock('expo-router', () => {
  const Stack = ({ children }: { readonly children?: ReactNode }) => children ?? null;
  Stack.Screen = (props: { readonly name: string; readonly options?: object }) => {
    mockScreens.set(props.name, props.options ?? {});
    return null;
  };
  return { Stack, router: { push: (route: unknown) => mockPush(route) } };
});
const mockNone = 0;
const mockInsets = { top: 24, bottom: 16, left: mockNone, right: mockNone };
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual<object>('react-native-safe-area-context'),
  useSafeAreaInsets: () => mockInsets,
}));

const ID = '0193a6f0-0000-7000-8000-0000000000d1';
const ENROLLMENT = '0193a6f0-0000-7000-8000-0000000000e1';
const rows = ['session_reminder', 'payment_confirmed'].map((kind, index) => ({
  notificationId: `0193a6f0-0000-7000-8000-00000000000${index}`,
  kind,
  group: 'today',
  read: true,
  createdAt: '2026-12-15T09:00:00.000Z',
  sessionId: ID,
  enrollmentId: ENROLLMENT,
}));

let queries: QueryClient;
beforeEach(() => {
  mockApi = fakeApi();
  mockPush.mockReset();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockApi.api.notifications.list.query.mockResolvedValue({
    items: rows,
    timezone: 'Africa/Cairo',
    answeredAt: '2026-12-15T10:00:00.000Z',
  });
});
afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('the notifications routes (005:T029)', () => {
  it.each([
    ['student', StudentRoute, 2],
    ['teacher', TeacherRoute, 1],
  ] as const)('the %s’s page opens the %s’s own screens', async (role, Route, opened) => {
    await renderIn(
      'rtl',
      <QueryClientProvider client={queries}>
        <Route />
      </QueryClientProvider>,
    );
    await fireEvent.press(
      await screen.findByText(translate('ar', 'notifications.push.session_reminder.title')),
    );
    await fireEvent.press(
      screen.getByText(translate('ar', 'notifications.push.payment_confirmed.title')),
    );
    expect(mockPush).toHaveBeenCalledTimes(opened);
    expect(mockPush).toHaveBeenNthCalledWith(1, {
      pathname: `/(${role})/sessions/[id]`,
      params: { id: ID },
    });
    if (role === 'student') {
      expect(mockPush).toHaveBeenNthCalledWith(2, {
        pathname: '/(student)/enrollments/[id]',
        params: { id: ENROLLMENT },
      });
    }
  });

  // 005:T054 (SRS DEC-201): a weekly-time request opens the enrollment it is on, for the role.
  it.each([
    [StudentRoute, '/(student)/enrollments/[id]', { id: ENROLLMENT }],
    [TeacherRoute, '/(teacher)/students/[enrollmentId]', { enrollmentId: ENROLLMENT }],
  ] as const)(
    'a weekly-time request opens its enrollment (%#)',
    async (Route, pathname, params) => {
      mockApi.api.notifications.list.query.mockResolvedValue({
        items: [{ ...rows[0]!, kind: 'time_request_received' }],
        timezone: 'Africa/Cairo',
        answeredAt: '2026-12-15T10:00:00.000Z',
      });
      await renderIn(
        'rtl',
        <QueryClientProvider client={queries}>
          <Route />
        </QueryClientProvider>,
      );
      await fireEvent.press(
        await screen.findByText(translate('ar', 'notifications.push.time_request_received.title')),
      );
      expect(mockPush).toHaveBeenCalledWith({ pathname, params });
    },
  );

  it.each([
    ['student', StudentLayout],
    ['teacher', TeacherLayout],
  ] as const)('the %s’s page is drawn inside the device’s insets', async (_role, Layout) => {
    mockScreens.clear();
    await render(<Layout />);
    await act(async () => undefined);
    // No animation of its own: it moves as the Stack's other pushed screens do.
    expect(mockScreens.get('notifications')).toEqual({
      contentStyle: { paddingTop: mockInsets.top, paddingBottom: mockInsets.bottom },
    });
  });
});
