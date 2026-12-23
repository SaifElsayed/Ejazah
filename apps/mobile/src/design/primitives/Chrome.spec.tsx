// T032: the screen chrome (R-MOBILE-4/5/6): AppHeader, NavHeader, PageIntro, ActionBar,
// TabBar and SearchRow, in both directions. T014: FilterChips. T198: the floating tab bar. R2 T213
// (FR-207): the pill's drag and the pager that follows it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Dimensions, Text } from 'react-native';
import { State } from 'react-native-gesture-handler';
import {
  createGestureController,
  fireGestureHandler,
  getByGestureTestId,
} from 'react-native-gesture-handler/jest-utils';

import { tokens } from '../tokens';
import { colour, inBothDirections, nodesOf, styleOf, unmarked } from './__tests__/harness';
import {
  ActionBar,
  AppHeader,
  Button,
  FilterChips,
  Icon,
  IconButton,
  NavHeader,
  PageIntro,
  SearchRow,
  TabBar,
  TabPager,
} from './index';
import { MARK_PATH } from './glyphs';

const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({ router: { navigate: (route: string) => mockNavigate(route) } }));

// R2 T213: the system's reduced motion, as Reanimated reads it; off unless a case turns it on.
let mockReduced = false;
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  ...jest.requireActual<object>('react-native-reanimated'),
  useReducedMotion: () => mockReduced,
}));

beforeEach(() => {
  mockNavigate.mockReset();
  mockReduced = false;
});

afterEach(() => {
  jest.useRealTimers();
});

/** R2 T213: a host node's style as drawn now, its animated part (Reanimated's test value) included. */
function live(node: { readonly props: Record<string, unknown> }): Record<string, unknown> {
  const animated = node.props['jestAnimatedStyle'] as { value?: object } | undefined;
  return { ...styleOf(node), ...animated?.value };
}

/** The clock of the animations (a frame each 16 ms) moved `ms` on, then what that scheduled. */
async function flush(ms: number): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
  });
}

/** The fake clock for the animations; the promises and React's own work keep running. */
function fakeClock(): void {
  jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
}

describe('AppHeader', () => {
  it('puts the title at the start and the actions at the end', async () => {
    await inBothDirections(
      () => (
        <AppHeader
          title="اشتراكاتي"
          subtitle="2 جارية"
          actions={
            <IconButton
              icon={{ name: 'bell' }}
              accessibilityLabel="الإشعارات"
              onPress={() => undefined}
            />
          }
        />
      ),
      () => {
        expect(styleOf(screen.getByText('اشتراكاتي'))['fontSize']).toBe(
          tokens.text['title-1'].size,
        );
        expect(screen.getByRole('header', { name: 'اشتراكاتي' })).toBeTruthy();
        expect(styleOf(screen.getByText('2 جارية'))['color']).toBe(colour('light', 'text-muted'));
        expect(screen.getByRole('button', { name: 'الإشعارات' })).toBeTruthy();
      },
    );
  });
});

describe('NavHeader', () => {
  it('goes back through a labelled, mirrored arrow; closes through an x', async () => {
    const back = jest.fn();
    await inBothDirections(
      () => (
        <NavHeader
          title="الوثائق"
          back={{ kind: 'back', onPress: back }}
          steps={{ steps: ['أ', 'ب'], current: 0 }}
        />
      ),
      async (rendered, direction) => {
        expect(styleOf(screen.getByText('الوثائق'))['fontSize']).toBe(tokens.text['title-3'].size);
        const button = screen.getByRole('button', { name: direction === 'rtl' ? 'رجوع' : 'Back' });
        expect(styleOf(button)).toMatchObject({
          width: tokens.size['round-button'],
          backgroundColor: colour('light', 'surface'),
        });
        const mirrored = nodesOf(rendered).some((node) =>
          JSON.stringify(styleOf(node)['transform'] ?? []).includes('"scaleX":-1'),
        );
        expect(mirrored).toBe(direction === 'rtl');
        expect(
          nodesOf(rendered).filter((node) => styleOf(node)['height'] === tokens.size['steps-bar']),
        ).toHaveLength(2);
        await fireEvent.press(button);
      },
    );
    expect(back).toHaveBeenCalledTimes(2);
    await inBothDirections(
      () => <NavHeader title="t" back={{ kind: 'close', onPress: () => undefined }} />,
      (_rendered, direction) => {
        expect(
          screen.getByRole('button', { name: direction === 'rtl' ? 'إغلاق' : 'Close' }),
        ).toBeTruthy();
      },
    );
  });
});

