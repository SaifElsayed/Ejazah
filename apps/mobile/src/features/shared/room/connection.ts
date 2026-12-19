// T019 of specs/004-sessions (FR-433, FR-435, FR-436, FR-500; research R-316; the notes under T019):
// one participant's connection to the session's room, through LiveKit's client SDK, for as long as
// the room screen is open. It starts the audio session, asks `sessions.join` for the provider's
// address and a token bound to this session and this participant, connects with them and turns the
// microphone on: audio in every session (FR-433). The camera and the screen share are the
// participant's own choice, off until turned on, and nothing about them goes to the API: they are
// published to the room alone. Before the whole screen is shared, FR-500's warning is shown every
// time, and only its «متابعة» starts the share (Android's own prompt comes after).
//
// A dropped connection is the SDK's to rejoin (`Reconnecting` → `Reconnected`). A room the SDK gave
// up on (`Disconnected`, not by the participant) is asked of `sessions.join` again on `rejoin.ts`'
// schedule, in a room made again, the camera turned back on when it was on; a final refusal ends
// the tries, and so does the scheduled end (the join's `validUntil`): no try is made after it.
// `DUPLICATE_IDENTITY` (the same account joined from another device; the owner's decision of
// 2026-11-08, the note under T019) makes no automatic try, or the two devices would push each other
// out until the end: the screen says so and offers the room back until the scheduled end (FR-435),
// each press one `sessions.join` and no backoff after it.
// Leaving (or the screen going away) clears the timer, drops every listener, disconnects, then stops
// the audio session; a step that refuses or never answers does not keep the participant in the room
// (the device check of 2026-11-09). The screen's track is held before it is published and released
// when its share ends, however it ends: stopping it alone leaves the capture and its foreground
// service running. The share runs under `lib/room-keep-alive.ts`, started while the app is visible,
// before Android's prompts, and stopped with the share. One share starts at a time, stopping it is
// bounded as leaving is (PR #130's review, round 1), and none starts while one stops (round 2).
// Nothing here outlives the screen.
//
// B40a, T019's follow-up (b): a first join refused `JOIN_NOT_OPEN` (the phone's clock ahead of the
// server's) says when joining opens and asks `sessions.join` again on the same schedule as a lost
// room (`rejoin.ts`, no new constant), until it joins, a final refusal, or the scheduled end
// (`sessions.get`'s `endsAt`, which the screen hands in); a try with no answer is tried again.
// T065: a first join that failed keeps its error, so the screen can say `RATE_LIMITED`'s time.
//
// 004:T084 (R1b; SRS DEC-102, DEC-105, NFR-SEC-13, R-HONEST): every room is encrypted end to end
// with the session's key (`sessions.join`'s `mediaKey`), or not joined at all. The key is set in
// the phone's frame cryptor and awaited (`encryption.ts`), the `Room` is made with the SDK's
// manager, and `setE2EEEnabled(true)` runs before `connect`, so nothing is published unencrypted
// (livekit-client 2.23.0 `Room.ts:539-556`, `LocalParticipant.ts:493-507`). A key that cannot be
// set, encryption that cannot be turned on, or this side's encryption failing in the room leaves
// it: the screen says the session could not connect, `sessions.encryptionFailed` is told once and
// its own failure changes nothing, and no try follows. A counterparty track that is not encrypted
// is unsubscribed (audio plays natively once subscribed); it, and frames that cannot be decrypted,
// are said to be unavailable, not drawn black. The screen never names the encryption (DEC-107).
// The key is in memory only and dropped with the room.
//
// 004:T093 (SRS DEC-144, FR-517): the room's new look adds the microphone's mute (the participant's
// own, kept through a room made again) and the flip of a camera that is on between the front and
// the back (the SDK's `restartTrack` with a facing mode); the API hears of neither. The owner's
// answers to lane C, Q-C1 (a): this side's connection quality from the SDK (`ConnectionQualityChanged`),
// «poor» drawn as a notice, with no change to the camera or the media.
//
// 004:T104 (decision 5; M5): from the join the screen is kept on (`expo-keep-awake`) and the lesson
// kept alive behind another app by the same service, with the lesson's notice, the notification's
// permission asked first. Both last through a room lost and joined again, and stop at leaving or at
// a state the room does not go on from; a share then starts no second service. A service that does
// not start leaves the room as it is, and a share starts its own as before.
import type { SessionsJoinOutput } from '@ijazah/contracts';
import { secondsUntil } from '@ijazah/time/calendar';
import type { TrackReference } from '@livekit/react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import {
  ConnectionQuality,
  DisconnectReason,
  type Participant,
  type RemoteTrackPublication,
  Room,
  RoomEvent,
  Track,
  TrackEvent,
} from 'livekit-client';

