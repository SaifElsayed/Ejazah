// 006:T044 (B-MW lane f; SRS DEC-124, DEC-125; FR-779, FR-782, FR-784, FR-790; owner-decisions §C 18,
// §C2 16, §C3, §E 32, §G 35): the teacher's time requests on his enrollment screen, in Arabic and
// English. The student's request: the in-app mark «طلب في انتظار ردك», what it asks, accept and
// refuse, each keyed; his own: waiting until when, and withdraw; a proposed time gone, its line and
// accept off; the refusals in their words, the rate limit's line among them. The next-month notice
// «أزال الطالب من مواعيده للشهر القادم، فأصبح عددها 2 بدل 3.» while a time leaves, nothing otherwise.
import type {
  ListedSession,
  TimeRequestGetOutput,
  TimeRequestNextMonthOutput,
  TimeRequestView,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import type { Direction } from '../../../lib/direction';
import {
  formatDate,
  formatTime,
  formatWallClock,
  formatWeekday,
  formatWeekdayDate,
} from '../../../lib/formatters';
import { apiError, fakeApi, type Procedure } from '../../shared/__tests__/api-double';
import { NextMonthNotice } from './components/NextMonthNotice';
import { TeacherTimeRequestCard } from './components/TeacherTimeRequestCard';
import { TeacherTimes } from './components/TeacherTimes';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `answer-key-${String(++mockKey)}` }));

const ZONE = 'Africa/Cairo';
const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const REQUEST_ID = '0193a6f0-0000-7000-8000-0000000000f1';
const time = (id: string, dayOfWeek: number) => ({
  slotId: `0193a6f0-0000-7000-8000-0000000009${id}`,
  dayOfWeek,
  startTimeLocal: '20:00',
});
const sunday = time('01', 0);
const tuesday = time('02', 2);
const thursday = time('03', 4);
const monday = time('11', 1);
const DUE = '2026-12-10T18:00:00.000Z';
const PAST = '2026-01-01T00:00:00.000Z';

let requests: Record<string, { query: Procedure; mutate: Procedure }>;

function request(of: Partial<TimeRequestView> = {}): TimeRequestView {
  return {
    id: REQUEST_ID,
    enrollmentId: ENROLLMENT_ID,
    kind: 'swap',
    sentBy: 'student',
    state: 'open',
    replaced: tuesday,
    proposed: monday,
    answerDueAt: DUE,
    pausedAt: null,
    graceEndsAt: PAST,
    createdAt: PAST,
    closedAt: null,
    proposedActive: true,
    ...of,
  };
}
const got = (open: TimeRequestView | null): TimeRequestGetOutput => ({ open, nextAllowedAt: null });
const section = (of: Partial<TimeRequestNextMonthOutput> = {}): TimeRequestNextMonthOutput => ({
  shown: true,
  sendable: true,
  opensAt: PAST,
  cutoffAt: DUE,
  times: [sunday, tuesday],
  cap: 7,
  cut: [],
  leaving: [thursday.slotId],
  current: null,
  next: null,
  ...of,
});

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
const labelOf = (direction: Direction, of: { dayOfWeek: number; startTimeLocal: string }) =>
  said(direction, 'common.format.dateTime', {
    date: formatWeekday(of.dayOfWeek, localeOf(direction)),
    time: formatWallClock(of.startTimeLocal, localeOf(direction)),
  });
/** 002:T238 (te46): the student's request opens its answer sheet from its row. */
const openAnswer = async (direction: Direction) => {
  await fireEvent.press(await screen.findByText(said(direction, 'weeklyTimes.request.title')));
};
const button = (direction: Direction, key: MessageKey) =>
  screen.queryByRole('button', { name: said(direction, key) });

