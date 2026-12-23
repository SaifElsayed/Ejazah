// T032: the containers (R-MOBILE-4/5/6): Card, Section, List and ListRow, Summary, Avatar and
// IconTile, in both directions. T014: Stats.
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';

import { tokens } from '../tokens';
import { colour, inBothDirections, nodesOf, styleOf } from './__tests__/harness';
import { Avatar, Card, IconTile, List, ListRow, Section, Stats, Summary, Text } from './index';

describe('Card', () => {
  // T198 (ADR 0030 D1): every card is one size, «A»: 12 by 14.
  it('is a bordered container with no margin of its own, every variant at size A (T198)', async () => {
    const cases = [
      ['default', 'surface'],
      ['compact', 'surface'],
      ['surface', 'surface'],
      ['hero', 'surface'],
      ['accent', 'accent-subtle'],
      ['warning', 'warning-subtle'],
      ['primary', 'primary'],
      ['selected', 'surface'],
    ] as const;
    for (const [variant, background] of cases) {
      await inBothDirections(
        () => (
          <Card variant={variant}>
            <Text>{variant}</Text>
          </Card>
        ),
        (rendered) => {
          const card = nodesOf(rendered).find(
            (node) => styleOf(node)['backgroundColor'] === colour('light', background),
          );
          const style = styleOf(card ?? { props: {} });
          // A selected card's thicker edge is taken from its padding, so choosing one moves nothing.
          const edge = Number(style['borderWidth']) - tokens.borderWidth.hairline;
          expect(edge).toBe(
            variant === 'selected' ? tokens.borderWidth.selected - tokens.borderWidth.hairline : 0,
          );
          expect(style['paddingVertical']).toBe(tokens.space['card-block'] - edge);
          expect(style['paddingHorizontal']).toBe(tokens.space['card-inline'] - edge);
          expect(style['margin']).toBeUndefined();
        },
      );
    }
  });

  it('lays a row card out along the reading direction, and is pressable with onPress', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => (
        <Card variant="row" onPress={onPress}>
          <Text>بطاقة</Text>
        </Card>
      ),
      async () => {
        const card = screen.getByRole('button');
        expect(styleOf(card)['flexDirection']).toBe('row');
        await fireEvent.press(card);
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });
});

describe('Section', () => {
  it('titles its group, with one trailing action', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => (
        <Section title="الجلسات القادمة" action={{ label: 'عرض الكل', onPress }}>
          <Text>محتوى</Text>
        </Section>
      ),
      async () => {
        expect(styleOf(screen.getByText('الجلسات القادمة'))['fontSize']).toBe(
          tokens.text.headline.size,
        );
        expect(screen.getByRole('header', { name: 'الجلسات القادمة' })).toBeTruthy();
        await fireEvent.press(screen.getByRole('link', { name: 'عرض الكل' }));
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });
});

