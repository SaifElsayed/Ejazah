// 006:T030 of specs/006-programme (B-FA; the owner's Q-p9 (a), «موافق», 2026-12-01; Q-10 (a)): the
// student's enrollment list of sessions reads «لم تتم (باتفاق الطرفين)» on the session whose «did not
// happen» request both parties agreed (`listedSession.notHeldAgreed`), in place of «نُقلت إلى موعد آخر»;
// a plain cancellation by agreement keeps its words. In Arabic and English.
import type { EnrollmentsGetOutput, ListedSession, MeOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen } from '@testing-library/react-native';

import { inBothDirections } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { fakeApi } from '../../shared/__tests__/api-double';
import { EnrollmentSessions } from './screens/EnrollmentDetail';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({ id: '0193a6f0-0000-7000-8000-0000000000e1' }),
}));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const CAIRO = 'Africa/Cairo';

function thursday(n: number, of: Partial<ListedSession> = {}): ListedSession {
  const day = String(5 + n * 7).padStart(2, '0');
  return {
    sessionId: `0193a6f0-0000-7000-8000-0000000005${String(n).padStart(2, '0')}`,
    sequenceNumber: n,
    localDate: `2026-11-${day}`,
    startTimeLocal: '20:00',
    timezone: CAIRO,
    startsAt: `2026-11-${day}T18:00:00.000Z`,
    endsAt: `2026-11-${day}T18:45:00.000Z`,
    status: 'scheduled',
    pendingCancellation: false,
    disputed: false,
    ...of,
  };
}

const sessions = [
  thursday(1, { status: 'cancelled_by_agreement', notHeldAgreed: true }),
  thursday(2, { status: 'cancelled_by_agreement' }),
  thursday(3),
];

const detail: EnrollmentsGetOutput = {
  enrollmentId: ENROLLMENT_ID,
  teacher: {
    teacherId: '0193a6f0-0000-7000-8000-0000000000d1',
    displayName: 'الشيخ أحمد',
    displayNameOrNull: 'الشيخ أحمد',
    deleted: false,
  },
  summary: {
    subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' },
    track: 'recitation',
    sessionCount: 3,
    sessionDurationMinutes: 45,
  },
  status: 'confirmed',
  paused: false,
  next: sessions[0],
  last: sessions[2],
  upcoming: 3,
  completed: 0,
  remaining: 3,
  sessions,
  complaintOpen: false,
  ijazahRequest: null,
};

const me = { userId: '0193a6f0-0000-7000-8000-000000000001', timezone: CAIRO } as MeOutput;
const said = (direction: Direction, key: MessageKey) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key);

let queries: QueryClient;
const ui = () => (
  <QueryClientProvider client={queries}>
    <EnrollmentSessions />
  </QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('EnrollmentDetail: an agreed «did not happen» on the list (Q-p9 (a))', () => {
  it('the agreed session reads «لم تتم (باتفاق الطرفين)», the plain one «نُقلت إلى موعد آخر»', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(detail);
    // 003:T140: the past sessions moved from the details to «كل الحلقات», under «السابقة».
    await inBothDirections(ui, async (_rendered, direction) => {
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
