// 003:T140 (SRS DEC-134; FR-390, FR-392 as amended; Q2 (a); the notes items 20, 21, 23 → 50و, 50ط,
// 50أ2 ب6, 56): the student's redesigned details and «كل الحلقات», in Arabic and English. Seven
// upcoming: 4 shown and the link; the link alone with none upcoming; the past tab newest first, each
// session with its own status, and «لا حلقات سابقة» when there is none; the bar's numbers by Q2 (a), a
// make-up counted by time and never the stored number; a past session's page; the two buttons only,
// «تغيير الموعد» opening the next session's cancellation request and never drawn dead.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type {
  EnrollmentsGetOutput,
  ListedSession,
  MeOutput,
  SessionStatus,
  SessionsGetOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { fakeApi } from '../../shared/__tests__/api-double';
import { EnrollmentDetail, EnrollmentSessions } from './screens/EnrollmentDetail';
import * as feature from './index';

const mockPush = jest.fn();
/** 004:T105: the page left for the session's own once it settled as anything but «تمت». */
const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
let mockApi = fakeApi();
/** `sessions.get`, which the double does not carry: a past session's dispute window. */
const mockSessionGet = jest.fn<(input?: unknown) => Promise<unknown>>();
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

/** Ten Thursdays from 2026-11-05. */
const THURSDAYS = [
  '2026-11-05',
  '2026-11-12',
  '2026-11-19',
  '2026-11-26',
  '2026-12-03',
  '2026-12-10',
  '2026-12-17',
  '2026-12-24',
  '2026-12-31',
  '2027-01-07',
];

/** The `n`th Thursday from 2026-11-05 at 20:00 in Cairo, stored as number `sequence`. */
function thursday(
  n: number,
  status: SessionStatus,
  of: Partial<ListedSession> = {},
): ListedSession {
  const day = THURSDAYS[n - 1] ?? '';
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
    disputed: false,
    ...of,
  };
}

function detail(
  sessions: readonly ListedSession[],
  of: Partial<EnrollmentsGetOutput> = {},
): EnrollmentsGetOutput {
  return {
    enrollmentId: ENROLLMENT_ID,
    teacher: {
      teacherId: '0193a6f0-0000-7000-8000-0000000000d1',
      displayName: 'الشيخ أحمد',
      displayNameOrNull: 'الشيخ أحمد',
      deleted: false,
    },
    summary: {
      subject: {
        id: '0193a6f0-0000-7000-8000-0000000000a1',
        nameAr: 'حفظ القرآن',
        nameEn: 'Quran',
      },
      track: 'recitation',
      sessionCount: sessions.length,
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
    complaintOpen: false,
    ijazahRequest: null,
    ...of,
  };
}

/** Three past sessions, then seven upcoming. */
const TEN = [
  thursday(1, 'done'),
  thursday(2, 'student_no_show'),
  thursday(3, 'teacher_no_show'),
  ...[4, 5, 6, 7, 8, 9, 10].map((n) => thursday(n, 'scheduled')),
];

const me = { userId: '0193a6f0-0000-7000-8000-000000000001', timezone: CAIRO } as MeOutput;
const said = (direction: Direction, key: MessageKey, values?: Record<string, string | number>) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);

let queries: QueryClient;
const within = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockSessionGet.mockReset();
  mockSessionGet.mockResolvedValue({ canRaiseDispute: false });
  Object.assign(mockApi.api, { sessions: { get: { query: mockSessionGet } } });
  mockPush.mockReset();
  mockReplace.mockReset();
  mockParams = { id: ENROLLMENT_ID };
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

/** Where each text first stands in the rendered tree. */
/** The texts of the screen, in the tree's order. */
const texts = () => screen.queryAllByText(/./).map((node) => [node.props.children].flat().join(''));

/** In English the status «قادمة» and the tab «القادمة» are one word, «Upcoming». */
const titleAlso = (direction: Direction) =>
  said(direction, 'status.session.scheduled') ===
  said(direction, 'common.enrollmentDetails.upcoming')
    ? 1
    : 0;

/** Where `text` first stands among the screen's texts, in the tree's order. */
const placeOf = (text: string) => texts().indexOf(text);

