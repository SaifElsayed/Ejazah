// T046 (FR-380 to FR-382, FR-386; screens.md §5): the checkout's outcomes on the phone, in both
// languages. `Processing` reads `checkout.status` every `processingPollSeconds` of the public
// configuration and leaves for the outcome the server reports; with no confirmation by
// `confirmationTimeoutSeconds` it releases the student (`ProcessingDelayed`), stops its schedule
// and reads again only on a return to the foreground (FR-383). `PaymentSuccess` draws only on the
// server's `confirmed` (R-HONEST-1): the receipt, the order reference, the amount, the sessions and
// the first session moved, said plainly. `PaymentFailed` retries on the same hold through the
// hosted page; `PaymentSlotUnavailable` says the booking was cancelled. Each case waits for the
// loaded content itself (`findBy*`) before reading it; the schedule runs on Jest's fake timers.
// T065 of specs/004-sessions: a read refused `RATE_LIMITED` says when to try again on every outcome.
import type { CheckoutStatusOutput, EnrollmentSession, MeOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  focusManager,
  onlineManager,
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type Locale, type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import {
  formatCalendarDate,
  formatDate,
  formatMoney,
  formatTime,
  formatWeekday,
  formatWeekdayDate,
  weekdayIn,
} from '../../../lib/formatters';
import { apiError, CHECKOUT_POLLING, fakeApi } from '../../shared/__tests__/api-double';
import { PaymentFailed, PaymentSlotUnavailable, PaymentSuccess, Processing } from './index';
import { checkoutStatusQueryKey } from './outcome-api';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockReplace = jest.fn();
const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: {
    replace: (route: unknown) => mockReplace(route),
    push: (route: unknown) => mockPush(route),
    navigate: (route: unknown) => mockPush(route),
  },
  useLocalSearchParams: () => mockParams,
}));

const mockOpenAuthSession = jest.fn(async (_url: string, _redirect: string) => ({
  type: 'dismiss',
}));
jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: (url: string, redirect: string) => mockOpenAuthSession(url, redirect),
}));

let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `retry-key-${++mockKey}` }));

type Direction = 'rtl' | 'ltr';

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const TEACHER_ID = '0193a6f0-0000-7000-8000-0000000000d1';
const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };
const REFERENCE = 'IJZ-7Q4K2M';
/** The reference as the screen writes it: a left-to-right run, isolated (`Text`'s `ltr`). */
const REFERENCE_RUN = `\u2066${REFERENCE}\u2069`;
const CHECKOUT_URL = 'https://pay.ijazah.test/checkout/order-2';

/** The slot is in Cairo's zone; the student lives in Riyadh, an hour ahead. */
const SLOT_ZONE = 'Africa/Cairo';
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

const summary: CheckoutStatusOutput['summary'] = {
  teacher: { teacherId: TEACHER_ID, displayName: 'الشيخ أحمد المصري' },
  subject: QURAN,
  track: 'recitation',
  sessionCount: 8,
  sessionDurationMinutes: 45,
  price_piasters: 120_000,
  // 006:T075: Egypt's summary carries its price in pounds, the student's own currency.
  price: { currency: 'EGP', amount_minor: 120_000 },
};

/** Eight Thursdays at 20:00 in Cairo (UTC+2 in November and December 2026). */
const WEEKS = [
  ['2026-11-12', '2026-11-12T18:00:00Z', '2026-11-12T18:45:00Z'],
  ['2026-11-19', '2026-11-19T18:00:00Z', '2026-11-19T18:45:00Z'],
  ['2026-11-26', '2026-11-26T18:00:00Z', '2026-11-26T18:45:00Z'],
  ['2026-12-03', '2026-12-03T18:00:00Z', '2026-12-03T18:45:00Z'],
  ['2026-12-10', '2026-12-10T18:00:00Z', '2026-12-10T18:45:00Z'],
  ['2026-12-17', '2026-12-17T18:00:00Z', '2026-12-17T18:45:00Z'],
  ['2026-12-24', '2026-12-24T18:00:00Z', '2026-12-24T18:45:00Z'],
  ['2026-12-31', '2026-12-31T18:00:00Z', '2026-12-31T18:45:00Z'],
] as const;
const sessions: EnrollmentSession[] = WEEKS.map(([localDate, startsAt, endsAt], index) => ({
  sequenceNumber: index + 1,
  localDate,
  startTimeLocal: '20:00',
  timezone: SLOT_ZONE,
  startsAt,
  endsAt,
}));

