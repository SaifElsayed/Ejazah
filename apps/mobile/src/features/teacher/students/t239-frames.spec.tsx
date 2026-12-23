// 002:T239 (diff B #57, #58; D #40; E's te75, te76, te78): the teacher's «كل الحلقات» with its caption, and
// a past session's page by its day: his own absence with its lede and the dispute, the student's dispute.
import type {
  TeacherStudentsGetOutput,
  ListedSession,
  MeOutput,
  SessionStatus,
  SessionsGetOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { ME_QUERY_KEY } from '../../../lib/account';
import { fakeApi } from '../../shared/__tests__/api-double';
import { TeacherEnrollmentSessions } from './screens/TeacherEnrollment';

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
let mockApi = fakeApi();
const mockSessionGet = jest.fn<(input?: unknown) => Promise<unknown>>();
const mockDecision = jest.fn<(input?: unknown) => Promise<unknown>>();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockPush(route),
    replace: (route: unknown) => mockReplace(route),
    back: jest.fn(),
    navigate: jest.fn(),
  },
  useLocalSearchParams: () => mockParams,
}));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const CAIRO = 'Africa/Cairo';
const STUDENT = 'يوسف أحمد';
const CLOSES = '2026-12-11T18:45:00.000Z';

/** A Tuesday or a Saturday of December 2026 at 20:00 in Cairo, stored as number `n`. */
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

/** The past page of `session`, `sessions.get` answering `read`. */
function past(session: ListedSession, read: Partial<SessionsGetOutput>): void {
  mockParams = { enrollmentId: ENROLLMENT_ID, session: session.sessionId };
  mockApi.api.teacher.students.get.query.mockResolvedValue(detail([session]));
  mockSessionGet.mockResolvedValue({
    sessionId: session.sessionId,
    enrollmentId: ENROLLMENT_ID,
    status: session.status,
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    timezone: CAIRO,
    canRaiseDispute: false,
    ...read,
  });
}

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
  mockParams = { enrollmentId: ENROLLMENT_ID };
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('«كل الحلقات» of a student (te43; 002:T239)', () => {
  it('says under the list the track, the student and the package’s sessions', async () => {
    mockApi.api.teacher.students.get.query.mockResolvedValue(
      detail([held(4, '2026-12-12', 'scheduled')]),
    );
    await renderIn('rtl', sessions());
    await waitFor(() => expect(texts()).toContain('مسار الحفظ · يوسف أحمد · 8 حلقات'));
  });

  it('opens a missed session’s past page', async () => {
    const missed = held(3, '2026-12-08', 'teacher_no_show', { remedyStatus: 'awaiting_choice' });
    mockApi.api.teacher.students.get.query.mockResolvedValue(detail([missed]));
    await renderIn('rtl', sessions());
    await fireEvent.press(await screen.findByText('السابقة'));
    await fireEvent.press(screen.getByText('غياب المعلم'));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/(teacher)/students/[enrollmentId]/sessions',
      params: { enrollmentId: ENROLLMENT_ID, session: missed.sessionId },
    });
  });

  it('a counter-proposal waiting for his answer keeps the session’s own page', async () => {
    const waiting = held(3, '2026-12-08', 'teacher_no_show', { remedyStatus: 'counter_proposed' });
    mockApi.api.teacher.students.get.query.mockResolvedValue(detail([waiting]));
    await renderIn('rtl', sessions());
    await fireEvent.press(await screen.findByText('السابقة'));
    await fireEvent.press(screen.getByText('غياب المعلم'));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/(teacher)/sessions/[id]',
      params: { id: waiting.sessionId },
    });
  });
});

describe('the teacher’s past session as drawn (te75, te76, te78; 002:T239)', () => {
  it('is titled by its day, with its time and the student', async () => {
    past(held(2, '2026-12-05', 'done'), { disputeClosesAt: '2026-12-08T18:45:00.000Z' });
    await renderIn('rtl', sessions());
    expect(await screen.findByRole('header', { name: /السبت، 5 ديسمبر/ })).toBeTruthy();
    expect(texts().some((text) => /–/.test(text) && text.endsWith('يوسف أحمد'))).toBe(true);
    expect(texts().join(' ')).not.toContain('الحلقة 2');
  });

  it('his own absence: it does not count for him, the student is made up, and the dispute', async () => {
    past(held(3, '2026-12-08', 'teacher_no_show'), {
      canRaiseDispute: true,
      disputeClosesAt: CLOSES,
    });
    await renderIn('rtl', sessions());
    await waitFor(() => expect(texts()).toContain('هل النتيجة غير صحيحة؟'));
    expect(texts()).toContain('لم تحضر');
    expect(texts()).toContain(
      'سُجّلت غائبًا عن هذه الحلقة، فلا تُحتسب لك، ويُعوَّض الطالب بحلقة بدلها.',
    );
    expect(screen.getByRole('button', { name: 'اعتراض على النتيجة' })).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('the student’s absence is the student’s: no lede to the teacher', async () => {
    past(held(3, '2026-12-08', 'student_no_show'), {});
    await renderIn('rtl', sessions());
    await waitFor(() => expect(texts()).toContain('غياب الطالب'));
    expect(texts().join(' ')).not.toContain('سُجّلت غائبًا');
  });

  it('the student’s dispute: the badge «قيد مراجعة الإدارة» and that he disputed', async () => {
    past(held(3, '2026-12-08', 'disputed'), {
      dispute: { status: 'open', raisedByMe: false, closesAt: CLOSES },
    });
    await renderIn('rtl', sessions());
    await waitFor(() =>
      expect(texts()).toContain(
        'اعترض الطالب على نتيجة هذه الحلقة، وتراجعها الإدارة الآن. تبقى النتيجة معلّقة حتى قرارها.',
      ),
    );
    expect(texts()).toContain('قيد مراجعة الإدارة');
  });
});
