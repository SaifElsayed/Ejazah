// T041 of specs/004-sessions (FR-456, FR-458, FR-494, FR-495; US3 acceptance 1 to 3), as 004:T090
// makes it the move request (SRS DEC-132; FR-456 to FR-459, FR-495 as amended, FR-515): the session's
// panel, the same for both roles but for who names a time, in Arabic and English. The student's sheet
// «طلب نقل حلقة واحدة» lists `sessions.cancellation.moveOptions`' free times, shows «القديم» and
// «الجديد» once one is picked, and sends it keyed (one key per opening and per pick, kept for the
// retry); the teacher's sends no time. The sheet's line carries the notice and the weekly count the
// server answers. With no free time the action is disabled with «لا توجد مواعيد تعويض متاحة الآن»; the
// switch off hides it (a request already sent still shows). A pending request: the requester's own
// words naming the other party by the viewer's own gender (Q2 (أ)); the counterparty's «طلب نقل حلقة
// من {name}» with the old and new times, «ردّ قبل …», and «قبول ونقل الحلقة» (the student picks the
// time when accepting the teacher's request). A pending request shown expired by the phone's clock
// (T065); an answered one's words; the refusals in plain words (the causes `no_makeup_time`,
// `weekly_limit`, `feature_off`, `SLOT_NOT_OFFERED`), a `RATE_LIMITED` one as «طلبات كثيرة…».
import type {
  MakeupOption,
  MeOutput,
  PublicConfig,
  SessionsCancellationMoveOptionsOutput,
  SessionsGetOutput,
} from '@ijazah/contracts';
import { MOVE_REQUEST_NO_REASON_TEXT } from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatTime, formatWeekdayDate } from '../../../lib/formatters';
import { apiError } from '../__tests__/api-double';
import { CAIRO, DUBAI, SESSION_ID, session } from '../room/__tests__/room-api';
import { sessionQueryKey } from '../room/api';
import { CancellationPanel } from './index';

const REQUEST_ID = '0193a6f0-0000-7000-8000-0000000000a1';
/** A day before the session's start (Wed 2026-11-11 16:00 UTC). */
const NOW = '2026-11-10T15:00:00.000Z';
const STARTS = '2026-11-11T16:00:00.000Z';
/** The lapse: 12 hours before the earlier of the two times. */
const LAPSE = '2026-11-11T04:00:00.000Z';

type Cancellation = NonNullable<SessionsGetOutput['cancellation']>;
type Viewer = 'student' | 'teacher';

const option = (of: Partial<MakeupOption> & Pick<MakeupOption, 'startsAt'>): MakeupOption => ({
  makeupTimeId: '0193a6f0-0000-7000-8000-0000000007b1',
  localDate: of.startsAt.slice(0, 10),
  startTimeLocal: '20:00',
  timezone: CAIRO,
  durationMinutes: 45,
  state: 'free',
  ...of,
});

/** Two free occurrences of the teacher's make-up times and a taken one, in the order answered. */
const FREE = option({ startsAt: '2026-11-12T18:00:00.000Z' });
const TAKEN = option({
  makeupTimeId: '0193a6f0-0000-7000-8000-0000000007b2',
  startTimeLocal: '16:00',
  startsAt: '2026-11-14T14:00:00.000Z',
  state: 'taken',
});
const LATER = option({ startsAt: '2026-11-19T18:00:00.000Z' });

const moveOptions = (
  of: Partial<SessionsCancellationMoveOptionsOutput> = {},
): SessionsCancellationMoveOptionsOutput => ({
  available: true,
  options: [FREE, TAKEN, LATER],
  noticeHours: 12,
  perWeek: 1,
  ...of,
});

function pending(of: Partial<Cancellation> = {}): Cancellation {
  return {
    requestId: REQUEST_ID,
    requestedByMe: false,
    reason: MOVE_REQUEST_NO_REASON_TEXT,
    status: 'pending',
    expiresAt: LAPSE,
    ...of,
  };
}

/** The new time the student's request names. */
const REQUESTED: NonNullable<Cancellation['requested']> = {
  localDate: '2026-11-12',
  startTimeLocal: '20:00',
  timezone: CAIRO,
  startsAt: FREE.startsAt,
};

