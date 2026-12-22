// 002:T231: the rows of the new look: the fold row (`fold`), the dropdown row and its menu
// (`drop`, the radio menu of `menu()`), the upload row (`upl`), and the −/+ stepper (`zstp`);
// both directions, both schemes.
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';

import { tokens } from '../tokens';
import { colour, inBothDirections, nodesOf, styleOf, unmarked } from './__tests__/harness';
import { DropRow, FoldRow, Stepper, UploadRow } from './index';

type Rendered = Parameters<typeof nodesOf>[0];

/** Whether a node turned half a turn (the fold's open chevron). */
const turned = (rendered: Rendered) =>
  nodesOf(rendered).some((node) =>
    JSON.stringify(styleOf(node)['transform'] ?? []).includes('"rotate":"180deg"'),
  );

describe('FoldRow (fold)', () => {
  it('is a muted row with its count and a chevron that turns when open', async () => {
    const toggle = jest.fn();
    for (const open of [false, true]) {
      await inBothDirections(
        () => <FoldRow label="مواعيد موقوف حجزها" count={1} open={open} onToggle={toggle} />,
        async (rendered) => {
          expect(styleOf(screen.getByText('مواعيد موقوف حجزها'))['color']).toBe(
            colour('light', 'text-muted'),
          );
          const row = screen.getByRole('button', { expanded: open });
          expect(styleOf(row)['minHeight']).toBe(tokens.size.row);
          expect(screen.getByText(/1|١/)).toBeTruthy();
          expect(turned(rendered)).toBe(open);
          await fireEvent.press(row);
        },
      );
    }
    expect(toggle).toHaveBeenCalledTimes(4);
  });
});

describe('DropRow (drop)', () => {
  it('shows its value with chevron-down and opens a radio menu that ticks the chosen one', async () => {
    const change = jest.fn();
    await inBothDirections(
      () => (
        <DropRow
          label="اليوم"
          value="sat"
          options={[
            { value: 'sat', label: 'السبت' },
            { value: 'sun', label: 'الأحد' },
          ]}
          onChange={change}
        />
      ),
      async (rendered) => {
        expect(styleOf(screen.getByText('السبت'))['color']).toBe(colour('light', 'text-muted'));
        const row = screen.getByRole('button', { name: 'اليوم' });
        // The menu's panel holds its items, so it is found by its role among the nodes.
        const panel = () =>
          nodesOf(rendered).filter((node) => node.props['accessibilityRole'] === 'menu');
        expect(panel()).toHaveLength(0);
        await fireEvent.press(row);
        expect(panel()).toHaveLength(1);
        const items = screen.getAllByRole('menuitem');
        expect(items.map((item) => item.props['accessibilityState']?.checked)).toEqual([
          true,
          false,
        ]);
        // One check, beside the chosen item.
        const checks = nodesOf(rendered).filter(
          (node) =>
            node.type === 'RNSVGSvgView' && node.props['stroke'] === colour('light', 'text'),
        );
        expect(checks.length).toBeGreaterThanOrEqual(1);
        await fireEvent.press(screen.getByRole('menuitem', { name: 'الأحد' }));
        expect(screen.queryAllByRole('menuitem')).toHaveLength(0);
      },
    );
    expect(change.mock.calls).toEqual([['sun'], ['sun']]);
  });
});

