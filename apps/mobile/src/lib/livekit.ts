// T017 of specs/004-sessions (research R-316; FR-430, FR-433; ADR 0003, Consequences): the phone's
// video SDK set up once. `registerGlobals()` installs the WebRTC globals livekit-client needs; it runs
// once per process, from the root layout (`app/_layout.tsx`). The audio session is started before a
// room is connected and stopped after it is left (T019's room calls both), as the SDK's guide asks.
// 004:T093 (Q-C2 (a), the owner's answers to lane C): the outputs the phone offers while the audio
// session runs, and the one the participant chooses from the room's «⋯» (a phone trial checks it).
import { AudioSession, registerGlobals } from '@livekit/react-native';

import { registerRoomKeepAlive } from './room-keep-alive';

let registered = false;

/** Installs the WebRTC globals once; later calls do nothing. */
export function registerVideoGlobals(): void {
  if (registered) return;
  registerGlobals();
  registerRoomKeepAlive();
  registered = true;
}

/** Before a room is connected. */
export function startAudio(): Promise<void> {
  return AudioSession.startAudioSession();
}

/** After the room is left. */
export function stopAudio(): Promise<void> {
  return AudioSession.stopAudioSession();
}

/** 004:T093 (Q-C2 (a)): the outputs the phone offers now (Android: speaker, earpiece, headset, bluetooth). */
export function audioOutputs(): Promise<string[]> {
  return AudioSession.getAudioOutputs();
}

/** 004:T093 (Q-C2 (a)): plays the room through `output`, one of `audioOutputs()`. */
export function selectAudioOutput(output: string): Promise<void> {
  return AudioSession.selectAudioOutput(output);
}

/** Specs only: forgets the registration, so each spec starts from a fresh process's state. */
export function resetVideoGlobalsForTests(): void {
  registered = false;
}
