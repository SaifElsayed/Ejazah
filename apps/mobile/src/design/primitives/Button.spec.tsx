// T032: Button, IconButton and TextLink (R-MOBILE-4/5/6): touch sizes, variants from tokens,
// accessible names and states, in both directions. T198 (ADR 0030 D1): the Claude app's sizes, 44 and
// a small 36 that keeps a 44 touch area.
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';

import { tokens } from '../tokens';
import { colour, inBothDirections, nodesOf, styleOf } from './__tests__/harness';
import { Button, IconButton, TextLink } from './index';

describe('Button', () => {
  it('is a 44-high primary button by default, pressed once per press (T198)', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => <Button label="متابعة" onPress={onPress} />,
      async () => {
        const button = screen.getByRole('button', { name: 'متابعة' });
        const style = styleOf(button);
        expect(style['minHeight']).toBe(tokens.size.button);
        expect(style['backgroundColor']).toBe(colour('light', 'primary'));
        expect(style['borderRadius']).toBe(tokens.radius.full);
        await fireEvent.press(button);
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('draws each variant from its tokens', async () => {
    const cases = [
      ['secondary', 'surface', 'border-strong'],
      ['danger', 'surface', 'border-strong'],
      ['inverse', 'on-primary-overlay', undefined],
      ['apple', 'brand-apple', undefined],
      ['google', 'surface', 'border-strong'],
    ] as const;
    for (const [variant, background, border] of cases) {
      await inBothDirections(
        () => <Button label={variant} variant={variant} onPress={() => undefined} />,
        () => {
          const style = styleOf(screen.getByRole('button', { name: variant }));
          expect(style['backgroundColor']).toBe(colour('light', background));
          if (border !== undefined) expect(style['borderColor']).toBe(colour('light', border));
        },
      );
    }
  });

  it('is 36 high at md with a 44 touch area, full width as a block, sharing the row as grow (T198)', async () => {
    await inBothDirections(
      () => (
        <>
          <Button label="md" size="md" onPress={() => undefined} />
          <Button label="block" layout="block" onPress={() => undefined} />
          <Button label="grow" layout="grow" onPress={() => undefined} />
          <Button label="half" layout="half" onPress={() => undefined} />
        </>
      ),
      () => {
        const small = screen.getByRole('button', { name: 'md' });
        expect(styleOf(small)['minHeight']).toBe(tokens.size['button-small']);
        const reach = (tokens.size.touch - tokens.size['button-small']) / 2;
        expect(small.props['hitSlop']).toEqual({ top: reach, bottom: reach });
        expect(styleOf(screen.getByRole('button', { name: 'block' }))['alignSelf']).toBe('stretch');
        expect(styleOf(screen.getByRole('button', { name: 'grow' }))['flex']).toBe(1);
        // 002:T259: at least its half, and as wide as its label needs.
        const half = styleOf(screen.getByRole('button', { name: 'half' }));
        expect(half).toMatchObject({ flexGrow: 1, minWidth: '48%', maxWidth: '100%' });
        expect(half['width']).toBeUndefined();
      },
    );
  });

  it('dims and refuses presses when disabled; keeps the label while loading', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => (
        <>
          <Button label="off" disabled onPress={onPress} />
          <Button label="busy" loading onPress={onPress} />
        </>
      ),
      async () => {
        const off = screen.getByRole('button', { name: 'off' });
        expect(styleOf(off)['opacity']).toBe(tokens.opacity.disabled);
        expect(off.props['accessibilityState']).toMatchObject({ disabled: true });
        await fireEvent.press(off);
        const busy = screen.getByRole('button', { name: 'busy' });
        expect(busy.props['accessibilityState']).toMatchObject({ busy: true });
        await fireEvent.press(busy);
        // The label stays in place, transparent, so the width does not jump.
        expect(styleOf(screen.getByText('busy'))['opacity']).toBe(0);
      },
    );
    expect(onPress).not.toHaveBeenCalled();
  });

  it('places its icon before the label, mirrored when it is directional', async () => {
    await inBothDirections(
      () => (
        <Button
          label="ابدأ"
          icon={{ name: 'arrow-left' }}
          variant="ghost"
          onPress={() => undefined}
        />
      ),
      (rendered, direction) => {
        const button = screen.getByRole('button', { name: 'ابدأ' });
        expect(styleOf(button)['flexDirection']).toBe('row');
        const mirrored = nodesOf(rendered).some((node) =>
          JSON.stringify(styleOf(node)['transform'] ?? []).includes('"scaleX":-1'),
        );
        expect(mirrored).toBe(direction === 'rtl');
      },
    );
  });
});