import { errorCodeOf, errorDetailsOf } from '../../../lib/client';
import { startAudio, stopAudio } from '../../../lib/livekit';
import { startRoomKeepAlive, stopRoomKeepAlive } from '../../../lib/room-keep-alive';
import { encryptionFor, type MediaEncryption } from './encryption';
import { type CryptionChange, watchFrameCryption } from './frame-cryption';
import { askAccess, askNotifications } from './permissions';
import { isFinalRefusal, rejoinDelayMs } from './rejoin';

export type RoomPhase =
  | { readonly kind: 'connecting' }
  | { readonly kind: 'connected' }
  /** The SDK rejoins a dropped connection, or the room is asked of `sessions.join` again. */
  | { readonly kind: 'reconnecting' }
  /** `JOIN_NOT_OPEN` on the first join: the phone's clock ran ahead of the server's. */
  | { readonly kind: 'notOpen'; readonly opensAt: string | undefined }
  /** A final refusal: the session cannot be joined. */
  | { readonly kind: 'refused' }
  /** The same account joined from another device: no automatic try; the room can be taken back. */
  | { readonly kind: 'anotherDevice' }
  /** The first join had no answer; the participant may try again. `error`: what refused it (T065). */
  | { readonly kind: 'failed'; readonly error?: unknown }
  /** The room was lost and the scheduled end came before it could be joined again. */
  | { readonly kind: 'ended' }
  /** 004:T084: this phone could not encrypt; the room was not joined, or was left. */
  | { readonly kind: 'encryptionFailed' };

export interface RoomView {
  readonly counterpartyPresent: boolean;
  readonly counterpartyCamera: TrackReference | undefined;
  readonly counterpartyScreen: TrackReference | undefined;
  readonly ownCamera: TrackReference | undefined;
  readonly cameraOn: boolean;
  /** 004:T093: the participant's microphone is on (it is at every join; they may mute it). */
  readonly microphoneOn: boolean;
  /** 004:T093 (Q-C1 (a)): this side's connection quality is poor, as the SDK reports it. */
  readonly weakConnection: boolean;
  readonly sharing: boolean;
  /** Android refused the camera. */
  readonly cameraRefused: boolean;
  /** Turning the camera or the share on or off failed. */
  readonly deviceFailed: boolean;
  /** FR-500's warning is open. */
  readonly shareWarningOpen: boolean;
  /** A share is starting: no second one is offered. */
  readonly startingShare: boolean;
  /** A share is stopping: no new one is offered until the stop has settled. */
  readonly stoppingShare: boolean;
  /** 004:T084: a counterparty track came unencrypted: it is not played. */
  readonly counterpartyUnencrypted: boolean;
  /** A counterparty frame cryptor cannot decrypt: none of their video is drawn. */
  readonly counterpartyUndecryptable: boolean;
}

const MS_PER_SECOND = 1_000;
/** A counterparty cryptor's states in which its frames cannot be read (`frame-cryption.ts`). */
const UNREADABLE = new Set(['decryptionFailed', 'missingKey', 'internalError']);
/** This side's cryptor's states in which its media goes out unencrypted or not at all. */
const UNSENDABLE = new Set(['encryptionFailed', 'missingKey', 'internalError']);
/** The counterparty's tracks whose encryption is checked. */
const MEDIA_SOURCES = [Track.Source.Microphone, Track.Source.Camera, Track.Source.ScreenShare];
/** How long leaving waits for each of its steps: the SDK's disconnect was seen never to answer. */
const LEAVE_WAIT_MS = 5_000;
/** 004:T104: the keep-awake's tag, the room's own. */
const AWAKE_TAG = 'room';
/** 004:T104: the states the room does not go on from; the lesson's hold ends at them. */
const FINAL_PHASES = new Set<RoomPhase['kind']>([
  'ended',
  'refused',
  'encryptionFailed',
  'anotherDevice',
  'failed',
]);

