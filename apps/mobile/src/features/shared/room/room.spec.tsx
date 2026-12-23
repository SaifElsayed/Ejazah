// T019 of specs/004-sessions (FR-433, FR-435, FR-436, FR-500; US1 acceptance 5 and 6; research
// R-316; the notes under T019): the room, in Arabic and English, with the SDK mocked. It starts the
// audio session, asks `sessions.join` for the address and the token, connects with them and turns
// the microphone on: audio in every session. The camera and the screen share are each the
// participant's own choice, off until turned on, and nothing about them goes to the API; before the
// whole screen is shared FR-500's warning comes every time, and a cancel starts nothing. A dropped
// connection is the SDK's to rejoin; a lost room is asked of `sessions.join` again after 2, 4, 8
// and 16 s, then every 30 s, until a final refusal or the scheduled end. Leaving disconnects, then
// stops the audio session.
import type { MeOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AudioSession } from '@livekit/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import type { ReactElement } from 'react';
import { Linking, PermissionsAndroid, Platform } from 'react-native';

import { expectTokenColours, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatCountdown } from '../../../lib/formatters';
import { startRoomKeepAlive, stopRoomKeepAlive } from '../../../lib/room-keep-alive';
import { apiError } from '../__tests__/api-double';
import { report, resetCryption, watchers } from './__tests__/fake-frame-cryption';
import {
  everyKeyProvider,
  FakeE2EEManager,
  type FakeKeyProvider,
  keyProviders,
  nextKeyProvider,
  resetEncryption,
  RNKeyProvider,
} from './__tests__/fake-livekit-rn';
import {
  ConnectionQuality,
  DisconnectReason,
  everyRoom,
  FakeRemotePublication,
  FakeRoom,
  type FakeScreenTrack,
  resetRooms,
  Room,
  RoomEvent,
  rooms,
  Track,
} from './__tests__/fake-room';
import { inBothAppearances } from './__tests__/room-look';
import { CAIRO, ENROLLMENT_ID, grant, roomApi, SESSION_ID, session } from './__tests__/room-api';
import { RoomScreen } from './index';

jest.mock('livekit-client', () => require('./__tests__/fake-room'));
jest.mock('@livekit/react-native', () => require('./__tests__/fake-livekit-rn'));
// 004:T084: the frame cryptors' reports, and the device's secure store (the key is never in it).
jest.mock('./frame-cryption', () => require('./__tests__/fake-frame-cryption'));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
  getItemAsync: jest.fn(() => Promise.resolve(null)),
  setItemAsync: jest.fn(() => Promise.resolve()),
  deleteItemAsync: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../../lib/room-keep-alive', () => ({
  startRoomKeepAlive: jest.fn(() => Promise.resolve()),
  stopRoomKeepAlive: jest.fn(),
}));
// 004:T104: the screen kept on in the room.
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(() => Promise.resolve()),
  deactivateKeepAwake: jest.fn(() => Promise.resolve()),
}));

let mockApi = roomApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockBack = jest.fn();
/** 004:T093 (Q-C3 (b)): any route the room pushes; the chat opens in a sheet over it, so none. */
const mockPush = jest.fn();
/** What the screen last asked of the navigator's removal prevention: the system's back (T019 (a)). */
let mockPreventRemove: {
  readonly prevent: boolean;
  readonly callback?: (blocked: { data: { action: unknown }; repeat: () => void }) => void;
} = { prevent: false };
jest.mock('expo-router', () => ({
  router: { back: () => mockBack(), push: (route: unknown) => mockPush(route) },
  useLocalSearchParams: () => ({ id: '0193a6f0-0000-7000-8000-0000000000c1' }),
  usePreventRemove: (
    prevent: boolean,
    callback?: (blocked: { data: { action: unknown }; repeat: () => void }) => void,
  ) => {
    mockPreventRemove = callback === undefined ? { prevent } : { prevent, callback };
    return () => undefined;
  },
}));

const startAudio = AudioSession.startAudioSession as unknown as jest.Mock;
const stopAudio = AudioSession.stopAudioSession as unknown as jest.Mock;
const getOutputs = AudioSession.getAudioOutputs as unknown as jest.Mock<() => Promise<string[]>>;
const selectOutput = AudioSession.selectAudioOutput as unknown as jest.Mock;
const join = () => mockApi.sessions.join.mutate;
const startKeepAlive = startRoomKeepAlive as unknown as jest.Mock<
  (...args: unknown[]) => Promise<void>
>;
const stopKeepAlive = stopRoomKeepAlive as unknown as jest.Mock;
const keepAwake = activateKeepAwakeAsync as unknown as jest.Mock;
const letSleep = deactivateKeepAwake as unknown as jest.Mock;

/** The session's start; it ends at 16:45. */
const START = '2026-11-11T16:00:00.000Z';
const WARNING =
  'إذا شاركت الشاشة كاملة، سيرى الطرف الآخر كل ما يظهر عليها، بما في ذلك الإشعارات. أغلق ما لا تريد مشاركته قبل المتابعة.';

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: Record<string, string | number>) =>
  translate(localeOf(direction), key, values);
const press = async (direction: Direction, key: MessageKey) =>
  fireEvent.press(screen.getByRole('button', { name: said(direction, key) }));

const me = { userId: '0193a6f0-0000-7000-8000-000000000002', timezone: CAIRO } as MeOutput;

let queries: QueryClient;
/** 004:T093 (Q-C4 (a)): the role's past-session screen, opened once the room has ended. */
const openEnded = jest.fn<(ended: { enrollmentId: string; sessionId: string }) => void>();
const ui = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <RoomScreen counterpartyRole="teacher" onEnded={openEnded} />
  </QueryClientProvider>
);

/** 004:T093 (rule d; Q2 (أ)): the waiting line names the teacher by the role, «الشيخ» for a male viewer. */
const waiting = (direction: Direction) =>
  said(direction, 'session.room.waitingForCounterparty', { role: 'teacher', gender: 'male' });

/** Runs the pending effects and the timers of `ms` milliseconds. */
async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

/** The room the screen holds now. */
const room = (): FakeRoom => {
  const last = rooms.at(-1);
  if (last === undefined) throw new Error('no room was made');
  return last;
};

/** A promise a spec settles by hand. */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve: (value: T) => resolve(value) };
}

/**
 * The press handler `fireEvent.press` would call, found as it finds it: up the fibers from the
 * host element to the first `onPress`.
 */
function pressHandlerOf(element: ReturnType<typeof screen.getByRole>): () => void {
  let fiber = element.unstable_fiber;
  while (fiber !== null) {
    const props: unknown = fiber.memoizedProps;
    if (typeof props === 'object' && props !== null && 'onPress' in props) {
      const { onPress } = props;
      if (typeof onPress === 'function') return () => void onPress();
    }
    fiber = fiber.return;
  }
  throw new Error('the element has no press handler');
}

/** The next room made, as `prepare` sets it up. */
function nextRoom(prepare: (made: FakeRoom) => void) {
  Room.mockImplementationOnce(() => {
    const made = new FakeRoom();
    prepare(made);
    rooms.push(made);
    return made;
  });
}

/**
 * 004:T104: in the room, the lesson's service having failed at the join and the calls so far
 * cleared: a share then starts and stops its own, as before T104.
 */
async function inRoomSharingItsOwn() {
  startKeepAlive.mockRejectedValueOnce(new Error('the lesson’s service did not start'));
  await renderIn('rtl', ui());
  await screen.findByText(waiting('rtl'));
  await advance(0);
  startKeepAlive.mockClear();
  stopKeepAlive.mockClear();
}

/** The room is lost: the provider closed it, not the participant. */
async function lose(reason: number = DisconnectReason.SIGNAL_CLOSE) {
  await act(async () => {
    room().emit(RoomEvent.Disconnected, reason);
    await Promise.resolve();
  });
}

let request: jest.SpiedFunction<typeof PermissionsAndroid.request>;

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(START) });
  mockApi = roomApi();
  mockApi.sessions.get.query.mockResolvedValue(session());
  mockApi.sessions.join.mutate.mockResolvedValue(grant());
  mockBack.mockReset();
  mockPush.mockReset();
  openEnded.mockReset();
  startAudio.mockClear();
  stopAudio.mockClear();
  getOutputs.mockReset();
  getOutputs.mockResolvedValue([]);
  selectOutput.mockClear();
  startKeepAlive.mockClear();
  stopKeepAlive.mockClear();
  keepAwake.mockClear();
  letSleep.mockClear();
  resetRooms();
  resetEncryption();
  resetCryption();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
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

