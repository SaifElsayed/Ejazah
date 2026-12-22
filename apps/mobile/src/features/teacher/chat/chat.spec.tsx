// T045 of specs/004-sessions (FR-488 to FR-492): the teacher's chat, in both languages. The screen
// reads the enrollment (`teacher.students.get`) for the student's name and its status, deciding only
// on what it read since it opened, and draws the chat both roles share (features/shared/chat, whose
// spec holds the pages, the send, the documents and the live merge): open while the enrollment is
// confirmed, read-only once it has ended. A failed read says so in plain words (`genericErrorKey`),
// and a link with no enrollment id reads nothing. The enrollment's screen offers the chat from the
// confirmation (approved beyond the task's files, the owner's decision of 2026-11-12, Q8). The route
// sits beside the enrollment's: `/students/{id}` is the enrollment, `/students/{id}/chat` its chat.
import type { ChatListOutput, ListedSession, TeacherStudentsGetOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { renderIn } from '../../../design/primitives/__tests__/harness';
import { type Locale, type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { apiError, fakeApi, type Procedure } from '../../shared/__tests__/api-double';
import { TeacherEnrollment } from '../students';
import { TEACHER_CHAT_ROUTE, TeacherChat } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
// 005:T021: the report's idempotency key.
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `report-key-${++mockKey}` }));

const mockPush = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: (route: unknown) => mockPush(route), back: () => mockBack() },
  useLocalSearchParams: () => mockParams,
}));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const STUDENT = 'يوسف أحمد';
const STUDENT_ID = '0193a6f0-0000-7000-8000-0000000000d2';
const QURAN = {
  id: '0193a6f0-0000-7000-8000-0000000000a1',
  nameAr: 'حفظ القرآن',
  nameEn: 'Quran memorization',
};
const me = { userId: '0193a6f0-0000-7000-8000-000000000002', timezone: 'Africa/Cairo' };

const session: ListedSession = {
  sessionId: '0193a6f0-0000-7000-8000-000000000501',
  sequenceNumber: 1,
  localDate: '2026-11-18',
  startTimeLocal: '18:00',
  timezone: 'Africa/Cairo',
  startsAt: '2026-11-18T16:00:00.000Z',
  endsAt: '2026-11-18T16:45:00.000Z',
  status: 'scheduled',
  pendingCancellation: false,
  disputed: false,
};

function enrollment(of: Partial<TeacherStudentsGetOutput> = {}): TeacherStudentsGetOutput {
  return {
    enrollmentId: ENROLLMENT_ID,
    student: {
      studentId: STUDENT_ID,
      displayName: STUDENT,
      displayNameOrNull: STUDENT,
      deleted: false,
    },
    summary: { subject: QURAN, track: 'recitation', sessionCount: 1, sessionDurationMinutes: 45 },
    status: 'confirmed',
    next: session,
    last: session,
    upcoming: 1,
    completed: 0,
    remaining: 1,
    sessions: [session],
    ...of,
  } as TeacherStudentsGetOutput;
}

const firstPage: ChatListOutput = {
  messages: [
    {
      messageId: '0193a6f0-0000-7000-8000-0000000000f1',
      mine: false,
      body: 'متى نبدأ سورة البقرة؟',
      sentAt: '2026-11-12T10:00:00.000Z',
      purged: false,
    },
  ],
};

const localeOf = (direction: Direction): Locale => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);

let queries: QueryClient;
let list: Procedure;
const get = () => mockApi.api.teacher.students.get.query;

function arrange() {
  mockApi = fakeApi();
  list = jest.fn(async () => firstPage) as Procedure;
  Object.assign(mockApi.api, {
    chat: {
      list: { query: list },
      send: { mutate: jest.fn(async () => undefined) as Procedure },
      attachmentLink: { query: jest.fn(async () => undefined) as Procedure },
    },
  });
  mockPush.mockReset();
  mockBack.mockReset();
  mockParams = { enrollmentId: ENROLLMENT_ID };
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
}

beforeEach(arrange);
afterEach(async () => {
  await cleanup();
  queries.clear();
});

const within = (ui: ReactElement) => (
  <QueryClientProvider client={queries}>{ui}</QueryClientProvider>
);

/** `check` on a fresh render in each language, the cache and the mocks fresh each time. */
async function inEach(
  set: () => void,
  ui: () => ReactElement,
  check: (direction: Direction) => Promise<void>,
) {
  for (const direction of ['rtl', 'ltr'] as const) {
    arrange();
    set();
    await renderIn(direction, within(ui()));
    await check(direction);
    await cleanup();
    queries.clear();
  }
}