describe('EnrollmentDetail: the upcoming sessions and «كل الحلقات» (003:T140)', () => {
  it('with seven upcoming, shows 4 and the link to «كل الحلقات»', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(detail(TEN));
    await inBothDirections(
      within(() => <EnrollmentDetail />),
      async (_rendered, direction) => {
        expect(await screen.findByText('الشيخ أحمد')).toBeTruthy();
        expect(
          screen.getByRole('header', {
            name: said(direction, 'common.enrollmentDetails.upcomingSessions'),
          }),
        ).toBeTruthy();
        // 002:T258: only the next one says so.
        expect(
          screen.getAllByText(said(direction, 'common.enrollmentDetails.upcoming')),
        ).toHaveLength(1);
        await fireEvent.press(
          screen.getByText(said(direction, 'common.enrollmentDetails.allSessions')),
        );
        expect(mockPush).toHaveBeenLastCalledWith({
          pathname: '/(student)/enrollments/[id]/sessions',
          params: { id: ENROLLMENT_ID },
        });
      },
    );
  });

  it('with none upcoming, still shows the link, alone', async () => {
    const ended = [thursday(1, 'done'), thursday(2, 'done')];
    mockApi.api.enrollments.get.query.mockResolvedValue(
      detail(ended, { status: 'completed', next: undefined }),
    );
    await inBothDirections(
      within(() => <EnrollmentDetail />),
      async (_rendered, direction) => {
        expect(await screen.findByText('الشيخ أحمد')).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'common.enrollmentDetails.allSessions')),
        ).toBeTruthy();
        expect(
          screen.queryByRole('header', {
            name: said(direction, 'common.enrollmentDetails.upcomingSessions'),
          }),
        ).toBeNull();
      },
    );
  });
});

describe('EnrollmentSessions: «القادمة» and «السابقة» (003:T140)', () => {
  it('shows the past newest first, each session with its own status', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(detail(TEN));
    await inBothDirections(
      within(() => <EnrollmentSessions />),
      async (_rendered, direction) => {
        await fireEvent.press(
          await screen.findByText(said(direction, 'common.enrollmentDetails.past')),
        );
        const teacherAbsent = placeOf(said(direction, 'status.session.teacherNoShow'));
        const studentAbsent = placeOf(said(direction, 'status.session.studentNoShow'));
        const done = placeOf(said(direction, 'status.session.done'));
        expect(teacherAbsent).toBeGreaterThan(-1);
        expect(teacherAbsent).toBeLessThan(studentAbsent);
        expect(studentAbsent).toBeLessThan(done);
        expect(screen.queryAllByText(said(direction, 'status.session.scheduled'))).toHaveLength(
          titleAlso(direction),
        );
      },
    );
  });

  it('says «لا حلقات سابقة» when no session is past', async () => {
    const ahead = [thursday(1, 'scheduled'), thursday(2, 'scheduled')];
    mockApi.api.enrollments.get.query.mockResolvedValue(detail(ahead));
    await inBothDirections(
      within(() => <EnrollmentSessions />),
      async (_rendered, direction) => {
        await fireEvent.press(
          await screen.findByText(said(direction, 'common.enrollmentDetails.past')),
        );
        expect(screen.getByText(said(direction, 'common.enrollmentDetails.noPast'))).toBeTruthy();
      },
    );
  });
});

describe('EnrollmentDetail: the bar «تمت {n} من {m}» (Q2 (a); 002:T258)', () => {
  it('counts what the server says was completed, never a session’s stored number', async () => {
    // Session 2 the teacher missed is owed a make-up: two of the four are completed, though the next
    // is stored as number 4.
    const sessions = [
      thursday(1, 'done'),
      thursday(2, 'teacher_no_show'),
      thursday(3, 'done'),
      thursday(4, 'scheduled', { sequenceNumber: 4 }),
      thursday(5, 'scheduled', { sequenceNumber: 5 }),
    ];
    mockApi.api.enrollments.get.query.mockResolvedValue(
      detail(sessions, {
        summary: { ...detail(sessions).summary, sessionCount: 4 },
        completed: 2,
      }),
    );
    await inBothDirections(
      within(() => <EnrollmentDetail />),
      async (_rendered, direction) => {
        expect(await screen.findByText('الشيخ أحمد')).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'student.enrollments.card.done', { done: 2, total: 4 })),
        ).toBeTruthy();
      },
    );
  });
});