const mockGet = jest.fn<(input: unknown) => Promise<SessionsGetOutput>>();
const mockRequest = jest.fn<(input: unknown) => Promise<unknown>>();
const mockAnswer = jest.fn<(input: unknown) => Promise<unknown>>();
const mockMoveOptions =
  jest.fn<(input: unknown) => Promise<SessionsCancellationMoveOptionsOutput>>();
const mockPublicConfig = jest.fn<() => Promise<PublicConfig>>();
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
      },
    },
  }),
}));

let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `cancel-key-${String(++mockKey)}` }));

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
/** The Arabic words of `key`, without the direction marks `translate` writes (T109). */
const arabic = (key: MessageKey, values?: MessageValues) => unmarked(translate('ar', key, values));
const lineIn = (direction: Direction, instant: string, zone: string) =>
  said(direction, 'session.pre.timeIn', {
    date: formatWeekdayDate(instant, zone, localeOf(direction)),
    time: formatTime(instant, zone, localeOf(direction)),
    city: cityOf(zone, localeOf(direction)) ?? zone,
  });
const button = (direction: Direction, key: MessageKey) =>
  screen.getByRole('button', { name: said(direction, key) });
const absentButton = (direction: Direction, key: MessageKey) =>
  screen.queryByRole('button', { name: said(direction, key) });
const isDisabled = (node: { props: { accessibilityState?: { disabled?: boolean } } }) =>
  node.props.accessibilityState?.disabled === true;

const meOf = (gender: 'male' | 'female'): MeOutput =>
  ({ userId: '0193a6f0-0000-7000-8000-000000000002', timezone: DUBAI, gender }) as MeOutput;

let queries: QueryClient;
const ui =
  (viewer: Viewer): (() => ReactElement) =>
  () => (
    <QueryClientProvider client={queries}>
      <CancellationPanel sessionId={SESSION_ID} viewer={viewer} />
    </QueryClientProvider>
  );

/** The panel over `read`, as `sessions.get` answers it. */
function answering(read: SessionsGetOutput): void {
  mockGet.mockResolvedValue(read);
  queries.setQueryData(sessionQueryKey(SESSION_ID), read);
}

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(NOW) });
  mockGet.mockReset();
  mockRequest.mockReset();
  mockAnswer.mockReset();
  mockMoveOptions.mockReset();
  mockMoveOptions.mockResolvedValue(moveOptions());
  mockPublicConfig.mockReset();
  mockPublicConfig.mockResolvedValue({} as PublicConfig);
  mockKey = 0;
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, meOf('male'));
});

afterEach(async () => {
  await cleanup();
  queries.clear();
  jest.useRealTimers();
});

async function openSheet(direction: Direction): Promise<void> {
  await waitFor(() =>
    expect(isDisabled(button(direction, 'session.cancellation.request'))).toBe(false),
  );
  await fireEvent.press(button(direction, 'session.cancellation.request'));
}

async function pick(direction: Direction, picked: MakeupOption): Promise<void> {
  await fireEvent.press(
    (await screen.findAllByText(lineIn(direction, picked.startsAt, CAIRO)))[0]!,
  );
}

async function send(direction: Direction): Promise<void> {
  await act(async () => {
    await fireEvent.press(button(direction, 'session.cancellation.form.send'));
  });
}