const pending: CheckoutStatusOutput = {
  status: 'pending_payment',
  lastOrder: { status: 'created', reference: REFERENCE },
  summary,
};
const confirmed: CheckoutStatusOutput = {
  status: 'confirmed',
  lastOrder: { status: 'paid', reference: REFERENCE },
  summary,
  sessions,
};
const failed: CheckoutStatusOutput = {
  status: 'pending_payment',
  lastOrder: { status: 'failed', reference: REFERENCE },
  summary,
};
const slotUnavailable: CheckoutStatusOutput = {
  status: 'cancelled',
  cancellationReason: 'slot_unavailable',
  lastOrder: { status: 'paid', reference: REFERENCE },
  summary,
};

const route = (screenName: string) => ({
  pathname: `/(student)/checkout/${screenName}`,
  params: { enrollmentId: ENROLLMENT_ID },
});
const ENROLLMENTS = '/(student)/(tabs)/enrollments';

const localeOf = (direction: Direction): Locale => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
const named = (direction: Direction) => (direction === 'rtl' ? QURAN.nameAr : QURAN.nameEn);
const pounds = (direction: Direction) =>
  formatMoney({ currency: 'EGP', amount_minor: summary.price_piasters }, localeOf(direction));
const packageShort = (direction: Direction) =>
  // 003:T135 (rule d): a recitation package is named by its track, never by its subject.
  said(direction, 'common.format.packageShort', {
    subject: said(direction, 'student.discovery.tabs.recitation'),
    count: 8,
  });

/** A `RATE_LIMITED` refusal, with the seconds until its window ends (T065 of specs/004-sessions). */
const rateLimited = (seconds: string) =>
  apiError('RATE_LIMITED', [{ path: 'retryAfterSeconds', code: seconds }]);
/** The banner after a `RATE_LIMITED` read: when to try again, never the generic words (T065). */
async function saysTryAgainIn(direction: Direction, count: number): Promise<void> {
  expect(
    await screen.findByText(said(direction, 'common.state.rateLimitedIn', { count })),
  ).toBeTruthy();
  expect(screen.queryByText(said(direction, 'common.state.loadError'))).toBeNull();
}

/** `usePublicConfig`'s key (`outcome-api.ts`). */
const PUBLIC_CONFIG_QUERY_KEY = ['platform', 'publicConfig'] as const;

const statusCalls = () => mockApi.api.checkout.status.query.mock.calls.length;

let queries: QueryClient;
const within = (ui: ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui}</QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockReplace.mockReset();
  mockPush.mockReset();
  mockOpenAuthSession.mockClear();
  mockKey = 0;
  mockParams = { enrollmentId: ENROLLMENT_ID };
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});
afterEach(() => {
  // The cache's collection timers would keep Jest from exiting.
  queries.clear();
  jest.useRealTimers();
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
});

/** Advances the fake clock by `ms` and lets the reads it starts settle. */
async function elapse(ms: number): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

