// T029 of specs/005-certification (FR-NOTIF-2, FR-632, FR-608, FR-619; SRS DEC-142): the notification
// centre on the phone. The bell, with its dot and its spoken state while anything is unread, hidden
// with the switch off; the page in «اليوم», «آخر 7 أيام» and «سابقًا», 20 a load, each v1.0 kind opening
// its screen and turning read, a kind this build does not know still listed, «تعليم الكل كمقروء» while
// something is unread, the empty page in each role's words, the page while the centre is off, and the bar
// while the phone's own notifications are off.
import type { NotificationItem, NotificationsListOutput, PublicConfig } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  focusManager,
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { AppState, type AppStateStatus, Linking } from 'react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { formatDate } from '../../../lib/formatters';
import { apiError, fakeApi } from '../__tests__/api-double';
import {
  NotificationBell,
  NotificationCentre,
  type NotificationTargets,
  UNREAD_COUNT_QUERY_KEY,
} from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

// The phone's own permission for notifications, on unless a case says otherwise.
const mockPermissions = jest.fn(async () => ({ granted: true }));
jest.mock('expo-notifications', () => ({ getPermissionsAsync: () => mockPermissions() }));
const mockAskForPush = jest.fn();
jest.mock('../push', () => ({ useAskForPush: (when: boolean) => mockAskForPush(when) }));

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (route: unknown) => mockPush(route), back: () => mockBack() },
}));

const CAIRO = 'Africa/Cairo';
const ANSWERED = '2026-12-15T10:00:00.000Z';
const ENROLLMENT = '0193a6f0-0000-7000-8000-0000000000e1';
const SESSION = '0193a6f0-0000-7000-8000-0000000000d1';
const ROUTE = '/(student)/notifications';
const STUDENT: NotificationTargets = {
  session: '/(student)/sessions/[id]',
  enrollment: '/(student)/enrollments/[id]',
  failedPayment: '/(student)/checkout/failed',
};
const TEACHER: NotificationTargets = {
  session: '/(teacher)/sessions/[id]',
  timeRequest: '/(teacher)/students/[enrollmentId]',
};

