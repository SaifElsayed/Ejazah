// 002:T237 (diff B #20, #21, #24–#28, #31): the subscriptions list and the programme's screens as the
// frames draw them, in Arabic and English. «اشتراكاتي» and «اشتراكاتي المنتهية» (`enr2`, `prog`): «تمت
// n من m» over one bar, «حتى …», «الحلقة القادمة: …» on one line, no status badge, «احجز مجددًا مع
// الشيخ» under the card. The details in each programme state open its own page: «الاشتراك بانتظار
// العرض» and «احجز مجددًا: بانتظار العرض» (`enrw`), «عرض الشيخ بعد التقييم» (`soffer`: its own title,
// the deadline banner, the fixed pay and reject bar), «انتهت مهلة دفع العرض» (`soexp`, the result
// screen). «حجز حلقة التقييم مجانًا» (`sfree`): the confirm page books free on the hold, then «تم حجز
// حلقة التقييم» (`sasok`).
import type {
  CheckoutCurrentOutput,
  EnrollmentsGetOutput,
  ListedSession,
  MeOutput,
  ProgrammeGetOutput,
  StudentEnrollmentItem,
  TimeRequestGetOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatDate, formatTime, formatWeekday, formatWeekdayDate } from '../../../lib/formatters';
import { fakeApi, newBookingsOff } from '../../shared/__tests__/api-double';
import { quoteServed } from '../programme/__tests__/egypt-quote';
import { AssessmentBooked } from '../programme/screens/AssessmentBooked';
import { FreeAssessmentConfirm } from '../programme/screens/FreeAssessmentConfirm';
import { EnrollmentDetail, Enrollments, EnrollmentsEnded } from './index';

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: {
    setParams: jest.fn(),
    push: (route: unknown) => mockPush(route),
    replace: (route: unknown) => mockReplace(route),
    navigate: (route: unknown) => mockReplace(route),
    back: jest.fn(),
  },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => undefined | (() => void)) =>
    jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const HOLD_ID = '0193a6f0-0000-7000-8000-0000000000f1';
const TEACHER_ID = '0193a6f0-0000-7000-8000-0000000000d1';
const SLOT_A = '0193a6f0-0000-7000-8000-0000000000b1';
const SLOT_B = '0193a6f0-0000-7000-8000-0000000000b2';
const CAIRO = 'Africa/Cairo';
const TEACHER = 'أحمد المصري';
const ASSESSED_AT = '2026-12-12T08:00:00.000Z';
const OFFER_DUE = '2026-12-13T08:00:00.000Z';
const PAY_BY = '2026-12-15T08:00:00.000Z';

const me: MeOutput = {
  userId: '0193a6f0-0000-7000-8000-000000000001',
  role: 'student',
  displayName: 'يوسف أحمد',
  email: 'student@example.com',
  gender: 'male',
  dateOfBirth: '2004-03-12',
  preferredLanguage: 'ar',
  timezone: CAIRO,
  signInMethod: 'google',
  memberSince: '2026-02-02T09:00:00Z',
  accountStatus: 'active',
  landing: 'student_home',
};

const session = (n: number, startsAt: string, status: ListedSession['status']): ListedSession => ({
  sessionId: `0193a6f0-0000-7000-8000-0000000005${String(n).padStart(2, '0')}`,
  sequenceNumber: n,
  localDate: startsAt.slice(0, 10),
  startTimeLocal: '10:00',
  timezone: CAIRO,
  startsAt,
  endsAt: startsAt.replace('08:00', '08:30'),
  status,
  pendingCancellation: false,
  disputed: false,
});
const assessment = session(1, ASSESSED_AT, 'done');
const nextOne = session(4, '2026-12-19T08:00:00.000Z', 'scheduled');
const lastOne = session(8, '2026-12-26T08:00:00.000Z', 'scheduled');

