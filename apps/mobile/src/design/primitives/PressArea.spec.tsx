// 002:T241 and 002:T242 (the owner's approval of 2026-12-22): the pressable area around any content:
// one named button of the caller's own shape, its value read after its name, never under the touch
// height; both directions, both schemes.
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';

import { tokens } from '../tokens';
import { inBothDirections, styleOf } from './__tests__/harness';
import { PressArea, Text } from './index';

describe('PressArea', () => {
  it('is one named button around its content, in the caller’s shape, and a press anywhere acts', async () => {
    const press = jest.fn();
    await inBothDirections(
      () => (
        <PressArea
          label="فتح الملف"
          value="الدرس.pdf"
          testID="area"
          style={{ borderRadius: tokens.radius.xl }}
          onPress={press}
        >
          <Text>الدرس.pdf</Text>
        </PressArea>
      ),
      async () => {
        const area = screen.getByRole('button', { name: 'فتح الملف' });
        expect(area.props['testID']).toBe('area');
        expect(area.props['accessibilityValue']).toMatchObject({ text: 'الدرس.pdf' });
        expect(styleOf(area)).toMatchObject({
          borderRadius: tokens.radius.xl,
          minHeight: tokens.size.touch,
        });
        await fireEvent.press(screen.getByText('الدرس.pdf'));
      },
    );
    expect(press).toHaveBeenCalledTimes(2);
  });
});
