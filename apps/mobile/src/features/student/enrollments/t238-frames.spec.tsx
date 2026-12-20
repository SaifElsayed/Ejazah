// 002:T238 (diff B #43 to #48; D #41 to #43): the change-time sheets, both roles, in Arabic and
// English. «طلب نقل حلقة واحدة» over the details with the session to move (st76; the teacher's te44
// names no time), the requester's waiting and declined banners on the details (st78, st79), the
// answer to a move as a sheet with the old ← new strip and «رفض، تبقى في موعدها» (st80, te45), «تغيير
// الموعد الأسبوعي» with numbered steps and the strip (st77), the answer to a weekly request as a sheet
// with «قبول التغيير» / «رفض، يبقى الموعد كما هو» (st81; te46 in the teacher's time-requests spec), and «حصة» gone from the requests.
import type {
  ListedSession,
  MakeupOption,
  MeOutput,
  PublicConfig,
  SessionsCancellationMoveOptionsOutput,
  SessionsGetOutput,
  TimeRequestGetOutput,
  TimeRequestView,
} from '@ijazah/contracts';
import { MOVE_REQUEST_NO_REASON_TEXT } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import ar from '../../../i18n/ar.json';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import {
  formatDate,
  formatTime,
  formatWallClock,
  formatWeekday,
  formatWeekdayDate,
} from '../../../lib/formatters';
import { MoveOneSheet, MoveRequestStates } from '../../shared/postponement';
import { session as sessionRead } from '../../shared/room/__tests__/room-api';
import { sessionQueryKey } from '../../shared/room/api';
import { TimeRequestCard } from './components/TimeRequestCard';
import { WeeklyChangeSheet } from './components/WeeklyChangeSheet';

const mockGet = jest.fn<(input: { sessionId: string }) => Promise<SessionsGetOutput>>();
const mockRequest = jest.fn<(input: unknown) => Promise<unknown>>();
const mockAnswer = jest.fn<(input: unknown) => Promise<unknown>>();
const mockMoveOptions =
  jest.fn<(input: unknown) => Promise<SessionsCancellationMoveOptionsOutput>>();
