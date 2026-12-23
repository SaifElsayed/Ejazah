// T046 (FR-495; contracts/app-surface.md, "Phase 2's lists, widened additively"): the student's ended
// tab, the `(student)/enrollments/ended` route, in both languages. It draws each status the ended tab
// holds as its badge: `completed`, `terminated_no_show`, and `cancelled`, which is how an enrollment
// the administration, the teacher's suspension or an account's deletion ended reads (the lists
// answer no `cancellationReason`; the note under T046, Q9 (a)). A failed read says its words through
// `genericErrorKey` (T065): a `RATE_LIMITED` refusal reads «طلبات كثيرة…», on opening and on the next
// page.
import type { MeOutput, StudentEnrollmentItem } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactElement } from 'react';

import EnrollmentsEndedRoute from '../../../app/(student)/enrollments/ended';
import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { apiError, fakeApi, newBookingsOff } from '../../shared/__tests__/api-double';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({}),
}));

// 002:T235: a woman student's teacher is «المعلمة …»; a name already titled is not titled again.
const TEACHER = 'المعلمة مريم المصري';
const CURSOR = '0193a6f0-0000-7000-8000-0000000000e1';

const me: MeOutput = {
  userId: '0193a6f0-0000-7000-8000-000000000001',
  role: 'student',
  displayName: 'أمل حسن',
  email: 'amal@example.com',
  gender: 'female',
  dateOfBirth: '2004-03-12',
  preferredLanguage: 'ar',
  timezone: 'Asia/Riyadh',
  signInMethod: 'google',
  memberSince: '2026-02-02T09:00:00Z',
  accountStatus: 'active',
  landing: 'student_home',
};

type EndedStatus = 'completed' | 'terminated_no_show' | 'cancelled';

/** An ended enrollment of `status`, with no session ahead. */
function endedAs(status: EndedStatus, id = 'e1'): StudentEnrollmentItem {
  return {
    enrollmentId: `0193a6f0-0000-7000-8000-0000000000${id}`,
    teacher: {
      teacherId: '0193a6f0-0000-7000-8000-0000000000d1',
      displayName: TEACHER,
      displayNameOrNull: TEACHER,
      deleted: false,
    },
    summary: {
      subject: {
        id: '0193a6f0-0000-7000-8000-0000000000a1',
        nameAr: 'حفظ القرآن',
        nameEn: 'Quran',
      },
      track: 'recitation',
      sessionCount: 8,
      sessionDurationMinutes: 45,
    },
    status,
    paused: false,
    upcoming: 0,
    completed: 3,
    remaining: 5,
  };
}

/** An ended enrollment as a server that answers `bookAgainOpen` sends it (006:T052). */
const bookable = (
  bookAgainOpen: boolean | undefined,
  id?: string,
  teacherId = '0193a6f0-0000-7000-8000-0000000000d1',
): StudentEnrollmentItem => {
  const item = endedAs('completed', id);
  return {
    ...item,
    teacher: { ...item.teacher, teacherId },
    ...(bookAgainOpen === undefined ? {} : { bookAgainOpen }),
  };
};

const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);
/** A `RATE_LIMITED` refusal; with `seconds`, the time until its window ends (T062's detail). */
const rateLimited = (seconds?: string) =>
  apiError(
    'RATE_LIMITED',
    seconds === undefined ? [] : [{ path: 'retryAfterSeconds', code: seconds }],
  );
const list = () => mockApi.api.enrollments.list.query;

let queries: QueryClient;
const ended = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <EnrollmentsEndedRoute />
  </QueryClientProvider>
);

beforeEach(() => {
  jest.clearAllMocks();
  mockApi = fakeApi();
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});
afterEach(async () => {
  await cleanup();
  onlineManager.setOnline(true);
  queries.clear();
});

describe('the student’s ended tab draws each status as its badge (T046, FR-495)', () => {
  // 002:T237 (`enr`'s ended tab): a completed one draws no badge, its line says it; the others keep theirs.
  it('an enrollment completed: no badge', async () => {
    list().mockResolvedValue({ items: [endedAs('completed')] });
    await inBothDirections(ended, async (_rendered, direction) => {
      expect(await screen.findByText(TEACHER)).toBeTruthy();
      expect(screen.queryByText(said(direction, 'status.enrollment.completed'))).toBeNull();
    });
  });

  it.each<[string, EndedStatus, MessageKey]>([
    ['terminated_no_show', 'terminated_no_show', 'status.enrollment.terminatedNoShow'],
    [
      'cancelled: ended by the administration, the teacher’s suspension or an account’s deletion',
      'cancelled',
      'status.enrollment.cancelled',
    ],
  ])('an enrollment %s', async (_name, status, badge) => {
    list().mockResolvedValue({ items: [endedAs(status)] });
    await inBothDirections(ended, async (_rendered, direction) => {
      expect(await screen.findByText(TEACHER)).toBeTruthy();
      expect(screen.getByText(said(direction, badge))).toBeTruthy();
    });
    expect(list()).toHaveBeenCalledWith({ tab: 'ended' });
  });
});