describe('CancellationPanel: the student’s move request (T090, FR-456, FR-515)', () => {
  it('opens «طلب نقل حلقة واحدة» with the free times, the line’s numbers, and the old and new times once one is picked', async () => {
    answering(session());
    await inBothDirections(ui('student'), async (_rendered, direction) => {
      await openSheet(direction);
      expect(
        screen.getByText(
          said(direction, 'session.cancellation.sheet.ifTeacherAgrees', { gender: 'male' }),
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'session.cancellation.sheet.rules', { hours: 12, perWeek: 1 }),
        ),
      ).toBeTruthy();
      expect(screen.getAllByRole('radio')).toHaveLength(3);
      expect(isDisabled(screen.getAllByRole('radio')[1]!)).toBe(true);
      expect(screen.queryByText(said(direction, 'session.cancellation.new'))).toBeNull();
      expect(isDisabled(button(direction, 'session.cancellation.form.send'))).toBe(true);
      await pick(direction, FREE);
      expect(screen.getByText(said(direction, 'session.cancellation.old'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'session.cancellation.new'))).toBeTruthy();
      expect(screen.getAllByText(lineIn(direction, STARTS, CAIRO)).length).toBeGreaterThan(0);
      expect(screen.getAllByText(lineIn(direction, FREE.startsAt, CAIRO)).length).toBe(2);
      expect(isDisabled(button(direction, 'session.cancellation.form.send'))).toBe(false);
    });
    expect(mockMoveOptions).toHaveBeenCalledWith({ sessionId: SESSION_ID });
  });

  it('writes the line with the numbers the server answers, naming «المعلمة» for a student of hers', async () => {
    queries.setQueryData(ME_QUERY_KEY, meOf('female'));
    mockMoveOptions.mockResolvedValue(moveOptions({ noticeHours: 24, perWeek: 2 }));
    answering(session());
    await inBothDirections(ui('student'), async (_rendered, direction) => {
      await openSheet(direction);
      expect(
        screen.getByText(
          said(direction, 'session.cancellation.sheet.ifTeacherAgrees', { gender: 'female' }),
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'session.cancellation.sheet.rules', { hours: 24, perWeek: 2 }),
        ),
      ).toBeTruthy();
    });
    expect(arabic('session.cancellation.sheet.ifTeacherAgrees', { gender: 'female' })).toContain(
      'المعلمة',
    );
    expect(arabic('session.cancellation.sheet.ifTeacherAgrees', { gender: 'male' })).toContain(
      'الشيخ',
    );
    expect(arabic('session.cancellation.sheet.rules', { hours: 12, perWeek: 1 })).toContain(
      'طلب واحد',
    );
  });

  it('sends the picked time keyed, and closes once it went through', async () => {
    answering(session());
    mockRequest.mockResolvedValue({ requestId: REQUEST_ID, status: 'pending', expiresAt: LAPSE });
    await inBothDirections(ui('student'), async (_rendered, direction) => {
      await openSheet(direction);
      await pick(direction, FREE);
      await send(direction);
      await waitFor(() =>
        expect(screen.queryByText(said(direction, 'session.cancellation.new'))).toBeNull(),
      );
    });
    expect(mockRequest.mock.calls.map(([input]) => input)).toEqual([
      {
        sessionId: SESSION_ID,
        makeupTimeId: FREE.makeupTimeId,
        localDate: FREE.localDate,
        idempotencyKey: 'cancel-key-2',
      },
      {
        sessionId: SESSION_ID,
        makeupTimeId: FREE.makeupTimeId,
        localDate: FREE.localDate,
        idempotencyKey: 'cancel-key-4',
      },
    ]);
  });

  it('keeps the key for the retry of one pick, and takes a new one for another pick', async () => {
    answering(session());
    mockRequest.mockRejectedValueOnce(new TypeError('Network request failed'));
    mockRequest.mockRejectedValueOnce(new TypeError('Network request failed'));
    mockRequest.mockResolvedValue({ requestId: REQUEST_ID, status: 'pending', expiresAt: LAPSE });
    await renderIn('rtl', ui('student')());
    await openSheet('rtl');
    await pick('rtl', FREE);
    await send('rtl');
    await send('rtl');
    await pick('rtl', LATER);
    await send('rtl');
    expect(
      mockRequest.mock.calls.map(([input]) => [
        (input as { localDate: string }).localDate,
        (input as { idempotencyKey: string }).idempotencyKey,
      ]),
    ).toEqual([
      [FREE.localDate, 'cancel-key-2'],
      [FREE.localDate, 'cancel-key-2'],
      [LATER.localDate, 'cancel-key-3'],
    ]);
  });

  it('a taken time cannot be picked: the send stays disabled and nothing is sent', async () => {
    answering(session());
    await renderIn('rtl', ui('student')());
    await openSheet('rtl');
    await pick('rtl', TAKEN);
    expect(screen.queryByText(said('rtl', 'session.cancellation.new'))).toBeNull();
    await fireEvent.press(button('rtl', 'session.cancellation.form.send'));
    expect(mockRequest).not.toHaveBeenCalled();
  });
});

