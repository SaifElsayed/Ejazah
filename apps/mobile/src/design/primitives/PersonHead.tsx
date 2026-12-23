// 002:T260 (FR-218): who a card is about, the one drawing of it (`.card--row`): the avatar, the name with
// its line, and a badge at the end while there is room for it, under the words when there is none.
import { View } from 'react-native';

import { Avatar } from './Containers';
import { Beside } from './Beside';
import { space } from './style';
import { Words } from './Text';
import type { Content } from './types';

export interface PersonHeadProps {
  readonly initials: string;
  readonly name: string;
  /** The package, or what else stands under the name. */
  readonly line?: string;
  /** What they are doing now («في انتظارك»), in the brand's green under the name. */
  readonly now?: string;
  readonly badge?: Content;
}

export function PersonHead({ initials, name, line, now, badge }: PersonHeadProps) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space['3'] }}>
      <Avatar initials={initials} size="lg" />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Beside end={badge} share="fill" align="flex-start">
          <View style={{ gap: space['1'] }}>
            <Words variant="headline" color="text">
              {name}
            </Words>
            {now === undefined ? null : (
              <Words variant="caption" weight="medium" color="primary-strong">
                {now}
              </Words>
            )}
            {line === undefined ? null : (
              <Words variant="caption" color="text-muted">
                {line}
              </Words>
            )}
          </View>
        </Beside>
      </View>
    </View>
  );
}