/** react-native-webrtc's track: `release()` alone disposes the capture and ends its service. */
interface NativeTrack {
  release(): void;
}

/** The words of the notification that stays for the whole share. */
export interface ShareNotice {
  readonly title: string;
  readonly text: string;
}

/** Resolves when `work` settles, either way, or after `LEAVE_WAIT_MS`. */
function settled(work: Promise<unknown>): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, LEAVE_WAIT_MS);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    work.then(done, done);
  });
}

/**
 * Who asked for a join: the screen opening, the schedule after a loss, the participant's press, or
 * the schedule after `JOIN_NOT_OPEN` (follow-up (b)).
 */
type AttemptMode = 'first' | 'again' | 'takeBack' | 'notOpen';

export class RoomConnection {
  phase: RoomPhase = { kind: 'connecting' };
  private room: Room | undefined;
  /** The room's connection succeeded and it has not been dropped since. */
  private joined = false;
  private closed = false;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private endsAt: string | undefined;
  private cameraWanted = false;
  /** 004:T093: the microphone as the participant left it, kept through a room made again. */
  private microphoneWanted = true;
  /** 004:T093: the camera faces the participant; a camera turned on starts at the front. */
  private facingFront = true;
  /** 004:T093 (Q-C1 (a)): the SDK's last word on this side's connection quality was «poor». */
  private weakConnection = false;
  private cameraRefused = false;
  private deviceFailed = false;
  private shareWarningOpen = false;
  /** From «متابعة» until the share is published or given up. */
  private startingShare = false;
  /** From «إيقاف» until the stop has settled or its wait ran out. */
  private stoppingShare = false;
  private closing: Promise<void> | undefined;
  private shareTrack: NativeTrack | undefined;
  /** The share's own service, started when the lesson's is not running. */
  private keepingAlive = false;
  /** 004:T104: the lesson's hold (the screen on, the service), from the join. */
  private lesson: 'off' | 'starting' | 'on' = 'off';
  /** 004:T104: the lesson's service starting; a share waits for it. */
  private lessonStart: Promise<void> | undefined;
  private askedNotifications = false;
  /** 004:T084: the current room's key, and the watch of its frame cryptors. */
  private encryption: MediaEncryption | undefined;
  private unwatch: (() => void) | undefined;
  /** The counterparty's cryptors that cannot decrypt now, by id. */
  private readonly undecryptable = new Set<string>();

  constructor(
    private readonly join: () => Promise<SessionsJoinOutput>,
    private readonly changed: () => void,
    /** 004:T084: `sessions.encryptionFailed` for this session (DEC-105). */
    private readonly reportEncryptionFailure: () => Promise<unknown>,
    /** The session's scheduled end (`sessions.get`'s `endsAt`), when the screen has read it. */
    private readonly scheduledEnd: () => string | undefined = () => undefined,
    /** 004:T104: the words of the notification that stays for the whole lesson. */
    private readonly lessonNotice?: ShareNotice,
  ) {}

  /** Starts the audio session, then the first join. */
  async start(): Promise<void> {
    try {
      await startAudio();
    } catch {
      this.set({ kind: 'failed' });
      return;
    }
    if (!this.closed) await this.attempt('first');
  }

  /** «الدخول من هذا الجهاز»: one `sessions.join`, and no backoff after it. */
  takeBack(): void {
    if (this.closed || this.phase.kind !== 'anotherDevice') return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.set({ kind: 'connecting' });
    void this.attempt('takeBack');
  }

  /** The first join again, after it had no answer. */
  retry(): void {
    if (this.closed || this.phase.kind !== 'failed') return;
    this.set({ kind: 'connecting' });
    void this.attempt('first');
  }

  view(): RoomView {
    const room = this.joined ? this.room : undefined;
    const remote = room?.remoteParticipants.values().next().value;
    const local = room?.localParticipant;
    const undecryptable = this.undecryptable.size > 0;
    /** A counterparty video drawn only when it is encrypted and its frames can be read. */
    const counterpartyTrack = (source: Track.Source) => {
      const track = trackOf(remote, source);
      return undecryptable || track?.publication.isEncrypted !== true ? undefined : track;
    };
    return {
      counterpartyPresent: remote !== undefined,
      counterpartyCamera: counterpartyTrack(Track.Source.Camera),
      counterpartyScreen: counterpartyTrack(Track.Source.ScreenShare),
      ownCamera: trackOf(local, Track.Source.Camera),
      cameraOn: local?.isCameraEnabled ?? false,
      microphoneOn: local?.isMicrophoneEnabled ?? false,
      weakConnection: this.joined && this.weakConnection,
      sharing: local?.isScreenShareEnabled ?? false,
      cameraRefused: this.cameraRefused,
      deviceFailed: this.deviceFailed,
      shareWarningOpen: this.shareWarningOpen,
      startingShare: this.startingShare,
      stoppingShare: this.stoppingShare,
      counterpartyUnencrypted: MEDIA_SOURCES.some(
        (source) => remote?.getTrackPublication(source)?.isEncrypted === false,
      ),
      counterpartyUndecryptable: undecryptable,
    };
  }