describe('CancellationPanel: the teacher’s move request (T090)', () => {
  it('sends no time: no list, the line naming the student, and the request keyed by its opening', async () => {
    answering(session());
    mockMoveOptions.mockResolvedValue(moveOptions({ options: [] }));
    mockRequest.mockResolvedValue({ requestId: REQUEST_ID, status: 'pending', expiresAt: LAPSE });
    await inBothDirections(ui('teacher'), async (_rendered, direction) => {
      await openSheet(direction);
      expect(screen.queryAllByRole('radio')).toHaveLength(0);
      expect(
        screen.getByText(
          said(direction, 'session.cancellation.sheet.ifStudentAgrees', { gender: 'male' }),
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'session.cancellation.sheet.rules', { hours: 12, perWeek: 1 }),
        ),
      ).toBeTruthy();
      await send(direction);
    });
    expect(mockRequest.mock.calls.map(([input]) => input)).toEqual([
      { sessionId: SESSION_ID, idempotencyKey: 'cancel-key-1' },
      { sessionId: SESSION_ID, idempotencyKey: 'cancel-key-2' },
    ]);
    expect(arabic('session.cancellation.sheet.ifStudentAgrees', { gender: 'female' })).toContain(
      'الطالبة',
    );
  });
});

describe('CancellationPanel: when the move request is not offered (T090)', () => {
  it('disables the action with «لا توجد مواعيد تعويض متاحة الآن» when no free time is left, on both phones', async () => {
    mockMoveOptions.mockResolvedValue(moveOptions({ available: false, options: [] }));
    answering(session());
    for (const viewer of ['student', 'teacher'] as const) {
      await inBothDirections(ui(viewer), async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'session.cancellation.unavailable')),
        ).toBeTruthy();
        expect(isDisabled(button(direction, 'session.cancellation.request'))).toBe(true);
        await fireEvent.press(button(direction, 'session.cancellation.request'));
        expect(screen.queryByText(said(direction, 'session.cancellation.form.send'))).toBeNull();
      });
    }
    expect(mockRequest).not.toHaveBeenCalled();
  });

  // 004:T114 (SRS DEC-197): the button off for a screen reader too, its line saying why.
  it.each([
    ['too_late', undefined],
    ['weekly_limit', '2026-11-20T07:00:00.000Z'],
    ['feature_off', undefined],
  ] as const)('says why it is off: %s, on both phones', async (unavailable, nextRequestAt) => {
    mockMoveOptions.mockResolvedValue(
      moveOptions({
        available: false,
        options: [],
        unavailable,
        ...(nextRequestAt === undefined ? {} : { nextRequestAt }),
      }),
    );
    answering(session());
    for (const viewer of ['student', 'teacher'] as const) {
      await inBothDirections(ui(viewer), async (_rendered, direction) => {
        const lines = {
          too_late: () => said(direction, 'session.cancellation.tooLate'),
          feature_off: () => said(direction, 'session.cancellation.refused.off'),
          weekly_limit: () =>
            said(direction, 'session.cancellation.weeklyLimit', {
              when: said(direction, 'common.format.dateTime', {
                date: formatWeekdayDate(nextRequestAt ?? '', DUBAI, localeOf(direction)),
                time: formatTime(nextRequestAt ?? '', DUBAI, localeOf(direction)),
              }),
            }),
        };
        expect(await screen.findByText(lines[unavailable]())).toBeTruthy();
        expect(isDisabled(button(direction, 'session.cancellation.request'))).toBe(true);
        expect(screen.queryByText(said(direction, 'session.cancellation.unavailable'))).toBeNull();
      });
    }
  });

  it('hides the action while the switch is off, yet still shows a request already sent', async () => {
    mockPublicConfig.mockResolvedValue({ moveRequest: false } as PublicConfig);
    answering(session());
    await inBothDirections(ui('student'), async (_rendered, direction) => {
      await waitFor(() => expect(mockPublicConfig).toHaveBeenCalled());
      await waitFor(() =>
        expect(absentButton(direction, 'session.cancellation.request')).toBeNull(),
      );
    });
    answering(session({ cancellation: pending({ requestedByMe: true, requested: REQUESTED }) }));
    await inBothDirections(ui('student'), async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'session.cancellation.pending.mine', { gender: 'male' }),
        ),
      ).toBeTruthy();
    });
  });

  it('shows no request control from the start on, on a session not scheduled, or while a request is pending', async () => {
    const hidden: [string, SessionsGetOutput][] = [
      [STARTS, session()],
      [NOW, session({ status: 'done' })],
      [NOW, session({ status: 'cancelled_by_admin' })],
      [NOW, session({ cancellation: pending({ requestedByMe: true }) })],
    ];
    for (const [now, read] of hidden) {
      jest.setSystemTime(new Date(now));
      answering(read);
      await inBothDirections(ui('student'), (_rendered, direction) => {
        expect(absentButton(direction, 'session.cancellation.request')).toBeNull();
      });
    }
  });
});

