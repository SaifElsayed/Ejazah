// T034: the teacher's tab bar (screens.md `TeacherTabs`): the active tab root under one TabBar. T198
// (ADR 0030 D1): home («اليوم»), then «طلابي», the times, «مستحقاتي» and «حسابي», as the mock-up names
// them; «الباقات» is a page pushed from «حسابي» (T211, T257). The top inset is drawn here
// once for every tab root. The times and «حسابي» are the tab bar's drawn forms (the owner's answer
// of 2026-12-13); R1 T198: «مستحقاتي» is `tab-dues`, drawn the same way (lane A4's open point,
// settled (a)).
// T058: an approved teacher who has not yet
// seen `ApplicationApproved` is sent to it once (FR-152), from here, where an approval lands.
// R2 T213 (FR-207): the tab roots are a tab navigator's routes, drawn side by side in the icons'
// order by the pager (`TabPager`) as they are. A tab root not yet opened joins
// the navigator's state (a preload) when the pager draws it, by itself after the open one (T271); the
// first touch on the bar, and each root's own first opening, read again what was read too long before
// it. Going back walks the tabs opened, as the stack before it did.
import { useQueryClient } from '@tanstack/react-query';
import { Navigator, TabRouter, type TabRouterOptions, useIsFocused } from 'expo-router';
import type { ComponentProps } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TabPager } from '../../../design/primitives';
import { useTheme } from '../../../design/theme';
import { ApprovedOnce } from '../../../features/teacher/application';
import { useT } from '../../../i18n';
import { readOldAgain } from '../../../lib/focus';

const HOME = '/(teacher)/(tabs)';

/** The tab roots the pager hosts, by their route names; a route opened is in the navigator's state. */
const PAGES = ['index', 'students', 'availability', 'dues', 'account'] as const;

const routeOf = (page: string) => (page === 'index' ? HOME : `${HOME}/${page}`);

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
  const queries = useQueryClient();
  // Whether the tabs are in front, not under a screen of the role's stack.
  const inFront = useIsFocused();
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
        activeRoute={routeOf(open)}
        pages={pages}
        onDraw={(route) => {
          const name = PAGES.find((page) => routeOf(page) === route);
          if (name !== undefined && !state.routes.some((each) => each.name === name)) {
            navigation.preload(name);
          }
        }}
        inFront={inFront}
        onMayBeOld={() => readOldAgain(queries)}
      />
      <ApprovedOnce />
    </View>
  );
}
