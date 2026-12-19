// 002:T231: the stacked card pile (`upC`/`upS`, app.js:140-141; `.stk` in tpl.html): each card over
// the foot of the one before, lighter down the pile, a date tile (the day over the month) or none,
// a title, an optional trailing amount and a caption; both directions, both schemes.
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';

import { tokens } from '../tokens';
import { colour, inBothDirections, nodesOf, styleOf } from './__tests__/harness';
import { StackedCards } from './index';

type Rendered = Parameters<typeof nodesOf>[0];

/** The cards of the pile: the nodes drawn at the pile's radius. */
const cardsOf = (rendered: Rendered) =>
  nodesOf(rendered).filter((node) => styleOf(node)['borderRadius'] === tokens.radius.xl);

const DATES = [
  {
    key: 'a',
    tile: { top: '14', bottom: 'ديسمبر' },
    title: 'الاثنين · 7:30 م',
    caption: 'حفظ القرآن · الشيخ محمود فتحي',
  },
  {
    key: 'b',
    tile: { top: '15', bottom: 'ديسمبر' },
    title: 'الثلاثاء · 8:00 م',
    caption: 'التجويد · الشيخ أحمد المصري',
  },
  {
    key: 'c',
    tile: { top: '19', bottom: 'ديسمبر' },
    title: 'السبت · 6:00 م',
    caption: 'التجويد · الشيخ أحمد المصري',
  },
];

describe('StackedCards (upC)', () => {
  it('overlaps each card on the one before, lighter down the pile, in both schemes', async () => {
    const tones = {
      light: ['surface-strong', 'surface', 'bg'],
      dark: ['surface-strong', 'surface-raised', 'surface'],
    } as const;
    for (const scheme of ['light', 'dark'] as const) {
      await inBothDirections(
        () => <StackedCards cards={DATES} />,
        (rendered) => {
          const cards = cardsOf(rendered);
          expect(cards).toHaveLength(3);
          expect(cards.map((card) => styleOf(card)['backgroundColor'])).toEqual(
            tones[scheme].map((tone) => colour(scheme, tone)),
          );
          expect(cards.map((card) => styleOf(card)['marginTop'] ?? 0)).toEqual([
            0,
            -tokens.space['5'],
            -tokens.space['5'],
          ]);
          // Every card but the last leaves its foot under the next.
          expect(styleOf(cards[0] ?? { props: {} })['paddingBottom']).toBeGreaterThan(
            styleOf(cards[2] ?? { props: {} })['paddingBottom'] as number,
          );
        },
        scheme,
      );
    }
  });

  it('draws the date tile, the title and the muted caption, each card a press when it has one', async () => {
    const open = jest.fn();
    await inBothDirections(
      () => <StackedCards cards={DATES.map((card) => ({ ...card, onPress: open }))} />,
      async (rendered) => {
        const tiles = nodesOf(rendered).filter(
          (node) =>
            styleOf(node)['width'] === tokens.size['date-tile'] &&
            styleOf(node)['height'] === tokens.size['date-tile-height'],
        );
        expect(tiles).toHaveLength(3);
        expect(styleOf(screen.getByText('14'))).toMatchObject({
          fontSize: tokens.text.headline.size,
          color: colour('light', 'text'),
        });
        expect(styleOf(screen.getAllByText('ديسمبر')[0] ?? { props: {} })['fontSize']).toBe(
          tokens.text.micro.size,
        );
        expect(styleOf(screen.getByText('حفظ القرآن · الشيخ محمود فتحي'))['color']).toBe(
          colour('light', 'text-muted'),
        );
        const buttons = screen.getAllByRole('button');
        expect(buttons).toHaveLength(3);
        await fireEvent.press(buttons[0] ?? screen.getByText('14'));
      },
    );
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('takes a card with no tile and a trailing amount («قادم لك»)', async () => {
    await inBothDirections(
      () => (
        <StackedCards
          cards={[
            { key: 'p', title: 'باقة تسميع', trailing: '840 ج.م', caption: 'متوقّع 28 ديسمبر' },
            {
              key: 'q',
              title: 'مسار الإجازة · الدفعة الأولى',
              trailing: '462 ج.م',
              caption: 'عند منتصف الحلقات',
            },
          ]}
        />
      ),
      (rendered) => {
        expect(cardsOf(rendered)).toHaveLength(2);
        expect(
          nodesOf(rendered).some((node) => styleOf(node)['width'] === tokens.size['date-tile']),
        ).toBe(false);
        expect(styleOf(screen.getByText('840 ج.م'))).toMatchObject({
          fontSize: tokens.text.callout.size,
          color: colour('light', 'text'),
        });
        expect(screen.queryAllByRole('button')).toHaveLength(0);
      },
    );
  });
});
