// 002:T266 (PR #185 r1 M11, M12; FR-393, FR-494, P91): a moved session's old and new times are read on
// one clock, the viewer's, in the move's sheet, its answer and its banner, though the make-up time
// carries the teacher's zone; where the two clocks differ, the new time's other reading is named by its
// city as `ZoneLines` does, and where they agree no city is written. The weekly change's times are the
// teacher's clock, so its answer names the teacher's city once for a student on another.
import type {
  ListedSession,
  MakeupOption,
  MeOutput,
  SessionsGetOutput,
  TimeRequestView,
} from '@ijazah/contracts';
import { MOVE_REQUEST_NO_REASON_TEXT } from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, within as inside } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatTime, formatWeekdayDate } from '../../../lib/formatters';
import { fakeApi } from '../__tests__/api-double';
import { session as sessionRead } from '../room/__tests__/room-api';
import { MoveAnswerSheet, MoveOneSheet, MoveRequestStates, WeeklyAnswerSheet } from './index';

let mockApi = fakeApi();
const mockSessions = {
  get: { query: jest.fn<(input: unknown) => Promise<unknown>>() },
  cancellation: {
    request: { mutate: jest.fn<(input: unknown) => Promise<unknown>>() },
    answer: { mutate: jest.fn<(input: unknown) => Promise<unknown>>() },
    moveOptions: { query: jest.fn<(input: unknown) => Promise<unknown>>() },
  },
};
jest.mock('../../../lib/api', () => ({
  useApi: () => ({
    ...mockApi.value,
    client: {
      ...mockApi.value.client,
      api: { ...mockApi.value.client.api, sessions: mockSessions },
    },
  }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'key' }));

const CAIRO = 'Africa/Cairo';
const RIYADH = 'Asia/Riyadh';
const NOW = '2026-12-10T08:00:00.000Z';
const OLD = '2026-12-12T16:00:00.000Z';
const NEW = '2026-12-14T18:00:00.000Z';
const LAPSE = '2026-12-12T04:00:00.000Z';

const one: ListedSession = {
  sessionId: '0193a6f0-0000-7000-8000-000000000501',
  sequenceNumber: 1,
  localDate: '2026-12-12',
  startTimeLocal: '19:00',
  timezone: RIYADH,
  startsAt: OLD,
  endsAt: '2026-12-12T16:45:00.000Z',
  status: 'scheduled',
  pendingCancellation: false,
  disputed: false,
};
/** 20:00 in Cairo, 21:00 in the teacher's Riyadh. */
const FREE: MakeupOption = {
  makeupTimeId: '0193a6f0-0000-7000-8000-0000000007b1',
  localDate: '2026-12-14',
  startTimeLocal: '21:00',
  timezone: RIYADH,
  startsAt: NEW,
  durationMinutes: 45,
  state: 'free',
};
const requested = {
  localDate: FREE.localDate,
  startTimeLocal: FREE.startTimeLocal,
  timezone: RIYADH,
  startsAt: NEW,
};
type Cancellation = NonNullable<SessionsGetOutput['cancellation']>;
const cancellation = (of: Partial<Cancellation>): Cancellation => ({
  requestId: '0193a6f0-0000-7000-8000-0000000000a1',
  requestedByMe: false,
  reason: MOVE_REQUEST_NO_REASON_TEXT,
  status: 'pending',
  expiresAt: LAPSE,
  ...of,
});
const readOf = (of: Partial<Cancellation>): SessionsGetOutput =>
  sessionRead({
    sessionId: one.sessionId,
    startsAt: OLD,
    timezone: RIYADH,
    status: 'scheduled',
    cancellation: cancellation(of),
  });

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const at = (direction: Direction, instant: string, zone: string) => ({
  date: formatWeekdayDate(instant, zone, localeOf(direction)),
  time: formatTime(instant, zone, localeOf(direction)),
});
const when = (direction: Direction, instant: string, zone: string) =>
  said(direction, 'common.format.dateTime', at(direction, instant, zone));
const city = (direction: Direction, zone: string) => cityOf(zone, localeOf(direction)) ?? zone;
/** A line named by its city, as `ZoneLines` writes it. */
const named = (direction: Direction, instant: string, zone: string) =>
  said(direction, 'session.pre.timeIn', {
    ...at(direction, instant, zone),
    city: city(direction, zone),
  });
const anyCity = (direction: Direction, zone: string) =>
  screen.queryAllByText(new RegExp(city(direction, zone)));

let queries: QueryClient;
const within = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(NOW) });
  mockApi = fakeApi();
  mockSessions.cancellation.moveOptions.query.mockResolvedValue({
    available: true,
    options: [FREE],
    noticeHours: 12,
    perWeek: 1,
  });
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, {
    userId: 'u',
    role: 'student',
    timezone: CAIRO,
    gender: 'male',
  } as unknown as MeOutput);
});
afterEach(async () => {
  await cleanup();
  queries.clear();
  jest.useRealTimers();
});

