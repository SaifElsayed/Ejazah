// R3 004:T095 of specs/004-sessions (SRS DEC-146; FR-453 as amended; the owner's E10 of 2026-12-14):
// the teacher's enrollment screen shows the student's decided complaint of his absence, read from
// `sessions.complaint.decision`, in his own words: the complaint closed with the enrollment going on,
// or the enrollment ended after it, then «ملاحظة الإدارة: …» as the administrator wrote it; nothing
// while none is decided. In Arabic and English.
import type {
  ListedSession,
  TeacherStudentItem,
  TeacherStudentsGetOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { fakeApi } from '../../shared/__tests__/api-double';
import { TeacherEnrollment } from './index';

let mockApi = fakeApi();
const mockDecision = jest.fn<(input: unknown) => Promise<unknown>>();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({ enrollmentId: '0193a6f0-0000-7000-8000-0000000000e1' }),
}));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const STUDENT = 'نور سمير';
const CAIRO = 'Africa/Cairo';
const REASON = 'ثبت الغياب';
const NOTE = 'حضر المعلم في الحلقات المذكورة';

const held: ListedSession = {
  sessionId: '0193a6f0-0000-7000-8000-000000000501',
  sequenceNumber: 1,
  localDate: '2026-11-11',
  startTimeLocal: '18:00',
  timezone: CAIRO,
  startsAt: '2026-11-11T16:00:00.000Z',
  endsAt: '2026-11-11T16:45:00.000Z',
  status: 'done',
  pendingCancellation: false,
  disputed: false,
};

/** A cancelled enrollment, one session held; `endedByAdmin` as the server answers it, or absent. */
function ended(endedByAdmin?: TeacherStudentItem['endedByAdmin']): TeacherStudentItem {
  return {
    enrollmentId: ENROLLMENT_ID,
    student: {
      studentId: '0193a6f0-0000-7000-8000-0000000000b9',
      displayName: STUDENT,
      displayNameOrNull: STUDENT,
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
    status: 'cancelled',
    paused: false,
    last: held,
    upcoming: 0,
    completed: 1,
    remaining: 7,
    ...(endedByAdmin === undefined ? {} : { endedByAdmin }),
  };
}
const detailOf = (item: TeacherStudentItem): TeacherStudentsGetOutput => ({
  ...item,
  sessions: [held],
  ijazahRequest: null,
});

const said = (direction: Direction, key: MessageKey, values?: Record<string, string | number>) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);
const decided = (outcome: 'continued' | 'ended') => ({
  decision: { outcome, note: NOTE, decidedAt: '2026-12-01T10:00:00.000Z' },
});

let queries: QueryClient;
const within = (ui: ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui}</QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockDecision.mockReset();
  mockDecision.mockResolvedValue({});
  Object.assign(mockApi.api, { sessions: { complaint: { decision: { query: mockDecision } } } });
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

describe('the teacher’s enrollment screen: the decided complaint of his absence (R3 T095, E10)', () => {
  it('says the complaint was closed and the enrollment goes on, with the administration’s note', async () => {
    mockApi.api.teacher.students.get.query.mockResolvedValue(detailOf(ended()));
    mockDecision.mockResolvedValue(decided('continued'));
    await inBothDirections(within(<TeacherEnrollment />), async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'teacher.enrollment.complaint.continued')),
      ).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'teacher.enrollment.complaint.note', { note: NOTE })),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'teacher.enrollment.complaint.ended'))).toBeNull();
    });
    expect(mockDecision).toHaveBeenCalledWith({ enrollmentId: ENROLLMENT_ID });
    // E10 at the integration (2026-12-14): the complaint «بشأن» his absence, not «من» it.
    expect(said('rtl', 'teacher.enrollment.complaint.continued')).toBe(
      'أغلقت الإدارة الشكوى المقدَّمة بشأن غيابك، ويستمر الاشتراك',
    );
    expect(said('ltr', 'teacher.enrollment.complaint.continued')).toBe(
      'Administration closed the complaint about your absence, and the enrollment continues',
    );
  });

  it('says the enrollment ended after the complaint, with the administration’s note', async () => {
    mockApi.api.teacher.students.get.query.mockResolvedValue(detailOf(ended({ reason: REASON })));
    mockDecision.mockResolvedValue(decided('ended'));
    await inBothDirections(within(<TeacherEnrollment />), async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'teacher.enrollment.complaint.ended')),
      ).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'teacher.enrollment.complaint.note', { note: NOTE })),
      ).toBeTruthy();
      expect(
        screen.queryByText(said(direction, 'teacher.enrollment.complaint.continued')),
      ).toBeNull();
    });
    // E10 at the integration (2026-12-14): the complaint «بشأن» his absence, not «من» it.
    expect(said('rtl', 'teacher.enrollment.complaint.ended')).toBe(
      'أنهت الإدارة الاشتراك بعد الشكوى المقدَّمة بشأن غيابك',
    );
    expect(said('ltr', 'teacher.enrollment.complaint.ended')).toBe(
      'Administration ended the enrollment after the complaint about your absence',
    );
  });

  it('says nothing of a complaint while none is decided', async () => {
    mockApi.api.teacher.students.get.query.mockResolvedValue(detailOf(ended()));
    await inBothDirections(within(<TeacherEnrollment />), async (_rendered, direction) => {
      expect(await screen.findByText(STUDENT)).toBeTruthy();
      expect(
        screen.queryByText(said(direction, 'teacher.enrollment.complaint.continued')),
      ).toBeNull();
      expect(screen.queryByText(said(direction, 'teacher.enrollment.complaint.ended'))).toBeNull();
    });
  });
});
