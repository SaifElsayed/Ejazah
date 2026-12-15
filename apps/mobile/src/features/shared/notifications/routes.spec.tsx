// T029 of specs/005-certification: the two role pages the bells push, over the real route modules: each
// hands the centre its own role's screens.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen } from '@testing-library/react-native';

import StudentRoute from '../../../app/(student)/notifications';
import TeacherRoute from '../../../app/(teacher)/notifications';
import { renderIn } from '../../../design/primitives/__tests__/harness';
import { translate } from '../../../i18n';
import { fakeApi } from '../__tests__/api-double';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-notifications', () => ({ getPermissionsAsync: async () => ({ granted: true }) }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (route: unknown) => mockPush(route) } }));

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
});
