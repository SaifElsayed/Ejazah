// 003:T133 of specs/003-booking (SRS DEC-111, FR-MAKEUP-3 as amended; B-MK's conflict check §2.5 and
// §2.6, the owner's Q-2, Q-3 and Q-6 (a) of 2026-11-29): the student's make-up picker on the
// session's remedy panel, in Arabic and English. A `makeup_times` remedy lists
// `sessions.remedy.makeupOptions` as the server answers them, nearest first, each in its time's zone:
// a free one pressable, a faded one disabled with its hint («محجوز لديك مع معلم آخر» for the student's
// time with another teacher, «محجوز لديك» for the student's own, «محجوز» for another make-up's),
// through `Picker`'s option. A tap opens a confirm sheet (the date and time in the time's zone and the
// viewer's) and books it at once (`sessions.remedy.book`, keyed: one key per opening, kept for its
// retry); a refusal reads the options again. Such a remedy offers no proposal to accept and no
// counter-proposal; a `proposal` remedy keeps today's panel and reads no options; a `held` remedy
// says where it stands. The phone hides nothing itself: it shows what `makeupOptions` answers.
import type {
  MakeupOption,
  MeOutput,
  RemedyView,
  SessionsGetOutput,
  SessionsRemedyBookOutput,
  SessionsRemedyMakeupOptionsOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cityOf } from '@ijazah/time/cities';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatTime, formatWeekdayDate } from '../../../lib/formatters';
import { apiError } from '../../shared/__tests__/api-double';
import { SESSION_STATUS_LABEL } from '../../shared/room/pre-session';
import { CAIRO, DUBAI, roomApi, SESSION_ID, session } from '../../shared/room/__tests__/room-api';
import { SESSION_STATUS } from '../enrollments/status';
import { makeupOptionHint, remedyRowKey, StudentRemedyPanel } from './index';

type Read<Output> = jest.Mock<(input: unknown) => Promise<Output>>;

/** `useApi()`'s client with `sessions.remedy` beside `sessions.get`. */
function remedyApi() {
  const room = roomApi();
  const remedy = {
    choose: { mutate: jest.fn() as Read<RemedyView> },
    accept: { mutate: jest.fn() as Read<RemedyView> },
    counter: { mutate: jest.fn() as Read<RemedyView> },
    counterOptions: { query: jest.fn() as Read<unknown> },
    makeupOptions: {
      query: jest.fn<(input: unknown) => Promise<SessionsRemedyMakeupOptionsOutput>>(),
    },
    book: { mutate: jest.fn<(input: unknown) => Promise<SessionsRemedyBookOutput>>() },
  };
  const sessions = { ...room.sessions, remedy };
  const api = { ...room.api, sessions };
  return { sessions, remedy, value: { ...room.value, client: { ...room.value.client, api } } };
}

let mockApi = remedyApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

let mockKeys = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => {
    mockKeys += 1;
    return `0193a6f0-0000-7000-8000-0000000009${String(mockKeys).padStart(2, '0')}`;
  },
}));

/** The student lives in Dubai; the session and the teacher's make-up times are Cairo's. */
const me = { userId: '0193a6f0-0000-7000-8000-000000000001', timezone: DUBAI } as MeOutput;

const CHOICE_CLOSES = '2026-12-07T16:50:00.000Z';
const WEDNESDAY = '0193a6f0-0000-7000-8000-0000000007b1';
const SATURDAY = '0193a6f0-0000-7000-8000-0000000007b2';

/** A remedy offered Mon 11/30 18:50 Cairo, placed on the teacher's make-up times (T130). */
function remedy(of: Partial<RemedyView> = {}): RemedyView {
  return {
    status: 'proposed',
    kind: 'makeup',
    offeredAt: '2026-11-30T16:50:00.000Z',
    choiceClosesAt: CHOICE_CLOSES,
    canChooseRefund: false,
    placement: 'makeup_times',
    ...of,
  };
}

const read = (of: Partial<RemedyView>): SessionsGetOutput =>
  session({ status: 'teacher_no_show', remedy: remedy(of) });

