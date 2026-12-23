// 003:T133 of specs/003-booking, shared by 004:T090 (SRS DEC-132; FR-456, FR-515 as amended): the
// occurrences of the teacher's make-up times as `Picker`'s options, in the order the server answers
// them, each by its date and time on the viewer's clock, and on the teacher's under it, each named by
// its city, while the two differ (002:T266, P91); a free one pressable, any other disabled (the move request lists free ones only; since 002:T239 the student's remedy draws its own
// rows). A tap on a free one hands it to `onPick`; `value`
// marks the one picked. Draws only: the caller sends.
import type { MakeupOption } from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';

import { Picker } from '../../../../design/primitives';
import { useLocale, useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { zonesShown } from '../../room/components/ZoneLines';
import { isPickable, makeupOptionId } from '../makeup-option';

export function MakeupOptionPicker({
  options,
  viewerZone,
  picked,
  onPick,
}: {
  readonly options: readonly MakeupOption[];
  readonly viewerZone: string;
  /** The occurrence picked, marked in the list; none for a list that only opens a sheet. */
  readonly picked?: MakeupOption | undefined;
  readonly onPick: (option: MakeupOption) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const lineIn = (option: MakeupOption, zone: string) =>
    t('session.pre.timeIn', {
      date: format.weekdayDate(option.startsAt, zone),
      time: format.time(option.startsAt, zone),
      city: cityOf(zone, locale) ?? zone,
    });
  function choose(value: string): void {
    const option = options.find((one) => makeupOptionId(one) === value);
    if (option === undefined || !isPickable(option)) return;
    onPick(option);
  }
  return (
    <Picker
      options={options.map((option) => ({
        value: makeupOptionId(option),
        ...(zonesShown(option.startsAt, option.timezone, viewerZone).length === 1
          ? {
              label: t('common.format.dateTime', {
                date: format.weekdayDate(option.startsAt, viewerZone),
                time: format.time(option.startsAt, viewerZone),
              }),
            }
          : { label: lineIn(option, viewerZone), hint: lineIn(option, option.timezone) }),
        ...(isPickable(option) ? {} : { disabled: true }),
      }))}
      {...(picked === undefined ? {} : { value: makeupOptionId(picked) })}
      onChange={choose}
    />
  );
}