describe('CancellationPanel: the refusals in plain words (T090)', () => {
  it('says each cause, SLOT_NOT_OFFERED, CANCELLATION_PENDING and CANCELLATION_EXPIRED, RATE_LIMITED with its time', async () => {
    answering(session());
    const conflict = (cause: string) => apiError('CONFLICT', [{ path: 'cause', code: cause }]);
    const refusals = [
      [conflict('no_makeup_time'), 'session.cancellation.unavailable', undefined],
      [conflict('weekly_limit'), 'session.cancellation.refused.weeklyLimit', undefined],
      [conflict('feature_off'), 'session.cancellation.refused.off', undefined],
      [apiError('CANCELLATION_PENDING'), 'session.cancellation.refused.pending', undefined],
      [apiError('CANCELLATION_EXPIRED'), 'session.cancellation.refused.expired', undefined],
      [
        apiError('RATE_LIMITED', [{ path: 'retryAfterSeconds', code: '90' }]),
        'common.state.rateLimitedIn',
        { count: 2 },
      ],
      [apiError('SLOT_NOT_OFFERED'), 'session.cancellation.refused.taken', undefined],
    ] as const;
    await inBothDirections(ui('student'), async (_rendered, direction) => {
      await openSheet(direction);
      for (const [error, key, values] of refusals) {
        await pick(direction, FREE);
        mockRequest.mockRejectedValueOnce(error);
        await send(direction);
        expect(await screen.findByText(said(direction, key, values))).toBeTruthy();
      }
      // A time no longer free is dropped: another is picked before the next send.
      expect(screen.queryByText(said(direction, 'session.cancellation.new'))).toBeNull();
      expect(isDisabled(button(direction, 'session.cancellation.form.send'))).toBe(true);
    });
  });
});