  /** Turns the camera on (asking Android for it) or off; the API hears nothing of it. */
  async toggleCamera(): Promise<void> {
    const room = this.joined ? this.room : undefined;
    if (room === undefined) return;
    const turnOn = !room.localParticipant.isCameraEnabled;
    if (turnOn && (await askAccess('camera')) !== 'granted') {
      this.cameraRefused = true;
      this.changed();
      return;
    }
    this.cameraRefused = false;
    if (await this.device(() => room.localParticipant.setCameraEnabled(turnOn))) {
      this.cameraWanted = turnOn;
      if (turnOn) this.facingFront = true;
    }
  }

  /** 004:T093 (FR-517): mutes or unmutes the microphone; the API hears nothing of it. */
  async toggleMicrophone(): Promise<void> {
    const room = this.joined ? this.room : undefined;
    if (room === undefined) return;
    const turnOn = !room.localParticipant.isMicrophoneEnabled;
    if (await this.device(() => room.localParticipant.setMicrophoneEnabled(turnOn))) {
      this.microphoneWanted = turnOn;
    }
  }

  /** 004:T093 (FR-517): the camera that is on turned to the back, or to the front again. */
  async flipCamera(): Promise<void> {
    const room = this.joined ? this.room : undefined;
    const track = room?.localParticipant.getTrackPublication(Track.Source.Camera)?.track;
    if (track === undefined) return;
    const front = !this.facingFront;
    const facingMode = front ? 'user' : 'environment';
    if (await this.device(() => track.restartTrack({ facingMode }))) this.facingFront = front;
  }

  /** FR-500: the warning first, every time; none while a share is starting or stopping. */
  askToShare(): void {
    if (this.startingShare || this.stoppingShare) return;
    this.shareWarningOpen = true;
    this.changed();
  }

  /** The warning's «إلغاء»: nothing is shared and nothing is sent. */
  cancelShare(): void {
    this.shareWarningOpen = false;
    this.changed();
  }

  /**
   * The warning's «متابعة»: the share starts, Android asking its own permission. One at a time
   * (PR #130's review, round 1): a second start would overwrite the held track, which nothing could
   * then release.
   */
  async confirmShare(notice: ShareNotice): Promise<void> {
    if (this.startingShare || this.stoppingShare) return;
    this.startingShare = true;
    try {
      this.shareWarningOpen = false;
      this.changed();
      const room = this.joined ? this.room : undefined;
      if (room === undefined) return;
      if (!(await this.device(() => this.share(room, notice)))) this.endShare();
    } finally {
      this.startingShare = false;
      this.changed();
    }
  }

  /** The notification's permission, the service, then Android's prompts; the track held before it is published. */
  private async share(room: Room, notice: ShareNotice): Promise<void> {
    await this.askNotificationsOnce();
    if (this.closed || this.room !== room) return;
    // 004:T104: the lesson's service already keeps the room alive; no second one.
    await this.lessonStart;
    const own = this.lesson !== 'on';
    if (own) {
      this.keepingAlive = true;
      await startRoomKeepAlive(notice.title, notice.text);
    }
    if (this.closed || this.room !== room) {
      // Leaving or the lost room already turned `keepingAlive` off, perhaps before the task ran.
      this.keepingAlive = own;
      this.endShare();
      return;
    }
    const [track] = await room.localParticipant.createScreenTracks();
    if (track === undefined) throw new Error('Android gave no screen track.');
    const held = track.mediaStreamTrack as unknown as NativeTrack;
    this.shareTrack = held;
    track.once(TrackEvent.Ended, () => {
      if (this.shareTrack === held) this.endShare();
      this.changed();
    });
    if (this.closed || this.room !== room) {
      this.endShare();
      return;
    }
    await room.localParticipant.publishTrack(track);
  }