const option = (of: Partial<MakeupOption> & Pick<MakeupOption, 'startsAt'>): MakeupOption => ({
  makeupTimeId: WEDNESDAY,
  localDate: of.startsAt.slice(0, 10),
  startTimeLocal: '20:00',
  timezone: CAIRO,
  durationMinutes: 45,
  state: 'free',
  ...of,
});

/** Occurrences of the times Wed 20:00 (45) and Sat 16:00 (60), nearest first, as the server answers. */
const FREE = option({ startsAt: '2026-12-02T18:00:00.000Z' });
const WITH_OTHER_TEACHER = option({
  makeupTimeId: SATURDAY,
  startTimeLocal: '16:00',
  durationMinutes: 60,
  startsAt: '2026-12-05T14:00:00.000Z',
  state: 'busy',
  withOtherTeacher: true,
});
const OWN = option({
  startsAt: '2026-12-09T18:00:00.000Z',
  state: 'busy',
  withOtherTeacher: false,
});
const TAKEN = option({
  makeupTimeId: SATURDAY,
  startTimeLocal: '16:00',
  durationMinutes: 60,
  startsAt: '2026-12-12T14:00:00.000Z',
  state: 'taken',
});
const LATER = option({ startsAt: '2026-12-16T18:00:00.000Z' });
const OPTIONS = [FREE, WITH_OTHER_TEACHER, OWN, TAKEN, LATER];
const FADED = [
  [WITH_OTHER_TEACHER, 'student.makeupTimes.hint.busyWithOtherTeacher'],
  [OWN, 'student.makeupTimes.hint.busy'],
  [TAKEN, 'student.makeupTimes.hint.taken'],
] as const;

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);

/** An instant as the zone lines and the rows write it in `zone` (FR-494). */
const timeIn = (direction: Direction, instant: string, zone: string) => {
  const locale = localeOf(direction);
  return said(direction, 'session.pre.timeIn', {
    date: formatWeekdayDate(instant, zone, locale),
    time: formatTime(instant, zone, locale),
    city: cityOf(zone, locale) ?? zone,
  });
};

let queries: QueryClient;
const ui = () => (
  <QueryClientProvider client={queries}>
    <StudentRemedyPanel sessionId={SESSION_ID} />
  </QueryClientProvider>
);

const button = (direction: Direction, key: MessageKey) =>
  screen.queryByRole('button', { name: said(direction, key) });
// 002:T239: list rows; each is found by its time, a free one a button and a faded one none.
const ROW_TIME = /بتوقيت|\u2069 time$/;
const rows = () => screen.getAllByText(ROW_TIME).map((time) => time.parent!);
const disabled = (row: ReturnType<typeof rows>[number]) =>
  row.parent?.parent?.props['accessibilityRole'] !== 'button';
const pick = async (picked: MakeupOption, direction: Direction = 'rtl') =>
  fireEvent.press(screen.getAllByText(timeIn(direction, picked.startsAt, CAIRO))[0]!);

