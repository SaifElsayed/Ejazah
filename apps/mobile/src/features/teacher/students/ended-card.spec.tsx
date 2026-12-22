// 002:T241 (diff C, round 1, 13; `tended`, app.js:256): after the room, the teacher's «انتهت الحلقة» as the ended
// hero: the student, the package and the session's place, the time and the length; «مدة حضورك» and the
// dispute, a small text link, once the server serves them; «العودة إلى الاشتراك».
import type {
  TeacherStudentsGetOutput,
  ListedSession,
  MeOutput,
  SessionStatus,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import {
  colour,
  inBothDirections,
  nodesOf,
  renderIn,
  styleOf,
  unmarked,
} from '../../../design/primitives/__tests__/harness';
import { ME_QUERY_KEY } from '../../../lib/account';
import { tokens } from '../../../design/tokens';
import { fakeApi } from '../../shared/__tests__/api-double';
import { TeacherEnrollmentSessions } from './screens/TeacherEnrollment';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockDismissTo = jest.fn();
let mockParams: Record<string, string> = {};
let mockApi = fakeApi();
const mockSessionGet = jest.fn<(input?: unknown) => Promise<unknown>>();
const mockDecision = jest.fn<(input?: unknown) => Promise<unknown>>();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockPush(route),
    replace: (route: unknown) => mockReplace(route),
    dismissTo: (route: unknown) => mockDismissTo(route),
    back: jest.fn(),
    navigate: jest.fn(),
  },
  useLocalSearchParams: () => mockParams,
}));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const CAIRO = 'Africa/Cairo';
const STUDENT = 'يوسف أحمد';
const CLOSES = '2026-12-15T18:45:00.000Z';

/** A session of December 2026 at 20:00 in Cairo, stored as number `n`. */
function held(n: number, day: string, status: SessionStatus, of: Partial<ListedSession> = {}) {
  return {
    sessionId: `0193a6f0-0000-7000-8000-0000000005${String(n).padStart(2, '0')}`,
    sequenceNumber: n,
    localDate: day,
    startTimeLocal: '20:00',
    timezone: CAIRO,
    startsAt: `${day}T18:00:00.000Z`,
    endsAt: `${day}T18:45:00.000Z`,
    status,
    pendingCancellation: false,
    disputed: status === 'disputed',
    ...of,
  } satisfies ListedSession;
}

function detail(
  sessions: readonly ListedSession[],
  of: Partial<TeacherStudentsGetOutput> = {},
): TeacherStudentsGetOutput {
  return {
    enrollmentId: ENROLLMENT_ID,
    student: {
      studentId: '0193a6f0-0000-7000-8000-0000000000b9',
      displayName: STUDENT,
      displayNameOrNull: STUDENT,
      deleted: false,
    },
    summary: {
      subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ', nameEn: 'Hifz' },
      track: 'recitation',
      sessionCount: 8,
      sessionDurationMinutes: 45,
    },
    status: 'confirmed',
    paused: false,
    next: sessions.find(({ status }) => status === 'scheduled'),
    last: sessions.at(-1),
    upcoming: 0,
    completed: 0,
    remaining: 0,
    sessions: [...sessions],
    ijazahRequest: null,
    ...of,
  };
}

const me = {
  userId: '0193a6f0-0000-7000-8000-000000000001',
  timezone: CAIRO,
  gender: 'male',
} as MeOutput;
/** The screen's texts, without the direction marks. */
const texts = () =>
  screen.queryAllByText(/./).map((node) => unmarked([node.props.children].flat().join('')));

let queries: QueryClient;
const within = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);
const sessions = within(() => <TeacherEnrollmentSessions />);

