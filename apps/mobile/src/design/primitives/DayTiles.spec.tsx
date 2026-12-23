// 002:T235: the booking sheet's day tiles (`.dtl`, app.js:361) and the radio row of a time
// (`rad`, ListRow's `checked`), against frames «اختيار الموعد» and «اختيار الموعد بيومين في الأسبوع»,
// in both directions and both schemes.
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, within } from '@testing-library/react-native';

import { colour, inBothDirections, styleOf } from './__tests__/harness';
import { DayTiles, List, ListRow } from './index';

const days = (onPress: (key: string) => void) => [
  { key: 'sat', day: 'السبت', date: '12', dots: 1, selected: true, onPress: () => onPress('sat') },
  { key: 'sun', day: 'الأحد', date: '13', dots: 2, selected: false, onPress: () => onPress('sun') },
  {
    key: 'mon',
    day: 'الاثنين',
    date: '14',
    dots: 0,
    selected: false,
    disabled: true,
    onPress: () => onPress('mon'),
  },
];

describe('DayTiles (002:T235)', () => {
  it('draws each day with its name, date and one dot per time, the chosen one green', async () => {
    const pressed = jest.fn();
    for (const scheme of ['light', 'dark'] as const) {
      await inBothDirections(
        () => <DayTiles accessibilityLabel="الأيام" days={days(pressed)} />,
        async () => {
          expect(screen.getByLabelText('الأيام')).toBeTruthy();
          expect(screen.getByText('السبت')).toBeTruthy();
          expect(screen.getByText('12')).toBeTruthy();
          const chosen = screen.getByRole('button', { name: 'السبت 12' });
          const dotsOf = (name: string) =>
            within(screen.getByRole('button', { name })).queryAllByTestId('day-tile-dot');
          expect(dotsOf('السبت 12')).toHaveLength(1);
          expect(dotsOf('الأحد 13')).toHaveLength(2);
          // T283: drawn dots, in the tile's own ink.
          for (const dot of dotsOf('السبت 12')) {
            expect(styleOf(dot)['backgroundColor']).toBe(colour(scheme, 'on-primary'));
          }
          for (const dot of dotsOf('الأحد 13')) {
            expect(styleOf(dot)['backgroundColor']).toBe(colour(scheme, 'primary'));
          }
          expect(styleOf(chosen)).toMatchObject({ borderRadius: 18, minWidth: 56, minHeight: 74 });
          // Its one line of dots stands in the middle of its place, not at the top against the date.
          expect(styleOf(dotsOf('السبت 12')[0]!.parent!)).toMatchObject({
            minHeight: 10,
            alignContent: 'center',
          });
          expect(styleOf(screen.getByText('السبت'))['lineHeight']).toBe(18);
          expect(chosen.props.accessibilityState).toMatchObject({ selected: true });
          expect(styleOf(chosen)['backgroundColor']).toBe(colour(scheme, 'primary'));
          const other = screen.getByRole('button', { name: 'الأحد 13' });
          expect(other.props.accessibilityState).toMatchObject({ selected: false });
          expect(styleOf(other)['backgroundColor']).toBe(colour(scheme, 'surface-strong'));
          await fireEvent.press(other);
        },
        scheme,
      );
    }
    expect(pressed).toHaveBeenCalledWith('sun');
  });

  it('disables a day with no time; pressing it does nothing', async () => {
    const pressed = jest.fn();
    await inBothDirections(
      () => <DayTiles accessibilityLabel="الأيام" days={days(pressed)} />,
      async () => {
        const none = screen.getByRole('button', { name: 'الاثنين 14' });
        expect(none.props.accessibilityState).toMatchObject({ disabled: true });
        expect(within(none).queryAllByTestId('day-tile-dot')).toHaveLength(0);
        await fireEvent.press(none);
      },
    );
    expect(pressed).not.toHaveBeenCalled();
  });
});

describe('ListRow as a radio row (002:T235)', () => {
  it('announces a radio, checked with the check at its end, and reports a press', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => (
        <List>
          <ListRow label="10:00 ص" checked accessibilityLabel="السبت · 10:00 ص" onPress={onPress} />
          <ListRow label="4:00 م" checked={false} onPress={onPress} />
        </List>
      ),
      async () => {
        const on = screen.getByRole('radio', { name: 'السبت · 10:00 ص' });
        expect(on.props.accessibilityState).toMatchObject({ checked: true });
        expect(screen.getAllByTestId('list-row-check')).toHaveLength(1);
        const off = screen.getByRole('radio', { name: '4:00 م' });
        expect(off.props.accessibilityState).toMatchObject({ checked: false });
        await fireEvent.press(off);
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('cannot be pressed while disabled', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => <ListRow label="4:00 م · محجوز" checked={false} disabled onPress={onPress} />,
      async () => {
        const row = screen.getByRole('radio', { name: '4:00 م · محجوز' });
        expect(row.props.accessibilityState).toMatchObject({ disabled: true });
        await fireEvent.press(row);
      },
    );
    expect(onPress).not.toHaveBeenCalled();
  });
});
