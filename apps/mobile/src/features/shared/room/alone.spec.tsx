// 004:T109 (SRS DEC-189; FR-SESS-17 as amended; the owner's picture of 2026-12-23): what a party alone
// in the room reads, both roles, in both directions: until when to stay, that they have been counted
// once the server says so, or that they came too late; nothing with the counterparty there, once the
// two have met, nor over a connection's notice; and leaving before the moment asked first, by the bar
// and by the system's back. What counts is the server's: `attendance.rules.spec.ts`.
import type { MeOutput, SessionsGetOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';

import { renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import type { PartyRole } from '../../../lib/party';
import { resetCryption } from './__tests__/fake-frame-cryption';
import { resetEncryption } from './__tests__/fake-livekit-rn';
import {
  ConnectionQuality,
  type FakeRoom,
  resetRooms,
  RoomEvent,
  rooms,
} from './__tests__/fake-room';
import { CAIRO, grant, roomApi, session } from './__tests__/room-api';
import { inBothAppearances } from './__tests__/room-look';
import { aloneLineAt } from './alone';
import { RoomScreen, sessionQueryKey } from './index';

jest.mock('livekit-client', () => require('./__tests__/fake-room'));
jest.mock('@livekit/react-native', () => require('./__tests__/fake-livekit-rn'));
jest.mock('./frame-cryption', () => require('./__tests__/fake-frame-cryption'));
jest.mock('../../../lib/room-keep-alive', () => ({
  startRoomKeepAlive: jest.fn(() => Promise.resolve()),
  stopRoomKeepAlive: jest.fn(),
}));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(() => Promise.resolve()),
  deactivateKeepAwake: jest.fn(() => Promise.resolve()),
}));

let mockApi = roomApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
const mockBack = jest.fn();
/** The system's back as the navigator holds it: `repeat` goes on with it. */
let mockHeld: ((held: { readonly repeat: () => void }) => void) | undefined;
jest.mock('expo-router', () => ({
  router: { back: () => mockBack(), push: jest.fn() },
  useLocalSearchParams: () => ({ id: '0193a6f0-0000-7000-8000-0000000000c1' }),
  usePreventRemove: (on: boolean, held: (event: { readonly repeat: () => void }) => void) => {
    mockHeld = on ? held : undefined;
    return () => undefined;
  },
}));

type Attendance = NonNullable<SessionsGetOutput['attendance']>;
const START = Date.parse('2026-11-11T16:00:00.000Z');
const minute = (value: number) => START + value * 60_000;
/** The seeded 10 and 5 minutes: entering until 18:10 in Cairo, staying until 18:15. */
const attendance = (of: Partial<Attendance> = {}): Attendance => ({
  entryUntil: '2026-11-11T16:10:00.000Z',
  stayUntil: '2026-11-11T16:15:00.000Z',
  enteredInTime: false,
  stayed: false,
  met: false,
  ...of,
});

describe('aloneLineAt', () => {
  const STAY = { kind: 'stay', until: '2026-11-11T16:15:00.000Z' };
  const LATE = { kind: 'late', entryUntil: '2026-11-11T16:10:00.000Z' };
  const MAY_NOT = { kind: 'mayNotCount' };
  it.each([
    ['in the room since the start', {}, 0, 2, STAY],
    ['since the window’s last second', {}, 10, 11, STAY],
    ['a second before the moment', {}, 0, 15 - 1 / 60, STAY],
    ['the moment itself, before the server has said it', {}, 0, 15, undefined],
    [
      'the server says they were there',
      { enteredInTime: true, stayed: true },
      0,
      15,
      { kind: 'counted' },
    ],
    ['came after the window', {}, 10 + 1 / 60, 11, LATE],
    ['came after the window, past the moment', {}, 12, 20, LATE],
    // 004:T110 (SRS DEC-193): minute 15 is the last entry that can hold the session with the other.
    ['in by minute 15, alone', { countsIfMet: false }, 15, 16, LATE],
    ['in past it, as this phone alone knows', { countsIfMet: false }, 15 + 1 / 60, 16, MAY_NOT],
    ['back past it, in by it before', { countsIfMet: true }, 20, 21, LATE],
    ['in past it, the two having met', { countsIfMet: false, met: true }, 16, 17, MAY_NOT],
    ['in past it, an older server', {}, 16, 17, LATE],
    ['came in time, joined again after the window', { enteredInTime: true }, 12, 13, STAY],
    ['came in time, gone at the moment and back', { enteredInTime: true }, 20, 21, undefined],
    ['the two have met', { enteredInTime: true, met: true }, 0, 5, undefined],
    [
      'met, and there at the moment',
      { enteredInTime: true, stayed: true, met: true },
      0,
      20,
      undefined,
    ],
  ] as const)('%s', (_name, of, since, now, line) => {
    expect(aloneLineAt(attendance(of), minute(since), minute(now))).toEqual(line);
  });
});

