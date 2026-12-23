// 002:T231: the new look's headers and its floating button: the title in the bar beside the back
// arrow (`nav`), the header with an avatar and a subtitle (the chat's), the step header
// («الخطوة n من N» over labelled segments, `zSt`/`apst`) and the floating action button (`fab`);
// both directions, both schemes.
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';

import { tokens } from '../tokens';
import { colour, inBothDirections, nodesOf, styleOf, unmarked } from './__tests__/harness';
import { BarHeader, Fab, IconButton, PersonHeader, StepHeader } from './index';

describe('BarHeader (nav)', () => {
  it('puts the title at headline size in the bar, after a mirrored back arrow', async () => {
    const back = jest.fn();
    await inBothDirections(
      () => (
        <BarHeader
          title="حساب الاستلام"
          back={{ kind: 'back', onPress: back }}
          trailing={
            <IconButton
              icon={{ name: 'flag' }}
              accessibilityLabel="إبلاغ"
              onPress={() => undefined}
            />
          }
        />
      ),
      async (rendered, direction) => {
        expect(styleOf(screen.getByText('حساب الاستلام'))['fontSize']).toBe(
          tokens.text.headline.size,
        );
        expect(screen.getByRole('header', { name: 'حساب الاستلام' })).toBeTruthy();
        const bar = nodesOf(rendered).find(
          (node) => styleOf(node)['minHeight'] === tokens.layout.header,
        );
        expect(styleOf(bar ?? { props: {} })['flexDirection']).toBe('row');
        // T267 (M10): a second line under a name grows the bar, so it has no height of its own.
        expect(styleOf(bar ?? { props: {} })['height']).toBeUndefined();
        const button = screen.getByRole('button', { name: direction === 'rtl' ? 'رجوع' : 'Back' });
        const mirrored = nodesOf(rendered).some((node) =>
          JSON.stringify(styleOf(node)['transform'] ?? []).includes('"scaleX":-1'),
        );
        expect(mirrored).toBe(direction === 'rtl');
        expect(screen.getByRole('button', { name: 'إبلاغ' })).toBeTruthy();
        await fireEvent.press(button);
      },
    );
    expect(back).toHaveBeenCalledTimes(2);
  });
});

describe('PersonHeader (the chat’s header)', () => {
  it('draws the avatar, the name and the muted subtitle beside the back arrow', async () => {
    for (const scheme of ['light', 'dark'] as const) {
      await inBothDirections(
        () => (
          <PersonHeader
            name="الشيخ أحمد المصري"
            subtitle="التجويد · 8 حلقات"
            avatar={{ initials: 'أ' }}
            back={{ kind: 'back', onPress: () => undefined }}
          />
        ),
        (rendered) => {
          const avatar = nodesOf(rendered).find(
            (node) =>
              styleOf(node)['width'] === tokens.media.md &&
              styleOf(node)['borderRadius'] === tokens.radius.full,
          );
          expect(styleOf(avatar ?? { props: {} })['backgroundColor']).toBe(
            colour(scheme, 'surface-strong'),
          );
          expect(screen.getByText('أ')).toBeTruthy();
          expect(styleOf(screen.getByText('الشيخ أحمد المصري'))['fontSize']).toBe(
            tokens.text.headline.size,
          );
          expect(styleOf(screen.getByText('التجويد · 8 حلقات'))).toMatchObject({
            fontSize: tokens.text.caption.size,
            color: colour(scheme, 'text-muted'),
          });
          expect(screen.getByRole('header', { name: 'الشيخ أحمد المصري' })).toBeTruthy();
        },
        scheme,
      );
    }
  });
});

describe('StepHeader (zSt)', () => {
  it('captions «الخطوة n من N» over a segment per step, the reached ones green', async () => {
    for (const scheme of ['light', 'dark'] as const) {
      await inBothDirections(
        () => <StepHeader steps={['المسارات', 'الوثائق', 'الإجازة']} current={2} />,
        (rendered, direction) => {
          const caption = screen.getByText(direction === 'rtl' ? /الخطوة/ : /Step/);
          expect(unmarked(String(caption.props['children']))).toBe(
            direction === 'rtl' ? 'الخطوة 2 من 3' : 'Step 2 of 3',
          );
          expect(styleOf(caption)['color']).toBe(colour(scheme, 'text-muted'));
          const bars = nodesOf(rendered).filter(
            (node) => styleOf(node)['height'] === tokens.size['steps-bar'],
          );
          expect(bars.map((bar) => styleOf(bar)['backgroundColor'])).toEqual([
            colour(scheme, 'active'),
            colour(scheme, 'active'),
            colour(scheme, 'surface-strong'),
          ]);
          expect(styleOf(screen.getByText('الوثائق'))['color']).toBe(
            colour(scheme, 'primary-strong'),
          );
          expect(styleOf(screen.getByText('الإجازة'))).toMatchObject({
            color: colour(scheme, 'text-muted'),
            fontSize: tokens.text.micro.size,
          });
        },
        scheme,
      );
    }
  });
});

describe('Fab (fab)', () => {
  it('floats a primary pill with a plus at the bottom end', async () => {
    const press = jest.fn();
    await inBothDirections(
      () => <Fab label="موعد" onPress={press} />,
      async (rendered) => {
        const button = screen.getByRole('button', { name: 'موعد' });
        expect(styleOf(button)).toMatchObject({
          position: 'absolute',
          end: tokens.space['4'],
          bottom: tokens.space['4'],
          height: tokens.size.button,
          borderRadius: tokens.radius.full,
          backgroundColor: colour('light', 'primary'),
          flexDirection: 'row',
        });
        expect(styleOf(screen.getByText('موعد'))['color']).toBe(colour('light', 'on-primary'));
        expect(nodesOf(rendered).some((node) => node.type === 'RNSVGSvgView')).toBe(true);
        await fireEvent.press(button);
      },
    );
    expect(press).toHaveBeenCalledTimes(2);
    await inBothDirections(
      () => <Fab label="باقة" inset onPress={() => undefined} />,
      () => {
        expect(styleOf(screen.getByRole('button', { name: 'باقة' }))['bottom']).toBe(
          tokens.layout['inset-bottom'],
        );
      },
    );
  });
});
