// 002:T260 (FR-218): the small muted line under a card, a list or a button. It stands on the line of
// the words inside them, in from their round edges (the mock-up's `.nt`), never at the card's own edge.
import { View } from 'react-native';

import { space } from './style';
import { Words } from './Text';
import type { Content } from './types';

/** Note: a caption under what it speaks of; a list of strings draws one under the other. */
export interface NoteProps {
  readonly children: Content;
}

export function Note({ children }: NoteProps) {
  return (
    <View style={{ paddingHorizontal: space['4'] }}>
      <Words variant="caption" color="text-muted">
        {children}
      </Words>
    </View>
  );
}