describe('PageIntro', () => {
  it('is the large title and its lede', async () => {
    await inBothDirections(
      () => <PageIntro title="أنشئ حسابك" lede="بضع خطوات" />,
      () => {
        expect(styleOf(screen.getByText('أنشئ حسابك'))['fontSize']).toBe(
          tokens.text['title-1'].size,
        );
        expect(styleOf(screen.getByText('بضع خطوات'))['color']).toBe(colour('light', 'text-muted'));
      },
    );
  });
});

describe('ActionBar', () => {
  it('pins its actions above the home indicator with a note', async () => {
    await inBothDirections(
      () => (
        <ActionBar layout="row" note="يمكنك التعديل لاحقًا">
          <Button label="حفظ" onPress={() => undefined} />
        </ActionBar>
      ),
      (rendered) => {
        const bar = nodesOf(rendered).find(
          (node) => styleOf(node)['paddingBottom'] === tokens.layout['inset-bottom'],
        );
        // The end of the scroll fades into the page above it: no rule (T258).
        expect(styleOf(bar ?? { props: {} })).toMatchObject({
          flexDirection: 'row',
          backgroundColor: colour('light', 'bg'),
        });
        expect(styleOf(bar ?? { props: {} })['borderTopWidth']).toBeUndefined();
        expect(styleOf(screen.getByText('يمكنك التعديل لاحقًا'))['textAlign']).toBe('center');
      },
    );
  });
});

