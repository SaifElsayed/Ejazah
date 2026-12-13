// T034: the teacher's tab bar (screens.md `TeacherTabs`): the active tab root above one TabBar. T198
// (ADR 0030 D1): home («اليوم»), then «طلابي», the times, «مستحقاتي» and «حسابي», as the mock-up names
// them; «الباقات» keeps its route and moves inside «حسابي» with T211. The tab roots of this phase
// hold no state, so the active one renders in a Slot; the top inset is drawn here once for every
// tab root. The times and «حسابي» are the tab bar's drawn forms (the owner's answer of 2026-12-13);
// R1 T198: «مستحقاتي» is `tab-dues`, drawn the same way (lane A4's open point, settled (a)).
// T058: an approved teacher who has not yet
// seen `ApplicationApproved` is sent to it once (FR-152), from here, where an approval lands.
import { Slot, useSegments } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TabBar } from '../../../design/primitives';
import { useTheme } from '../../../design/theme';
import { ApprovedOnce } from '../../../features/teacher/application';
import { useT } from '../../../i18n';

export default function TabsLayout() {
  const t = useT();
  const { color } = useTheme();
  const segments = useSegments();
  const insets = useSafeAreaInsets();
  const home = { route: '/(teacher)/(tabs)', label: t('teacher.tabs.today') };
  const items = [
    {
      route: '/(teacher)/(tabs)/students',
      label: t('teacher.tabs.students'),
      icon: { name: 'users3' as const },
    },
    {
      route: '/(teacher)/(tabs)/availability',
      label: t('teacher.tabs.availability'),
      icon: { name: 'tab-clock' as const },
    },
    {
      route: '/(teacher)/(tabs)/dues',
      label: t('teacher.tabs.dues'),
      icon: { name: 'tab-dues' as const },
    },
    {
      route: '/(teacher)/(tabs)/account',
      label: t('teacher.tabs.account'),
      icon: { name: 'tab-user' as const },
    },
  ];
  return (
    <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: color.bg }}>
      <View style={{ flex: 1 }}>
        <Slot />
      </View>
      <TabBar home={home} items={items} activeRoute={`/${segments.join('/')}`} />
      <ApprovedOnce />
    </View>
  );
}