let queries: QueryClient;
const card = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <TeacherTimeRequestCard enrollmentId={ENROLLMENT_ID} zone={ZONE} name="يوسف أحمد" />
  </QueryClientProvider>
);
const notice = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <NextMonthNotice enrollmentId={ENROLLMENT_ID} />
  </QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockKey = 0;
  const procedure = () =>
    ({
      query: jest.fn(async () => undefined),
      mutate: jest.fn(async () => undefined),
    }) as unknown as {
      query: Procedure;
      mutate: Procedure;
    };
  requests = {
    get: procedure(),
    nextMonth: procedure(),
    accept: procedure(),
    refuse: procedure(),
    withdraw: procedure(),
  };
  Object.assign(mockApi.api.programme, { timeRequests: requests });
  requests['get']!.query.mockResolvedValue(got(null));
  requests['nextMonth']!.query.mockResolvedValue(section({ shown: false }));
  for (const write of ['accept', 'refuse', 'withdraw']) {
    requests[write]!.mutate.mockResolvedValue({ request: request() });
  }
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('the student’s request (006:T044; §C 18, §E 32)', () => {
  it('the in-app mark, what it asks, accept and refuse; no withdraw', async () => {
    requests['get']!.query.mockResolvedValue(got(request()));
    await inBothDirections(card, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'weeklyTimes.request.awaitingYou')),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'weeklyTimes.request.swap', {
            old: labelOf(direction, tuesday),
            new: labelOf(direction, monday),
          }),
        ),
      ).toBeTruthy();
      await openAnswer(direction);
      expect(button(direction, 'weeklyTimes.answer.accept')).toBeTruthy();
      expect(button(direction, 'weeklyTimes.answer.refuse')).toBeTruthy();
      expect(button(direction, 'weeklyTimes.request.withdraw')).toBeNull();
    });
  });

  // 002:T238 (te46): «طلب تغيير الموعد الأسبوعي» as a sheet: the sentence naming the student, the
  // old ← new strip, «ردّ قبل …», and stacked «قبول التغيير» / «رفض، يبقى الموعد كما هو».
  it('opens its answer sheet: the sentence, the strip, «تبدأ من …» with the answer-by line and the two answers', async () => {
    const STARTS = '2026-12-14T16:00:00.000Z';
    requests['get']!.query.mockResolvedValue(got(request({ startsFrom: STARTS })));
    const week = (direction: Direction, of: { dayOfWeek: number; startTimeLocal: string }) =>
      said(direction, 'common.format.weekdayTime', {
        weekday: formatWeekday(of.dayOfWeek, localeOf(direction)),
        time: formatWallClock(of.startTimeLocal, localeOf(direction)),
      });
    await inBothDirections(card, async (_rendered, direction) => {
      await openAnswer(direction);
      expect(await screen.findByTestId('time-swap')).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'weeklyTimes.answer.asked', {
            gender: 'male',
            name: 'يوسف أحمد',
            old: week(direction, tuesday),
            new: week(direction, monday),
          }),
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'weeklyTimes.answer.startsAnswerBy', {
            start: formatWeekdayDate(STARTS, ZONE, localeOf(direction)),
            date: formatDate(DUE, ZONE, localeOf(direction)),
          }),
        ),
      ).toBeTruthy();
      expect(button(direction, 'weeklyTimes.answer.accept')).toBeTruthy();
      expect(button(direction, 'weeklyTimes.answer.refuse')).toBeTruthy();
    });
  });

  it.each(['accept', 'refuse'] as const)('%s sends the request keyed', async (action) => {
    requests['get']!.query.mockResolvedValue(got(request()));
    await renderIn('rtl', card());
    await openAnswer('rtl');
    await fireEvent.press(
      await screen.findByRole('button', { name: ar(`weeklyTimes.answer.${action}`) }),
    );
    await waitFor(() =>
      expect(requests[action]!.mutate).toHaveBeenCalledWith({
        requestId: REQUEST_ID,
        idempotencyKey: 'answer-key-1',
      }),
    );
  });

  it.each([
    ['RATE_LIMITED', [], 'weeklyTimes.request.rateLimited'],
    ['CONFLICT', [{ path: 'cause', code: 'time_request_expired' }], 'weeklyTimes.request.expired'],
    ['CONFLICT', [{ path: 'cause', code: 'time_request_not_open' }], 'weeklyTimes.request.notOpen'],
    ['SLOT_TAKEN', [], 'weeklyTimes.request.unavailable'],
  ] as const)('a refusal %s %j says its words', async (code, details, key) => {
    requests['get']!.query.mockResolvedValue(got(request()));
    requests['accept']!.mutate.mockRejectedValueOnce(apiError(code, details));
    await renderIn('rtl', card());
    await openAnswer('rtl');
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('weeklyTimes.answer.accept') }),
    );
    expect(await screen.findByText(ar(key))).toBeTruthy();
  });

  it('a proposed time no longer active: its line, accept off', async () => {
    requests['get']!.query.mockResolvedValue(got(request({ proposedActive: false })));
    await renderIn('rtl', card());
    await openAnswer('rtl');
    expect(await screen.findByText(ar('weeklyTimes.request.unavailable'))).toBeTruthy();
    expect(button('rtl', 'weeklyTimes.answer.accept')?.props.accessibilityState).toMatchObject({
      disabled: true,
    });
  });
});