describe('the student’s ended tab says a failed read through genericErrorKey (T046, T065)', () => {
  it('a read on opening refused RATE_LIMITED: «طلبات كثيرة…», never the generic error', async () => {
    list().mockRejectedValue(rateLimited());
    await inBothDirections(ended, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'common.state.rateLimited'))).toBeTruthy();
      expect(screen.queryByText(said(direction, 'common.state.loadError'))).toBeNull();
    });
  });

  it.each<Direction>(['rtl', 'ltr'])(
    'a next page refused RATE_LIMITED says when to try again (%s)',
    async (direction) => {
      list()
        .mockResolvedValueOnce({ items: [endedAs('completed')], nextCursor: CURSOR })
        .mockRejectedValueOnce(rateLimited('61'));
      await renderIn(direction, ended());
      expect(await screen.findByText(TEACHER)).toBeTruthy();
      await fireEvent(screen.getByTestId('ended-enrollments'), 'onEndReached');
      expect(
        await screen.findByText(said(direction, 'common.state.rateLimitedIn', { count: 2 })),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'common.state.loadError'))).toBeNull();
      expect(list()).toHaveBeenLastCalledWith({ tab: 'ended', cursor: CURSOR });
    },
  );
});

// 006:T052 (SRS DEC-146; FR-803): «احجز مجددًا مع الشيخ» under each ended enrollment the server
// answers as open to booking again; it opens the teacher's page, and the card still the details.
describe('«احجز مجددًا مع الشيخ» under an ended enrollment (006:T052, FR-803)', () => {
  const OTHER_TEACHER = '0193a6f0-0000-7000-8000-0000000000d2';
  const bookAgain = (direction: Direction, gender: 'male' | 'female') =>
    said(direction, 'student.enrollments.card.bookAgain', { gender });

  it('shown on the cards the server says are open, and on no other', async () => {
    list().mockResolvedValue({
      items: [bookable(true, 'e1'), bookable(false, 'e2'), bookable(undefined, 'e3')],
    });
    await inBothDirections(ended, async (_rendered, direction) => {
      expect(await screen.findAllByText(TEACHER, { exact: false })).toHaveLength(3);
      expect(screen.getAllByRole('button', { name: bookAgain(direction, 'female') })).toHaveLength(
        1,
      );
    });
  });

  it('hidden while new bookings are off, the card still there (002:T250)', async () => {
    newBookingsOff(mockApi);
    list().mockResolvedValue({ items: [bookable(true, 'e1')] });
    await inBothDirections(ended, async (_rendered, direction) => {
      expect(await screen.findByText(TEACHER, { exact: false })).toBeTruthy();
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: bookAgain(direction, 'female') })).toBeNull(),
      );
    });
  });

  it('opens that card’s own teacher’s page; the card itself opens the details', async () => {
    list().mockResolvedValue({
      items: [bookable(true, 'e1'), bookable(true, 'e2', OTHER_TEACHER)],
    });
    await renderIn('rtl', ended());
    const buttons = await screen.findAllByRole('button', { name: bookAgain('rtl', 'female') });
    await fireEvent.press(buttons[1] as (typeof buttons)[number]);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/(student)/discovery/[teacherId]',
      params: { teacherId: OTHER_TEACHER },
    });
    await fireEvent.press(screen.getAllByText(TEACHER)[0] as ReturnType<typeof screen.getByText>);
    expect(router.push).toHaveBeenCalledTimes(2);
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/(student)/enrollments/[id]',
      params: { id: bookable(true, 'e1').enrollmentId },
    });
  });

  it('names the teacher by the student’s own gender: «المعلمة» to a student of hers, «الشيخ» to a student of his', async () => {
    expect(bookAgain('rtl', 'female')).toBe('احجزي مجددًا مع المعلمة');
    expect(bookAgain('rtl', 'male')).toBe('احجز مجددًا مع الشيخ');
    list().mockResolvedValue({ items: [bookable(true)] });
    queries.setQueryData(ME_QUERY_KEY, { ...me, gender: 'male' });
    await renderIn('rtl', ended());
    expect(await screen.findByRole('button', { name: bookAgain('rtl', 'male') })).toBeTruthy();
    expect(screen.queryByRole('button', { name: bookAgain('rtl', 'female') })).toBeNull();
  });
});