const said = (direction: Direction, key: MessageKey, values?: Record<string, string | number>) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);
let gender: 'male' | 'female' = 'male';
let role: PartyRole = 'teacher';
let queries: QueryClient;
const ui = (): ReactElement => {
  queries.setQueryData(ME_QUERY_KEY, {
    userId: '0193a6f0-0000-7000-8000-000000000002',
    timezone: CAIRO,
    gender,
  } as MeOutput);
  return (
    <QueryClientProvider client={queries}>
      <RoomScreen counterpartyRole={role} onEnded={() => undefined} />
    </QueryClientProvider>
  );
};
const waiting = (direction: Direction) =>
  said(direction, 'session.room.waitingForCounterparty', { role, gender });
const clock = (direction: Direction, minutes: '10' | '15') =>
  direction === 'rtl' ? `6:${minutes} م` : `6:${minutes} PM`;
const stay = (direction: Direction) =>
  said(direction, 'session.room.alone.stay', { time: clock(direction, '15'), role, gender });
const late = (direction: Direction) =>
  said(direction, 'session.room.alone.late', { time: clock(direction, '10'), role, gender });
const leaveLine = (direction: Direction) =>
  said(direction, 'session.room.alone.leave.line', { time: clock(direction, '15'), role, gender });
const counted = (direction: Direction) => said(direction, 'session.room.alone.counted');
const mayNotCount = (direction: Direction) => said(direction, 'session.room.alone.mayNotCount');
const title = (direction: Direction) => said(direction, 'session.room.alone.leave.title');

const room = (): FakeRoom => {
  const last = rooms.at(-1);
  if (last === undefined) throw new Error('no room was made');
  return last;
};
async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}
const inRoom = async (change: () => void) => {
  await act(async () => {
    change();
    await Promise.resolve();
  });
};
const press = async (key: MessageKey) =>
  fireEvent.press(screen.getByRole('button', { name: said('rtl', key) }));
const answers = (of: Partial<Attendance> = {}) =>
  mockApi.sessions.get.query.mockResolvedValue(session({ attendance: attendance(of) }));
/** The session read again, as a live signal makes the open screen do. */
const readAgain = async () => {
  await act(async () => {
    await queries.invalidateQueries({ queryKey: sessionQueryKey(session().sessionId) });
  });
};
const at = (value: number) => jest.setSystemTime(minute(value));

beforeEach(() => {
  jest.useFakeTimers({ now: minute(2) });
  gender = 'male';
  role = 'teacher';
  mockApi = roomApi();
  answers();
  mockApi.sessions.join.mutate.mockResolvedValue(grant());
  mockBack.mockReset();
  mockHeld = undefined;
  resetRooms();
  resetEncryption();
  resetCryption();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(36);
  jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
});