describe('his own request (006:T044)', () => {
  it('waiting until when and withdraw; no mark, no answer', async () => {
    requests['get']!.query.mockResolvedValue(got(request({ sentBy: 'teacher' })));
    await inBothDirections(card, async (_rendered, direction) => {
      const until = said(direction, 'common.format.dateTime', {
        date: formatDate(DUE, ZONE, localeOf(direction)),
        time: formatTime(DUE, ZONE, localeOf(direction)),
      });
      expect(
        await screen.findByText(
          said(direction, 'weeklyTimes.request.waitingUntil', { when: until }),
        ),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'weeklyTimes.request.awaitingYou'))).toBeNull();
      expect(button(direction, 'weeklyTimes.request.withdraw')).toBeTruthy();
      expect(button(direction, 'weeklyTimes.request.accept')).toBeNull();
    });
  });

  it('nothing while no request is open', async () => {
    await renderIn('rtl', card());
    await waitFor(() => expect(requests['get']!.query).toHaveBeenCalled());
    expect(screen.queryByText(ar('weeklyTimes.request.title'))).toBeNull();
  });
});

describe('the next-month notice (006:T044; FR-779, §C2 16)', () => {
  it('«أزال الطالب من مواعيده للشهر القادم، فأصبح عددها 2 بدل 3.» while a time leaves', async () => {
    requests['nextMonth']!.query.mockResolvedValue(section());
    await inBothDirections(notice, async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'weeklyTimes.nextMonth.teacherReduced', { from: 3, to: 2 }),
        ),
      ).toBeTruthy();
    });
  });

  // Lane e2's `nextMonth` (time-requests.service.ts #nextTimes): `times` are the carried times (the
  // current ones with the accepted next-month requests applied) less `leaving`, and `leaving` only
  // current times. So `times` + `leaving` is the month the student reduced from, an accepted add in it.
  it('an accepted next-month add counts in the month he reduced from: 3 to 2', async () => {
    // Current: sunday and thursday; monday added for the next month; thursday leaving.
    requests['nextMonth']!.query.mockResolvedValue(
      section({ times: [sunday, monday], leaving: [thursday.slotId] }),
    );
    await renderIn('rtl', notice());
    expect(
      await screen.findByText(ar('weeklyTimes.nextMonth.teacherReduced', { from: 3, to: 2 })),
    ).toBeTruthy();
  });

  it('a cap lowered after the reduction: «to» is the times the renewal keeps, not those it cuts', async () => {
    requests['nextMonth']!.query.mockResolvedValue(
      section({
        times: [sunday, tuesday, monday],
        cap: 2,
        cut: [monday.slotId],
        leaving: [thursday.slotId],
      }),
    );
    await renderIn('rtl', notice());
    expect(
      await screen.findByText(ar('weeklyTimes.nextMonth.teacherReduced', { from: 4, to: 2 })),
    ).toBeTruthy();
  });

  it.each<[string, Parameters<typeof section>[0]]>([
    ['no time leaving', { leaving: [] }],
    ['the section not shown', { shown: false }],
  ])('nothing with %s', async (_case, of) => {
    requests['nextMonth']!.query.mockResolvedValue(section(of));
    await renderIn('rtl', notice());
    await waitFor(() => expect(requests['nextMonth']!.query).toHaveBeenCalled());
    expect(
      screen.queryByText(ar('weeklyTimes.nextMonth.teacherReduced', { from: 3, to: 2 })),
    ).toBeNull();
    expect(
      screen.queryByText(ar('weeklyTimes.nextMonth.teacherReduced', { from: 2, to: 2 })),
    ).toBeNull();
  });
});