describe('TabBar', () => {
  // T198, T199 (ADR 0030 D1): home is the logo's mark in a circle; the other tabs float in a rounded
  // capsule beside it, one drawing each, a grey outline when inactive and the same drawing filled
  // green when active. A tab is named for the screen reader; the bar shows no words.
  const home = { route: '/(student)/(tabs)', label: 'الرئيسية' };
  const items = [
    { route: '/(student)/(tabs)/discovery', label: 'استكشف', icon: { name: 'search' as const } },
    { route: '/(student)/(tabs)/enrollments', label: 'اشتراكاتي', icon: { name: 'book' as const } },
    { route: '/(student)/(tabs)/account', label: 'حسابي', icon: { name: 'user' as const } },
  ];
  interface Element {
    readonly type: unknown;
    readonly props: Record<string, unknown>;
    readonly children: readonly (Element | string)[];
  }
  /** Every host element under a tab, the tab included. */
  const under = (tab: unknown): Element[] => {
    const element = tab as Element;
    return [
      element,
      ...element.children.flatMap((child) => (typeof child === 'string' ? [] : under(child))),
    ];
  };
  const svgOf = (tab: unknown) => under(tab).find((node) => node.type === 'RNSVGSvgView');
  const pathsOf = (tab: unknown) =>
    under(tab)
      .filter((node) => node.type === 'RNSVGPath')
      .map((node) => node.props['d']);

  it('floats the tabs in a rounded capsule beside the home circle, each named, no words shown', async () => {
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)" />,
      (rendered) => {
        expect(screen.getAllByRole('tab').map((tab) => tab.props['accessibilityLabel'])).toEqual([
          'الرئيسية',
          'استكشف',
          'اشتراكاتي',
          'حسابي',
        ]);
        const capsule = nodesOf(rendered).find(
          (node) =>
            styleOf(node)['height'] === tokens.layout['tabbar-capsule'] &&
            styleOf(node)['flex'] === 1,
        );
        expect(styleOf(capsule ?? { props: {} })['borderRadius']).toBe(tokens.radius.full);
        expect(styleOf(screen.getByRole('tab', { name: 'الرئيسية' }))).toMatchObject({
          width: tokens.layout['tabbar-capsule'],
          height: tokens.layout['tabbar-capsule'],
          borderRadius: tokens.radius.full,
        });
        expect(screen.queryByText('استكشف')).toBeNull();
      },
    );
  });

  it('outlines an inactive icon grey and fills the active one green', async () => {
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/discovery" />,
      () => {
        const active = screen.getByRole('tab', { name: 'استكشف' });
        expect(active.props['accessibilityState']).toMatchObject({ selected: true });
        expect(svgOf(active)?.props).toMatchObject({
          stroke: colour('light', 'primary'),
          fill: colour('light', 'primary'),
        });
        expect(svgOf(screen.getByRole('tab', { name: 'حسابي' }))?.props).toMatchObject({
          stroke: colour('light', 'text-muted'),
          fill: 'none',
        });
      },
    );
  });

  it('draws home as the mark: grey away from home, on its green circle at home (T199, T257)', async () => {
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/account" />,
      () => {
        const away = screen.getByRole('tab', { name: 'الرئيسية' });
        expect(pathsOf(away)).toEqual([MARK_PATH]);
        expect(svgOf(away)?.props['fill']).toBe(colour('light', 'text-muted'));
      },
    );
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)" />,
      () => {
        const at = screen.getByRole('tab', { name: 'الرئيسية' });
        expect(at.props['accessibilityState']).toMatchObject({ selected: true });
        expect(pathsOf(at)).toEqual([MARK_PATH]);
        expect(svgOf(at)?.props['fill']).toBe(colour('light', 'on-primary'));
      },
    );
  });

  it('navigates to another tab, home included, and stays put on the active one', async () => {
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/account" />,
      async () => {
        await fireEvent.press(screen.getByRole('tab', { name: 'الرئيسية' }));
        await fireEvent.press(screen.getByRole('tab', { name: 'استكشف' }));
        await fireEvent.press(screen.getByRole('tab', { name: 'حسابي' }));
      },
    );
    expect(mockNavigate.mock.calls).toEqual([
      ['/(student)/(tabs)'],
      ['/(student)/(tabs)/discovery'],
      ['/(student)/(tabs)'],
      ['/(student)/(tabs)/discovery'],
    ]);
  });

  // R2 T213 (FR-207; the design note 50ب11): the pill, a rounded pill with a thin edge, sits under
  // the open tab inside the capsule, in the capsule's own frame (from its physical left edge, the
  // frame of the drag), and is hidden on home. A 312-wide capsule holds three 100-wide tabs; right
  // to left, the first tab is laid out at the right.
  const lay = async (direction: 'rtl' | 'ltr') => {
    const tabs = items.map((item) => screen.getByRole('tab', { name: item.label }));
    const capsule = tabs[0]?.parent;
    if (capsule === null || capsule === undefined) throw new Error('no capsule');
    await fireEvent(capsule, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 312, height: 56 } },
    });
    const xs = direction === 'rtl' ? [208, 106, 4] : [4, 106, 208];
    for (const [index, tab] of tabs.entries()) {
      await fireEvent(tab, 'layout', {
        nativeEvent: { layout: { x: xs[index], y: 4, width: 100, height: 48 } },
      });
    }
  };
  const pillOf = (rendered: Parameters<typeof nodesOf>[0]) =>
    nodesOf(rendered).filter(
      (node) =>
        styleOf(node)['backgroundColor'] === colour('light', 'surface-strong') &&
        styleOf(node)['borderRadius'] === tokens.radius.full,
    );

  it('puts the pill under the open tab once the capsule is laid out (T213)', async () => {
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/enrollments" />,
      async (rendered, direction) => {
        await lay(direction);
        const [pill] = pillOf(rendered);
        expect(live(pill ?? { props: {} })).toMatchObject({
          width: 100,
          top: tokens.space['1'],
          bottom: tokens.space['1'],
          borderWidth: tokens.borderWidth.hairline,
          borderColor: colour('light', 'border-strong'),
          opacity: 1,
          transform: [{ translateX: 106 }],
        });
      },
    );
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/discovery" />,
      async (rendered, direction) => {
        await lay(direction);
        expect(live(pillOf(rendered)[0] ?? { props: {} })['transform']).toEqual([
          { translateX: direction === 'rtl' ? 208 : 4 },
        ]);
      },
    );
  });

  it('hides the pill on home, where the green circle marks the page (T213)', async () => {
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)" />,
      async (rendered, direction) => {
        await lay(direction);
        expect(pillOf(rendered).map((pill) => live(pill)['opacity'])).toEqual([0]);
      },
    );
  });

  it('shows no highlight when a tab is pressed (T213)', async () => {
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/account" />,
      async () => {
        for (const name of ['الرئيسية', 'استكشف']) {
          // The finger goes down and stays: React Native grants the tab the touch (Pressability).
          await fireEvent(screen.getByRole('tab', { name }), 'responderGrant', {
            persist: () => undefined,
            currentTarget: null,
            nativeEvent: { touches: [], changedTouches: [], pageX: 0, pageY: 0, timestamp: 0 },
          });
          expect(styleOf(screen.getByRole('tab', { name }))['transform']).toBeUndefined();
        }
      },
    );
  });

  // R2 T213 (FR-207): the drag on the capsule `lay` lays out, three tabs 102 apart, their centres
  // 258, 156 and 54 right to left (54, 156 and 258 left to right); the pill's left edge is its
  // centre less 50, and its inner ends are 4 and 312 − 100 − 4 = 208. The gesture's x is the
  // capsule's own, from its physical left edge, so the pill's numbers hold in both directions.
  const DRAG = 'tab-drag';
  const centreOf = (direction: 'rtl' | 'ltr', index: number) =>
    (direction === 'rtl' ? [258, 156, 54] : [54, 156, 258])[index] ?? 0;
  /** The pill's left edge as drawn now. */
  const pillX = (rendered: Parameters<typeof nodesOf>[0]) => {
    const [move] = live(pillOf(rendered)[0] ?? { props: {} })['transform'] as [
      { readonly translateX: number },
    ];
    return move.translateX;
  };
  const routeOf = (label: string) => items.find((item) => item.label === label)?.route;

  it('springs to the nearest tab on release, and that tab opens once (T213)', async () => {
    fakeClock();
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/account" />,
      async (rendered, direction) => {
        await lay(direction);
        await flush(0);
        // Let go 14 past «اشتراكاتي»'s centre: it is the nearest.
        await act(() => {
          fireGestureHandler(getByGestureTestId(DRAG), [
            { state: State.BEGAN, x: centreOf(direction, 2) },
            { state: State.ACTIVE, x: centreOf(direction, 2) },
            { x: centreOf(direction, 1) + 14 },
          ]);
        });
        await flush(16);
        expect(mockNavigate).not.toHaveBeenCalled();
        await flush(400);
        expect(pillX(rendered)).toBeCloseTo(106);
        expect(mockNavigate).toHaveBeenCalledTimes(1);
        mockNavigate.mockReset();
      },
    );
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/account" />,
      async (_rendered, direction) => {
        await lay(direction);
        await flush(0);
        await act(() => {
          fireGestureHandler(getByGestureTestId(DRAG), [
            { state: State.BEGAN, x: centreOf(direction, 2) },
            { state: State.ACTIVE, x: centreOf(direction, 2) },
            { x: centreOf(direction, 1) + 14 },
          ]);
        });
        await flush(400);
      },
    );
    expect(mockNavigate.mock.calls).toEqual([[routeOf('اشتراكاتي')], [routeOf('اشتراكاتي')]]);
  });

  it('stretches the pill past either end by 0.35 of the pull, never more than 18 px (T213)', async () => {
    fakeClock();
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/enrollments" />,
      async (rendered, direction) => {
        await lay(direction);
        await flush(0);
        const drag = createGestureController(DRAG);
        const to = async (x: number) => {
          await act(() => drag.update({ x }));
          await flush(16);
          return pillX(rendered);
        };
        await act(() => drag.begin({ x: 156 }));
        await act(() => drag.activate({ x: 156 }));
        expect(await to(300)).toBeCloseTo(208 + (300 - 50 - 208) * 0.35);
        expect(await to(400)).toBeCloseTo(208 + 18);
        expect(await to(20)).toBeCloseTo(4 - (4 - (20 - 50)) * 0.35);
        expect(await to(-100)).toBeCloseTo(4 - 18);
        await act(() => drag.end({ x: -100 }));
        await flush(400);
      },
    );
  });

  it('gives an icon its active look the moment the pill is within half a gap of it, not before (T213)', async () => {
    fakeClock();
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/discovery" />,
      async (_rendered, direction) => {
        await lay(direction);
        await flush(0);
        const toward = Math.sign(centreOf(direction, 1) - centreOf(direction, 0));
        const looks = () =>
          ['استكشف', 'اشتراكاتي'].map(
            (name) => svgOf(screen.getByRole('tab', { name }))?.props['fill'],
          );
        const drag = createGestureController(DRAG);
        await act(() => drag.begin({ x: centreOf(direction, 0) }));
        await act(() => drag.activate({ x: centreOf(direction, 0) }));
        // 52 from «اشتراكاتي»'s centre, more than half the gap of 102: still «استكشف».
        await act(() => drag.update({ x: centreOf(direction, 0) + toward * 50 }));
        await flush(16);
        expect(looks()).toEqual([colour('light', 'primary'), 'none']);
        // 50 from it: «اشتراكاتي» takes the look; the open tab is still «استكشف».
        await act(() => drag.update({ x: centreOf(direction, 0) + toward * 52 }));
        await flush(16);
        expect(looks()).toEqual(['none', colour('light', 'primary')]);
        expect(
          screen.getByRole('tab', { name: 'استكشف' }).props['accessibilityState'],
        ).toMatchObject({ selected: true });
        await act(() => drag.end({ x: centreOf(direction, 0) + toward * 52 }));
        await flush(400);
      },
    );
  });

  it('glides from the open tab to the finger in about 340 ms with a back ease; a move stops the glide (T213)', async () => {
    fakeClock();
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/discovery" />,
      async (rendered, direction) => {
        await lay(direction);
        await flush(0);
        const from = centreOf(direction, 0) - 50;
        const to = centreOf(direction, 2) - 50;
        /** How far past the finger the pill is, along the glide; below 0 while short of it. */
        const past = () => (pillX(rendered) - to) * Math.sign(to - from);
        const drag = createGestureController(DRAG);
        await act(() => drag.begin({ x: centreOf(direction, 2) }));
        await flush(16);
        expect(past()).toBeLessThan(0);
        // Near 0.6 of the way in time, the back ease carries the pill beyond the finger.
        await flush(184);
        expect(past()).toBeGreaterThan(0);
        await flush(200);
        expect(pillX(rendered)).toBeCloseTo(to);
        await act(() => drag.activate({ x: centreOf(direction, 2) }));
        await act(() => drag.end({ x: centreOf(direction, 2) }));
        await flush(400);
        // Back toward «استكشف»; 48 ms in, the finger moves to «اشتراكاتي» and the pill is there.
        await act(() => drag.begin({ x: centreOf(direction, 0) }));
        await flush(48);
        await act(() => drag.activate({ x: centreOf(direction, 0) }));
        await act(() => drag.update({ x: centreOf(direction, 1) }));
        await flush(16);
        expect(pillX(rendered)).toBeCloseTo(106);
        await flush(340);
        expect(pillX(rendered)).toBeCloseTo(106);
        await act(() => drag.end({ x: centreOf(direction, 1) }));
        await flush(400);
      },
    );
  });

  it('jumps under reduced motion: no glide, and the tab opens at once (T213)', async () => {
    fakeClock();
    mockReduced = true;
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/discovery" />,
      async (rendered, direction) => {
        await lay(direction);
        await flush(0);
        const drag = createGestureController(DRAG);
        await act(() => drag.begin({ x: centreOf(direction, 2) }));
        await flush(16);
        expect(pillX(rendered)).toBeCloseTo(centreOf(direction, 2) - 50);
        // Let go 14 short of «حسابي»'s centre, toward the middle: the pill is at the tab and the
        // tab opens one frame later, with no glide to cover the 14 (PR #173 r1 Minor 1).
        const off = centreOf(direction, 2) + (direction === 'rtl' ? 14 : -14);
        await act(() => drag.activate({ x: centreOf(direction, 2) }));
        await act(() => drag.update({ x: off }));
        await flush(16);
        expect(pillX(rendered)).toBeCloseTo(off - 50);
        await act(() => drag.end({ x: off }));
        await flush(16);
        expect(pillX(rendered)).toBeCloseTo(centreOf(direction, 2) - 50);
        expect(mockNavigate.mock.calls).toEqual([[routeOf('حسابي')]]);
        mockNavigate.mockReset();
      },
    );
  });

  // 002:T267 (PR #185 r1 m4, m5).
  it('opens the tab under a tap that never moves, and none when the system takes the touch away', async () => {
    fakeClock();
    for (const [state, opened] of [
      [State.FAILED, [[routeOf('حسابي')]]],
      [State.CANCELLED, []],
    ] as const) {
      await inBothDirections(
        () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/discovery" />,
        async (rendered, direction) => {
          await lay(direction);
          await flush(0);
          await act(() => {
            fireGestureHandler(getByGestureTestId(DRAG), [
              { state: State.BEGAN, x: centreOf(direction, 2) },
              { state, x: centreOf(direction, 2) },
            ]);
          });
          await flush(500);
          expect(mockNavigate.mock.calls).toEqual(opened);
          expect(pillX(rendered)).toBeCloseTo(
            centreOf(direction, opened.length === 0 ? 0 : 2) - 50,
          );
          mockNavigate.mockReset();
        },
      );
    }
  });

  it('goes home on a press while the pill still glides, and never opens the tab it was gliding to', async () => {
    fakeClock();
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/discovery" />,
      async (_rendered, direction) => {
        await lay(direction);
        await flush(0);
        await act(() => {
          fireGestureHandler(getByGestureTestId(DRAG), [
            { state: State.BEGAN, x: centreOf(direction, 2) },
            { state: State.FAILED, x: centreOf(direction, 2) },
          ]);
        });
        await flush(100);
        await fireEvent.press(screen.getByRole('tab', { name: home.label }));
        await flush(600);
        expect(mockNavigate.mock.calls).toEqual([[home.route]]);
        mockNavigate.mockReset();
      },
    );
  });

  it("leaves home softly: the circle's green fades out while the pill fades in (T213)", async () => {
    fakeClock();
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)" />,
      async (rendered, direction) => {
        await lay(direction);
        await flush(0);
        const opacity = () => live(pillOf(rendered)[0] ?? { props: {} })['opacity'];
        expect(opacity()).toBe(0);
        const drag = createGestureController(DRAG);
        await act(() => drag.begin({ x: centreOf(direction, 1) }));
        await flush(16);
        const circle = screen.getByRole('tab', { name: 'الرئيسية' });
        expect(pathsOf(circle)).toEqual([MARK_PATH]);
        expect(svgOf(circle)?.props['fill']).toBe(colour('light', 'text-muted'));
        await flush(84);
        expect(opacity()).toBeGreaterThan(0);
        expect(opacity()).toBeLessThan(1);
        await flush(200);
        expect(opacity()).toBe(1);
        await act(() => drag.activate({ x: centreOf(direction, 1) }));
        await act(() => drag.end({ x: centreOf(direction, 1) }));
        await flush(400);
      },
    );
  });

  // The pager over the same capsule: each page at (its tab's centre − the pill's centre) × the
  // screen's width ÷ 102; home's page one gap beyond «استكشف», and only when the drag starts on home.
  const pages = Object.fromEntries(
    [home, ...items].map((page) => [page.route, () => <Text>{`${page.label} page`}</Text>]),
  );
  /** The page holding `label`'s root: the view the pager moves. */
  const pageOf = (label: string) => {
    let node = screen.getByText(`${label} page`, { includeHiddenElements: true }).parent;
    while (node !== null && node.props['jestAnimatedStyle'] === undefined) node = node.parent;
    return live(node ?? { props: {} });
  };
  const pageX = (label: string) => {
    const [move] = pageOf(label)['transform'] as [{ readonly translateX: number }];
    return move.translateX;
  };
  const pager = (activeRoute: string) => (
    <TabPager
      home={home}
      items={items}
      activeRoute={activeRoute}
      pages={pages}
      onWarm={() => undefined}
    />
  );
  const warm = async () => {
    const capsule = screen.getByRole('tab', { name: 'استكشف' }).parent;
    if (capsule !== null) await fireEvent(capsule, 'touchStart');
  };

  it('moves the pages with the pill, the next one entering from its own side (T213)', async () => {
    fakeClock();
    const width = Dimensions.get('window').width;
    await inBothDirections(
      () => pager('/(student)/(tabs)/discovery'),
      async (_rendered, direction) => {
        await warm();
        await lay(direction);
        await flush(0);
        const toward = Math.sign(centreOf(direction, 1) - centreOf(direction, 0));
        const drag = createGestureController(DRAG);
        await act(() => drag.begin({ x: centreOf(direction, 0) }));
        await act(() => drag.activate({ x: centreOf(direction, 0) }));
        await act(() => drag.update({ x: centreOf(direction, 0) + toward * 51 }));
        await flush(16);
        expect(pageX('استكشف')).toBeCloseTo((-toward * width) / 2);
        expect(pageX('اشتراكاتي')).toBeCloseTo((toward * width) / 2);
        // Not started on home: home is no page, past the end is the page colour.
        expect(pageOf('الرئيسية')['opacity']).toBe(0);
        await act(() => drag.end({ x: centreOf(direction, 0) + toward * 51 }));
        await flush(400);
      },
    );
  });

  it('makes home the page one gap beyond «استكشف» when the drag starts on home (T213)', async () => {
    fakeClock();
    const width = Dimensions.get('window').width;
    await inBothDirections(
      () => pager('/(student)/(tabs)'),
      async (_rendered, direction) => {
        await warm();
        await lay(direction);
        await flush(0);
        expect(pageX('الرئيسية')).toBeCloseTo(0);
        const toward = Math.sign(centreOf(direction, 1) - centreOf(direction, 0));
        const drag = createGestureController(DRAG);
        await act(() => drag.begin({ x: centreOf(direction, 0) }));
        await flush(400);
        expect(pageOf('الرئيسية')['opacity']).toBe(1);
        expect(pageX('الرئيسية')).toBeCloseTo(-toward * width);
        expect(pageX('استكشف')).toBeCloseTo(0);
        await act(() => drag.activate({ x: centreOf(direction, 0) }));
        await act(() => drag.end({ x: centreOf(direction, 0) }));
        await flush(400);
      },
    );
  });
});

