// T029 of specs/005-certification: the first line of both homes (the places 003:T137 and 003:T139
// left empty): the greeting, and the bell at its end on the title's line.
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { tokens } from '../../../../design/tokens';

export function HomeTop({
  bell,
  children,
}: {
  readonly bell?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: tokens.space['3'],
        // T260: on the line of what the cards under it hold.
        paddingHorizontal: tokens.space['4'],
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
      {bell}
    </View>
  );
}