const summary: StudentEnrollmentItem['summary'] = {
  subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'التجويد', nameEn: 'Tajweed' },
  track: 'recitation',
  sessionCount: 8,
  sessionDurationMinutes: 45,
};
const teacher = {
  teacherId: TEACHER_ID,
  displayName: TEACHER,
  displayNameOrNull: TEACHER,
  deleted: false,
};
const ongoing: StudentEnrollmentItem = {
  enrollmentId: ENROLLMENT_ID,
  teacher,
  summary,
  status: 'confirmed',
  paused: false,
  next: nextOne,
  last: lastOne,
  upcoming: 5,
  completed: 3,
  remaining: 5,
};
const ended: StudentEnrollmentItem = {
  ...ongoing,
  status: 'completed',
  upcoming: 0,
  completed: 8,
  remaining: 0,
  bookAgainOpen: true,
};
delete (ended as { next?: unknown }).next;

function detail(of: Partial<EnrollmentsGetOutput> = {}): EnrollmentsGetOutput {
  return {
    enrollmentId: ENROLLMENT_ID,
    teacher,
    summary: { ...summary, track: 'ijazah_track', sessionCount: 1 },
    status: 'confirmed',
    paused: false,
    last: assessment,
    upcoming: 0,
    completed: 1,
    remaining: 0,
    sessions: [assessment],
    complaintOpen: false,
    ijazahRequest: null,
    programme: { state: 'awaiting_offer', payBy: null, payReminderFrom: null },
    ...of,
  };
}

function programme(of: Partial<ProgrammeGetOutput> = {}): ProgrammeGetOutput {
  return {
    state: 'awaiting_offer',
    offerDueAt: OFFER_DUE,
    payBy: null,
    offer: null,
    plan: null,
    monthsPaid: 0,
    monthCount: null,
    nextDueAt: null,
    paused: null,
    renewOpen: false,
    chargePending: false,
    payeePending: false,
    payBlocked: false,
    teacherUnavailable: false,
    card: null,
    stopRequestFrom: null,
    payReminderFrom: null,
    offerTerms: null,
    stopRequestOpen: false,
    assessmentKind: 'paid',
    assessmentPaid_piasters: 10_000,
    ...of,
  } as ProgrammeGetOutput;
}

const OFFER = {
  assessmentNotes: 'تسميعك سليم في أغلبه.',
  level: '',
  readiness: '',
  expectedLength: '',
  durationMinutes: 45,
  sessionCount: 24,
  total_piasters: 408_000,
  sessionPrice_piasters: 17_000,
  offeredAt: '2026-12-12T10:00:00.000Z',
} as const;

const times: TimeRequestGetOutput = {
  open: null,
  nextAllowedAt: null,
  times: [
    { slotId: SLOT_A, dayOfWeek: 6, startTimeLocal: '10:00', position: 1, heldUntil: null },
    { slotId: SLOT_B, dayOfWeek: 2, startTimeLocal: '16:00', position: 2, heldUntil: null },
  ],
  lastSwap: null,
} as unknown as TimeRequestGetOutput;

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
/** As the screen writes it, marks and all: names and exact texts. */
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const plain = (text: string) => unmarked(text).replace(/[\u2066\u2067]/g, '');
const texts = () =>
  screen.queryAllByText(/./).map((node) => plain([node.props.children].flat().join('')));
const shown = (text: string) => texts().includes(plain(text));
const when = (direction: Direction, instant: string) =>
  said(direction, 'common.format.dateTime', {
    date: formatWeekdayDate(instant, CAIRO, localeOf(direction)),
    time: formatTime(instant, CAIRO, localeOf(direction)),
  });
const weekly = (direction: Direction, day: number, clock: string) =>
  said(direction, 'common.format.weekdayTime', {
    weekday: formatWeekday(day, localeOf(direction)),
    time: clock,
  });

