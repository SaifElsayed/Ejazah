// T214 (FR-208; the design note 59): the page transitions, one set of options by presentation that
// every Stack of the app takes. They are native (react-native-screens), off the JavaScript thread.
//
// A pushed screen comes in from the reading direction's end and leaves the way it came: on Android
// the side is named, because its slides never mirror themselves; on iOS the system's push does. The
// side is the native layout's (`I18nManager`), which only a reload changes (lib/direction.ts).
//
// The durations, iOS's swipe back and Android's back are left as the system's. A route with its own
// recorded animation names it over these: the email sign-in (T202), `terms` and `privacy` (T208).
import type { NativeStackNavigationOptions } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, I18nManager, Platform } from 'react-native';

/** The options of each presentation; while the device asks for less motion, each is a fade. */
export function useStackTransitions() {
  const reduced = useReduceMotion();
  return useMemo(() => {
    const unlessReduced = (animation: NativeStackNavigationOptions['animation']) =>
      reduced ? 'fade' : animation;
    return {
      card: { animation: unlessReduced(pushAnimation()) },
      modal: { presentation: 'modal', animation: unlessReduced('slide_from_bottom') },
      transparentModal: { presentation: 'transparentModal', animation: 'fade' },
      // Unset, and named so: the Stack's own move for a pushed screen must not reach the native sheet.
      formSheet: { presentation: 'formSheet', animation: unlessReduced(undefined) },
    } as const satisfies Record<string, NativeStackNavigationOptions>;
  }, [reduced]);
}

function pushAnimation() {
  if (Platform.OS !== 'android') return 'default';
  return I18nManager.isRTL ? 'ios_from_left' : 'ios_from_right';
}

/** Whether the device asks for less motion, the setting's change while the app is open included. */
function useReduceMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let heard = false;
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', (now) => {
      heard = true;
      setReduced(now);
    });
    // A change heard before this answer is the newer of the two, so it stays.
    void AccessibilityInfo.isReduceMotionEnabled().then((first) => {
      if (!heard) setReduced(first);
    });
    return () => listener.remove();
  }, []);
  return reduced;
}