beforeEach(() => {
  mockApi = remedyApi();
  mockKeys = 0;
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
  mockApi.sessions.get.query.mockResolvedValue(read({}));
  mockApi.remedy.makeupOptions.query.mockResolvedValue({ options: OPTIONS });
  mockApi.remedy.book.mutate.mockResolvedValue({
    makeupSessionId: '0193a6f0-0000-7000-8000-0000000000c9',
  });
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('the make-up times (FR-MAKEUP-3 as amended)', () => {
  it('lists `makeupOptions` in the order answered, each in its time’s zone: the free ones pressable, the faded ones disabled with their hint', async () => {
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'student.makeupTimes.title', { gender: 'male' })),
      ).toBeTruthy();
      await waitFor(() => expect(rows()).toHaveLength(OPTIONS.length));
      rows().forEach((row, index) => {
        const shown = OPTIONS[index]!;
        expect(within(row).getByText(timeIn(direction, shown.startsAt, CAIRO))).toBeTruthy();
        expect(disabled(row)).toBe(shown.state !== 'free');
      });
      for (const [faded, hint] of FADED) {
        // T260: the reason stands at the row's end.
        const row = rows()[OPTIONS.indexOf(faded)]!.parent!.parent!;
        expect(within(row).getByText(said(direction, hint))).toBeTruthy();
      }
      for (const free of [FREE, LATER]) {
        const row = rows()[OPTIONS.indexOf(free)]!.parent!.parent!;
        for (const [, hint] of FADED) {
          expect(within(row).queryByText(said(direction, hint))).toBeNull();
        }
      }
    });
    expect(mockApi.remedy.makeupOptions.query).toHaveBeenCalledWith({ sessionId: SESSION_ID });
  });

  it('names each faded state’s hint, and none for a free one', () => {
    expect(makeupOptionHint(FREE)).toBeUndefined();
    expect(makeupOptionHint(LATER)).toBeUndefined();
    for (const [faded, hint] of FADED) expect(makeupOptionHint(faded)).toBe(hint);
    // A busy time the server answers without `withOtherTeacher` is the student's own.
    const { withOtherTeacher: _dropped, ...bare } = OWN;
    expect(makeupOptionHint(bare)).toBe('student.makeupTimes.hint.busy');
  });

  it('a faded row cannot be booked: a tap opens no sheet and books nothing', async () => {
    await renderIn('rtl', ui());
    await waitFor(() => expect(rows()).toHaveLength(OPTIONS.length));
    for (const [faded] of FADED) {
      await pick(faded);
      expect(screen.queryByText(ar('student.makeupTimes.confirm.title'))).toBeNull();
      expect(
        screen.queryByRole('button', { name: ar('student.makeupTimes.confirm.book') }),
      ).toBeNull();
    }
    expect(mockApi.remedy.book.mutate).not.toHaveBeenCalled();
  });

  it('a tap on a free row opens the confirm sheet with its date and time in both zones, then books it at once, keyed, and reads the session again', async () => {
    await inBothDirections(ui, async (_rendered, direction) => {
      await waitFor(() => expect(rows()).toHaveLength(OPTIONS.length));
      await pick(FREE, direction);
      expect(
        await screen.findByText(said(direction, 'student.makeupTimes.confirm.title')),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.makeupTimes.confirm.text'))).toBeTruthy();
      // 002:T266 (PR #185 r1 m15): the length on its row, and the way back named «تراجع».
      expect(screen.getByText(said(direction, 'session.pre.duration'))).toBeTruthy();
      expect(
        screen.getByRole('button', { name: said(direction, 'student.makeupTimes.confirm.back') }),
      ).toBeTruthy();
      // The row and the sheet's first line say the same time in Cairo; the sheet adds Dubai's.
      expect(screen.getAllByText(timeIn(direction, FREE.startsAt, CAIRO)).length).toBe(2);
      expect(screen.getByText(timeIn(direction, FREE.startsAt, DUBAI))).toBeTruthy();
    });
    await renderIn('rtl', ui());
    await waitFor(() => expect(rows()).toHaveLength(OPTIONS.length));
    await pick(LATER);
    const readsBefore = mockApi.sessions.get.query.mock.calls.length;
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('student.makeupTimes.confirm.book') }),
    );
    expect(mockApi.remedy.book.mutate).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      makeupTimeId: LATER.makeupTimeId,
      localDate: LATER.localDate,
      idempotencyKey: expect.stringMatching(/^0193a6f0-/),
    });
    await waitFor(() =>
      expect(mockApi.sessions.get.query.mock.calls.length).toBeGreaterThan(readsBefore),
    );
    await waitFor(() =>
      expect(screen.queryByText(ar('student.makeupTimes.confirm.title'))).toBeNull(),
    );
  });

  it('keeps the key for the retry of one opening, and takes a new one for another opening', async () => {
    mockApi.remedy.book.mutate.mockRejectedValue(new Error('network'));
    await renderIn('rtl', ui());
    await waitFor(() => expect(rows()).toHaveLength(OPTIONS.length));
    const keys = () =>
      mockApi.remedy.book.mutate.mock.calls.map(
        ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
      );
    const book = async () =>
      fireEvent.press(
        await screen.findByRole('button', { name: ar('student.makeupTimes.confirm.book') }),
      );
    await pick(FREE);
    const readsBefore = mockApi.remedy.makeupOptions.query.mock.calls.length;
    await book();
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    // No answer reached the server: nothing is read again.
    expect(mockApi.remedy.makeupOptions.query.mock.calls.length).toBe(readsBefore);
    await book();
    await waitFor(() => expect(keys()).toHaveLength(2));
    expect(keys()[1]).toBe(keys()[0]);
    await fireEvent.press(
      screen.getByRole('button', { name: ar('student.makeupTimes.confirm.back') }),
    );
    await pick(FREE);
    await book();
    await waitFor(() => expect(keys()).toHaveLength(3));
    expect(keys()[2]).not.toBe(keys()[0]);
  });

  it.each(['SLOT_NOT_OFFERED', 'MAKEUP_REFUSED'] as const)(
    'a refusal %s reads the options again, closes the sheet and says the time is no longer free',
    async (code) => {
      mockApi.remedy.book.mutate.mockRejectedValue(apiError(code));
      await renderIn('rtl', ui());
      await waitFor(() => expect(rows()).toHaveLength(OPTIONS.length));
      await pick(FREE);
      const readsBefore = mockApi.remedy.makeupOptions.query.mock.calls.length;
      mockApi.remedy.makeupOptions.query.mockResolvedValue({
        options: [{ ...FREE, state: 'taken' }, ...OPTIONS.slice(1)],
      });
      await fireEvent.press(
        await screen.findByRole('button', { name: ar('student.makeupTimes.confirm.book') }),
      );
      expect(await screen.findByText(ar('student.makeupTimes.refused.taken'))).toBeTruthy();
      await waitFor(() =>
        expect(mockApi.remedy.makeupOptions.query.mock.calls.length).toBeGreaterThan(readsBefore),
      );
      expect(screen.queryByText(ar('student.makeupTimes.confirm.title'))).toBeNull();
      await waitFor(() => expect(disabled(rows()[0]!)).toBe(true));
    },
  );

  it('another refusal reads the options again and keeps the sheet open with the generic words', async () => {
    mockApi.remedy.book.mutate.mockRejectedValue(apiError('REMEDY_NOT_OPEN'));
    await renderIn('rtl', ui());
    await waitFor(() => expect(rows()).toHaveLength(OPTIONS.length));
    await pick(FREE);
    const readsBefore = mockApi.remedy.makeupOptions.query.mock.calls.length;
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('student.makeupTimes.confirm.book') }),
    );
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    await waitFor(() =>
      expect(mockApi.remedy.makeupOptions.query.mock.calls.length).toBeGreaterThan(readsBefore),
    );
    expect(screen.queryByText(ar('student.makeupTimes.refused.taken'))).toBeNull();
  });

  it('offers no proposal to accept and no counter-proposal; says how it works and by when to choose', async () => {
    await inBothDirections(ui, async (_rendered, direction) => {
      const locale = localeOf(direction);
      const closes = said(direction, 'common.format.dateTime', {
        date: formatWeekdayDate(CHOICE_CLOSES, DUBAI, locale),
        time: formatTime(CHOICE_CLOSES, DUBAI, locale),
      });
      expect(
        await screen.findByText(said(direction, 'student.makeupTimes.text', { date: closes })),
      ).toBeTruthy();
      await waitFor(() => expect(rows()).toHaveLength(OPTIONS.length));
      expect(screen.queryByText(said(direction, 'student.remedy.text.proposed'))).toBeNull();
      expect(button(direction, 'student.remedy.accept')).toBeNull();
      expect(button(direction, 'student.remedy.proposeOther')).toBeNull();
      // Only the two free times are pressed.
      expect(screen.queryAllByRole('button')).toHaveLength(2);
    });
    expect(mockApi.remedy.counterOptions.query).not.toHaveBeenCalled();
  });

  it('says plainly that no make-up time is open when none is answered', async () => {
    mockApi.remedy.makeupOptions.query.mockResolvedValue({ options: [] });
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'student.makeupTimes.empty'))).toBeTruthy();
      expect(screen.queryAllByText(ROW_TIME)).toHaveLength(0);
    });
  });
});

