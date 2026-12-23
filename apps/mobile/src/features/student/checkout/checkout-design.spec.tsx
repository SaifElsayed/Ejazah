// 002:T236 (diff B #11–#19 except #15; the owner's round 1, 8 and round 2, 1, 4 and 9): the
// checkout and its outcomes as frames st44–st52 draw them, in both languages and both schemes.
// «مراجعة الطلب والدفع» / «دفع حلقة التقييم»: the bar's title, the titled teacher, the package with
// the assessment, «مواعيدك الأسبوعية» and «حلقة التقييم» from `checkout.current`, the total, and no
// gateway line. The outcomes on T231's result screen, toned by meaning: «جارٍ إتمام الدفع» with its
// banner and «اشتراكاتي»; «تم الحجز» naming every weekly time, three sessions and «عرض الاشتراك»;
// «لم يكتمل الدفع» with its countdown and «ادفع»; «انتهى وقت الدفع» with one button; «الموعد لم يعد
// متاحًا» with no receipt; «دفع سابق لم يكتمل» with its two times. No «الاشتراك», «المبلغ المدفوع» or
// «رقم الطلب» row on any of them.
import type {
  CheckoutCurrentOutput,
  CheckoutStatusOutput,
  CheckoutSummary,
  EnrollmentSession,
  MeOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { tokens } from '../../../design/tokens';
import {
  colour,
  inBothDirections,
  nodesOf,
  renderIn,
  styleOf,
} from '../../../design/primitives/__tests__/harness';
import { type Locale, type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import {
  formatDate,
  formatMoney,
  formatTime,
  formatWeekday,
  formatWeekdayDate,
  weekdayIn,
} from '../../../lib/formatters';
import { CHECKOUT_POLLING, fakeApi } from '../../shared/__tests__/api-double';
import {
  Checkout,
  CheckoutExpiredRoute,
  CheckoutPrevious,
  PaymentFailed,
  PaymentSlotUnavailable,
  PaymentSuccess,
  Processing,
} from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockNavigate = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate('push', route),
    replace: (route: unknown) => mockNavigate('replace', route),
    navigate: (route: unknown) => mockNavigate('push', route),
    dismissTo: (route: unknown) => mockNavigate('dismissTo', route),
    back: () => mockNavigate('back'),
  },
  useLocalSearchParams: () => mockParams,
}));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: async () => ({ type: 'dismiss' }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'design-key' }));

/** Every icon drawn since the case began, by name (the hero's among them). */
const mockGlyphs: string[] = [];
jest.mock('../../../design/primitives/Icon', () => {
  const actual = jest.requireActual<typeof import('../../../design/primitives/Icon')>(
    '../../../design/primitives/Icon',
  );
  return {
    ...actual,
    Glyph: (props: Parameters<typeof actual.Glyph>[0]) => {
      mockGlyphs.push(String(props.name));
      return actual.Glyph(props);
    },
  };
});

type Direction = 'rtl' | 'ltr';

const NOW = '2026-11-09T10:00:00.000Z';
const ZONE = 'Africa/Cairo';
const HOLD_ID = '0193a6f0-0000-7000-8000-0000000000c1';
const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const TEACHER_ID = '0193a6f0-0000-7000-8000-0000000000d1';
const SLOT_SAT = '0193a6f0-0000-7000-8000-0000000000f1';
const SLOT_TUE = '0193a6f0-0000-7000-8000-0000000000f2';
const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };
const NAME = 'أحمد المصري';

const me: MeOutput = {
  userId: '0193a6f0-0000-7000-8000-000000000001',
  role: 'student',
  displayName: 'يوسف أحمد',
  email: 'student@example.com',
  gender: 'male',
  dateOfBirth: '2004-03-12',
  preferredLanguage: 'ar',
  timezone: ZONE,
  signInMethod: 'google',
  memberSince: '2026-02-02T09:00:00Z',
  accountStatus: 'active',
  landing: 'student_home',
};

/** A programme's assessment: one session, its fee 100 EGP. */
const assessmentSummary: CheckoutSummary = {
  teacher: { teacherId: TEACHER_ID, displayName: NAME },
  subject: QURAN,
  track: 'ijazah_track',
  sessionCount: 1,
  sessionDurationMinutes: 30,
  price_piasters: 10_000,
  price: { currency: 'EGP', amount_minor: 10_000 },
};

