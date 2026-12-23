// T034: the student's tab bar (screens.md `StudentTabs`): the active tab root under one TabBar. T198
// (ADR 0030 D1): home, then «البحث», «اشتراكاتي», «حسابي»; «إجازاتي» is a page pushed
// from «حسابي» (T210, T257). The top inset is drawn here once for every tab root. The icons are the
// tab bar's drawn forms (the owner's answer of 2026-12-13): filled with their inner lines cut out
// when active.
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
import { useT } from '../../../i18n';
import { readOldAgain } from '../../../lib/focus';

const HOME = '/(student)/(tabs)';

/** The tab roots the pager hosts, by their route names; a route opened is in the navigator's state. */
const PAGES = ['index', 'discovery', 'enrollments', 'account'] as const;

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
      <StudentTabs />
    </Navigator>
  );
}

function StudentTabs() {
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
  const home = { route: HOME, label: t('student.tabs.home') };
  const items = [
    {
      route: `${HOME}/discovery`,
      label: t('student.tabs.explore'),
      icon: { name: 'tab-search' as const },
    },
    {
      route: `${HOME}/enrollments`,
      label: t('student.tabs.enrollments'),
      icon: { name: 'cards' as const },
    },
    {
      route: `${HOME}/account`,
      label: t('student.tabs.account'),
      icon: { name: 'tab-user' as const },
    },
  ];
  const pages = {
    [HOME]: draw('index'),
    [`${HOME}/discovery`]: draw('discovery'),
    [`${HOME}/enrollments`]: draw('enrollments'),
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
    </View>
  );
}
