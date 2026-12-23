// 003:T140 (SRS DEC-134; FR-391, FR-392 as amended; Q2 (a); the notes items 20, 21, 23 → 50و, 50ط,
// 50أ2 ب6, 56): the teacher's redesigned details and his new «كل الحلقات», in Arabic and English.
// Seven upcoming: 4 shown and the link; the link alone with none upcoming; the past tab newest first,
// each session its own row with its own status (no range folds them); the bar's numbers by Q2 (a);
// a past session's page; the two buttons only, «تغيير الموعد» opening the next session's
// cancellation request and never drawn dead.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type {
  ListedSession,
  SessionStatus,
  SessionsGetOutput,
  TeacherStudentsGetOutput,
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
import { TeacherEnrollment, TeacherEnrollmentSessions } from './screens/TeacherEnrollment';
import * as feature from './index';

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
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

const CAIRO = 'Africa/Cairo';

/** Ten Wednesdays from 2026-11-04. */
const WEDNESDAYS = [
  '2026-11-04',
  '2026-11-11',
  '2026-11-18',
  '2026-11-25',
  '2026-12-02',
  '2026-12-09',
  '2026-12-16',
  '2026-12-23',
  '2026-12-30',
  '2027-01-06',
];

/** The `n`th Wednesday from 2026-11-04 at 18:00 in Cairo. */
function wednesday(
  n: number,
  status: SessionStatus,
  of: Partial<ListedSession> = {},
): ListedSession {
  const day = WEDNESDAYS[n - 1] ?? '';
  return {
    sessionId: `0193a6f0-0000-7000-8000-0000000005${String(n).padStart(2, '0')}`,
    sequenceNumber: n,
    localDate: day,
    startTimeLocal: '18:00',
    timezone: CAIRO,
    startsAt: `${day}T16:00:00.000Z`,
    endsAt: `${day}T16:45:00.000Z`,
    status,
    pendingCancellation: false,
    disputed: false,
    ...of,
  };
}

