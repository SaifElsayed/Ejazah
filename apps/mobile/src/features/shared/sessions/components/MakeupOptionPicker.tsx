// 003:T133 of specs/003-booking, shared by 004:T090 (SRS DEC-132; FR-456, FR-515 as amended): the
// occurrences of the teacher's make-up times as `Picker`'s options, in the order the server answers
// them, each by its date and time in the time's own zone and its city; a free one pressable, a faded
// one disabled with the hint its caller's `hintOf` names (the student's remedy passes its own,
// `makeupOptionHint`; the move request lists free ones only). A tap on a free one hands it to `onPick`; `value`
// marks the one picked. Draws only: the caller sends.
import type { MakeupOption } from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';

import { Picker } from '../../../../design/primitives';
import { type MessageKey, useLocale, useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { isPickable, makeupOptionId } from '../makeup-option';

export function MakeupOptionPicker({
  options,
  picked,
  onPick,
  hintOf,
}: {
  readonly options: readonly MakeupOption[];
  /** The occurrence picked, marked in the list; none for a list that only opens a sheet. */
  readonly picked?: MakeupOption | undefined;
  readonly onPick: (option: MakeupOption) => void;
  /** Why a faded `option` is faded, from the caller's tree; none, no hint. */
  readonly hintOf?: ((option: MakeupOption) => MessageKey | undefined) | undefined;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  function choose(value: string): void {
    const option = options.find((one) => makeupOptionId(one) === value);
    if (option === undefined || !isPickable(option)) return;
    onPick(option);
  }
  return (
    <Picker
      options={options.map((option) => {
        const hint = hintOf?.(option);
        return {
          value: makeupOptionId(option),
          label: t('session.pre.timeIn', {
            date: format.weekdayDate(option.startsAt, option.timezone),
            time: format.time(option.startsAt, option.timezone),
            city: cityOf(option.timezone, locale) ?? option.timezone,
          }),
          ...(hint === undefined ? {} : { hint: t(hint) }),
          ...(isPickable(option) ? {} : { disabled: true }),
        };
      })}
      {...(picked === undefined ? {} : { value: makeupOptionId(picked) })}
      onChange={choose}
    />
  );
}
