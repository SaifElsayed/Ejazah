// T032: the screen chrome (R-MOBILE-4/5/6): AppHeader, NavHeader, PageIntro, Brand, ActionBar,
// TabBar and SearchRow, in both directions. T014: FilterChips. T198: the floating tab bar.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';

import { tokens } from '../tokens';
import { colour, inBothDirections, nodesOf, styleOf, unmarked } from './__tests__/harness';
import {
  ActionBar,
  AppHeader,
  Brand,
  Button,
  FilterChips,
  Icon,
  IconButton,
  NavHeader,
  PageIntro,
  SearchRow,
  TabBar,
} from './index';
import { KNOCKOUT_PATH, MARK_PATH } from './glyphs';

const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({ router: { navigate: (route: string) => mockNavigate(route) } }));

beforeEach(() => {
  mockNavigate.mockReset();
});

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

  it('shows the brand in place of a title', async () => {
    await inBothDirections(
      () => <AppHeader brand />,
      (_rendered, direction) => {
        expect(screen.getByText(direction === 'rtl' ? 'إجازة' : 'Ijazah')).toBeTruthy();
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
        expect(styleOf(button)['marginStart']).toBe(-tokens.space['3']);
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

describe('Brand', () => {
  it('draws the mark at 32, or 72 when large, with the name when visible', async () => {
    await inBothDirections(
      () => (
        <>
          <Brand />
          <Brand size="lg" nameVisible={false} />
        </>
      ),
      (rendered, direction) => {
        const marks = nodesOf(rendered).filter(
          (node) => styleOf(node)['backgroundColor'] === colour('light', 'primary'),
        );
        expect(marks.map((mark) => styleOf(mark)['width'])).toEqual([
          tokens.media.sm,
          tokens.media['2xl'],
        ]);
        expect(screen.getAllByText(direction === 'rtl' ? 'إجازة' : 'Ijazah')).toHaveLength(1);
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
        expect(styleOf(bar ?? { props: {} })).toMatchObject({
          borderTopWidth: tokens.borderWidth.hairline,
          borderTopColor: colour('light', 'border'),
        });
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

  it('draws home as the mark: grey away from home, the green knockout at home (T199)', async () => {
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
        expect(pathsOf(at)).toEqual([KNOCKOUT_PATH]);
        expect(svgOf(at)?.props['fill']).toBe(colour('light', 'primary'));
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
        expect(styleOf(pill ?? { props: {} })).toMatchObject({
          width: 100,
          top: tokens.space['1'],
          bottom: tokens.space['1'],
          borderWidth: tokens.borderWidth.hairline,
          borderColor: colour('light', 'border-strong'),
          transform: [{ translateX: 106 }],
        });
      },
    );
    await inBothDirections(
      () => <TabBar home={home} items={items} activeRoute="/(student)/(tabs)/discovery" />,
      async (rendered, direction) => {
        await lay(direction);
        expect(styleOf(pillOf(rendered)[0] ?? { props: {} })['transform']).toEqual([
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
        expect(pillOf(rendered)).toEqual([]);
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