afterEach(() => {
  queries.clear();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('the line of a party alone in the room (T109)', () => {
  it('says until when to stay, by the role and the gender of the one awaited, in both directions', async () => {
    for (const [each, of] of [
      ['teacher', 'male'],
      ['teacher', 'female'],
      ['student', 'male'],
      ['student', 'female'],
    ] as const) {
      role = each;
      gender = of;
      await inBothAppearances(ui, async (direction) => {
        await screen.findByText(waiting(direction));
        expect(screen.getByText(stay(direction))).toBeTruthy();
      });
    }
  });

  it('reads the session again at the moment, and says «counted» only from the server', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(stay('rtl'));
    const reads = mockApi.sessions.get.query.mock.calls.length;
    answers({ enteredInTime: true });
    await advance(13 * 60_000);
    // The phone's clock came first: the server has not reached the moment yet.
    expect(mockApi.sessions.get.query.mock.calls.length).toBe(reads + 1);
    expect(screen.queryByText(stay('rtl'))).toBeNull();
    expect(screen.queryByText(counted('rtl'))).toBeNull();
    answers({ enteredInTime: true, stayed: true });
    await advance(30_000);
    expect(screen.getByText(counted('rtl'))).toBeTruthy();
    await advance(5 * 60_000);
    expect(mockApi.sessions.get.query.mock.calls.length).toBe(reads + 2);
  });

  it('says to one who came after the window that they came late, and asks nothing', async () => {
    at(12);
    await renderIn('rtl', ui());
    await screen.findByText(late('rtl'));
    await press('session.room.bar.leave');
    await advance(0);
    expect(screen.queryByText(title('rtl'))).toBeNull();
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  // 004:T110 (SRS DEC-193): the one line of whoever entered after minute 15, both roles.
  it('says to one who entered after minute 15 that the session may not be counted, alone or with the other', async () => {
    at(16);
    answers({ countsIfMet: false });
    for (const each of ['teacher', 'student'] as const) {
      role = each;
      await inBothAppearances(ui, async (direction) => {
        await screen.findByText(mayNotCount(direction));
        expect(screen.queryByText(late(direction))).toBeNull();
        await inRoom(() => room().join('other', {}));
        expect(screen.getByText(mayNotCount(direction))).toBeTruthy();
        await inRoom(() => {
          room().emit(
            RoomEvent.ConnectionQualityChanged,
            ConnectionQuality.Poor,
            room().localParticipant,
          );
        });
        expect(screen.queryByText(mayNotCount(direction))).toBeNull();
      });
    }
  });

  it('is told nothing of it who entered by minute 15 and came back, nor whom they joined', async () => {
    at(16);
    answers({ enteredInTime: false, countsIfMet: true });
    await renderIn('rtl', ui());
    await screen.findByText(late('rtl'));
    expect(screen.queryByText(mayNotCount('rtl'))).toBeNull();
    await inRoom(() => room().join('other', {}));
    expect(screen.queryByText(mayNotCount('rtl'))).toBeNull();
  });

  it('asks the server again where the session was read before minute 15, and says nothing until then', async () => {
    const connecting: { go?: () => void } = {};
    at(14);
    answers({ countsIfMet: false });
    mockApi.sessions.join.mutate.mockImplementation(
      () =>
        new Promise((resolve) => {
          connecting.go = () => resolve(grant());
        }),
    );
    await renderIn('rtl', ui());
    await advance(0);
    const reads = mockApi.sessions.get.query.mock.calls.length;
    at(16);
    // They had been in it from another phone by minute 15: the record says so when it is read again.
    answers({ countsIfMet: true });
    connecting.go?.();
    await advance(0);
    await advance(1_000);
    expect(mockApi.sessions.get.query.mock.calls.length).toBe(reads + 1);
    expect(screen.queryByText(mayNotCount('rtl'))).toBeNull();
    expect(await screen.findByText(late('rtl'))).toBeTruthy();
  });

  it('is gone with the counterparty there, and after they left until the session says the two had not met', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(stay('rtl'));
    await inRoom(() => room().join('other', {}));
    expect(screen.queryByText(stay('rtl'))).toBeNull();
    await advance(20_000);
    await inRoom(() => room().leave('other'));
    expect(screen.queryByText(stay('rtl'))).toBeNull();
    answers({ enteredInTime: true });
    await advance(1_000);
    await readAgain();
    expect(await screen.findByText(stay('rtl'))).toBeTruthy();
    // Together again, long enough: nothing to say any more.
    await inRoom(() => room().join('other', {}));
    await advance(90_000);
    await inRoom(() => room().leave('other'));
    answers({ enteredInTime: true, met: true });
    await advance(1_000);
    await readAgain();
    await advance(0);
    expect(screen.queryByText(stay('rtl'))).toBeNull();
    await press('session.room.bar.leave');
    await advance(0);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('gives way to the connection’s notice', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(stay('rtl'));
    await inRoom(() => {
      room().emit(
        RoomEvent.ConnectionQualityChanged,
        ConnectionQuality.Poor,
        room().localParticipant,
      );
    });
    expect(screen.queryByText(stay('rtl'))).toBeNull();
    expect(screen.getByText(said('rtl', 'session.room.poorConnection'))).toBeTruthy();
  });

  it('says nothing where the session answers no attendance (an older server)', async () => {
    mockApi.sessions.get.query.mockResolvedValue(session());
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    expect(screen.queryByText(stay('rtl'))).toBeNull();
    await press('session.room.bar.leave');
    await advance(0);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});

describe('leaving while alone, before the moment (T109)', () => {
  it('asks first, saying what each role loses, and staying closes it', async () => {
    for (const [each, of] of [
      ['student', 'male'],
      ['student', 'female'],
      ['teacher', 'male'],
      ['teacher', 'female'],
    ] as const) {
      role = each;
      gender = of;
      const rendered = await renderIn('rtl', ui());
      await screen.findByText(stay('rtl'));
      await press('session.room.bar.leave');
      expect(screen.getByText(title('rtl'))).toBeTruthy();
      expect(screen.getByText(leaveLine('rtl'))).toBeTruthy();
      await press('session.room.alone.leave.stay');
      await advance(1_000);
      expect(screen.queryByText(leaveLine('rtl'))).toBeNull();
      expect(mockBack).not.toHaveBeenCalled();
      expect(room().disconnect).not.toHaveBeenCalled();
      await rendered.unmount();
      queries.clear();
    }
  });

  it('leaves on the second yes, once', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(stay('rtl'));
    await press('session.room.bar.leave');
    const leaves = screen.getAllByRole('button', { name: said('rtl', 'session.room.bar.leave') });
    await fireEvent.press(leaves.at(-1) as (typeof leaves)[number]);
    await advance(0);
    expect(room().disconnect).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('asks at the system’s back too, and going on repeats that back', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(stay('rtl'));
    const repeat = jest.fn();
    await act(async () => mockHeld?.({ repeat }));
    expect(screen.getByText(title('rtl'))).toBeTruthy();
    expect(repeat).not.toHaveBeenCalled();
    const leaves = screen.getAllByRole('button', { name: said('rtl', 'session.room.bar.leave') });
    await fireEvent.press(leaves.at(-1) as (typeof leaves)[number]);
    await advance(0);
    expect(repeat).toHaveBeenCalledTimes(1);
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('closes by itself when the counterparty joins, and does not open again by itself', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(stay('rtl'));
    await press('session.room.bar.leave');
    expect(screen.getByText(title('rtl'))).toBeTruthy();
    await inRoom(() => room().join('other', {}));
    await advance(1_000);
    expect(screen.queryByText(leaveLine('rtl'))).toBeNull();
    await inRoom(() => room().leave('other'));
    answers({ enteredInTime: true });
    await advance(1_000);
    await readAgain();
    await screen.findByText(stay('rtl'));
    expect(screen.queryByText(leaveLine('rtl'))).toBeNull();
  });
});
