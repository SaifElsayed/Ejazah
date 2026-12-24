// 002:T259 (FR-218): the one rule of two things on one line, a name with its value or a title with its
// badge: beside each other while both fit, and what does not fit takes a line of its own. Neither is
// ever squeezed to a column of letters or pushed off the screen. Rows draw their line through this,
// never with a `space-between` of their own.
//
// 002:T287: the start takes the room the end leaves. A box as wide as its own text has nothing to spare,
// and Android, laying the row out again on a later opening, broke «كل الحلقات» after its first word.
import { View, type ViewStyle } from 'react-native';

import { space } from './style';
import type { Content } from './types';

/** Beside: `children` at the start of a line and `end` at its end, or under it. */
export interface BesideProps {
  /** What stands at the line's end; nothing draws the start alone. */
  readonly end?: Content;
  /**
   * How the two share a line that holds both: `words` (the default), the start at least as wide as its
   * text and the end as wide as its own;
   * `fill`, the start takes the room `end` leaves and wraps in it, for a button, a switch or a badge
   * at the end of a row.
   */
  readonly share?: 'words' | 'fill';
  readonly align?: 'center' | 'baseline' | 'flex-start';
  readonly children: Content;
}

/** The least of the line a `fill` start keeps; a wider `end` goes under it. */
const FILL_LEAST = '45%';

const starts: Readonly<Record<NonNullable<BesideProps['share']>, ViewStyle>> = {
  words: { flexGrow: 1, maxWidth: '100%' },
  fill: { flexGrow: 1, flexShrink: 0, flexBasis: FILL_LEAST, minWidth: 0, maxWidth: '100%' },
};

export function Beside({ end, share = 'words', align = 'center', children }: BesideProps) {
  if (end === undefined || end === null || end === false) {
    return <>{children}</>;
  }
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: align,
        justifyContent: 'space-between',
        columnGap: space['3'],
        rowGap: space['half'],
      }}
    >
      <View style={starts[share]}>{children}</View>
      <View style={{ maxWidth: '100%' }}>{end}</View>
    </View>
  );
}