const idOf = (n: number) => `0193a6f0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const item = (n: number, over: Partial<NotificationItem> = {}): NotificationItem => ({
  notificationId: idOf(n),
  kind: 'session_reminder',
  group: 'today',
  read: false,
  createdAt: '2026-12-15T09:00:00.000Z',
  sessionId: SESSION,
  enrollmentId: ENROLLMENT,
  ...over,
});
const pageOf = (
  items: readonly NotificationItem[],
  nextCursor?: string,
): NotificationsListOutput => ({
  items: [...items],
  timezone: CAIRO,
  answeredAt: ANSWERED,
  ...(nextCursor === undefined ? {} : { nextCursor }),
});

const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
const calls = () => mockApi.api.notifications;
const lists = (...pages: NotificationsListOutput[]) => {
  for (const page of pages.slice(0, -1)) calls().list.query.mockResolvedValueOnce(page);
  calls().list.query.mockResolvedValue(pages.at(-1));
};
const unread = (count: number) => calls().unreadCount.query.mockResolvedValue({ unread: count });
const switchedOff = async () => {
  const config = await mockApi.value.client.publicConfig();
  mockApi.value.client.publicConfig.mockResolvedValue({
    ...config,
    notificationCentre: false,
  } as PublicConfig);
};
const featureOff = () => apiError('CONFLICT', [{ path: 'cause', code: 'feature_off' }]);

let queries: QueryClient;
const within = (ui: ReactElement) => (
  <QueryClientProvider client={queries}>{ui}</QueryClientProvider>
);
const bell = () => within(<NotificationBell route={ROUTE} />);
const centre = (viewer: 'student' | 'teacher' = 'student') =>
  within(<NotificationCentre viewer={viewer} targets={viewer === 'student' ? STUDENT : TEACHER} />);
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));

beforeEach(() => {
  mockApi = fakeApi();
  mockPush.mockReset();
  mockBack.mockReset();
  mockAskForPush.mockReset();
  mockPermissions.mockReset();
  mockPermissions.mockResolvedValue({ granted: true });
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.mount();
});
afterEach(async () => {
  await cleanup();
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
  queries.unmount();
  queries.clear();
});

describe('the bell (005:T029)', () => {
  it('opens the page, and says so while nothing is unread', async () => {
    unread(0);
    await renderIn('rtl', bell());
    await waitFor(() => expect(calls().unreadCount.query).toHaveBeenCalledWith({}));
    await fireEvent.press(screen.getByLabelText(ar('common.a11y.notifications')));
    expect(mockPush).toHaveBeenCalledWith(ROUTE);
    expect(screen.queryByLabelText(ar('common.a11y.notificationsUnread'))).toBeNull();
  });

  it('says something is unread while the count is over 0', async () => {
    unread(2);
    await inBothDirections(bell, async (_rendered, direction) => {
      const label = translate(direction === 'rtl' ? 'ar' : 'en', 'common.a11y.notificationsUnread');
      expect(await screen.findByLabelText(label)).toBeTruthy();
    });
  });

  it('reads the count again when the app returns to the foreground', async () => {
    unread(0);
    await renderIn('rtl', bell());
    await waitFor(() => expect(calls().unreadCount.query).toHaveBeenCalledTimes(1));
    unread(1);
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(await screen.findByLabelText(ar('common.a11y.notificationsUnread'))).toBeTruthy();
  });

  it('is gone with the switch off, and the count is not read', async () => {
    await switchedOff();
    queries.setQueryData(['platform', 'publicConfig'], await mockApi.value.client.publicConfig());
    await renderIn('rtl', bell());
    await settle();
    expect(screen.queryByLabelText(ar('common.a11y.notifications'))).toBeNull();
    expect(calls().unreadCount.query).not.toHaveBeenCalled();
  });

  it('is gone once a read is refused because the switch went off', async () => {
    unread(1);
    await renderIn('rtl', bell());
    expect(await screen.findByLabelText(ar('common.a11y.notificationsUnread'))).toBeTruthy();
    calls().unreadCount.query.mockRejectedValue(featureOff());
    await act(
      async () => void (await queries.invalidateQueries({ queryKey: UNREAD_COUNT_QUERY_KEY })),
    );
    await waitFor(() => {
      expect(screen.queryByLabelText(ar('common.a11y.notificationsUnread'))).toBeNull();
      expect(screen.queryByLabelText(ar('common.a11y.notifications'))).toBeNull();
    });
  });

  it('stays, with no dot, when the count could not be read', async () => {
    calls().unreadCount.query.mockRejectedValue(apiError('INTERNAL'));
    await renderIn('rtl', bell());
    await settle();
    expect(screen.getByLabelText(ar('common.a11y.notifications'))).toBeTruthy();
  });
});

describe('the page (005:T029)', () => {
  const KINDS = [
    'session_reminder',
    'cancellation_requested',
    'cancellation_request_accepted',
    'cancellation_request_declined',
    'payment_confirmed',
    'payment_failed',
    'payment_expired',
  ] as const;

  it('draws the groups in order, each only when it holds a row', async () => {
    lists(
      pageOf([
        item(9),
        item(8, { group: 'last_7_days', createdAt: '2026-12-13T09:00:00.000Z', read: true }),
        item(7, { group: 'earlier', createdAt: '2026-12-07T09:00:00.000Z', read: true }),
      ]),
    );
    await inBothDirections(centre, async (_rendered, direction) => {
      const locale = direction === 'rtl' ? 'ar' : 'en';
      const said = (key: MessageKey, values?: MessageValues) => translate(locale, key, values);
      expect(await screen.findByText(said('notifications.groups.today'))).toBeTruthy();
      expect(screen.getByText(said('notifications.groups.last7Days'))).toBeTruthy();
      expect(screen.getByText(said('notifications.groups.earlier'))).toBeTruthy();
      expect(screen.getAllByText(said('notifications.push.session_reminder.title'))).toHaveLength(
        3,
      );
      // Today by how long ago, at the server's instant; before it by its date in the viewer's zone.
      expect(screen.getByText(said('notifications.centre.time.hours', { count: 1 }))).toBeTruthy();
      expect(screen.getByText(formatDate('2026-12-13T09:00:00.000Z', CAIRO, locale))).toBeTruthy();
    });

    await cleanup();
    queries.clear();
    lists(pageOf([item(9)]));
    await renderIn('rtl', centre());
    expect(await screen.findByText(ar('notifications.groups.today'))).toBeTruthy();
    expect(screen.queryByText(ar('notifications.groups.last7Days'))).toBeNull();
    expect(screen.queryByText(ar('notifications.groups.earlier'))).toBeNull();
  });

  it('says how long ago in minutes and «الآن» under a minute', async () => {
    lists(
      pageOf([
        item(3, { createdAt: '2026-12-15T09:59:40.000Z' }),
        item(2, { createdAt: '2026-12-15T09:45:00.000Z' }),
        item(1, { createdAt: '2026-12-15T06:30:00.000Z' }),
      ]),
    );
    await renderIn('rtl', centre());
    expect(await screen.findByText(ar('notifications.centre.time.now'))).toBeTruthy();
    expect(screen.getByText(ar('notifications.centre.time.minutes', { count: 15 }))).toBeTruthy();
    expect(screen.getByText(ar('notifications.centre.time.hours', { count: 3 }))).toBeTruthy();
  });

  it.each(KINDS)('a student’s %s opens its screen and turns read', async (kind) => {
    lists(pageOf([item(1, { kind })]));
    unread(0);
    calls().markRead.mutate.mockResolvedValue({ notificationId: idOf(1), readAt: ANSWERED });
    await renderIn('rtl', centre());
    expect(await screen.findByLabelText(ar('notifications.a11y.unread'))).toBeTruthy();

    await fireEvent.press(screen.getByText(ar(`notifications.push.${kind}.title`)));

    const payment = kind.startsWith('payment_');
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith(
      // L2-5 (deep review 3): a payment that failed opens the page that pays it again.
      kind === 'payment_failed'
        ? {
            pathname: '/(student)/checkout/failed',
            params: { enrollmentId: ENROLLMENT, from: 'notification' },
          }
        : {
            pathname: payment ? '/(student)/enrollments/[id]' : '/(student)/sessions/[id]',
            params: { id: payment ? ENROLLMENT : SESSION },
          },
    );
    await waitFor(() =>
      expect(calls().markRead.mutate).toHaveBeenCalledWith({ notificationId: idOf(1) }),
    );
    await waitFor(() =>
      expect(screen.queryByLabelText(ar('notifications.a11y.unread'))).toBeNull(),
    );
  });

  // 005:T048 (decisions 11, 29; M11): the two kinds T047 records name the enrollment only; each opens
  // the enrollment's page, where the ijazah request's name and the programme's offer are answered.
  it.each([
    ['certificate_name_requested', 'notifications.centre.kind.certificate_name_requested'],
    ['programme_offer_received', 'notifications.centre.kind.programme_offer_received'],
  ] as const)(
    'a student’s %s says its own words and opens the enrollment (005:T048)',
    async (kind, words) => {
      const { sessionId: _none, ...named } = item(1, { kind });
      lists(pageOf([named]));
      await inBothDirections(centre, async (_rendered, direction) => {
        const locale = direction === 'rtl' ? 'ar' : 'en';
        expect(await screen.findByText(translate(locale, `${words}.title`))).toBeTruthy();
        expect(screen.getByText(translate(locale, `${words}.body`))).toBeTruthy();
      });
      await cleanup();
      queries.clear();
      lists(pageOf([named]));
      await renderIn('rtl', centre());
      await fireEvent.press(await screen.findByText(ar(`${words}.title`)));
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/(student)/enrollments/[id]',
        params: { id: ENROLLMENT },
      });
    },
  );

  // 005:T054 (SRS DEC-201): a weekly-time request opens the enrollment it is about, for the role that
  // answers it; an opened renewal its new enrollment. Both name the enrollment only.
  it.each([
    ['student', 'time_request_received', '/(student)/enrollments/[id]', { id: ENROLLMENT }],
    [
      'teacher',
      'time_request_received',
      '/(teacher)/students/[enrollmentId]',
      { enrollmentId: ENROLLMENT },
    ],
    ['student', 'renewal_opened', '/(student)/enrollments/[id]', { id: ENROLLMENT }],
  ] as const)('a %s’s %s says its words in both languages and opens its page', async (...given) => {
    const [viewer, kind, pathname, params] = given;
    const { sessionId: _none, ...named } = item(1, { kind });
    lists(pageOf([named]));
    await inBothDirections(
      () => centre(viewer),
      async (_rendered, direction) => {
        const locale = direction === 'rtl' ? 'ar' : 'en';
        expect(
          await screen.findByText(translate(locale, `notifications.push.${kind}.title`)),
        ).toBeTruthy();
        expect(screen.getByText(translate(locale, `notifications.push.${kind}.body`))).toBeTruthy();
      },
    );
    await cleanup();
    queries.clear();
    lists(pageOf([named]));
    await renderIn('rtl', centre(viewer));
    await fireEvent.press(await screen.findByText(ar(`notifications.push.${kind}.title`)));
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({ pathname, params });
  });

  it('a teacher’s reminder and requests open the teacher’s session', async () => {
    lists(pageOf([item(1, { kind: 'cancellation_requested' })]));
    await renderIn('rtl', centre('teacher'));
    await fireEvent.press(
      await screen.findByText(ar('notifications.push.cancellation_requested.title')),
    );
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(teacher)/sessions/[id]',
      params: { id: SESSION },
    });
  });

  it('a row already read opens its screen and is not marked again', async () => {
    lists(pageOf([item(1, { read: true })]));
    await renderIn('rtl', centre());
    await fireEvent.press(await screen.findByText(ar('notifications.push.session_reminder.title')));
    await settle();
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(calls().markRead.mutate).not.toHaveBeenCalled();
  });

  it('a kind this build does not know, or a row with no id, is listed, turns read and opens nothing', async () => {
    const bare = {
      notificationId: idOf(2),
      group: 'today',
      read: false,
      createdAt: ANSWERED,
    } as const;
    lists(pageOf([item(3, { kind: 'ijazah_issued' }), { ...bare, kind: 'session_reminder' }]));
    calls().markRead.mutate.mockImplementation(async (input) => ({
      ...(input as object),
      readAt: ANSWERED,
    }));
    await renderIn('rtl', centre());
    await fireEvent.press(await screen.findByText(ar('notifications.centre.other.title')));
    await fireEvent.press(screen.getByText(ar('notifications.push.session_reminder.title')));
    await waitFor(() => expect(calls().markRead.mutate).toHaveBeenCalledTimes(2));
    expect(mockPush).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByLabelText(ar('notifications.a11y.unread'))).toBeNull(),
    );
  });

  it('a mark the server refused leaves what the server holds', async () => {
    lists(pageOf([item(1)]));
    calls().markRead.mutate.mockRejectedValue(apiError('NOT_FOUND'));
    await renderIn('rtl', centre());
    await fireEvent.press(await screen.findByText(ar('notifications.push.session_reminder.title')));
    await waitFor(() => expect(calls().list.query).toHaveBeenCalledTimes(2));
    expect(await screen.findByLabelText(ar('notifications.a11y.unread'))).toBeTruthy();
  });

  it('a mark made while the list is being read keeps its row read, and the list is read again', async () => {
    lists(pageOf([item(1)]));
    calls().markRead.mutate.mockResolvedValue({ notificationId: idOf(1), readAt: ANSWERED });
    await renderIn('rtl', centre());
    const row = await screen.findByText(ar('notifications.push.session_reminder.title'));
    let late: (page: NotificationsListOutput) => void = () => undefined;
    calls().list.query.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    calls().list.query.mockResolvedValue(
      pageOf([item(2, { kind: 'payment_failed' }), item(1, { read: true })]),
    );
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await fireEvent.press(row);
    await act(async () => late(pageOf([item(1)])));
    expect(await screen.findByText(ar('notifications.push.payment_failed.title'))).toBeTruthy();
    expect(screen.getAllByLabelText(ar('notifications.a11y.unread'))).toHaveLength(1);
  });

  it('«تعليم الكل كمقروء» turns every row read and the bell’s count to 0', async () => {
    lists(pageOf([item(2), item(1)]), pageOf([item(2, { read: true }), item(1, { read: true })]));
    unread(0);
    queries.setQueryData(UNREAD_COUNT_QUERY_KEY, { unread: 2 });
    calls().markAllRead.mutate.mockResolvedValue({ marked: 2 });
    await renderIn('rtl', centre());
    await fireEvent.press(await screen.findByText(ar('notifications.markAllRead')));
    await waitFor(() => expect(calls().markAllRead.mutate).toHaveBeenCalledWith({}));
    await waitFor(() =>
      expect(screen.queryByLabelText(ar('notifications.a11y.unread'))).toBeNull(),
    );
    expect(queries.getQueryData(UNREAD_COUNT_QUERY_KEY)).toEqual({ unread: 0 });
    // Nothing unread: nothing to mark.
    expect(screen.queryByText(ar('notifications.markAllRead'))).toBeNull();
  });

  it('offers it while only an older page holds what is unread, by the count', async () => {
    lists(pageOf([item(2, { read: true })], idOf(2)));
    unread(4);
    await renderIn('rtl', centre());
    expect(await screen.findByText(ar('notifications.markAllRead'))).toBeTruthy();
  });

  it('a refused «تعليم الكل كمقروء» is said and the rows stay unread', async () => {
    lists(pageOf([item(1)]));
    unread(1);
    calls().markAllRead.mutate.mockRejectedValue(apiError('INTERNAL'));
    await renderIn('rtl', centre());
    await fireEvent.press(await screen.findByText(ar('notifications.markAllRead')));
    expect(await screen.findByText(ar('common.action.retry'))).toBeTruthy();
    expect(await screen.findByLabelText(ar('notifications.a11y.unread'))).toBeTruthy();
  });

  it('loads the next page by its cursor, under the rows already drawn', async () => {
    const first = Array.from({ length: 20 }, (_, index) => item(40 - index));
    lists(pageOf(first, idOf(21)), pageOf([item(20, { kind: 'payment_failed' })]));
    await renderIn('rtl', centre());
    await fireEvent.press(await screen.findByText(ar('notifications.centre.more')));
    await waitFor(() => expect(calls().list.query).toHaveBeenLastCalledWith({ cursor: idOf(21) }));
    expect(await screen.findByText(ar('notifications.push.payment_failed.title'))).toBeTruthy();
    expect(screen.getAllByText(ar('notifications.push.session_reminder.title'))).toHaveLength(20);
    expect(screen.queryByText(ar('notifications.centre.more'))).toBeNull();
  });

  it.each([
    ['student', 'notifications.empty.text'],
    ['teacher', 'notifications.centre.emptyTeacher'],
  ] as const)('with nothing recorded, a %s reads the empty page', async (viewer, text) => {
    await renderIn('rtl', centre(viewer));
    expect(await screen.findByText(ar('notifications.empty.title'))).toBeTruthy();
    expect(screen.getByText(ar(text))).toBeTruthy();
    expect(screen.queryByText(ar('notifications.markAllRead'))).toBeNull();
  });

  it('a list that could not be read is said, with its retry', async () => {
    calls().list.query.mockRejectedValueOnce(apiError('INTERNAL'));
    await renderIn('rtl', centre());
    await fireEvent.press(await screen.findByText(ar('common.action.retry')));
    expect(await screen.findByText(ar('notifications.empty.title'))).toBeTruthy();
  });

  it('while the centre is off it says so, shows no row and goes back', async () => {
    calls().list.query.mockRejectedValue(featureOff());
    await renderIn('rtl', centre());
    expect(await screen.findByText(ar('notifications.centre.unavailable'))).toBeTruthy();
    expect(screen.queryByText(ar('common.action.retry'))).toBeNull();
    await fireEvent.press(screen.getByLabelText(ar('common.action.back')));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});

describe('the bar while this phone’s notifications are off (005:T029; the owner’s item 8)', () => {
  const title = () => screen.queryByText(ar('notifications.centre.phoneOff.title'));
  let listeners: ((state: AppStateStatus) => void)[];
  const comeBack = () =>
    act(async () => {
      for (const listener of listeners) listener('active');
    });

  beforeEach(() => {
    listeners = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      listeners.push(listener as (state: AppStateStatus) => void);
      return {
        remove: () => {
          listeners = listeners.filter((each) => each !== listener);
        },
      } as ReturnType<typeof AppState.addEventListener>;
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each(['student', 'teacher'] as const)(
    'a %s reads what will not arrive, above the rows, and opens the settings',
    async (viewer) => {
      const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
      openSettings.mockClear();
      mockPermissions.mockResolvedValue({ granted: false });
      lists(pageOf([item(1)]));
      await renderIn('rtl', centre(viewer));
      expect(await screen.findByText('الإشعارات متوقفة على هذا الهاتف')).toBeTruthy();
      expect(screen.getByText('لن تصلك تذكيرات حلقاتك ولا الطلبات التي تنتظر ردّك.')).toBeTruthy();
      expect(screen.getByText(ar('notifications.push.session_reminder.title'))).toBeTruthy();
      await fireEvent.press(screen.getByText('تفعيل من الإعدادات'));
      expect(openSettings).toHaveBeenCalledTimes(1);
    },
  );

  it('is drawn over the empty page too', async () => {
    mockPermissions.mockResolvedValue({ granted: false });
    await renderIn('rtl', centre());
    expect(await screen.findByText(ar('notifications.empty.title'))).toBeTruthy();
    expect(title()).toBeTruthy();
  });

  it('is absent while they are on, and nothing is asked', async () => {
    lists(pageOf([item(1)]));
    await renderIn('rtl', centre());
    expect(await screen.findByText(ar('notifications.push.session_reminder.title'))).toBeTruthy();
    await waitFor(() => expect(mockPermissions).toHaveBeenCalled());
    await settle();
    expect(title()).toBeNull();
    expect(mockAskForPush).not.toHaveBeenCalledWith(true);
  });

  it('goes on the return from the settings with them on, and the phone’s token is registered', async () => {
    mockPermissions.mockResolvedValue({ granted: false });
    lists(pageOf([item(1)]));
    await renderIn('rtl', centre());
    await waitFor(() => expect(title()).toBeTruthy());
    expect(mockAskForPush).not.toHaveBeenCalledWith(true);
    await comeBack();
    expect(title()).toBeTruthy();
    mockPermissions.mockResolvedValue({ granted: true });
    await comeBack();
    await waitFor(() => expect(title()).toBeNull());
    expect(mockAskForPush).toHaveBeenLastCalledWith(true);
  });

  it('comes when they are turned off behind the page', async () => {
    lists(pageOf([item(1)]));
    await renderIn('rtl', centre());
    await waitFor(() => expect(mockPermissions).toHaveBeenCalled());
    mockPermissions.mockResolvedValue({ granted: false });
    await comeBack();
    await waitFor(() => expect(title()).toBeTruthy());
  });

  it('says nothing when the phone does not answer', async () => {
    mockPermissions.mockRejectedValue(new Error('no native module'));
    lists(pageOf([item(1)]));
    await renderIn('rtl', centre());
    expect(await screen.findByText(ar('notifications.push.session_reminder.title'))).toBeTruthy();
    await settle();
    expect(title()).toBeNull();
  });
});
