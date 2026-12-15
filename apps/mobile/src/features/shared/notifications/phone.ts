// 005:T029 (the owner's item 8 of 2026-12-15): whether this phone shows the app's notifications, read
// with nothing asked on opening and on every return to the foreground, so a change made in the
// system's settings shows at once. The package is loaded on the first read, never on import, as the
// push binding loads it (`shared/push/binding.ts`).
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';

import { useAskForPush } from '../push';

async function allowed(): Promise<boolean> {
  const Notifications = require('expo-notifications') as typeof import('expo-notifications');
  return (await Notifications.getPermissionsAsync()).granted;
}

type Phone = 'unknown' | 'on' | 'off' | 'turned_on';

export interface PhoneNotifications {
  /** True once the phone answered that they are off; a phone that does not answer is not said to be. */
  readonly off: boolean;
  readonly openSettings: () => void;
}

/**
 * This phone's notifications. Turned on from the settings while the page is open, the phone's token is
 * registered at once (`useAskForPush`, which then prompts for nothing): while they were off it was not.
 */
export function usePhoneNotifications(): PhoneNotifications {
  const [phone, setPhone] = useState<Phone>('unknown');
  useEffect(() => {
    let live = true;
    const read = () => {
      void allowed().then(
        (on) => {
          if (!live) return;
          setPhone((was) => {
            if (!on) return 'off';
            return was === 'off' || was === 'turned_on' ? 'turned_on' : 'on';
          });
        },
        () => undefined,
      );
    };
    read();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') read();
    });
    return () => {
      live = false;
      subscription.remove();
    };
  }, []);
  useAskForPush(phone === 'turned_on');
  const openSettings = useCallback(() => {
    void Linking.openSettings();
  }, []);
  return { off: phone === 'off', openSettings };
}
