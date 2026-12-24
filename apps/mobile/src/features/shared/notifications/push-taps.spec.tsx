// 002:T226 (decision 13; M13): a tapped push opens its screen. One listener for a warm start
// (`addNotificationResponseReceivedListener`) and the last response for a cold start
// (`getLastNotificationResponseAsync`); the push carries the notification's ids only (R-HONEST-5),
// so its kind is read from the centre's list and its screen from `targetOf`. A push not listed opens the
// session it names; a kind the app does not know, or one that names no session, opens the notification
// centre. A response is opened once.
import type { NotificationItem } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { fakeApi } from '../__tests__/api-double';
import { type PushTaps, usePushTaps } from './push-taps';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (route: unknown) => mockPush(route) } }));

interface Response {
  readonly notification: {
    readonly request: { readonly identifier: string; readonly content: { readonly data: unknown } };
  };
}
let mockLast: Response | null = null;
const mockListeners = new Set<(response: Response) => void>();
jest.mock('expo-notifications', () => ({
  getLastNotificationResponseAsync: () => Promise.resolve(mockLast),
  addNotificationResponseReceivedListener: (listener: (response: Response) => void) => {
    mockListeners.add(listener);
    return { remove: () => mockListeners.delete(listener) };
  },
}));

const SESSION = '0193a6f0-0000-7000-8000-0000000000c1';
const ENROLLMENT = '0193a6f0-0000-7000-8000-0000000000e1';
const STUDENT: PushTaps = {
  targets: {
    session: '/(student)/sessions/[id]',
    enrollment: '/(student)/enrollments/[id]',
    failedPayment: '/(student)/checkout/failed',
  },
  centre: '/(student)/notifications',
};

let counter = 0;
/** A notification of `kind`, listed by the centre, and its push's tap; each tap its own identifier. */
function tapOf(kind: string, of: Partial<NotificationItem> = {}) {
  counter += 1;
  const notificationId = `0193a6f0-0000-7000-8000-${String(counter).padStart(12, '0')}`;
  const item: NotificationItem = {
    notificationId,
    kind,
    group: 'today',
    read: false,
    createdAt: '2026-12-18T10:00:00.000Z',
    ...of,
  };
  const response: Response = {
    notification: {
      request: {
        identifier: `push-${counter}`,
        content: { data: { notificationId, ...of } },
      },
    },
  };
  return { item, response };
}

function listing(...items: NotificationItem[]) {
  mockApi.api.notifications.list.query.mockResolvedValue({
    items,
    timezone: 'Africa/Cairo',
    answeredAt: '2026-12-18T10:00:00.000Z',
  });
}

let queries: QueryClient;
const wrapper = ({ children }: { readonly children: ReactNode }) => (
  <QueryClientProvider client={queries}>{children}</QueryClientProvider>
);

/** A warm start: the app running, the push tapped. */
async function tap(response: Response) {
  await act(async () => {
    for (const listener of mockListeners) listener(response);
    await Promise.resolve();
  });
}

beforeEach(() => {
  mockApi = fakeApi();
  mockPush.mockReset();
  mockLast = null;
  mockListeners.clear();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  queries.clear();
});