  /**
   * The capture released and the service stopped whichever way the SDK answers, and after
   * `LEAVE_WAIT_MS` when it does not (PR #130's review, round 1, Minor 2). One at a time, and no
   * share starts meanwhile (round 2): the SDK unpublishes, and says so, before it negotiates, and
   * this late `endShare()` would end a share started in between.
   */
  async stopShare(): Promise<void> {
    if (this.stoppingShare) return;
    this.stoppingShare = true;
    try {
      const room = this.joined ? this.room : undefined;
      if (room === undefined) return;
      await settled(room.localParticipant.setScreenShareEnabled(false));
      this.endShare();
    } finally {
      this.stoppingShare = false;
      this.changed();
    }
  }

  /** Leaves the room: no timer, no listener, the connection closed, then the audio session stopped. */
  close(): Promise<void> {
    this.closing ??= this.shut();
    return this.closing;
  }

  private async shut(): Promise<void> {
    this.closed = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    const room = this.room;
    this.room = undefined;
    this.joined = false;
    if (room !== undefined) {
      room.removeAllListeners();
      await settled(room.disconnect());
    }
    this.forgetEncryption();
    this.endShare();
    this.releaseLesson();
    await settled(stopAudio());
  }

  private async askNotificationsOnce(): Promise<void> {
    if (this.askedNotifications) return;
    this.askedNotifications = true;
    await askNotifications();
  }

  /** 004:T104: at a join, the screen kept on and the lesson's service started, once. */
  private holdLesson(): void {
    if (this.lesson !== 'off' || this.lessonNotice === undefined) return;
    this.lesson = 'starting';
    activateKeepAwakeAsync(AWAKE_TAG).catch(() => undefined);
    this.lessonStart = this.startLesson(this.lessonNotice);
  }

  private async startLesson(notice: ShareNotice): Promise<void> {
    try {
      await this.askNotificationsOnce();
      if (this.lesson !== 'starting') return;
      await startRoomKeepAlive(notice.title, notice.text);
    } catch {
      // Fail-open: the room goes on without it; a start that ran out of time may have reached the
      // service, so it is stopped.
      if (this.lesson === 'starting') this.lesson = 'off';
      stopRoomKeepAlive();
      return;
    } finally {
      this.lessonStart = undefined;
    }
    if (this.lesson === 'starting') this.lesson = 'on';
    // Released while it started: stopped now that it runs.
    else stopRoomKeepAlive();
  }

  /** 004:T104: at leaving or a final state, the screen let sleep and the service stopped, once. */
  private releaseLesson(): void {
    if (this.lesson === 'off') return;
    const was = this.lesson;
    this.lesson = 'off';
    deactivateKeepAwake(AWAKE_TAG).catch(() => undefined);
    if (was === 'on') stopRoomKeepAlive();
  }

  /** However the share ended: the capture released and the service stopped, once. */
  private endShare(): void {
    this.shareTrack?.release();
    this.shareTrack = undefined;
    if (this.keepingAlive) {
      this.keepingAlive = false;
      stopRoomKeepAlive();
    }
  }

  private async attempt(mode: AttemptMode): Promise<void> {
    let grant: SessionsJoinOutput;
    try {
      grant = await this.join();
    } catch (error) {
      if (!this.closed) this.refused(error, mode);
      return;
    }
    if (this.closed) return;
    this.endsAt = grant.validUntil;
    const room = await this.encryptedRoom(grant.mediaKey);
    if (room === undefined) return;
    try {
      await room.connect(grant.serverUrl, grant.token);
      if (this.closed || this.room !== room) return;
      this.joined = true;
      this.failures = 0;
      // 004:T093: on at every first join; a room made again keeps the participant's mute.
      await room.localParticipant.setMicrophoneEnabled(this.microphoneWanted);
      this.facingFront = true;
      this.weakConnection = false;
      // A camera that fails is a device failure: the room and its audio stay (FR-433).
      if (this.cameraWanted) await this.device(() => room.localParticipant.setCameraEnabled(true));
      if (this.closed || this.room !== room) return;
      this.set({ kind: 'connected' });
      this.holdLesson();
    } catch {
      if (this.closed || this.room !== room) return;
      this.drop(room);
      // A room that connected before the microphone failed is left too; its listeners are gone, so
      // this disconnect is not read as a lost room, and a failure of it changes nothing here.
      room.disconnect().catch(() => undefined);
      this.notJoined(mode);
    }
  }

