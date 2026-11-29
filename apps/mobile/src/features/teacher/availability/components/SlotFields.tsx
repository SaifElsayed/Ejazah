// T022 (FR-313; screens.md §13 SlotEditor), shared by 003:T132 (SRS DEC-111, FR-PROFILE-4 as
// amended): the parts of a weekly time's editor, for a weekly slot and a make-up time alike. «اليوم»
// as the seven days from Saturday, «يبدأ» opening the quarter hours, «المدة» 30, 45 or 60 minutes
// with the zone the time is read in by its city; and the quarter hours themselves, the editor's
// second step. Nothing here sends a call: each editor keeps its own state and its own save.
import { View } from 'react-native';

import { Button, Chip, Field, Picker, Segmented, Select } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { SLOT_LENGTHS, type SlotLength, startTimes, WEEK } from '../week';

export function SlotFields({
  dayOfWeek,
  onDay,
  start,
  onOpenStarts,
  length,
  onLength,
  city,
}: {
  readonly dayOfWeek?: number;
  readonly onDay: (dayOfWeek: number) => void;
  readonly start?: string;
  /** Opens the quarter hours (`StartTimes`). */
  readonly onOpenStarts: () => void;
  readonly length?: SlotLength;
  readonly onLength: (length: SlotLength | undefined) => void;
  /** The zone's city, the time read in it. */
  readonly city: string;
}) {
  const t = useT();
  const format = useFormatters();
  return (
    <>
      <Field label={t('teacher.availability.editor.day')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
          {WEEK.map((day) => (
            <Chip
              key={day}
              label={format.weekday(day)}
              selected={day === dayOfWeek}
              onPress={() => onDay(day)}
            />
          ))}
        </View>
      </Field>
      <Field label={t('teacher.availability.editor.starts')}>
        <Select
          label={t('teacher.availability.editor.starts')}
          {...(start === undefined ? {} : { value: format.wallClock(start) })}
          size="md"
          onPress={onOpenStarts}
        />
      </Field>
      <Field
        label={t('teacher.availability.editor.duration')}
        hint={t('teacher.availability.editor.timeZoneHint', { city })}
      >
        <Segmented
          accessibilityLabel={t('teacher.availability.editor.duration')}
          options={SLOT_LENGTHS.map((minutes) => ({
            value: String(minutes),
            label: t('teacher.availability.editor.durationOption', { minutes }),
          }))}
          value={length === undefined ? '' : String(length)}
          onChange={(value) => onLength(SLOT_LENGTHS.find((minutes) => String(minutes) === value))}
        />
      </Field>
    </>
  );
}

/** The quarter hours of the day, `kept` in its place when a time's own start falls between two. */
export function StartTimes({
  kept,
  value,
  onChange,
  onBack,
}: {
  readonly kept?: string;
  readonly value?: string;
  readonly onChange: (start: string) => void;
  readonly onBack: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  return (
    <>
      <Picker
        options={startTimes(kept).map((start) => ({
          value: start,
          label: format.wallClock(start),
        }))}
        {...(value === undefined ? {} : { value })}
        onChange={onChange}
      />
      <Button label={t('common.action.back')} variant="ghost" layout="block" onPress={onBack} />
    </>
  );
}