describe('EnrollmentSessions: a past session’s page (003:T140)', () => {
  it('shows «تمت», the length, the time attended and when the window to object closed', async () => {
    const held = thursday(1, 'done', { attendedSeconds: 2640 });
    mockParams = { id: ENROLLMENT_ID, session: held.sessionId };
    mockApi.api.enrollments.get.query.mockResolvedValue(detail([held, thursday(2, 'scheduled')]));
    mockSessionGet.mockResolvedValue({
      sessionId: held.sessionId,
      canRaiseDispute: false,
      disputeClosesAt: '2026-11-07T18:45:00.000Z',
    } as unknown as SessionsGetOutput);
    await inBothDirections(
      within(() => <EnrollmentSessions />),
      async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'status.session.done'))).toBeTruthy();
        expect(screen.getByText(said(direction, 'session.ended.duration'))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'common.format.duration', { minutes: 45 })),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'common.enrollmentDetails.attended', {
              viewer: 'student',
              gender: 'male',
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'common.format.duration', { minutes: 44 })),
        ).toBeTruthy();
        const closed = said(direction, 'common.enrollmentDetails.disputeClosed', { date: '|' });
        const opening = closed
          .slice(0, closed.indexOf('|'))
          .replace(/[\u2066-\u2069]/g, '')
          .trim();
        await waitFor(() => expect(texts().some((text) => text.includes(opening))).toBe(true));
      },
    );
  });
});

describe('EnrollmentDetail: the two buttons (003:T140; 50ط)', () => {
  it('draws «المحادثة» and «تغيير الموعد» only, the latter opening the move request’s sheet', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(detail(TEN));
    await inBothDirections(
      within(() => <EnrollmentDetail />),
      async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'chat.thread.title'))).toBeTruthy();
        expect(screen.queryByText(said(direction, 'postponement.action'))).toBeNull();
        expect(
          screen.queryByText(said(direction, 'common.enrollmentDetails.cancelOne')),
        ).toBeNull();
        await fireEvent.press(
          screen.getByText(said(direction, 'common.enrollmentDetails.changeTime')),
        );
        await fireEvent.press(
          screen.getByText(said(direction, 'common.enrollmentDetails.cancelOne')),
        );
        // 002:T238: «طلب نقل حلقة واحدة» opens over the details, the session to move chosen there.
        expect(
          await screen.findByText(
            said(direction, 'session.cancellation.sheet.chooseSession', {
              numbered: 'yes',
            }),
          ),
        ).toBeTruthy();
        expect(mockPush).not.toHaveBeenCalled();
      },
    );
  });

  it('draws no «تغيير الموعد» when nothing can change: no dead button', async () => {
    const ended = [thursday(1, 'done'), thursday(2, 'done')];
    mockApi.api.enrollments.get.query.mockResolvedValue(
      detail(ended, { status: 'completed', next: undefined }),
    );
    await inBothDirections(
      within(() => <EnrollmentDetail />),
      async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'chat.thread.title'))).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'common.enrollmentDetails.changeTime')),
        ).toBeNull();
      },
    );
  });
});

/** `platform.publicConfig` as seeded, with `of` over it. */
async function configWith(of: Record<string, boolean>): Promise<void> {
  const seeded = await mockApi.value.client.publicConfig();
  mockApi.value.client.publicConfig.mockResolvedValue({ ...seeded, ...of });
}

