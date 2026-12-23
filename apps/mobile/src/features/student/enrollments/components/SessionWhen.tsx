// T050 (FR-393, ADR 0009 D5): a session's day and time as the student reads it: in the student's
// own zone, then in the teacher's when that is another one, each line named by its city (never an
// IANA id, screens.md §6).
// 003:T136 part (32) (SRS DEC-134; 003 FR-393 as amended; notes item 32): the teacher's zone is
// added only when it gives another local time at the session's start, by ZoneLines' rule
// (`zonesShown`), the one rule of every place that draws two zones.
import type { EnrollmentSession } from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import { View } from 'react-native';

import { Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { zonesShown } from '../../../shared/room/components/ZoneLines';

/**
 * «{date} · {start} – {end}» for `session` in `zone`, and «· بتوقيت {city}» while `studentZone` gives
 * two zones to tell apart (002:T266, P91).
 */
export function useSessionTime(
  studentZone: string,
): (session: EnrollmentSession, zone: string) => string {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  return (session, zone) => {
    const date = format.weekdayDate(session.startsAt, zone);
    const hours = {
      start: format.time(session.startsAt, zone),
      end: format.time(session.endsAt, zone),
    };
    return zonesOf(session, studentZone).length === 1
      ? t('common.format.dateTime', { date, time: t('common.time.range', hours) })
      : t('student.enrollments.sessionTime', {
          date,
          ...hours,
          city: cityOf(zone, locale) ?? zone,
        });
  };
}

/**
 * The zones a session is shown in: the student's, and the teacher's when it gives another local
 * time at the session's start (003:T136 (32)).
 */
export function zonesOf(session: EnrollmentSession, studentZone: string): readonly string[] {
  return zonesShown(session.startsAt, studentZone, session.timezone);
}

export function SessionWhen({
  session,
  zone,
}: {
  readonly session: EnrollmentSession;
  /** The student's own zone. */
  readonly zone: string;
}) {
  const timeOf = useSessionTime(zone);
  return (
    <View style={{ gap: tokens.space['1'] }}>
      {zonesOf(session, zone).map((shownIn, index) => (
        <Text key={shownIn} variant={index === 0 ? 'callout' : 'caption'} tone="muted">
          {timeOf(session, shownIn)}
        </Text>
      ))}
    </View>
  );
}
