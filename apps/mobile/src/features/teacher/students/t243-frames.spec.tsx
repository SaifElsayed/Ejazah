// 002:T243 (diff D #19–#21; frames te22–te24): «طلابي». The track's badge beside the name and no
// status; «الحلقة n من m» counted by what counts (003:T140), never the stored sequence number; with
// no student at all the header and the empty state alone, the tabs only while a past student exists.
import type {
  ListedSession,
  TeacherStudentItem,
  TeacherStudentsListInput,
} from '@ijazah/contracts';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react-native';

import {
  inBothDirections,
  nodesOf,
  renderIn,
  unmarked,
} from '../../../design/primitives/__tests__/harness';
import { translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import { fakeApi } from '../../shared/__tests__/api-double';
import { TeacherStudents, TeacherStudentsEnded } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), setParams: jest.fn() },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (effect: () => undefined | (() => void)) =>
    jest.requireActual<typeof import('react')>('react').useEffect(effect, [effect]),
}));

const CAIRO = 'Africa/Cairo';
/** The stored number is 7; 4 of the 12 counted before it. */
const next: ListedSession = {
  sessionId: '0193a6f0-0000-7000-8000-000000000507',
  sequenceNumber: 7,
  localDate: '2026-12-09',
  startTimeLocal: '16:00',
  timezone: CAIRO,
  startsAt: '2026-12-09T14:00:00.000Z',
  endsAt: '2026-12-09T15:00:00.000Z',
  status: 'scheduled',
  pendingCancellation: false,
  disputed: false,
};
const ZIAD: TeacherStudentItem = {
  enrollmentId: '0193a6f0-0000-7000-8000-0000000000e1',
  student: {
    studentId: '0193a6f0-0000-7000-8000-0000000000b9',
    displayName: 'زياد سامي',
    displayNameOrNull: 'زياد سامي',
    deleted: false,
  },
  summary: {
    subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'قرآن', nameEn: 'Quran' },
    track: 'ijazah_track',
    sessionCount: 12,
    sessionDurationMinutes: 60,
  },
  status: 'confirmed',
  paused: false,
  upcoming: 8,
  completed: 4,
  remaining: 8,
  next,
};
const { next: _next, ...withoutNext } = ZIAD;
const PAST: TeacherStudentItem = {
  ...withoutNext,
  status: 'completed',
  upcoming: 0,
  completed: 12,
  remaining: 0,
};

let queries: QueryClient;
const within = (Screen: () => React.JSX.Element | null) => () => (
  <QueryClientProvider client={queries}>
    <Screen />
  </QueryClientProvider>
);
const textsOf = (rendered: Parameters<typeof nodesOf>[0]) =>
  nodesOf(rendered).flatMap(({ children }) =>
    (children ?? []).flatMap((child) => (typeof child === 'string' ? [unmarked(child)] : [])),
  );
function answering(active: readonly TeacherStudentItem[], ended: readonly TeacherStudentItem[]) {
  mockApi.api.teacher.students.list.query.mockImplementation(async (raw) => ({
    items: [...((raw as TeacherStudentsListInput).tab === 'active' ? active : ended)],
  }));
}

beforeEach(() => {
  mockApi = fakeApi();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, { role: 'teacher', timezone: CAIRO });
});

describe('«طلابي» (te22, te23)', () => {
  it('a current student: the name then its track, no status, «الحلقة 5 من 12» by what counted', async () => {
    answering([ZIAD], []);
    await inBothDirections(within(TeacherStudents), async (rendered, direction) => {
      const locale = direction === 'rtl' ? 'ar' : 'en';
      expect(await screen.findByText('زياد سامي')).toBeTruthy();
      expect(screen.queryByText(translate(locale, 'status.enrollment.confirmed'))).toBeNull();
      const texts = textsOf(rendered);
      // The badge follows the name on its line, before the row's second line.
      expect(texts.indexOf(unmarked(translate(locale, 'common.track.ijazahTrack')))).toBe(
        texts.indexOf('زياد سامي') + 1,
      );
      if (direction === 'rtl') {
        expect(texts.some((text) => text.startsWith('الحلقة 5 من 12 · '))).toBe(true);
      }
    });
  });

  it('a past student: «12 من 12» and the track, no status', async () => {
    answering([], [PAST]);
    const rendered = await renderIn(
      'rtl',
      within(() => <TeacherStudentsEnded onTab={jest.fn()} />)(),
    );
    expect(await screen.findByText('زياد سامي')).toBeTruthy();
    expect(textsOf(rendered)).toContain('12 من 12');
    expect(screen.queryByText(translate('ar', 'status.enrollment.completed'))).toBeNull();
  });
});

describe('«طلابي» with nobody (te24)', () => {
  it('the header and the empty state alone, no tabs', async () => {
    answering([], []);
    await renderIn('rtl', within(TeacherStudents)());
    expect(await screen.findByText('لا طلاب بعد')).toBeTruthy();
    await waitFor(() =>
      expect(mockApi.api.teacher.students.list.query).toHaveBeenCalledWith({ tab: 'ended' }),
    );
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
  });

  it('with past students only: the tabs, the way to them', async () => {
    answering([], [PAST]);
    await renderIn('rtl', within(TeacherStudents)());
    expect(await screen.findByText('لا طلاب بعد')).toBeTruthy();
    await waitFor(() => expect(screen.queryAllByRole('tab')).toHaveLength(2));
  });
});
