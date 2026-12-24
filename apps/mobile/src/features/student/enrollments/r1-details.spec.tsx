// 002:T266 (PR #185 r1 m4, m6, m11, m16): the student's subscription page by its state. An ended one draws
// no weekly time and no bar, and its head keeps the track, how it ended, what was held and its last
// day; one awaiting its payment keeps both. A closed complaint stands under the head card, before the
// sessions. A state with a page of its own is never drawn as the details first.
import type {
  EnrollmentsGetOutput,
  ListedSession,
  MeOutput,
  ProgrammeGetOutput,
  SessionStatus,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import {
  inBothDirections,
  renderIn,
  unmarked,
  wordsOf,
} from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatDate, formatEachWeekday, formatTime, weekdayIn } from '../../../lib/formatters';
import { fakeApi } from '../../shared/__tests__/api-double';
import { EnrollmentDetail } from './screens/EnrollmentDetail';

let mockApi = fakeApi();
const mockDecision = jest.fn<(input?: unknown) => Promise<unknown>>();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn() },
  useLocalSearchParams: () => ({ id: '0193a6f0-0000-7000-8000-0000000000e1' }),
}));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const CAIRO = 'Africa/Cairo';
const TEACHER = 'الشيخ أحمد المصري';
const NOTE = 'تواصلنا مع الشيخ وتعهّد بالحضور في مواعيده.';

/** A Tuesday of December 2026 at 20:00 in Cairo. */
const held = (n: number, day: string, status: SessionStatus): ListedSession => ({
  sessionId: `0193a6f0-0000-7000-8000-0000000005${String(n).padStart(2, '0')}`,
  sequenceNumber: n,
  localDate: day,
  startTimeLocal: '20:00',
  timezone: CAIRO,
  startsAt: `${day}T18:00:00.000Z`,
  endsAt: `${day}T18:45:00.000Z`,
  status,
  pendingCancellation: false,
  disputed: false,
  counts: status === 'done',
});
const DONE = held(1, '2026-12-01', 'done');
const LAST = held(2, '2026-12-08', 'done');
const OFF = held(3, '2026-12-15', 'cancelled_by_admin');
const AHEAD = held(3, '2026-12-15', 'scheduled');

function detail(of: Partial<EnrollmentsGetOutput>): EnrollmentsGetOutput {
  return {
    enrollmentId: ENROLLMENT_ID,
    teacher: {
      teacherId: '0193a6f0-0000-7000-8000-0000000000d1',
      displayName: TEACHER,
      displayNameOrNull: TEACHER,
      deleted: false,
    },
    summary: {
      subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ', nameEn: 'Hifz' },
      track: 'recitation',
      sessionCount: 3,
      sessionDurationMinutes: 45,
    },
    status: 'confirmed',
    paused: false,
    last: OFF,
    upcoming: 0,
    completed: 2,
    remaining: 1,
    sessions: [DONE, LAST, OFF],
    complaintOpen: false,
    ijazahRequest: null,
    ...of,
  };
}

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const weekly = (direction: Direction, { startsAt }: ListedSession) =>
  said(direction, 'common.time.weeklySlot', {
    weekday: formatEachWeekday(weekdayIn(startsAt, CAIRO), localeOf(direction)),
    time: formatTime(startsAt, CAIRO, localeOf(direction)),
  });

let queries: QueryClient;
const page = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <EnrollmentDetail />
  </QueryClientProvider>
);
const answer = (of: Partial<EnrollmentsGetOutput>) =>
  mockApi.api.enrollments.get.query.mockResolvedValue(detail(of));

