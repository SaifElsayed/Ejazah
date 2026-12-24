// 002:T266 (PR #185 r1 M11, M12; FR-393, P91): the weekly times are the teacher's clock, so a screen or
// a sheet that writes them names the teacher's city once while the student's clock differs, and never
// where the two agree; a session's line names no city either where they agree. The zone is the one the
// enrollment's own sessions carry; with none served, no city is claimed.
import type {
  EnrollmentsGetOutput,
  ListedSession,
  MeOutput,
  ProgrammeGetOutput,
  TimeRequestGetOutput,
  TimeRequestNextMonthOutput,
  TimeRequestView,
} from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import {
  formatTime,
  formatWallClock,
  formatEachWeekday,
  formatWeekday,
  formatWeekdayDate,
} from '../../../lib/formatters';
import { fakeApi } from '../../shared/__tests__/api-double';
import { AssessmentBooked } from '../programme/screens/AssessmentBooked';
import { EnrollmentTimes } from './components/EnrollmentTimes';
import { NextMonthSection } from './components/NextMonthSection';
import { SessionWhen } from './components/SessionWhen';
import { TimeRequestCard } from './components/TimeRequestCard';
import { WeeklyChangeSheet } from './components/WeeklyChangeSheet';
import { EnrollmentDetail } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const mockId = ENROLLMENT_ID;
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({ id: mockId }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'key' }));

const CAIRO = 'Africa/Cairo';
const RIYADH = 'Asia/Riyadh';
const FAR = '2099-01-01T00:00:00.000Z';
const PAST = '2026-01-01T00:00:00.000Z';
const SLOT = {
  slotId: '0193a6f0-0000-7000-8000-000000000801',
  dayOfWeek: 6,
  startTimeLocal: '19:00',
  durationMinutes: 45,
};
const OTHER = { ...SLOT, slotId: '0193a6f0-0000-7000-8000-000000000802', dayOfWeek: 0 };

/** Saturday at 19:00 in the teacher's Riyadh, 18:00 in Cairo. */
const session: ListedSession = {
  sessionId: '0193a6f0-0000-7000-8000-000000000501',
  sequenceNumber: 1,
  localDate: '2026-12-26',
  startTimeLocal: '19:00',
  timezone: RIYADH,
  startsAt: '2026-12-26T16:00:00.000Z',
  endsAt: '2026-12-26T16:45:00.000Z',
  status: 'scheduled',
  pendingCancellation: false,
  disputed: false,
};
const enrollment = (of: Partial<EnrollmentsGetOutput> = {}): EnrollmentsGetOutput => ({
  enrollmentId: ENROLLMENT_ID,
  teacher: {
    teacherId: '0193a6f0-0000-7000-8000-0000000000d1',
    displayName: 'أحمد',
    displayNameOrNull: 'أحمد',
    deleted: false,
  },
  summary: {
    subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ', nameEn: 'Quran' },
    track: 'recitation',
    sessionCount: 8,
    sessionDurationMinutes: 45,
  },
  status: 'confirmed',
  paused: false,
  next: session,
  last: session,
  upcoming: 1,
  completed: 0,
  remaining: 8,
  sessions: [session],
  complaintOpen: false,
  ijazahRequest: null,
  programme: { state: 'awaiting_offer', payBy: null, payReminderFrom: null },
  ...of,
});
const awaiting = {
  state: 'awaiting_offer',
  offerDueAt: FAR,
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
  assessmentKind: 'free',
  assessmentPaid_piasters: 0,
} as unknown as ProgrammeGetOutput;
const request: TimeRequestView = {
  id: '0193a6f0-0000-7000-8000-0000000000a2',
  enrollmentId: ENROLLMENT_ID,
  kind: 'swap',
  sentBy: 'student',
  state: 'open',
  replaced: SLOT,
  proposed: OTHER,
  answerDueAt: FAR,
  pausedAt: null,
  graceEndsAt: PAST,
  createdAt: PAST,
  closedAt: null,
  proposedActive: true,
} as unknown as TimeRequestView;
const times = (open: TimeRequestView | null = null) =>
  ({
    open,
    nextAllowedAt: null,
    times: [{ ...SLOT, position: 1, heldUntil: null }],
    lastSwap: null,
  }) as unknown as TimeRequestGetOutput;
const nextMonth = {
  shown: true,
  sendable: false,
  opensAt: PAST,
  cutoffAt: FAR,
  times: [SLOT],
  cap: 7,
  cut: [],
  leaving: [],
} as unknown as TimeRequestNextMonthOutput;

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const city = (direction: Direction, zone: string) => cityOf(zone, localeOf(direction)) ?? zone;
const note = (direction: Direction) =>
  said(direction, 'common.format.timeZone', { city: city(direction, RIYADH) });
const naming = (direction: Direction, zone: string) =>
  screen.queryAllByText(new RegExp(city(direction, zone)));

let queries: QueryClient;
const within = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);
const viewerIn = (timezone: string) =>
  queries.setQueryData(ME_QUERY_KEY, { gender: 'male', timezone } as MeOutput);
let requests: Record<'get' | 'nextMonth', { query: jest.Mock<() => Promise<unknown>> }>;