/** Saturday 10:00 and Tuesday 16:00 in Cairo (UTC+2 in November). */
const SATURDAY = '2026-11-14T08:00:00Z';
const TUESDAY = '2026-11-17T14:00:00Z';
const weeklyTimes = [
  { slotId: SLOT_SAT, dayOfWeek: 6, startTimeLocal: '10:00', startsAt: SATURDAY },
  { slotId: SLOT_TUE, dayOfWeek: 2, startTimeLocal: '16:00', startsAt: TUESDAY },
];
const assessment = { localDate: '2026-11-14', startsAt: SATURDAY };

const hold = (
  overrides: Partial<NonNullable<CheckoutCurrentOutput['hold']>> = {},
): CheckoutCurrentOutput => ({
  hold: {
    holdId: HOLD_ID,
    expiresAt: '2026-11-09T10:15:00.000Z',
    payBy: '2026-11-09T10:10:00.000Z',
    summary: assessmentSummary,
    firstSession: assessment,
    lastSession: assessment,
    weeklyTimes,
    assessment,
    ...overrides,
  },
});

const localeOf = (direction: Direction): Locale => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const titled = (direction: Direction) =>
  said(direction, 'common.party.titled', { gender: 'male', name: NAME });
const pounds = (direction: Direction, amount = 10_000) =>
  formatMoney({ currency: 'EGP', amount_minor: amount }, localeOf(direction));
const timeOf = (direction: Direction, instant: string) =>
  said(direction, 'student.checkout.weeklyTimeValue', {
    weekday: formatWeekday(weekdayIn(instant, ZONE), localeOf(direction)),
    time: formatTime(instant, ZONE, localeOf(direction)),
  });
const timesOf = (direction: Direction) =>
  [SATURDAY, TUESDAY]
    .map((instant) => timeOf(direction, instant))
    .join(said(direction, 'student.checkout.timesJoin'));
const assessmentPackage = (direction: Direction) =>
  said(direction, 'student.checkout.assessmentPackage', {
    package: said(direction, 'student.discovery.tabs.ijazahTrack'),
  });
/** A run the `ltr` Text isolates left to right. */
const ltr = (text: string) => `\u2066${text}\u2069`;

/** The hero's round tile (`StateHero`): the node at the media's xl side drawn as a circle. */
function tileOf(rendered: Parameters<typeof nodesOf>[0]) {
  return nodesOf(rendered).find(
    (node) =>
      styleOf(node)['width'] === tokens.media.xl &&
      styleOf(node)['borderRadius'] === tokens.radius.full,
  );
}
/** The hero's icon and its tile's tint in the light scheme. */
function expectHero(
  rendered: Parameters<typeof nodesOf>[0],
  icon: string,
  background: 'primary-subtle' | 'warning-subtle' | 'danger-subtle',
) {
  expect(styleOf(tileOf(rendered) ?? { props: {} })['backgroundColor']).toBe(
    colour('light', background),
  );
  expect(mockGlyphs).toContain(icon);
}

let queries: QueryClient;
const within = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);

async function elapse(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(NOW) });
  mockApi = fakeApi();
  mockNavigate.mockReset();
  mockGlyphs.length = 0;
  mockParams = {};
  onlineManager.setOnline(true);
  queries = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  queries.setQueryData(ME_QUERY_KEY, me);
});

afterEach(() => {
  queries.clear();
  jest.useRealTimers();
});