describe('TeacherChat (T045, FR-488)', () => {
  it('reads the enrollment and draws its chat with the student, open while it is confirmed', async () => {
    await inEach(
      () => get().mockResolvedValue(enrollment()),
      () => <TeacherChat />,
      async (direction) => {
        expect(await screen.findByText('متى نبدأ سورة البقرة؟')).toBeTruthy();
        expect(screen.getByText(STUDENT)).toBeTruthy();
        // 002:T242 (002:T211's follow-up A5): the track and the count under the name.
        const subject = said(direction, 'common.track.recitation');
        expect(
          screen.getByText(said(direction, 'chat.subtitle', { subject, sessions: 1 })),
        ).toBeTruthy();
        expect(screen.getByLabelText(said(direction, 'chat.message'))).toBeTruthy();
        expect(get().mock.calls).toEqual([[{ enrollmentId: ENROLLMENT_ID }]]);
        expect(list.mock.calls).toEqual([[{ enrollmentId: ENROLLMENT_ID }]]);
      },
    );
  });

  it('is read-only once the enrollment has ended', async () => {
    await inEach(
      () => get().mockResolvedValue(enrollment({ status: 'terminated_no_show' })),
      () => <TeacherChat />,
      async (direction) => {
        expect(await screen.findByText('متى نبدأ سورة البقرة؟')).toBeTruthy();
        expect(screen.getByText(said(direction, 'chat.thread.readOnly'))).toBeTruthy();
        expect(screen.queryByLabelText(said(direction, 'chat.message'))).toBeNull();
      },
    );
  });

  it('says a refused read of the enrollment in plain words, RATE_LIMITED as «طلبات كثيرة…»', async () => {
    await inEach(
      () =>
        get().mockRejectedValue(
          apiError('RATE_LIMITED', [{ path: 'retryAfterSeconds', code: '45' }]),
        ),
      () => <TeacherChat />,
      async (direction) => {
        expect(
          await screen.findByText(said(direction, 'common.state.rateLimitedIn', { count: 1 })),
        ).toBeTruthy();
        expect(list).not.toHaveBeenCalled();
      },
    );
  });

  it('reads nothing for a link with no enrollment id, and says it could not load', async () => {
    await inEach(
      () => {
        mockParams = {};
      },
      () => <TeacherChat />,
      async (direction) => {
        expect(await screen.findByText(said(direction, 'common.state.loadError'))).toBeTruthy();
        expect(get()).not.toHaveBeenCalled();
        expect(list).not.toHaveBeenCalled();
      },
    );
  });
});

describe('the chat’s entry on the teacher’s enrollment (T045, Q8)', () => {
  it.each(['confirmed', 'completed', 'cancelled'] as const)(
    'offers the chat once %s, and opens it on the enrollment',
    async (status) => {
      await inEach(
        () => get().mockResolvedValue(enrollment({ status })),
        () => <TeacherEnrollment />,
        async (direction) => {
          await screen.findByText(STUDENT);
          await fireEvent.press(await screen.findByText(said(direction, 'chat.thread.title')));
          expect(mockPush.mock.calls).toEqual([
            [
              {
                pathname: '/(teacher)/students/[enrollmentId]/chat',
                params: { enrollmentId: ENROLLMENT_ID },
              },
            ],
          ]);
          expect(TEACHER_CHAT_ROUTE).toBe('/(teacher)/students/[enrollmentId]/chat');
        },
      );
    },
  );

  it('offers no chat while the enrollment awaits its payment', async () => {
    await inEach(
      () => get().mockResolvedValue(enrollment({ status: 'pending_payment' })),
      () => <TeacherEnrollment />,
      async (direction) => {
        await screen.findByText(STUDENT);
        expect(screen.queryByText(said(direction, 'chat.thread.title'))).toBeNull();
      },
    );
  });
});

// 005:T021 (FR-611; the note under T021, Q-T4 (a)): the report from the chat, on the student
// `teacher.students.get` names (`student.studentId`), naming the chat's enrollment.
describe('the report from the chat (005:T021, FR-611)', () => {
  it('reports the student, naming the enrollment, and answers «received» only', async () => {
    let create = jest.fn(async (_input: unknown) => ({ received: true }));
    await inEach(
      () => {
        create = jest.fn(async (_input: unknown) => ({ received: true }));
        Object.assign(mockApi.api, {
          reports: { create: { mutate: create } },
          genderFlags: { raise: { mutate: jest.fn(async () => ({ received: true })) } },
        });
        get().mockResolvedValue(enrollment());
      },
      () => <TeacherChat />,
      async (direction) => {
        expect(await screen.findByText('متى نبدأ سورة البقرة؟')).toBeTruthy();
        // R3 T094, the owner's point 3 (2026-12-14): «إبلاغ» is an item of the header's three dots.
        expect(
          screen.queryByRole('button', { name: said(direction, 'common.a11y.report') }),
        ).toBeNull();
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'chat.a11y.options') }),
        );
        await fireEvent.press(
          screen.getByRole('menuitem', { name: said(direction, 'common.a11y.report') }),
        );
        expect(
          screen.getByText(said(direction, 'teacher.report.title', { student: STUDENT })),
        ).toBeTruthy();
        await fireEvent.press(
          screen.getByRole('radio', {
            name: said(direction, 'teacher.report.reasons.offPlatform'),
          }),
        );
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'teacher.report.submit') }),
        );
        expect(await screen.findByText(said(direction, 'common.toast.reportSent'))).toBeTruthy();
        expect(create.mock.calls).toEqual([
          [
            {
              reportedUserId: STUDENT_ID,
              context: 'chat',
              enrollmentId: ENROLLMENT_ID,
              reason: said(direction, 'teacher.report.reasons.offPlatform'),
              idempotencyKey: expect.any(String),
            },
          ],
        ]);
      },
    );
  });
});
