// T114: a pushed screen's action bar stays above the keyboard on both platforms, so a long form's
// last button is reachable with a field focused (review page م8).
import { describe, expect, it, jest } from '@jest/globals';
import { screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { Text } from '../../../design/primitives';
import { liftedBy, nodesOf, renderIn, styleOf } from '../../../design/primitives/__tests__/harness';
import { tokens } from '../../../design/tokens';
import { StackScreen } from './index';

describe('StackScreen', () => {
  for (const os of ['ios', 'android'] as const) {
    it(`lifts its footer above the keyboard on ${os}`, async () => {
      jest.replaceProperty(Platform, 'OS', os);
      await renderIn(
        'rtl',
        <StackScreen header={<Text>العنوان</Text>} footer={<Text>متابعة</Text>}>
          <Text>الحقول</Text>
        </StackScreen>,
      );
      expect(await liftedBy(screen.getByText('متابعة'), 300)).toBe(300);
      jest.restoreAllMocks();
    });
  }

  // 002:T267 (PR #185 r1 m4): the foot fades the last `layout.fade` of the page.
  it('ends its scroll clear of a pinned foot, and only then', async () => {
    const endOf = async (footer?: true) => {
      const rendered = await renderIn(
        'rtl',
        <StackScreen
          header={<Text>العنوان</Text>}
          {...(footer === undefined ? {} : { footer: <Text>متابعة</Text> })}
        >
          <Text>الحقول</Text>
        </StackScreen>,
      );
      const scroll = nodesOf(rendered).find((node) => node.type === 'RCTScrollView');
      const end = styleOf({ props: { style: scroll?.props['contentContainerStyle'] } });
      await rendered.unmount();
      return Number(end['paddingBottom']);
    };
    const plain = await endOf();
    expect((await endOf(true)) - plain).toBe(tokens.layout.fade);
  });
});