function enrollment(
  sessions: readonly ListedSession[],
  of: Partial<TeacherStudentsGetOutput> = {},
): TeacherStudentsGetOutput {
  return {
    enrollmentId: ENROLLMENT_ID,
    student: {
      studentId: '0193a6f0-0000-7000-8000-0000000000b9',
      displayName: 'يوسف أحمد',
      displayNameOrNull: 'يوسف أحمد',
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
    ijazahRequest: null,
    ...of,
  };
}

/** Three past sessions, the first two done (a range on develop's screen), then seven upcoming. */
const TEN = [
  wednesday(1, 'done'),
  wednesday(2, 'done'),
  wednesday(3, 'student_no_show'),
  ...[4, 5, 6, 7, 8, 9, 10].map((n) => wednesday(n, 'scheduled')),
];

const me = { userId: '0193a6f0-0000-7000-8000-000000000002', timezone: CAIRO };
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
  mockParams = { enrollmentId: ENROLLMENT_ID };
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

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

describe('TeacherEnrollment: the upcoming sessions and «كل الحلقات» (003:T140)', () => {
  it('with seven upcoming, shows 4 and the link to his new «كل الحلقات»', async () => {
    mockApi.api.teacher.students.get.query.mockResolvedValue(enrollment(TEN));
    await inBothDirections(
      within(() => <TeacherEnrollment />),
      async (_rendered, direction) => {
        expect(await screen.findByText('يوسف أحمد')).toBeTruthy();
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
          pathname: '/(teacher)/students/[enrollmentId]/sessions',
          params: { enrollmentId: ENROLLMENT_ID },
        });
      },
    );
  });

  it('with none upcoming, still shows the link, alone', async () => {
    const ended = [wednesday(1, 'done'), wednesday(2, 'done')];
    mockApi.api.teacher.students.get.query.mockResolvedValue(
      enrollment(ended, { status: 'completed', next: undefined }),
    );
    await inBothDirections(
      within(() => <TeacherEnrollment />),
      async (_rendered, direction) => {
        expect(await screen.findByText('يوسف أحمد')).toBeTruthy();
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

describe('TeacherEnrollmentSessions: «القادمة» and «السابقة» (003:T140)', () => {
  it('shows the past newest first, each session its own row with its own status', async () => {
    mockApi.api.teacher.students.get.query.mockResolvedValue(enrollment(TEN));
    await inBothDirections(
      within(() => <TeacherEnrollmentSessions />),
      async (_rendered, direction) => {
        await fireEvent.press(
          await screen.findByText(said(direction, 'common.enrollmentDetails.past')),
        );
        expect(screen.getAllByText(said(direction, 'status.session.done'))).toHaveLength(2);
        const absent = placeOf(said(direction, 'status.session.studentNoShow'));
        expect(absent).toBeGreaterThan(-1);
        expect(absent).toBeLessThan(placeOf(said(direction, 'status.session.done')));
        expect(screen.queryAllByText(said(direction, 'status.session.scheduled'))).toHaveLength(
          titleAlso(direction),
        );
      },
    );
  });

  it('says «لا حلقات سابقة» when no session is past', async () => {
    const ahead = [wednesday(1, 'scheduled'), wednesday(2, 'scheduled')];
    mockApi.api.teacher.students.get.query.mockResolvedValue(enrollment(ahead));
    await inBothDirections(
      within(() => <TeacherEnrollmentSessions />),
      async (_rendered, direction) => {
        await fireEvent.press(
          await screen.findByText(said(direction, 'common.enrollmentDetails.past')),
        );
        expect(screen.getByText(said(direction, 'common.enrollmentDetails.noPast'))).toBeTruthy();
      },
    );
  });
});

describe('TeacherEnrollment: the bar «تمت {n} من {m}» (002:T244)', () => {
  it('counts the sessions consumed as the server says, never the next one or its stored number', async () => {
    // The student missed nothing; the teacher missed session 2, owed a make-up: two of the 4
    // were consumed, and the next is stored as number 4.
    const sessions = [
      wednesday(1, 'done'),
      wednesday(2, 'teacher_no_show'),
      wednesday(3, 'student_no_show'),
      wednesday(4, 'scheduled'),
      wednesday(5, 'scheduled'),
    ];
    const read = enrollment(sessions);
    mockApi.api.teacher.students.get.query.mockResolvedValue({
      ...read,
      completed: 2,
      summary: { ...read.summary, sessionCount: 4 },
    });
    await inBothDirections(
      within(() => <TeacherEnrollment />),
      async (_rendered, direction) => {
        expect(await screen.findByText('يوسف أحمد')).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.enrollment.done', { done: 2, total: 4 })),
        ).toBeTruthy();
      },
    );
  });
});

describe('TeacherEnrollmentSessions: a past session’s page (003:T140)', () => {
  it('shows «تمت», the length, the time attended and when the window to object closed', async () => {
    const held = wednesday(1, 'done', { attendedSeconds: 2700 });
    mockParams = { enrollmentId: ENROLLMENT_ID, session: held.sessionId };
    mockApi.api.teacher.students.get.query.mockResolvedValue(
      enrollment([held, wednesday(2, 'scheduled')]),
    );
    mockSessionGet.mockResolvedValue({
      sessionId: held.sessionId,
      canRaiseDispute: false,
      disputeClosesAt: '2026-11-06T16:45:00.000Z',
    } as unknown as SessionsGetOutput);
    await inBothDirections(
      within(() => <TeacherEnrollmentSessions />),
      async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'status.session.done'))).toBeTruthy();
        expect(screen.getByText(said(direction, 'session.ended.duration'))).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'common.enrollmentDetails.attended', {
              viewer: 'teacher',
              gender: 'male',
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.getAllByText(said(direction, 'common.format.duration', { minutes: 45 })),
        ).toHaveLength(2);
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

describe('TeacherEnrollment: the two buttons (003:T140; 50ط)', () => {
  it('draws «المحادثة» and «تغيير الموعد» only, the latter opening the move request’s sheet', async () => {
    mockApi.api.teacher.students.get.query.mockResolvedValue(enrollment(TEN));
    await inBothDirections(
      within(() => <TeacherEnrollment />),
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
              numbered: 'no',
            }),
          ),
        ).toBeTruthy();
        expect(mockPush).not.toHaveBeenCalled();
      },
    );
  });

  it('draws no «تغيير الموعد» when nothing can change: no dead button', async () => {
    const ended = [wednesday(1, 'done'), wednesday(2, 'done')];
    mockApi.api.teacher.students.get.query.mockResolvedValue(
      enrollment(ended, { status: 'completed', next: undefined }),
    );
    await inBothDirections(
      within(() => <TeacherEnrollment />),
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

describe('TeacherEnrollment: «تغيير الموعد» and the move request (004:T090)', () => {
  it('opens the choice: «حلقة واحدة فقط» with its line, opening its sheet over the details', async () => {
    mockApi.api.teacher.students.get.query.mockResolvedValue(enrollment(TEN));
    await inBothDirections(
      within(() => <TeacherEnrollment />),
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
              numbered: 'no',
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
    mockApi.api.teacher.students.get.query.mockResolvedValue(enrollment(TEN));
    await inBothDirections(
      within(() => <TeacherEnrollment />),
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

describe('TeacherEnrollment: the postponement behind its switch (003:T138)', () => {
  it('draws no postpone entry while the switch is off, as seeded', async () => {
    mockApi.api.teacher.students.get.query.mockResolvedValue(enrollment(TEN));
    await inBothDirections(
      within(() => <TeacherEnrollment />),
      async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'chat.thread.title'))).toBeTruthy();
        await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
        expect(screen.queryByText(said(direction, 'postponement.action'))).toBeNull();
      },
    );
  });

  it('draws today’s entry under the two buttons while the switch is on', async () => {
    await configWith({ postponement: true });
    mockApi.api.teacher.students.get.query.mockResolvedValue(enrollment(TEN));
    await inBothDirections(
      within(() => <TeacherEnrollment />),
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
  it('imports TeacherEnrollmentSessions from the feature’s index', () => {
    const route = readFileSync(
      path.resolve(__dirname, '../../../app/(teacher)/students/[enrollmentId]/sessions.tsx'),
      'utf8',
    );
    expect(route).toContain("from '../../../../features/teacher/students';");
    expect(route).not.toContain('/screens/');
    expect(feature.TeacherEnrollmentSessions).toBe(TeacherEnrollmentSessions);
  });
});

// 004:T105 (decision 6; M6): the room ended and the past page opened before the session settled.
describe('TeacherEnrollmentSessions: a session not yet settled after its room ended (004:T105)', () => {
  const ending = wednesday(4, 'scheduled');
  const settled = (status: SessionStatus) => wednesday(4, status);
  const line = (direction: Direction) => said(direction, 'session.ended.settling');
  /** Runs the pending effects and the timers of `ms` milliseconds. */
  const advance = async (ms: number) => {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  };
  beforeEach(() => {
    mockParams = { enrollmentId: ENROLLMENT_ID, session: ending.sessionId };
    mockApi.api.teacher.students.get.query.mockResolvedValue(
      enrollment([wednesday(1, 'done'), ending]),
    );
    mockSessionGet.mockResolvedValue({ sessionId: ending.sessionId, status: 'scheduled' });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('says its result appears within minutes, with no error', async () => {
    await inBothDirections(
      within(() => <TeacherEnrollmentSessions />),
      async (_rendered, direction) => {
        expect(await screen.findByText(line(direction))).toBeTruthy();
        expect(screen.queryByText(said(direction, 'common.action.retry'))).toBeNull();
      },
    );
  });

  it('reads sessions.get again every 15 s, and shows the past page once it settled as «تمت»', async () => {
    jest.useFakeTimers();
    await renderIn('rtl', within(() => <TeacherEnrollmentSessions />)());
    expect(await screen.findByText(line('rtl'))).toBeTruthy();
    expect(mockSessionGet).toHaveBeenCalledTimes(1);
    await advance(15_000);
    expect(mockSessionGet).toHaveBeenCalledTimes(2);
    mockSessionGet.mockResolvedValue({ sessionId: ending.sessionId, status: 'done' });
    mockApi.api.teacher.students.get.query.mockResolvedValue(
      enrollment([wednesday(1, 'done'), settled('done')]),
    );
    await advance(15_000);
    expect(await screen.findByText(said('rtl', 'status.session.done'))).toBeTruthy();
    expect(screen.queryByText(line('rtl'))).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('opens the session’s own page once it settled with no result (002:T239)', async () => {
    jest.useFakeTimers();
    await renderIn('rtl', within(() => <TeacherEnrollmentSessions />)());
    expect(await screen.findByText(line('rtl'))).toBeTruthy();
    mockSessionGet.mockResolvedValue({ sessionId: ending.sessionId, status: 'cancelled_by_admin' });
    mockApi.api.teacher.students.get.query.mockResolvedValue(
      enrollment([wednesday(1, 'done'), settled('cancelled_by_admin')]),
    );
    await advance(15_000);
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/(teacher)/sessions/[id]',
      params: { id: ending.sessionId },
    });
  });

  it('after 10 minutes unsettled, opens the session’s own page and reads it no more', async () => {
    jest.useFakeTimers();
    await renderIn('rtl', within(() => <TeacherEnrollmentSessions />)());
    expect(await screen.findByText(line('rtl'))).toBeTruthy();
    await advance(10 * 60_000 - 1_000);
    expect(mockReplace).not.toHaveBeenCalled();
    await advance(1_000);
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/(teacher)/sessions/[id]',
      params: { id: ending.sessionId },
    });
    const reads = mockSessionGet.mock.calls.length;
    await advance(60_000);
    expect(mockSessionGet.mock.calls.length).toBe(reads);
  });
});

// 004:T106 (decision 7; M7): «الحلقة لم تتم؟» on the past page of a held assessment while the claim is
// open (`notHeldClaimOpen`, the server's 48 hours), as on the session's page (`AssessmentPanel`).
describe('TeacherEnrollmentSessions: the assessment’s «الحلقة لم تتم؟» on its past page (004:T106)', () => {
  const held = wednesday(1, 'done');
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
    mockParams = { enrollmentId: ENROLLMENT_ID, session: held.sessionId };
    mockApi.api.teacher.students.get.query.mockResolvedValue(
      enrollment([held, wednesday(2, 'scheduled')]),
    );
  });

  it('offers it while the claim is open', async () => {
    mockSessionGet.mockResolvedValue(assessment(true));
    await inBothDirections(
      within(() => <TeacherEnrollmentSessions />),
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
    await renderIn('rtl', within(() => <TeacherEnrollmentSessions />)());
    expect(await screen.findByText(said('rtl', 'status.session.done'))).toBeTruthy();
    await waitFor(() => expect(mockSessionGet).toHaveBeenCalled());
    expect(screen.queryByText(said('rtl', 'session.assessment.notHeld.link'))).toBeNull();
  });
});