describe('Processing', () => {
  it('says the payment is completing, with the package and the amount', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue(pending);
    await inBothDirections(within(<Processing />), async (_rendered, direction) => {
      const line = said(direction, 'student.checkoutProcessing.summary', {
        package: packageShort(direction),
        amount: pounds(direction),
      });
      expect(await screen.findByText(line)).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.checkoutProcessing.title'))).toBeTruthy();
    });
    expect(mockApi.api.checkout.status.query).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
    });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('reads checkout.status every processingPollSeconds and opens success only on the server’s confirmed', async () => {
    jest.useFakeTimers();
    mockApi.api.checkout.status.query.mockResolvedValue(pending);
    await renderIn('rtl', within(<Processing />)());
    expect(await screen.findByText(ar('student.checkoutProcessing.title'))).toBeTruthy();
    expect(statusCalls()).toBe(1);
    await elapse(1_900);
    expect(statusCalls()).toBe(1);
    await elapse(100);
    expect(statusCalls()).toBe(2);
    await elapse(2_000);
    expect(statusCalls()).toBe(3);
    expect(mockReplace).not.toHaveBeenCalled();

    mockApi.api.checkout.status.query.mockResolvedValue(confirmed);
    await elapse(2_000);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(route('confirmed')));
  });

  it('takes its schedule and its timeout from the public configuration', async () => {
    jest.useFakeTimers();
    mockApi.value.client.publicConfig.mockResolvedValue({
      supportEmail: 'support@ijazah.test',
      termsVersion: '2026-10',
      checkout: { ...CHECKOUT_POLLING, processingPollSeconds: 5, confirmationTimeoutSeconds: 20 },
      teacherSharePercent: 70,
      paymentMode: 'test',
      // B-P4 round 2 (Q-B1 (a); rule d): the programme's switch, off as seeded.
      programmeEnabled: false,
    });
    mockApi.api.checkout.status.query.mockResolvedValue(pending);
    await renderIn('rtl', within(<Processing />)());
    expect(await screen.findByText(ar('student.checkoutProcessing.title'))).toBeTruthy();
    await elapse(4_500);
    expect(statusCalls()).toBe(1);
    await elapse(500);
    expect(statusCalls()).toBe(2);
    await elapse(10_000);
    expect(screen.queryByText(ar('student.checkoutProcessing.delayed.title'))).toBeNull();
    await elapse(5_000);
    expect(await screen.findByText(ar('student.checkoutProcessing.delayed.title'))).toBeTruthy();
  });

  it('after the timeout releases the student (ProcessingDelayed), stops reading and says no failure', async () => {
    jest.useFakeTimers();
    mockApi.api.checkout.status.query.mockResolvedValue(pending);
    await renderIn('rtl', within(<Processing />)());
    expect(await screen.findByText(ar('student.checkoutProcessing.title'))).toBeTruthy();
    await elapse(CHECKOUT_POLLING.confirmationTimeoutSeconds * 1_000);

    expect(await screen.findByText(ar('student.checkoutProcessing.delayed.title'))).toBeTruthy();
    // 002:T236 (st46): the banner's line.
    expect(screen.getByText(ar('student.checkoutProcessing.delayed.banner'))).toBeTruthy();
    expect(screen.queryByText(ar('student.checkoutFailed.title'))).toBeNull();
    const reads = statusCalls();
    await elapse(60_000);
    expect(statusCalls()).toBe(reads);

    fireEvent.press(screen.getByText(ar('student.checkout.toEnrollments')));
    expect(mockReplace).toHaveBeenCalledWith(ENROLLMENTS);
  });

  it('released, reads again on a return to the foreground and opens success when confirmed', async () => {
    jest.useFakeTimers();
    mockApi.api.checkout.status.query.mockResolvedValue(pending);
    await renderIn('rtl', within(<Processing />)());
    expect(await screen.findByText(ar('student.checkoutProcessing.title'))).toBeTruthy();
    await elapse(CHECKOUT_POLLING.confirmationTimeoutSeconds * 1_000);
    expect(await screen.findByText(ar('student.checkoutProcessing.delayed.title'))).toBeTruthy();

    mockApi.api.checkout.status.query.mockResolvedValue(confirmed);
    const reads = statusCalls();
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await jest.advanceTimersByTimeAsync(0);
    });
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(route('confirmed')));
    expect(statusCalls()).toBe(reads + 1);
  });

  // The DC-A integration (002:T237, st61): a programme's paid assessment, once confirmed, opens
  // «تم حجز حلقة التقييم» with the enrollment, never the package's receipt.
  it('opens «تم حجز حلقة التقييم» when the confirmed enrollment is a programme’s assessment', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue(confirmed);
    mockApi.api.enrollments.get.query.mockResolvedValue({
      enrollmentId: ENROLLMENT_ID,
      programme: { state: 'awaiting_offer', payBy: null, payReminderFrom: null },
    });
    await renderIn('rtl', within(<Processing />)());
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith({
        pathname: '/(student)/programme/assessment-booked',
        params: { id: ENROLLMENT_ID },
      }),
    );
    expect(mockReplace).not.toHaveBeenCalledWith(route('confirmed'));
  });

  it.each<[string, CheckoutStatusOutput, string]>([
    ['an order the gateway failed', failed, 'failed'],
    ['a paid order the slot could not honour', slotUnavailable, 'slot-unavailable'],
    [
      'an enrollment cancelled on expiry',
      {
        ...pending,
        status: 'cancelled',
        cancellationReason: 'payment_expired',
        lastOrder: { status: 'expired', reference: REFERENCE },
      },
      'expired',
    ],
  ])('leaves for the outcome the server reports: %s', async (_name, status, screenName) => {
    mockApi.api.checkout.status.query.mockResolvedValue(status);
    await renderIn('rtl', within(<Processing />)());
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(route(screenName)));
  });

  it('stays on Processing while an expired order’s hold grace runs (no failure claimed)', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue({
      ...pending,
      lastOrder: { status: 'expired', reference: REFERENCE },
    });
    await renderIn('rtl', within(<Processing />)());
    const line = ar('student.checkoutProcessing.summary', {
      package: packageShort('rtl'),
      amount: pounds('rtl'),
    });
    expect(await screen.findByText(line)).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  // T086 (PR #121's review, round 2, N1): the read on opening fails while an earlier order's answer is
  // cached: no outcome is taken from it, and the screen shows its retry state.
  it.each([
    ['failed', failed],
    ['confirmed', confirmed],
  ])(
    'a read that fails on opening, with an earlier %s answer cached: the retry state, no outcome (T086)',
    async (_name, cached) => {
      queries.setQueryData(checkoutStatusQueryKey(ENROLLMENT_ID), cached);
      mockApi.api.checkout.status.query
        .mockRejectedValueOnce(apiError('INTERNAL'))
        .mockResolvedValue(pending);
      await renderIn('rtl', within(<Processing />)());
      expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
      expect(mockReplace).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByRole('button', { name: ar('common.action.retry') }));
      expect(await screen.findByText(ar('student.checkoutProcessing.title'))).toBeTruthy();
      expect(mockReplace).not.toHaveBeenCalled();
    },
  );

  it('once read, a later read that fails keeps Processing open, and the next one decides (T086)', async () => {
    jest.useFakeTimers();
    mockApi.api.checkout.status.query
      .mockResolvedValueOnce(pending)
      .mockRejectedValueOnce(apiError('INTERNAL'))
      .mockResolvedValue(confirmed);
    await renderIn('rtl', within(<Processing />)());
    expect(await screen.findByText(ar('student.checkoutProcessing.title'))).toBeTruthy();
    await elapse(2_000);
    expect(statusCalls()).toBe(2);
    // React Query draws its result on the next timer.
    await elapse(100);
    expect(screen.getByText(ar('student.checkoutProcessing.title'))).toBeTruthy();
    expect(screen.queryByText(ar('common.state.loadError'))).toBeNull();
    await elapse(2_000);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(route('confirmed')));
  });

  it('a later configuration read that fails keeps Processing open, its numbers already read (PR #169, Minor 1)', async () => {
    jest.useFakeTimers();
    mockApi.api.checkout.status.query.mockResolvedValueOnce(pending).mockResolvedValue(confirmed);
    await renderIn('rtl', within(<Processing />)());
    expect(await screen.findByText(ar('student.checkoutProcessing.title'))).toBeTruthy();
    mockApi.value.client.publicConfig.mockRejectedValue(apiError('INTERNAL'));
    await act(async () => {
      await queries.refetchQueries({ queryKey: PUBLIC_CONFIG_QUERY_KEY });
    });
    // React Query draws its result on the next timer.
    await elapse(100);
    expect(queries.getQueryState(PUBLIC_CONFIG_QUERY_KEY)?.status).toBe('error');
    expect(screen.getByText(ar('student.checkoutProcessing.title'))).toBeTruthy();
    expect(screen.queryByText(ar('common.state.loadError'))).toBeNull();
    await elapse(2_000);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(route('confirmed')));
  });

  it('a status read that fails says its own refusal, not a later configuration read’s (PR #169, Minor 1)', async () => {
    queries.setQueryData(PUBLIC_CONFIG_QUERY_KEY, await mockApi.value.client.publicConfig());
    mockApi.value.client.publicConfig.mockRejectedValue(rateLimited('180'));
    mockApi.api.checkout.status.query.mockRejectedValue(rateLimited('61'));
    await renderIn('rtl', within(<Processing />)());
    await saysTryAgainIn('rtl', 2);
    expect(screen.queryByText(ar('common.state.rateLimitedIn', { count: 3 }))).toBeNull();
  });

  it('a RATE_LIMITED status read with nothing read yet says when to try again (T065)', async () => {
    mockApi.api.checkout.status.query.mockRejectedValue(rateLimited('61'));
    await inBothDirections(within(<Processing />), async (_rendered, direction) => {
      await saysTryAgainIn(direction, 2);
    });
  });

  it('a failed configuration read says its own refusal before the status read’s (T065)', async () => {
    mockApi.value.client.publicConfig.mockRejectedValue(rateLimited('61'));
    mockApi.api.checkout.status.query.mockRejectedValue(rateLimited('180'));
    await inBothDirections(within(<Processing />), async (_rendered, direction) => {
      await saysTryAgainIn(direction, 2);
      expect(
        screen.queryByText(said(direction, 'common.state.rateLimitedIn', { count: 3 })),
      ).toBeNull();
    });
  });
});