describe('the other remedies', () => {
  it('a `proposal` remedy keeps today’s panel: the proposal, accept and a counter, and no make-up time list', async () => {
    const proposal = {
      localDate: '2026-12-02',
      startTimeLocal: '18:00',
      timezone: CAIRO,
      startsAt: '2026-12-02T16:00:00.000Z',
    };
    for (const shape of [
      { placement: 'proposal', fallbackReason: 'too_few_times', proposal },
      { placement: 'proposal', fallbackReason: 'no_free_occurrence', proposal },
      { status: 'awaiting_choice', placement: 'proposal', proposal },
    ] as const) {
      mockApi.sessions.get.query.mockResolvedValue(read(shape));
      await inBothDirections(ui, async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'student.remedy.text.proposed')),
        ).toBeTruthy();
        expect(button(direction, 'student.remedy.accept')).toBeTruthy();
        expect(button(direction, 'student.remedy.proposeOther')).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'student.makeupTimes.title', { gender: 'male' })),
        ).toBeNull();
        expect(mockApi.remedy.makeupOptions.query).not.toHaveBeenCalled();
      });
      queries.removeQueries({ queryKey: ['sessions'] });
    }
    expect(mockApi.remedy.makeupOptions.query).not.toHaveBeenCalled();
  });

  it('a `held` remedy says it waits for the ruling, with no list and no action', async () => {
    mockApi.sessions.get.query.mockResolvedValue(read({ status: 'held' }));
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'student.makeupTimes.held'))).toBeTruthy();
      expect(
        screen.queryByText(said(direction, 'student.makeupTimes.title', { gender: 'male' })),
      ).toBeNull();
      expect(screen.queryAllByRole('button')).toHaveLength(0);
      expect(screen.queryAllByText(ROW_TIME)).toHaveLength(0);
    });
    expect(mockApi.remedy.makeupOptions.query).not.toHaveBeenCalled();
  });

  it('a booked make-up says so and lists nothing more', async () => {
    mockApi.sessions.get.query.mockResolvedValue(
      read({ status: 'booked', makeupSessionId: '0193a6f0-0000-7000-8000-0000000000c9' }),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'student.remedy.booked'))).toBeTruthy();
      expect(screen.queryAllByText(ROW_TIME)).toHaveLength(0);
    });
    expect(mockApi.remedy.makeupOptions.query).not.toHaveBeenCalled();
  });
});

