// T034: the student's tab bar (screens.md `StudentTabs`): the active tab root above one TabBar. T198
// (ADR 0030 D1): home, then «استكشف», «اشتراكاتي», «حسابي»; «إجازاتي» keeps its route and moves
// inside «حسابي» with T210. The tab roots of this phase hold no state, so the active one renders in
// a Slot; the top inset is drawn here once for every tab root. The icons are the tab bar's drawn
// forms (the owner's answer of 2026-12-13): filled with their inner lines cut out when active.
import { Slot, useSegments } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TabBar } from '../../../design/primitives';
import { useTheme } from '../../../design/theme';
import { useT } from '../../../i18n';

export default function TabsLayout() {
  const t = useT();
  const { color } = useTheme();
  const segments = useSegments();
  const insets = useSafeAreaInsets();
  const home = { route: '/(student)/(tabs)', label: t('student.tabs.home') };
  const items = [
    {
      route: '/(student)/(tabs)/discovery',
      label: t('student.tabs.explore'),
      icon: { name: 'tab-search' as const },
    },
    {
      route: '/(student)/(tabs)/enrollments',
      label: t('student.tabs.enrollments'),
      icon: { name: 'cards' as const },
    },
    {
      route: '/(student)/(tabs)/account',
      label: t('student.tabs.account'),
      icon: { name: 'tab-user' as const },
    },
  ];
  return (
    <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: color.bg }}>
      <View style={{ flex: 1 }}>
        <Slot />
      </View>
      <TabBar home={home} items={items} activeRoute={`/${segments.join('/')}`} />
    </View>
  );
}
