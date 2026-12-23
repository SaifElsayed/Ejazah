// T018 of specs/004-sessions (FR-494, ADR 0009 D5): an instant of a session as both participants
// read it: in the session's own zone, then in the viewer's when that is another one, each line
// named by its city (never an IANA id).
//
// 003:T136 part (32) (SRS DEC-134; 003 FR-393 as amended; notes item 32): the second line shows only
// when the viewer's zone gives a different local time from the teacher's for the instant shown (Cairo
// and Riyadh in December, two lines; Cairo and Cairo, one; Cairo and Riyadh in July, one). The rule
// lives here, so every caller follows it unchanged.
// 002:T266 (PR #185 r1 M11, M12; P91): where the two clocks agree the one line names no city; and
// `ZoneNote`, the teacher's city once over the weekly times a screen writes on the teacher's clock.
import type { ListedSession } from '@ijazah/contracts';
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
  const zones = zonesShown(instant, sessionZone, viewerZone);
  const at = (zone: string) => ({
    date: format.weekdayDate(instant, zone),
    time: format.time(instant, zone),
  });
  return (
    <View style={{ gap: tokens.space['1'] }}>
      {zones.map((zone, index) => (
        <Text key={zone} variant={index === 0 ? 'callout' : 'caption'} tone="muted">
          {zones.length === 1
            ? t('common.format.dateTime', at(zone))
            : t('session.pre.timeIn', { ...at(zone), city: cityOf(zone, locale) ?? zone })}
        </Text>
      ))}
    </View>
  );
}

/** A session of the enrollment, which carries the teacher's zone the weekly times are written in. */
export type TeacherClock = Pick<ListedSession, 'startsAt' | 'timezone'>;

/**
 * «بتوقيت {المدينة}» once beside weekly times written on the teacher's clock, while the viewer's
 * differs; nothing where the two agree, or with no session to tell the teacher's zone by.
 */
export function ZoneNote({
  clock,
  viewerZone,
}: {
  readonly clock: TeacherClock | undefined;
  readonly viewerZone: string;
}) {
  const t = useT();
  const locale = useLocale();
  if (clock === undefined) return null;
  if (zonesShown(clock.startsAt, clock.timezone, viewerZone).length === 1) return null;
  return (
    <Text variant="caption" tone="muted">
      {t('common.format.timeZone', { city: cityOf(clock.timezone, locale) ?? clock.timezone })}
    </Text>
  );
}