describe('List', () => {
  it('groups rows under a header, the value at the end, a danger row in red; a row is 46 (T198)', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => (
        <List header="الحساب">
          <ListRow label="اللغة" value="العربية" onPress={onPress} />
          <ListRow label="حذف الحساب" tone="danger" onPress={onPress} />
        </List>
      ),
      async () => {
        expect(styleOf(screen.getByText('الحساب'))['color']).toBe(colour('light', 'text-muted'));
        // T267: a screen reader goes from group to group by their names.
        expect(screen.getByRole('header', { name: 'الحساب' })).toBeTruthy();
        const row = screen.getByRole('button', { name: /اللغة/ });
        expect(styleOf(row)['minHeight']).toBe(tokens.size.row);
        expect(styleOf(row)['flexDirection']).toBe('row');
        expect(styleOf(screen.getByText('العربية'))['color']).toBe(colour('light', 'text-muted'));
        expect(styleOf(screen.getByText('حذف الحساب'))['color']).toBe(colour('light', 'danger'));
        await fireEvent.press(row);
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('draws a divider between rows, never before the first', async () => {
    await inBothDirections(
      () => (
        <List>
          <ListRow label="أ" />
          <ListRow label="ب" />
        </List>
      ),
      (rendered) => {
        const dividers = nodesOf(rendered).filter(
          (node) => styleOf(node)['borderTopWidth'] === tokens.borderWidth.hairline,
        );
        expect(dividers).toHaveLength(1);
      },
    );
  });
});

// The phones days (2.20, B-P4 16, r3 14; 2026-12-06 and 12-07): «حسابي» raised React's «two children
// with the same key» once for each row a fragment holds, since each fragment numbered its rows from 0.
describe('List, its rows inside fragments', () => {
  it('gives every row a key of its own, so none is dropped or drawn twice', async () => {
    const said = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const rows = (more: boolean) => (
      <List header="القسم">
        <ListRow label="الأول" />
        <ListRow label="الثاني" />
        <>
          {more ? <ListRow label="الثالث" /> : null}
          <>
            <ListRow label="الرابع" />
          </>
        </>
      </List>
    );
    try {
      await inBothDirections(
        () => rows(true),
        async (rendered) => {
          const labels = ['الأول', 'الثاني', 'الثالث', 'الرابع'];
          for (const label of labels) expect(screen.getAllByText(label)).toHaveLength(1);
          await rendered.rerender(rows(false));
          expect(screen.queryByText('الثالث')).toBeNull();
          for (const label of ['الأول', 'الثاني', 'الرابع']) {
            expect(screen.getAllByText(label)).toHaveLength(1);
          }
        },
      );
      expect(said.mock.calls.filter(([line]) => String(line).includes('same key'))).toEqual([]);
    } finally {
      said.mockRestore();
    }
  });
});

describe('Summary', () => {
  it('lists facts, the value the quiet one (T260); the total is bold, the emphasis highlighted', async () => {
    await inBothDirections(
      () => (
        <Summary
          rows={[
            { label: 'السعر', value: '400' },
            { label: 'الإجمالي', value: '400', kind: 'total' },
            { label: 'يصلك', value: '360', kind: 'emphasis' },
          ]}
        />
      ),
      (rendered) => {
        expect(styleOf(screen.getByText('السعر'))['color']).toBe(colour('light', 'text'));
        expect(styleOf(screen.getByText('الإجمالي'))['fontWeight']).toBe(tokens.font.weight.bold);
        expect(
          nodesOf(rendered).some(
            (node) => styleOf(node)['backgroundColor'] === colour('light', 'surface-strong'),
          ),
        ).toBe(true);
      },
    );
  });

  // T197 (ADR 0030 D2): a large amount is the text colour, never green.
  it('draws every large amount in the text colour, the highlighted one included', async () => {
    await inBothDirections(
      () => (
        <Summary
          rows={[
            { label: 'السعر', value: '400' },
            { label: 'الإجمالي', value: '410', kind: 'total' },
            { label: 'يصلك', value: '360', kind: 'emphasis' },
          ]}
        />
      ),
      () => {
        for (const amount of ['410', '360'])
          expect(styleOf(screen.getByText(amount))['color']).toBe(colour('light', 'text'));
      },
    );
  });
});

describe('Stats', () => {
  const items = [
    { value: '4.9', label: 'التقييم' },
    { value: 12, label: 'جلسة' },
    { value: <Text>٣</Text>, label: 'باقات' },
  ];

  it('sets the numbers side by side, each value bold over its muted label', async () => {
    await inBothDirections(
      () => <Stats items={items} />,
      (rendered) => {
        const value = styleOf(screen.getByText('4.9'));
        expect(value['fontSize']).toBe(tokens.text['title-3'].size);
        expect(value['fontWeight']).toBe(tokens.font.weight.bold);
        expect(screen.getByText('12')).toBeTruthy();
        expect(screen.getByText('٣')).toBeTruthy();
        const label = styleOf(screen.getByText('التقييم'));
        expect(label['fontSize']).toBe(tokens.text.caption.size);
        expect(label['color']).toBe(colour('light', 'text-muted'));
        expect(
          nodesOf(rendered).some(
            (node) =>
              styleOf(node)['flexDirection'] === 'row' &&
              styleOf(node)['gap'] === tokens.space['2'],
          ),
        ).toBe(true);
        expect(
          nodesOf(rendered).some(
            (node) => styleOf(node)['backgroundColor'] === colour('light', 'surface'),
          ),
        ).toBe(false);
      },
    );
  });

  // T197 (ADR 0030 D2): a large number is the text colour, never green.
  it('draws each number in the text colour', async () => {
    await inBothDirections(
      () => <Stats items={items} />,
      () => {
        expect(styleOf(screen.getByText('4.9'))['color']).toBe(colour('light', 'text'));
        expect(styleOf(screen.getByText('12'))['color']).toBe(colour('light', 'text'));
      },
    );
  });

  it('draws each on a quiet ground at the body size as tiles', async () => {
    await inBothDirections(
      () => <Stats items={items} tile />,
      (rendered) => {
        expect(styleOf(screen.getByText('4.9'))['fontSize']).toBe(tokens.text.body.size);
        const tiles = nodesOf(rendered).filter(
          (node) =>
            styleOf(node)['backgroundColor'] === colour('light', 'bg') &&
            styleOf(node)['borderRadius'] === tokens.radius.md,
        );
        expect(tiles).toHaveLength(3);
        expect(styleOf(tiles[0]!)).toMatchObject({
          paddingVertical: tokens.space['2'],
          paddingHorizontal: tokens.space['3'],
          flex: 1,
        });
      },
    );
  });
});

describe('Avatar', () => {
  it('is round at its media size, with the initials', async () => {
    await inBothDirections(
      () => <Avatar initials="أم" size="lg" tone="primary" />,
      (rendered) => {
        expect(screen.getByText('أم')).toBeTruthy();
        const circle = nodesOf(rendered).find((node) => styleOf(node)['width'] === tokens.media.lg);
        expect(styleOf(circle ?? { props: {} })).toMatchObject({
          height: tokens.media.lg,
          borderRadius: tokens.radius.full,
          backgroundColor: colour('light', 'primary'),
        });
      },
    );
  });

  // T197 (ADR 0030 D2): an avatar is grey, never green.
  it('is grey by default: the strong surface, the initials in the text colour', async () => {
    await inBothDirections(
      () => <Avatar initials="مع" />,
      (rendered) => {
        const circle = nodesOf(rendered).find((node) => styleOf(node)['width'] === tokens.media.md);
        expect(styleOf(circle ?? { props: {} })['backgroundColor']).toBe(
          colour('light', 'surface-strong'),
        );
        expect(styleOf(screen.getByText('مع'))['color']).toBe(colour('light', 'text'));
      },
    );
  });

  // T198 (ADR 0030 D1): a card's avatar is 40, its initials at the card's title size.
  it('is 40 in a card, its initials at the card title size (T198)', async () => {
    await inBothDirections(
      () => <Avatar initials="عم" size="card-avatar" />,
      (rendered) => {
        const circle = nodesOf(rendered).find(
          (node) => styleOf(node)['width'] === tokens.media['card-avatar'],
        );
        expect(styleOf(circle ?? { props: {} })['height']).toBe(tokens.media['card-avatar']);
        expect(styleOf(screen.getByText('عم'))['fontSize']).toBe(tokens.text['card-title'].size);
      },
    );
  });

  it('shows the photo when there is one', async () => {
    await inBothDirections(
      () => <Avatar initials="أم" imageUri="https://example.test/a.jpg" />,
      (rendered) => {
        expect(nodesOf(rendered).some((node) => node.type === 'Image')).toBe(true);
      },
    );
  });
});

describe('IconTile', () => {
  // T198 (ADR 0030 D2; the owner's answer to lane A1's Q1, 2026-12-13): a list icon is grey.
  it('is grey by default: the strong surface, the icon in the words’ colour (T198, T260)', async () => {
    await inBothDirections(
      () => <IconTile icon={{ name: 'mail' }} />,
      (rendered) => {
        const tile = nodesOf(rendered).find((node) => styleOf(node)['width'] === tokens.media.md);
        expect(styleOf(tile ?? { props: {} })['backgroundColor']).toBe(
          colour('light', 'surface-strong'),
        );
        const svg = nodesOf(rendered).find((node) => node.type === 'RNSVGSvgView');
        expect(svg?.props['stroke']).toBe(colour('light', 'text'));
      },
    );
  });

  it('is round, tinted by its tone', async () => {
    await inBothDirections(
      () => (
        <>
          <IconTile icon={{ name: 'award' }} tone="accent" size="xl" />
          <IconTile icon={{ name: 'check' }} tone="primary" />
        </>
      ),
      (rendered) => {
        const accent = nodesOf(rendered).find(
          (node) => styleOf(node)['backgroundColor'] === colour('light', 'accent-soft'),
        );
        expect(styleOf(accent ?? { props: {} })).toMatchObject({
          width: tokens.media.xl,
          borderRadius: tokens.radius.full,
        });
        const primary = nodesOf(rendered).find(
          (node) => styleOf(node)['backgroundColor'] === colour('light', 'primary'),
        );
        expect(styleOf(primary ?? { props: {} })['borderRadius']).toBe(tokens.radius.full);
      },
    );
  });
});