describe('CancellationPanel: a pending request (T090, FR-458, FR-494)', () => {
  it('shows the student’s own pending request naming the teacher by the student’s gender, with the old and new times', async () => {
    for (const gender of ['male', 'female'] as const) {
      queries.setQueryData(ME_QUERY_KEY, meOf(gender));
      answering(session({ cancellation: pending({ requestedByMe: true, requested: REQUESTED }) }));
      await inBothDirections(ui('student'), (_rendered, direction) => {
        expect(
          screen.getByText(said(direction, 'session.cancellation.pending.mine', { gender })),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, 'session.cancellation.old'))).toBeTruthy();
        expect(screen.getByText(said(direction, 'session.cancellation.new'))).toBeTruthy();
        expect(screen.getByText(lineIn(direction, STARTS, CAIRO))).toBeTruthy();
        expect(screen.getByText(lineIn(direction, REQUESTED.startsAt, CAIRO))).toBeTruthy();
        expect(screen.getByText(said(direction, 'session.cancellation.expiresAt'))).toBeTruthy();
        expect(screen.getByText(lineIn(direction, LAPSE, DUBAI))).toBeTruthy();
        expect(absentButton(direction, 'session.cancellation.accept')).toBeNull();
        expect(absentButton(direction, 'session.cancellation.decline')).toBeNull();
      });
    }
    expect(arabic('session.cancellation.pending.mine', { gender: 'male' })).toBe(
      'طلبت نقل حلقة، والطلب بانتظار رد الشيخ',
    );
    expect(arabic('session.cancellation.pending.mine', { gender: 'female' })).toBe(
      'طلبت نقل حلقة، والطلب بانتظار رد المعلمة',
    );
  });

  it('shows the teacher’s own pending request naming the student by the teacher’s gender', async () => {
    for (const gender of ['male', 'female'] as const) {
      queries.setQueryData(ME_QUERY_KEY, meOf(gender));
      answering(session({ cancellation: pending({ requestedByMe: true }) }));
      await inBothDirections(ui('teacher'), (_rendered, direction) => {
        expect(
          screen.getByText(
            said(direction, 'session.cancellation.pending.mineToStudent', { gender }),
          ),
        ).toBeTruthy();
      });
    }
    expect(arabic('session.cancellation.pending.mineToStudent', { gender: 'female' })).toBe(
      'طلبت نقل حلقة، والطلب بانتظار رد الطالبة',
    );
  });

  it('shows a reason only when one was sent', async () => {
    answering(session({ cancellation: pending({ requestedByMe: true, reason: 'سفر طارئ' }) }));
    await renderIn('rtl', ui('student')());
    expect(
      screen.getByText(said('rtl', 'session.cancellation.reason', { reason: 'سفر طارئ' })),
    ).toBeTruthy();
  });

  it('shows no reason line when none was sent (the server’s fixed text, 004:T090)', async () => {
    answering(
      session({
        cancellation: pending({ requestedByMe: true, reason: MOVE_REQUEST_NO_REASON_TEXT }),
      }),
    );
    await renderIn('rtl', ui('student')());
    expect(screen.queryByText(/^السبب: /u)).toBeNull();
  });

  it('lets the teacher accept or decline the student’s request, with the old and new times and «ردّ قبل …»', async () => {
    answering(session({ cancellation: pending({ requested: REQUESTED }) }));
    mockAnswer.mockResolvedValue({
      requestId: REQUEST_ID,
      status: 'accepted',
      sessionStatus: 'cancelled_by_agreement',
    });
    await inBothDirections(ui('teacher'), async (_rendered, direction) => {
      expect(
        screen.getByText(
          said(direction, 'session.cancellation.pending.theirs', { name: 'يوسف أحمد' }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(lineIn(direction, STARTS, CAIRO))).toBeTruthy();
      expect(screen.getByText(lineIn(direction, REQUESTED.startsAt, CAIRO))).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'session.cancellation.answerBy', {
            date: formatWeekdayDate(LAPSE, DUBAI, localeOf(direction)),
            time: formatTime(LAPSE, DUBAI, localeOf(direction)),
          }),
        ),
      ).toBeTruthy();
      expect(screen.queryAllByRole('radio')).toHaveLength(0);
      await act(async () => {
        await fireEvent.press(button(direction, 'session.cancellation.accept'));
      });
      await act(async () => {
        await fireEvent.press(button(direction, 'session.cancellation.decline'));
      });
    });
    expect(mockAnswer.mock.calls.map(([input]) => input)).toEqual([
      { requestId: REQUEST_ID, accept: true },
      { requestId: REQUEST_ID, accept: false },
      { requestId: REQUEST_ID, accept: true },
      { requestId: REQUEST_ID, accept: false },
    ]);
  });

  it('lets the student accept the teacher’s request only once a time is picked, and sends it', async () => {
    answering(session({ cancellation: pending() }));
    mockAnswer.mockResolvedValue({
      requestId: REQUEST_ID,
      status: 'accepted',
      sessionStatus: 'cancelled_by_agreement',
    });
    await inBothDirections(ui('student'), async (_rendered, direction) => {
      await waitFor(() => expect(screen.getAllByRole('radio')).toHaveLength(3));
      expect(isDisabled(button(direction, 'session.cancellation.accept'))).toBe(true);
      await fireEvent.press(button(direction, 'session.cancellation.accept'));
      expect(mockAnswer).toHaveBeenCalledTimes(direction === 'rtl' ? 0 : 2);
      await pick(direction, LATER);
      expect(screen.getByText(said(direction, 'session.cancellation.new'))).toBeTruthy();
      await act(async () => {
        await fireEvent.press(button(direction, 'session.cancellation.accept'));
      });
      await act(async () => {
        await fireEvent.press(button(direction, 'session.cancellation.decline'));
      });
    });
    expect(mockAnswer.mock.calls.map(([input]) => input)).toEqual([
      {
        requestId: REQUEST_ID,
        accept: true,
        makeupTimeId: LATER.makeupTimeId,
        localDate: LATER.localDate,
      },
      { requestId: REQUEST_ID, accept: false },
      {
        requestId: REQUEST_ID,
        accept: true,
        makeupTimeId: LATER.makeupTimeId,
        localDate: LATER.localDate,
      },
      { requestId: REQUEST_ID, accept: false },
    ]);
  });

  // PR #185 r1, M16: the student reads their teacher's title before the name, once.
  it('names the teacher who asks by their title', async () => {
    answering(session({ cancellation: pending() }));
    await inBothDirections(ui('student'), (_rendered, direction) => {
      expect(
        screen.getByText(
          said(direction, 'session.cancellation.pending.theirs', {
            name: said(direction, 'common.party.titled', { gender: 'male', name: 'يوسف أحمد' }),
          }),
        ),
      ).toBeTruthy();
    });
  });

  it('names a deleted requester by the role’s stand-in', async () => {
    answering(
      session({
        cancellation: pending({ requested: REQUESTED }),
        counterparty: {
          userId: '0193a6f0-0000-7000-8000-0000000000b8',
          displayName: null,
          deleted: true,
        },
      }),
    );
    await inBothDirections(ui('teacher'), (_rendered, direction) => {
      expect(
        screen.getByText(
          said(direction, 'session.cancellation.pending.theirs', {
            name: said(direction, 'common.party.deletedStudent'),
          }),
        ),
      ).toBeTruthy();
    });
  });

  it('says a refused answer in plain words, and reads sessions.get again', async () => {
    answering(session({ cancellation: pending({ requested: REQUESTED }) }));
    await renderIn('rtl', ui('teacher')());
    const reads = mockGet.mock.calls.length;
    mockAnswer.mockRejectedValueOnce(apiError('CANCELLATION_EXPIRED'));
    await act(async () => {
      await fireEvent.press(button('rtl', 'session.cancellation.accept'));
    });
    expect(
      await screen.findByText(said('rtl', 'session.cancellation.refused.expired')),
    ).toBeTruthy();
    expect(mockGet.mock.calls.length).toBeGreaterThan(reads);
    mockAnswer.mockRejectedValueOnce(apiError('RATE_LIMITED'));
    await act(async () => {
      await fireEvent.press(button('rtl', 'session.cancellation.decline'));
    });
    expect(await screen.findByText(said('rtl', 'common.state.rateLimited'))).toBeTruthy();
  });

  it('shows a pending request expired from its lapse by the phone’s clock, with no answer offered', async () => {
    jest.setSystemTime(new Date(LAPSE));
    answering(session({ cancellation: pending({ requested: REQUESTED }) }));
    await inBothDirections(ui('teacher'), (_rendered, direction) => {
      expect(screen.getByText(said(direction, 'session.cancellation.expired'))).toBeTruthy();
      expect(absentButton(direction, 'session.cancellation.accept')).toBeNull();
    });
  });
});