beforeEach(() => {
  mockApi = fakeApi();
  requests = {
    get: { query: jest.fn(async (): Promise<unknown> => times()) },
    nextMonth: { query: jest.fn(async (): Promise<unknown> => nextMonth) },
  };
  Object.assign(mockApi.api.programme, { timeRequests: requests });
  mockApi.api.enrollments.get.query.mockResolvedValue(enrollment());
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(async () => {
  await cleanup();
  queries.clear();
});

/** Every screen and sheet that writes a weekly time on the teacher's clock. */
const PLACES: readonly [string, (zone: string) => ReactElement, () => void][] = [
  [
    '«تغيير الموعد الأسبوعي»',
    (zone) => (
      <WeeklyChangeSheet
        enrollmentId={ENROLLMENT_ID}
        zone={zone}
        clock={session}
        onClose={() => undefined}
      />
    ),
    () => undefined,
  ],
  [
    'the open request’s card',
    (zone) => (
      <TimeRequestCard enrollmentId={ENROLLMENT_ID} zone={zone} clock={session} name="أحمد" />
    ),
    () => requests.get.query.mockResolvedValue(times(request)),
  ],
  [
    '«تجديد الاشتراك»',
    (zone) => <NextMonthSection enrollmentId={ENROLLMENT_ID} zone={zone} clock={session} />,
    () => undefined,
  ],
  ['«تم حجز حلقة التقييم»', () => <AssessmentBooked />, () => undefined],
  [
    '«مواعيدك المحجوزة»',
    () => <EnrollmentDetail />,
    () => {
      mockApi.api.programme.get.query.mockResolvedValue(awaiting);
    },
  ],
];

describe.each(PLACES)('%s (M11, M12)', (_name, ui, serve) => {
  // The weekly time itself, never a session's row, which carries its date.
  // The query reads a no-break space as a plain one.
  const weekday = (direction: Direction) =>
    new RegExp(
      `${formatWeekday(SLOT.dayOfWeek, localeOf(direction))}[^0-9]*${formatWallClock(SLOT.startTimeLocal, localeOf(direction))}`.replace(
        /\u00a0/gu,
        ' ',
      ),
    );

  it('names the teacher’s city once for a student on another clock', async () => {
    serve();
    await inBothDirections(
      within(() => {
        viewerIn(CAIRO);
        return ui(CAIRO);
      }),
      async (_rendered, direction) => {
        // A page's first drawing: on a busy machine it takes longer than the usual second.
        await waitFor(
          () => expect(screen.queryAllByText(weekday(direction)).length).toBeGreaterThan(0),
          { timeout: 10_000 },
        );
        expect(screen.getAllByText(note(direction))).toHaveLength(1);
      },
    );
  }, 30_000);

  it('names no city where the two clocks agree', async () => {
    serve();
    await inBothDirections(
      within(() => {
        viewerIn(RIYADH);
        return ui(RIYADH);
      }),
      async (_rendered, direction) => {
        // A page's first drawing: on a busy machine it takes longer than the usual second.
        await waitFor(
          () => expect(screen.queryAllByText(weekday(direction)).length).toBeGreaterThan(0),
          { timeout: 10_000 },
        );
        expect(naming(direction, RIYADH)).toHaveLength(0);
      },
    );
  });
});

describe('a line names a city only where there are two clocks to tell apart (M12, P91)', () => {
  const slotLine = (direction: Direction) =>
    said(direction, 'common.time.weeklySlot', {
      weekday: formatEachWeekday(SLOT.dayOfWeek, localeOf(direction)),
      time: formatWallClock(SLOT.startTimeLocal, localeOf(direction)),
    });
  const weeklyTimes = (zone: string, sessions: readonly ListedSession[]) =>
    within(() => (
      <EnrollmentTimes
        enrollmentId={ENROLLMENT_ID}
        zone={zone}
        clock={sessions[0]}
        sessions={sessions}
        fallback={null}
      />
    ));

  it('the weekly line: no city on one clock, each line named on two', async () => {
    await inBothDirections(weeklyTimes(RIYADH, [session]), async (_rendered, direction) => {
      expect(await screen.findByText(slotLine(direction))).toBeTruthy();
      expect(naming(direction, RIYADH)).toHaveLength(0);
    });
    await inBothDirections(weeklyTimes(CAIRO, [session]), async (_rendered, direction) => {
      await waitFor(() => expect(naming(direction, RIYADH)).toHaveLength(1));
      expect(naming(direction, CAIRO)).toHaveLength(1);
    });
  });

  it('the weekly line with no session to tell the teacher’s zone by: the time, no city claimed', async () => {
    await inBothDirections(weeklyTimes(CAIRO, []), async (_rendered, direction) => {
      expect(await screen.findByText(slotLine(direction))).toBeTruthy();
      expect(naming(direction, CAIRO)).toHaveLength(0);
    });
  });

  it('a session’s line on one clock', async () => {
    await inBothDirections(
      () => <SessionWhen session={session} zone={RIYADH} />,
      (_rendered, direction) => {
        const locale = localeOf(direction);
        expect(
          screen.getByText(
            said(direction, 'common.format.dateTime', {
              date: formatWeekdayDate(session.startsAt, RIYADH, locale),
              time: said(direction, 'common.time.range', {
                start: formatTime(session.startsAt, RIYADH, locale),
                end: formatTime(session.endsAt, RIYADH, locale),
              }),
            }),
          ),
        ).toBeTruthy();
        expect(naming(direction, RIYADH)).toHaveLength(0);
      },
    );
  });
});
