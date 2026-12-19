// 002:T231: the result screen of the new look (`zR`, docs/design/redesign/app.js:144-146): the
// round tile toned by meaning, the title and the lede, the middle, then the sticky footer of
// block buttons; in both directions and both schemes.
import { describe, expect, it } from '@jest/globals';
import { screen } from '@testing-library/react-native';

import { tokens } from '../tokens';
import { colour, inBothDirections, nodesOf, styleOf } from './__tests__/harness';
import { Button, ResultScreen, StateHero, StickyFooter, Text } from './index';

/** The round tile of the hero: the node at the media's xl side drawn as a circle. */
function tileOf(rendered: Parameters<typeof nodesOf>[0]) {
  return nodesOf(rendered).find(
    (node) =>
      styleOf(node)['width'] === tokens.media.xl &&
      styleOf(node)['borderRadius'] === tokens.radius.full,
  );
}

describe('StateHero (zH)', () => {
  it('draws a round xl tile by tone, the title at title-2 and the muted lede, centred', async () => {
    for (const scheme of ['light', 'dark'] as const) {
      await inBothDirections(
        () => (
          <StateHero icon="circle-check" tone="primary" title="تم الحجز" lede="حلقاتك كل سبت" />
        ),
        (rendered) => {
          expect(styleOf(tileOf(rendered) ?? { props: {} })['backgroundColor']).toBe(
            colour(scheme, 'primary-subtle'),
          );
          expect(styleOf(screen.getByText('تم الحجز'))['fontSize']).toBe(
            tokens.text['title-2'].size,
          );
          expect(screen.getByRole('header', { name: 'تم الحجز' })).toBeTruthy();
          expect(styleOf(screen.getByText('حلقاتك كل سبت'))).toMatchObject({
            color: colour(scheme, 'text-muted'),
            textAlign: 'center',
          });
        },
        scheme,
      );
    }
  });

  it('tones the tile for a wait, a failure and a plain start', async () => {
    const cases = [
      ['warning', 'warning-subtle', 'warning-border'],
      ['danger', 'danger-subtle', undefined],
      ['neutral', 'surface-strong', undefined],
    ] as const;
    for (const [tone, background, edge] of cases) {
      await inBothDirections(
        () => <StateHero icon="clock" tone={tone} title="t" />,
        (rendered) => {
          const tile = styleOf(tileOf(rendered) ?? { props: {} });
          expect(tile['backgroundColor']).toBe(colour('light', background));
          expect(tile['borderColor']).toBe(edge === undefined ? undefined : colour('light', edge));
        },
      );
    }
  });
});

describe('StickyFooter (zF)', () => {
  it('stacks its block buttons above the home indicator, with no rule above them', async () => {
    await inBothDirections(
      () => (
        <StickyFooter>
          <Button label="اشتراكاتي" layout="block" onPress={() => undefined} />
          <Button label="الرئيسية" variant="ghost" layout="block" onPress={() => undefined} />
        </StickyFooter>
      ),
      (rendered) => {
        const bar = nodesOf(rendered).find(
          (node) => styleOf(node)['paddingBottom'] === tokens.layout['inset-bottom'],
        );
        const style = styleOf(bar ?? { props: {} });
        expect(style).toMatchObject({
          flexDirection: 'column',
          gap: tokens.space['2'],
          paddingHorizontal: tokens.layout.gutter,
          backgroundColor: colour('light', 'bg'),
        });
        expect(style['borderTopWidth']).toBeUndefined();
        expect(screen.getAllByRole('button')).toHaveLength(2);
      },
    );
  });
});

describe('ResultScreen (zR)', () => {
  it('puts the hero, then the middle, then the footer, in this order', async () => {
    await inBothDirections(
      () => (
        <ResultScreen
          icon="circle-x"
          tone="danger"
          title="لم يكتمل الدفع"
          lede="يمكنك المحاولة مرة أخرى."
          actions={<Button label="ادفع" layout="block" onPress={() => undefined} />}
        >
          <Text>أكمل الدفع خلال</Text>
        </ResultScreen>
      ),
      (rendered) => {
        const order = nodesOf(rendered)
          .filter((node) => node.type === 'Text')
          .map((node) => (node.children ?? []).join(''));
        const at = (text: string) => order.indexOf(text);
        expect(at('لم يكتمل الدفع')).toBeGreaterThanOrEqual(0);
        expect(at('لم يكتمل الدفع')).toBeLessThan(at('يمكنك المحاولة مرة أخرى.'));
        expect(at('يمكنك المحاولة مرة أخرى.')).toBeLessThan(at('أكمل الدفع خلال'));
        expect(at('أكمل الدفع خلال')).toBeLessThan(at('ادفع'));
        expect(styleOf(tileOf(rendered) ?? { props: {} })['backgroundColor']).toBe(
          colour('light', 'danger-subtle'),
        );
        // The footer stays out of the scrolling body.
        const scroll = nodesOf(rendered).find((node) => node.type === 'RCTScrollView');
        expect(JSON.stringify(scroll?.children ?? [])).not.toContain('"ادفع"');
      },
    );
  });

  // 002:T236: a result still awaited («جارٍ إتمام الدفع» before its time runs out) has no footer.
  it('draws no footer when it has no actions', async () => {
    await inBothDirections(
      () => <ResultScreen icon="hourglass" tone="warning" title="جارٍ إتمام الدفع…" />,
      (rendered) => {
        const footer = nodesOf(rendered).find(
          (node) => styleOf(node)['paddingBottom'] === tokens.layout['inset-bottom'],
        );
        expect(footer).toBeUndefined();
      },
    );
  });
});