describe('SearchRow', () => {
  it('holds the search and the filter trigger with its count', async () => {
    const onPress = jest.fn();
    const onChangeText = jest.fn();
    await inBothDirections(
      () => (
        <SearchRow
          value=""
          onChangeText={onChangeText}
          placeholder="ابحث عن معلم"
          filters={{ count: 2, onPress }}
        />
      ),
      async (_rendered, direction) => {
        await fireEvent.changeText(screen.getByPlaceholderText('ابحث عن معلم'), 'أحمد');
        expect(screen.getByText('2')).toBeTruthy();
        const name = direction === 'rtl' ? 'الفلاتر · 2 مفعّلة' : 'Filters · 2 active';
        const filter = screen.getByLabelText(name, { normalizer: unmarked });
        expect(
          tokens.size['control-md'] + 2 * Number(filter.props['hitSlop']),
        ).toBeGreaterThanOrEqual(tokens.size.touch);
        await fireEvent.press(screen.getByLabelText(name, { normalizer: unmarked }));
      },
    );
    expect(onChangeText).toHaveBeenCalledWith('أحمد');
    expect(onPress).toHaveBeenCalledTimes(2);
  });
});

describe('FilterChips', () => {
  it('shows each applied filter as a removable chip, then clears them all', async () => {
    const onRemove = jest.fn();
    const onRating = jest.fn();
    const onClearAll = jest.fn();
    await inBothDirections(
      () => (
        <FilterChips
          chips={[
            { key: 'riwayah', content: 'حفص عن عاصم', onRemove },
            {
              key: 'rating',
              content: <Icon name="star" size="xs" fill="filled" tone="primary" />,
              onRemove: onRating,
            },
          ]}
          onClearAll={onClearAll}
        />
      ),
      async (rendered, direction) => {
        const chip = screen.getByRole('button', { name: 'حفص عن عاصم' });
        expect(chip.props['accessibilityState']).toMatchObject({ selected: true });
        expect(styleOf(chip)).toMatchObject({
          backgroundColor: colour('light', 'primary-subtle'),
          paddingEnd: tokens.space['2'],
        });
        expect(screen.getAllByRole('button')).toHaveLength(2);
        expect(
          nodesOf(rendered).some(
            (node) =>
              styleOf(node)['flexWrap'] === 'wrap' && styleOf(node)['gap'] === tokens.space['2'],
          ),
        ).toBe(true);
        await fireEvent.press(chip);
        await fireEvent.press(screen.getAllByRole('button')[1]!);
        const clear = direction === 'rtl' ? 'مسح الكل' : 'Clear all';
        await fireEvent.press(screen.getByRole('link', { name: clear }));
      },
    );
    expect(onRemove).toHaveBeenCalledTimes(2);
    expect(onRating).toHaveBeenCalledTimes(2);
    expect(onClearAll).toHaveBeenCalledTimes(2);
  });

  it('shows nothing when no filter is applied', async () => {
    await inBothDirections(
      () => <FilterChips chips={[]} onClearAll={() => undefined} />,
      () => {
        expect(screen.queryAllByRole('button')).toHaveLength(0);
        expect(screen.queryAllByRole('link')).toHaveLength(0);
      },
    );
  });
});
