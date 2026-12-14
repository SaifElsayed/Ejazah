// T018 of specs/004-sessions (FR-434, FR-433): the microphone's permission, granted on the
// pre-session screen, and the camera's, asked only when the person turns the camera on in the room
// (T019). On Android the app asks itself through React Native's `PermissionsAndroid` (no new
// package): granted, undecided, refused once (it may ask again), or refused for good, when only
// the system settings can grant it; the microphone is read again whenever the app comes back to
// the foreground, so a grant made in the settings shows at once. Elsewhere the system asks on the
// first use (iOS is Phase 6's). 004:T093 (FR-434 as amended): the camera is read the same way, so the
// pre-session screen draws each device's row only while its permission is missing.
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, type Permission, PermissionsAndroid, Platform } from 'react-native';

export type Access = 'granted' | 'undecided' | 'denied' | 'blocked';
export type Device = 'microphone' | 'camera';

const PERMISSION: Readonly<Record<Device, Permission>> = {
  microphone: PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  camera: PermissionsAndroid.PERMISSIONS.CAMERA,
};

const asksItself = () => Platform.OS === 'android';
/** Android 13, where notifications became a permission. */
const NOTIFICATIONS_FROM_API = 33;

/** Whether `device` is granted, asking nothing. */
export async function readAccess(device: Device): Promise<'granted' | 'undecided'> {
  if (!asksItself()) return 'granted';
  return (await PermissionsAndroid.check(PERMISSION[device])) ? 'granted' : 'undecided';
}

/** Asks for `device`: the system's own prompt, unless it was refused for good. */
export async function askAccess(device: Device): Promise<Access> {
  if (!asksItself()) return 'granted';
  const answer = await PermissionsAndroid.request(PERMISSION[device]);
  if (answer === PermissionsAndroid.RESULTS.GRANTED) return 'granted';
  return answer === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : 'denied';
}

/** Asks once for the notification the share keeps up; a refusal or a failure stops nothing. */
export async function askNotifications(): Promise<void> {
  if (!asksItself() || Number(Platform.Version) < NOTIFICATIONS_FROM_API) return;
  try {
    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  } catch {
    // The share goes on without its notification in the shade.
  }
}

export interface DeviceAccess {
  /** Undefined while the first read is on its way. */
  readonly access: Access | undefined;
  readonly ask: () => Promise<void>;
  readonly openSettings: () => void;
}

/** The microphone's permission (T018); the camera's is the same shape (004:T093). */
export type Microphone = DeviceAccess;

/** `device`'s permission, read on opening and on every return to the foreground. */
export function useDeviceAccess(device: Device): DeviceAccess {
  const [access, setAccess] = useState<Access | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const read = () => {
      void readAccess(device).then((now) => {
        // A refusal stays what it was until the settings grant it.
        if (live) setAccess((was) => (now === 'granted' || was === undefined ? now : was));
      });
    };
    read();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') read();
    });
    return () => {
      live = false;
      subscription.remove();
    };
  }, [device]);
  const ask = useCallback(async () => {
    setAccess(await askAccess(device));
  }, [device]);
  const openSettings = useCallback(() => {
    void Linking.openSettings();
  }, []);
  return { access, ask, openSettings };
}

/** The microphone's permission, read on opening and on every return to the foreground. */
export function useMicrophone(): Microphone {
  return useDeviceAccess('microphone');
}