describe('usePushTaps (002:T226)', () => {
  it('opens each known kind’s screen through targetOf, on a warm start', async () => {
    const reminder = tapOf('session_reminder', { sessionId: SESSION, enrollmentId: ENROLLMENT });
    const paid = tapOf('payment_confirmed', { enrollmentId: ENROLLMENT });
    listing(reminder.item, paid.item);
    await renderHook(() => usePushTaps(STUDENT), { wrapper });
    await tap(reminder.response);
    await waitFor(() =>
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/(student)/sessions/[id]',
        params: { id: SESSION },
      }),
    );
    await tap(paid.response);
    await waitFor(() =>
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/(student)/enrollments/[id]',
        params: { id: ENROLLMENT },
      }),
    );
  });

  // 005:T052 (SRS DEC-192).
  it('the push that the teacher waits, which the centre never lists, opens the session', async () => {
    const session = { pathname: '/(student)/sessions/[id]', params: { id: SESSION } };
    listing();
    await renderHook(() => usePushTaps(STUDENT), { wrapper });
    await tap(tapOf('session_teacher_waiting', { sessionId: SESSION }).response);
    await waitFor(() => expect(mockPush).toHaveBeenLastCalledWith(session));
    mockPush.mockReset();
    mockApi.api.notifications.list.query.mockRejectedValue(new Error('unread'));
    await tap(tapOf('session_teacher_waiting', { sessionId: SESSION }).response);
    await waitFor(() => expect(mockPush).toHaveBeenLastCalledWith(session));
  });

  // 006:T079 (SRS DEC-183).
  it('the teacher’s two of an awaited offer open its page', async () => {
    const teacher: PushTaps = {
      targets: {
        session: '/(teacher)/sessions/[id]',
        offer: '/(teacher)/students/[enrollmentId]/offer',
      },
      centre: '/(teacher)/notifications',
    };
    const asked = tapOf('programme_offer_requested', { enrollmentId: ENROLLMENT });
    const late = tapOf('programme_offer_late', { enrollmentId: ENROLLMENT });
    listing(asked.item, late.item);
    await renderHook(() => usePushTaps(teacher), { wrapper });
    for (const [index, { response }] of [asked, late].entries()) {
      await tap(response);
      await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(index + 1));
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/(teacher)/students/[enrollmentId]/offer',
        params: { enrollmentId: ENROLLMENT },
      });
    }
  });

  // 005:T054 (SRS DEC-201).
  it('a weekly-time request opens the enrollment for either role, an opened renewal the student’s', async () => {
    const teacher: PushTaps = {
      targets: {
        session: '/(teacher)/sessions/[id]',
        timeRequest: '/(teacher)/students/[enrollmentId]',
      },
      centre: '/(teacher)/notifications',
    };
    const asked = tapOf('time_request_received', { enrollmentId: ENROLLMENT });
    const renewal = tapOf('renewal_opened', { enrollmentId: ENROLLMENT });
    listing(asked.item, renewal.item);
    const { unmount } = await renderHook(() => usePushTaps(teacher), { wrapper });
    await tap(asked.response);
    await waitFor(() =>
      expect(mockPush).toHaveBeenLastCalledWith({
        pathname: '/(teacher)/students/[enrollmentId]',
        params: { enrollmentId: ENROLLMENT },
      }),
    );
    await unmount();
    const again = tapOf('time_request_received', { enrollmentId: ENROLLMENT });
    listing(again.item, renewal.item);
    await renderHook(() => usePushTaps(STUDENT), { wrapper });
    for (const { response } of [again, renewal]) {
      mockPush.mockReset();
      await tap(response);
      await waitFor(() =>
        expect(mockPush).toHaveBeenLastCalledWith({
          pathname: '/(student)/enrollments/[id]',
          params: { id: ENROLLMENT },
        }),
      );
    }
  });

  it('opens the push that started the app, on a cold start', async () => {
    const reminder = tapOf('session_reminder', { sessionId: SESSION });
    listing(reminder.item);
    mockLast = reminder.response;
    await renderHook(() => usePushTaps(STUDENT), { wrapper });
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/(student)/sessions/[id]',
        params: { id: SESSION },
      }),
    );
  });

  it('a failed payment’s push opens the page that pays it again, on a cold start (L2-5)', async () => {
    const refused = tapOf('payment_failed', { enrollmentId: ENROLLMENT });
    listing(refused.item);
    mockLast = refused.response;
    await renderHook(() => usePushTaps(STUDENT), { wrapper });
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/(student)/checkout/failed',
        params: { enrollmentId: ENROLLMENT, from: 'notification' },
      }),
    );
  });

  it('opens the notification centre for a kind it does not know, or one not listed with no session', async () => {
    const later = tapOf('a_later_kind', { sessionId: SESSION });
    const unlisted = tapOf('payment_confirmed', { enrollmentId: ENROLLMENT });
    listing(later.item);
    await renderHook(() => usePushTaps(STUDENT), { wrapper });
    await tap(later.response);
    await waitFor(() => expect(mockPush).toHaveBeenLastCalledWith({ pathname: STUDENT.centre }));
    mockPush.mockReset();
    await tap(unlisted.response);
    await waitFor(() => expect(mockPush).toHaveBeenLastCalledWith({ pathname: STUDENT.centre }));
  });

  it('opens the same response once: the cold start’s, its listener’s, and a remount’s', async () => {
    const reminder = tapOf('session_reminder', { sessionId: SESSION });
    listing(reminder.item);
    mockLast = reminder.response;
    const first = await renderHook(() => usePushTaps(STUDENT), { wrapper });
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    await tap(reminder.response);
    await first.unmount();
    await renderHook(() => usePushTaps(STUDENT), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it('listens to nothing while there is no role’s screen to open', async () => {
    const reminder = tapOf('session_reminder', { sessionId: SESSION });
    mockLast = reminder.response;
    await renderHook(() => usePushTaps(undefined), { wrapper });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockListeners.size).toBe(0);
    expect(mockPush).not.toHaveBeenCalled();
  });
});