// L6-1 (deep review 3): a payment has no live signal, and the home stays mounted under the checkout.
it('leaving for the outcome reads the home again', async () => {
  mockApi.api.checkout.status.query.mockResolvedValue(confirmed);
  const home = jest.fn(async () => ({}));
  const stop = new QueryObserver(queries, {
    queryKey: ['student', 'home'],
    queryFn: home,
  }).subscribe(() => undefined);
  await renderIn('rtl', within(<Processing />)());
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(route('confirmed')));
  await waitFor(() => expect(home).toHaveBeenCalledTimes(2));
  stop();
});

describe('PaymentSuccess', () => {
  const first = sessions[0]!;
  const last = sessions[sessions.length - 1]!;

  // 002:T236 (st47; round 2, 4): every weekly time in the lede, three sessions, no receipt.
  it('on the server’s confirmed: the weekly time and the sessions, with no receipt', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue(confirmed);
    await inBothDirections(within(<PaymentSuccess />), async (_rendered, direction) => {
      const locale = localeOf(direction);
      expect(
        await screen.findByText(said(direction, 'student.checkoutConfirmed.title')),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'student.checkoutConfirmed.ledeTimes', {
            times: said(direction, 'student.checkoutConfirmed.every', {
              day: weekdayIn(first.startsAt, STUDENT_ZONE),
              time: formatTime(first.startsAt, STUDENT_ZONE, locale),
            }),
            date: formatDate(first.startsAt, STUDENT_ZONE, locale),
          }),
        ),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'student.checkout.orderNumber'))).toBeNull();
      expect(screen.queryByText(REFERENCE_RUN)).toBeNull();
      expect(screen.queryByText(/^(المبلغ المدفوع|Amount paid)$/u)).toBeNull();
      expect(screen.queryByText(pounds(direction))).toBeNull();
      expect(screen.getByText(said(direction, 'student.checkoutConfirmed.sessions'))).toBeTruthy();
      // 002:T266 (PR #185 r1 m20; P121): each session's row is its day and its time.
      for (const session of sessions.slice(0, 3)) {
        expect(
          screen.getByText(formatWeekdayDate(session.startsAt, STUDENT_ZONE, locale)),
        ).toBeTruthy();
      }
      expect(
        screen.getAllByText(formatTime(first.startsAt, STUDENT_ZONE, locale)).length,
      ).toBeGreaterThan(0);
      expect(
        screen.queryByText(formatWeekdayDate(sessions[3]!.startsAt, STUDENT_ZONE, locale)),
      ).toBeNull();
      expect(
        screen.getByText(
          said(direction, 'student.checkoutConfirmed.untilSession', {
            n: last.sequenceNumber,
            date: formatWeekdayDate(last.startsAt, STUDENT_ZONE, locale),
          }),
        ),
      ).toBeTruthy();
    });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('says plainly that the first session moved, with the new date', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue({
      ...confirmed,
      firstSessionMoved: { quoted: '2026-11-05', actual: '2026-11-12' },
    });
    await inBothDirections(within(<PaymentSuccess />), async (_rendered, direction) => {
      const locale = localeOf(direction);
      expect(
        await screen.findByText(
          said(direction, 'student.checkoutConfirmed.firstSessionMoved', {
            quoted: formatCalendarDate('2026-11-05', locale),
            actual: formatCalendarDate('2026-11-12', locale),
          }),
        ),
      ).toBeTruthy();
    });
  });

  it('says nothing of a move when the first session is the one the student was shown', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue(confirmed);
    await renderIn('rtl', within(<PaymentSuccess />)());
    expect(await screen.findByText(ar('student.checkoutConfirmed.title'))).toBeTruthy();
    expect(screen.queryByText(/تأخّر تأكيد الدفع/u)).toBeNull();
  });

  it('never draws success unless the server reports confirmed: back to Processing', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue({
      ...pending,
      lastOrder: { status: 'paid', reference: REFERENCE },
    });
    await renderIn('rtl', within(<PaymentSuccess />)());
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(route('processing')));
    expect(screen.queryByText(ar('student.checkoutConfirmed.title'))).toBeNull();
    expect(screen.queryByText(REFERENCE_RUN)).toBeNull();
  });

  // 002:T236 (st47): «عرض الاشتراك» opens the enrollment.
  it('opens the enrollment', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue(confirmed);
    await renderIn('rtl', within(<PaymentSuccess />)());
    fireEvent.press(await screen.findByText(ar('student.checkoutConfirmed.viewEnrollment')));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/(student)/enrollments/[id]',
      params: { id: ENROLLMENT_ID },
    });
  });

  it('a RATE_LIMITED status read says when to try again (T065)', async () => {
    mockApi.api.checkout.status.query.mockRejectedValue(rateLimited('61'));
    await inBothDirections(within(<PaymentSuccess />), async (_rendered, direction) => {
      await saysTryAgainIn(direction, 2);
    });
  });
});

