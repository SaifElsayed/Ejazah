// 002:T226 of specs/002-identity (decision 13; M13): a tapped push opens its screen, the app running
// (`addNotificationResponseReceivedListener`) or started by the tap (`getLastNotificationResponseAsync`),
// one listener from the root layout while a role's screens are reachable. The push carries the
// notification's ids and nothing else (R-HONEST-5, `push.port.ts`), so its kind is read from the
// centre's first page (`notifications.list`) and its screen from `targetOf`, as a row of the centre
// opens it. A push the centre does not list, or could not answer for, opens the session it names: the
// other party's waiting (005:T052) is on the phone only. Any other, and a kind this build does not know,
// opens the notification centre. Each response is opened once per process, by its identifier: the cold start's
// last response is the same one a remount, or the listener, would hand again. The package is loaded on
// the first use, never on import, as the push binding loads it (`shared/push/binding.ts`).
import { useEffect } from 'react';

import { useApi } from '../../../lib/api';
import { openPage } from '../../../lib/navigate';
import { type NotificationTargets, targetOf } from './kinds';

/** The role's screens a tap opens, and its notification centre. */
export interface PushTaps {
  readonly targets: NotificationTargets;
  readonly centre: string;
}

/** The part of a tapped push's response read here. */
interface TapResponse {
  readonly notification: {
    readonly request: {
      readonly identifier: string;
      readonly content: { readonly data?: unknown };
    };
  };
}

/** A screen to open: a target of `targetOf`, or the centre. */
interface Screen {
  readonly pathname: string;
  readonly params?: Readonly<Record<string, string>>;
}

/** The responses opened in this process, by their identifier. */
const opened = new Set<string>();

/** The ids a push names, from its data: the notification's own, and its session's. */
function idsOf(data: unknown): Partial<Record<'notificationId' | 'sessionId', string>> {
  const { notificationId, sessionId } = (data ?? {}) as Readonly<Record<string, unknown>>;
  return {
    ...(typeof notificationId === 'string' ? { notificationId } : {}),
    ...(typeof sessionId === 'string' ? { sessionId } : {}),
  };
}

/** While `taps` is given, each tapped push opens its screen, or the notification centre. */
export function usePushTaps(taps: PushTaps | undefined): void {
  const { client } = useApi();
  const centre = taps?.centre;
  useEffect(() => {
    if (taps === undefined) return undefined;
    const { targets } = taps;
    const fallback: Screen = { pathname: taps.centre };
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    let live = true;
    async function screenOf(data: unknown): Promise<Screen> {
      const { notificationId, sessionId } = idsOf(data);
      if (notificationId === undefined) return fallback;
      const unlisted: Screen =
        sessionId === undefined
          ? fallback
          : { pathname: targets.session, params: { id: sessionId } };
      try {
        const { items } = await client.api.notifications.list.query({});
        const item = items.find((one) => one.notificationId === notificationId);
        return item === undefined ? unlisted : (targetOf(item, targets) ?? fallback);
      } catch {
        return unlisted;
      }
    }
    const open = (response: TapResponse) => {
      const { identifier, content } = response.notification.request;
      if (opened.has(identifier)) return;
      opened.add(identifier);
      void screenOf(content.data).then((screen) => {
        if (live) openPage(screen as never);
      });
    };
    void Notifications.getLastNotificationResponseAsync().then(
      (last) => {
        if (live && last !== null) open(last);
      },
      () => undefined,
    );
    const subscription = Notifications.addNotificationResponseReceivedListener(open);
    return () => {
      live = false;
      subscription.remove();
    };
    // The role's centre names the taps; its targets go with it.
  }, [centre, client]);
}