let queries: QueryClient;
const within = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockPush.mockReset();
  mockReplace.mockReset();
  mockParams = { id: ENROLLMENT_ID };
  Object.assign(mockApi.api.programme, {
    timeRequests: {
      get: { query: jest.fn(async () => times) },
      nextMonth: { query: jest.fn(async () => ({ shown: false })) },
    },
  });
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('«اشتراكاتي»: the cards as drawn (diff B #20, #21)', () => {
  it('an active card: «تمت n من m», «حتى …», «الحلقة القادمة: …» on one line, no counts and no badge', async () => {
    mockApi.api.enrollments.list.query.mockResolvedValue({ items: [ongoing] });
    await inBothDirections(
      within(() => <Enrollments />),
      async (_rendered, direction) => {
        await waitFor(() =>
          expect(
            shown(said(direction, 'student.enrollments.card.done', { done: 3, total: 8 })),
          ).toBe(true),
        );
        expect(
          shown(
            said(direction, 'student.enrollments.card.until', {
              date: formatDate(lastOne.startsAt, CAIRO, localeOf(direction)),
            }),
          ),
        ).toBe(true);
        expect(
          shown(
            said(direction, 'student.enrollments.card.nextLine', {
              when: when(direction, nextOne.startsAt),
            }),
          ),
        ).toBe(true);
        expect(shown(said(direction, 'student.enrollments.stat.remaining'))).toBe(false);
        // In English the status and the tab are one word, «Active»: the badge is counted out by its tone's text.
        expect(
          texts().filter((text) => text === plain(said(direction, 'status.enrollment.confirmed'))),
        ).toHaveLength(direction === 'rtl' ? 0 : 1);
        expect(screen.getByRole('progressbar')).toBeTruthy();
      },
    );
  });

  it('an ended card: «… · اكتمل {date}», «تمت 8 من 8», and «احجز مجددًا» under the card, outside it', async () => {
    mockApi.api.enrollments.list.query.mockResolvedValue({ items: [ended], nextCursor: null });
    await inBothDirections(
      within(() => <EnrollmentsEnded onTab={jest.fn()} />),
      async (_rendered, direction) => {
        await waitFor(() =>
          expect(
            shown(said(direction, 'student.enrollments.card.done', { done: 8, total: 8 })),
          ).toBe(true),
        );
        expect(shown(said(direction, 'status.enrollment.completed'))).toBe(false);
        const again = screen.getByRole('button', {
          name: said(direction, 'student.enrollments.card.bookAgain', { gender: 'male' }),
        });
        // Not inside the pressable card: pressing it opens the teacher only, never the details.
        await fireEvent.press(again);
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(mockPush).toHaveBeenLastCalledWith({
          pathname: '/(student)/discovery/[teacherId]',
          params: { teacherId: TEACHER_ID },
        });
        mockPush.mockReset();
      },
    );
  });
});

