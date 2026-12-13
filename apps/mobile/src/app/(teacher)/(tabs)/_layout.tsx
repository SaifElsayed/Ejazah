// T034: the teacher's tab bar (screens.md `TeacherTabs`): the active tab root above one TabBar. T198
// (ADR 0030 D1): home («اليوم»), then «طلابي», the times, «مستحقاتي» and «حسابي», as the mock-up names
// them; «الباقات» keeps its route and moves inside «حسابي» with T211. The top inset is drawn here
// once for every tab root. The times and «حسابي» are the tab bar's drawn forms (the owner's answer
// of 2026-12-13); R1 T198: «مستحقاتي» is `tab-dues`, drawn the same way (lane A4's open point,
// settled (a)).
// T058: an approved teacher who has not yet
// seen `ApplicationApproved` is sent to it once (FR-152), from here, where an approval lands.
// R2 T213 (FR-207): the tab roots are a tab navigator's routes, drawn side by side in the icons'
// order by the pager (`TabPager`) as they are; «باقاتي» is a route of it and no page, drawn alone
// when open. A tab root not yet opened joins the navigator's state on the first touch on the capsule
// (a preload). Going back walks the tabs opened, as the stack before it did.
import { Navigator, TabRouter, type TabRouterOptions } from 'expo-router';
import type { ComponentProps } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TabPager } from '../../../design/primitives';
import { useTheme } from '../../../design/theme';
import { ApprovedOnce } from '../../../features/teacher/application';
import { useT } from '../../../i18n';

const HOME = '/(teacher)/(tabs)';

/** The tab roots the pager hosts, by their route names; a route opened is in the navigator's state. */
const PAGES = ['index', 'students', 'availability', 'dues', 'account'] as const;

// Going back walks every tab opened, in order. expo-router's `Navigator` types its router as a
// stack's, whose action type `exactOptionalPropertyTypes` will not narrow to a tab router's.
const tabs = ((options: TabRouterOptions) =>
  TabRouter({ ...options, backBehavior: 'fullHistory' })) as unknown as NonNullable<
  ComponentProps<typeof Navigator>['router']
>;

export default function TabsLayout() {
  return (
    <Navigator router={tabs}>
      <TeacherTabs />
    </Navigator>
  );
}

function TeacherTabs() {
  const t = useT();
  const { color } = useTheme();
  const insets = useSafeAreaInsets();
  const { state, descriptors, navigation } = Navigator.useContext();
  // The open tab is this navigator's own: a screen of the role's stack pushed over the tabs leaves
  // it as it was (the global route would name the pushed screen, and draw the root again).
  const open = state.routes[state.index]?.name ?? 'index';
  const draw = (name: string) => () => {
    const route = state.routes.find((each) => each.name === name);
    return route === undefined ? null : (descriptors[route.key]?.render() ?? null);
  };
  const home = { route: HOME, label: t('teacher.tabs.today') };
  const items = [
    {
      route: `${HOME}/students`,
      label: t('teacher.tabs.students'),
      icon: { name: 'users3' as const },
    },
    {
      route: `${HOME}/availability`,
      label: t('teacher.tabs.availability'),
      icon: { name: 'tab-clock' as const },
    },
    {
      route: `${HOME}/dues`,
      label: t('teacher.tabs.dues'),
      icon: { name: 'tab-dues' as const },
    },
    {
      route: `${HOME}/account`,
      label: t('teacher.tabs.account'),
      icon: { name: 'tab-user' as const },
    },
  ];
  const pages = {
    [HOME]: draw('index'),
    [`${HOME}/students`]: draw('students'),
    [`${HOME}/availability`]: draw('availability'),
    [`${HOME}/dues`]: draw('dues'),
    [`${HOME}/account`]: draw('account'),
  };
  return (
    <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: color.bg }}>
      <TabPager
        home={home}
        items={items}
        activeRoute={open === 'index' ? HOME : `${HOME}/${open}`}
        pages={pages}
        lone={draw(open)}
        onWarm={() => {
          for (const name of PAGES) {
            if (!state.routes.some((route) => route.name === name)) navigation.preload(name);
          }
        }}
      />
      <ApprovedOnce />
    </View>
  );
}
