// 002:T239 (diff B #39, #40, #55, #57, #58, #61, #62): the student's «كل الحلقات» with its caption and
// its empty past, and a past session's page: by its day, never its number; «لم تحضر» with its lede and
// the dispute; each ruling with its lede, the note as a section and, refused, the support row; the
// session a make-up is still chosen for keeps its own page.
import type {
  EnrollmentsGetOutput,
  ListedSession,
  MeOutput,
  SessionStatus,
  SessionsGetOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatWeekdayDate } from '../../../lib/formatters';
import { fakeApi } from '../../shared/__tests__/api-double';
import { EnrollmentDetail, EnrollmentSessions } from './screens/EnrollmentDetail';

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
const TEACHER = 'أحمد المصري';
const NOTE = 'لم يظهر في سجل الحضور دخولك الحلقة في موعدها.';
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
  of: Partial<EnrollmentsGetOutput> = {},
): EnrollmentsGetOutput {
  return {
    enrollmentId: ENROLLMENT_ID,
    teacher: {
      teacherId: '0193a6f0-0000-7000-8000-0000000000d1',
      displayName: TEACHER,
      displayNameOrNull: TEACHER,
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
    complaintOpen: false,
    ijazahRequest: null,
    ...of,
  };
}

const me = {
  userId: '0193a6f0-0000-7000-8000-000000000001',
  timezone: CAIRO,
  gender: 'male',
} as MeOutput;
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);
/** The screen's texts, without the direction marks. */
const texts = () =>
  screen.queryAllByText(/./).map((node) => unmarked([node.props.children].flat().join('')));

let queries: QueryClient;
const within = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);
const sessions = within(() => <EnrollmentSessions />);

/** The past page of `session`, `sessions.get` answering `read`. */
function past(session: ListedSession, read: Partial<SessionsGetOutput>): void {
  mockParams = { id: ENROLLMENT_ID, session: session.sessionId };
  mockApi.api.enrollments.get.query.mockResolvedValue(detail([session]));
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
  mockParams = { id: ENROLLMENT_ID };
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('«كل الحلقات» as drawn (st72, st73; 002:T239)', () => {
  const ahead = held(4, '2026-12-12', 'scheduled');

  it('says under the list the track, the titled teacher and the package’s sessions', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(detail([ahead]));
    await renderIn('rtl', sessions());
    await waitFor(() => expect(texts()).toContain('مسار الحفظ · الشيخ أحمد المصري · 8 حلقات'));
  });

  it('the empty past says what will be there', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(detail([ahead]));
    await renderIn('rtl', sessions());
    await fireEvent.press(await screen.findByText(said('rtl', 'common.enrollmentDetails.past')));
    expect(texts()).toContain('لا حلقات سابقة بعد');
    expect(texts()).toContain('تظهر هنا حلقاتك بعد أن تتم، ومعها حضورك ونتيجتها.');
  });

  it('a missed session opens its past page; one whose make-up is still to choose, its own page', async () => {
    const missed = held(3, '2026-12-08', 'student_no_show');
    const owed = held(2, '2026-12-05', 'teacher_no_show', { remedyStatus: 'awaiting_choice' });
    mockApi.api.enrollments.get.query.mockResolvedValue(detail([owed, missed]));
    await renderIn('rtl', sessions());
    await fireEvent.press(await screen.findByText(said('rtl', 'common.enrollmentDetails.past')));
    await fireEvent.press(screen.getByText(said('rtl', 'status.session.studentNoShow')));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/(student)/enrollments/[id]/sessions',
      params: { id: ENROLLMENT_ID, session: missed.sessionId },
    });
    await fireEvent.press(screen.getByText(said('rtl', 'status.session.teacherNoShow')));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/(student)/sessions/[id]',
      params: { id: owed.sessionId },
    });
  });
});

