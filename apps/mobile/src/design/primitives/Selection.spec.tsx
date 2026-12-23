// T032: the selection primitives (R-MOBILE-4/5/6): Segmented, Chip, CheckRow, Choice, Picker and
// Select, each announcing its state, in both directions. T014: Slot and CategoryTabs.
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';

import { tokens } from '../tokens';
import { colour, inBothDirections, nodesOf, styleOf } from './__tests__/harness';
import {
  CategoryTabs,
  CheckRow,
  Chip,
  Choice,
  Picker,
  RoleCard,
  Segmented,
  Select,
  Slot,
} from './index';

describe('Segmented', () => {
  const options = [
    { value: 'ar', label: 'العربية' },
    { value: 'en', label: 'English' },
  ];

  it('marks the selected option and reports a change', async () => {
    const onChange = jest.fn();
    await inBothDirections(
      () => (
        <Segmented options={options} value="ar" onChange={onChange} accessibilityLabel="اللغة" />
      ),
      async () => {
        expect(screen.getByLabelText('اللغة')).toBeTruthy();
        const selected = screen.getByRole('radio', { name: 'العربية' });
        expect(selected.props['accessibilityState']).toMatchObject({ checked: true });
        expect(styleOf(selected)['backgroundColor']).toBe(colour('light', 'surface'));
        expect(styleOf(selected)['minHeight']).toBe(tokens.size.segment);
        // Drawn lower than a touch needs; its press reaches past it.
        const reach = selected.props['hitSlop'] as { top: number; bottom: number };
        expect(tokens.size.segment + reach.top + reach.bottom).toBeGreaterThanOrEqual(
          tokens.size.touch,
        );
        const other = screen.getByRole('radio', { name: 'English' });
        expect(other.props['accessibilityState']).toMatchObject({ checked: false });
        await fireEvent.press(other);
      },
    );
    expect(onChange).toHaveBeenCalledWith('en');
  });

  it('fills the row, or hugs its content inline', async () => {
    await inBothDirections(
      () => (
        <>
          <Segmented
            options={options}
            value="ar"
            onChange={() => undefined}
            accessibilityLabel="fill"
          />
          <Segmented
            options={options}
            value="ar"
            onChange={() => undefined}
            accessibilityLabel="inline"
            inline
          />
        </>
      ),
      () => {
        expect(styleOf(screen.getByLabelText('fill'))['alignSelf']).toBe('stretch');
        expect(styleOf(screen.getByLabelText('inline'))['alignSelf']).toBe('flex-start');
      },
    );
  });
});

describe('Chip', () => {
  it('is a small pill whose press reaches the touch size; selected in the primary colours', async () => {
    await inBothDirections(
      () => (
        <>
          <Chip label="تجويد" onPress={() => undefined} />
          <Chip label="حفظ" selected onPress={() => undefined} />
        </>
      ),
      () => {
        const plain = screen.getByRole('button', { name: 'تجويد' });
        expect(styleOf(plain)['height']).toBe(tokens.size['button-small']);
        const reach = plain.props['hitSlop'] as { top: number; bottom: number };
        expect(tokens.size['button-small'] + reach.top + reach.bottom).toBe(tokens.size.touch);
        expect(styleOf(plain)['borderRadius']).toBe(tokens.radius.full);
        const selected = screen.getByRole('button', { name: 'حفظ' });
        expect(selected.props['accessibilityState']).toMatchObject({ selected: true });
        expect(styleOf(selected)['backgroundColor']).toBe(colour('light', 'primary-subtle'));
      },
    );
  });

  it('shows the remove mark at the end when removable', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => (
        <Chip label="ورش" removable accessibilityLabel="إزالة فلتر الرواية" onPress={onPress} />
      ),
      async () => {
        const chip = screen.getByRole('button', { name: 'إزالة فلتر الرواية' });
        expect(styleOf(chip)['paddingEnd']).toBe(tokens.space['2']);
        await fireEvent.press(chip);
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });
});

