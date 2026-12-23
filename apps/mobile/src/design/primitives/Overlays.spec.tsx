// T032: Sheet and Dialog (R-MOBILE-4/5/6): every modal flow, in both directions.
//
// T114: a Sheet lifts what it holds over the keyboard on both platforms, since its `Modal` is a
// window the screen's own keyboard avoidance does not reach.
//
// T198 (ADR 0030 D1): a sheet has no drag handle; ✕, its «إلغاء» or Android's back closes it. A tall
// sheet keeps its title, one summary line and its button fixed while the rest scrolls, and takes 92 %
// of the screen (the booking sheet). The small menu has a thin edge, a light shadow in light mode,
// none in dark, and no appear animation.
//
// R2 T213 (FR-207; the design note 50ب12): a sheet also closes on a pull-down, at the top of what
// it holds; the ✕, «إلغاء» and Android's back stay.
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Dimensions, Platform, StyleSheet } from 'react-native';
import { State } from 'react-native-gesture-handler';
import {
  createGestureController,
  fireGestureHandler,
  getByGestureTestId,
} from 'react-native-gesture-handler/jest-utils';
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context';
import type { TestInstance } from 'test-renderer';

import { tokens } from '../tokens';
import {
  colour,
  inBothDirections,
  liftedBy,
  nodesOf,
  renderIn,
  styleOf,
} from './__tests__/harness';
import { Button, Card, Dialog, Input, Menu, Picker, Sheet, SheetScrollView, Text } from './index';
import { TALL_SHEET } from './Overlays';
import { shadow } from './style';

// R2 T213: the system's reduced motion, as Reanimated reads it; off unless a case turns it on.
let mockReduced = false;
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  ...jest.requireActual<object>('react-native-reanimated'),
  useReducedMotion: () => mockReduced,
}));

afterEach(() => {
  mockReduced = false;
  jest.useRealTimers();
});