describe('PaymentFailed', () => {
  // 002:T236 (st49): no package or teacher row; Retry is «ادفع {amount}».
  it('says the payment was not completed, with the two ways on', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue(failed);
    await inBothDirections(within(<PaymentFailed />), async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'student.checkoutFailed.title'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.checkoutFailed.lede'))).toBeTruthy();
      expect(screen.queryByText(packageShort(direction))).toBeNull();
      expect(screen.queryByText(summary.teacher.displayName)).toBeNull();
      expect(
        screen.getByText(said(direction, 'student.checkout.pay', { amount: pounds(direction) })),
      ).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'student.checkoutFailed.chooseAnotherSlot')),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'common.track.recitation'))).toBeNull();
    });
  });

  it('Retry: a new order on the same hold, its hosted page, then Processing', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue(failed);
    mockApi.api.checkout.retry.mutate.mockResolvedValue({
      checkoutUrl: CHECKOUT_URL,
      orderExpiresAt: '2026-11-03T10:10:00Z',
    });
    await renderIn('rtl', within(<PaymentFailed />)());
    fireEvent.press(await screen.findByText(ar('student.checkout.pay', { amount: pounds('rtl') })));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(route('processing')));
    expect(mockApi.api.checkout.retry.mutate).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      idempotencyKey: 'retry-key-1',
    });
    expect(mockOpenAuthSession).toHaveBeenCalledWith(CHECKOUT_URL, 'ijazah://checkout/return');
    expect(mockOpenAuthSession.mock.invocationCallOrder[0]).toBeLessThan(
      mockReplace.mock.invocationCallOrder[0]!,
    );
  });

  it('Retry past the hold’s last order: CheckoutExpired, no page opened', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue(failed);
    mockApi.api.checkout.retry.mutate.mockRejectedValue(apiError('ORDER_NOT_PAYABLE'));
    await renderIn('rtl', within(<PaymentFailed />)());
    fireEvent.press(await screen.findByText(ar('student.checkout.pay', { amount: pounds('rtl') })));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(route('expired')));
    expect(mockOpenAuthSession).not.toHaveBeenCalled();
  });

  it('a Retry that did not go through says so, and the next press repeats the same key', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue(failed);
    mockApi.api.checkout.retry.mutate.mockRejectedValueOnce(apiError('INTERNAL'));
    mockApi.api.checkout.retry.mutate.mockResolvedValueOnce({
      checkoutUrl: CHECKOUT_URL,
      orderExpiresAt: '2026-11-03T10:10:00Z',
    });
    await renderIn('rtl', within(<PaymentFailed />)());
    fireEvent.press(await screen.findByText(ar('student.checkout.pay', { amount: pounds('rtl') })));
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(mockOpenAuthSession).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();

    fireEvent.press(screen.getByText(ar('student.checkout.pay', { amount: pounds('rtl') })));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(route('processing')));
    const keys = mockApi.api.checkout.retry.mutate.mock.calls.map(
      ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
    );
    expect(keys).toEqual(['retry-key-1', 'retry-key-1']);
  });

  it('another slot opens the teacher’s page', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue(failed);
    await renderIn('rtl', within(<PaymentFailed />)());
    fireEvent.press(await screen.findByText(ar('student.checkoutFailed.chooseAnotherSlot')));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(student)/discovery/[teacherId]',
      params: { teacherId: TEACHER_ID },
    });
  });

  // L2-5 (deep review 3): opened by the failed payment's notification, maybe long after, with nothing
  // cached or with an earlier answer.
  describe('from its notification', () => {
    const ENROLLMENT_PAGE = {
      pathname: '/(student)/enrollments/[id]',
      params: { id: ENROLLMENT_ID },
    };
    const openIt = async () => {
      mockParams = { enrollmentId: ENROLLMENT_ID, from: 'notification' };
      await renderIn('rtl', within(<PaymentFailed />)());
    };
    const cancelled: CheckoutStatusOutput = {
      status: 'cancelled',
      cancellationReason: 'payment_failed',
      lastOrder: { status: 'failed', reference: REFERENCE },
      summary,
    };

    it('opened cold while the order may still be paid: «ادفع»', async () => {
      mockApi.api.checkout.status.query.mockResolvedValue(failed);
      await openIt();
      expect(
        await screen.findByText(ar('student.checkout.pay', { amount: pounds('rtl') })),
      ).toBeTruthy();
      expect(mockReplace).not.toHaveBeenCalled();
    });

    it('the hold ended meanwhile: CheckoutExpired', async () => {
      mockApi.api.checkout.status.query.mockResolvedValue(cancelled);
      await openIt();
      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(route('expired')));
      expect(screen.queryByText(ar('student.checkoutFailed.title'))).toBeNull();
    });

    it.each([
      ['paid since, or a programme’s month', confirmed],
      ['ended', { ...confirmed, status: 'completed' } as CheckoutStatusOutput],
    ])('%s: the enrollment’s own page, never the success', async (_name, read) => {
      mockApi.api.checkout.status.query.mockResolvedValue(read);
      await openIt();
      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(ENROLLMENT_PAGE));
      expect(mockReplace).toHaveBeenCalledTimes(1);
    });

    it('an answer cached before it decides nothing', async () => {
      queries.setQueryData(checkoutStatusQueryKey(ENROLLMENT_ID), pending);
      mockApi.api.checkout.status.query.mockResolvedValue(failed);
      await openIt();
      expect(await screen.findByText(ar('student.checkoutFailed.title'))).toBeTruthy();
      expect(mockReplace).not.toHaveBeenCalled();
    });

    it('its read failed: the retry state', async () => {
      queries.setQueryData(checkoutStatusQueryKey(ENROLLMENT_ID), pending);
      mockApi.api.checkout.status.query.mockRejectedValue(apiError('INTERNAL'));
      await openIt();
      expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
      expect(mockReplace).not.toHaveBeenCalled();
    });
  });

  it('draws no failure the server did not report: confirmed goes to success', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue(confirmed);
    await renderIn('rtl', within(<PaymentFailed />)());
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(route('confirmed')));
    expect(screen.queryByText(ar('student.checkoutFailed.title'))).toBeNull();
  });
});

