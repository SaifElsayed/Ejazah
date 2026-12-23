// T032: the screen chrome (R-MOBILE-4/5/6): AppHeader, NavHeader, PageIntro, ActionBar,
// TabBar and SearchRow, in both directions. T014: FilterChips. T198: the floating tab bar. R2 T213
// (FR-207): the pill's drag and the pager that follows it.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Dimensions, Text } from 'react-native';
import { State } from 'react-native-gesture-handler';
import {
  createGestureController,
  fireGestureHandler,
  getByGestureTestId,
} from 'react-native-gesture-handler/jest-utils';

import { tokens } from '../tokens';
import {
  colour,
  inBothDirections,
  nodesOf,
  renderIn,
  styleOf,
  unmarked,
} from './__tests__/harness';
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
  /** A slot's two looks, one over the other: the unlit, then the lit; each with its opacity now. */
  const looksOf = (tab: unknown) =>
    under(tab)
      .filter((node) => node.props['jestAnimatedStyle'] !== undefined)
      .map((node) => {
        // A number, or, before the animations' first frame, the animation itself.
        const now = live(node)['opacity'] as number | { readonly current: number };
        return { node, opacity: typeof now === 'number' ? now : now.current };
      });
  /** How far the tab `name` is lit now, 0 to 1. */
  const glow = (name: string) => looksOf(screen.getByRole('tab', { name }))[1]?.opacity;
  /** The look seen on a tab at rest. */
  const seen = (tab: unknown): Element => {
    const shown = looksOf(tab).filter((look) => look.opacity === 1);
    expect(shown).toHaveLength(1);
    expect(looksOf(tab).filter((look) => look.opacity === 0)).toHaveLength(1);
    return shown[0]?.node ?? { type: null, props: {}, children: [] };
  };
  const svgOf = (tab: unknown) => under(seen(tab)).find((node) => node.type === 'RNSVGSvgView');
  const pathsOf = (tab: unknown) =>
    under(seen(tab))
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

  // T270 (the owner, 2026-12-23, his picture of the Claude app's bar): one light line round both.
  it('draws a light line round the capsule and the home circle, greener on the open home', async () => {
    for (const [scheme, route, edge] of [
      ['light', '/(student)/(tabs)/account', 'border-bar'],
      ['light', '/(student)/(tabs)', 'border-bar-lit'],
      ['dark', '/(student)/(tabs)/account', 'border-bar'],
      ['dark', '/(student)/(tabs)', 'border-bar-lit'],
    ] as const) {
      await inBothDirections(
        () => <TabBar home={home} items={items} activeRoute={route} />,
        async () => {
          const lines = (node: unknown) =>
            under(node)
              .map((each) => styleOf(each))
              .filter((style) => style['borderWidth'] === tokens.borderWidth.hairline)
              .map((style) => [style['borderColor'], style['borderRadius']]);
          const capsule = screen.getByRole('tab', { name: 'استكشف' }).parent;
          expect(lines(capsule)).toEqual([[colour(scheme, 'border-bar'), tokens.radius.full]]);
          expect(lines(seen(screen.getByRole('tab', { name: 'الرئيسية' })))).toEqual([
            [colour(scheme, edge), tokens.radius.full],
          ]);
        },
        scheme,
      );
    }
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
        await fireEvent.press(screen.getByRole('tab', { name: 'حسابي' }));
        await fireEvent.press(screen.getByRole('tab', { name: 'الرئيسية' }));
        await fireEvent.press(screen.getByRole('tab', { name: 'استكشف' }));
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
        const looks = () => ['استكشف', 'اشتراكاتي'].map(glow);
        const drag = createGestureController(DRAG);
        await act(() => drag.begin({ x: centreOf(direction, 0) }));
        await act(() => drag.activate({ x: centreOf(direction, 0) }));
        // 52 from «اشتراكاتي»'s centre, more than half the gap of 102: still «استكشف».
        await act(() => drag.update({ x: centreOf(direction, 0) + toward * 50 }));
        await flush(300);
        expect(looks()).toEqual([1, 0]);
        // 50 from it: «اشتراكاتي» takes the look; the open tab is still «استكشف».
        await act(() => drag.update({ x: centreOf(direction, 0) + toward * 52 }));
        await flush(300);
        expect(looks()).toEqual([0, 1]);
        expect(
          screen.getByRole('tab', { name: 'استكشف' }).props['accessibilityState'],
        ).toMatchObject({ selected: true });
        await act(() => drag.end({ x: centreOf(direction, 0) + toward * 52 }));
        await flush(400);
      },
    );
  });

  // T270 (the owner, 2026-12-23): a move between two pages takes 0.3 s.
  /** A finger that lifts, or is taken away, before it drags: the gesture never starts. */
  const tap = async (x: number, end: 'fail' | 'cancel' = 'fail') => {
    const finger = createGestureController(DRAG);
    await act(() => finger.begin({ x }));
    await act(() => finger[end]({ x }));
  };
  it('moves the pill to a pressed tab in 0.3 s at an even pace, never past it (T270)', async () => {
    fakeClock();
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/discovery" />,
      async (rendered, direction) => {
        await lay(direction);
        await flush(0);
        const from = centreOf(direction, 0) - 50;
        const to = centreOf(direction, 2) - 50;
        /** The share of the way the pill has made. */
        const way = () => (pillX(rendered) - from) / (to - from);
        await tap(centreOf(direction, 2));
        await flush(64);
        // A fifth of the time in: hardly started. (The back ease before it was past two thirds.)
        expect(way()).toBeGreaterThan(0);
        expect(way()).toBeLessThan(0.2);
        await flush(96);
        expect(way()).toBeGreaterThan(0.5);
        expect(way()).toBeLessThan(0.95);
        for (let frame = 0; frame < 12; frame += 1) {
          await flush(16);
          expect(way()).toBeLessThanOrEqual(1);
        }
        expect(way()).toBeCloseTo(1);
        expect(mockNavigate.mock.calls).toEqual([[routeOf('حسابي')]]);
        mockNavigate.mockReset();
      },
    );
  });

  it('brings the pill to a finger that drags from elsewhere with no jump, and stays under it (T270)', async () => {
    fakeClock();
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/discovery" />,
      async (rendered, direction) => {
        await lay(direction);
        await flush(0);
        const from = centreOf(direction, 0) - 50;
        const drag = createGestureController(DRAG);
        // A finger that has not moved yet moves nothing.
        await act(() => drag.begin({ x: centreOf(direction, 2) }));
        await flush(200);
        expect(pillX(rendered)).toBeCloseTo(from);
        await act(() => drag.activate({ x: centreOf(direction, 2) }));
        await flush(16);
        expect(Math.abs(pillX(rendered) - from)).toBeLessThan(204 * 0.35);
        // The finger moves on before the pill has come: the pill still ends under it.
        await act(() => drag.update({ x: centreOf(direction, 1) }));
        await flush(320);
        expect(pillX(rendered)).toBeCloseTo(106);
        const toward = Math.sign(centreOf(direction, 0) - centreOf(direction, 1));
        await act(() => drag.update({ x: centreOf(direction, 1) + toward * 20 }));
        await flush(16);
        expect(pillX(rendered)).toBeCloseTo(106 + toward * 20);
        await act(() => drag.end({ x: centreOf(direction, 1) + toward * 20 }));
        await flush(400);
        expect(mockNavigate.mock.calls).toEqual([[routeOf('اشتراكاتي')]]);
        mockNavigate.mockReset();
      },
    );
  });

  it('lights only the pressed tab, never one the pill passes over (T270)', async () => {
    fakeClock();
    for (const route of ['/(student)/(tabs)', '/(student)/(tabs)/discovery']) {
      await inBothDirections(
        () => <TabBar home={home} items={items} activeRoute={route} />,
        async (_rendered, direction) => {
          await lay(direction);
          await flush(0);
          await tap(centreOf(direction, 2));
          // It starts to light as the pill leaves for it, and is lit before the pill is there.
          let before = 0;
          for (let frame = 0; frame < 25; frame += 1) {
            await flush(16);
            expect(glow('اشتراكاتي')).toBe(0);
            const now = Number(glow('حسابي'));
            expect(now).toBeGreaterThanOrEqual(before);
            if (frame === 3) expect(now).toBeGreaterThan(0);
            if (frame >= 14) expect(now).toBe(1);
            before = now;
          }
          expect(['الرئيسية', 'استكشف'].map(glow)).toEqual([0, 0]);
        },
      );
    }
  });

  // T270: the page a press opens is drawn after the pages have turned, so the turn never waits for it.
  it('opens the pressed tab once, when its page is in place, not as the finger lifts', async () => {
    fakeClock();
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/discovery" />,
      async (_rendered, direction) => {
        await lay(direction);
        await flush(0);
        const tab = screen.getByRole('tab', { name: 'حسابي' });
        const capsule = tab.parent;
        if (capsule === null) throw new Error('no capsule');
        // The finger's touch reaches the tab's own press as well as the gesture.
        await fireEvent(capsule, 'touchStart');
        await fireEvent.press(tab);
        await fireEvent(capsule, 'touchEnd');
        await tap(centreOf(direction, 2));
        await flush(250);
        expect(mockNavigate).not.toHaveBeenCalled();
        await flush(150);
        expect(mockNavigate.mock.calls).toEqual([[routeOf('حسابي')]]);
        mockNavigate.mockReset();
        // A screen reader's press brings no touch.
        await fireEvent.press(screen.getByRole('tab', { name: 'اشتراكاتي' }));
        await flush(400);
        expect(mockNavigate.mock.calls).toEqual([[routeOf('اشتراكاتي')]]);
        mockNavigate.mockReset();
      },
    );
  });

  it('goes on to the later press when the page of the one before opens late', async () => {
    fakeClock();
    let open: (route: string) => void = () => undefined;
    function Routed() {
      const [route, setRoute] = useState('/(student)/(tabs)/discovery');
      open = setRoute;
      return <TabBar home={home} items={items} activeRoute={route} />;
    }
    await inBothDirections(
      () => <Routed />,
      async (rendered, direction) => {
        await lay(direction);
        await flush(0);
        const place = (index: number) => centreOf(direction, index) - 50;
        // «اشتراكاتي» is asked for, and again while it does not open.
        await tap(centreOf(direction, 1));
        await flush(400);
        await tap(centreOf(direction, 1));
        await flush(16);
        expect(mockNavigate.mock.calls).toEqual([[routeOf('اشتراكاتي')], [routeOf('اشتراكاتي')]]);
        mockNavigate.mockReset();
        // Before it opens, «حسابي» is pressed.
        await tap(centreOf(direction, 2));
        await flush(100);
        await act(() => open(routeOf('اشتراكاتي') ?? ''));
        await flush(400);
        expect(pillX(rendered)).toBeCloseTo(place(2));
        expect(mockNavigate.mock.calls).toEqual([[routeOf('حسابي')]]);
        await act(() => open(routeOf('حسابي') ?? ''));
        await flush(400);
        expect(pillX(rendered)).toBeCloseTo(place(2));
        mockNavigate.mockReset();
        // Back to the open tab while the other is still on its way: it is asked for as well.
        await tap(centreOf(direction, 0));
        await flush(400);
        await tap(centreOf(direction, 2));
        await flush(400);
        expect(mockNavigate.mock.calls).toEqual([[routeOf('استكشف')], [routeOf('حسابي')]]);
        await act(() => open(routeOf('استكشف') ?? ''));
        await act(() => open(routeOf('حسابي') ?? ''));
        await flush(400);
        expect(pillX(rendered)).toBeCloseTo(place(2));
        mockNavigate.mockReset();
        // Opened from elsewhere: the bar follows.
        await act(() => open(routeOf('استكشف') ?? ''));
        await flush(400);
        expect(pillX(rendered)).toBeCloseTo(place(0));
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
        await act(() => drag.activate({ x: centreOf(direction, 2) }));
        await flush(16);
        expect(pillX(rendered)).toBeCloseTo(centreOf(direction, 2) - 50);
        // Let go 14 short of «حسابي»'s centre, toward the middle: the pill is at the tab and the
        // tab opens one frame later, with no glide to cover the 14 (PR #173 r1 Minor 1).
        const off = centreOf(direction, 2) + (direction === 'rtl' ? 14 : -14);
        await act(() => drag.update({ x: off }));
        await flush(16);
        expect(pillX(rendered)).toBeCloseTo(off - 50);
        await act(() => drag.end({ x: off }));
        await flush(16);
        expect(pillX(rendered)).toBeCloseTo(centreOf(direction, 2) - 50);
        expect(mockNavigate.mock.calls).toEqual([[routeOf('حسابي')]]);
        mockNavigate.mockReset();
        // A press jumps too.
        await tap(centreOf(direction, 1));
        await flush(16);
        expect(pillX(rendered)).toBeCloseTo(106);
        expect(mockNavigate.mock.calls).toEqual([[routeOf('اشتراكاتي')]]);
        mockNavigate.mockReset();
      },
    );
  });

  // 002:T267 (PR #185 r1 m4, m5).
  it('opens the tab under a tap that never moves, and none when the system takes the touch away', async () => {
    fakeClock();
    for (const [end, opened] of [
      ['fail', [[routeOf('حسابي')]]],
      ['cancel', []],
    ] as const) {
      await inBothDirections(
        () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/discovery" />,
        async (rendered, direction) => {
          await lay(direction);
          await flush(0);
          await tap(centreOf(direction, 2), end);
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
        await tap(centreOf(direction, 2));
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
        await act(() => drag.activate({ x: centreOf(direction, 1) }));
        await flush(16);
        await flush(84);
        for (const fading of [opacity(), glow('الرئيسية')]) {
          expect(fading).toBeGreaterThan(0);
          expect(fading).toBeLessThan(1);
        }
        await flush(200);
        expect(opacity()).toBe(1);
        const circle = screen.getByRole('tab', { name: 'الرئيسية' });
        expect(pathsOf(circle)).toEqual([MARK_PATH]);
        expect(svgOf(circle)?.props['fill']).toBe(colour('light', 'text-muted'));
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
  const onDraw = jest.fn<(route: string) => void>();
  const onMayBeOld = jest.fn();
  const pager = (activeRoute: string, inFront = true) => (
    <TabPager
      home={home}
      items={items}
      activeRoute={activeRoute}
      pages={pages}
      onDraw={onDraw}
      onMayBeOld={onMayBeOld}
      inFront={inFront}
    />
  );
  const DISCOVERY = '/(student)/(tabs)/discovery';
  const ENROLLMENTS = '/(student)/(tabs)/enrollments';
  const ACCOUNT = '/(student)/(tabs)/account';
  /** The roots drawn, shown or hidden. */
  const drawnPages = () =>
    [home, ...items]
      .map(({ label }) => label)
      .filter((label) => screen.queryByText(`${label} page`, { includeHiddenElements: true }));
  /** Every root drawn ahead, each after its own wait. */
  const warm = async () => {
    for (const wait of [1010, 160, 160]) await flush(wait);
  };

  // T271 (the owner, 2026-12-23): the first press after a launch found a page not drawn yet.
  it('draws the other pages by themselves, one at a time, once the open one has settled', async () => {
    fakeClock();
    onDraw.mockReset();
    await renderIn('rtl', pager(ENROLLMENTS));
    expect(drawnPages()).toEqual(['اشتراكاتي']);
    await flush(900);
    expect(drawnPages()).toEqual(['اشتراكاتي']);
    await flush(110);
    expect(drawnPages()).toEqual(['الرئيسية', 'اشتراكاتي']);
    await flush(100);
    expect(drawnPages()).toEqual(['الرئيسية', 'اشتراكاتي']);
    await flush(60);
    expect(drawnPages()).toEqual(['الرئيسية', 'استكشف', 'اشتراكاتي']);
    await flush(160);
    expect(drawnPages()).toEqual(['الرئيسية', 'استكشف', 'اشتراكاتي', 'حسابي']);
    await flush(2000);
    // Each is loaded once, just before it is drawn; the open page needs no loading.
    expect(onDraw.mock.calls).toEqual([[home.route], [DISCOVERY], [ACCOUNT]]);
  });

  it('draws the pressed page first when the press comes before that, then the rest at once', async () => {
    fakeClock();
    onDraw.mockReset();
    onMayBeOld.mockReset();
    await renderIn('rtl', pager(home.route));
    await flush(300);
    await fireEvent(screen.getByRole('tab', { name: 'حسابي' }), 'touchStart');
    expect(drawnPages()).toEqual(['الرئيسية', 'حسابي']);
    await flush(16);
    await flush(16);
    expect(drawnPages()).toEqual(['الرئيسية', 'استكشف', 'اشتراكاتي', 'حسابي']);
    expect(onDraw.mock.calls).toEqual([[ACCOUNT], [DISCOVERY], [ENROLLMENTS]]);
    await fireEvent(screen.getByRole('tab', { name: 'استكشف' }), 'touchStart');
    expect(onMayBeOld).toHaveBeenCalledTimes(1);
    expect(onDraw).toHaveBeenCalledTimes(3);
  });

  // PR #186 r1 m2: «عرض الكل» on the home opens the search with no touch on the bar.
  it('says that a page drawn ahead may be old as it opens for the first time, by any button, once', async () => {
    fakeClock();
    onMayBeOld.mockReset();
    let open: (route: string) => void = () => undefined;
    function Opened() {
      const [route, setRoute] = useState(home.route);
      open = setRoute;
      return pager(route);
    }
    await renderIn('rtl', <Opened />);
    await warm();
    expect(onMayBeOld).not.toHaveBeenCalled();
    await act(() => open(DISCOVERY));
    expect(onMayBeOld).toHaveBeenCalledTimes(1);
    await act(() => open(home.route));
    await act(() => open(DISCOVERY));
    expect(onMayBeOld).toHaveBeenCalledTimes(1);
    await act(() => open(ACCOUNT));
    expect(onMayBeOld).toHaveBeenCalledTimes(2);
  });

  it('draws nothing ahead under a pushed screen, and waits anew when the tabs are back', async () => {
    fakeClock();
    let back: (inFront: boolean) => void = () => undefined;
    function Covered() {
      const [inFront, setInFront] = useState(false);
      back = setInFront;
      return pager(home.route, inFront);
    }
    await renderIn('rtl', <Covered />);
    await flush(5000);
    expect(drawnPages()).toEqual(['الرئيسية']);
    await act(() => back(true));
    await flush(900);
    expect(drawnPages()).toEqual(['الرئيسية']);
    await flush(110);
    expect(drawnPages()).toEqual(['الرئيسية', 'استكشف']);
  });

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
        await act(() => drag.activate({ x: centreOf(direction, 0) }));
        // T270: the pages leave home's place from rest, with no first-frame jump.
        await flush(16);
        expect(pageOf('الرئيسية')['opacity']).toBe(1);
        expect(Math.abs(pageX('الرئيسية'))).toBeLessThan(width * 0.35);
        await flush(400);
        expect(pageOf('الرئيسية')['opacity']).toBe(1);
        expect(pageX('الرئيسية')).toBeCloseTo(-toward * width);
        expect(pageX('استكشف')).toBeCloseTo(0);
        // The system takes the touch away: home comes back.
        await act(() => drag.cancel());
        await flush(100);
        expect(pageOf('الرئيسية')['opacity']).toBe(1);
        expect(-toward * pageX('الرئيسية')).toBeGreaterThan(0);
        await flush(400);
        expect(pageX('الرئيسية')).toBeCloseTo(0);
        expect(mockNavigate).not.toHaveBeenCalled();
      },
    );
  });

  // T270 (the owner, 2026-12-23): the pages turn by one screen in 0.3 s, by whatever opens them.
  it('turns from the open page to the pressed one beside it, the page between them never seen', async () => {
    fakeClock();
    const width = Dimensions.get('window').width;
    await inBothDirections(
      () => pager('/(student)/(tabs)/discovery'),
      async (_rendered, direction) => {
        await warm();
        await lay(direction);
        await flush(0);
        const toward = Math.sign(centreOf(direction, 2) - centreOf(direction, 0));
        await tap(centreOf(direction, 2));
        await flush(64);
        expect(toward * pageX('حسابي')).toBeGreaterThan(width * 0.8);
        for (let frame = 0; frame < 14; frame += 1) {
          expect(toward * (pageX('حسابي') - pageX('استكشف'))).toBeCloseTo(width);
          expect(pageOf('اشتراكاتي')['opacity']).toBe(0);
          await flush(16);
        }
        await flush(100);
        expect(pageX('حسابي')).toBeCloseTo(0);
      },
    );
  });

  it('turns to home and from it, by a press on the circle and by an opening from elsewhere', async () => {
    fakeClock();
    const width = Dimensions.get('window').width;
    let open: (route: string) => void = () => undefined;
    function Routed() {
      const [route, setRoute] = useState('/(student)/(tabs)/account');
      open = setRoute;
      return pager(route);
    }
    await inBothDirections(
      () => <Routed />,
      async (_rendered, direction) => {
        await warm();
        await lay(direction);
        await flush(0);
        const toward = Math.sign(centreOf(direction, 2) - centreOf(direction, 0));
        await fireEvent.press(screen.getByRole('tab', { name: 'الرئيسية' }));
        await flush(80);
        expect(pageOf('الرئيسية')['opacity']).toBe(1);
        expect(-toward * pageX('الرئيسية')).toBeGreaterThan(width * 0.5);
        expect(-toward * pageX('الرئيسية')).toBeLessThan(width);
        expect(toward * (pageX('حسابي') - pageX('الرئيسية'))).toBeCloseTo(width);
        await flush(320);
        expect(pageX('الرئيسية')).toBeCloseTo(0);
        expect(mockNavigate.mock.calls).toEqual([['/(student)/(tabs)']]);
        await act(() => open('/(student)/(tabs)'));
        // A notification opens «اشتراكاتي»: no press on the bar.
        await act(() => open('/(student)/(tabs)/enrollments'));
        await flush(80);
        expect(toward * pageX('اشتراكاتي')).toBeGreaterThan(width * 0.5);
        expect(toward * pageX('اشتراكاتي')).toBeLessThan(width);
        await flush(320);
        expect(pageX('اشتراكاتي')).toBeCloseTo(0);
        expect(items.map(({ label }) => glow(label))).toEqual([0, 1, 0]);
        mockNavigate.mockReset();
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