describe('«مراجعة الطلب والدفع» and «دفع حلقة التقييم» (st44, st45)', () => {
  it('draws the titled teacher, the package with the assessment, the weekly times, its date and the total', async () => {
    mockApi.api.checkout.current.query.mockResolvedValue(hold());
    await inBothDirections(
      within(() => <Checkout />),
      async (_rendered, direction) => {
        expect(await screen.findByText(titled(direction))).toBeTruthy();
        expect(
          screen.getByRole('header', { name: said(direction, 'student.checkout.title') }),
        ).toBeTruthy();
        expect(screen.getByText(assessmentPackage(direction))).toBeTruthy();
        expect(screen.getByText(said(direction, 'student.checkout.weeklyTimes'))).toBeTruthy();
        expect(screen.getByText(timesOf(direction))).toBeTruthy();
        expect(screen.getByText(said(direction, 'student.checkout.assessment'))).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'common.format.dateTime', {
              date: formatWeekdayDate(SATURDAY, ZONE, localeOf(direction)),
              time: formatTime(SATURDAY, ZONE, localeOf(direction)),
            }),
          ),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, 'student.checkout.total'))).toBeTruthy();
        expect(screen.getByText(pounds(direction))).toBeTruthy();
        expect(screen.queryByText(said(direction, 'student.checkout.firstSession'))).toBeNull();
        expect(screen.queryByText(said(direction, 'student.checkout.lastSession'))).toBeNull();
      },
    );
  });

  it('draws no «لا نحفظ بيانات بطاقتك» line (round 1, 8)', async () => {
    mockApi.api.checkout.current.query.mockResolvedValue(hold());
    await renderIn('rtl', within(() => <Checkout />)());
    expect(await screen.findByText(titled('rtl'))).toBeTruthy();
    expect(
      screen.getByText(said('rtl', 'student.checkout.note.remedy', { gender: 'male' })),
    ).toBeTruthy();
    expect(screen.queryByText(/بطاقتك/u)).toBeNull();
  });
});