describe('Sheet', () => {
  it('slides up over the scrim with its title and no handle; its close closes it (T198)', async () => {
    const onClose = jest.fn();
    await inBothDirections(
      () => (
        <Sheet open title="اختر المنطقة الزمنية" onClose={onClose}>
          <Text>محتوى</Text>
        </Sheet>
      ),
      async (rendered, direction) => {
        expect(screen.getByText('محتوى')).toBeTruthy();
        expect(styleOf(screen.getByText('اختر المنطقة الزمنية'))['fontSize']).toBe(
          tokens.text['title-3'].size,
        );
        const sheet = nodesOf(rendered).find(
          (node) => styleOf(node)['borderRadius'] === tokens.radius.sheet,
        );
        expect(styleOf(sheet ?? { props: {} })['backgroundColor']).toBe(colour('light', 'bg'));
        const handle = nodesOf(rendered).find(
          (node) => styleOf(node)['height'] === tokens.size['handle-height'],
        );
        expect(handle).toBeUndefined();
        await fireEvent.press(
          screen.getByRole('button', { name: direction === 'rtl' ? 'إغلاق' : 'Close' }),
        );
      },
    );
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("closes on Android's back (T198)", async () => {
    const onClose = jest.fn();
    await inBothDirections(
      () => (
        <Sheet open title="الفلاتر" onClose={onClose}>
          <Text>محتوى</Text>
        </Sheet>
      ),
      (rendered) => {
        const modal = nodesOf(rendered).find((node) => node.type === 'Modal');
        (modal?.props['onRequestClose'] as (() => void) | undefined)?.();
      },
    );
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  // 002:T285 (SRS DEC-190): a question that only its own actions answer.
  it('with no way to close it, draws no ✕ and Android’s back does nothing (T285)', async () => {
    await inBothDirections(
      () => (
        <Sheet open title="محاولة دخول" onClose={null}>
          <Text>محتوى</Text>
        </Sheet>
      ),
      (rendered) => {
        expect(screen.getByText('محتوى')).toBeTruthy();
        expect(screen.queryAllByRole('button')).toHaveLength(0);
        // The title keeps the place it has beside ✕.
        const header = screen.getByRole('header', { name: 'محاولة دخول' }).parent;
        expect(StyleSheet.flatten(header?.props['style'] as object)).toMatchObject({
          minHeight: tokens.size['round-button'],
        });
        const modal = nodesOf(rendered).find((node) => node.type === 'Modal');
        (modal?.props['onRequestClose'] as () => void)();
        expect(screen.getByText('محتوى')).toBeTruthy();
      },
    );
  });

  it('is tall when fixed: the title, the summary and the action stay, the rest scrolls (T198)', async () => {
    await inBothDirections(
      () => (
        <Sheet
          open
          title="اختر موعدك"
          onClose={() => undefined}
          fixed={{
            summary: 'مرتان أسبوعيًا',
            action: <Button label="متابعة" onPress={() => undefined} />,
          }}
        >
          <Text>الأيام</Text>
        </Sheet>
      ),
      (rendered) => {
        const sheet = nodesOf(rendered).find(
          (node) => styleOf(node)['borderRadius'] === tokens.radius.sheet,
        );
        expect(styleOf(sheet ?? { props: {} })['height']).toBe(
          TALL_SHEET * Dimensions.get('window').height,
        );
        const scrolls = (text: string) => {
          let node = screen.getByText(text).parent;
          while (node !== null && node.type !== 'RCTScrollView') node = node.parent;
          return node !== null;
        };
        // 002:T283: it scrolls to the sheet's own edges, so a chosen day's shadow is not cut at its side.
        const body = nodesOf(rendered).find((node) => node.type === 'RCTScrollView');
        expect(styleOf(body ?? { props: {} })['marginHorizontal']).toBe(-tokens.layout.gutter);
        expect(scrolls('الأيام')).toBe(true);
        expect(scrolls('اختر موعدك')).toBe(false);
        expect(scrolls('مرتان أسبوعيًا')).toBe(false);
        expect(scrolls('متابعة')).toBe(false);
      },
    );
  });

  // 002:T267 (PR #185 r1 M4, M8).
  it('scrolls whatever it holds, its title and ✕ kept, and never reaches the phone’s top bar', async () => {
    const TOP = 24;
    const insets = Object.fromEntries([
      ...['left', 'right', 'bottom'].map((side) => [side, 0]),
      ['top', TOP],
    ]) as unknown as EdgeInsets;
    await inBothDirections(
      () => (
        <SafeAreaInsetsContext.Provider value={insets}>
          <Sheet open title="العنوان" onClose={() => undefined}>
            <Text>طويل</Text>
          </Sheet>
        </SafeAreaInsetsContext.Provider>
      ),
      (rendered) => {
        const above = (text: string, found: (node: TestInstance) => boolean) => {
          let node = screen.getByText(text).parent;
          while (node !== null && !found(node)) node = node.parent;
          return node;
        };
        const isScroll = (node: TestInstance) => node.type === 'RCTScrollView';
        expect(styleOf(above('طويل', isScroll) ?? { props: {} })['flexShrink']).toBe(1);
        expect(above('العنوان', isScroll)).toBeNull();
        const sheet = nodesOf(rendered).find(
          (node) => styleOf(node)['borderRadius'] === tokens.radius.sheet,
        );
        expect(styleOf(sheet ?? { props: {} })).toMatchObject({
          flexShrink: 1,
          maxHeight: TALL_SHEET * Dimensions.get('window').height,
        });
        const held = above('طويل', (node) => styleOf(node)['marginTop'] !== undefined);
        expect(styleOf(held ?? { props: {} })).toMatchObject({
          flexShrink: 1,
          marginTop: TOP + tokens.space['1'],
        });
      },
    );
  });

  it('keeps its words’ size when opened from inside a card', async () => {
    await inBothDirections(
      () => (
        <Card>
          <Text>في البطاقة</Text>
          <Sheet open title="العنوان" onClose={() => undefined}>
            <Text>في النافذة</Text>
          </Sheet>
        </Card>
      ),
      () => {
        expect(styleOf(screen.getByText('في النافذة'))['fontSize']).toBe(tokens.text.body.size);
        expect(styleOf(screen.getByText('في البطاقة'))['fontSize']).not.toBe(tokens.text.body.size);
      },
    );
  });

  for (const os of ['ios', 'android'] as const) {
    it(`keeps its confirm button above the keyboard on ${os} (T114)`, async () => {
      jest.replaceProperty(Platform, 'OS', os);
      await renderIn(
        'rtl',
        <Sheet open title="حذف الحساب" onClose={() => undefined}>
          <Text>تأكيد</Text>
        </Sheet>,
      );
      expect(await liftedBy(screen.getByText('تأكيد'), 300)).toBe(300);
      jest.restoreAllMocks();
    });
  }

  it('renders nothing while closed', async () => {
    await inBothDirections(
      () => (
        <Sheet open={false} onClose={() => undefined}>
          <Text>مخفي</Text>
        </Sheet>
      ),
      () => {
        expect(screen.queryByText('مخفي')).toBeNull();
      },
    );
  });
});

describe('Dialog', () => {
  it('centres its title, its body and its actions at the end; it cannot be swiped away', async () => {
    const confirm = jest.fn();
    await inBothDirections(
      () => (
        <Dialog
          open
          title="أضف توقيعك أولًا"
          actions={[
            { label: 'لاحقًا', variant: 'secondary', onPress: () => undefined },
            { label: 'رفع التوقيع', onPress: confirm },
          ]}
        >
          <Text>نص</Text>
        </Dialog>
      ),
      async (rendered) => {
        const card = nodesOf(rendered).find(
          (node) => styleOf(node)['maxWidth'] === tokens.layout.dialog,
        );
        expect(styleOf(card ?? { props: {} })).toMatchObject({
          borderRadius: tokens.radius.xl,
          backgroundColor: colour('light', 'bg'),
        });
        const actions = nodesOf(rendered).find(
          (node) => styleOf(node)['justifyContent'] === 'flex-end',
        );
        expect(actions).toBeDefined();
        expect(card?.props['accessibilityViewIsModal']).toBe(true);
        expect(screen.getByRole('header', { name: 'أضف توقيعك أولًا' })).toBeTruthy();
        await fireEvent.press(screen.getByRole('button', { name: 'رفع التوقيع' }));
      },
    );
    expect(confirm).toHaveBeenCalledTimes(2);
  });
});

describe('Menu, an icon before the label (002:T242)', () => {
  it('draws the icon and the words, named by the words; an item without one has none', async () => {
    await inBothDirections(
      () => (
        <Menu
          open
          onClose={() => undefined}
          anchor={{ top: 0, end: 0 }}
          items={[
            { label: 'الكاميرا', leadingIcon: 'camera', onPress: () => undefined },
            { label: 'حظر', onPress: () => undefined },
          ]}
        />
      ),
      async () => {
        const [camera, block] = screen.getAllByRole('menuitem');
        if (camera === undefined || block === undefined) throw new Error('no items');
        expect(camera.props['accessibilityLabel']).toBe('الكاميرا');
        expect(screen.getByText('الكاميرا')).toBeTruthy();
        expect(styleOf(camera)).toMatchObject({ flexDirection: 'row', alignItems: 'center' });
        expect(JSON.stringify(drawnIn(camera))).toContain('RNSVG');
        expect(JSON.stringify(drawnIn(block))).not.toContain('RNSVG');
      },
    );
  });
});

/** The types of every host node inside `node`. */
function drawnIn(node: TestInstance): string[] {
  return node.children.flatMap((child) =>
    typeof child === 'string' ? [] : [String(child.type), ...drawnIn(child)],
  );
}

describe('Menu', () => {
  const ANCHOR = { top: 120, end: 20 } as const;
  const items = (onPick: () => void) => [
    { label: 'حفص عن عاصم', onPress: onPick },
    { label: 'ورش عن نافع', onPress: () => undefined },
  ];
  // The panel holds the items, so it is not one accessible element itself; it is found by its role.
  const panelOf = (rendered: Parameters<typeof nodesOf>[0]) =>
    nodesOf(rendered).find((node) => node.props['accessibilityRole'] === 'menu') ?? { props: {} };
  const menu = (
    open = true,
    onClose: () => void = () => undefined,
    onPick: () => void = () => undefined,
  ) => <Menu open={open} onClose={onClose} anchor={ANCHOR} items={items(onPick)} />;

  it('has a thin edge in border-menu and the light shadow in light mode (T198)', async () => {
    await inBothDirections(
      () => menu(),
      (rendered) => {
        const panel = styleOf(panelOf(rendered));
        expect(panel).toMatchObject({
          borderWidth: tokens.borderWidth.menu,
          borderColor: colour('light', 'border-menu'),
          backgroundColor: colour('light', 'surface-raised'),
        });
        expect(panel['boxShadow']).toEqual(shadow('menu', tokens.color.light));
      },
    );
  });

  it('keeps its edge and draws no shadow in dark mode (T198)', async () => {
    await inBothDirections(
      () => menu(),
      (rendered) => {
        const panel = styleOf(panelOf(rendered));
        expect(panel).toMatchObject({
          borderWidth: tokens.borderWidth.menu,
          borderColor: colour('dark', 'border-menu'),
        });
        expect(panel['boxShadow']).toBeUndefined();
      },
      'dark',
    );
  });

  // The board's `.popover button` (st100): the choices' words start on one line, not each centred.
  it('starts the words of its choices on one line, checked or not', async () => {
    await inBothDirections(
      () => (
        <Menu
          open
          onClose={() => undefined}
          anchor={{ top: 100, end: 20 }}
          items={[
            { label: 'الكل', onPress: () => undefined, checked: true },
            { label: 'حفص عن عاصم', onPress: () => undefined, checked: false },
          ]}
        />
      ),
      () => {
        for (const row of screen.getAllByRole('menuitem')) {
          expect(styleOf(row)).toMatchObject({ flexDirection: 'row' });
          expect(styleOf(row)['justifyContent']).toBeUndefined();
        }
      },
    );
  });

  // L10-4 (deep review 3): the filter's riwaya menu ran off the screen's foot, Hafs with it.
  describe('with little room under its row', () => {
    const window = Dimensions.get('window');
    const BARS = { top: 24, bottom: 48 };
    const LINE = tokens.size.touch;
    const EDGES = 2 * tokens.space['2'] + 2 * tokens.borderWidth.menu;
    const FLOOR = window.height - BARS.bottom - tokens.space['1'];
    const lines = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        label: `سطر ${String(index)}`,
        onPress: () => undefined,
      }));
    const at = (count: number, top: number, over?: number, insets = BARS as EdgeInsets) => (
      <SafeAreaInsetsContext.Provider value={insets}>
        <Menu
          open
          onClose={() => undefined}
          anchor={{ top, end: 20, ...(over === undefined ? {} : { over }) }}
          items={lines(count)}
        />
      </SafeAreaInsetsContext.Provider>
    );
    const scrollsIn = (rendered: Parameters<typeof nodesOf>[0]) =>
      nodesOf(rendered).find((node) => node.type === 'RCTScrollView')?.props['scrollEnabled'];

    it('fits under it: there, with nothing to scroll', async () => {
      const top = FLOOR - (3 * LINE + EDGES);
      await inBothDirections(
        () => at(3, top, top - LINE),
        (rendered) => {
          expect(styleOf(panelOf(rendered))).toMatchObject({ top, end: 20 });
          expect(scrollsIn(rendered)).toBe(false);
        },
      );
    });

    it('one more line than fits: up from the row’s own top, all of it in sight', async () => {
      const top = FLOOR - (3 * LINE + EDGES);
      await inBothDirections(
        () => at(4, top, top - LINE),
        (rendered) => {
          expect(styleOf(panelOf(rendered))['top']).toBe(top - LINE - (4 * LINE + EDGES));
          expect(scrollsIn(rendered)).toBe(false);
        },
      );
    });

    it('taller than either side: the side with more room, to the phone’s bar, and it scrolls', async () => {
      const top = FLOOR - LINE;
      const over = top - LINE;
      await inBothDirections(
        () => at(40, top, over),
        (rendered) => {
          const first = BARS.top + tokens.space['1'];
          expect(styleOf(panelOf(rendered))).toMatchObject({ top: first, maxHeight: over - first });
          expect(scrollsIn(rendered)).toBe(true);
        },
      );
      await inBothDirections(
        () => at(40, 200, 200 - LINE),
        (rendered) => {
          expect(styleOf(panelOf(rendered))).toMatchObject({ top: 200, maxHeight: FLOOR - 200 });
          expect(scrollsIn(rendered)).toBe(true);
        },
      );
    });

    it('larger text: what it holds is measured, and turns it up', async () => {
      const top = FLOOR - (3 * LINE + EDGES);
      const rendered = await renderIn('rtl', at(3, top, top - LINE));
      expect(styleOf(panelOf(rendered))['top']).toBe(top);
      const content = 3 * LINE + 2 * tokens.space['2'] + 30;
      await fireEvent(screen.getAllByRole('menuitem')[0]!, 'contentSizeChange', 200, content);
      expect(styleOf(panelOf(rendered))['top']).toBe(
        top - LINE - content - 2 * tokens.borderWidth.menu,
      );
      await rendered.unmount();
    });
  });

  it('appears at once, with no animation (T198)', async () => {
    await inBothDirections(
      () => menu(),
      (rendered) => {
        const modal = nodesOf(rendered).find((node) => node.type === 'Modal');
        expect(modal?.props['animationType']).toBe('none');
        const panel = styleOf(panelOf(rendered));
        expect(panel['opacity']).toBeUndefined();
        expect(panel['transform']).toBeUndefined();
      },
    );
  });

  it('opens at its anchor, calls the item pressed and closes; a touch outside or back closes it', async () => {
    const pick = jest.fn();
    const onClose = jest.fn();
    await inBothDirections(
      () => menu(true, onClose, pick),
      async (rendered, direction) => {
        expect(styleOf(panelOf(rendered))).toMatchObject(ANCHOR);
        expect(screen.getByRole('menuitem', { name: 'ورش عن نافع' })).toBeTruthy();
        await fireEvent.press(screen.getByRole('menuitem', { name: 'حفص عن عاصم' }));
        await fireEvent.press(
          screen.getByRole('button', { name: direction === 'rtl' ? 'إغلاق' : 'Close' }),
        );
        const modal = nodesOf(rendered).find((node) => node.type === 'Modal');
        (modal?.props['onRequestClose'] as (() => void) | undefined)?.();
      },
    );
    expect(pick).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledTimes(6);
  });

  it('draws a disabled item muted and says so; a press on it neither acts nor closes (R2 T213)', async () => {
    const pick = jest.fn();
    const onClose = jest.fn();
    await inBothDirections(
      () => (
        <Menu
          open
          onClose={onClose}
          anchor={ANCHOR}
          items={[
            ...items(() => undefined),
            { label: 'قالون عن نافع', onPress: pick, disabled: true },
          ]}
        />
      ),
      async () => {
        const off = screen.getByRole('menuitem', { name: 'قالون عن نافع' });
        expect(off.props['accessibilityState']).toMatchObject({ disabled: true });
        expect(styleOf(off)['opacity']).toBe(tokens.opacity.disabled);
        expect(
          styleOf(screen.getByRole('menuitem', { name: 'ورش عن نافع' }))['opacity'],
        ).toBeUndefined();
        await fireEvent.press(off);
      },
    );
    expect(pick).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('renders nothing while closed', async () => {
    await inBothDirections(
      () => menu(false),
      (rendered) => {
        expect(nodesOf(rendered).some((node) => node.props['accessibilityRole'] === 'menu')).toBe(
          false,
        );
        expect(screen.queryByText('حفص عن عاصم')).toBeNull();
      },
    );
  });
});

describe('Sheet pull-down (R2 T213)', () => {
  // FR-207: the pull is the sheet's when what it holds has no scroll or is at its top, and starts
  // downward; the sheet follows the finger down (never up past its place) and the scrim fades with
  // it (1 − the pull ÷ the sheet's height). On release past a quarter of the height, or after a
  // flick faster than 0.6 px/ms over more than 40 px, it slides down in about 0.22 s and closes as
  // its ✕ does; otherwise it springs back in about 0.3 s. The pull counts from where the gesture
  // takes the sheet (here, 10 down). An 800-tall sheet: a quarter is 200.
  const PULL = 'sheet-pull';
  const HEIGHT = 800;

  /** A host node's style as drawn now, its animated part (Reanimated's test value) included. */
  const live = (node: { readonly props: Record<string, unknown> } | null) => {
    const animated = node?.props['jestAnimatedStyle'] as { value?: object } | undefined;
    return { ...styleOf(node ?? { props: {} }), ...animated?.value };
  };
  const flush = async (ms: number) => {
    await act(async () => {
      jest.advanceTimersByTime(ms);
      await Promise.resolve();
    });
  };
  /** The sheet holding `text`, the view the pull moves, and the scrim's. */
  const partsOf = (text: string) => {
    let sheet = screen.getByText(text).parent;
    while (sheet !== null && styleOf(sheet)['borderRadius'] !== tokens.radius.sheet) {
      sheet = sheet.parent;
    }
    const moved = sheet?.parent ?? null;
    const frame =
      moved?.children.find(
        (child) => typeof child !== 'string' && child.props['onLayout'] !== undefined,
      ) ?? null;
    return { moved, frame: typeof frame === 'string' ? null : frame };
  };
  /** The view that fades the scrim: the animated one whose child is the scrim's colour. */
  const scrimOf = (rendered: Parameters<typeof nodesOf>[0]) =>
    nodesOf(rendered).find(
      (node) =>
        node.props['jestAnimatedStyle'] !== undefined &&
        (node.children ?? []).some(
          (child) =>
            typeof child !== 'string' &&
            styleOf(child)['backgroundColor'] === colour('light', 'scrim'),
        ),
    );
  const sheetY = (text: string) => {
    const [move] = (live(partsOf(text).moved)['transform'] ?? [{ translateY: 0 }]) as [
      { readonly translateY: number },
    ];
    return move.translateY;
  };
  const opened = async (text: string) => {
    const { frame } = partsOf(text);
    if (frame !== null) {
      await fireEvent(frame, 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 360, height: HEIGHT } },
      });
    }
    await flush(400);
  };
  /** A whole pull: taken at 10 down, let go `down` px further at `speed` px/s. */
  const pull = async (down: number, speed = 0) => {
    await act(() => {
      fireGestureHandler(getByGestureTestId(PULL), [
        { state: State.BEGAN, translationY: 0, velocityY: 0 },
        { state: State.ACTIVE, translationY: 0, velocityY: 0 },
        { translationY: 10, velocityY: 0 },
        { translationY: 10 + down, velocityY: speed },
      ]);
    });
  };
  const sheet = (onClose: () => void) => () => (
    <Sheet open title="الفلاتر" onClose={onClose}>
      <Text>محتوى</Text>
    </Sheet>
  );

  it('slides down and closes, as its ✕ does, when pulled past a quarter of its height', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    const onClose = jest.fn();
    await inBothDirections(sheet(onClose), async () => {
      await opened('محتوى');
      await pull(250);
      await flush(16);
      expect(onClose).not.toHaveBeenCalled();
      expect(sheetY('محتوى')).toBeGreaterThan(250);
      await flush(240);
      expect(onClose).toHaveBeenCalledTimes(1);
      onClose.mockReset();
    });
  });

  // 002:T285: a question that waits for its own actions stays where it is.
  it('does not move a sheet that nothing outside it closes (T285)', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    await inBothDirections(
      () => (
        <Sheet open title="محاولة دخول" onClose={null}>
          <Text>محتوى</Text>
        </Sheet>
      ),
      async () => {
        await opened('محتوى');
        expect(getByGestureTestId(PULL).config.enabled).toBe(false);
      },
    );
  });

  it('springs back under a quarter of its height, the scrim with it', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    const onClose = jest.fn();
    await inBothDirections(sheet(onClose), async (rendered) => {
      await opened('محتوى');
      await pull(150);
      await flush(16);
      expect(sheetY('محتوى')).toBeGreaterThan(0);
      await flush(320);
      expect(sheetY('محتوى')).toBeCloseTo(0);
      expect(live(scrimOf(rendered) ?? null)['opacity']).toBeCloseTo(1);
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on a flick faster than 0.6 px/ms over more than 40 px, and not over less', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    const onClose = jest.fn();
    await inBothDirections(sheet(onClose), async () => {
      await opened('محتوى');
      await pull(30, 700);
      await flush(400);
      expect(onClose).not.toHaveBeenCalled();
      await pull(50, 700);
      await flush(400);
      expect(onClose).toHaveBeenCalledTimes(1);
      onClose.mockReset();
    });
  });

  it('follows the finger down, never up past its place, the scrim fading with the pull', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    await inBothDirections(
      sheet(() => undefined),
      async (rendered) => {
        await opened('محتوى');
        const drag = createGestureController(PULL);
        await act(() => drag.begin({ translationY: 0 }));
        await act(() => drag.activate({ translationY: 0 }));
        await act(() => drag.update({ translationY: 10 }));
        await act(() => drag.update({ translationY: 210 }));
        await flush(16);
        expect(sheetY('محتوى')).toBeCloseTo(200);
        expect(live(scrimOf(rendered) ?? null)['opacity']).toBeCloseTo(1 - 200 / HEIGHT);
        await act(() => drag.update({ translationY: -50 }));
        await flush(16);
        expect(sheetY('محتوى')).toBeCloseTo(0);
        expect(live(scrimOf(rendered) ?? null)['opacity']).toBeCloseTo(1);
        await act(() => drag.end({ translationY: -50 }));
        await flush(400);
      },
    );
  });

  // FR-207 (PR #173 r1 Major 2 and r2 Major 1; the owner's «موافق» and «أ الستة» of 2026-12-13):
  // what a sheet holds scrolls in a `SheetScrollView`, a fixed sheet's own scroll too. The list a
  // touch starts on decides; a touch that starts on no list leaves the pull to the sheet.
  /** The scroll view holding `text`. */
  const scrollOf = (text: string) => {
    let scroll = screen.getByText(text).parent;
    while (scroll !== null && scroll.type !== 'RCTScrollView') scroll = scroll.parent;
    if (scroll === null) throw new Error(`no scroll view holds ${text}`);
    return scroll;
  };
  const scrollTo = async (text: string, y: number) => {
    await fireEvent.scroll(scrollOf(text), {
      nativeEvent: {
        contentOffset: { x: 0, y },
        contentSize: { width: 360, height: 2000 },
        layoutMeasurement: { width: 360, height: 600 },
      },
    });
  };
  /** A touch that starts on `text`, outside every list: the sheet sees it on its way in. */
  const touchOutside = async (text: string) => {
    await fireEvent(screen.getByText(text), 'touchStartCapture');
  };
  /** A touch that starts on `text`: the sheet sees it going in, then each scroll round it, coming out. */
  const touchOn = async (text: string) => {
    await touchOutside(text);
    let scrolls = 0;
    for (let node = screen.getByText(text).parent; node !== null; node = node.parent) {
      if (node.type !== 'RCTScrollView') continue;
      scrolls += 1;
      await fireEvent(node, 'touchStart');
    }
    return scrolls;
  };
  const shapes = [
    [
      'fixed',
      (onClose: () => void) => () => (
        <Sheet
          open
          title="اختر موعدك"
          onClose={onClose}
          fixed={{ action: <Button label="متابعة" onPress={() => undefined} /> }}
        >
          <Text>الأيام</Text>
        </Sheet>
      ),
    ],
    [
      'not fixed',
      (onClose: () => void) => () => (
        <Sheet open title="اختر موعدك" onClose={onClose}>
          <SheetScrollView>
            <Text>الأيام</Text>
          </SheetScrollView>
        </Sheet>
      ),
    ],
  ] as const;

  for (const [shape, sheetOf] of shapes) {
    it(`leaves a pull that starts on its scrolled list to the list (${shape})`, async () => {
      jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
      const onClose = jest.fn();
      await inBothDirections(sheetOf(onClose), async () => {
        await opened('الأيام');
        await scrollTo('الأيام', 120);
        await fireEvent(scrollOf('الأيام'), 'touchStart');
        await pull(400);
        await flush(400);
        expect(sheetY('الأيام')).toBeCloseTo(0);
      });
      expect(onClose).not.toHaveBeenCalled();
    });

    it(`closes on a pull that starts outside its list while that is scrolled down (${shape})`, async () => {
      jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
      const onClose = jest.fn();
      await inBothDirections(sheetOf(onClose), async () => {
        await opened('الأيام');
        // Scrolled before any touch, as a list placed on its chosen row opens.
        await scrollTo('الأيام', 120);
        await touchOutside('اختر موعدك');
        await pull(400);
        await flush(400);
        expect(onClose).toHaveBeenCalledTimes(1);
        // Scrolled by a touch on it, then a new touch on the title.
        await fireEvent(scrollOf('الأيام'), 'touchStart');
        await touchOutside('اختر موعدك');
        await pull(400);
        await flush(400);
        expect(onClose).toHaveBeenCalledTimes(2);
        onClose.mockReset();
      });
    });
  }

  it('lets the scroll view the touch starts on decide, of several side by side', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    const onClose = jest.fn();
    await inBothDirections(
      () => (
        <Sheet open title="تاريخ الميلاد" onClose={onClose}>
          <SheetScrollView>
            <Text>اليوم</Text>
          </SheetScrollView>
          <SheetScrollView>
            <Text>السنة</Text>
          </SheetScrollView>
        </Sheet>
      ),
      async () => {
        await opened('اليوم');
        await scrollTo('السنة', 600);
        await fireEvent(scrollOf('السنة'), 'touchStart');
        await pull(400);
        await flush(400);
        expect(sheetY('اليوم')).toBeCloseTo(0);
        expect(onClose).not.toHaveBeenCalled();
        // The day's list is at its top: a pull that starts on it is the sheet's.
        await touchOn('اليوم');
        await pull(400);
        await flush(400);
        expect(onClose).toHaveBeenCalledTimes(1);
        onClose.mockReset();
      },
    );
  });

  it('lets no other list decide: a scroll of one the touch did not start on is not read', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    const onClose = jest.fn();
    await inBothDirections(
      () => (
        <Sheet open title="تاريخ الميلاد" onClose={onClose}>
          <SheetScrollView>
            <Text>اليوم</Text>
          </SheetScrollView>
          <SheetScrollView>
            <Text>السنة</Text>
          </SheetScrollView>
        </Sheet>
      ),
      async () => {
        await opened('اليوم');
        // The touch starts on the day's list, at its top; the year's list scrolls on its own.
        await fireEvent(scrollOf('اليوم'), 'touchStart');
        await scrollTo('السنة', 600);
        await pull(400);
        await flush(400);
        expect(onClose).toHaveBeenCalledTimes(1);
        onClose.mockReset();
      },
    );
  });

  // 002:T269 (PR #185 r2 M1): a list inside a sheet stands inside the sheet's own scroll, which hears
  // the same touch after it. A pull that brings a list back up closed the sheet and lost the choices.
  const lists = [
    [
      'a Picker',
      <Picker key="picker" options={[{ value: '8', label: '8:00' }]} onChange={() => undefined} />,
    ],
    [
      'a list of its own',
      <SheetScrollView key="list">
        <Text>8:00</Text>
      </SheetScrollView>,
    ],
  ] as const;
  for (const [name, list] of lists) {
    it(`leaves a pull on ${name} scrolled down to it, inside the sheet's own scroll`, async () => {
      jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
      const onClose = jest.fn();
      await inBothDirections(
        () => (
          <Sheet open title="أضف موعدًا" onClose={onClose}>
            <Text>يبدأ</Text>
            {list}
          </Sheet>
        ),
        async () => {
          await opened('8:00');
          // A phone sends a scroll to its own view alone; the library would pass it to the outer one.
          expect(scrollOf('8:00').props['onScroll']).toBeInstanceOf(Function);
          await scrollTo('8:00', 1200);
          expect(await touchOn('8:00')).toBe(2);
          await pull(60, 700);
          await flush(400);
          expect(onClose).not.toHaveBeenCalled();
          // The sheet's own scroll down and the list at its top: the pull is still what it holds's.
          await scrollTo('8:00', 0);
          await scrollTo('يبدأ', 200);
          await touchOn('8:00');
          await pull(400);
          await flush(400);
          expect(onClose).not.toHaveBeenCalled();
          // Both at their top: the sheet's.
          await scrollTo('يبدأ', 0);
          await touchOn('8:00');
          await pull(400);
          await flush(400);
          expect(onClose).toHaveBeenCalledTimes(1);
          onClose.mockReset();
        },
      );
    });
  }

  // Q3 (ب), the owner's word of 2026-12-13: a pull that starts on a text field is the field's (a
  // reason typed over several lines scrolls or selects); a pull elsewhere still closes the sheet.
  it('leaves a pull that starts on a text field to the field, and closes on one that starts elsewhere', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    const onClose = jest.fn();
    await inBothDirections(
      () => (
        <Sheet open title="سبب الإيقاف" onClose={onClose}>
          <Text>محتوى</Text>
          <Input value="" onChangeText={() => undefined} accessibilityLabel="السبب" multiline />
        </Sheet>
      ),
      async () => {
        await opened('محتوى');
        await fireEvent(screen.getByLabelText('السبب'), 'touchStart');
        await pull(250);
        await flush(400);
        expect(sheetY('محتوى')).toBeCloseTo(0);
        expect(onClose).not.toHaveBeenCalled();
        await pull(250);
        await flush(400);
        expect(onClose).toHaveBeenCalledTimes(1);
        onClose.mockReset();
      },
    );
  });

  it('leaves a field outside any sheet as it was: no touch of its own to report', async () => {
    await inBothDirections(
      () => <Input value="" onChangeText={() => undefined} accessibilityLabel="السبب" />,
      () => {
        expect(screen.getByLabelText('السبب').props['onTouchStart']).toBeUndefined();
      },
    );
  });

  it('closes or returns with no slide under reduced motion', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    mockReduced = true;
    const onClose = jest.fn();
    await inBothDirections(sheet(onClose), async () => {
      await opened('محتوى');
      await pull(150);
      await flush(16);
      expect(sheetY('محتوى')).toBeCloseTo(0);
      await pull(250);
      await flush(0);
      expect(onClose).toHaveBeenCalledTimes(1);
      onClose.mockReset();
    });
  });
});
