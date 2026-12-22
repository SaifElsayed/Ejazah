// 002:T241 (diff C G3 to G11; frames st84 to st98, te0, te1; the owner's round 1, 10 and 12): the room
// as the frames draw it, for both roles, in Arabic and English, always on the dark tokens (SRS
// DEC-144): the bar of five captioned round buttons with leaving among them; the own tile swapped by
// a tap on it, its red mark while muted; the counterparty's camera off said under their name; the
// two shares with the counterparty's tile in the corner; one dark notice at the stage's foot, the
// stage faded while reconnecting; the state heroes with a primary action; FR-500's warning as a
// sheet; and the unread dot, for a message that came while the chat's sheet was closed. The SDK and
// the leaving's own rules are `room.spec.tsx`'s.
import type { ChatMessage, MeOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';

import { colour, nodesOf, renderIn, styleOf } from '../../../design/primitives/__tests__/harness';
import { tokens } from '../../../design/tokens';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { handChatEvent } from '../../../lib/live-channel';
import type { PartyRole } from '../../../lib/party';
import { apiError } from '../__tests__/api-double';
import { initialsOf } from '../account';
import { resetCryption } from './__tests__/fake-frame-cryption';
import { everyKeyProvider, resetEncryption } from './__tests__/fake-livekit-rn';
import {
  ConnectionQuality,
  DisconnectReason,
  FakeRemotePublication,
  type FakeRoom,
  resetRooms,
  RoomEvent,
  rooms,
  Track,
} from './__tests__/fake-room';
import { CAIRO, ENROLLMENT_ID, grant, roomApi, session } from './__tests__/room-api';
import { inBothAppearances } from './__tests__/room-look';
import { RoomScreen } from './index';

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
jest.mock('expo-router', () => ({
  router: { back: () => mockBack(), push: jest.fn() },
  useLocalSearchParams: () => ({ id: '0193a6f0-0000-7000-8000-0000000000c1' }),
  usePreventRemove: () => () => undefined,
}));

const NAME = 'يوسف أحمد';
const said = (direction: Direction, key: MessageKey, values?: Record<string, string | number>) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);
const button = (direction: Direction, key: MessageKey) =>
  screen.getByRole('button', { name: said(direction, key) });
const press = async (direction: Direction, key: MessageKey) =>
  fireEvent.press(button(direction, key));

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

async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}
const room = (): FakeRoom => {
  const last = rooms.at(-1);
  if (last === undefined) throw new Error('no room was made');
  return last;
};
const emit = async (event: string, ...args: unknown[]) => {
  await act(async () => {
    room().emit(event, ...args);
    await Promise.resolve();
  });
};
/** The counterparty in the room, publishing `sources`. */
async function counterpartyWith(...sources: string[]) {
  await act(async () => {
    room().join(
      'other',
      Object.fromEntries(
        sources.map((source) => [source, new FakeRemotePublication(source, true)]),
      ),
    );
    await Promise.resolve();
  });
}
const stage = () => screen.getByTestId('room-stage');

let request: jest.SpiedFunction<typeof PermissionsAndroid.request>;

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-11-11T16:00:00.000Z') });
  gender = 'male';
  role = 'teacher';
  mockApi = roomApi();
  mockApi.sessions.get.query.mockResolvedValue(session());
  mockApi.sessions.join.mutate.mockResolvedValue(grant());
  mockBack.mockReset();
  resetRooms();
  resetEncryption();
  resetCryption();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(36);
  request = jest
    .spyOn(PermissionsAndroid, 'request')
    .mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
});