describe('«جارٍ إتمام الدفع» (st46)', () => {
  const pending: CheckoutStatusOutput = {
    status: 'pending_payment',
    lastOrder: { status: 'created', reference: 'IJZ-1' },
    summary: assessmentSummary,
  };

  it('keeps the hourglass hero with the package and amount, then the banner and «اشتراكاتي»', async () => {
    mockParams = { enrollmentId: ENROLLMENT_ID };
    mockApi.api.checkout.status.query.mockResolvedValue(pending);
    const rendered = await renderIn('rtl', within(() => <Processing />)());
    expect(await screen.findByText(said('rtl', 'student.checkoutProcessing.title'))).toBeTruthy();
    expectHero(rendered, 'hourglass', 'warning-subtle');
    await elapse(CHECKOUT_POLLING.confirmationTimeoutSeconds * 1_000);
    expect(
      await screen.findByText(said('rtl', 'student.checkoutProcessing.delayed.title')),
    ).toBeTruthy();
    expect(screen.getByText(said('rtl', 'student.checkoutProcessing.title'))).toBeTruthy();
    expect(screen.getByText(said('rtl', 'student.checkoutProcessing.delayed.banner'))).toBeTruthy();
    expectHero(rendered, 'hourglass', 'warning-subtle');
    fireEvent.press(
      screen.getByRole('button', { name: said('rtl', 'student.checkout.toEnrollments') }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('replace', '/(student)/(tabs)/enrollments');
  });
});

describe('«تم الحجز» (st47)', () => {
  /** Ten sessions, Saturdays 10:00 and Tuesdays 16:00 in Cairo, from 14 November. */
  const starts = [
    '2026-11-14T08:00:00Z',
    '2026-11-17T14:00:00Z',
    '2026-11-21T08:00:00Z',
    '2026-11-24T14:00:00Z',
    '2026-11-28T08:00:00Z',
    '2026-12-01T14:00:00Z',
    '2026-12-05T08:00:00Z',
    '2026-12-08T14:00:00Z',
    '2026-12-12T08:00:00Z',
    '2026-12-15T14:00:00Z',
  ];
  const sessions: EnrollmentSession[] = starts.map((startsAt, index) => ({
    sequenceNumber: index + 1,
    localDate: startsAt.slice(0, 10),
    startTimeLocal: index % 2 === 0 ? '10:00' : '16:00',
    timezone: ZONE,
    startsAt,
    endsAt: startsAt.replace(':00:00Z', ':45:00Z'),
  }));
  const confirmed: CheckoutStatusOutput = {
    status: 'confirmed',
    lastOrder: { status: 'paid', reference: 'IJZ-7Q4K2M' },
    summary: { ...assessmentSummary, sessionCount: 10 },
    sessions,
  };

  it('names every weekly time, lists three sessions then the last, and draws no receipt', async () => {
    mockParams = { enrollmentId: ENROLLMENT_ID };
    mockApi.api.checkout.status.query.mockResolvedValue(confirmed);
    await inBothDirections(
      within(() => <PaymentSuccess />),
      async (rendered, direction) => {
        const locale = localeOf(direction);
        expect(
          await screen.findByText(said(direction, 'student.checkoutConfirmed.title')),
        ).toBeTruthy();
        expectHero(rendered, 'circle-check', 'primary-subtle');
        const every = (instant: string) =>
          said(direction, 'student.checkoutConfirmed.every', {
            day: weekdayIn(instant, ZONE),
            time: formatTime(instant, ZONE, locale),
          });
        expect(
          screen.getByText(
            said(direction, 'student.checkoutConfirmed.ledeTimes', {
              times: said(direction, 'student.checkoutConfirmed.everyJoin', {
                first: every(SATURDAY),
                next: every(TUESDAY),
              }),
              date: formatDate(SATURDAY, ZONE, locale),
            }),
          ),
        ).toBeTruthy();
        // 002:T266 (PR #185 r1 m20; P121): each session is named by its day, never its number.
        for (const start of starts.slice(0, 3)) {
          expect(screen.getByText(formatWeekdayDate(start, ZONE, locale))).toBeTruthy();
        }
        expect(screen.queryByText(formatWeekdayDate(starts[3]!, ZONE, locale))).toBeNull();
        expect(
          screen.queryByText(said(direction, 'student.checkoutConfirmed.sessionN', { n: 1 })),
        ).toBeNull();
        expect(
          screen.getByText(
            said(direction, 'student.checkoutConfirmed.untilSession', {
              n: 10,
              date: formatWeekdayDate(starts[9]!, ZONE, locale),
            }),
          ),
        ).toBeTruthy();
        expect(screen.queryByText(said(direction, 'student.checkout.orderNumber'))).toBeNull();
        expect(screen.queryByText(/^(المبلغ المدفوع|Amount paid)$/u)).toBeNull();
        expect(screen.queryByText(/^(الاشتراك|Enrollment)$/u)).toBeNull();
        expect(screen.queryByText(ltr('IJZ-7Q4K2M'))).toBeNull();
      },
    );
  });

  it('opens the enrollment with «عرض الاشتراك»', async () => {
    mockParams = { enrollmentId: ENROLLMENT_ID };
    mockApi.api.checkout.status.query.mockResolvedValue(confirmed);
    await renderIn('rtl', within(() => <PaymentSuccess />)());
    fireEvent.press(
      await screen.findByRole('button', {
        name: said('rtl', 'student.checkoutConfirmed.viewEnrollment'),
      }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('replace', {
      pathname: '/(student)/enrollments/[id]',
      params: { id: ENROLLMENT_ID },
    });
  });
});

describe('«لم يكتمل الدفع» (st49)', () => {
  const failed: CheckoutStatusOutput = {
    status: 'pending_payment',
    lastOrder: { status: 'failed', reference: 'IJZ-1' },
    summary: assessmentSummary,
  };

  it('draws the red hero, the time left to pay, «ادفع» with the amount and «اختر موعدًا آخر»', async () => {
    mockParams = { enrollmentId: ENROLLMENT_ID };
    mockApi.api.checkout.status.query.mockResolvedValue(failed);
    mockApi.api.checkout.current.query.mockResolvedValue(
      hold({ enrollmentId: ENROLLMENT_ID, payBy: '2026-11-09T10:07:40.000Z' }),
    );
    await inBothDirections(
      within(() => <PaymentFailed />),
      async (rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'student.checkoutFailed.title')),
        ).toBeTruthy();
        expectHero(rendered, 'circle-x', 'danger-subtle');
        expect(screen.getByText(said(direction, 'student.checkoutFailed.lede'))).toBeTruthy();
        expect(screen.getByText(said(direction, 'student.checkoutFailed.payWithin'))).toBeTruthy();
        expect(await screen.findByText(ltr('7:40'))).toBeTruthy();
        expect(
          screen.getByRole('button', {
            name: said(direction, 'student.checkout.pay', { amount: pounds(direction) }),
          }),
        ).toBeTruthy();
        expect(
          screen.getByRole('button', {
            name: said(direction, 'student.checkoutFailed.chooseAnotherSlot'),
          }),
        ).toBeTruthy();
        expect(screen.queryByText(NAME)).toBeNull();
        expect(screen.queryByText(said(direction, 'student.checkout.package'))).toBeNull();
      },
    );
  });
});

describe('«انتهى وقت الدفع» (st50)', () => {
  it('draws the red clock and one button, with no order summary', async () => {
    mockParams = { enrollmentId: ENROLLMENT_ID };
    mockApi.api.checkout.status.query.mockResolvedValue({
      status: 'cancelled',
      cancellationReason: 'payment_expired',
      lastOrder: { status: 'expired', reference: 'IJZ-1' },
      summary: assessmentSummary,
    });
    await inBothDirections(
      within(() => <CheckoutExpiredRoute />),
      async (rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'student.checkoutExpired.title')),
        ).toBeTruthy();
        expectHero(rendered, 'clock', 'danger-subtle');
        expect(screen.getByText(said(direction, 'student.checkoutExpired.lede'))).toBeTruthy();
        expect(screen.getAllByRole('button')).toHaveLength(1);
        expect(
          screen.getByRole('button', {
            name: said(direction, 'student.checkoutExpired.startOver'),
          }),
        ).toBeTruthy();
        expect(screen.queryByText(NAME)).toBeNull();
        expect(screen.queryByText(/^(الحالة|Status)$/u)).toBeNull();
      },
    );
  });
});

