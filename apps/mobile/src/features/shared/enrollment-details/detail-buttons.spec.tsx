// 004:T090 (SRS DEC-132; 003:T140's «تغيير الموعد»): the details' «تغيير الموعد» sheet is the choice,
// in Arabic and English: the row «حلقة واحدة فقط» (the title in the row size, its small line, the next
// session's time) leading to that session's page, and «موعدك كل أسبوع» above the role's weekly
// component. The button is drawn only when one of the two is there; with neither and no chat, nothing.
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import type { Direction } from '../../../lib/direction';
import { type ChangeTimeOptions, DetailButtons } from './index';

const said = (direction: Direction, key: MessageKey) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key);
const WHEN = 'الخميس 12 نوفمبر · 8:00 م';
const WEEKLY = 'weekly-times';

/** The texts of the screen, in the tree's order. */
const texts = () => screen.queryAllByText(/./).map((node) => [node.props.children].flat().join(''));

afterEach(async () => {
  await cleanup();
});

describe('DetailButtons: the «تغيير الموعد» choice (004:T090)', () => {
  it('offers «حلقة واحدة فقط» with its line and time, then «موعدك كل أسبوع» above the weekly times', async () => {
    const onPress = jest.fn();
    const change: ChangeTimeOptions = {
      moveOne: { when: WHEN, onPress },
      weekly: <Text>{WEEKLY}</Text>,
    };
    await inBothDirections(
      () => <DetailButtons change={change} />,
      async (_rendered, direction) => {
        await fireEvent.press(
          screen.getByText(said(direction, 'common.enrollmentDetails.changeTime')),
        );
        expect(
          screen.getByText(said(direction, 'common.enrollmentDetails.moveOneText')),
        ).toBeTruthy();
        expect(screen.getByText(WHEN)).toBeTruthy();
        const shown = texts();
        const one = shown.indexOf(said(direction, 'common.enrollmentDetails.cancelOne'));
        const weeklyTitle = shown.indexOf(said(direction, 'common.enrollmentDetails.weekly'));
        expect(one).toBeGreaterThanOrEqual(0);
        expect(one).toBeLessThan(weeklyTitle);
        expect(weeklyTitle).toBeLessThan(shown.indexOf(WEEKLY));
        await fireEvent.press(
          screen.getByText(said(direction, 'common.enrollmentDetails.cancelOne')),
        );
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });

  it('offers the weekly times alone when no single session can move', async () => {
    await inBothDirections(
      () => <DetailButtons change={{ weekly: <Text>{WEEKLY}</Text> }} />,
      async (_rendered, direction) => {
        await fireEvent.press(
          screen.getByText(said(direction, 'common.enrollmentDetails.changeTime')),
        );
        expect(screen.getByText(said(direction, 'common.enrollmentDetails.weekly'))).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'common.enrollmentDetails.cancelOne')),
        ).toBeNull();
      },
    );
  });

  it('draws nothing with neither and no chat: no dead button', async () => {
    await renderIn('rtl', <DetailButtons change={{}} />);
    expect(screen.queryByText(said('rtl', 'common.enrollmentDetails.changeTime'))).toBeNull();
  });
});
