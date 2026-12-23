// 002:T280 (the owner, 2026-12-23): pulling a page down reads it again under the platform's own circle.
// On sixteen pages that show what others may change (both homes, «مطلوب منك», the lists, the
// enrollment's page, the certificates, the notifications, the times, the dues, the application); never
// on one that is written on, the payment, the room, the chat or the settings.
//
// PR #186 r2 m4: one that failed says so in one line at the foot of the page, for some seconds. The page
// itself keeps what it had, and its own words for a failed read stand only before its first answer.
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { type ReactElement, type ReactNode, useCallback, useEffect, useState } from 'react';
import { RefreshControl, type RefreshControlProps, View } from 'react-native';

import { Toast, useScrollEnd } from '../../../design/primitives';
import { useTheme } from '../../../design/theme';
import { useT } from '../../../i18n';
import { useOnline } from '../../../lib/online';

/** How long the line of a failed pull stays. */
const SAID_MS = 4000;

/** How many of the reads on the screen have failed so far, each by its query. */
function failuresIn(queries: QueryClient): ReadonlyMap<string, number> {
  const active = queries.getQueryCache().findAll({ type: 'active' });
  return new Map(active.map(({ queryHash, state }) => [queryHash, state.errorUpdateCount]));
}

/**
 * A scroll's `refreshControl`: what is on the screen, and under it, is read again. It turns until every
 * read has answered or failed, and never with no connection, where a read waits for one and the page
 * says so itself.
 */
function PullDown({
  onRead,
  ...scroll
}: Partial<RefreshControlProps> & {
  /** The pull's reads are over: whether one of them failed. */
  readonly onRead: (failed: boolean) => void;
}) {
  const { color } = useTheme();
  const queries = useQueryClient();
  const online = useOnline();
  const [reading, setReading] = useState(false);
  const read = async () => {
    setReading(true);
    onRead(false);
    const before = failuresIn(queries);
    await queries.refetchQueries({ type: 'active' }, { cancelRefetch: false });
    setReading(false);
    onRead([...failuresIn(queries)].some(([hash, count]) => count > (before.get(hash) ?? 0)));
  };
  return (
    // The scroll hands its frame to the control it is given (Android draws the control around it).
    <RefreshControl
      {...scroll}
      refreshing={reading && online}
      onRefresh={() => void read()}
      colors={[color.primary]}
      tintColor={color.primary}
      progressBackgroundColor={color['surface-raised']}
    />
  );
}

/**
 * The line of a failed pull, over the end of the scroll it comes after: above the page's foot, or the
 * tab bar, where there is one. Gone by itself.
 */
function PullFailed({ onGone }: { readonly onGone: () => void }) {
  const t = useT();
  const end = useScrollEnd(0);
  useEffect(() => {
    const timer = setTimeout(onGone, SAID_MS);
    return () => clearTimeout(timer);
  }, [onGone]);
  return (
    <View pointerEvents="none" style={{ height: 0, zIndex: 1 }}>
      <View style={{ position: 'absolute', start: 0, end: 0, bottom: end, alignItems: 'center' }}>
        <Toast message={t('common.state.refreshFailed')} icon={{ name: 'triangle-alert' }} />
      </View>
    </View>
  );
}

/** A page that is read again by pulling it down: its scroll's control, and what it says after the scroll. */
export function usePullDown(): { readonly control: ReactElement; readonly said: ReactNode } {
  const [failed, setFailed] = useState(false);
  const gone = useCallback(() => setFailed(false), []);
  return {
    control: <PullDown onRead={setFailed} />,
    said: failed ? <PullFailed onGone={gone} /> : null,
  };
}