// 006:T044 round 4 (lane h's reads; owner-decisions §H 63; Q-f1, Q-f5): the student's current times
// under «مواعيد الطالب» (`programme.timeRequests.get` `times`, a replaced one still held left out),
// and the teacher's swap of one (`programme.timeRequests.send`): the time replaced first, then the
// options for it, sent keyed; hidden while a request is open or the swap switch is off.
describe('the student’s times and the teacher’s swap (006:T044; Q-f1, Q-f5)', () => {
  const friday = time('12', 5);
  const timesPart = (): ReactElement => (
    <QueryClientProvider client={queries}>
      <TeacherTimes enrollmentId={ENROLLMENT_ID} zone={ZONE} sessions={[]} />
    </QueryClientProvider>
  );
  const current = (of: ReturnType<typeof time>, position: number) => ({
    ...of,
    position,
    heldUntil: null,
  });
  const withTimes = (open: TimeRequestView | null = null) =>
    requests['get']!.query.mockResolvedValue({
      ...got(open),
      times: [
        current(sunday, 1),
        current(thursday, 2),
        { ...tuesday, position: 3, heldUntil: DUE },
      ],
    });
  beforeEach(() => {
    requests['options'] = {
      query: jest.fn(async () => ({
        times: [
          { ...sunday, own: true },
          { ...friday, own: false },
        ],
      })),
      mutate: jest.fn(async () => undefined),
    } as unknown as { query: Procedure; mutate: Procedure };
    requests['send'] = {
      query: jest.fn(async () => undefined),
      mutate: jest.fn(async () => ({ request: request({ sentBy: 'teacher' }) })),
    } as unknown as { query: Procedure; mutate: Procedure };
  });

  it('the current times under «مواعيد الطالب», not the replaced one still held', async () => {
    withTimes();
    await inBothDirections(timesPart, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'weeklyTimes.offer.times'))).toBeTruthy();
      expect(screen.getByText(labelOf(direction, sunday))).toBeTruthy();
      expect(screen.getByText(labelOf(direction, thursday))).toBeTruthy();
      expect(screen.queryByText(labelOf(direction, tuesday))).toBeNull();
    });
  });

  it('the swap: the time replaced, then its options, the student’s own not choosable, sent keyed', async () => {
    withTimes();
    await renderIn('rtl', timesPart());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('weeklyTimes.nextMonth.swap') }),
    );
    expect(screen.getByText(ar('weeklyTimes.nextMonth.chooseReplaced'))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: labelOf('rtl', thursday) }));
    await waitFor(() =>
      expect(requests['options']!.query).toHaveBeenCalledWith({
        enrollmentId: ENROLLMENT_ID,
        replacedSlotId: thursday.slotId,
      }),
    );
    const own = (await screen.findAllByRole('button', { name: labelOf('rtl', sunday) })).at(-1);
    expect(own?.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByRole('button', { name: labelOf('rtl', friday) }));
    await waitFor(() =>
      expect(requests['send']!.mutate).toHaveBeenCalledWith({
        enrollmentId: ENROLLMENT_ID,
        replacedSlotId: thursday.slotId,
        proposedSlotId: friday.slotId,
        idempotencyKey: 'answer-key-1',
      }),
    );
  });

  it('no swap with the swap switch off, or while a request is open', async () => {
    withTimes();
    const base = mockApi.value.client.publicConfig.getMockImplementation();
    mockApi.value.client.publicConfig.mockImplementation(async () => ({
      ...(await base!()),
      weeklyTimes: { multiple: true, add: true, swap: false, remove: true },
    }));
    await renderIn('rtl', timesPart());
    expect(await screen.findByText(labelOf('rtl', sunday))).toBeTruthy();
    await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
    await waitFor(() => expect(button('rtl', 'weeklyTimes.nextMonth.swap')).toBeNull());
    await cleanup();
    queries.clear();
    mockApi.value.client.publicConfig.mockImplementation(base!);
    withTimes(request());
    await renderIn('rtl', timesPart());
    expect(await screen.findByText(labelOf('rtl', sunday))).toBeTruthy();
    expect(button('rtl', 'weeklyTimes.nextMonth.swap')).toBeNull();
  });
});