describe('a past session as drawn (st137, st138, st140–st142; 002:T239)', () => {
  it('is titled by its day, never its number, with its time and its teacher', async () => {
    const done = held(2, '2026-12-05', 'done', { attendedSeconds: 2640 });
    past(done, { disputeClosesAt: '2026-12-08T18:45:00.000Z' });
    await inBothDirections(sessions, async (_rendered, direction) => {
      const locale = direction === 'rtl' ? 'ar' : 'en';
      expect(
        await screen.findByRole('header', {
          name: formatWeekdayDate(done.startsAt, CAIRO, locale),
        }),
      ).toBeTruthy();
      expect(
        texts().some(
          (text) =>
            /–/.test(text) &&
            text.endsWith(`${direction === 'rtl' ? 'الشيخ' : 'Shaykh'} ${TEACHER}`),
        ),
      ).toBe(true);
      expect(texts().join(' ')).not.toMatch(/الحلقة 2|session 2/i);
    });
  });

  it('says the student was recorded absent and that it counted, and offers the dispute until its close', async () => {
    const missed = held(3, '2026-12-08', 'student_no_show');
    past(missed, { canRaiseDispute: true, disputeClosesAt: CLOSES });
    await renderIn('rtl', sessions());
    await waitFor(() => expect(texts()).toContain('هل النتيجة غير صحيحة؟'));
    const shown = texts();
    expect(shown).toContain('لم تحضر');
    expect(shown).toContain('سُجّلت غائبًا عن هذه الحلقة، فاحتُسبت من اشتراكك.');
    expect(
      shown.some((text) =>
        /^يمكنك الاعتراض حتى الجمعة، 11 ديسمبر .*، وتراجع الإدارة الحلقة وتحسم نتيجتها\.$/.test(
          text,
        ),
      ),
    ).toBe(true);
    expect(screen.queryByText(said('rtl', 'session.ended.duration'))).toBeNull();
    // st139: the reason in its own sheet.
    await fireEvent.press(screen.getByRole('button', { name: 'اعتراض على النتيجة' }));
    expect(texts()).toContain('اعتراض على نتيجة الحلقة');
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('addresses a woman student in her own form', async () => {
    queries.setQueryData(ME_QUERY_KEY, { ...me, gender: 'female' });
    past(held(3, '2026-12-08', 'student_no_show'), {});
    await renderIn('rtl', sessions());
    await waitFor(() =>
      expect(texts()).toContain('سُجّلتِ غائبة عن هذه الحلقة، فاحتُسبت من اشتراكك.'),
    );
    expect(texts()).toContain('لم تحضري');
  });

  it('an open dispute: the badge «قيد مراجعة الإدارة» and that the result waits', async () => {
    past(held(3, '2026-12-08', 'disputed'), {
      dispute: { status: 'open', raisedByMe: true, closesAt: CLOSES },
    });
    await renderIn('rtl', sessions());
    await waitFor(() =>
      expect(texts()).toContain(
        'اعترضت على نتيجة هذه الحلقة، وتراجعها الإدارة الآن. تبقى النتيجة معلّقة حتى قرارها.',
      ),
    );
    expect(texts()).toContain('قيد مراجعة الإدارة');
    expect(texts()).not.toContain('محل اعتراض');
  });

  it('refused after the window closed: the badge, the lede, the note as a section and the support row', async () => {
    past(held(3, '2026-12-08', 'student_no_show'), {
      // The window closed long before: the ruling still shows, not «انتهت مهلة…».
      disputeClosesAt: '2020-01-01T00:00:00.000Z',
      dispute: {
        status: 'resolved',
        raisedByMe: true,
        closesAt: '2020-01-01T00:00:00.000Z',
        outcome: 'not_accepted',
        note: NOTE,
      },
    });
    await inBothDirections(sessions, async (_rendered, direction) => {
      expect(
        await screen.findByRole('header', { name: said(direction, 'session.dispute.noteTitle') }),
      ).toBeTruthy();
      expect(screen.getByText(NOTE)).toBeTruthy();
      expect(screen.getByText(said(direction, 'session.dispute.state.notAccepted'))).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'session.dispute.ruled.notAcceptedAbsent', { gender: 'male' }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'session.dispute.support'))).toBeTruthy();
      // The absence is said once: by the ruling, not by the absent's lede too.
      expect(
        screen.queryByText(
          said(direction, 'common.enrollmentDetails.absent.student', { gender: 'male' }),
        ),
      ).toBeNull();
    });
  });

  it('accepted: the badge and, with a make-up owed, that it did not count and one is coming', async () => {
    past(held(3, '2026-12-08', 'teacher_no_show'), {
      dispute: {
        status: 'resolved',
        raisedByMe: true,
        closesAt: CLOSES,
        outcome: 'accepted',
        note: NOTE,
      },
      remedy: {
        status: 'held',
        kind: 'makeup',
        offeredAt: '2026-12-09T10:00:00.000Z',
        choiceClosesAt: '2026-12-16T10:00:00.000Z',
        canChooseRefund: false,
      },
    });
    await renderIn('rtl', sessions());
    await waitFor(() => expect(texts()).toContain('قُبل اعتراضك'));
    expect(texts()).toContain(
      'قبلت الإدارة اعتراضك، فلم تُحتسب هذه الحلقة من اشتراكك، ويصلك موعد حلقة بدلها لتختاره.',
    );
    expect(texts()).not.toContain('للاستفسار تواصل مع الدعم');
  });

  it('accepted with no make-up owed promises none', async () => {
    past(held(3, '2026-12-08', 'done'), {
      dispute: {
        status: 'resolved',
        raisedByMe: true,
        closesAt: CLOSES,
        outcome: 'accepted',
        note: NOTE,
      },
    });
    await renderIn('rtl', sessions());
    await waitFor(() => expect(texts()).toContain('قبلت الإدارة اعتراضك على نتيجة هذه الحلقة.'));
    expect(texts().join(' ')).not.toContain('حلقة بدلها');
  });
});