describe('the details in each programme state open its own page (diff B #24–#26, #31)', () => {
  it('«الاشتراك بانتظار العرض»: the badge, the lede, «مواعيدك المحجوزة» and the closing line', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(detail());
    mockApi.api.programme.get.query.mockResolvedValue(programme());
    await inBothDirections(
      within(() => <EnrollmentDetail />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'programme.student.awaiting.reserved')),
        ).toBeTruthy();
        expect(shown(said(direction, 'programme.student.state.awaiting_offer'))).toBe(true);
        expect(
          shown(
            said(direction, 'programme.student.awaiting.lede', {
              gender: 'male',
              date: formatWeekdayDate(ASSESSED_AT, CAIRO, localeOf(direction)),
              when: when(direction, OFFER_DUE),
            }),
          ),
        ).toBe(true);
        expect(
          shown(
            weekly(direction, 6, formatTime('2026-12-12T08:00:00Z', CAIRO, localeOf(direction))),
          ),
        ).toBe(true);
        expect(shown(said(direction, 'programme.student.awaiting.held', { gender: 'male' }))).toBe(
          true,
        );
        // The general panel is not drawn on this page.
        expect(shown(said(direction, 'programme.student.title', { track: 'ijazah_track' }))).toBe(
          false,
        );
      },
    );
  });

  it('«احجز مجددًا: بانتظار العرض»: its two sentences', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(detail({ sessions: [], last: undefined }));
    mockApi.api.programme.get.query.mockResolvedValue(
      programme({ assessmentKind: 'none', assessmentPaid_piasters: 0 }),
    );
    await inBothDirections(
      within(() => <EnrollmentDetail />),
      async (_rendered, direction) => {
        await waitFor(() =>
          expect(
            shown(
              said(direction, 'programme.student.awaiting.ledeAgain', {
                gender: 'male',
                when: when(direction, OFFER_DUE),
              }),
            ),
          ).toBe(true),
        );
        expect(
          shown(said(direction, 'programme.student.awaiting.heldAgain', { gender: 'male' })),
        ).toBe(true);
      },
    );
  });

  it('«عرض الشيخ بعد التقييم»: its own page, the deadline banner, and the fixed pay and reject bar', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(
      detail({ programme: { state: 'offered', payBy: PAY_BY, payReminderFrom: null } }),
    );
    mockApi.api.programme.get.query.mockResolvedValue(
      programme({ state: 'offered', offer: OFFER, payBy: PAY_BY, monthCount: 3 }),
    );
    quoteServed(mockApi.api.programme.get.query, 2);
    await inBothDirections(
      within(() => <EnrollmentDetail />),
      async (_rendered, direction) => {
        expect(
          await screen.findByRole('header', {
            name: said(direction, 'programme.student.offer.title', { gender: 'male' }),
          }),
        ).toBeTruthy();
        expect(shown(said(direction, 'student.enrollmentDetail.title'))).toBe(false);
        expect(
          shown(
            said(direction, 'programme.student.offer.deadline', { when: when(direction, PAY_BY) }),
          ),
        ).toBe(true);
        expect(screen.getByTestId('sticky-footer')).toBeTruthy();
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'programme.student.cancel.action') }),
        );
        expect(
          await screen.findByText(said(direction, 'programme.student.cancel.dialog.text')),
        ).toBeTruthy();
      },
    );
  });

  it('«انتهت مهلة دفع العرض» while new bookings are off (002:T250): no «احجز من جديد»', async () => {
    newBookingsOff(mockApi);
    mockApi.api.enrollments.get.query.mockResolvedValue(
      detail({
        status: 'cancelled',
        programme: { state: 'closed', payBy: PAY_BY, payReminderFrom: null },
      }),
    );
    mockApi.api.programme.get.query.mockResolvedValue(
      programme({ state: 'closed', payBy: PAY_BY, offerLapsed: { bookAgainOpen: true } }),
    );
    await renderIn('rtl', within(() => <EnrollmentDetail />)());
    expect(
      await screen.findByRole('header', { name: said('rtl', 'programme.student.lapsed.title') }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: said('rtl', 'programme.student.lapsed.bookAgain') }),
      ).toBeNull(),
    );
  });

  it('«انتهت مهلة دفع العرض»: the result screen, «احجز من جديد» and «اشتراكاتي»', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(
      detail({
        status: 'cancelled',
        programme: { state: 'closed', payBy: PAY_BY, payReminderFrom: null },
      }),
    );
    mockApi.api.programme.get.query.mockResolvedValue(
      programme({ state: 'closed', payBy: PAY_BY, offerLapsed: { bookAgainOpen: true } }),
    );
    await inBothDirections(
      within(() => <EnrollmentDetail />),
      async (_rendered, direction) => {
        expect(
          await screen.findByRole('header', {
            name: said(direction, 'programme.student.lapsed.title'),
          }),
        ).toBeTruthy();
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'student.enrollments.title') }),
        );
        expect(mockReplace).toHaveBeenLastCalledWith('/(student)/(tabs)/enrollments');
        await fireEvent.press(
          screen.getByRole('button', {
            name: said(direction, 'programme.student.lapsed.bookAgain'),
          }),
        );
        expect(mockPush).toHaveBeenLastCalledWith({
          pathname: '/(student)/discovery/[teacherId]',
          params: { teacherId: TEACHER_ID },
        });
      },
    );
  });
});

