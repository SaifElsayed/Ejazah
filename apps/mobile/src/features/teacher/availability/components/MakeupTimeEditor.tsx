// 003:T132 (SRS DEC-111, FR-PROFILE-4 as amended; B-MK's conflict check §2.5): a new make-up time,
// in one sheet with the weekly slot's parts (`SlotFields`): the day, the start from the quarter
// hours and 30, 45 or 60 minutes, read in the teacher's zone. Created keyed, one key per opening of
// the editor (FR-106). `SLOT_OVERLAP` (a weekly slot or another make-up time on those minutes) is
// said in place and the editor stays open; any other failure is the generic one (T065). A make-up
// time is never edited: the teacher deletes one and adds another (FR-PROFILE-9 as amended).
import { cityOf } from '@ijazah/time/cities';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, Sheet } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useMakeupTimeActions } from '../api';
import { makeupCreateRefusal } from '../makeup-times';
import type { SlotLength } from '../week';
import { SlotFields, StartTimes } from './SlotFields';

export function MakeupTimeEditor({
  timezone,
  onClose,
}: {
  /** The teacher's zone, the new time's. */
  readonly timezone: string;
  readonly onClose: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const actions = useMakeupTimeActions();
  const [idempotencyKey] = useState(() => Crypto.randomUUID());
  const [dayOfWeek, setDayOfWeek] = useState<number>();
  const [start, setStart] = useState<string>();
  const [length, setLength] = useState<SlotLength>();
  const [step, setStep] = useState<'form' | 'start'>('form');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ErrorMessage | null>(null);
  const city = cityOf(timezone, locale) ?? timezone;
  const title = t('teacher.makeupTimes.editor.newTitle');

  async function save(): Promise<void> {
    if (dayOfWeek === undefined || start === undefined || length === undefined) return;
    setBusy(true);
    setProblem(null);
    try {
      await actions.create({
        dayOfWeek,
        startTimeLocal: start,
        durationMinutes: length,
        idempotencyKey,
      });
      onClose();
    } catch (caught: unknown) {
      setProblem(makeupCreateRefusal(caught));
    } finally {
      setBusy(false);
    }
  }

  if (step === 'start') {
    return (
      <Sheet open onClose={onClose} title={title}>
        <StartTimes
          {...(start === undefined ? {} : { value: start })}
          onChange={(value) => {
            setStart(value);
            setStep('form');
          }}
          onBack={() => setStep('form')}
        />
      </Sheet>
    );
  }

  return (
    <Sheet open onClose={onClose} title={title}>
      {problem === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(problem.key, problem.values)}
        </Banner>
      )}
      <SlotFields
        {...(dayOfWeek === undefined ? {} : { dayOfWeek })}
        onDay={setDayOfWeek}
        {...(start === undefined ? {} : { start })}
        onOpenStarts={() => setStep('start')}
        {...(length === undefined ? {} : { length })}
        onLength={setLength}
        city={city}
      />
      <View style={{ gap: tokens.space['2'] }}>
        <Button
          label={t('teacher.makeupTimes.editor.save')}
          layout="block"
          loading={busy}
          disabled={busy || dayOfWeek === undefined || start === undefined || length === undefined}
          onPress={() => void save()}
        />
      </View>
    </Sheet>
  );
}