  /**
   * 004:T084: the key set and awaited, then a room made with the SDK's manager and its encryption
   * turned on, all before it connects; none when this side cannot encrypt.
   */
  private async encryptedRoom(mediaKey: string): Promise<Room | undefined> {
    let encryption: MediaEncryption;
    try {
      encryption = await encryptionFor(mediaKey);
    } catch {
      this.cannotEncrypt();
      return undefined;
    }
    if (this.closed) {
      encryption.forget();
      return undefined;
    }
    const room = new Room({ encryption: { e2eeManager: encryption.manager } });
    this.room = room;
    this.encryption = encryption;
    this.listen(room);
    this.unwatch = watchFrameCryption((change) => this.cryption(room, change));
    try {
      await room.setE2EEEnabled(true);
    } catch {
      if (this.closed || this.room !== room) return undefined;
      this.drop(room);
      this.cannotEncrypt();
      return undefined;
    }
    return this.closed || this.room !== room ? undefined : room;
  }

  /**
   * NFR-SEC-13: no room unencrypted; the screen says the session could not connect (DEC-107) and
   * the server hears it once (DEC-105).
   */
  private cannotEncrypt(): void {
    if (this.closed) return;
    this.set({ kind: 'encryptionFailed' });
    // Fail-open: the record's own failure changes nothing here.
    this.reportEncryptionFailure().catch(() => undefined);
  }

  /** This side's encryption failed in a room it holds: the room is left. */
  private encryptionBroke(room: Room): void {
    if (this.closed || this.room !== room) return;
    this.drop(room);
    room.disconnect().catch(() => undefined);
    this.cannotEncrypt();
  }

  /** A frame cryptor's change: this side's failing leaves; the counterparty's is said in words. */
  private cryption(room: Room, { participantId, frameCryptorId, state }: CryptionChange): void {
    if (this.room !== room) return;
    if (participantId === room.localParticipant.identity) {
      if (UNSENDABLE.has(state)) this.encryptionBroke(room);
      return;
    }
    if (UNREADABLE.has(state)) this.undecryptable.add(frameCryptorId);
    else this.undecryptable.delete(frameCryptorId);
    this.changed();
  }

  /** A counterparty track that is not encrypted is not received: audio would play natively. */
  private refuseUnencrypted(publication: RemoteTrackPublication): void {
    if (!publication.isEncrypted) publication.setSubscribed(false);
    this.changed();
  }

  /** The key dropped from the frame cryptor and the cryptors' watch ended, once per room. */
  private forgetEncryption(): void {
    this.unwatch?.();
    this.unwatch = undefined;
    this.undecryptable.clear();
    this.encryption?.forget();
    this.encryption = undefined;
  }

  private refused(error: unknown, mode: AttemptMode): void {
    const code = errorCodeOf(error);
    if (isFinalRefusal(code)) {
      this.set({ kind: 'refused' });
    } else if ((mode === 'first' || mode === 'notOpen') && code === 'JOIN_NOT_OPEN') {
      const opensAt = errorDetailsOf(error).find((detail) => detail.path === 'opensAt')?.code;
      this.set({ kind: 'notOpen', opensAt });
      this.notOpenAgain();
    } else if (mode === 'notOpen') {
      this.notOpenAgain();
    } else {
      this.notJoined(mode, error);
    }
  }

  /** A try that did not reach the room: what follows depends on who asked for it. */
  private notJoined(mode: AttemptMode, error?: unknown): void {
    if (mode === 'first' || mode === 'notOpen') this.set({ kind: 'failed', error });
    else if (mode === 'takeBack') this.offerTakeBack();
    else this.again();
  }