beforeEach(() => {
  mockApi = fakeApi();
  mockDecision.mockReset().mockResolvedValue({});
  Object.assign(mockApi.api, { sessions: { complaint: { decision: { query: mockDecision } } } });
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, {
    userId: '0193a6f0-0000-7000-8000-000000000001',
    timezone: CAIRO,
    gender: 'male',
  } as MeOutput);
});
afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('an ended subscription (m4, m16; frames st152 to st155)', () => {
  it.each<[EnrollmentsGetOutput['status'], MessageKey]>([
    ['completed', 'status.enrollment.ended'],
    ['cancelled', 'status.enrollment.cancelled'],
    ['terminated_no_show', 'status.enrollment.terminatedNoShow'],
  ])(
    '%s: the track, how it ended, what was held and its last day; no weekly time, no bar',
    async (status, badge) => {
      answer({ status });
      await inBothDirections(page, async (_rendered, direction) => {
        expect(
          await screen.findByText(
            said(direction, 'student.enrollmentDetail.ended', {
              done: 2,
              total: 3,
              date: formatDate(LAST.startsAt, CAIRO, localeOf(direction)),
            }),
          ),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, badge))).toBeTruthy();
        expect(screen.getByText(said(direction, 'common.track.recitation'))).toBeTruthy();
        expect(screen.queryByText(weekly(direction, OFF))).toBeNull();
        expect(screen.queryByRole('progressbar')).toBeNull();
      });
    },
  );

  it('one awaiting its payment keeps its weekly time and its bar', async () => {
    answer({ status: 'pending_payment', next: AHEAD, last: AHEAD, sessions: [DONE, LAST, AHEAD] });
    await inBothDirections(page, async (_rendered, direction) => {
      expect(await screen.findByText(weekly(direction, AHEAD))).toBeTruthy();
      expect(screen.getByRole('progressbar')).toBeTruthy();
    });
  });
});

describe('a closed complaint (m6; frame `cmp=c`)', () => {
  it('stands under the head card, before the sessions', async () => {
    mockDecision.mockResolvedValue({
      decision: { outcome: 'continued', note: NOTE, decidedAt: '2026-12-09T10:00:00.000Z' },
    });
    answer({ next: AHEAD, last: AHEAD, sessions: [DONE, LAST, AHEAD] });
    const rendered = await renderIn('rtl', page());
    await screen.findByText(said('rtl', 'student.complaint.decided.continued'));
    const drawn = unmarked(wordsOf(rendered));
    const at = (key: MessageKey) => drawn.indexOf(unmarked(said('rtl', key)));
    expect(at('student.complaint.decided.continued')).toBeLessThan(
      at('common.enrollmentDetails.upcomingSessions'),
    );
    expect(drawn).toContain(NOTE);
  });
});

describe('a state with its own page (m11)', () => {
  const programme = {
    enrollmentId: ENROLLMENT_ID,
    state: 'awaiting_offer',
    offerDueAt: '2026-12-13T08:00:00.000Z',
    offerTerms: null,
    offer: null,
    payBy: null,
    payReminderFrom: null,
    monthCount: null,
    monthsPaid: 0,
    nextDueAt: null,
    card: null,
    paused: null,
    assessmentKind: 'paid',
    payBlocked: false,
    stopRequestFrom: null,
    stopRequestOpen: false,
  } as unknown as ProgrammeGetOutput;

  it('loads until the state is read, never drawing the details first', async () => {
    answer({
      programme: { state: 'awaiting_offer', payBy: null, payReminderFrom: null },
      sessions: [DONE],
      last: DONE,
    });
    Object.assign(mockApi.api.programme, {
      timeRequests: { get: { query: jest.fn(async () => ({ times: [] })) } },
    });
    let arrive: (read: ProgrammeGetOutput) => void = () => undefined;
    mockApi.api.programme.get.query.mockReturnValue(
      new Promise<ProgrammeGetOutput>((resolve) => {
        arrive = resolve;
      }),
    );
    await renderIn('rtl', page());
    await waitFor(() => expect(mockApi.api.programme.get.query).toHaveBeenCalled());
    expect(screen.queryByText(TEACHER)).toBeNull();
    await act(async () => arrive(programme));
    expect(
      await screen.findByText(said('rtl', 'programme.student.state.awaiting_offer')),
    ).toBeTruthy();
    expect(screen.getByText(TEACHER)).toBeTruthy();
  });
});