describe('RoomScreen: joining (FR-433, FR-436)', () => {
  it('starts the audio, joins with sessions.join’s address and token, and turns the microphone on', async () => {
    await inBothAppearances(ui, async (direction) => {
      expect(await screen.findByText(waiting(direction))).toBeTruthy();
    });
    expect(join()).toHaveBeenCalledWith({ sessionId: SESSION_ID });
    expect(startAudio.mock.invocationCallOrder[0]).toBeLessThan(
      join().mock.invocationCallOrder[0] ?? 0,
    );
    expect(room().connect).toHaveBeenCalledWith('wss://video.ijazah.test', 'token-1');
    expect(room().localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(true);
    expect(room().localParticipant.setCameraEnabled).not.toHaveBeenCalled();
    expect(room().localParticipant.setScreenShareEnabled).not.toHaveBeenCalled();
  });

  it('draws the counterparty once they join, their camera and their screen when they share', async () => {
    await renderIn('rtl', ui());
    expect(await screen.findByText(waiting('rtl'))).toBeTruthy();
    await act(async () => {
      room().join('teacher-1');
    });
    expect(screen.queryByText(waiting('rtl'))).toBeNull();
    expect(screen.getAllByText('يوسف أحمد').length).toBeGreaterThan(0);
    const remote = room().remoteParticipants.get('teacher-1');
    await act(async () => {
      const camera = new FakeRemotePublication(Track.Source.Camera, true);
      remote?.publications.set(Track.Source.Camera, camera);
      room().emit(RoomEvent.TrackSubscribed, camera.track, camera, remote);
    });
    expect(screen.getByTestId('video:teacher-1:camera')).toBeTruthy();
    await act(async () => {
      const shared = new FakeRemotePublication(Track.Source.ScreenShare, true);
      remote?.publications.set(Track.Source.ScreenShare, shared);
      room().emit(RoomEvent.TrackSubscribed, shared.track, shared, remote);
    });
    expect(screen.getByTestId('video:teacher-1:screen_share')).toBeTruthy();
  });

  it('leaves a room whose microphone failed, and says the join did not go through', async () => {
    Room.mockImplementationOnce(() => {
      const made = new FakeRoom();
      made.localParticipant.setMicrophoneEnabled.mockRejectedValueOnce(new Error('no microphone'));
      rooms.push(made);
      return made;
    });
    await renderIn('rtl', ui());
    expect(await screen.findByText(said('rtl', 'session.room.connectFailed'))).toBeTruthy();
    expect(room().disconnect).toHaveBeenCalledTimes(1);
    expect(room().listenerCount()).toBe(0);
    await advance(10 * 60_000);
    expect(join()).toHaveBeenCalledTimes(1);
  });

  it('says when joining opens, a final refusal, and retries a failed first join', async () => {
    join().mockRejectedValueOnce(
      apiError('JOIN_NOT_OPEN', [{ path: 'opensAt', code: '2026-11-11T15:45:00.000Z' }]),
    );
    await renderIn('rtl', ui());
    expect(await screen.findByText(said('rtl', 'session.pre.opensAt'))).toBeTruthy();
    await screen.unmount();

    join().mockRejectedValueOnce(apiError('ACCOUNT_RESTRICTED'));
    await renderIn('ltr', ui());
    expect(await screen.findByText(said('ltr', 'session.pre.unavailable'))).toBeTruthy();
    await screen.unmount();

    join().mockRejectedValueOnce(new Error('offline'));
    await renderIn('rtl', ui());
    await press('rtl', 'common.action.retry');
    expect(await screen.findByText(waiting('rtl'))).toBeTruthy();
  });
});

describe('RoomScreen: the camera and the screen share are the participant’s own (FR-433)', () => {
  it('turns the camera on and off, asking Android for the camera and the API for nothing', async () => {
    await inBothAppearances(ui, async (direction) => {
      await screen.findByText(waiting(direction));
      await press(direction, 'session.room.bar.cameraOff');
      expect(room().localParticipant.setCameraEnabled).toHaveBeenLastCalledWith(true);
      expect(await screen.findByTestId('video:me:camera')).toBeTruthy();
      await press(direction, 'session.room.bar.camera');
      expect(room().localParticipant.setCameraEnabled).toHaveBeenLastCalledWith(false);
    });
    expect(request).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.CAMERA);
    // One join per render (two directions, two schemes each), and nothing else.
    expect(join()).toHaveBeenCalledTimes(4);
    expect(mockApi.sessions.get.query.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it('keeps the camera off when Android refuses it', async () => {
    request.mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await press('rtl', 'session.room.bar.cameraOff');
    expect(await screen.findByText(said('rtl', 'session.room.cameraDenied'))).toBeTruthy();
    expect(room().localParticipant.setCameraEnabled).not.toHaveBeenCalled();
  });

  it('warns before every whole-screen share; a cancel starts nothing (FR-500)', async () => {
    await inBothAppearances(ui, async (direction) => {
      await screen.findByText(waiting(direction));
      const share = room().localParticipant.createScreenTracks;
      const stop = room().localParticipant.setScreenShareEnabled;
      await press(direction, 'session.room.shareScreen');
      expect(screen.getByText(said(direction, 'session.room.screenShare.warning'))).toBeTruthy();
      await press(direction, 'common.action.cancel');
      expect(screen.queryByText(said(direction, 'session.room.screenShare.warning'))).toBeNull();
      expect(share).not.toHaveBeenCalled();
      // Every time: the warning comes again, and only a continue starts the share.
      await press(direction, 'session.room.shareScreen');
      expect(screen.getByText(said(direction, 'session.room.screenShare.warning'))).toBeTruthy();
      expect(share).not.toHaveBeenCalled();
      await press(direction, 'common.action.continue');
      await advance(0);
      expect(share).toHaveBeenCalledTimes(1);
      expect(room().localParticipant.publishTrack).toHaveBeenCalledWith(
        room().localParticipant.screenTrack,
      );
      // Stopping asks nothing.
      await press(direction, 'session.room.stopSharing');
      expect(stop).toHaveBeenLastCalledWith(false);
      expect(screen.queryByText(said(direction, 'session.room.screenShare.warning'))).toBeNull();
    });
    expect(join()).toHaveBeenCalledTimes(4);
  });

  it('says FR-500’s warning word for word, with «متابعة» and «إلغاء»', () => {
    expect(translate('ar', 'session.room.screenShare.warning')).toBe(WARNING);
    expect(translate('ar', 'common.action.continue')).toBe('متابعة');
    expect(translate('ar', 'common.action.cancel')).toBe('إلغاء');
  });
});

describe('RoomScreen: a dropped connection and a lost room (FR-435)', () => {
  it('leaves a dropped connection to the SDK, saying it reconnects', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await act(async () => {
      room().emit(RoomEvent.Reconnecting);
    });
    expect(screen.getByText(said('rtl', 'session.room.reconnecting'))).toBeTruthy();
    await act(async () => {
      room().emit(RoomEvent.Reconnected);
    });
    expect(screen.queryByText(said('rtl', 'session.room.reconnecting'))).toBeNull();
    await advance(120_000);
    expect(join()).toHaveBeenCalledTimes(1);
  });

  it('asks again after 2, 4, 8 and 16 s, then every 30 s', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    join().mockRejectedValue(new Error('offline'));
    await lose();
    expect(screen.getByText(said('rtl', 'session.room.reconnecting'))).toBeTruthy();
    const calls = () => join().mock.calls.length;
    await advance(1_999);
    expect(calls()).toBe(1);
    await advance(1);
    expect(calls()).toBe(2);
    await advance(3_999);
    expect(calls()).toBe(2);
    await advance(1);
    expect(calls()).toBe(3);
    await advance(8_000);
    expect(calls()).toBe(4);
    await advance(16_000);
    expect(calls()).toBe(5);
    await advance(30_000);
    expect(calls()).toBe(6);
    await advance(30_000);
    expect(calls()).toBe(7);
  });

  it('returns to a room made again, and starts the backoff afresh on the next loss', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    const first = room();
    await lose(DisconnectReason.ROOM_DELETED);
    await advance(2_000);
    expect(join()).toHaveBeenCalledTimes(2);
    expect(rooms).toHaveLength(2);
    expect(first.listenerCount()).toBe(0);
    expect(room().connect).toHaveBeenCalledWith('wss://video.ijazah.test', 'token-1');
    expect(room().localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(true);
    expect(screen.queryByText(said('rtl', 'session.room.reconnecting'))).toBeNull();
    await lose();
    await advance(2_000);
    expect(join()).toHaveBeenCalledTimes(3);
  });

  it('turns the camera back on in the room made again when it was on', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await press('rtl', 'session.room.bar.cameraOff');
    await advance(0);
    await lose();
    await advance(2_000);
    expect(room().localParticipant.setCameraEnabled).toHaveBeenCalledWith(true);
    expect(room().localParticipant.setScreenShareEnabled).not.toHaveBeenCalled();
  });

  it('stops trying when the same account joins from another device, and says so (the note under T019)', async () => {
    await inBothAppearances(ui, async (direction) => {
      await screen.findByText(waiting(direction));
      join().mockClear();
      await lose(DisconnectReason.DUPLICATE_IDENTITY);
      expect(screen.getByText(said(direction, 'session.room.anotherDevice.message'))).toBeTruthy();
      expect(
        screen.getByRole('button', { name: said(direction, 'session.room.anotherDevice.action') }),
      ).toBeTruthy();
      await advance(5 * 60_000);
      expect(join()).not.toHaveBeenCalled();
    });
  });

  it('joins once for each press of «الدخول من هذا الجهاز», with no backoff after it', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await lose(DisconnectReason.DUPLICATE_IDENTITY);
    join().mockClear();
    join().mockRejectedValueOnce(new Error('offline'));
    await press('rtl', 'session.room.anotherDevice.action');
    await advance(0);
    expect(join()).toHaveBeenCalledTimes(1);
    expect(screen.getByText(said('rtl', 'session.room.anotherDevice.message'))).toBeTruthy();
    await advance(5 * 60_000);
    expect(join()).toHaveBeenCalledTimes(1);
    await press('rtl', 'session.room.anotherDevice.action');
    await advance(0);
    expect(join()).toHaveBeenCalledTimes(2);
    expect(room().connect).toHaveBeenCalledWith('wss://video.ijazah.test', 'token-1');
    expect(screen.queryByText(said('rtl', 'session.room.anotherDevice.message'))).toBeNull();
  });

  it('offers the press only until the scheduled end', async () => {
    jest.setSystemTime(new Date('2026-11-11T16:44:50.000Z'));
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await lose(DisconnectReason.DUPLICATE_IDENTITY);
    expect(screen.getByText(said('rtl', 'session.room.anotherDevice.message'))).toBeTruthy();
    await advance(11_000);
    expect(screen.getByText(said('rtl', 'session.room.ended'))).toBeTruthy();
    expect(screen.queryByText(said('rtl', 'session.room.anotherDevice.message'))).toBeNull();
  });

  it('stops at a final refusal', async () => {
    await renderIn('ltr', ui());
    await screen.findByText(waiting('ltr'));
    join().mockRejectedValue(apiError('SESSION_NOT_SCHEDULED'));
    await lose();
    await advance(2_000);
    expect(join()).toHaveBeenCalledTimes(2);
    expect(screen.getByText(said('ltr', 'session.pre.unavailable'))).toBeTruthy();
    await advance(10 * 60_000);
    expect(join()).toHaveBeenCalledTimes(2);
  });

  it('stops at the scheduled end', async () => {
    jest.setSystemTime(new Date('2026-11-11T16:44:50.000Z'));
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    join().mockRejectedValue(new Error('offline'));
    await lose();
    // 16:44:52 and 16:44:56; the next, at 16:45:04, would come after the end.
    await advance(6_000);
    expect(join()).toHaveBeenCalledTimes(3);
    await advance(4_000);
    expect(screen.getByText(said('rtl', 'session.room.ended'))).toBeTruthy();
    await advance(10 * 60_000);
    expect(join()).toHaveBeenCalledTimes(3);
  });
});

