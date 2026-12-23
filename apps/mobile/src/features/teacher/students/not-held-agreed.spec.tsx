// 006:T030 of specs/006-programme (B-FA; the owner's Q-p9 (a), «موافق», 2026-12-01; Q-10 (a)): the
// teacher's enrollment screen reads «لم تتم (باتفاق الطرفين)» on the session row whose «did not happen»
// request both parties agreed (`listedSession.notHeldAgreed`), in place of «نُقلت إلى موعد آخر»; a plain
// cancellation by agreement keeps its words. In Arabic and English.
import type {
  ListedSession,
  TeacherStudentItem,
  TeacherStudentsGetOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { fakeApi } from '../../shared/__tests__/api-double';
import { TeacherEnrollmentSessions } from './screens/TeacherEnrollment';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({ enrollmentId: '0193a6f0-0000-7000-8000-0000000000e1' }),
}));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const STUDENT = 'نور سمير';
const CAIRO = 'Africa/Cairo';

/** Wednesdays at 18:00 in Cairo (16:00 UTC) from 2026-11-11. */
const WEDNESDAYS = ['2026-11-11', '2026-11-18', '2026-11-25'];
function wednesday(n: number): ListedSession {
  const date = WEDNESDAYS[n - 1]!;
  return {
    sessionId: `0193a6f0-0000-7000-8000-0000000005${String(n).padStart(2, '0')}`,
    sequenceNumber: n,
    localDate: date,
    startTimeLocal: '18:00',
    timezone: CAIRO,
    startsAt: `${date}T16:00:00.000Z`,
    endsAt: `${date}T16:45:00.000Z`,
    status: n === 1 ? 'done' : 'scheduled',
    pendingCancellation: false,
    disputed: false,
  };
}
const SESSIONS: ListedSession[] = [
  { ...wednesday(1), status: 'cancelled_by_agreement', notHeldAgreed: true },
  { ...wednesday(2), status: 'cancelled_by_agreement' },
  wednesday(3),
];

/** A running enrollment, not paused: one session held, the second next. */
const running: TeacherStudentItem = {
  enrollmentId: ENROLLMENT_ID,
  student: {
    studentId: '0193a6f0-0000-7000-8000-0000000000b9',
    displayName: STUDENT,
    displayNameOrNull: STUDENT,
    deleted: false,
  },
  summary: {
    subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' },
    track: 'recitation',
    sessionCount: 8,
    sessionDurationMinutes: 45,
  },
  status: 'confirmed',
  paused: false,
  next: SESSIONS[1],
  last: SESSIONS[2],
  upcoming: 2,
  completed: 1,
  remaining: 7,
};

const detailOf = (
  item: TeacherStudentItem,
  sessions: readonly ListedSession[],
): TeacherStudentsGetOutput => ({ ...item, sessions: [...sessions], ijazahRequest: null });

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: Record<string, string | number>) =>
  translate(localeOf(direction), key, values);
let queries: QueryClient;
const within = (ui: ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui}</QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, {
    userId: '0193a6f0-0000-7000-8000-000000000002',
    role: 'teacher',
    displayName: 'سارة عادل',
    timezone: CAIRO,
  });
});
afterEach(async () => {
  await cleanup();
  onlineManager.setOnline(true);
  queries.clear();
});

describe('TeacherEnrollment: an agreed «did not happen» on the session rows (Q-p9 (a))', () => {
  it('the agreed session reads «لم تتم (باتفاق الطرفين)», the plain one «نُقلت إلى موعد آخر»', async () => {
    mockApi.api.teacher.students.get.query.mockResolvedValue(detailOf(running, SESSIONS));
    // 003:T140: the past sessions moved from the details to «كل الحلقات», under «السابقة».
    await inBothDirections(within(<TeacherEnrollmentSessions />), async (_rendered, direction) => {
      await fireEvent.press(
        await screen.findByText(said(direction, 'common.enrollmentDetails.past')),
      );
      expect(screen.getAllByText(said(direction, 'session.assessment.agreed'))).toHaveLength(1);
      expect(
        screen.getAllByText(said(direction, 'status.session.cancelledByAgreement')),
      ).toHaveLength(1);
    });
  });
});