beforeEach(() => {
  mockApi = fakeApi();
  mockSessionGet.mockReset();
  mockSessionGet.mockResolvedValue({ canRaiseDispute: false });
  mockDecision.mockReset();
  mockDecision.mockResolvedValue({});
  Object.assign(mockApi.api, {
    sessions: { get: { query: mockSessionGet }, complaint: { decision: { query: mockDecision } } },
  });
  mockPush.mockReset();
  mockReplace.mockReset();
  mockDismissTo.mockReset();
  mockParams = { enrollmentId: ENROLLMENT_ID };
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

afterEach(async () => {
  await cleanup();
  queries.clear();
  jest.useRealTimers();
});

describe('«انتهت الحلقة» after the room (te2; 002:T241)', () => {
  const ending = held(9, '2026-12-12', 'scheduled');
  const before = [1, 2, 3].map((n) => held(n, `2026-12-0${String(n)}`, 'done', { counts: true }));
  const advance = async (ms: number) => {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  };
  const answer = (session: ListedSession) =>
    mockApi.api.teacher.students.get.query.mockResolvedValue(detail([...before, session]));
  /** The room just ended, then the session settled as `status`, the server serving `of`. */
  async function settle(status: SessionStatus, of: Partial<ListedSession>, read: object) {
    jest.useFakeTimers();
    await renderIn('rtl', sessions());
    await screen.findByRole('header', { name: 'انتهت الحلقة' });
    mockSessionGet.mockResolvedValue({
      sessionId: ending.sessionId,
      enrollmentId: ENROLLMENT_ID,
      timezone: CAIRO,
      status,
      ...read,
    });
    answer({ ...ending, status, ...of });
    await advance(15_000);
    // The read that settled reads the list again.
    await advance(100);
    await advance(100);
  }

  beforeEach(() => {
    mockParams = { enrollmentId: ENROLLMENT_ID, session: ending.sessionId };
    answer(ending);
    mockSessionGet.mockResolvedValue({ sessionId: ending.sessionId, status: 'scheduled' });
  });

  it('is the ended hero, its place counted, with the time and the length, before the result', async () => {
    await inBothDirections(sessions, async (rendered, direction) => {
      await screen.findByRole('header', {
        name: direction === 'rtl' ? 'انتهت الحلقة' : 'Session ended',
      });
      if (direction === 'ltr') return;
      expect(texts()).toContain('مع يوسف أحمد · مسار الحفظ · الحلقة 4 من 8');
      expect(texts().some((text) => /^السبت، 12 ديسمبر · .+ – .+$/.test(text))).toBe(true);
      expect(texts()).toContain('45 دقيقة');
      expect(texts()).toContain('تظهر نتيجتها خلال دقائق.');
      expect(texts()).not.toContain('مدة حضورك');
      expect(screen.queryByRole('link')).toBeNull();
      const tiles = nodesOf(rendered).map((node) => styleOf(node)['backgroundColor']);
      expect(tiles).toContain(colour('light', 'primary-subtle'));
    });
  });

  it('settled as «تمت», it stays, with the time attended and the dispute as a small link', async () => {
    await settle(
      'done',
      { attendedSeconds: 2590 },
      { canRaiseDispute: true, disputeClosesAt: CLOSES },
    );
    expect(screen.getByRole('header', { name: 'انتهت الحلقة' })).toBeTruthy();
    const shown = texts();
    expect(shown[shown.indexOf('مدة حضورك') + 1]).toBe('43 دقيقة');
    expect(shown[shown.indexOf('النتيجة') + 1]).toBe('تمت');
    expect(shown).not.toContain('تظهر نتيجتها خلال دقائق.');
    // The owner: a text link, not a button, in a 44 px area; the reason in its sheet.
    expect(screen.queryByRole('button', { name: /اعتراض/ })).toBeNull();
    const link = screen.getByRole('link', { name: /اعتراض على النتيجة · حتى .*15 ديسمبر/ });
    expect(styleOf(link)['minHeight']).toBe(44);
    const words = screen.getByText(/اعتراض على النتيجة · حتى/);
    expect(styleOf(words)['fontSize']).toBe(tokens.text.caption.size);
    await fireEvent.press(link);
    expect(texts()).toContain('اعتراض على نتيجة الحلقة');
  });

  it('settled as «تمت» with no dispute served, it draws no link', async () => {
    await settle(
      'done',
      { attendedSeconds: 2590 },
      { canRaiseDispute: false, disputeClosesAt: CLOSES },
    );
    expect(texts()).toContain('مدة حضورك');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('settled as an absence, the past page says it', async () => {
    await settle('teacher_no_show', {}, { canRaiseDispute: true, disputeClosesAt: CLOSES });
    expect(screen.queryByRole('header', { name: 'انتهت الحلقة' })).toBeNull();
    expect(texts()).toContain('لم تحضر');
  });

  it('goes back to the enrollment', async () => {
    await renderIn('rtl', sessions());
    await fireEvent.press(await screen.findByRole('button', { name: 'العودة إلى الاشتراك' }));
    expect(mockDismissTo).toHaveBeenCalledWith({
      pathname: '/(teacher)/students/[enrollmentId]',
      params: { enrollmentId: ENROLLMENT_ID },
    });
  });
});