describe('«أنهت الإدارة الاشتراك بعد الشكوى» (st135; 002:T239)', () => {
  it('says it once as a banner with what is due, «انتهى», «تمت 3 من 8 حلقات» and «كل الحلقات 3»', async () => {
    const three = [1, 2, 3].map((n) => held(n, `2026-12-0${String(n)}`, 'done', { counts: true }));
    const cancelled = [4, 5].map((n) => held(n, `2026-12-1${String(n)}`, 'cancelled_by_admin'));
    mockApi.api.enrollments.get.query.mockResolvedValue(
      detail([...three, ...cancelled], {
        status: 'terminated_no_show',
        next: undefined,
        completed: 3,
        endedByAdmin: { reason: NOTE },
      } as Partial<EnrollmentsGetOutput>),
    );
    mockDecision.mockResolvedValue({
      decision: { outcome: 'ended', note: NOTE, decidedAt: '2026-12-09T10:00:00.000Z' },
    });
    await renderIn('rtl', within(() => <EnrollmentDetail />)());
    await waitFor(() =>
      expect(texts()).toContain(
        'أنهت الإدارة هذا الاشتراك بعد مراجعة شكواك، وأُلغيت حلقاته القادمة. وتنظر الإدارة فيما يُستحق لك عن الحلقات التي لم تتم.',
      ),
    );
    expect(texts()).toContain('انتهى');
    expect(texts()).not.toContain('انتهى لغياب المعلم');
    expect(texts()).not.toContain('أنهت الإدارة هذا الاشتراك');
    expect(texts()).toContain('تمت 3 من 8 حلقات');
    // PR #185 r1 m4: over, so no bar of what is left.
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(texts()).toContain(`ملاحظة الإدارة: ${NOTE}`);
    const all = texts().indexOf('كل الحلقات');
    expect(texts()[all + 1]).toBe('3');
  });
});
