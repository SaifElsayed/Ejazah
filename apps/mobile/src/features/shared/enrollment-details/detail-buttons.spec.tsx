// 004:T090 (SRS DEC-132; 003:T140's «تغيير الموعد») and 002:T238 (frame st75, `chg` app.js:348): the
// details' «تغيير الموعد» sheet is the choice, in Arabic and English: two equal rows, «حلقة واحدة فقط»
// then «موعدك كل أسبوع», each with its icon, its small line and a chevron, and no time line; a row
// closes the sheet and runs its action. The button is drawn only when one of the two is there; with
// neither and no chat, nothing.
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import type { Direction } from '../../../lib/direction';
import { type ChangeTimeOptions, DetailButtons } from './index';

const said = (direction: Direction, key: MessageKey) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key);

/** The texts of the screen, in the tree's order. */
const texts = () => screen.queryAllByText(/./).map((node) => [node.props.children].flat().join(''));

afterEach(async () => {
  await cleanup();
});

describe('DetailButtons: the «تغيير الموعد» choice (004:T090, 002:T238 st75)', () => {
  it('two rows, each title with its small line, the move first; each closes the sheet and runs', async () => {
    const moveOne = jest.fn();
    const weekly = jest.fn();
    const change: ChangeTimeOptions = {
      moveOne: { onPress: moveOne },
      weekly: { onPress: weekly },
    };
    await inBothDirections(
      () => <DetailButtons change={change} />,
      async (_rendered, direction) => {
        await fireEvent.press(
          screen.getByText(said(direction, 'common.enrollmentDetails.changeTime')),
        );
        const shown = texts();
        const order = [
          'common.enrollmentDetails.cancelOne',
          'common.enrollmentDetails.moveOneText',
          'common.enrollmentDetails.weekly',
          'common.enrollmentDetails.weeklyText',
        ].map((key) => shown.indexOf(said(direction, key as MessageKey)));
        expect(order.every((place) => place >= 0)).toBe(true);
        expect(order).toEqual(order.toSorted((a, b) => a - b));
        // Nothing else between the change's title and the rows: no time line.
        expect(shown.length).toBe(
          shown.indexOf(said(direction, 'common.enrollmentDetails.weeklyText')) + 1,
        );
        await fireEvent.press(screen.getByText(said(direction, 'common.enrollmentDetails.weekly')));
        await waitFor(() =>
          expect(
            screen.queryByText(said(direction, 'common.enrollmentDetails.weeklyText')),
          ).toBeNull(),
        );
        await fireEvent.press(
          screen.getByText(said(direction, 'common.enrollmentDetails.changeTime')),
        );
        await fireEvent.press(
          screen.getByText(said(direction, 'common.enrollmentDetails.cancelOne')),
        );
      },
    );
    expect(weekly).toHaveBeenCalledTimes(2);
    expect(moveOne).toHaveBeenCalledTimes(2);
  });

  it('offers the weekly row alone when no single session can move', async () => {
    await inBothDirections(
      () => <DetailButtons change={{ weekly: { onPress: () => undefined } }} />,
      async (_rendered, direction) => {
        await fireEvent.press(
          screen.getByText(said(direction, 'common.enrollmentDetails.changeTime')),
        );
        expect(
          screen.getByText(said(direction, 'common.enrollmentDetails.weeklyText')),
        ).toBeTruthy();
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
