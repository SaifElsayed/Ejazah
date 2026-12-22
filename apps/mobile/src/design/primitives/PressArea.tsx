// 002:T241 and 002:T242 (the owner's approval of 2026-12-22): a pressable area around content no other
// primitive holds: the room's own tile, a chat's file row, the line of a message that did not go.
import { Pressable, type ViewStyle } from 'react-native';

import { size } from './style';
import type { Content, Press } from './types';

/** PressArea: one named button around any content, in the caller's shape. */
export interface PressAreaProps {
  /** The button's name for the screen reader, in place of its content's words. */
  readonly label: string;
  /** What the screen reader says after the name (a file's own name). */
  readonly value?: string;
  readonly testID?: string;
  /** Its layout and surface, from tokens; it is never lower than a touch target. */
  readonly style?: ViewStyle;
  readonly onPress: Press;
  readonly children: Content;
}

export function PressArea({ label, value, testID, style, onPress, children }: PressAreaProps) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      {...(value === undefined ? {} : { accessibilityValue: { text: value } })}
      onPress={onPress}
      cssInterop={false}
      style={[{ minHeight: size.touch }, style]}
    >
      {children}
    </Pressable>
  );
}
