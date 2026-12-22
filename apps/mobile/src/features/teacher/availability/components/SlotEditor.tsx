// T022 (FR-313, FR-317, FR-318; screens.md §13 SlotEditor): one of the teacher's slots, in a sheet:
// the day, the start and the length (`SlotFields`), read in the slot's own zone. An edit sends only
// what changed; `SLOT_OVERLAP` and `SLOT_IN_USE` are said in place and the editor stays open. A free
// slot is disabled at once; a disabled one is enabled again with «تفعيل الموعد». A booked slot opens
// here too, its day, start and length shown fixed with the reason (FR-318) and nothing to save, and
// is disabled through `SlotDisableSheet` (FR-PROFILE-9; the owner's decision of 2026-11-02, B26).
// 006:T028 (B-FA; the owner's addition 2 and «موافق عالكل» of 2026-12-01): while a recitation renewal
// holds the slot (`renewalHold`), its save and its disable are drawn disabled under the caption naming
// the student and the renewal window's end; the server's `SLOT_IN_USE` (`renewal_open`) stays the guard.
// 002:T245 (te50; design note 50ض2): «حفظ» and a grey «إيقاف الحجز» side by side, as it can be undone.
// A new time is `NewTimeSheet`'s.
import type { TeacherSlot } from '@ijazah/contracts';
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, List, ListRow, Sheet, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { useSlotActions } from '../api';
import { slotRefusal } from '../makeup-times';
import { changeOf } from '../week';
import { RenewalHoldCaption } from './DayBlock';
import { SlotDisableSheet } from './SlotDisableSheet';
import { SlotChoices, SlotFields, useSlotFields } from './SlotFields';

export function SlotEditor({
  slot,
  onClose,
}: {
  readonly slot: TeacherSlot;
  readonly onClose: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const actions = useSlotActions();
  const fields = useSlotFields({
    dayOfWeek: slot.dayOfWeek,
    start: slot.startTimeLocal,
    length: slot.durationMinutes,
  });
  const [stopping, setStopping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ErrorMessage | null>(null);
  const { dayOfWeek, start, length } = fields.draft;
  const booked = slot.state === 'booked';
  const held = slot.renewalHold;

  if (stopping) {
    return <SlotDisableSheet slot={slot} onCancel={() => setStopping(false)} onDone={onClose} />;
  }

  async function send(change: Parameters<typeof actions.update>[0]): Promise<void> {
    setBusy(true);
    setProblem(null);
    try {
      await actions.update(change);
      onClose();
    } catch (caught: unknown) {
      setProblem(slotRefusal(caught));
    } finally {
      setBusy(false);
    }
  }

  function save(): void {
    if (dayOfWeek === undefined || start === undefined || length === undefined) return;
    const change = changeOf(slot, {
      dayOfWeek,
      startTimeLocal: start,
      durationMinutes: length,
    });
    if (Object.keys(change).length === 0) onClose();
    else void send({ slotId: slot.id, ...change });
  }

  function disable(): void {
    if (held !== undefined) return;
    if (booked) setStopping(true);
    else void send({ slotId: slot.id, isActive: false });
  }

  if (fields.step !== 'form') {
    return (
      <Sheet open onClose={onClose} title={t('teacher.availability.editor.title')}>
        <SlotChoices fields={fields} kept={slot.startTimeLocal} />
      </Sheet>
    );
  }
  return (
    <Sheet open onClose={onClose} title={t('teacher.availability.editor.title')}>
      {problem === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(problem.key, problem.values)}
        </Banner>
      )}
      {booked ? (
        <>
          <List>
            <ListRow
              label={t('teacher.availability.editor.day')}
              value={format.weekday(slot.dayOfWeek)}
            />
            <ListRow
              label={t('teacher.availability.editor.starts')}
              value={format.wallClock(slot.startTimeLocal)}
            />
            <ListRow
              label={t('teacher.availability.editor.duration')}
              value={t('teacher.availability.editor.durationOption', {
                minutes: slot.durationMinutes,
              })}
            />
          </List>
          <Text variant="caption" tone="muted">
            {t('teacher.availability.editor.error.inUse')}
          </Text>
        </>
      ) : (
        <SlotFields fields={fields} />
      )}
      {held === undefined ? null : <RenewalHoldCaption hold={held} zone={slot.timezone} />}
      <View style={{ flexDirection: 'row', gap: tokens.space['2'] }}>
        {booked ? null : (
          <Button
            label={t('teacher.availability.editor.save')}
            layout="grow"
            loading={busy}
            disabled={busy || held !== undefined}
            onPress={save}
          />
        )}
        {slot.isActive ? (
          <Button
            label={t('teacher.availability.editor.disable')}
            variant="secondary"
            layout="grow"
            disabled={busy || held !== undefined}
            onPress={disable}
          />
        ) : (
          <Button
            label={t('teacher.availability.editor.enable')}
            variant="secondary"
            layout="grow"
            disabled={busy}
            onPress={() => void send({ slotId: slot.id, isActive: true })}
          />
        )}
      </View>
    </Sheet>
  );
}