describe('PaymentSlotUnavailable', () => {
  // 002:T236 (st51; round 2, 4): the hero alone, no receipt.
  it('says the payment arrived but the booking was cancelled, with no receipt', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue(slotUnavailable);
    await inBothDirections(within(<PaymentSlotUnavailable />), async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'student.checkoutSlotUnavailable.title')),
      ).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'student.checkoutSlotUnavailable.lede')),
      ).toBeTruthy();
      expect(screen.queryByText(REFERENCE_RUN)).toBeNull();
      expect(screen.queryByText(/^(المبلغ المدفوع|Amount paid)$/u)).toBeNull();
      expect(screen.queryByText(pounds(direction))).toBeNull();
      expect(screen.queryByText(said(direction, 'status.enrollment.cancelled'))).toBeNull();
    });
  });

  it('leaves for the enrollments', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue(slotUnavailable);
    await renderIn('rtl', within(<PaymentSlotUnavailable />)());
    fireEvent.press(await screen.findByText(ar('student.checkout.toEnrollments')));
    expect(mockReplace).toHaveBeenCalledWith(ENROLLMENTS);
  });

  it('draws nothing of it for an enrollment the server did not cancel', async () => {
    mockApi.api.checkout.status.query.mockResolvedValue(pending);
    await renderIn('rtl', within(<PaymentSlotUnavailable />)());
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(route('processing')));
    expect(screen.queryByText(ar('student.checkoutSlotUnavailable.title'))).toBeNull();
  });

  it('a RATE_LIMITED status read says when to try again (T065)', async () => {
    mockApi.api.checkout.status.query.mockRejectedValue(rateLimited('61'));
    await inBothDirections(within(<PaymentSlotUnavailable />), async (_rendered, direction) => {
      await saysTryAgainIn(direction, 2);
    });
  });
});