// 006:T044 round 5 (§H 66): the teacher sees the swap's first session at the new time too, in his
// zone, while it is to come; nothing when `appliesFrom` is null.
describe('the swap’s first session at the new time, for the teacher (006:T044; §H 66)', () => {
  const FAR = '2099-01-01T00:00:00.000Z';
  const timesPart = (): ReactElement => (
    <QueryClientProvider client={queries}>
      <TeacherTimes enrollmentId={ENROLLMENT_ID} zone={ZONE} sessions={[]} />
    </QueryClientProvider>
  );
  const withSwap = (appliesFrom: string | null) =>
    requests['get']!.query.mockResolvedValue({
      ...got(null),
      times: [{ ...sunday, position: 1, heldUntil: null }],
      lastSwap: { requestId: REQUEST_ID, from: tuesday, to: sunday, acceptedAt: PAST, appliesFrom },
    });
  const firstLine = (direction: Direction) =>
    said(direction, 'weeklyTimes.request.firstOnNew', {
      date: said(direction, 'common.format.dateTime', {
        date: formatDate(FAR, ZONE, localeOf(direction)),
        time: formatTime(FAR, ZONE, localeOf(direction)),
      }),
    });

  it('shows it while it is to come, nothing when null', async () => {
    withSwap(FAR);
    await inBothDirections(timesPart, async (_rendered, direction) => {
      expect(await screen.findByText(firstLine(direction))).toBeTruthy();
    });
    await cleanup();
    queries.clear();
    withSwap(null);
    await renderIn('rtl', timesPart());
    expect(await screen.findByText(ar('weeklyTimes.offer.times'))).toBeTruthy();
    expect(screen.queryByText(firstLine('rtl'))).toBeNull();
  });
});

// §H 68 (string 3): a session still on a replaced time after an accepted swap says so.
describe('a session still on the replaced time, for the teacher (006:T044; §H 68)', () => {
  // Tuesday 15 and Sunday 13 December 2026, 20:00 in Cairo.
  const onOld: ListedSession = {
    sessionId: '0193a6f0-0000-7000-8000-000000000701',
    sequenceNumber: 3,
    localDate: '2026-12-15',
    startTimeLocal: '20:00',
    timezone: ZONE,
    startsAt: '2026-12-15T18:00:00.000Z',
    endsAt: '2026-12-15T18:30:00.000Z',
    status: 'scheduled',
    pendingCancellation: false,
    disputed: false,
  };
  const onNew: ListedSession = {
    ...onOld,
    sessionId: '0193a6f0-0000-7000-8000-000000000702',
    sequenceNumber: 2,
    localDate: '2026-12-13',
    startsAt: '2026-12-13T18:00:00.000Z',
    endsAt: '2026-12-13T18:30:00.000Z',
  };
  const whenOf = (direction: Direction, session: ListedSession) =>
    said(direction, 'common.format.dateTime', {
      date: formatDate(session.startsAt, ZONE, localeOf(direction)),
      time: formatTime(session.startsAt, ZONE, localeOf(direction)),
    });
  const timesPart = (): ReactElement => (
    <QueryClientProvider client={queries}>
      <TeacherTimes enrollmentId={ENROLLMENT_ID} zone={ZONE} sessions={[onNew, onOld]} />
    </QueryClientProvider>
  );

  it('marks the session on the replaced time still held, and not the one on the new time', async () => {
    requests['get']!.query.mockResolvedValue({
      ...got(null),
      times: [
        { ...sunday, position: 1, heldUntil: null },
        { ...tuesday, position: 2, heldUntil: DUE },
      ],
    });
    await inBothDirections(timesPart, async (_rendered, direction) => {
      const mark = said(direction, 'weeklyTimes.request.oldTimeSession');
      expect(await screen.findByText(mark)).toBeTruthy();
      expect(screen.getAllByText(mark)).toHaveLength(1);
      expect(screen.getByText(whenOf(direction, onOld))).toBeTruthy();
      expect(screen.queryByText(whenOf(direction, onNew))).toBeNull();
    });
  });

  it('marks nothing while no replaced time is held', async () => {
    requests['get']!.query.mockResolvedValue({
      ...got(null),
      times: [
        { ...sunday, position: 1, heldUntil: null },
        { ...tuesday, position: 2, heldUntil: null },
      ],
    });
    await renderIn('rtl', timesPart());
    expect(await screen.findByText(ar('weeklyTimes.offer.times'))).toBeTruthy();
    expect(screen.queryByText(ar('weeklyTimes.request.oldTimeSession'))).toBeNull();
  });
});

