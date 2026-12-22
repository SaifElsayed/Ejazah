// 002:T258 (the design's `enrd` and `te` frames): a session's line in «الحلقات القادمة» and «كل
// الحلقات»: its day and its start, and with a second zone to tell, each line named by its city
// (003 FR-393, `ZoneLines`).
import { Text } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { ZoneLines, zonesShown } from '../../room/components/ZoneLines';

export function SessionTime({
  instant,
  zone,
  otherZone,
  next = false,
}: {
  readonly instant: string;
  /** The zone the first line reads. */
  readonly zone: string;
  readonly otherZone: string;
  /** T260: the one coming next, in bold. */
  readonly next?: boolean;
}) {
  const t = useT();
  const format = useFormatters();
  if (zonesShown(instant, zone, otherZone).length > 1) {
    return <ZoneLines instant={instant} sessionZone={zone} viewerZone={otherZone} />;
  }
  return (
    <Text variant="callout" weight={next ? 'bold' : 'regular'}>
      {t('common.format.dateTime', {
        date: format.weekdayDate(instant, zone),
        time: format.time(instant, zone),
      })}
    </Text>
  );
}