describe('«الموعد لم يعد متاحًا» (st51)', () => {
  it('draws the hero alone and «اشتراكاتي», with no receipt (round 2, 4)', async () => {
    mockParams = { enrollmentId: ENROLLMENT_ID };
    mockApi.api.checkout.status.query.mockResolvedValue({
      status: 'cancelled',
      cancellationReason: 'slot_unavailable',
      lastOrder: { status: 'paid', reference: 'IJZ-7Q4K2M' },
      summary: assessmentSummary,
    });
    await inBothDirections(
      within(() => <PaymentSlotUnavailable />),
      async (rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'student.checkoutSlotUnavailable.title')),
        ).toBeTruthy();
        expectHero(rendered, 'triangle-alert', 'warning-subtle');
        expect(screen.queryByText(ltr('IJZ-7Q4K2M'))).toBeNull();
        expect(screen.queryByText(/^(المبلغ المدفوع|Amount paid)$/u)).toBeNull();
        expect(screen.queryByText(said(direction, 'student.checkout.orderNumber'))).toBeNull();
        expect(screen.queryByText(pounds(direction))).toBeNull();
        expect(
          screen.getByRole('button', { name: said(direction, 'student.checkout.toEnrollments') }),
        ).toBeTruthy();
      },
    );
  });
});

describe('«دفع سابق لم يكتمل» (st52)', () => {
  const payable = hold({
    enrollmentId: ENROLLMENT_ID,
    lastOrder: { status: 'created', expiresAt: '2026-11-09T10:08:15.000Z', canContinue: true },
    weeklyTimes: [weeklyTimes[0]!],
  });
  const WANTED = 'الأحد 7:30 م';

  it('names the earlier time and the new one, the earlier order with its amount and the time left', async () => {
    mockParams = { wanted: WANTED };
    mockApi.api.checkout.current.query.mockResolvedValue(payable);
    await inBothDirections(
      within(() => <CheckoutPrevious />),
      async (rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'student.checkoutPrevious.title')),
        ).toBeTruthy();
        expectHero(rendered, 'clock', 'warning-subtle');
        expect(
          screen.getByText(
            said(direction, 'student.checkoutPrevious.lede', {
              previousSlot: timeOf(direction, SATURDAY),
              newSlot: WANTED,
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'student.checkoutPrevious.previousOrder')),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'common.package.withTeacher', {
              teacher: titled(direction),
              package: assessmentPackage(direction),
            }),
          ),
        ).toBeTruthy();
        expect(screen.getByText(pounds(direction))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'student.checkoutPrevious.payWithin')),
        ).toBeTruthy();
        expect(screen.getByText(ltr('8:15'))).toBeTruthy();
        expect(
          screen.queryByRole('header', { name: said(direction, 'student.checkout.title') }),
        ).toBeNull();
      },
    );
  });

  it('draws no lede when the new time is not given', async () => {
    mockApi.api.checkout.current.query.mockResolvedValue(payable);
    await renderIn('rtl', within(() => <CheckoutPrevious />)());
    expect(await screen.findByText(said('rtl', 'student.checkoutPrevious.title'))).toBeTruthy();
    expect(screen.queryByText(/أولًا/u)).toBeNull();
  });
});