// §H 68 (strings 6 and 7): the teacher's note for each next-month change the student undid.
describe('an undone next-month change, for the teacher (006:T044; §H 68)', () => {
  const undone = (kind: 'next_add' | 'next_swap') => ({
    requestId: REQUEST_ID,
    kind,
    replaced: kind === 'next_add' ? null : thursday,
    proposed: monday,
    undoneAt: PAST,
    cause: 'removed_by_student' as const,
  });

  it('the add and the swap, each in its words, with no time leaving', async () => {
    requests['nextMonth']!.query.mockResolvedValue(
      section({ leaving: [], undone: [undone('next_add'), undone('next_swap')] }),
    );
    await inBothDirections(notice, async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'weeklyTimes.nextMonth.teacherUndoneAdd', {
            new: labelOf(direction, monday),
          }),
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'weeklyTimes.nextMonth.teacherUndoneSwap', {
            new: labelOf(direction, monday),
            old: labelOf(direction, thursday),
          }),
        ),
      ).toBeTruthy();
    });
  });

  it('nothing with none undone and none leaving', async () => {
    requests['nextMonth']!.query.mockResolvedValue(section({ leaving: [], undone: [] }));
    await renderIn('rtl', notice());
    await waitFor(() => expect(requests['nextMonth']!.query).toHaveBeenCalled());
    expect(screen.queryByText(/من الشهر القادم/)).toBeNull();
  });
});

// §H 67 (R3): the student's return reads «الرجوع إلى [القديم] بدل [الجديد] في الشهر القادم» on the
// teacher's card too, his accept and refuse as on any request; a swap the return undid is no removal
// of the student's, so the notice says nothing of it.
describe('the student’s return, for the teacher (006:T044; §H 67)', () => {
  const friday = time('12', 5);

  it('R3 with accept and refuse', async () => {
    requests['get']!.query.mockResolvedValue(
      got(request({ kind: 'next_return', replaced: null, proposed: thursday, freed: friday })),
    );
    await inBothDirections(card, async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'weeklyTimes.nextMonth.returnLine', {
            old: labelOf(direction, thursday),
            new: labelOf(direction, friday),
          }),
        ),
      ).toBeTruthy();
      await openAnswer(direction);
      expect(button(direction, 'weeklyTimes.answer.accept')).toBeTruthy();
      expect(button(direction, 'weeklyTimes.answer.refuse')).toBeTruthy();
    });
  });

  it('no note for a swap the return undid', async () => {
    requests['nextMonth']!.query.mockResolvedValue(
      section({
        undone: [
          {
            requestId: REQUEST_ID,
            kind: 'next_swap',
            replaced: thursday,
            proposed: friday,
            undoneAt: PAST,
            cause: 'returned_by_request',
          },
        ],
      }),
    );
    await renderIn('rtl', notice());
    // The removal's notice shows, so the section is read; the undone swap adds nothing to it.
    expect(
      await screen.findByText(ar('weeklyTimes.nextMonth.teacherReduced', { from: 3, to: 2 })),
    ).toBeTruthy();
    expect(screen.queryByText(/من الشهر القادم/)).toBeNull();
  });
});

// PR #167 r1 Minor 1 (§H 77): the teacher's swap of a time an accepted next-month swap already
// replaces is refused `open_matter`, said in its words.
describe('a swap of a time swapped next month, for the teacher (PR #167 r1 Minor 1; §H 77)', () => {
  const friday = time('12', 5);

  it('says the refusal in its words', async () => {
    requests['get']!.query.mockResolvedValue({
      ...got(null),
      times: [
        { ...sunday, position: 1, heldUntil: null },
        { ...thursday, position: 2, heldUntil: null },
      ],
    });
    requests['options'] = {
      query: jest.fn(async () => ({ times: [{ ...friday, own: false }] })),
      mutate: jest.fn(async () => undefined),
    } as unknown as { query: Procedure; mutate: Procedure };
    requests['send'] = {
      query: jest.fn(async () => undefined),
      mutate: jest.fn(async () => {
        throw apiError('CONFLICT', [{ path: 'cause', code: 'open_matter' }]);
      }),
    } as unknown as { query: Procedure; mutate: Procedure };
    await renderIn(
      'rtl',
      <QueryClientProvider client={queries}>
        <TeacherTimes enrollmentId={ENROLLMENT_ID} zone={ZONE} sessions={[]} />
      </QueryClientProvider>,
    );
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('weeklyTimes.nextMonth.swap') }),
    );
    await fireEvent.press(screen.getByRole('button', { name: labelOf('rtl', thursday) }));
    await fireEvent.press(await screen.findByRole('button', { name: labelOf('rtl', friday) }));
    expect(await screen.findByText(ar('weeklyTimes.request.nextSwapAccepted'))).toBeTruthy();
  });
});