describe('CheckRow', () => {
  it('is one touch target that toggles its box', async () => {
    const onChange = jest.fn();
    await inBothDirections(
      () => <CheckRow label="أوافق على الشروط" checked={false} onChange={onChange} />,
      async () => {
        const row = screen.getByRole('checkbox', { name: 'أوافق على الشروط' });
        expect(row.props['accessibilityState']).toMatchObject({ checked: false });
        expect(styleOf(row)['minHeight']).toBeGreaterThanOrEqual(tokens.size.touch);
        await fireEvent.press(row);
      },
    );
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('aligns the box to the first line when top', async () => {
    await inBothDirections(
      () => <CheckRow label="سطر طويل" checked top onChange={() => undefined} />,
      () => {
        const row = screen.getByRole('checkbox', { name: 'سطر طويل' });
        expect(styleOf(row)['alignItems']).toBe('flex-start');
        expect(row.props['accessibilityState']).toMatchObject({ checked: true });
      },
    );
  });
});

describe('Choice', () => {
  it('is a radio row of the list it stands in, the chosen one checked (T260)', async () => {
    await inBothDirections(
      () => (
        <>
          <Choice label="سبب" selected={false} onPress={() => undefined} />
          <Choice label="محدد" hint="تلميح" selected onPress={() => undefined} />
        </>
      ),
      () => {
        const plain = screen.getByRole('radio', { name: 'سبب' });
        expect(styleOf(plain)['backgroundColor']).toBe('transparent');
        expect(plain.props['accessibilityState']).toMatchObject({ checked: false });
        const chosen = screen.getByRole('radio', { name: /محدد/ });
        expect(chosen.props['accessibilityState']).toMatchObject({ checked: true });
        expect(screen.getByText('تلميح')).toBeTruthy();
      },
    );
  });
});

describe('RoleCard', () => {
  // R1 T202 (ADR 0030 D1, D2; frame «اختيار الدور»): the chosen card in the tokens' green, its words
  // in the colour on it.
  it('the chosen card is green, its words on-primary (T202, T260)', async () => {
    for (const scheme of ['light', 'dark'] as const) {
      await inBothDirections(
        () => (
          <>
            <RoleCard icon="users" title="طالب" hint="أتعلم" selected onPress={() => undefined} />
            <RoleCard
              icon="users"
              title="معلم"
              hint="أعلّم"
              selected={false}
              onPress={() => undefined}
            />
          </>
        ),
        () => {
          const chosen = screen.getByRole('radio', { name: /طالب/ });
          expect(styleOf(chosen)).toMatchObject({
            backgroundColor: colour(scheme, 'primary'),
            borderColor: colour(scheme, 'primary'),
          });
          const words = styleOf(screen.getByText('طالب'))['color'] as string;
          expect(words).toBe(colour(scheme, 'on-primary'));
          // WCAG AA for the words on the green, as painted (ADR 0030 D2).
          expect(contrast(words, styleOf(chosen)['backgroundColor'] as string)).toBeGreaterThan(
            4.5,
          );
          const other = screen.getByRole('radio', { name: /معلم/ });
          expect(styleOf(other)['backgroundColor']).toBe(colour(scheme, 'surface'));
          expect(styleOf(screen.getByText('معلم'))['color']).toBe(colour(scheme, 'text'));
        },
        scheme,
      );
    }
  });
});

/** WCAG 2.2 contrast ratio of two `#rrggbb` colours. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [red, green, blue] = [1, 3, 5].map((at) => {
      const value = parseInt(hex.slice(at, at + 2), 16) / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

describe('Picker', () => {
  const zones = [
    { value: 'Africa/Cairo', label: 'القاهرة', hint: 'GMT+3' },
    { value: 'Asia/Riyadh', label: 'الرياض', hint: 'GMT+3' },
    { value: 'Europe/London', label: 'لندن', disabled: true },
  ];

  it('lists the options, filters them by the search, and reports a choice', async () => {
    const onChange = jest.fn();
    await inBothDirections(
      () => (
        <Picker options={zones} value="Africa/Cairo" onChange={onChange} searchPlaceholder="ابحث" />
      ),
      async () => {
        expect(
          screen.getByRole('radio', { name: /القاهرة/ }).props['accessibilityState'],
        ).toMatchObject({ checked: true });
        await fireEvent.changeText(screen.getByPlaceholderText('ابحث'), 'الري');
        expect(screen.queryByRole('radio', { name: /القاهرة/ })).toBeNull();
        await fireEvent.press(screen.getByRole('radio', { name: /الرياض/ }));
      },
    );
    expect(onChange).toHaveBeenCalledWith('Asia/Riyadh');
  });

  it('never reports a disabled option', async () => {
    const onChange = jest.fn();
    await inBothDirections(
      () => <Picker options={zones} onChange={onChange} />,
      async () => {
        const london = screen.getByRole('radio', { name: /لندن/ });
        expect(london.props['accessibilityState']).toMatchObject({ disabled: true });
        await fireEvent.press(london);
      },
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  // T137: past the list's height the options scroll, so none is reached only through the search.
  it('scrolls the options below the search, and a tap with the keyboard open still chooses', async () => {
    const subjects = Array.from({ length: 8 }, (_, index) => ({
      value: `subject-${index + 1}`,
      label: `مادة ${index + 1}`,
    }));
    const onChange = jest.fn();
    await inBothDirections(
      () => <Picker options={subjects} onChange={onChange} searchPlaceholder="ابحث" />,
      async () => {
        const scroller = scrollerOf(screen.getByRole('radio', { name: /مادة 8/ }));
        expect(scroller).not.toBeNull();
        expect(styleOf(scroller ?? { props: {} })['maxHeight']).toBe(tokens.size['media-preview']);
        expect(scroller?.props['keyboardShouldPersistTaps']).toBe('handled');
        expect(scroller?.props['nestedScrollEnabled']).toBe(true);
        expect(scrollerOf(screen.getByPlaceholderText('ابحث'))).toBeNull();
        await fireEvent.press(screen.getByRole('radio', { name: /مادة 8/ }));
      },
    );
    expect(onChange).toHaveBeenCalledWith('subject-8');
  });
});

type Instance = ReturnType<typeof screen.getByText>;

/** The nearest scroll view holding `node`, or null when none does. */
function scrollerOf(node: Instance): Instance | null {
  for (let at: Instance | null = node; at !== null; at = at.parent) {
    if (at.type === 'RCTScrollView') return at;
  }
  return null;
}

describe('Select', () => {
  it('shows the value, or the placeholder in the subtle colour, and opens on press', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => (
        <>
          <Select label="المنطقة الزمنية" value="القاهرة" onPress={onPress} />
          <Select label="المادة" placeholder="اختر مادة" size="md" onPress={onPress} />
        </>
      ),
      async () => {
        const filled = screen.getByRole('button', { name: 'المنطقة الزمنية' });
        expect(styleOf(filled)['minHeight']).toBe(tokens.size['control-lg']);
        expect(screen.getByText('القاهرة')).toBeTruthy();
        const empty = screen.getByRole('button', { name: 'المادة' });
        expect(styleOf(empty)['minHeight']).toBe(tokens.size['control-md']);
        expect(styleOf(screen.getByText('اختر مادة'))['color']).toBe(
          colour('light', 'text-subtle'),
        );
        await fireEvent.press(filled);
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });
});

describe('Slot', () => {
  it('is a time in a small pill whose press reaches the touch size; a press picks it', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => <Slot label="10:00 ص" onPress={onPress} />,
      async () => {
        const slot = screen.getByRole('button', { name: '10:00 ص' });
        expect(styleOf(slot)).toMatchObject({
          height: tokens.size['button-small'],
          borderRadius: tokens.radius.full,
          borderColor: colour('light', 'border-strong'),
          backgroundColor: colour('light', 'surface'),
        });
        const reach = slot.props['hitSlop'] as { top: number; bottom: number };
        expect(tokens.size['button-small'] + reach.top + reach.bottom).toBe(tokens.size.touch);
        expect(slot.props['accessibilityState']).toMatchObject({
          selected: false,
          disabled: false,
        });
        expect(styleOf(screen.getByText('10:00 ص'))['color']).toBe(colour('light', 'text'));
        await fireEvent.press(slot);
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  // 002:T259: two to a row where they fit; a longer label widens its own, never cut.
  it('takes at least half the row when asked, and as much as its label needs', async () => {
    await inBothDirections(
      () => <Slot label="4:00 م" half onPress={() => undefined} />,
      () => {
        const style = styleOf(screen.getByRole('button', { name: '4:00 م' }));
        expect(style).toMatchObject({ minWidth: '48%', maxWidth: '100%' });
        expect(style['width']).toBeUndefined();
      },
    );
  });

  it('marks the selected time in the primary colours, bold', async () => {
    await inBothDirections(
      () => <Slot label="11:00 ص" state="selected" onPress={() => undefined} />,
      () => {
        const slot = screen.getByRole('button', { name: '11:00 ص' });
        expect(slot.props['accessibilityState']).toMatchObject({ selected: true });
        expect(styleOf(slot)).toMatchObject({
          backgroundColor: colour('light', 'primary-subtle'),
          borderColor: colour('light', 'primary'),
          borderWidth: tokens.borderWidth.selected,
        });
        const label = styleOf(screen.getByText('11:00 ص'));
        expect(label['color']).toBe(colour('light', 'primary-strong'));
        expect(label['fontWeight']).toBe(tokens.font.weight.bold);
      },
    );
  });

  // The owner's decision of 2026-11-02 (B26): a booked slot opens the teacher's editor when given a
  // press, so it can be disabled (FR-318); the student's booking sheet gives none.
  it('is green when booked; it opens only when given a press', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => (
        <>
          <Slot
            label="5:00 م"
            state="booked"
            accessibilityLabel="موعد الأحد 5:00 م، محجوز"
            onPress={onPress}
          />
          <Slot label="6:00 م" state="booked" accessibilityLabel="موعد الأحد 6:00 م، محجوز" />
        </>
      ),
      async () => {
        const slot = screen.getByLabelText('موعد الأحد 5:00 م، محجوز');
        expect(slot.props['accessibilityState']).toMatchObject({ disabled: false });
        const fixed = screen.getByLabelText('موعد الأحد 6:00 م، محجوز');
        expect(fixed.props['accessibilityState']).toMatchObject({ disabled: true });
        expect(styleOf(slot)).toMatchObject({
          backgroundColor: colour('light', 'primary-subtle'),
          borderColor: colour('light', 'primary-subtle'),
        });
        expect(styleOf(screen.getByText('5:00 م'))['color']).toBe(
          colour('light', 'primary-strong'),
        );
        await fireEvent.press(slot);
        await fireEvent.press(fixed);
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('is dashed and muted when disabled; it opens only when given a press', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => (
        <>
          <Slot label="9:00 م" state="disabled" onPress={onPress} />
          <Slot label="9:30 م" state="disabled" />
        </>
      ),
      async () => {
        const editable = screen.getByRole('button', { name: '9:00 م' });
        expect(styleOf(editable)['borderStyle']).toBe('dashed');
        expect(styleOf(screen.getByText('9:00 م'))['color']).toBe(colour('light', 'text-muted'));
        const fixed = screen.getByRole('button', { name: '9:30 م' });
        expect(fixed.props['accessibilityState']).toMatchObject({ disabled: true });
        await fireEvent.press(editable);
        await fireEvent.press(fixed);
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });
});

describe('CategoryTabs', () => {
  const tabs = [
    { value: 'all', label: 'الكل', count: 12 },
    { value: 'tajweed', label: 'تجويد', count: 3 },
    { value: 'hifz', label: 'حفظ' },
  ];

  it('scrolls sideways in one track; the selected tab is bold on the raised fill', async () => {
    const onChange = jest.fn();
    await inBothDirections(
      () => (
        <CategoryTabs tabs={tabs} value="all" onChange={onChange} accessibilityLabel="المواد" />
      ),
      async () => {
        const list = screen.getByLabelText('المواد');
        expect(list.props['accessibilityRole']).toBe('tablist');
        expect(scrollerOf(list)?.props['horizontal']).toBe(true);
        const selected = screen.getByRole('tab', { name: /الكل/ });
        expect(selected.props['accessibilityState']).toMatchObject({ selected: true });
        expect(styleOf(selected)).toMatchObject({
          height: tokens.size.segment,
          minWidth: tokens.size.touch,
          backgroundColor: colour('light', 'surface'),
        });
        const reach = selected.props['hitSlop'] as { top: number; bottom: number };
        expect(tokens.size.segment + reach.top + reach.bottom).toBeGreaterThanOrEqual(
          tokens.size.touch,
        );
        // A scroll cuts what reaches out of it, so it is itself as tall as a touch (T267).
        let box: typeof list | null = scrollerOf(list);
        while (box !== null && styleOf(box)['height'] === undefined) box = box.parent;
        expect(styleOf(box ?? { props: {} })['height']).toBe(tokens.size.touch);
        expect(styleOf(screen.getByText('الكل'))).toMatchObject({
          color: colour('light', 'text'),
          fontWeight: tokens.font.weight.bold,
        });
        const other = screen.getByRole('tab', { name: /تجويد/ });
        expect(other.props['accessibilityState']).toMatchObject({ selected: false });
        expect(styleOf(other)['backgroundColor']).toBe('transparent');
        expect(styleOf(screen.getByText('تجويد'))['color']).toBe(colour('light', 'text-muted'));
        await fireEvent.press(other);
      },
    );
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenCalledWith('tajweed');
  });

  it('shows each count small and subtle, and none when a tab has no count', async () => {
    await inBothDirections(
      () => (
        <CategoryTabs
          tabs={tabs}
          value="all"
          onChange={() => undefined}
          accessibilityLabel="المواد"
        />
      ),
      () => {
        const count = styleOf(screen.getByText('12'));
        expect(count['color']).toBe(colour('light', 'text-subtle'));
        expect(count['fontSize']).toBe(tokens.text.micro.size);
        expect(screen.getByText('3')).toBeTruthy();
        expect(screen.getByRole('tab', { name: 'حفظ' })).toBeTruthy();
      },
    );
  });
});