afterEach(() => {
  queries.clear();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('the call bar (st84, te0; G3)', () => {
  it('draws five round captioned buttons in the frame’s order, leaving the last, in both directions', async () => {
    for (const each of ['teacher', 'student'] as const) {
      role = each;
      await inBothAppearances(ui, async (direction) => {
        await screen.findByText(waiting(direction));
        const captions = (
          [
            'session.room.bar.microphone',
            'session.room.bar.cameraOff',
            'session.room.shareScreen',
            'session.room.a11y.chat',
            'session.room.bar.leave',
          ] as const
        ).map((key) => said(direction, key));
        const bar = within(screen.getByTestId('room-bar'));
        expect(
          bar.getAllByRole('button').map((one) => one.props.accessibilityLabel as string),
        ).toEqual(captions);
        for (const caption of captions) expect(bar.getByText(caption)).toBeTruthy();
      });
    }
  });

  it('inverts the microphone and the camera while off, and turns the share green while on', async () => {
    const rendered = await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    const circles = () =>
      nodesOf(rendered)
        .filter(
          (node) =>
            styleOf(node)['width'] === tokens.size.call &&
            styleOf(node)['borderRadius'] === tokens.radius.full,
        )
        .map((node) => styleOf(node)['backgroundColor'])
        // The stage's avatar is as wide; the bar's five are the last.
        .slice(-5);
    const dark = (token: Parameters<typeof colour>[1]) => colour('dark', token);
    const normal = dark('surface-strong');
    expect(circles()).toEqual([normal, dark('text'), normal, normal, dark('danger')]);
    await press('rtl', 'session.room.bar.microphone');
    await press('rtl', 'session.room.bar.cameraOff');
    await advance(0);
    expect(circles()).toEqual([dark('text'), normal, normal, normal, dark('danger')]);
    expect(button('rtl', 'session.room.bar.muted')).toBeTruthy();
    expect(button('rtl', 'session.room.bar.camera')).toBeTruthy();
    await press('rtl', 'session.room.shareScreen');
    await press('rtl', 'common.action.continue');
    await advance(0);
    expect(circles()[2]).toBe(dark('primary'));
    expect(button('rtl', 'session.room.stopSharing')).toBeTruthy();
  });

  it('says the audio and leaves from the bar once, closing the room first', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await press('rtl', 'session.room.bar.leave');
    await press('rtl', 'session.room.bar.leave');
    await advance(0);
    expect(room().disconnect).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});

describe('the stage (st84 to st86, st93, te1; G3, G4, G8)', () => {
  it('swaps by a tap on the whole tile, which carries the red mark while the microphone is off', async () => {
    for (const direction of ['rtl', 'ltr'] as const) {
      const rendered = await renderIn(direction, ui());
      await screen.findByText(waiting(direction));
      await counterpartyWith(Track.Source.Camera);
      await press(direction, 'session.room.bar.cameraOff');
      await advance(0);
      const tile = screen.getByRole('button', { name: said(direction, 'session.room.swap') });
      expect(tile.props['testID']).toBe('room-self-tile');
      expect(within(tile).queryByRole('button')).toBeNull();
      expect(screen.queryByTestId('room-tile-muted')).toBeNull();
      await press(direction, 'session.room.bar.microphone');
      await advance(0);
      const mark = within(screen.getByTestId('room-self-tile')).getByTestId('room-tile-muted');
      expect(styleOf(mark)['backgroundColor']).toBe(colour('dark', 'danger'));
      await fireEvent.press(screen.getByTestId('room-self-tile'));
      expect(
        within(screen.getByTestId('room-self-tile')).getByTestId('video:other:camera'),
      ).toBeTruthy();
      // Swapped, the tile is the counterparty's: the mark is the own tile's alone.
      expect(screen.queryByTestId('room-tile-muted')).toBeNull();
      await rendered.unmount();
    }
  });

  it('says the counterparty’s camera is off under their name, and nothing of it once it is on', async () => {
    for (const direction of ['rtl', 'ltr'] as const) {
      const rendered = await renderIn(direction, ui());
      await screen.findByText(waiting(direction));
      expect(
        within(stage()).queryByText(said(direction, 'session.room.counterpartyCameraOff')),
      ).toBeNull();
      await counterpartyWith();
      expect(
        within(stage()).getByText(said(direction, 'session.room.counterpartyCameraOff')),
      ).toBeTruthy();
      await counterpartyWith(Track.Source.Camera);
      expect(
        within(stage()).queryByText(said(direction, 'session.room.counterpartyCameraOff')),
      ).toBeNull();
      await rendered.unmount();
    }
  });

  it('names the counterparty above the waiting line, the teacher titled by gender', async () => {
    const cases = [
      ['teacher', 'male', 'الشيخ يوسف أحمد'],
      ['teacher', 'female', 'المعلمة يوسف أحمد'],
      ['student', 'male', NAME],
    ] as const;
    for (const [who, as, name] of cases) {
      role = who;
      gender = as;
      const rendered = await renderIn('rtl', ui());
      await screen.findByText(waiting('rtl'));
      const drawn = translate('ar', 'common.party.titled', { gender: as, name: NAME });
      expect(within(stage()).getByText(who === 'teacher' ? drawn : name)).toBeTruthy();
      await rendered.unmount();
    }
  });

  it('puts the clock before the end’s warning only', async () => {
    const config = await mockApi.value.client.publicConfig();
    mockApi.value.client.publicConfig.mockResolvedValue({ ...config, roomEndWarningMinutes: 5 });
    jest.setSystemTime(new Date('2026-11-11T16:39:59.000Z'));
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    expect(screen.queryByTestId('room-warning-clock')).toBeNull();
    await advance(1_000);
    expect(screen.getByTestId('room-warning-clock')).toBeTruthy();
  });
});

describe('the shares (st87, st88, st90; G5, G6, G7)', () => {
  it('warns in a sheet, and closing it any way is a cancel', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await press('rtl', 'session.room.shareScreen');
    expect(screen.getByText(said('rtl', 'session.room.screenShare.warning'))).toBeTruthy();
    // The sheet's own close (its header's ✕), as its scrim and its pull.
    await press('rtl', 'common.a11y.close');
    expect(screen.queryByText(said('rtl', 'session.room.screenShare.warning'))).toBeNull();
    expect(room().localParticipant.createScreenTracks).not.toHaveBeenCalled();
    await press('rtl', 'session.room.shareScreen');
    expect(button('rtl', 'common.action.cancel')).toBeTruthy();
    await press('rtl', 'common.action.continue');
    await advance(0);
    expect(room().localParticipant.createScreenTracks).toHaveBeenCalledTimes(1);
  });

  it('while sharing: who sees it, the counterparty’s tile, and one stop, the bar’s', async () => {
    const line = {
      teacher: {
        male: 'يرى الشيخ كل ما يظهر على شاشتك، ومنها الإشعارات.',
        female: 'ترى المعلمة كل ما يظهر على شاشتك، ومنها الإشعارات.',
      },
      student: {
        male: 'يرى الطالب كل ما يظهر على شاشتك، ومنها الإشعارات.',
        female: 'ترى الطالبة كل ما يظهر على شاشتك، ومنها الإشعارات.',
      },
    } as const;
    for (const who of ['teacher', 'student'] as const) {
      for (const as of ['male', 'female'] as const) {
        role = who;
        gender = as;
        const rendered = await renderIn('rtl', ui());
        await screen.findByText(waiting('rtl'));
        await counterpartyWith();
        await press('rtl', 'session.room.bar.cameraOff');
        await press('rtl', 'session.room.shareScreen');
        await press('rtl', 'common.action.continue');
        await advance(0);
        expect(screen.getByText('أنت تشارك شاشتك')).toBeTruthy();
        expect(screen.getByText(line[who][as])).toBeTruthy();
        // The corner is the counterparty's: initials with their camera off; the own video is not drawn.
        expect(
          within(screen.getByTestId('room-counterparty-tile')).getByText(initialsOf(NAME)),
        ).toBeTruthy();
        expect(screen.queryByTestId('room-self-tile')).toBeNull();
        expect(
          screen.getAllByRole('button', { name: said('rtl', 'session.room.stopSharing') }),
        ).toHaveLength(1);
        await rendered.unmount();
      }
    }
  });

  it('while they share: the tag naming who, and their camera in the corner', async () => {
    const tag = {
      teacher: { male: 'الشيخ يشارك شاشته', female: 'المعلمة تشارك شاشتها' },
      student: { male: 'الطالب يشارك شاشته', female: 'الطالبة تشارك شاشتها' },
    } as const;
    for (const who of ['teacher', 'student'] as const) {
      for (const as of ['male', 'female'] as const) {
        role = who;
        gender = as;
        const rendered = await renderIn('rtl', ui());
        await screen.findByText(waiting('rtl'));
        await counterpartyWith(Track.Source.Camera, Track.Source.ScreenShare);
        expect(within(stage()).getByTestId('video:other:screen_share')).toBeTruthy();
        expect(screen.getByText(tag[who][as])).toBeTruthy();
        expect(
          within(screen.getByTestId('room-counterparty-tile')).getByTestId('video:other:camera'),
        ).toBeTruthy();
        await rendered.unmount();
      }
    }
  });
});

describe('the notices (st94 to st96; G9)', () => {
  /** The dark notice's own box, at the stage's foot. */
  const notice = () => {
    const box = within(stage()).getByTestId('room-notice');
    return within(box);
  };

  it('says each at the stage’s foot, the stage faded only while reconnecting', async () => {
    for (const direction of ['rtl', 'ltr'] as const) {
      const rendered = await renderIn(direction, ui());
      await screen.findByText(waiting(direction));
      const faded = () => styleOf(screen.getByTestId('room-stage-content'))['opacity'];
      expect(faded()).toBeUndefined();
      await emit(
        RoomEvent.ConnectionQualityChanged,
        ConnectionQuality.Poor,
        room().localParticipant,
      );
      expect(notice().getByText(said(direction, 'session.room.poorConnection'))).toBeTruthy();
      expect(faded()).toBeUndefined();
      await emit(RoomEvent.Reconnecting);
      expect(notice().getByText(said(direction, 'session.room.reconnecting'))).toBeTruthy();
      // One notice at a time: reconnecting over the weak connection.
      expect(screen.queryByText(said(direction, 'session.room.poorConnection'))).toBeNull();
      expect(faded()).toBeLessThan(1);
      await emit(RoomEvent.Reconnected);
      expect(faded()).toBeUndefined();
      await rendered.unmount();
    }
  });

  it('opens the settings from the camera’s notice', async () => {
    request.mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await press('rtl', 'session.room.bar.cameraOff');
    await advance(0);
    expect(notice().getByText(said('rtl', 'session.room.cameraDenied'))).toBeTruthy();
    expect(
      notice().getByRole('button', {
        name: said('rtl', 'session.pre.permission.openSettings'),
      }),
    ).toBeTruthy();
  });
});

describe('another device and a failed join (st97, st98; G10, G11)', () => {
  it('says what joining from here does, the leave alone in the bar', async () => {
    await inBothAppearances(ui, async (direction) => {
      await screen.findByText(waiting(direction));
      await emit(RoomEvent.Disconnected, DisconnectReason.DUPLICATE_IDENTITY);
      expect(screen.getByText(said(direction, 'session.room.anotherDevice.message'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'session.room.anotherDevice.line'))).toBeTruthy();
      expect(button(direction, 'session.room.anotherDevice.action')).toBeTruthy();
      expect(within(screen.getByTestId('room-bar')).getAllByRole('button')).toHaveLength(1);
      expect(button(direction, 'session.room.bar.leave')).toBeTruthy();
    });
    expect(said('rtl', 'session.room.anotherDevice.line')).toBe(
      'تكمل الحلقة على الجهاز الآخر، وإن دخلت من هنا تخرج منه.',
    );
  });

  it('says why a failed join failed and what to do, a retry primary; a limit’s wait in its place', async () => {
    mockApi.sessions.join.mutate.mockRejectedValue(new Error('offline'));
    let rendered = await renderIn('rtl', ui());
    expect(await screen.findByText('تعذّر الاتصال بالحلقة من هذا الجهاز')).toBeTruthy();
    expect(screen.getByText('تأكد من اتصالك بالإنترنت، ثم حاول مرة أخرى.')).toBeTruthy();
    const retry = button('rtl', 'common.action.retry');
    expect(styleOf(retry)['backgroundColor']).toBe(colour('dark', 'primary'));
    await rendered.unmount();

    mockApi.sessions.join.mutate.mockRejectedValue(
      apiError('RATE_LIMITED', [{ path: 'retryAfterSeconds', code: '61' }]),
    );
    rendered = await renderIn('rtl', ui());
    expect(
      await screen.findByText(said('rtl', 'common.state.rateLimitedIn', { count: 2 })),
    ).toBeTruthy();
    expect(screen.getByText(said('rtl', 'session.room.connectFailed'))).toBeTruthy();
    expect(screen.queryByText(said('rtl', 'session.room.connectFailedLine'))).toBeNull();
    await rendered.unmount();
  });

  it('says the same of a phone that could not start, with no retry (it tries no more, 004:T084)', async () => {
    everyKeyProvider((made) => made.setSharedKey.mockRejectedValue(new Error('no cryptor')));
    await renderIn('rtl', ui());
    expect(await screen.findByText(said('rtl', 'session.room.connectFailed'))).toBeTruthy();
    expect(screen.getByText(said('rtl', 'session.room.connectFailedLine'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: said('rtl', 'common.action.retry') })).toBeNull();
  });
});

describe('the unread dot on «المحادثة» (round 1, 12)', () => {
  const message = (last: string, of: Partial<ChatMessage> = {}): ChatMessage => ({
    messageId: `0193a6f0-0000-7000-8000-0000000000${last}`,
    mine: false,
    body: `رسالة ${last}`,
    sentAt: `2026-11-11T15:00:${last}.000Z`,
    purged: false,
    ...of,
  });
  let listed: ChatMessage[] = [];
  const list = jest.fn(async (_input: unknown) => ({ messages: listed }));
  const arrive = async (one: ChatMessage, enrollmentId = ENROLLMENT_ID) => {
    listed = [one, ...listed];
    await act(async () => {
      handChatEvent({ type: 'chat', enrollmentId, message: one });
      await jest.advanceTimersByTimeAsync(0);
    });
  };
  const dots = (rendered: Awaited<ReturnType<typeof renderIn>>) =>
    nodesOf(rendered).filter(
      (node) =>
        styleOf(node)['width'] === tokens.size.dot &&
        styleOf(node)['backgroundColor'] === colour('dark', 'accent'),
    ).length;

  beforeEach(() => {
    listed = [message('10')];
    list.mockClear();
    Object.assign(mockApi.api, {
      chat: {
        list: { query: list },
        send: { mutate: jest.fn() },
        attachmentLink: { query: jest.fn() },
        block: { mutate: jest.fn() },
        unblock: { mutate: jest.fn() },
      },
    });
  });

  it('appears on a message while the sheet is closed, and clears on opening it', async () => {
    for (const direction of ['rtl', 'ltr'] as const) {
      listed = [message('10')];
      queries.removeQueries({ queryKey: ['chat'] });
      const rendered = await renderIn(direction, ui());
      await screen.findByText(waiting(direction));
      await advance(0);
      // What was there on entering the room is not new.
      expect(dots(rendered)).toBe(0);
      await arrive(message('20'));
      expect(dots(rendered)).toBe(1);
      await press(direction, 'session.room.a11y.chat');
      await advance(0);
      expect(dots(rendered)).toBe(0);
      // One that comes while the sheet is open is read there.
      await arrive(message('30'));
      expect(await screen.findByText('رسالة 30')).toBeTruthy();
      await press(direction, 'common.a11y.close');
      await advance(0);
      expect(dots(rendered)).toBe(0);
      await arrive(message('40'));
      expect(dots(rendered)).toBe(1);
      await rendered.unmount();
    }
  });

  it('appears from the list read again (the channel’s restart), as an event is not replayed', async () => {
    const rendered = await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await advance(0);
    listed = [message('50'), ...listed];
    await act(async () => {
      await queries.invalidateQueries({ queryKey: ['chat', 'first'] });
    });
    await advance(0);
    expect(dots(rendered)).toBe(1);
  });

  it('says nothing of the person’s own message, another chat’s, or a list that failed', async () => {
    const rendered = await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await advance(0);
    await arrive(message('20', { mine: true }));
    expect(dots(rendered)).toBe(0);
    await act(async () => {
      handChatEvent({
        type: 'chat',
        enrollmentId: '0193a6f0-0000-7000-8000-0000000000e9',
        message: message('30'),
      });
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(dots(rendered)).toBe(0);
    await rendered.unmount();
    queries.removeQueries({ queryKey: ['chat'] });
    list.mockRejectedValueOnce(new Error('offline'));
    const again = await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await advance(0);
    expect(dots(again)).toBe(0);
  });
});