  /**
   * Follow-up (b): the next try after `JOIN_NOT_OPEN` on `rejoin.ts`' schedule, or none once the
   * scheduled end comes first, when the session is shown ended.
   */
  private notOpenAgain(): void {
    const delay = rejoinDelayMs(this.failures);
    this.failures += 1;
    const end = this.endsAt ?? this.scheduledEnd();
    const left = end === undefined ? undefined : secondsUntil(end, new Date()) * MS_PER_SECOND;
    if (left !== undefined && left <= delay) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.set({ kind: 'ended' });
      }, left);
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.attempt('notOpen');
    }, delay);
  }

  private listen(room: Room): void {
    const changed = () => this.changed();
    room
      .on(RoomEvent.Reconnecting, () => this.whileJoined(room, { kind: 'reconnecting' }))
      .on(RoomEvent.SignalReconnecting, () => this.whileJoined(room, { kind: 'reconnecting' }))
      .on(RoomEvent.Reconnected, () => this.whileJoined(room, { kind: 'connected' }))
      .on(RoomEvent.Disconnected, (reason) => this.lost(room, reason))
      .on(RoomEvent.ParticipantConnected, changed)
      .on(RoomEvent.ParticipantDisconnected, changed)
      .on(RoomEvent.TrackPublished, (publication) => this.refuseUnencrypted(publication))
      .on(RoomEvent.TrackSubscribed, (_track, publication) => this.refuseUnencrypted(publication))
      // 004:T093 (Q-C1 (a)): a notice only; the camera and the media are left as they are.
      .on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
        if (this.room !== room || !participant.isLocal) return;
        this.weakConnection = quality === ConnectionQuality.Poor;
        this.changed();
      })
      .on(RoomEvent.TrackUnsubscribed, changed)
      .on(RoomEvent.TrackMuted, changed)
      .on(RoomEvent.TrackUnmuted, changed)
      .on(RoomEvent.LocalTrackPublished, changed)
      .on(RoomEvent.LocalTrackUnpublished, changed)
      .on(RoomEvent.EncryptionError, (_error, participant) => {
        if (participant === undefined || participant.isLocal) this.encryptionBroke(room);
      });
  }

  private whileJoined(room: Room, phase: RoomPhase): void {
    if (this.joined && this.room === room) this.set(phase);
  }

  /** The SDK gave up on the room: the participant did not leave it. */
  private lost(room: Room, reason: DisconnectReason | undefined): void {
    if (this.closed || this.room !== room || !this.joined) return;
    if (reason === DisconnectReason.CLIENT_INITIATED) return;
    this.drop(room);
    this.failures = 0;
    if (reason === DisconnectReason.DUPLICATE_IDENTITY) this.offerTakeBack();
    else this.again();
  }

  /** The other device holds the room: no automatic try, the press offered until the scheduled end. */
  private offerTakeBack(): void {
    const left = this.millisecondsLeft();
    if (left <= 0) {
      this.set({ kind: 'ended' });
      return;
    }
    this.set({ kind: 'anotherDevice' });
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.set({ kind: 'ended' });
    }, left);
  }

  private millisecondsLeft(): number {
    return this.endsAt === undefined ? 0 : secondsUntil(this.endsAt, new Date()) * MS_PER_SECOND;
  }

  private drop(room: Room): void {
    room.removeAllListeners();
    if (this.room === room) this.room = undefined;
    this.joined = false;
    this.shareWarningOpen = false;
    this.endShare();
    this.forgetEncryption();
  }

  /** The next try on the schedule, or none once the scheduled end comes first. */
  private again(): void {
    const delay = rejoinDelayMs(this.failures);
    this.failures += 1;
    const left = this.millisecondsLeft();
    if (left <= delay) {
      this.set({ kind: 'reconnecting' });
      this.timer = setTimeout(() => this.set({ kind: 'ended' }), left);
      return;
    }
    this.set({ kind: 'reconnecting' });
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.attempt('again');
    }, delay);
  }

  /** Whether the change went through. */
  private async device(change: () => Promise<unknown>): Promise<boolean> {
    try {
      await change();
      this.deviceFailed = false;
    } catch {
      this.deviceFailed = true;
    }
    this.changed();
    return !this.deviceFailed;
  }

  private set(phase: RoomPhase): void {
    if (this.closed) return;
    this.phase = phase;
    if (FINAL_PHASES.has(phase.kind)) this.releaseLesson();
    this.changed();
  }
}

/** A participant's track of `source`, as `VideoTrack` draws it, while it is published and on. */
function trackOf(
  participant: Participant | undefined,
  source: Track.Source,
): TrackReference | undefined {
  const publication = participant?.getTrackPublication(source);
  if (participant === undefined || publication === undefined) return undefined;
  if (!publication.isSubscribed || publication.isMuted) return undefined;
  return { participant, publication, source };
}