// PR #164 r1 Minor 3: while the session is `disputed`, the server refuses every pick, accept and
// counter of its open remedy (`REMEDY_NOT_OPEN`), so the panel says the make-up waits for the ruling
// and offers nothing, reads nothing.
describe('a disputed session’s open remedy waits for the ruling (PR #164 r1 Minor 3)', () => {
  const PROPOSAL = {
    localDate: '2026-12-02',
    startTimeLocal: '18:00',
    timezone: CAIRO,
    startsAt: '2026-12-02T16:00:00.000Z',
  };
  const disputed = (of: Partial<RemedyView>): SessionsGetOutput =>
    session({ status: 'disputed', remedy: remedy(of) });

  it('a `makeup_times` remedy shows the one line: no list, no button, no `makeupOptions` read, no load error', async () => {
    mockApi.remedy.makeupOptions.query.mockRejectedValue(apiError('REMEDY_NOT_OPEN'));
    for (const status of ['proposed', 'awaiting_choice'] as const) {
      mockApi.sessions.get.query.mockResolvedValue(disputed({ status }));
      await inBothDirections(ui, async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'student.makeupTimes.waitingRuling')),
        ).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'student.makeupTimes.title', { gender: 'male' })),
        ).toBeNull();
        expect(
          screen.queryByText(said(direction, 'student.makeupTimes.title', { gender: 'male' })),
        ).toBeNull();
        expect(screen.queryByText(said(direction, 'student.remedy.choiceClosesAt'))).toBeNull();
        expect(screen.queryByText(said(direction, 'common.state.loadError'))).toBeNull();
        expect(button(direction, 'common.action.retry')).toBeNull();
        expect(screen.queryAllByRole('button')).toHaveLength(0);
        expect(screen.queryAllByText(ROW_TIME)).toHaveLength(0);
      });
      queries.removeQueries({ queryKey: ['sessions'] });
    }
    expect(mockApi.remedy.makeupOptions.query).not.toHaveBeenCalled();
  });

  it('a `proposal` remedy shows the one line and no accept nor counter, whether a counter is pending or not', async () => {
    const counter = {
      localDate: '2026-12-03',
      startTimeLocal: '19:00',
      timezone: CAIRO,
      startsAt: '2026-12-03T17:00:00.000Z',
      answerClosesAt: '2026-12-04T17:00:00.000Z',
    };
    for (const shape of [
      { placement: 'proposal', proposal: PROPOSAL },
      { status: 'awaiting_choice', placement: 'proposal', proposal: PROPOSAL },
      { status: 'counter_proposed', placement: 'proposal', proposal: PROPOSAL, counter },
    ] as const) {
      mockApi.sessions.get.query.mockResolvedValue(disputed(shape));
      await inBothDirections(ui, async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'student.makeupTimes.waitingRuling')),
        ).toBeTruthy();
        expect(screen.queryByText(said(direction, 'student.remedy.text.proposed'))).toBeNull();
        expect(screen.queryByText(said(direction, 'student.remedy.text.counter'))).toBeNull();
        expect(screen.queryByText(said(direction, 'student.remedy.proposal'))).toBeNull();
        expect(button(direction, 'student.remedy.accept')).toBeNull();
        expect(button(direction, 'student.remedy.proposeOther')).toBeNull();
        expect(screen.queryAllByRole('button')).toHaveLength(0);
      });
      queries.removeQueries({ queryKey: ['sessions'] });
    }
    expect(mockApi.remedy.counterOptions.query).not.toHaveBeenCalled();
    expect(mockApi.remedy.makeupOptions.query).not.toHaveBeenCalled();
  });

  it('a `held` remedy on a disputed session keeps its own line', async () => {
    mockApi.sessions.get.query.mockResolvedValue(disputed({ status: 'held' }));
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'student.makeupTimes.held'))).toBeTruthy();
      expect(screen.queryByText(said(direction, 'student.makeupTimes.waitingRuling'))).toBeNull();
    });
    expect(mockApi.remedy.makeupOptions.query).not.toHaveBeenCalled();
  });

  it('a session not disputed is unchanged: the picker and the proposal’s buttons, and no waiting line', async () => {
    for (const status of ['teacher_no_show', 'scheduled'] as const) {
      mockApi.sessions.get.query.mockResolvedValue(session({ status, remedy: remedy({}) }));
      await inBothDirections(ui, async (_rendered, direction) => {
        await waitFor(() => expect(rows()).toHaveLength(OPTIONS.length));
        expect(
          screen.getByText(said(direction, 'student.makeupTimes.title', { gender: 'male' })),
        ).toBeTruthy();
        expect(screen.queryByText(said(direction, 'student.makeupTimes.waitingRuling'))).toBeNull();
      });
      queries.removeQueries({ queryKey: ['sessions'] });
      mockApi.sessions.get.query.mockResolvedValue(
        session({ status, remedy: remedy({ placement: 'proposal', proposal: PROPOSAL }) }),
      );
      await inBothDirections(ui, async (_rendered, direction) => {
        expect(
          await screen.findByRole('button', { name: said(direction, 'student.remedy.accept') }),
        ).toBeTruthy();
        expect(button(direction, 'student.remedy.proposeOther')).toBeTruthy();
        expect(screen.queryByText(said(direction, 'student.makeupTimes.waitingRuling'))).toBeNull();
      });
      queries.removeQueries({ queryKey: ['sessions'] });
    }
    expect(mockApi.remedy.makeupOptions.query).toHaveBeenCalledWith({ sessionId: SESSION_ID });
  });
});

describe('the status words (003:T131, T133)', () => {
  it('a `held` remedy’s row line, neutral, in both languages', () => {
    expect(remedyRowKey('held')).toEqual({ key: 'student.remedy.row.held', tone: 'neutral' });
    expect(said('rtl', 'student.remedy.row.held')).not.toBe(said('ltr', 'student.remedy.row.held'));
  });

  it('a withdrawn make-up’s status on the pre-session screen and the enrollment’s rows', () => {
    expect(SESSION_STATUS_LABEL.makeup_withdrawn).toBe('status.session.makeupWithdrawn');
    expect(SESSION_STATUS.makeup_withdrawn).toEqual({
      label: 'status.session.makeupWithdrawn',
      tone: 'neutral',
    });
    expect(said('rtl', 'status.session.makeupWithdrawn')).toBe('مسحوبة');
    expect(said('ltr', 'status.session.makeupWithdrawn')).toBe('Withdrawn');
  });
});
