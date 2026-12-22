// T022 (FR-313; screens.md §13 SlotEditor), shared by 003:T132 (SRS DEC-111, FR-PROFILE-4 as
// amended): the parts of a weekly time's editor, for a weekly slot and a make-up time alike. Nothing
// here sends a call: each sheet keeps its own state and its own save.
// 002:T245 (te49, te50): «اليوم» and «يبدأ» are two rows of one list with the value and an arrow, each
// opening its choices as the sheet's second step (the seven days from Saturday; the quarter hours,
// too many for a menu); «المدة» 30, 45 or 60 minutes. No city: the times are the teacher's own (the
// owner's round 1, 20).
import { useState } from 'react';

import {
  Button,
  Field,
  Icon,
  List,
  ListRow,
  Picker,
  Segmented,
} from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { SLOT_LENGTHS, type SlotLength, startTimes, WEEK } from '../week';

/** The editor's three choices while they are made. */
export interface SlotFieldsDraft {
  readonly dayOfWeek: number | undefined;
  readonly start: string | undefined;
  readonly length: SlotLength | undefined;
}

export type SlotFieldsStep = 'form' | 'day' | 'start';

/** The draft, its changes and the step the sheet is on. */
export function useSlotFields(initial?: SlotFieldsDraft) {
  const [draft, setDraft] = useState<SlotFieldsDraft>(
    initial ?? { dayOfWeek: undefined, start: undefined, length: undefined },
  );
  const [step, setStep] = useState<SlotFieldsStep>('form');
  return {
    draft,
    step,
    setStep,
    change: (part: Partial<SlotFieldsDraft>) => {
      setDraft((before) => ({ ...before, ...part }));
      setStep('form');
    },
  };
}

type Fields = ReturnType<typeof useSlotFields>;

export function SlotFields({ fields }: { readonly fields: Fields }) {
  const t = useT();
  const format = useFormatters();
  const { dayOfWeek, start, length } = fields.draft;
  const down = <Icon name="chevron-down" size="sm" tone="muted" />;
  return (
    <>
      <List>
        <ListRow
          label={t('teacher.availability.editor.day')}
          {...(dayOfWeek === undefined ? {} : { value: format.weekday(dayOfWeek) })}
          trailing={down}
          onPress={() => fields.setStep('day')}
        />
        <ListRow
          label={t('teacher.availability.editor.starts')}
          {...(start === undefined ? {} : { value: format.wallClock(start) })}
          trailing={down}
          onPress={() => fields.setStep('start')}
        />
      </List>
      <Field label={t('teacher.availability.editor.duration')}>
        <Segmented
          accessibilityLabel={t('teacher.availability.editor.duration')}
          options={SLOT_LENGTHS.map((minutes) => ({
            value: String(minutes),
            label: t('teacher.availability.editor.durationOption', { minutes }),
          }))}
          value={length === undefined ? '' : String(length)}
          onChange={(value) =>
            fields.change({
              length: SLOT_LENGTHS.find((minutes) => String(minutes) === value),
            })
          }
        />
      </Field>
    </>
  );
}

/** The second step: the days, or the quarter hours with `kept`, a start falling between two. */
export function SlotChoices({ fields, kept }: { readonly fields: Fields; readonly kept?: string }) {
  const t = useT();
  const format = useFormatters();
  const { dayOfWeek, start } = fields.draft;
  return (
    <>
      {fields.step === 'day' ? (
        <Picker
          options={WEEK.map((day) => ({
            value: String(day),
            label: format.weekday(day),
          }))}
          {...(dayOfWeek === undefined ? {} : { value: String(dayOfWeek) })}
          onChange={(value) => fields.change({ dayOfWeek: Number(value) })}
        />
      ) : (
        <Picker
          options={startTimes(kept).map((time) => ({
            value: time,
            label: format.wallClock(time),
          }))}
          {...(start === undefined ? {} : { value: start })}
          onChange={(value) => fields.change({ start: value })}
        />
      )}
      <Button
        label={t('common.action.back')}
        variant="ghost"
        layout="block"
        onPress={() => fields.setStep('form')}
      />
    </>
  );
}