describe('EnrollmentDetail: «تغيير الموعد» and the move request (004:T090)', () => {
  it('opens the choice: «حلقة واحدة فقط» with its line, opening its sheet over the details', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(detail(TEN));
    await inBothDirections(
      within(() => <EnrollmentDetail />),
      async (_rendered, direction) => {
        await fireEvent.press(
          await screen.findByText(said(direction, 'common.enrollmentDetails.changeTime')),
        );
        expect(
          screen.getByText(said(direction, 'common.enrollmentDetails.moveOneText')),
        ).toBeTruthy();
        await fireEvent.press(
          screen.getByText(said(direction, 'common.enrollmentDetails.cancelOne')),
        );
        // 002:T238: «طلب نقل حلقة واحدة» opens over the details, the session to move chosen there.
        expect(
          await screen.findByText(
            said(direction, 'session.cancellation.sheet.chooseSession', {
              numbered: 'yes',
            }),
          ),
        ).toBeTruthy();
        expect(mockPush).not.toHaveBeenCalled();
      },
    );
    expect(unmarked(translate('ar', 'common.enrollmentDetails.cancelOne'))).toBe('حلقة واحدة فقط');
  });

  it('hides «حلقة واحدة فقط» while the move request is off: with nothing else to change, no button', async () => {
    await configWith({ moveRequest: false });
    mockApi.api.enrollments.get.query.mockResolvedValue(detail(TEN));
    await inBothDirections(
      within(() => <EnrollmentDetail />),
      async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'chat.thread.title'))).toBeTruthy();
        await waitFor(() =>
          expect(
            screen.queryByText(said(direction, 'common.enrollmentDetails.changeTime')),
          ).toBeNull(),
        );
        expect(
          screen.queryByText(said(direction, 'common.enrollmentDetails.cancelOne')),
        ).toBeNull();
      },
    );
  });
});

describe('EnrollmentDetail: the postponement behind its switch (003:T138)', () => {
  it('draws no postpone entry while the switch is off, as seeded', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(detail(TEN));
    await inBothDirections(
      within(() => <EnrollmentDetail />),
      async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'chat.thread.title'))).toBeTruthy();
        await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
        expect(screen.queryByText(said(direction, 'postponement.action'))).toBeNull();
      },
    );
  });

  it('draws today’s entry under the two buttons while the switch is on', async () => {
    await configWith({ postponement: true });
    mockApi.api.enrollments.get.query.mockResolvedValue(detail(TEN));
    await inBothDirections(
      within(() => <EnrollmentDetail />),
      async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'postponement.action'))).toBeTruthy();
        const entry = placeOf(said(direction, 'postponement.action'));
        expect(placeOf(said(direction, 'common.enrollmentDetails.changeTime'))).toBeLessThan(entry);
        expect(entry).toBeLessThan(
          placeOf(said(direction, 'common.enrollmentDetails.upcomingSessions')),
        );
      },
    );
  });
});

// B2 (the owner's (ب) of 2026-12-13, «عايزين شغل محترم»): the «كل الحلقات» route reads its screen
// from the feature's entry, as the app's other routes do, never from below it.
describe('the «كل الحلقات» route (B2)', () => {
  it('imports EnrollmentSessions from the feature’s index', () => {
    const route = readFileSync(
      path.resolve(__dirname, '../../../app/(student)/enrollments/[id]/sessions.tsx'),
      'utf8',
    );
    expect(route).toContain("from '../../../../features/student/enrollments';");
    expect(route).not.toContain('/screens/');
    expect(feature.EnrollmentSessions).toBe(EnrollmentSessions);
  });
});