describe('RoomScreen: leaving the room', () => {
  it('disconnects, then stops the audio, and goes back; nothing joins again', async () => {
    await inBothAppearances(ui, async (direction) => {
      await screen.findByText(waiting(direction));
      const left = room();
      await press(direction, 'session.room.bar.leave');
      expect(left.disconnect).toHaveBeenCalledTimes(1);
      expect(stopAudio.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
        left.disconnect.mock.invocationCallOrder[0] ?? 0,
      );
    });
    expect(mockBack).toHaveBeenCalledTimes(2);
    const before = join().mock.calls.length;
    await advance(10 * 60_000);
    expect(join().mock.calls.length).toBe(before);
  });

  it('disconnects and stops the audio when the screen goes away, with no timer left', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    join().mockRejectedValue(new Error('offline'));
    await lose();
    const lost = room();
    await screen.unmount();
    expect(stopAudio).toHaveBeenCalled();
    expect(lost.listenerCount()).toBe(0);
    await advance(10 * 60_000);
    expect(join()).toHaveBeenCalledTimes(1);
  });
});

describe('RoomScreen: what the review at 3a14fc7 and the device check found (the notes under T019)', () => {
  const inRoom = async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
  };
  const cameraOn = async () => {
    await press('rtl', 'session.room.bar.cameraOff');
    await advance(0);
  };
  const share = async () => {
    await press('rtl', 'session.room.shareScreen');
    await press('rtl', 'common.action.continue');
    await advance(0);
  };

  it('goes back one screen however many times leaving is pressed', async () => {
    await inRoom();
    const pending = deferred<void>();
    room().disconnect.mockReturnValueOnce(pending.promise);
    await press('rtl', 'session.room.bar.leave');
    await press('rtl', 'session.room.bar.leave');
    await press('rtl', 'session.room.bar.leave');
    pending.resolve();
    await advance(0);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('does not turn on in the room made again a camera that failed to turn on', async () => {
    await inRoom();
    room().localParticipant.setCameraEnabled.mockRejectedValueOnce(new Error('busy'));
    await cameraOn();
    await lose();
    await advance(2_000);
    expect(rooms).toHaveLength(2);
    expect(room().localParticipant.setCameraEnabled).not.toHaveBeenCalled();
  });

  it('keeps wanting a camera that failed to turn off', async () => {
    await inRoom();
    await cameraOn();
    room().localParticipant.setCameraEnabled.mockRejectedValueOnce(new Error('busy'));
    await press('rtl', 'session.room.bar.camera');
    await advance(0);
    await lose();
    await advance(2_000);
    expect(rooms).toHaveLength(2);
    expect(room().localParticipant.setCameraEnabled).toHaveBeenCalledWith(true);
  });

  it('does not say connected over «جهاز آخر» when the microphone answers late', async () => {
    const microphone = deferred<undefined>();
    nextRoom((made) =>
      made.localParticipant.setMicrophoneEnabled.mockReturnValueOnce(microphone.promise),
    );
    await renderIn('rtl', ui());
    await advance(0);
    await lose(DisconnectReason.DUPLICATE_IDENTITY);
    microphone.resolve(undefined);
    await advance(0);
    expect(screen.getByText(said('rtl', 'session.room.anotherDevice.message'))).toBeTruthy();
  });

  it('does not say connected over a lost room when the microphone answers late', async () => {
    const microphone = deferred<undefined>();
    nextRoom((made) =>
      made.localParticipant.setMicrophoneEnabled.mockReturnValueOnce(microphone.promise),
    );
    await renderIn('rtl', ui());
    await advance(0);
    join().mockRejectedValue(new Error('offline'));
    await lose();
    microphone.resolve(undefined);
    await advance(0);
    expect(screen.getByText(said('rtl', 'session.room.reconnecting'))).toBeTruthy();
  });

  it('stops the audio and goes back though the disconnect and the audio both refuse', async () => {
    await inRoom();
    room().disconnect.mockRejectedValueOnce(new Error('gone'));
    stopAudio.mockImplementationOnce(() => Promise.reject(new Error('no session')));
    await press('rtl', 'session.room.bar.leave');
    await advance(0);
    expect(stopAudio).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('stops the audio and goes back when the disconnect never answers, after a bounded wait', async () => {
    await inRoom();
    room().disconnect.mockReturnValueOnce(new Promise<void>(() => undefined));
    await press('rtl', 'session.room.bar.leave');
    await advance(4_999);
    expect(mockBack).not.toHaveBeenCalled();
    await advance(1);
    expect(stopAudio).toHaveBeenCalledTimes(1);
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('keeps the room and its audio when the camera fails on a rejoin (again)', async () => {
    await inRoom();
    await cameraOn();
    nextRoom((made) =>
      made.localParticipant.setCameraEnabled.mockRejectedValueOnce(new Error('busy')),
    );
    await lose();
    await advance(2_000);
    expect(rooms).toHaveLength(2);
    expect(room().localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(true);
    expect(room().disconnect).not.toHaveBeenCalled();
    expect(room().listenerCount()).toBeGreaterThan(0);
    expect(screen.getByText(said('rtl', 'common.state.actionError'))).toBeTruthy();
    await advance(60_000);
    expect(join()).toHaveBeenCalledTimes(2);
  });

  it('keeps the room and its audio when the camera fails on a rejoin (takeBack)', async () => {
    await inRoom();
    await cameraOn();
    await lose(DisconnectReason.DUPLICATE_IDENTITY);
    nextRoom((made) =>
      made.localParticipant.setCameraEnabled.mockRejectedValueOnce(new Error('busy')),
    );
    await press('rtl', 'session.room.anotherDevice.action');
    await advance(0);
    expect(rooms).toHaveLength(2);
    expect(room().disconnect).not.toHaveBeenCalled();
    expect(room().listenerCount()).toBeGreaterThan(0);
    expect(screen.getByText(said('rtl', 'common.state.actionError'))).toBeTruthy();
    expect(join()).toHaveBeenCalledTimes(2);
  });

  it('releases the screen track when the share is stopped', async () => {
    await inRoom();
    await share();
    const { release } = room().localParticipant.screenTrack.mediaStreamTrack;
    await press('rtl', 'session.room.stopSharing');
    await advance(0);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('releases the screen track after the disconnect when leaving while sharing', async () => {
    await inRoom();
    await share();
    const left = room();
    const { release } = left.localParticipant.screenTrack.mediaStreamTrack;
    await press('rtl', 'session.room.bar.leave');
    await advance(0);
    expect(release).toHaveBeenCalledTimes(1);
    expect(release.mock.invocationCallOrder[0]).toBeGreaterThan(
      left.disconnect.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('releases the screen track when the room is lost while sharing', async () => {
    await inRoom();
    await share();
    const { release } = room().localParticipant.screenTrack.mediaStreamTrack;
    join().mockRejectedValue(new Error('offline'));
    await lose();
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe('RoomScreen: the screen kept on and the lesson kept alive from the join (004:T104, M5)', () => {
  const inRoom = async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await advance(0);
  };
  const askShare = async () => {
    await press('rtl', 'session.room.shareScreen');
    await press('rtl', 'common.action.continue');
    await advance(0);
  };

  it('starts the service once at the join, with the lesson’s notice, and keeps the screen on', async () => {
    await inRoom();
    expect(startKeepAlive).toHaveBeenCalledTimes(1);
    expect(startKeepAlive).toHaveBeenCalledWith(
      said('rtl', 'session.room.keepAlive.title'),
      said('rtl', 'session.room.keepAlive.text'),
    );
    expect(startKeepAlive.mock.invocationCallOrder[0]).toBeGreaterThan(
      room().connect.mock.invocationCallOrder[0] ?? Infinity,
    );
    expect(keepAwake).toHaveBeenCalledTimes(1);
    expect(stopKeepAlive).not.toHaveBeenCalled();
    expect(letSleep).not.toHaveBeenCalled();
  });

  it('starts nothing before the join', async () => {
    join().mockReturnValueOnce(new Promise(() => undefined));
    await renderIn('rtl', ui());
    await advance(0);
    expect(startKeepAlive).not.toHaveBeenCalled();
    expect(keepAwake).not.toHaveBeenCalled();
  });

  it('stops both on leaving, once', async () => {
    await inRoom();
    await press('rtl', 'session.room.bar.leave');
    await advance(0);
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
    expect(letSleep).toHaveBeenCalledTimes(1);
  });

  it('stops both at the end', async () => {
    jest.setSystemTime(new Date('2026-11-11T16:44:50.000Z'));
    await inRoom();
    join().mockRejectedValue(new Error('offline'));
    await lose();
    await advance(10_000);
    expect(openEnded).toHaveBeenCalledTimes(1);
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
    expect(letSleep).toHaveBeenCalledTimes(1);
  });

  it('keeps it through a room lost and joined again, started once', async () => {
    await inRoom();
    await lose();
    await advance(2_000);
    expect(join()).toHaveBeenCalledTimes(2);
    expect(startKeepAlive).toHaveBeenCalledTimes(1);
    expect(stopKeepAlive).not.toHaveBeenCalled();
  });

  it('does not start it a second time for a share, nor stop it when the share stops', async () => {
    await inRoom();
    await askShare();
    expect(room().localParticipant.publishTrack).toHaveBeenCalledTimes(1);
    await press('rtl', 'session.room.stopSharing');
    await advance(0);
    expect(startKeepAlive).toHaveBeenCalledTimes(1);
    expect(stopKeepAlive).not.toHaveBeenCalled();
  });

  it('lets the room go on when the service does not start, and a share then starts its own', async () => {
    startKeepAlive.mockRejectedValueOnce(new Error('timed out'));
    await inRoom();
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
    expect(screen.getByText(waiting('rtl'))).toBeTruthy();
    await askShare();
    expect(startKeepAlive).toHaveBeenCalledTimes(2);
    expect(startKeepAlive).toHaveBeenLastCalledWith(
      said('rtl', 'session.room.screenShare.noticeTitle'),
      said('rtl', 'session.room.screenShare.noticeText'),
    );
    expect(room().localParticipant.publishTrack).toHaveBeenCalledTimes(1);
  });
});

describe('RoomScreen: the service that keeps the room alive while sharing (the owner’s conditions of 2026-11-09)', () => {
  // 004:T104: the lesson's service did not start at the join, so a share starts its own.
  const inRoom = inRoomSharingItsOwn;
  const askShare = async () => {
    await press('rtl', 'session.room.shareScreen');
    await press('rtl', 'common.action.continue');
    await advance(0);
  };
  const local = () => room().localParticipant;

  it('starts while the app is visible, before Android’s prompts, with its notification’s words', async () => {
    await inRoom();
    await askShare();
    expect(startKeepAlive).toHaveBeenCalledTimes(1);
    expect(startKeepAlive).toHaveBeenCalledWith(
      said('rtl', 'session.room.screenShare.noticeTitle'),
      said('rtl', 'session.room.screenShare.noticeText'),
    );
    expect(startKeepAlive.mock.invocationCallOrder[0]).toBeLessThan(
      local().createScreenTracks.mock.invocationCallOrder[0] ?? 0,
    );
    expect(stopKeepAlive).not.toHaveBeenCalled();
  });

  it('asks Android for nothing when the service cannot start', async () => {
    await inRoom();
    startKeepAlive.mockRejectedValueOnce(new Error('refused'));
    await askShare();
    expect(local().createScreenTracks).not.toHaveBeenCalled();
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
    expect(screen.getByText(said('rtl', 'common.state.actionError'))).toBeTruthy();
  });

  it('stops when Android’s prompt is cancelled', async () => {
    await inRoom();
    local().createScreenTracks.mockRejectedValueOnce(new Error('NotAllowedError'));
    await askShare();
    expect(local().publishTrack).not.toHaveBeenCalled();
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
  });

  it('stops and releases the held track when the publish fails', async () => {
    await inRoom();
    local().publishTrack.mockRejectedValueOnce(new Error('negotiation'));
    await askShare();
    expect(local().screenTrack.mediaStreamTrack.release).toHaveBeenCalledTimes(1);
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
  });

  it('stops when the share is stopped, and not before', async () => {
    await inRoom();
    await askShare();
    await press('rtl', 'session.room.stopSharing');
    await advance(0);
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
  });

  it('stops after the disconnect when leaving while sharing', async () => {
    await inRoom();
    await askShare();
    const left = room();
    await press('rtl', 'session.room.bar.leave');
    await advance(0);
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
    expect(stopKeepAlive.mock.invocationCallOrder[0]).toBeGreaterThan(
      left.disconnect.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('stops when the room is lost while sharing', async () => {
    await inRoom();
    await askShare();
    join().mockRejectedValue(new Error('offline'));
    await lose();
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
  });

  it('stops on «جهاز آخر» while sharing', async () => {
    await inRoom();
    await askShare();
    await lose(DisconnectReason.DUPLICATE_IDENTITY);
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
  });

  it('stops and releases when Android ends the capture by itself', async () => {
    await inRoom();
    await askShare();
    await act(async () => {
      local().screenTrack.end();
      await Promise.resolve();
    });
    expect(local().screenTrack.mediaStreamTrack.release).toHaveBeenCalledTimes(1);
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
  });

  it('publishes nothing and stops when the participant left during Android’s prompt', async () => {
    await inRoom();
    const prompt = deferred<FakeScreenTrack[]>();
    const left = room();
    left.localParticipant.createScreenTracks.mockReturnValueOnce(prompt.promise);
    await askShare();
    await press('rtl', 'session.room.bar.leave');
    await advance(0);
    prompt.resolve([left.localParticipant.screenTrack]);
    await advance(0);
    expect(left.localParticipant.publishTrack).not.toHaveBeenCalled();
    expect(left.localParticipant.screenTrack.mediaStreamTrack.release).toHaveBeenCalledTimes(1);
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
  });

  const NOTIFICATIONS = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
  const askedNotifications = () => request.mock.calls.filter(([asked]) => asked === NOTIFICATIONS);

  // 004:T104: the notification's permission is asked at the join, before the lesson's service.
  it('asks for notifications at the join, before the service, and once however many shares follow', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await advance(0);
    expect(askedNotifications()).toHaveLength(1);
    const asked = request.mock.calls.findIndex(([each]) => each === NOTIFICATIONS);
    expect(request.mock.invocationCallOrder[asked]).toBeLessThan(
      startKeepAlive.mock.invocationCallOrder[0] ?? 0,
    );
    await askShare();
    await press('rtl', 'session.room.stopSharing');
    await advance(0);
    await askShare();
    expect(askedNotifications()).toHaveLength(1);
  });

  it('shares all the same when notifications are refused', async () => {
    await inRoom();
    request.mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    await askShare();
    expect(startKeepAlive).toHaveBeenCalledTimes(1);
    expect(local().publishTrack).toHaveBeenCalledTimes(1);
  });

  it('shares all the same when asking for notifications fails', async () => {
    await inRoom();
    request.mockRejectedValue(new Error('no activity'));
    await askShare();
    expect(startKeepAlive).toHaveBeenCalledTimes(1);
    expect(local().publishTrack).toHaveBeenCalledTimes(1);
  });

  it('opens no Android prompt and stops the service when the participant left while it started', async () => {
    await inRoom();
    const starting = deferred<void>();
    startKeepAlive.mockReturnValueOnce(starting.promise);
    const left = room();
    await askShare();
    await press('rtl', 'session.room.bar.leave');
    await advance(0);
    const before = stopKeepAlive.mock.calls.length;
    starting.resolve();
    await advance(0);
    expect(left.localParticipant.createScreenTracks).not.toHaveBeenCalled();
    expect(stopKeepAlive.mock.calls.length).toBe(before + 1);
  });

  it('opens no Android prompt and stops the service when the room was lost while it started', async () => {
    await inRoom();
    const starting = deferred<void>();
    startKeepAlive.mockReturnValueOnce(starting.promise);
    const lost = room();
    join().mockRejectedValue(new Error('offline'));
    await askShare();
    await lose();
    const before = stopKeepAlive.mock.calls.length;
    starting.resolve();
    await advance(0);
    expect(lost.localParticipant.createScreenTracks).not.toHaveBeenCalled();
    expect(stopKeepAlive.mock.calls.length).toBe(before + 1);
  });

  // 004:T104: the lesson's service, started at the join, is the only one; a camera starts none.
  it('starts no service for a camera', async () => {
    await inRoom();
    await press('rtl', 'session.room.bar.cameraOff');
    await advance(0);
    await press('rtl', 'session.room.bar.leave');
    await advance(0);
    expect(startKeepAlive).not.toHaveBeenCalled();
    expect(stopKeepAlive).not.toHaveBeenCalled();
  });
});

describe('RoomScreen: a share while one starts, and a stop that fails (PR #130’s review, round 1, the notes under T019)', () => {
  // 004:T104: the lesson's service did not start at the join, so a share starts its own.
  const inRoom = inRoomSharingItsOwn;
  const askShare = async () => {
    await press('rtl', 'session.room.shareScreen');
    await press('rtl', 'common.action.continue');
    await advance(0);
  };
  const local = () => room().localParticipant;
  const shareButton = () =>
    screen.getByRole('button', { name: said('rtl', 'session.room.shareScreen') });
  const warning = () => screen.queryByText(said('rtl', 'session.room.screenShare.warning'));

  it('offers no second share while the first starts: one capture, one service, released on leaving', async () => {
    await inRoom();
    const publishing = deferred<object>();
    local().publishTrack.mockReturnValueOnce(publishing.promise);
    await askShare();
    expect(shareButton().props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(shareButton());
    expect(warning()).toBeNull();
    expect(local().createScreenTracks).toHaveBeenCalledTimes(1);
    expect(startKeepAlive).toHaveBeenCalledTimes(1);
    const { release } = local().screenTrack.mediaStreamTrack;
    await press('rtl', 'session.room.bar.leave');
    await advance(0);
    expect(release).toHaveBeenCalledTimes(1);
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
  });

  it('starts one share when «متابعة» is pressed twice', async () => {
    await inRoom();
    local().publishTrack.mockReturnValueOnce(deferred<object>().promise);
    await press('rtl', 'session.room.shareScreen');
    const proceed = screen.getByRole('button', { name: said('rtl', 'common.action.continue') });
    // Two taps before the screen draws again, in one act: `fireEvent` opens an act of its own for
    // each press, and two of them overlap (PR #130's review, round 2, nit 2).
    const onPress = pressHandlerOf(proceed);
    await act(() => {
      onPress();
      onPress();
    });
    await advance(0);
    expect(local().createScreenTracks).toHaveBeenCalledTimes(1);
    expect(startKeepAlive).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'Android’s prompt is cancelled',
      () => local().createScreenTracks.mockRejectedValueOnce(new Error('NotAllowedError')),
    ],
    [
      'the service fails to start',
      () => startKeepAlive.mockRejectedValueOnce(new Error('refused')),
    ],
  ])('offers the share again once %s', async (_case, fail) => {
    await inRoom();
    fail();
    await askShare();
    expect(shareButton().props.accessibilityState?.disabled).toBe(false);
    await askShare();
    expect(local().publishTrack).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('button', { name: said('rtl', 'session.room.stopSharing') }),
    ).toBeTruthy();
  });

  it('releases the track once and stops the service when leaving while the share starts', async () => {
    await inRoom();
    const publishing = deferred<object>();
    local().publishTrack.mockReturnValueOnce(publishing.promise);
    const left = room();
    await askShare();
    await press('rtl', 'session.room.bar.leave');
    await advance(0);
    publishing.resolve({});
    await advance(0);
    expect(left.localParticipant.screenTrack.mediaStreamTrack.release).toHaveBeenCalledTimes(1);
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
  });

  it('releases the capture and stops the service when the SDK refuses the stop', async () => {
    await inRoom();
    await askShare();
    local().setScreenShareEnabled.mockRejectedValueOnce(new Error('negotiation'));
    await press('rtl', 'session.room.stopSharing');
    await advance(0);
    expect(local().screenTrack.mediaStreamTrack.release).toHaveBeenCalledTimes(1);
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
  });

  it('releases the capture and stops the service 5 s after a stop that never answers', async () => {
    await inRoom();
    await askShare();
    local().setScreenShareEnabled.mockReturnValueOnce(new Promise<undefined>(() => undefined));
    await press('rtl', 'session.room.stopSharing');
    await advance(4_999);
    expect(local().screenTrack.mediaStreamTrack.release).not.toHaveBeenCalled();
    expect(stopKeepAlive).not.toHaveBeenCalled();
    await advance(1);
    expect(local().screenTrack.mediaStreamTrack.release).toHaveBeenCalledTimes(1);
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
  });

  // PR #130's review, round 2: livekit-client unpublishes the track, and says so, before it
  // negotiates, so the room offers the share again while the stop still waits.
  it('starts no share while the stop negotiates, and releases each capture once', async () => {
    await inRoom();
    await askShare();
    const participant = local();
    const current = room();
    const first = participant.screenTrack;
    const negotiating = deferred<undefined>();
    participant.setScreenShareEnabled.mockImplementationOnce(() => {
      participant.isScreenShareEnabled = false;
      current.emit(RoomEvent.LocalTrackUnpublished);
      return negotiating.promise;
    });
    await press('rtl', 'session.room.stopSharing');
    await advance(0);
    // The person tries to share again: «مشاركة الشاشة», then «متابعة» if it is offered.
    await fireEvent.press(shareButton());
    const proceed = screen.queryByRole('button', { name: said('rtl', 'common.action.continue') });
    if (proceed !== null) await fireEvent.press(proceed);
    await advance(0);
    expect(participant.createScreenTracks).toHaveBeenCalledTimes(1);
    expect(startKeepAlive).toHaveBeenCalledTimes(1);
    negotiating.resolve(undefined);
    await advance(0);
    expect(first.mediaStreamTrack.release).toHaveBeenCalledTimes(1);
    expect(stopKeepAlive).toHaveBeenCalledTimes(1);
    expect(shareButton().props.accessibilityState?.disabled).toBe(false);
    // Once the stop has settled, a new share has its own capture, and leaving releases it once.
    await askShare();
    const second = participant.screenTrack;
    expect(second).not.toBe(first);
    await press('rtl', 'session.room.bar.leave');
    await advance(0);
    expect(first.mediaStreamTrack.release).toHaveBeenCalledTimes(1);
    expect(second.mediaStreamTrack.release).toHaveBeenCalledTimes(1);
    expect(stopKeepAlive).toHaveBeenCalledTimes(2);
  });

  it('disables «مشاركة الشاشة» while the stop negotiates', async () => {
    await inRoom();
    await askShare();
    const participant = local();
    const current = room();
    participant.setScreenShareEnabled.mockImplementationOnce(() => {
      participant.isScreenShareEnabled = false;
      current.emit(RoomEvent.LocalTrackUnpublished);
      return deferred<undefined>().promise;
    });
    await press('rtl', 'session.room.stopSharing');
    await advance(0);
    expect(shareButton().props.accessibilityState?.disabled).toBe(true);
  });
});

// The follow-ups placed in B40a under T019 (the notes under T019, B40a): (a) leaving by the system's
// back awaits `close()`, so the old room's audio session is stopped before the screen goes and
// before any next room starts its own; (b) `notOpen` (the phone's clock ahead of the server's)
// asks `sessions.join` again on T019's own schedule (`rejoin.ts`), until a final refusal or the
// scheduled end, with no new constant. T065: the room's generic error says when to try again
// after `RATE_LIMITED` (`genericErrorKey`).
describe('RoomScreen: leaving by the system’s back (T019 follow-up (a), B40a)', () => {
  /** The system's back: the navigator blocks the removal and hands the screen its action. */
  const systemBack = async (repeat: () => void) => {
    expect(mockPreventRemove.prevent).toBe(true);
    await act(async () => {
      mockPreventRemove.callback?.({ data: { action: { type: 'GO_BACK' } }, repeat });
      await Promise.resolve();
    });
  };

  it('keeps the screen until close() has stopped the audio, then lets the back go on', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    const disconnecting = deferred<void>();
    room().disconnect.mockReturnValueOnce(disconnecting.promise);
    const repeat = jest.fn();
    await systemBack(repeat);
    expect(room().disconnect).toHaveBeenCalledTimes(1);
    expect(stopAudio).not.toHaveBeenCalled();
    expect(repeat).not.toHaveBeenCalled();
    await act(async () => {
      disconnecting.resolve(undefined);
    });
    await advance(0);
    expect(stopAudio).toHaveBeenCalledTimes(1);
    expect(repeat).toHaveBeenCalledTimes(1);
    expect(repeat.mock.invocationCallOrder[0]).toBeGreaterThan(
      stopAudio.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('starts the next room’s audio only after the old room’s was stopped', async () => {
    await renderIn('ltr', ui());
    await screen.findByText(waiting('ltr'));
    const repeat = jest.fn();
    await systemBack(repeat);
    await advance(0);
    expect(repeat).toHaveBeenCalledTimes(1);
    await screen.unmount();
    startAudio.mockClear();
    await renderIn('ltr', ui());
    await screen.findByText(waiting('ltr'));
    expect(startAudio.mock.invocationCallOrder[0]).toBeGreaterThan(
      stopAudio.mock.invocationCallOrder.at(-1) ?? 0,
    );
  });

  it('leaves once when the header’s back and the system’s back both come', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    const disconnecting = deferred<void>();
    room().disconnect.mockReturnValueOnce(disconnecting.promise);
    const repeat = jest.fn();
    await press('rtl', 'session.room.bar.leave');
    await systemBack(repeat);
    await act(async () => {
      disconnecting.resolve(undefined);
    });
    await advance(0);
    expect(room().disconnect).toHaveBeenCalledTimes(1);
    expect(stopAudio).toHaveBeenCalledTimes(1);
    expect(mockBack.mock.calls.length + repeat.mock.calls.length).toBe(1);
  });
});

describe('RoomScreen: joining before the server’s period opens (T019 follow-up (b), B40a)', () => {
  const notOpen = () =>
    apiError('JOIN_NOT_OPEN', [{ path: 'opensAt', code: '2026-11-11T16:05:00.000Z' }]);

  it('says when joining opens, in Arabic and English', async () => {
    join().mockRejectedValue(notOpen());
    await inBothAppearances(ui, async (direction) => {
      expect(await screen.findByText(said(direction, 'session.pre.opensAt'))).toBeTruthy();
    });
  });

  it('asks sessions.join again after 2, 4, 8 and 16 s, then every 30 s, and joins once it opens', async () => {
    join().mockRejectedValue(notOpen());
    await renderIn('rtl', ui());
    expect(await screen.findByText(said('rtl', 'session.pre.opensAt'))).toBeTruthy();
    expect(join()).toHaveBeenCalledTimes(1);
    for (const [wait, joins] of [
      [1_999, 1],
      [1, 2],
      [4_000, 3],
      [8_000, 4],
      [16_000, 5],
      [29_999, 5],
      [1, 6],
    ] as const) {
      await advance(wait);
      expect(join()).toHaveBeenCalledTimes(joins);
    }
    join().mockResolvedValue(grant());
    await advance(30_000);
    expect(await screen.findByText(waiting('rtl'))).toBeTruthy();
    expect(room().connect).toHaveBeenCalledWith('wss://video.ijazah.test', 'token-1');
    await advance(10 * 60_000);
    expect(join()).toHaveBeenCalledTimes(7);
  });

  it('keeps trying through a try that has no answer', async () => {
    join().mockRejectedValueOnce(notOpen()).mockRejectedValueOnce(new Error('offline'));
    await renderIn('ltr', ui());
    expect(await screen.findByText(said('ltr', 'session.pre.opensAt'))).toBeTruthy();
    await advance(2_000);
    expect(join()).toHaveBeenCalledTimes(2);
    expect(screen.getByText(said('ltr', 'session.pre.opensAt'))).toBeTruthy();
    await advance(4_000);
    expect(join()).toHaveBeenCalledTimes(3);
    expect(await screen.findByText(waiting('ltr'))).toBeTruthy();
  });

  it('stops at a final refusal', async () => {
    join().mockRejectedValueOnce(notOpen()).mockRejectedValueOnce(apiError('JOIN_CLOSED'));
    await renderIn('rtl', ui());
    expect(await screen.findByText(said('rtl', 'session.pre.opensAt'))).toBeTruthy();
    await advance(2_000);
    expect(await screen.findByText(said('rtl', 'session.pre.unavailable'))).toBeTruthy();
    await advance(10 * 60_000);
    expect(join()).toHaveBeenCalledTimes(2);
  });

  it('stops at the scheduled end, and says the session has ended', async () => {
    join().mockRejectedValue(notOpen());
    await renderIn('rtl', ui());
    expect(await screen.findByText(said('rtl', 'session.pre.opensAt'))).toBeTruthy();
    // The session ends at 16:45, 2,700 s after the phone's now: the first try, four at 2, 6, 14 and
    // 30 s, then one every 30 s while more than 30 s is left, from 60 s to 2,670 s (88).
    await advance(45 * 60_000);
    expect(await screen.findByText(said('rtl', 'session.room.ended'))).toBeTruthy();
    expect(join()).toHaveBeenCalledTimes(1 + 4 + 88);
    await advance(60 * 60_000);
    expect(join()).toHaveBeenCalledTimes(1 + 4 + 88);
  });
});

describe('RoomScreen: the generic error after RATE_LIMITED (T065)', () => {
  it('says when to try again when the refusal gives a time, in Arabic and English', async () => {
    join().mockRejectedValue(apiError('RATE_LIMITED', [{ path: 'retryAfterSeconds', code: '61' }]));
    await inBothAppearances(ui, async (direction) => {
      expect(
        await screen.findByText(said(direction, 'common.state.rateLimitedIn', { count: 2 })),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'common.state.actionError'))).toBeNull();
    });
  });

  it('says to wait a little when it gives none, and the screen’s own words for any other failure', async () => {
    join().mockRejectedValue(apiError('RATE_LIMITED'));
    await inBothAppearances(ui, async (direction) => {
      expect(await screen.findByText(said(direction, 'common.state.rateLimited'))).toBeTruthy();
    });
    await screen.unmount();
    join().mockRejectedValue(new Error('offline'));
    await renderIn('rtl', ui());
    expect(await screen.findByText(said('rtl', 'session.room.connectFailed'))).toBeTruthy();
  });
});

describe('RoomScreen: the session’s media encrypted end to end (004:T084, NFR-SEC-13, DEC-102, DEC-105)', () => {
  /** `grant()`'s media key: 32 bytes of 1, in base64. */
  const KEY = grant().mediaKey;
  const KEY_BYTES = new Uint8Array(32).fill(1);
  const reported = () => mockApi.sessions.encryptionFailed.mutate;
  const lastKeyProvider = (): FakeKeyProvider => {
    const last = keyProviders.at(-1);
    if (last === undefined) throw new Error('no key provider was made');
    return last;
  };
  const firstCall = (called: { readonly mock: { readonly invocationCallOrder: number[] } }) =>
    called.mock.invocationCallOrder[0] ?? Infinity;
  const connects = () => rooms.reduce((sum, made) => sum + made.connect.mock.calls.length, 0);
  /** DEC-107: words that would name the encryption to the participant. */
  const NAMES_ENCRYPTION = /تشفير|مشفّ?ر|encrypt/i;

  it('sets the session’s key in shared-key mode and awaits it before connecting, the room encrypting with it', async () => {
    const keySet = deferred<boolean>();
    nextKeyProvider((made) =>
      made.setSharedKey.mockImplementationOnce(async (key) => {
        made.keys.push(Uint8Array.from(key as Uint8Array));
        return keySet.promise;
      }),
    );
    await renderIn('rtl', ui());
    await advance(0);
    expect(RNKeyProvider.mock.calls[0]?.[0]).toEqual({ sharedKey: true });
    expect(lastKeyProvider().keys).toEqual([KEY_BYTES]);
    expect(connects()).toBe(0);
    await advance(10_000);
    expect(connects()).toBe(0);
    await act(async () => {
      keySet.resolve(true);
    });
    expect(await screen.findByText(waiting('rtl'))).toBeTruthy();
    expect(connects()).toBe(1);
    expect(firstCall(lastKeyProvider().setSharedKey)).toBeLessThan(firstCall(room().connect));
    const options = room().options as { encryption?: { e2eeManager?: unknown } };
    expect(options.encryption?.e2eeManager).toBeInstanceOf(FakeE2EEManager);
    expect((options.encryption?.e2eeManager as FakeE2EEManager).keyProvider).toBe(
      lastKeyProvider(),
    );
  });

  it('turns encryption on before connecting and before the microphone is published, and names it nowhere (DEC-107)', async () => {
    await inBothAppearances(ui, async (direction) => {
      expect(await screen.findByText(waiting(direction))).toBeTruthy();
      const made = room();
      expect(made.setE2EEEnabled).toHaveBeenCalledWith(true);
      expect(firstCall(made.setE2EEEnabled)).toBeLessThan(firstCall(made.connect));
      expect(firstCall(made.setE2EEEnabled)).toBeLessThan(
        firstCall(made.localParticipant.setMicrophoneEnabled),
      );
      expect(screen.queryAllByText(NAMES_ENCRYPTION)).toEqual([]);
    });
  });

  it('does not join when the key cannot be set: says it could not connect, in Arabic and English, and tells the server once', async () => {
    everyKeyProvider((made) => made.setSharedKey.mockRejectedValue(new Error('no frame cryptor')));
    await inBothAppearances(ui, async (direction) => {
      expect(await screen.findByText(said(direction, 'session.room.connectFailed'))).toBeTruthy();
      expect(screen.queryByText(waiting(direction))).toBeNull();
      expect(screen.queryAllByText(NAMES_ENCRYPTION)).toEqual([]);
    });
    expect(connects()).toBe(0);
    expect(keyProviders.length).toBeGreaterThan(0);
    for (const made of keyProviders) expect(made.dispose).toHaveBeenCalledTimes(1);
    // One report for each join that could not encrypt, naming the session alone.
    expect(reported()).toHaveBeenCalledTimes(keyProviders.length);
    for (const call of reported().mock.calls) expect(call).toEqual([{ sessionId: SESSION_ID }]);
  });

  // L8-6: the native side can answer `false` and throw nothing.
  it('does not join when the phone answers that the key was not set', async () => {
    everyKeyProvider((made) => made.setSharedKey.mockResolvedValue(false));
    await renderIn('rtl', ui());
    expect(await screen.findByText(said('rtl', 'session.room.connectFailed'))).toBeTruthy();
    await advance(10 * 60_000);
    expect(connects()).toBe(0);
    expect(keyProviders).toHaveLength(1);
    expect(lastKeyProvider().dispose).toHaveBeenCalledTimes(1);
    expect(reported()).toHaveBeenCalledTimes(1);
  });

  it('does not join a phone whose build has no frame cryptor, and tries no more', async () => {
    RNKeyProvider.mockImplementationOnce(() => {
      throw new TypeError('WebRTCModule.frameCryptorFactoryCreateKeyProvider is not a function');
    });
    await renderIn('ltr', ui());
    expect(await screen.findByText(said('ltr', 'session.room.connectFailed'))).toBeTruthy();
    await advance(10 * 60_000);
    expect(rooms).toHaveLength(0);
    expect(join()).toHaveBeenCalledTimes(1);
    expect(reported()).toHaveBeenCalledTimes(1);
    expect(reported()).toHaveBeenCalledWith({ sessionId: SESSION_ID });
  });

  it('does not connect when encryption cannot be turned on: says why and tells the server once', async () => {
    everyRoom((made) => made.setE2EEEnabled.mockRejectedValue(new Error('e2ee not configured')));
    await renderIn('rtl', ui());
    expect(await screen.findByText(said('rtl', 'session.room.connectFailed'))).toBeTruthy();
    await advance(10 * 60_000);
    expect(connects()).toBe(0);
    expect(room().localParticipant.setMicrophoneEnabled).not.toHaveBeenCalled();
    expect(room().listenerCount()).toBe(0);
    expect(lastKeyProvider().dispose).toHaveBeenCalledTimes(1);
    expect(join()).toHaveBeenCalledTimes(1);
    expect(reported()).toHaveBeenCalledTimes(1);
    expect(reported()).toHaveBeenCalledWith({ sessionId: SESSION_ID });
    await screen.unmount();
    await renderIn('ltr', ui());
    expect(await screen.findByText(said('ltr', 'session.room.connectFailed'))).toBeTruthy();
  });

  it('leaves the room when the SDK raises an encryption error for this side, and tells the server once', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    const made = room();
    await act(async () => {
      made.emit(RoomEvent.EncryptionError, new Error('encryption failed'), made.localParticipant);
    });
    expect(screen.getByText(said('rtl', 'session.room.connectFailed'))).toBeTruthy();
    expect(made.disconnect).toHaveBeenCalledTimes(1);
    expect(made.listenerCount()).toBe(0);
    expect(watchers.size).toBe(0);
    expect(lastKeyProvider().dispose).toHaveBeenCalledTimes(1);
    await advance(10 * 60_000);
    expect(join()).toHaveBeenCalledTimes(1);
    expect(reported()).toHaveBeenCalledTimes(1);
  });

  it('leaves the room when this side’s frame cryptor cannot encrypt, and tells the server once', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    const made = room();
    await act(async () => {
      report('me', 'cryptor-microphone', 'encryptionFailed');
    });
    expect(screen.getByText(said('rtl', 'session.room.connectFailed'))).toBeTruthy();
    expect(made.disconnect).toHaveBeenCalledTimes(1);
    await advance(10 * 60_000);
    expect(join()).toHaveBeenCalledTimes(1);
    expect(reported()).toHaveBeenCalledTimes(1);
  });

  it('changes nothing on the screen when telling the server fails', async () => {
    reported().mockRejectedValue(apiError('RATE_LIMITED'));
    everyKeyProvider((made) => made.setSharedKey.mockRejectedValue(new Error('no frame cryptor')));
    await renderIn('rtl', ui());
    expect(await screen.findByText(said('rtl', 'session.room.connectFailed'))).toBeTruthy();
    await advance(60_000);
    expect(screen.getByText(said('rtl', 'session.room.connectFailed'))).toBeTruthy();
    expect(screen.queryByText(said('rtl', 'common.state.actionError'))).toBeNull();
    expect(screen.queryByText(said('rtl', 'common.state.rateLimited'))).toBeNull();
    expect(screen.queryByRole('button', { name: said('rtl', 'common.action.retry') })).toBeNull();
    expect(reported()).toHaveBeenCalledTimes(1);
    expect(join()).toHaveBeenCalledTimes(1);
  });

  it('plays no counterparty track that is not encrypted, and says so', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    const camera = new FakeRemotePublication(Track.Source.Camera, false);
    const microphone = new FakeRemotePublication(Track.Source.Microphone, false);
    const shared = new FakeRemotePublication(Track.Source.ScreenShare, false);
    await act(async () => {
      room().join('teacher-1', {
        [Track.Source.Camera]: camera,
        [Track.Source.Microphone]: microphone,
      });
      const remote = room().remoteParticipants.get('teacher-1');
      room().emit(RoomEvent.TrackSubscribed, camera.track, camera, remote);
      room().emit(RoomEvent.TrackSubscribed, microphone.track, microphone, remote);
      remote?.publications.set(Track.Source.ScreenShare, shared);
      room().emit(RoomEvent.TrackPublished, shared, remote);
    });
    // Audio plays natively once subscribed, so it is unsubscribed; no video of it is drawn.
    expect(microphone.setSubscribed).toHaveBeenCalledWith(false);
    expect(camera.setSubscribed).toHaveBeenCalledWith(false);
    expect(shared.setSubscribed).toHaveBeenCalledWith(false);
    expect(screen.queryByTestId('video:teacher-1:camera')).toBeNull();
    expect(screen.queryByTestId('video:teacher-1:screen_share')).toBeNull();
    expect(screen.getByText(said('rtl', 'session.room.counterpartyUnavailable'))).toBeTruthy();
  });

  // PR #159 r1 Minor 3: the screen's own guard, the second line of defence. A publication the
  // unsubscribe did not take (it stays subscribed, not encrypted) is still never drawn (mutant P8).
  it('draws no counterparty video that is not encrypted even while it stays subscribed', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    const camera = new FakeRemotePublication(Track.Source.Camera, false);
    camera.setSubscribed.mockImplementation(() => undefined);
    await act(async () => {
      room().join('teacher-1', { [Track.Source.Camera]: camera });
      const remote = room().remoteParticipants.get('teacher-1');
      room().emit(RoomEvent.TrackSubscribed, camera.track, camera, remote);
    });
    expect(camera.isSubscribed).toBe(true);
    expect(screen.queryByTestId('video:teacher-1:camera')).toBeNull();
    expect(screen.getByText(said('rtl', 'session.room.counterpartyUnavailable'))).toBeTruthy();
  });

  it('plays an encrypted counterparty track and says nothing of it', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    const camera = new FakeRemotePublication(Track.Source.Camera, true);
    const microphone = new FakeRemotePublication(Track.Source.Microphone, true);
    await act(async () => {
      room().join('teacher-1', {
        [Track.Source.Camera]: camera,
        [Track.Source.Microphone]: microphone,
      });
      const remote = room().remoteParticipants.get('teacher-1');
      room().emit(RoomEvent.TrackSubscribed, camera.track, camera, remote);
      room().emit(RoomEvent.TrackSubscribed, microphone.track, microphone, remote);
    });
    expect(camera.setSubscribed).not.toHaveBeenCalled();
    expect(microphone.setSubscribed).not.toHaveBeenCalled();
    expect(screen.getByTestId('video:teacher-1:camera')).toBeTruthy();
    expect(screen.queryByText(said('rtl', 'session.room.counterpartyUnavailable'))).toBeNull();
  });

  it('says in words that the counterparty’s frames cannot be decrypted, never a black picture', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    const camera = new FakeRemotePublication(Track.Source.Camera, true);
    await act(async () => {
      room().join('teacher-1', { [Track.Source.Camera]: camera });
      room().emit(
        RoomEvent.TrackSubscribed,
        camera.track,
        camera,
        room().remoteParticipants.get('teacher-1'),
      );
    });
    expect(screen.getByTestId('video:teacher-1:camera')).toBeTruthy();
    await act(async () => {
      report('teacher-1', 'cryptor-camera', 'decryptionFailed');
    });
    expect(screen.queryByTestId('video:teacher-1:camera')).toBeNull();
    expect(screen.getByText(said('rtl', 'session.room.counterpartyUnavailable'))).toBeTruthy();
    await act(async () => {
      report('teacher-1', 'cryptor-camera', 'ok');
    });
    expect(screen.getByTestId('video:teacher-1:camera')).toBeTruthy();
    expect(screen.queryByText(said('rtl', 'session.room.counterpartyUnavailable'))).toBeNull();
    await act(async () => {
      report('teacher-1', 'cryptor-microphone', 'missingKey');
    });
    expect(screen.getByText(said('rtl', 'session.room.counterpartyUnavailable'))).toBeTruthy();
    // This side's own cryptor saying all is well changes nothing of the counterparty's.
    await act(async () => {
      report('me', 'cryptor-own', 'ok');
    });
    expect(screen.getByText(said('rtl', 'session.room.counterpartyUnavailable'))).toBeTruthy();
  });

  it('drops the key and the cryptors’ watch when the room ends, and sets the grant’s key again in a room made again', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    const first = lastKeyProvider();
    expect(watchers.size).toBe(1);
    await lose();
    expect(first.dispose).toHaveBeenCalledTimes(1);
    expect(watchers.size).toBe(0);
    await advance(2_000);
    expect(keyProviders).toHaveLength(2);
    const second = lastKeyProvider();
    expect(second.keys).toEqual([KEY_BYTES]);
    expect(watchers.size).toBe(1);
    const left = room();
    await press('rtl', 'session.room.bar.leave');
    await advance(0);
    expect(second.dispose).toHaveBeenCalledTimes(1);
    expect(firstCall(second.dispose)).toBeGreaterThan(firstCall(left.disconnect));
    expect(watchers.size).toBe(0);
  });

  it('puts the key in no storage and in no console line, even when it cannot be set', async () => {
    const SecureStore = jest.requireMock<{ setItemAsync: jest.Mock }>('expo-secure-store');
    const lines = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      jest.spyOn(console, method).mockImplementation(() => undefined),
    );
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    nextKeyProvider((made) => made.setSharedKey.mockRejectedValueOnce(new Error('no key')));
    await lose();
    await advance(2_000);
    expect(screen.getByText(said('rtl', 'session.room.connectFailed'))).toBeTruthy();
    await screen.unmount();
    await advance(0);
    const text = (value: unknown): string => {
      if (typeof value === 'string') return value;
      try {
        return JSON.stringify(value) ?? String(value);
      } catch {
        return String(value);
      }
    };
    const written = [
      ...lines.flatMap((line) => line.mock.calls),
      ...SecureStore.setItemAsync.mock.calls,
    ]
      .flat()
      .map(text);
    expect(written.filter((line) => line.includes(KEY))).toEqual([]);
    expect(keyProviders).toHaveLength(2);
  });
});

// 004:T093 (SRS DEC-144; FR-517; the notes items 33, 34, 50هـ, 50ز, 50أ2 أ): the room's new look. Dark in
// both appearances (the cases above draw each direction under both); the counterparty centred; the
// participant's own video a small tile only while the camera is on, a tap swapping the two; the flip
// beside «⋯» while the camera is on; the name and «متبقي {n} دقيقة» at the top, the warning
// «تنتهي الحلقة بعد {m:ss}» in the last `room_end_warning_minutes`; the microphone, the camera, the
// share, the chat (over the room) and leaving; «⋯» with the problem report; each state's screen.
describe('RoomScreen: the new look (004:T093, FR-517)', () => {
  const END_WARNING = 5;
  const withWarning = async () => {
    const config = await mockApi.value.client.publicConfig();
    mockApi.value.client.publicConfig.mockResolvedValue({
      ...config,
      roomEndWarningMinutes: END_WARNING,
    });
  };

  it('says the minutes left at 5:01 before the end, and turns into the warning at 5:00', async () => {
    await withWarning();
    for (const direction of ['rtl', 'ltr'] as const) {
      jest.setSystemTime(new Date('2026-11-11T16:39:59.000Z'));
      await renderIn(direction, ui());
      await screen.findByText(waiting(direction));
      expect(
        await screen.findByText(said(direction, 'session.room.remaining', { minutes: 6 })),
      ).toBeTruthy();
      const warning = said(direction, 'session.room.endsIn', {
        time: formatCountdown(300, localeOf(direction)),
      });
      expect(screen.queryByText(warning)).toBeNull();
      await advance(1_000);
      expect(screen.getByText(warning)).toBeTruthy();
      expect(
        screen.queryByText(said(direction, 'session.room.remaining', { minutes: 5 })),
      ).toBeNull();
      await screen.unmount();
    }
  });

  it('draws the own video as a small tile only while the camera is on, and a tap swaps the two', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await act(async () => {
      room().join('teacher-1');
    });
    const remote = room().remoteParticipants.get('teacher-1');
    await act(async () => {
      const camera = new FakeRemotePublication(Track.Source.Camera, true);
      remote?.publications.set(Track.Source.Camera, camera);
      room().emit(RoomEvent.TrackSubscribed, camera.track, camera, remote);
    });
    expect(screen.queryByTestId('room-self-tile')).toBeNull();
    expect(
      within(screen.getByTestId('room-stage')).getByTestId('video:teacher-1:camera'),
    ).toBeTruthy();
    await press('rtl', 'session.room.bar.cameraOff');
    await advance(0);
    const tile = () => within(screen.getByTestId('room-self-tile'));
    const stage = () => within(screen.getByTestId('room-stage'));
    expect(tile().getByTestId('video:me:camera')).toBeTruthy();
    expect(stage().getByTestId('video:teacher-1:camera')).toBeTruthy();
    await press('rtl', 'session.room.swap');
    expect(tile().getByTestId('video:teacher-1:camera')).toBeTruthy();
    expect(stage().getByTestId('video:me:camera')).toBeTruthy();
    await press('rtl', 'session.room.swap');
    expect(tile().getByTestId('video:me:camera')).toBeTruthy();
    // Swapped, then the camera off: the tile goes and the counterparty is in the middle again.
    await press('rtl', 'session.room.swap');
    await press('rtl', 'session.room.bar.camera');
    await advance(0);
    expect(screen.queryByTestId('room-self-tile')).toBeNull();
    expect(screen.queryByTestId('video:me:camera')).toBeNull();
    expect(stage().getByTestId('video:teacher-1:camera')).toBeTruthy();
  });

  it('flips the camera between the front and the back, the flip offered only while it is on', async () => {
    await renderIn('ltr', ui());
    await screen.findByText(waiting('ltr'));
    const flip = said('ltr', 'session.room.flipCamera');
    expect(screen.queryByRole('button', { name: flip })).toBeNull();
    await press('ltr', 'session.room.bar.cameraOff');
    await advance(0);
    const restart = room().localParticipant.cameraTrack.restartTrack;
    await press('ltr', 'session.room.flipCamera');
    await advance(0);
    expect(restart).toHaveBeenLastCalledWith({ facingMode: 'environment' });
    await press('ltr', 'session.room.flipCamera');
    await advance(0);
    expect(restart).toHaveBeenLastCalledWith({ facingMode: 'user' });
    await press('ltr', 'session.room.bar.camera');
    await advance(0);
    expect(screen.queryByRole('button', { name: flip })).toBeNull();
  });

  it('mutes and unmutes the microphone, asking the API for nothing', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    const microphone = room().localParticipant.setMicrophoneEnabled;
    await press('rtl', 'session.room.bar.microphone');
    await advance(0);
    expect(microphone).toHaveBeenLastCalledWith(false);
    await press('rtl', 'session.room.bar.muted');
    await advance(0);
    expect(microphone).toHaveBeenLastCalledWith(true);
    expect(join()).toHaveBeenCalledTimes(1);
  });

  // Q-C3 (b) (the owner, 2026-12-14): the chat's thread (lane E's, exported from `ChatScreen.tsx`) in
  // a sheet over the room: the room stays mounted and joined beneath it, no route is pushed, and
  // closing the sheet leaves the room as it was. The thread is the chat's own: its messages, its
  // composer, and a block's lines as lane E drew them (R3 T094, FR-518); «حظر» under the thread's
  // three dots «خيارات المحادثة», as on the chat's screen (R3 T094, the owner's point 3, 2026-12-14).
  describe('the chat in a sheet over the room (Q-C3 (b))', () => {
    const MESSAGE = 'نبدأ التسميع من الآية 12.';
    const chatList = jest.fn<(input: unknown) => Promise<unknown>>();
    const withChat = (answer: object) => {
      chatList.mockReset();
      chatList.mockResolvedValue({
        messages: [
          {
            messageId: '0193a6f0-0000-7000-8000-0000000000f1',
            mine: false,
            body: MESSAGE,
            sentAt: '2026-11-11T15:59:00.000Z',
            purged: false,
          },
        ],
        ...answer,
      });
      Object.assign(mockApi.api, {
        chat: {
          list: { query: chatList },
          send: { mutate: jest.fn() },
          attachmentLink: { query: jest.fn() },
          block: { mutate: jest.fn() },
          unblock: { mutate: jest.fn() },
        },
      });
    };

    for (const direction of ['rtl', 'ltr'] as const) {
      it(`opens the thread in a sheet over the joined room, pushing no route (${direction})`, async () => {
        withChat({ blockEnabled: true });
        await renderIn(direction, ui());
        await screen.findByText(waiting(direction));
        await press(direction, 'session.room.a11y.chat');
        await advance(0);
        expect(await screen.findByText(MESSAGE)).toBeTruthy();
        expect(chatList).toHaveBeenCalledWith({ enrollmentId: ENROLLMENT_ID });
        // The sheet's title beside the bar's caption (002:T241).
        expect(screen.getAllByText(said(direction, 'chat.thread.title'))).toHaveLength(2);
        expect(screen.getByLabelText(said(direction, 'chat.message'))).toBeTruthy();
        expect(
          screen.queryByRole('button', { name: said(direction, 'chat.block.action') }),
        ).toBeNull();
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'chat.a11y.options') }),
        );
        expect(
          screen.getAllByRole('menuitem').map((item) => item.props.accessibilityLabel as string),
        ).toEqual([said(direction, 'chat.block.action')]);
        await fireEvent.press(
          screen.getByRole('menuitem', { name: said(direction, 'chat.block.action') }),
        );
        expect(
          await screen.findByText(
            said(direction, 'chat.block.confirmTitle', { name: 'يوسف أحمد' }),
          ),
        ).toBeTruthy();
        await fireEvent.press(screen.getByText(said(direction, 'common.action.cancel')));
        // The room is still there beneath the sheet, joined; nothing navigated.
        expect(screen.getByText(waiting(direction))).toBeTruthy();
        expect(mockPush).not.toHaveBeenCalled();
        expect(mockBack).not.toHaveBeenCalled();
        expect(room().disconnect).not.toHaveBeenCalled();
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'common.a11y.close') }),
        );
        expect(screen.queryByText(MESSAGE)).toBeNull();
        expect(screen.getByText(waiting(direction))).toBeTruthy();
        expect(room().disconnect).not.toHaveBeenCalled();
      });

      it(`keeps the blocked side neutral in the sheet: the line, no composer, no «حظر» (${direction})`, async () => {
        withChat({ block: { byMe: false }, blockEnabled: false });
        await renderIn(direction, ui());
        await screen.findByText(waiting(direction));
        await press(direction, 'session.room.a11y.chat');
        await advance(0);
        expect(await screen.findByText(said(direction, 'chat.block.unavailable'))).toBeTruthy();
        expect(screen.queryByLabelText(said(direction, 'chat.message'))).toBeNull();
        expect(
          screen.queryByRole('button', { name: said(direction, 'chat.block.action') }),
        ).toBeNull();
        expect(
          screen.queryByRole('button', { name: said(direction, 'chat.a11y.options') }),
        ).toBeNull();
        expect(screen.queryByText(said(direction, 'chat.block.byMe'))).toBeNull();
        expect(mockPush).not.toHaveBeenCalled();
      });
    }
  });

  it('opens the problem report from «⋯»', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await press('rtl', 'session.room.more');
    await fireEvent.press(
      screen.getByRole('menuitem', { name: said('rtl', 'session.room.reportProblem') }),
    );
    expect(
      await screen.findByText(translate('ar', 'student.report.title', { teacher: 'يوسف أحمد' })),
    ).toBeTruthy();
  });

  it('says «أنت تشارك شاشتك» while sharing, and «إيقاف المشاركة» stops it', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await press('rtl', 'session.room.shareScreen');
    await press('rtl', 'common.action.continue');
    await advance(0);
    expect(screen.getByText(said('rtl', 'session.room.youAreSharing'))).toBeTruthy();
    await press('rtl', 'session.room.stopSharing');
    await advance(0);
    expect(room().localParticipant.setScreenShareEnabled).toHaveBeenLastCalledWith(false);
    expect(screen.queryByText(said('rtl', 'session.room.youAreSharing'))).toBeNull();
  });

  it('draws each state on the dark tokens in the light appearance', async () => {
    // Waiting for the other party, then the connection being rejoined.
    let rendered = await renderIn('rtl', ui(), 'light');
    await screen.findByText(waiting('rtl'));
    expectTokenColours(rendered, 'dark');
    await act(async () => {
      room().emit(RoomEvent.Reconnecting);
    });
    expect(screen.getByText(said('rtl', 'session.room.reconnecting'))).toBeTruthy();
    expectTokenColours(rendered, 'dark');
    await rendered.unmount();

    // The camera not allowed, with the settings.
    request.mockResolvedValue(PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN);
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    rendered = await renderIn('ltr', ui(), 'light');
    await screen.findByText(waiting('ltr'));
    await press('ltr', 'session.room.bar.cameraOff');
    expect(await screen.findByText(said('ltr', 'session.room.cameraDenied'))).toBeTruthy();
    expectTokenColours(rendered, 'dark');
    await press('ltr', 'session.pre.permission.openSettings');
    expect(openSettings).toHaveBeenCalledTimes(1);
    await rendered.unmount();

    // Joined from another device.
    rendered = await renderIn('rtl', ui(), 'light');
    await screen.findByText(waiting('rtl'));
    await lose(DisconnectReason.DUPLICATE_IDENTITY);
    expect(screen.getByText(said('rtl', 'session.room.anotherDevice.message'))).toBeTruthy();
    expectTokenColours(rendered, 'dark');
    await rendered.unmount();

    // Failed to connect.
    join().mockRejectedValueOnce(new Error('offline'));
    rendered = await renderIn('rtl', ui(), 'light');
    expect(
      await screen.findByRole('button', { name: said('rtl', 'common.action.retry') }),
    ).toBeTruthy();
    expectTokenColours(rendered, 'dark');
    await rendered.unmount();

    // The ended screen.
    jest.setSystemTime(new Date('2026-11-11T16:44:50.000Z'));
    rendered = await renderIn('rtl', ui(), 'light');
    await screen.findByText(waiting('rtl'));
    join().mockRejectedValue(new Error('offline'));
    await lose();
    await advance(10_000);
    expect(screen.getByText(said('rtl', 'session.room.ended'))).toBeTruthy();
    expectTokenColours(rendered, 'dark');
  });
});