/** Both ends of the strip, on the viewer's clock. */
function expectSwap(direction: Direction, zone: string) {
  const strip = inside(screen.getByTestId('time-swap'));
  expect(strip.getByText(when(direction, OLD, zone))).toBeTruthy();
  expect(strip.getByText(when(direction, NEW, zone))).toBeTruthy();
}

describe('a move is read on the viewer’s clock (M11)', () => {
  const sheet = (zone: string) =>
    within(() => (
      <MoveOneSheet
        enrollmentId="0193a6f0-0000-7000-8000-0000000000e1"
        sessions={[one]}
        next={one}
        viewer="student"
        zone={zone}
        onClose={() => undefined}
      />
    ));

  it('the move’s sheet: the times to pick and the strip in Cairo, the teacher’s Riyadh named', async () => {
    await inBothDirections(sheet(CAIRO), async (_rendered, direction) => {
      await fireEvent.press((await screen.findAllByRole('radio'))[0]!);
      await fireEvent.press(await screen.findByText(named(direction, NEW, CAIRO)));
      expectSwap(direction, CAIRO);
      // On the time to pick and under the strip.
      expect(screen.getAllByText(named(direction, NEW, RIYADH))).toHaveLength(2);
    });
  });

  it('no city where both clocks agree (M12)', async () => {
    await inBothDirections(sheet(RIYADH), async (_rendered, direction) => {
      await fireEvent.press((await screen.findAllByRole('radio'))[0]!);
      await fireEvent.press(await screen.findByText(when(direction, NEW, RIYADH)));
      expectSwap(direction, RIYADH);
      expect(anyCity(direction, RIYADH)).toHaveLength(0);
    });
  });

  it('the answer’s sheet: the strip in Cairo, the teacher’s Riyadh named', async () => {
    const read = readOf({ requested });
    const ui = within(() => (
      <MoveAnswerSheet
        session={read}
        cancellation={read.cancellation!}
        viewer="student"
        zone={CAIRO}
        name="أحمد"
        onClose={() => undefined}
      />
    ));
    await inBothDirections(ui, (_rendered, direction) => {
      expectSwap(direction, CAIRO);
      expect(screen.getByText(named(direction, NEW, RIYADH))).toBeTruthy();
    });
  });

  it('the waiting banner: both in Cairo, the teacher’s Riyadh named under them', async () => {
    const read = readOf({ requestedByMe: true, requested });
    mockSessions.get.query.mockResolvedValue(read);
    const ui = within(() => (
      <MoveRequestStates sessions={[one]} next={one} viewer="student" zone={CAIRO} />
    ));
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'session.cancellation.banner.pending', {
            gender: 'male',
            old: when(direction, OLD, CAIRO),
            new: when(direction, NEW, CAIRO),
            lapse: when(direction, LAPSE, CAIRO),
          }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(named(direction, NEW, RIYADH))).toBeTruthy();
    });
  });
});

