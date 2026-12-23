// 002:T266 (PR #185 r1 M3): a tab whose page has two halves, «جارية» / «منتهية» of «اشتراكاتي» and «الحاليون» /
// «السابقون» of «طلابي»: the segmented control changes the half in place, the tab bar stays and no page is
// added. The device's back leaves the ended half for the active one, then the tab. The ended half's
// old routes (a link, a notification) land on it through `EndedHalfLink`.
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { type ReactNode, useCallback, useState } from 'react';
import { BackHandler, View } from 'react-native';

import { useTheme } from '../../../design/theme';
import { useLinkedParam } from '../../../lib/linked-param';

export type Half = 'active' | 'ended';

const halfOf = (linked: string | undefined): Half => (linked === 'ended' ? 'ended' : 'active');

/** The half shown, the one a link's `tab` names each time one arrives, and its change by hand. */
export function useHalf(): readonly [Half, (half: Half) => void] {
  const linked = useLocalSearchParams<{ tab?: string }>().tab;
  const [half, setHalf] = useState<Half>(() => halfOf(linked));
  useLinkedParam(
    'tab',
    useCallback((value) => setHalf(halfOf(value)), []),
  );
  useFocusEffect(
    useCallback(() => {
      if (half === 'active') return undefined;
      const listening = BackHandler.addEventListener('hardwareBackPress', () => {
        setHalf('active');
        return true;
      });
      return () => listening.remove();
    }, [half]),
  );
  return [half, setHalf];
}

/** The two halves: the active one keeps its place and its reads under the ended one. */
export function Halves({
  half,
  active,
  ended,
}: {
  readonly half: Half;
  readonly active: ReactNode;
  readonly ended: ReactNode;
}) {
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, display: half === 'active' ? 'flex' : 'none' }}>{active}</View>
      {half === 'ended' ? ended : null}
    </View>
  );
}

/** An ended half's old route: gives its place to the tab, on that half. */
export function EndedHalfLink({
  pathname,
}: {
  readonly pathname: '/(student)/(tabs)/enrollments' | '/(teacher)/(tabs)/students';
}) {
  const { color } = useTheme();
  // On focus, as expo-router's own `Redirect`: the first page of all has no router before it.
  const router = useRouter();
  useFocusEffect(
    useCallback(() => {
      router.dismissTo({ pathname, params: { tab: 'ended' } });
    }, [router, pathname]),
  );
  return <View style={{ flex: 1, backgroundColor: color.bg }} />;
}