describe('IconButton', () => {
  it('is a labelled round button of its own size, with its unread dot at the end', async () => {
    await inBothDirections(
      () => (
        <IconButton
          icon={{ name: 'bell' }}
          variant="surface"
          dot
          accessibilityLabel="الإشعارات"
          onPress={() => undefined}
        />
      ),
      (rendered) => {
        const button = screen.getByRole('button', { name: 'الإشعارات' });
        const style = styleOf(button);
        expect(style['width']).toBe(tokens.size['round-button']);
        expect(style['height']).toBe(tokens.size['round-button']);
        expect(style['borderRadius']).toBe(tokens.radius.full);
        expect(style['backgroundColor']).toBe(colour('light', 'surface'));
        const dot = nodesOf(rendered).find((node) => styleOf(node)['width'] === tokens.size.dot);
        expect(styleOf(dot ?? { props: {} })['end']).toBe(tokens.space['2']);
      },
    );
  });

  it('refuses presses when disabled', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => (
        <IconButton icon={{ name: 'x' }} disabled accessibilityLabel="إغلاق" onPress={onPress} />
      ),
      async () => {
        await fireEvent.press(screen.getByRole('button', { name: 'إغلاق' }));
      },
    );
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('TextLink', () => {
  // 002:T241: the ended card's «اعتراض على النتيجة».
  it('writes a small one in the caption, its touch target the same', async () => {
    await inBothDirections(
      () => <TextLink size="sm" label="اعتراض على النتيجة" onPress={jest.fn()} />,
      () => {
        const link = screen.getByRole('link', { name: 'اعتراض على النتيجة' });
        expect(styleOf(link)['minHeight']).toBe(tokens.size.touch);
        expect(styleOf(screen.getByText('اعتراض على النتيجة'))['fontSize']).toBe(
          tokens.text.caption.size,
        );
      },
    );
  });

  // 002:T244: a row's «إزالة»: a button in the danger colour, and nothing pressed while disabled.
  it('acts in place as a button, in the danger colour, off when disabled', async () => {
    const onPress = jest.fn();
    const link = (disabled: boolean) => (
      <TextLink
        role="button"
        variant="danger"
        label="إزالة"
        disabled={disabled}
        onPress={onPress}
      />
    );
    await inBothDirections(
      () => link(false),
      async () => {
        expect(styleOf(screen.getByText('إزالة'))['color']).toBe(colour('light', 'danger'));
        await fireEvent.press(screen.getByRole('button', { name: 'إزالة' }));
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
    await inBothDirections(
      () => link(true),
      async () => {
        const off = screen.getByRole('button', { name: 'إزالة' });
        expect(off.props.accessibilityState).toMatchObject({ disabled: true });
        expect(styleOf(screen.getByText('إزالة'))['color']).toBe(colour('light', 'text-muted'));
        await fireEvent.press(off);
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('is a full touch target in the link colour', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => <TextLink label="نسيت كلمة المرور؟" onPress={onPress} />,
      async () => {
        const link = screen.getByRole('link', { name: 'نسيت كلمة المرور؟' });
        expect(styleOf(link)['minHeight']).toBe(tokens.size.touch);
        expect(styleOf(link)['minWidth']).toBe(tokens.size.touch);
        expect(styleOf(screen.getByText('نسيت كلمة المرور؟'))['color']).toBe(
          colour('light', 'primary-strong'),
        );
        await fireEvent.press(link);
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('draws the muted variant regular and the strong variant bold', async () => {
    await inBothDirections(
      () => (
        <>
          <TextLink label="muted" variant="muted" onPress={() => undefined} />
          <TextLink label="strong" variant="strong" onPress={() => undefined} />
        </>
      ),
      () => {
        const muted = styleOf(screen.getByText('muted'));
        expect(muted['color']).toBe(colour('light', 'text-muted'));
        expect(muted['fontWeight']).toBe(tokens.font.weight.regular);
        expect(styleOf(screen.getByText('strong'))['fontWeight']).toBe(tokens.font.weight.bold);
      },
    );
  });
});
