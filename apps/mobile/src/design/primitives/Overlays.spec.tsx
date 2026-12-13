// T032: Sheet and Dialog (R-MOBILE-4/5/6): every modal flow, in both directions.
//
// T114: a Sheet lifts what it holds over the keyboard on both platforms, since its `Modal` is a
// window the screen's own keyboard avoidance does not reach.
//
// T198 (ADR 0030 D1): a sheet has no drag handle; ✕, its «إلغاء» or Android's back closes it. A tall
// sheet keeps its title, one summary line and its button fixed while the rest scrolls, and takes 92 %
// of the screen (the booking sheet).
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';
import { Dimensions, Platform } from 'react-native';

import { tokens } from '../tokens';
import {
  colour,
  inBothDirections,
  liftedBy,
  nodesOf,
  renderIn,
  styleOf,
} from './__tests__/harness';
import { Button, Dialog, Sheet, Text } from './index';
import { TALL_SHEET } from './Overlays';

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
          tokens.text['title-2'].size,
        );
        const sheet = nodesOf(rendered).find(
          (node) => styleOf(node)['borderTopStartRadius'] === tokens.radius.xl,
        );
        expect(styleOf(sheet ?? { props: {} })['backgroundColor']).toBe(colour('light', 'bg'));
        const handle = nodesOf(rendered).find(
          (node) => styleOf(node)['width'] === tokens.size['handle-width'],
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
          (node) => styleOf(node)['borderTopStartRadius'] === tokens.radius.xl,
        );
        expect(styleOf(sheet ?? { props: {} })['height']).toBe(
          TALL_SHEET * Dimensions.get('window').height,
        );
        const scrolls = (text: string) => {
          let node = screen.getByText(text).parent;
          while (node !== null && node.type !== 'RCTScrollView') node = node.parent;
          return node !== null;
        };
        expect(scrolls('الأيام')).toBe(true);
        expect(scrolls('اختر موعدك')).toBe(false);
        expect(scrolls('مرتان أسبوعيًا')).toBe(false);
        expect(scrolls('متابعة')).toBe(false);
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