describe('UploadRow (upl)', () => {
  it('offers «رفع» in green before a file, the row a press to upload', async () => {
    const upload = jest.fn();
    for (const scheme of ['light', 'dark'] as const) {
      await inBothDirections(
        () => <UploadRow title="وثيقة هويتك" hint="ملف PDF" onUpload={upload} />,
        async (_rendered, direction) => {
          expect(styleOf(screen.getByText('وثيقة هويتك'))['fontWeight']).toBeDefined();
          expect(styleOf(screen.getByText('ملف PDF'))['color']).toBe(colour(scheme, 'text-muted'));
          const word = screen.getByText(direction === 'rtl' ? 'رفع' : 'Upload');
          expect(styleOf(word)['color']).toBe(colour(scheme, 'primary-strong'));
          await fireEvent.press(screen.getByRole('button', { name: /وثيقة هويتك/ }));
        },
        scheme,
      );
    }
    expect(upload).toHaveBeenCalledTimes(4);
  });

  it('shows the file’s line and a check once uploaded, or a red «حذف» when it can be removed', async () => {
    const remove = jest.fn();
    await inBothDirections(
      () => (
        <UploadRow
          title="وثيقة هويتك"
          hint="ملف PDF"
          file="هوية-أحمد.pdf · 1.2 م.ب"
          onUpload={() => undefined}
        />
      ),
      (rendered, direction) => {
        expect(screen.getByText('هوية-أحمد.pdf · 1.2 م.ب')).toBeTruthy();
        expect(screen.queryByText('ملف PDF')).toBeNull();
        expect(screen.queryByText(direction === 'rtl' ? 'رفع' : 'Upload')).toBeNull();
        const check = nodesOf(rendered).find(
          (node) =>
            node.type === 'RNSVGSvgView' &&
            node.props['stroke'] === colour('light', 'primary-strong'),
        );
        expect(check).toBeDefined();
      },
    );
    await inBothDirections(
      () => (
        <UploadRow
          title="إجازة حفص عن عاصم"
          hint="PDF"
          file="PDF · 2.4 م.ب"
          onUpload={() => undefined}
          onRemove={remove}
        />
      ),
      async (_rendered, direction) => {
        const word = screen.getByText(direction === 'rtl' ? 'حذف' : 'Delete');
        expect(styleOf(word)['color']).toBe(colour('light', 'danger'));
        await fireEvent.press(word);
      },
    );
    expect(remove).toHaveBeenCalledTimes(2);
  });
});

describe('Stepper (zstp)', () => {
  it('draws −, the number centred, + and steps inside its limits', async () => {
    const change = jest.fn();
    await inBothDirections(
      () => (
        <Stepper value={24} min={1} max={48} onChange={change} accessibilityLabel="عدد الحلقات" />
      ),
      async (_rendered, direction) => {
        const field = screen.getByLabelText('عدد الحلقات');
        expect(field.props['value']).toBe('24');
        expect(styleOf(field)['textAlign']).toBe('center');
        await fireEvent.press(
          screen.getByRole('button', { name: direction === 'rtl' ? 'أقل' : 'Fewer' }),
        );
        await fireEvent.press(
          screen.getByRole('button', { name: direction === 'rtl' ? 'أكثر' : 'More' }),
        );
        await fireEvent.changeText(field, '60');
        await fireEvent.changeText(field, '7');
      },
    );
    expect(change.mock.calls).toEqual([[23], [25], [48], [7], [23], [25], [48], [7]]);
  });

  // 002:T244: the Arabic keyboard writes its own digits.
  it('reads a number typed in Arabic digits', async () => {
    const change = jest.fn();
    await inBothDirections(
      () => <Stepper value={1} min={1} max={48} onChange={change} accessibilityLabel="n" />,
      async () => {
        await fireEvent.changeText(screen.getByLabelText('n'), '٢٤');
      },
    );
    expect(change.mock.calls).toEqual([[24], [24]]);
  });

  it('stops each button at its limit', async () => {
    const change = jest.fn();
    await inBothDirections(
      () => <Stepper value={1} min={1} max={1} onChange={change} accessibilityLabel="n" />,
      async (_rendered, direction) => {
        const less = screen.getByRole('button', { name: direction === 'rtl' ? 'أقل' : 'Fewer' });
        const more = screen.getByRole('button', { name: direction === 'rtl' ? 'أكثر' : 'More' });
        expect(less.props['accessibilityState']?.disabled).toBe(true);
        expect(more.props['accessibilityState']?.disabled).toBe(true);
        expect(unmarked(String(screen.getByLabelText('n').props['value']))).toBe('1');
      },
    );
    expect(change).not.toHaveBeenCalled();
  });
});