// 004:T105 (decision 6; M6): the room ended and the past page opened before the session settled.
describe('EnrollmentSessions: a session not yet settled after its room ended (004:T105)', () => {
  const ending = thursday(4, 'scheduled');
  const settled = (status: SessionStatus) => thursday(4, status);
  const line = (direction: Direction) => said(direction, 'session.ended.settling');
  /** Runs the pending effects and the timers of `ms` milliseconds. */
  const advance = async (ms: number) => {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  };
  beforeEach(() => {
    mockParams = { id: ENROLLMENT_ID, session: ending.sessionId };
    mockApi.api.enrollments.get.query.mockResolvedValue(detail([thursday(1, 'done'), ending]));
    mockSessionGet.mockResolvedValue({ sessionId: ending.sessionId, status: 'scheduled' });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('says its result appears within minutes, with no error', async () => {
    await inBothDirections(
      within(() => <EnrollmentSessions />),
      async (_rendered, direction) => {
        expect(await screen.findByText(line(direction))).toBeTruthy();
        expect(screen.queryByText(said(direction, 'common.action.retry'))).toBeNull();
      },
    );
  });

  it('reads sessions.get again every 15 s, and shows the past page once it settled as «تمت»', async () => {
    jest.useFakeTimers();
    await renderIn('rtl', within(() => <EnrollmentSessions />)());
    expect(await screen.findByText(line('rtl'))).toBeTruthy();
    expect(mockSessionGet).toHaveBeenCalledTimes(1);
    await advance(15_000);
    expect(mockSessionGet).toHaveBeenCalledTimes(2);
    mockSessionGet.mockResolvedValue({ sessionId: ending.sessionId, status: 'done' });
    mockApi.api.enrollments.get.query.mockResolvedValue(
      detail([thursday(1, 'done'), settled('done')]),
    );
    await advance(15_000);
    expect(await screen.findByText(said('rtl', 'status.session.done'))).toBeTruthy();
    expect(screen.queryByText(line('rtl'))).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('opens the session’s own page once it settled with no result (002:T239)', async () => {
    jest.useFakeTimers();
    await renderIn('rtl', within(() => <EnrollmentSessions />)());
    expect(await screen.findByText(line('rtl'))).toBeTruthy();
    mockSessionGet.mockResolvedValue({ sessionId: ending.sessionId, status: 'cancelled_by_admin' });
    mockApi.api.enrollments.get.query.mockResolvedValue(
      detail([thursday(1, 'done'), settled('cancelled_by_admin')]),
    );
    await advance(15_000);
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/(student)/sessions/[id]',
      params: { id: ending.sessionId },
    });
  });

  it('after 10 minutes unsettled, opens the session’s own page and reads it no more', async () => {
    jest.useFakeTimers();
    await renderIn('rtl', within(() => <EnrollmentSessions />)());
    expect(await screen.findByText(line('rtl'))).toBeTruthy();
    await advance(10 * 60_000 - 1_000);
    expect(mockReplace).not.toHaveBeenCalled();
    await advance(1_000);
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/(student)/sessions/[id]',
      params: { id: ending.sessionId },
    });
    const reads = mockSessionGet.mock.calls.length;
    await advance(60_000);
    expect(mockSessionGet.mock.calls.length).toBe(reads);
  });
});

// 004:T106 (decision 7; M7): «الحلقة لم تتم؟» on the past page of a held assessment while the claim is
// open (`notHeldClaimOpen`, the server's 48 hours), as on the session's page (`AssessmentPanel`).
describe('EnrollmentSessions: the assessment’s «الحلقة لم تتم؟» on its past page (004:T106)', () => {
  const held = thursday(1, 'done');
  const assessment = (notHeldClaimOpen: boolean) => ({
    sessionId: held.sessionId,
    enrollmentId: ENROLLMENT_ID,
    status: 'done',
    startsAt: held.startsAt,
    endsAt: held.endsAt,
    timezone: held.timezone,
    canRaiseDispute: false,
    assessmentPostponeOpen: false,
    notHeldClaimOpen,
    notHeldClaim: null,
    notHeldAgreed: null,
  });
  beforeEach(() => {
    mockParams = { id: ENROLLMENT_ID, session: held.sessionId };
    mockApi.api.enrollments.get.query.mockResolvedValue(detail([held, thursday(2, 'scheduled')]));
  });

  it('offers it while the claim is open', async () => {
    mockSessionGet.mockResolvedValue(assessment(true));
    await inBothDirections(
      within(() => <EnrollmentSessions />),
      async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'status.session.done'))).toBeTruthy();
        expect(
          await screen.findByText(said(direction, 'session.assessment.notHeld.link')),
        ).toBeTruthy();
      },
    );
  });

  it('offers nothing once the server closed it', async () => {
    mockSessionGet.mockResolvedValue(assessment(false));
    await renderIn('rtl', within(() => <EnrollmentSessions />)());
    expect(await screen.findByText(said('rtl', 'status.session.done'))).toBeTruthy();
    await waitFor(() => expect(mockSessionGet).toHaveBeenCalled());
    expect(screen.queryByText(said('rtl', 'session.assessment.notHeld.link'))).toBeNull();
  });
});