// 004:T093, the owner's answers to lane C (Q-C1 (a), Q-C2 (a), Q-C4 (a)): a weak connection said from
// the SDK's own connection quality for this side, the camera untouched; the audio route chosen under
// «⋯» from the outputs the SDK lists; the room, once ended, gives way to the session's past screen.
describe('RoomScreen: the connection quality, the audio route and the end (004:T093, Q-C1, Q-C2, Q-C4)', () => {
  const quality = async (level: string, participant: unknown) => {
    await act(async () => {
      room().emit(RoomEvent.ConnectionQualityChanged, level, participant);
    });
  };

  it('says the connection is weak while this side’s quality is poor, and changes nothing of the camera', async () => {
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await press('rtl', 'session.room.bar.cameraOff');
    await advance(0);
    const notice = said('rtl', 'session.room.poorConnection');
    await quality(ConnectionQuality.Poor, room().localParticipant);
    expect(screen.getByText(notice)).toBeTruthy();
    expect(room().localParticipant.setCameraEnabled).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('video:me:camera')).toBeTruthy();
    await quality(ConnectionQuality.Good, room().localParticipant);
    expect(screen.queryByText(notice)).toBeNull();
  });

  it('says nothing of the counterparty’s own quality', async () => {
    await renderIn('ltr', ui());
    await screen.findByText(waiting('ltr'));
    await act(async () => {
      room().join('teacher-1');
    });
    await quality(ConnectionQuality.Poor, room().remoteParticipants.get('teacher-1'));
    expect(screen.queryByText(said('ltr', 'session.room.poorConnection'))).toBeNull();
  });

  it('offers the outputs the SDK lists under «⋯», and selects the one pressed', async () => {
    getOutputs.mockResolvedValue(['speaker', 'earpiece', 'something_else']);
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    await press('rtl', 'session.room.more');
    await advance(0);
    const speaker = said('rtl', 'session.room.audioRoute.speaker');
    expect(
      screen.getByRole('menuitem', { name: said('rtl', 'session.room.audioRoute.earpiece') }),
    ).toBeTruthy();
    expect(screen.getAllByRole('menuitem')).toHaveLength(3);
    await fireEvent.press(screen.getByRole('menuitem', { name: speaker }));
    await advance(0);
    expect(selectOutput).toHaveBeenCalledWith('speaker');
  });

  it('opens the session’s past screen once the room has ended, after the audio stops', async () => {
    jest.setSystemTime(new Date('2026-11-11T16:44:50.000Z'));
    await renderIn('rtl', ui());
    await screen.findByText(waiting('rtl'));
    join().mockRejectedValue(new Error('offline'));
    await lose();
    await advance(10_000);
    expect(openEnded).toHaveBeenCalledTimes(1);
    expect(openEnded).toHaveBeenCalledWith({ enrollmentId: ENROLLMENT_ID, sessionId: SESSION_ID });
    expect(stopAudio.mock.invocationCallOrder.at(-1) ?? Infinity).toBeLessThan(
      openEnded.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mockBack).not.toHaveBeenCalled();
  });
});