const mockPublicConfig = jest.fn<() => Promise<PublicConfig>>();
const mockTimes = {
  get: jest.fn<(input: unknown) => Promise<TimeRequestGetOutput>>(),
  options: jest.fn<(input: unknown) => Promise<unknown>>(),
  send: jest.fn<(input: unknown) => Promise<unknown>>(),
  accept: jest.fn<(input: unknown) => Promise<unknown>>(),
  refuse: jest.fn<(input: unknown) => Promise<unknown>>(),
  withdraw: jest.fn<(input: unknown) => Promise<unknown>>(),
};
jest.mock('../../../lib/api', () => ({
  useApi: () => ({
    client: {
      publicConfig: mockPublicConfig,
      api: {
        sessions: {
          get: { query: mockGet },
          cancellation: {
            request: { mutate: mockRequest },
            answer: { mutate: mockAnswer },
            moveOptions: { query: mockMoveOptions },
          },
        },
        programme: {
          timeRequests: {
            get: { query: mockTimes.get },
            options: { query: mockTimes.options },
            send: { mutate: mockTimes.send },
            accept: { mutate: mockTimes.accept },
            refuse: { mutate: mockTimes.refuse },
            withdraw: { mutate: mockTimes.withdraw },
          },
        },
      },
    },
  }),
}));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${String(++mockKey)}` }));

const CAIRO = 'Africa/Cairo';
const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const REQUEST_ID = '0193a6f0-0000-7000-8000-0000000000a1';
const NOW = '2026-12-10T08:00:00.000Z';
const FIRST = '2026-12-12T16:00:00.000Z';
const SECOND = '2026-12-15T18:00:00.000Z';
const LAPSE = '2026-12-12T04:00:00.000Z';
const DUE = '2026-12-19T08:00:00.000Z';
const TEACHER = 'أحمد المصري';
const STUDENT = 'يوسف أحمد';

const listed = (n: number, startsAt: string): ListedSession => ({
  sessionId: `0193a6f0-0000-7000-8000-0000000005${String(n).padStart(2, '0')}`,
  sequenceNumber: n,
  localDate: startsAt.slice(0, 10),
  startTimeLocal: '18:00',
  timezone: CAIRO,
  startsAt,
  endsAt: startsAt,
  status: 'scheduled',
  pendingCancellation: false,
  disputed: false,
});
const one = listed(1, FIRST);
const two = listed(2, SECOND);

const FREE: MakeupOption = {
  makeupTimeId: '0193a6f0-0000-7000-8000-0000000007b1',
  localDate: '2026-12-14',
  startTimeLocal: '20:00',
  timezone: CAIRO,
  startsAt: '2026-12-14T18:00:00.000Z',
  durationMinutes: 45,
  state: 'free',
};
const options = (of: Partial<SessionsCancellationMoveOptionsOutput> = {}) => ({
  available: true,
  options: [FREE],
  noticeHours: 12,
  perWeek: 1,
  ...of,
});

type Cancellation = NonNullable<SessionsGetOutput['cancellation']>;
const cancellation = (of: Partial<Cancellation> = {}): Cancellation => ({
  requestId: REQUEST_ID,
  requestedByMe: false,
  reason: MOVE_REQUEST_NO_REASON_TEXT,
  status: 'pending',
  expiresAt: LAPSE,
  ...of,
});
const REQUESTED = {
  localDate: FREE.localDate,
  startTimeLocal: FREE.startTimeLocal,
  timezone: CAIRO,
  startsAt: FREE.startsAt,
};
/** `sessions.get` of the first session, a request on it as `of`, the other party named `name`. */
const readOf = (of: Partial<Cancellation>, name: string): SessionsGetOutput =>
  sessionRead({
    sessionId: one.sessionId,
    startsAt: FIRST,
    timezone: CAIRO,
    status: 'scheduled',
    counterparty: { ...sessionRead().counterparty, displayName: name, deleted: false },
    cancellation: cancellation(of),
  });

const SAT = {
  slotId: '0193a6f0-0000-7000-8000-0000000000b1',
  dayOfWeek: 6,
  startTimeLocal: '18:00',
};
const TUE = {
  slotId: '0193a6f0-0000-7000-8000-0000000000b2',
  dayOfWeek: 2,
  startTimeLocal: '20:00',
};
const SUN = {
  slotId: '0193a6f0-0000-7000-8000-0000000000b3',
  dayOfWeek: 0,
  startTimeLocal: '19:30',
};
const WED = {
  slotId: '0193a6f0-0000-7000-8000-0000000000b4',
  dayOfWeek: 3,
  startTimeLocal: '16:00',
};
const timesRead = (open: TimeRequestView | null = null): TimeRequestGetOutput =>
  ({
    open,
    nextAllowedAt: null,
    times: [
      { ...SAT, position: 1, heldUntil: null },
      { ...TUE, position: 2, heldUntil: null },
    ],
    lastSwap: null,
  }) as unknown as TimeRequestGetOutput;
const swapRequest = (sentBy: 'student' | 'teacher'): TimeRequestView => ({
  id: REQUEST_ID,
  enrollmentId: ENROLLMENT_ID,
  kind: 'swap',
  sentBy,
  state: 'open',
  replaced: { ...SAT, durationMinutes: 45 } as TimeRequestView['replaced'] & object,
  proposed: { ...SUN, durationMinutes: 45 } as TimeRequestView['proposed'],
  answerDueAt: DUE,
  pausedAt: null,
  graceEndsAt: NOW,
  createdAt: NOW,
  closedAt: null,
  proposedActive: true,
});

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const plain = (text: string) => unmarked(text).replace(/[\u2066\u2067]/g, '');
const texts = () =>
  screen.queryAllByText(/./).map((node) => plain([node.props.children].flat().join('')));
const shown = (text: string) => expect(texts()).toContain(plain(text));
const button = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  screen.queryByRole('button', { name: said(direction, key, values) });
const disabled = (node: { props: { accessibilityState?: { disabled?: boolean } } } | null) =>
  node?.props.accessibilityState?.disabled === true;
const when = (direction: Direction, instant: string) =>
  said(direction, 'common.format.dateTime', {
    date: formatWeekdayDate(instant, CAIRO, localeOf(direction)),
    time: formatTime(instant, CAIRO, localeOf(direction)),
  });
const weekly = (direction: Direction, time: { dayOfWeek: number; startTimeLocal: string }) =>
  said(direction, 'common.format.weekdayTime', {
    weekday: formatWeekday(time.dayOfWeek, localeOf(direction)),
    time: formatWallClock(time.startTimeLocal, localeOf(direction)),
  });
const pickLine = (direction: Direction, option: MakeupOption) =>
  said(direction, 'session.pre.timeIn', {
    date: formatWeekdayDate(option.startsAt, option.timezone, localeOf(direction)),
    time: formatTime(option.startsAt, option.timezone, localeOf(direction)),
    city: localeOf(direction) === 'ar' ? 'القاهرة' : 'Cairo',
  });

let queries: QueryClient;
const within = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);
const me = (role: 'student' | 'teacher') =>
  ({
    userId: '0193a6f0-0000-7000-8000-000000000001',
    role,
    timezone: CAIRO,
    gender: 'male',
  }) as MeOutput;

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(NOW) });
  for (const mock of [mockGet, mockRequest, mockAnswer, mockMoveOptions, mockPublicConfig]) {
    mock.mockReset();
  }
  for (const mock of Object.values(mockTimes)) mock.mockReset();
  mockMoveOptions.mockResolvedValue(options());
  mockPublicConfig.mockResolvedValue({} as PublicConfig);
  mockRequest.mockResolvedValue({ requestId: REQUEST_ID });
  mockAnswer.mockResolvedValue({ requestId: REQUEST_ID, status: 'accepted' });
  mockTimes.get.mockResolvedValue(timesRead());
  mockTimes.options.mockResolvedValue({
    times: [
      { ...TUE, own: true },
      { ...SUN, own: false },
      { ...WED, own: false },
    ],
  });
  for (const write of ['send', 'accept', 'refuse', 'withdraw'] as const) {
    mockTimes[write].mockResolvedValue({ request: swapRequest('student') });
  }
  mockKey = 0;
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me('student'));
});

afterEach(async () => {
  await cleanup();
  queries.clear();
  jest.useRealTimers();
});

const moveSheet = (viewer: 'student' | 'teacher', onClose: () => void = () => undefined) =>
  within(() => (
    <MoveOneSheet
      enrollmentId={ENROLLMENT_ID}
      sessions={[one, two]}
      next={one}
      viewer={viewer}
      zone={CAIRO}
      onClose={onClose}
    />
  ));

describe('«طلب نقل حلقة واحدة» over the details (st76, te44)', () => {
  it('the student: 1. the session, 2. its new time, the strip, the note, then «إرسال الطلب»', async () => {
    await inBothDirections(moveSheet('student'), async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'session.cancellation.request'))).toBeTruthy();
      shown(said(direction, 'session.cancellation.sheet.chooseSession', { numbered: 'yes' }));
      expect(screen.getAllByRole('radio')).toHaveLength(2);
      expect(disabled(button(direction, 'session.cancellation.form.send'))).toBe(true);
      await fireEvent.press(screen.getAllByRole('radio')[0]!);
      expect(
        await screen.findByText(said(direction, 'session.cancellation.sheet.chooseTime')),
      ).toBeTruthy();
      await fireEvent.press((await screen.findAllByText(pickLine(direction, FREE)))[0]!);
      expect(screen.getByTestId('time-swap')).toBeTruthy();
      shown(when(direction, FREE.startsAt));
      shown(said(direction, 'session.cancellation.sheet.ifTeacherAgrees', { gender: 'male' }));
      shown(said(direction, 'session.cancellation.sheet.rules', { hours: 12, perWeek: 1 }));
      expect(disabled(button(direction, 'session.cancellation.form.send'))).toBe(false);
    });
    expect(mockMoveOptions).toHaveBeenCalledWith({ sessionId: one.sessionId });
    const closed = jest.fn<() => void>();
    await renderIn('rtl', moveSheet('student', closed)());
    await fireEvent.press((await screen.findAllByRole('radio'))[1]!);
    await fireEvent.press((await screen.findAllByText(pickLine('rtl', FREE)))[0]!);
    await act(async () => {
      await fireEvent.press(button('rtl', 'session.cancellation.form.send')!);
    });
    expect(mockRequest).toHaveBeenCalledWith({
      sessionId: two.sessionId,
      makeupTimeId: FREE.makeupTimeId,
      localDate: FREE.localDate,
      idempotencyKey: expect.any(String),
    });
    expect(closed).toHaveBeenCalled();
  });

  it('nothing is sent before a session and its new time are picked', async () => {
    await renderIn('rtl', moveSheet('student')());
    await screen.findAllByRole('radio');
    await act(async () => {
      await fireEvent.press(button('rtl', 'session.cancellation.form.send')!);
    });
    await fireEvent.press(screen.getAllByRole('radio')[0]!);
    await screen.findAllByText(pickLine('rtl', FREE));
    await act(async () => {
      await fireEvent.press(button('rtl', 'session.cancellation.form.send')!);
    });
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('the teacher: the session alone, unnumbered, the student picking its time, sent with none', async () => {
    queries.setQueryData(ME_QUERY_KEY, me('teacher'));
    await inBothDirections(moveSheet('teacher'), async (_rendered, direction) => {
      shown(said(direction, 'session.cancellation.sheet.chooseSession', { numbered: 'no' }));
      await fireEvent.press((await screen.findAllByRole('radio'))[0]!);
      await waitFor(() =>
        shown(said(direction, 'session.cancellation.sheet.studentPicks', { gender: 'male' })),
      );
      expect(
        screen.queryByText(said(direction, 'session.cancellation.sheet.chooseTime')),
      ).toBeNull();
    });
    await renderIn('rtl', moveSheet('teacher')());
    await fireEvent.press((await screen.findAllByRole('radio'))[0]!);
    await waitFor(() =>
      expect(disabled(button('rtl', 'session.cancellation.form.send'))).toBe(false),
    );
    await act(async () => {
      await fireEvent.press(button('rtl', 'session.cancellation.form.send')!);
    });
    expect(mockRequest).toHaveBeenCalledWith({
      sessionId: one.sessionId,
      idempotencyKey: expect.any(String),
    });
  });
});

const states = (viewer: 'student' | 'teacher', read: SessionsGetOutput) => {
  mockGet.mockImplementation(async ({ sessionId }) =>
    sessionId === one.sessionId ? read : sessionRead({ sessionId, status: 'scheduled' }),
  );
  queries.setQueryData(sessionQueryKey(one.sessionId), read);
  return within(() => (
    <MoveRequestStates sessions={[one, two]} next={one} viewer={viewer} zone={CAIRO} />
  ));
};

describe('the move requests on the details (st78, st79, st80, te45)', () => {
  it('his own, waiting: the clock banner, old ← new and when it lapses', async () => {
    await inBothDirections(
      states('student', readOf({ requestedByMe: true, requested: REQUESTED }, TEACHER)),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(
            said(direction, 'session.cancellation.pending.mine', { gender: 'male' }),
          ),
        ).toBeTruthy();
        shown(
          said(direction, 'session.cancellation.banner.pending', {
            gender: 'male',
            old: when(direction, FIRST),
            new: when(direction, FREE.startsAt),
            lapse: when(direction, LAPSE),
          }),
        );
      },
    );
  });

  it('his own, declined: «رفض الشيخ نقل الحلقة» and the session staying at its time', async () => {
    await inBothDirections(
      states('student', readOf({ requestedByMe: true, status: 'declined' }, TEACHER)),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(
            said(direction, 'session.cancellation.declinedByTeacher', { gender: 'male' }),
          ),
        ).toBeTruthy();
        shown(
          said(direction, 'session.cancellation.banner.stays', {
            date: formatWeekdayDate(FIRST, CAIRO, localeOf(direction)),
            time: formatTime(FIRST, CAIRO, localeOf(direction)),
          }),
        );
      },
    );
  });

  it('the teacher’s, to the student: the row, then the sheet picking the new time, accepted with it', async () => {
    const ui = states('student', readOf({}, TEACHER));
    await inBothDirections(ui, async (_rendered, direction) => {
      const name = said(direction, 'common.party.titled', { gender: 'male', name: TEACHER });
      await fireEvent.press(
        await screen.findByText(said(direction, 'session.cancellation.pending.theirs', { name })),
      );
      expect(
        await screen.findByText(
          said(direction, 'session.cancellation.answer.title', { gender: 'male' }),
        ),
      ).toBeTruthy();
      shown(
        said(direction, 'session.cancellation.answer.asked', {
          gender: 'male',
          name,
          when: when(direction, FIRST),
        }),
      );
      expect(button(direction, 'session.cancellation.decline')).toBeTruthy();
      expect(disabled(button(direction, 'session.cancellation.accept'))).toBe(true);
      await fireEvent.press((await screen.findAllByText(pickLine(direction, FREE)))[0]!);
      expect(screen.getByTestId('time-swap')).toBeTruthy();
    });
    expect(said('rtl', 'session.cancellation.decline')).toContain('رفض، تبقى في موعدها');
    await renderIn('rtl', ui());
    const name = said('rtl', 'common.party.titled', { gender: 'male', name: TEACHER });
    await fireEvent.press(
      await screen.findByText(said('rtl', 'session.cancellation.pending.theirs', { name })),
    );
    await fireEvent.press((await screen.findAllByText(pickLine('rtl', FREE)))[0]!);
    await act(async () => {
      await fireEvent.press(button('rtl', 'session.cancellation.accept')!);
    });
    expect(mockAnswer).toHaveBeenCalledWith({
      requestId: REQUEST_ID,
      accept: true,
      makeupTimeId: FREE.makeupTimeId,
      localDate: FREE.localDate,
    });
  });

  it('the student’s, to the teacher: the row, the strip of the time he chose, who chose it, accepted', async () => {
    queries.setQueryData(ME_QUERY_KEY, me('teacher'));
    const ui = states('teacher', readOf({ requested: REQUESTED }, STUDENT));
    await inBothDirections(ui, async (_rendered, direction) => {
      const rows = await screen.findAllByText(
        said(direction, 'session.cancellation.pending.theirs', { name: STUDENT }),
      );
      await fireEvent.press(rows[0]!);
      await waitFor(() => expect(screen.getByTestId('time-swap')).toBeTruthy());
      shown(
        said(direction, 'session.cancellation.answer.studentChose', {
          gender: 'male',
          name: STUDENT,
        }),
      );
      shown(
        said(direction, 'session.cancellation.answerBy', {
          date: formatWeekdayDate(LAPSE, CAIRO, localeOf(direction)),
          time: formatTime(LAPSE, CAIRO, localeOf(direction)),
        }),
      );
    });
    await renderIn('rtl', ui());
    await fireEvent.press(
      (
        await screen.findAllByText(
          said('rtl', 'session.cancellation.pending.theirs', { name: STUDENT }),
        )
      )[0]!,
    );
    await act(async () => {
      await fireEvent.press(button('rtl', 'session.cancellation.accept')!);
    });
    expect(mockAnswer).toHaveBeenCalledWith({ requestId: REQUEST_ID, accept: true });
  });
});

describe('«تغيير الموعد الأسبوعي» (st77)', () => {
  const sheet = within(() => (
    <WeeklyChangeSheet enrollmentId={ENROLLMENT_ID} zone={CAIRO} onClose={() => undefined} />
  ));

  it('1. the time to change, 2. the new one (his own left out), the strip and the note, then sent', async () => {
    await inBothDirections(sheet, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'weeklyTimes.change.stepOld'))).toBeTruthy();
      await fireEvent.press(await screen.findByText(weekly(direction, SAT)));
      expect(await screen.findByText(said(direction, 'weeklyTimes.change.stepNew'))).toBeTruthy();
      shown(said(direction, 'weeklyTimes.change.fromTeacher', { gender: 'male' }));
      expect(screen.getAllByRole('radio')).toHaveLength(4);
      await fireEvent.press(screen.getByText(weekly(direction, SUN)));
      expect(screen.getByTestId('time-swap')).toBeTruthy();
      shown(
        said(direction, 'weeklyTimes.change.note', {
          gender: 'male',
          old: weekly(direction, SAT),
          new: weekly(direction, SUN),
        }),
      );
    });
    expect(mockTimes.options).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      replacedSlotId: SAT.slotId,
    });
    await renderIn('rtl', sheet());
    await fireEvent.press(await screen.findByText(weekly('rtl', SAT)));
    await fireEvent.press(await screen.findByText(weekly('rtl', SUN)));
    await act(async () => {
      await fireEvent.press(button('rtl', 'weeklyTimes.change.send')!);
    });
    expect(mockTimes.send).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      replacedSlotId: SAT.slotId,
      proposedSlotId: SUN.slotId,
      idempotencyKey: expect.any(String),
    });
  });
});

describe('the answer to a weekly request (st81, te46)', () => {
  // 002:T238 (st81): «تبدأ من …» from the open request's `startsFrom`.
  it('the student, on the teacher’s: «تبدأ من …» with the answer-by line when the server says when', async () => {
    const STARTS = '2026-12-13T16:30:00.000Z';
    mockTimes.get.mockResolvedValue(timesRead({ ...swapRequest('teacher'), startsFrom: STARTS }));
    const name = translate('ar', 'common.party.titled', { gender: 'male', name: TEACHER });
    const ui = within(() => (
      <TimeRequestCard enrollmentId={ENROLLMENT_ID} zone={CAIRO} name={name} />
    ));
    await inBothDirections(ui, async (_rendered, direction) => {
      await fireEvent.press(await screen.findByText(said(direction, 'weeklyTimes.request.title')));
      await waitFor(() => expect(screen.getByTestId('time-swap')).toBeTruthy());
      shown(
        said(direction, 'weeklyTimes.answer.startsAnswerBy', {
          start: formatWeekdayDate(STARTS, CAIRO, localeOf(direction)),
          date: formatDate(DUE, CAIRO, localeOf(direction)),
        }),
      );
    });
  });

  it('the student, on the teacher’s: the sentence, the strip, «ردّ قبل …», and «قبول التغيير»', async () => {
    mockTimes.get.mockResolvedValue(timesRead(swapRequest('teacher')));
    const name = translate('ar', 'common.party.titled', { gender: 'male', name: TEACHER });
    const ui = within(() => (
      <TimeRequestCard enrollmentId={ENROLLMENT_ID} zone={CAIRO} name={name} />
    ));
    await inBothDirections(ui, async (_rendered, direction) => {
      await fireEvent.press(await screen.findByText(said(direction, 'weeklyTimes.request.title')));
      await waitFor(() => expect(screen.getByTestId('time-swap')).toBeTruthy());
      shown(
        said(direction, 'weeklyTimes.answer.asked', {
          gender: 'male',
          name,
          old: weekly(direction, SAT),
          new: weekly(direction, SUN),
        }),
      );
      shown(
        said(direction, 'weeklyTimes.answer.answerBy', {
          date: formatDate(DUE, CAIRO, localeOf(direction)),
        }),
      );
      expect(button(direction, 'weeklyTimes.answer.refuse')).toBeTruthy();
    });
    await renderIn('rtl', ui());
    await fireEvent.press(await screen.findByText(said('rtl', 'weeklyTimes.request.title')));
    await act(async () => {
      await fireEvent.press(
        await screen.findByRole('button', { name: said('rtl', 'weeklyTimes.answer.accept') }),
      );
    });
    expect(mockTimes.accept).toHaveBeenCalledWith({
      requestId: REQUEST_ID,
      idempotencyKey: expect.any(String),
    });
  });

  it('«حصة» is gone from the requests’ words (DEC-130)', () => {
    const words = JSON.stringify(ar.weeklyTimes.request);
    expect(words).not.toMatch(/حصة|حصص/);
    expect(ar.weeklyTimes.request.title).toBe('طلب تغيير الموعد الأسبوعي');
  });
});