// 002:T266 (PR #185 r1 m13): a sheet that could not read its times says so with a retry, and what the
// request still needs is said while its button is off.
describe('the times not read (m13)', () => {
  const sheet = within(() => (
    <MoveOneSheet
      enrollmentId="0193a6f0-0000-7000-8000-0000000000e1"
      sessions={[one]}
      next={one}
      viewer="student"
      zone={RIYADH}
      onClose={() => undefined}
    />
  ));

  it('the move’s sheet: the usual error, and the times after its retry', async () => {
    mockSessions.cancellation.moveOptions.query.mockRejectedValue(new Error('down'));
    await inBothDirections(sheet, async (_rendered, direction) => {
      await fireEvent.press((await screen.findAllByRole('radio'))[0]!);
      expect(await screen.findByText(said(direction, 'common.state.loadError'))).toBeTruthy();
      mockSessions.cancellation.moveOptions.query.mockResolvedValue({
        available: true,
        options: [FREE],
        noticeHours: 12,
        perWeek: 1,
      });
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'common.action.retry') }),
      );
      const time = await screen.findByText(when(direction, NEW, RIYADH));
      const needs = said(direction, 'session.cancellation.sheet.needs', { picks: 'yes' });
      expect(screen.getByText(needs)).toBeTruthy();
      await fireEvent.press(time);
      expect(screen.queryByText(needs)).toBeNull();
      mockSessions.cancellation.moveOptions.query.mockRejectedValue(new Error('down'));
      queries.clear();
      queries.setQueryData(ME_QUERY_KEY, {
        userId: 'u',
        role: 'student',
        timezone: RIYADH,
        gender: 'male',
      } as unknown as MeOutput);
    });
  });

  it('the answer’s sheet: the usual error, never a silent list', async () => {
    mockSessions.cancellation.moveOptions.query.mockRejectedValue(new Error('down'));
    const read = readOf({});
    const ui = within(() => (
      <MoveAnswerSheet
        session={read}
        cancellation={read.cancellation!}
        viewer="student"
        zone={RIYADH}
        name="أحمد"
        onClose={() => undefined}
      />
    ));
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'common.state.loadError'))).toBeTruthy();
      expect(
        screen.getByRole('button', { name: said(direction, 'common.action.retry') }),
      ).toBeTruthy();
    });
  });
});

// 004:T114 (SRS DEC-197): the session chosen may not be moved: the sheet says why, its button off.
describe('a session no request may be sent for (T114)', () => {
  it.each(['student', 'teacher'] as const)('says why to the %s, nothing sent', async (viewer) => {
    const sheet = within(() => (
      <MoveOneSheet
        enrollmentId="0193a6f0-0000-7000-8000-0000000000e1"
        sessions={[one]}
        next={one}
        viewer={viewer}
        zone={RIYADH}
        onClose={() => undefined}
      />
    ));
    const none = { available: false, options: [], noticeHours: 18, perWeek: 1 };
    const cases = [
      [{ unavailable: 'too_late' }, (d: Direction) => said(d, 'session.cancellation.tooLate')],
      [
        { unavailable: 'weekly_limit', nextRequestAt: NEW },
        (d: Direction) =>
          said(d, 'session.cancellation.weeklyLimit', { when: when(d, NEW, RIYADH) }),
      ],
      [
        { unavailable: 'no_makeup_time' },
        (d: Direction) => said(d, 'session.cancellation.unavailable'),
      ],
    ] as const;
    for (const [why, line] of cases) {
      mockSessions.cancellation.moveOptions.query.mockResolvedValue({ ...none, ...why });
      queries.removeQueries({ queryKey: ['sessions'] });
      await inBothDirections(sheet, async (_rendered, direction) => {
        await fireEvent.press((await screen.findAllByRole('radio'))[0]!);
        expect(await screen.findByText(line(direction))).toBeTruthy();
        const send = screen.getByRole('button', {
          name: said(direction, 'session.cancellation.form.send'),
        });
        expect(send.props.accessibilityState).toMatchObject({ disabled: true });
      });
    }
  });
});

describe('the weekly change’s answer names the teacher’s city once (M11)', () => {
  const SLOT = { slotId: 'a', dayOfWeek: 6, startTimeLocal: '18:00', durationMinutes: 45 };
  const request = {
    id: 'r',
    enrollmentId: 'e',
    kind: 'swap',
    sentBy: 'teacher',
    state: 'open',
    replaced: SLOT,
    proposed: { ...SLOT, slotId: 'b', dayOfWeek: 0 },
    answerDueAt: LAPSE,
    pausedAt: null,
    graceEndsAt: NOW,
    createdAt: NOW,
    closedAt: null,
    proposedActive: true,
  } as unknown as TimeRequestView;
  const sheet = (zone: string) =>
    within(() => (
      <WeeklyAnswerSheet
        request={request}
        asked=""
        name="أحمد"
        zone={zone}
        clock={one}
        busy={false}
        failure={null}
        onAnswer={() => undefined}
        onClose={() => undefined}
      />
    ));

  it.each([
    [CAIRO, 1],
    [RIYADH, 0],
  ])('a student in %s: %i line', async (zone, lines) => {
    await inBothDirections(sheet(zone), (_rendered, direction) => {
      expect(
        screen.queryAllByText(
          said(direction, 'common.format.timeZone', { city: city(direction, RIYADH) }),
        ),
      ).toHaveLength(lines);
    });
  });
});
