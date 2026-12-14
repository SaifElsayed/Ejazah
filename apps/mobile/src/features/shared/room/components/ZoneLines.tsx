// T018 of specs/004-sessions (FR-494, ADR 0009 D5): an instant of a session as both participants
// read it: in the session's own zone, then in the viewer's when that is another one, each line
// named by its city (never an IANA id).
//
// 003:T136 part (32) (SRS DEC-134; 003 FR-393 as amended; notes item 32): the second line shows only
// when the viewer's zone gives a different local time from the teacher's for the instant shown (Cairo
// and Riyadh in December, two lines; Cairo and Cairo, one; Cairo and Riyadh in July, one). The rule
// lives here, so every caller follows it unchanged.
import { cityOf } from '@ijazah/time/cities';
import { View } from 'react-native';

import { Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { formatDate, formatTime, useFormatters } from '../../../../lib/formatters';

/** The day and the time `instant` reads in `zone`, only to compare two zones by. */
const wallClockOf = (instant: string, zone: string): string =>
  `${formatDate(instant, zone, 'en')} ${formatTime(instant, zone, 'en')}`;

/**
 * The zones `instant` is shown in: the session's, and the viewer's when it gives another local time
 * at that instant (003:T136 (32)).
 */
export function zonesShown(
  instant: string,
  sessionZone: string,
  viewerZone: string,
): readonly string[] {
  return wallClockOf(instant, sessionZone) === wallClockOf(instant, viewerZone)
    ? [sessionZone]
    : [sessionZone, viewerZone];
}

export function ZoneLines({
  instant,
  sessionZone,
  viewerZone,
}: {
  readonly instant: string;
  readonly sessionZone: string;
  readonly viewerZone: string;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  return (
    <View style={{ gap: tokens.space['1'] }}>
      {zonesShown(instant, sessionZone, viewerZone).map((zone, index) => (
        <Text key={zone} variant={index === 0 ? 'callout' : 'caption'} tone="muted">
          {t('session.pre.timeIn', {
            date: format.weekdayDate(instant, zone),
            time: format.time(instant, zone),
            city: cityOf(zone, locale) ?? zone,
          })}
        </Text>
      ))}
    </View>
  );
}