describe('«حجز حلقة التقييم مجانًا» and «تم حجز حلقة التقييم» (diff B #27, #28)', () => {
  const current: CheckoutCurrentOutput = {
    hold: {
      holdId: HOLD_ID,
      expiresAt: '2026-12-10T10:00:00.000Z',
      payBy: 'hold_expiry',
      summary: {
        teacher: { teacherId: TEACHER_ID, displayName: TEACHER },
        subject: summary.subject,
        track: 'recitation',
        sessionCount: 1,
        sessionDurationMinutes: 30,
        price_piasters: 10_000,
        price: { currency: 'EGP', amount_minor: 10_000 },
      },
      firstSession: { localDate: '2026-12-12', startsAt: ASSESSED_AT },
      lastSession: { localDate: '2026-12-12', startsAt: ASSESSED_AT },
    },
  } as unknown as CheckoutCurrentOutput;

  it('the confirm page: the rows, the line, and «تأكيد الحجز» books free on the hold, then the result', async () => {
    mockParams = { track: 'recitation' };
    mockApi.api.checkout.current.query.mockResolvedValue(current);
    mockApi.api.booking.assessment.bookFree.mutate.mockResolvedValue({
      enrollmentId: ENROLLMENT_ID,
    });
    await inBothDirections(
      within(() => <FreeAssessmentConfirm />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(
            said(direction, 'programme.student.freeConfirm.note', { gender: 'male' }),
          ),
        ).toBeTruthy();
        expect(shown(when(direction, ASSESSED_AT))).toBe(true);
        expect(shown(said(direction, 'programme.student.profile.free'))).toBe(true);
        await fireEvent.press(
          screen.getByRole('button', {
            name: said(direction, 'programme.student.freeConfirm.confirm'),
          }),
        );
        await waitFor(() =>
          expect(mockReplace).toHaveBeenLastCalledWith({
            pathname: '/(student)/programme/assessment-booked',
            params: { id: ENROLLMENT_ID },
          }),
        );
        expect(mockApi.api.booking.assessment.bookFree.mutate).toHaveBeenLastCalledWith(
          expect.objectContaining({ holdId: HOLD_ID }),
        );
      },
    );
  });

  it('«موعدك الأسبوعي» lists every time the hold keeps (002:T266, PR #185 r1 m27)', async () => {
    mockParams = { track: 'recitation' };
    const TUESDAY = '2026-12-15T14:00:00.000Z';
    mockApi.api.checkout.current.query.mockResolvedValue({
      hold: {
        ...current.hold!,
        weeklyTimes: [
          { slotId: 'a', dayOfWeek: 6, startTimeLocal: '10:00', startsAt: ASSESSED_AT },
          { slotId: 'b', dayOfWeek: 2, startTimeLocal: '16:00', startsAt: TUESDAY },
        ],
      },
    });
    await inBothDirections(
      within(() => <FreeAssessmentConfirm />),
      async (_rendered, direction) => {
        const value = (day: number, instant: string) =>
          said(direction, 'student.checkout.weeklyTimeValue', {
            weekday: formatWeekday(day, localeOf(direction)),
            time: formatTime(instant, CAIRO, localeOf(direction)),
          });
        expect(
          await screen.findByText(
            value(6, ASSESSED_AT) +
              said(direction, 'student.checkout.timesJoin') +
              value(2, TUESDAY),
          ),
        ).toBeTruthy();
      },
    );
  });

  it('nothing is booked before «تأكيد الحجز» is pressed', async () => {
    mockParams = { track: 'recitation' };
    mockApi.api.checkout.current.query.mockResolvedValue(current);
    await inBothDirections(
      within(() => <FreeAssessmentConfirm />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(
            said(direction, 'programme.student.freeConfirm.note', { gender: 'male' }),
          ),
        ).toBeTruthy();
        expect(mockApi.api.booking.assessment.bookFree.mutate).not.toHaveBeenCalled();
      },
    );
  });

  it('the result: the title, the rows, «اشتراكاتي» and «الرئيسية»', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(
      detail({
        sessions: [{ ...assessment, status: 'scheduled' }],
        next: { ...assessment, status: 'scheduled' },
      }),
    );
    await inBothDirections(
      within(() => <AssessmentBooked />),
      async (_rendered, direction) => {
        expect(
          await screen.findByRole('header', {
            name: said(direction, 'programme.student.booked.title'),
          }),
        ).toBeTruthy();
        expect(shown(when(direction, ASSESSED_AT))).toBe(true);
        expect(shown(TEACHER)).toBe(true);
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'student.enrollments.title') }),
        );
        expect(mockReplace).toHaveBeenLastCalledWith('/(student)/(tabs)/enrollments');
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'common.action.home') }),
        );
        expect(mockReplace).toHaveBeenLastCalledWith('/(student)/(tabs)');
      },
    );
  });
});