describe('CancellationPanel: an answered request (T090, FR-495)', () => {
  it('says an answered request’s answer', async () => {
    const answered = [
      [
        session({
          status: 'cancelled_by_agreement',
          cancellation: pending({ status: 'accepted' }),
        }),
        'session.cancellation.accepted',
      ],
      [session({ cancellation: pending({ status: 'declined' }) }), 'session.cancellation.declined'],
      [session({ cancellation: pending({ status: 'expired' }) }), 'session.cancellation.expired'],
    ] as const;
    for (const [read, key] of answered) {
      answering(read);
      await inBothDirections(ui('teacher'), (_rendered, direction) => {
        expect(screen.getByText(said(direction, key))).toBeTruthy();
      });
    }
  });

  it('tells the requester who declined, by the viewer’s own gender', async () => {
    const cases = [
      ['student', 'male', 'session.cancellation.declinedByTeacher', 'رفض الشيخ نقل الحلقة'],
      ['student', 'female', 'session.cancellation.declinedByTeacher', 'رفضت المعلمة نقل الحلقة'],
      ['teacher', 'male', 'session.cancellation.declinedByStudent', 'رفض الطالب نقل الحلقة'],
      ['teacher', 'female', 'session.cancellation.declinedByStudent', 'رفضت الطالبة نقل الحلقة'],
    ] as const;
    for (const [viewer, gender, key, words] of cases) {
      queries.setQueryData(ME_QUERY_KEY, meOf(gender));
      answering(session({ cancellation: pending({ requestedByMe: true, status: 'declined' }) }));
      await inBothDirections(ui(viewer), (_rendered, direction) => {
        expect(screen.getByText(said(direction, key, { gender }))).toBeTruthy();
        expect(screen.queryByText(said(direction, 'session.cancellation.declined'))).toBeNull();
      });
      expect(arabic(key, { gender })).toBe(words);
    }
  });

  it('never says «the session stands» on a session an administrator cancelled (PR #136, Saif r1)', async () => {
    const over = [
      ['expired', 'session.cancellation.over', 'session.cancellation.expired'],
      ['declined', 'session.cancellation.declinedOnly', 'session.cancellation.declined'],
    ] as const;
    for (const [status, key, stands] of over) {
      answering(session({ status: 'cancelled_by_admin', cancellation: pending({ status }) }));
      await inBothDirections(ui('teacher'), (_rendered, direction) => {
        expect(screen.getByText(said(direction, key))).toBeTruthy();
        expect(screen.queryByText(said(direction, stands))).toBeNull();
      });
    }
  });
});
