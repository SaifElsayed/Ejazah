// T022 (FR-314, FR-318; screens.md §13 SlotDisableSheet): the confirmation before a booked slot is
// disabled. It is no longer offered for new holds, the sessions booked on it keep their times, and
// it can be enabled again. «إلغاء» returns to the editor, as does dismissing the sheet.
// 002:T245 (diff E G4; te84): the slot and who holds it as two rows, and the text naming the student
// and the last session booked on it so far, not an end (`booking`; PR #183 r1 m2); the confirm primary, as it can be undone. A slot held by an unpaid
// booking alone, a deleted student, or an older server: the text without a name.
// 006:T028 (B-FA; the owner's «موافق عالكل» of 2026-12-01): a slot a recitation renewal holds keeps its
// confirm disabled under the caption, should the sheet open on it.
import type { TeacherSlot } from '@ijazah/contracts';
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, List, ListRow, Sheet, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { usePartyName } from '../../../../lib/party';
import { useSlotActions } from '../api';
import { RenewalHoldCaption } from './DayBlock';

export function SlotDisableSheet({
  slot,
  onCancel,
  onDone,
}: {
  readonly slot: TeacherSlot;
  readonly onCancel: () => void;
  readonly onDone: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const partyName = usePartyName();
  const actions = useSlotActions();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);

  const held = slot.renewalHold;
  const { booking } = slot;
  const day = format.weekday(slot.dayOfWeek);
  const time = format.wallClock(slot.startTimeLocal);
  const named =
    booking === undefined
      ? null
      : {
          student: partyName(booking.student, 'student'),
          date: format.calendarDate(booking.until),
        };

  async function disable(): Promise<void> {
    if (held !== undefined) return;
    setBusy(true);
    setFailure(null);
    try {
      await actions.update({ slotId: slot.id, isActive: false });
      onDone();
    } catch (caught: unknown) {
      setFailure(genericErrorKey(caught, 'common.state.actionError'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onCancel}
      title={t('teacher.availability.disableSheet.title', { day, time })}
    >
      <List>
        <ListRow
          label={t('teacher.availability.disableSheet.contextLine', {
            day,
            time,
          })}
          value={t('common.format.duration', { minutes: slot.durationMinutes })}
        />
        {named === null ? null : (
          <ListRow
            label={t('teacher.availability.disableSheet.booked')}
            value={t('teacher.availability.disableSheet.bookedLine', named)}
          />
        )}
      </List>
      <Text variant="callout" tone="muted">
        {named === null || booking?.student.displayNameOrNull == null
          ? t('teacher.availability.disableSheet.textBooked')
          : t('teacher.availability.disableSheet.text', named)}
      </Text>
      {held === undefined ? null : <RenewalHoldCaption hold={held} zone={slot.timezone} />}
      {failure !== null ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      ) : null}
      <View style={{ gap: tokens.space['2'] }}>
        <Button
          label={t('teacher.availability.disableSheet.confirm')}
          layout="block"
          loading={busy}
          disabled={busy || held !== undefined}
          onPress={() => void disable()}
        />
        <Button
          label={t('common.action.cancel')}
          variant="ghost"
          layout="block"
          disabled={busy}
          onPress={onCancel}
        />
      </View>
    </Sheet>
  );
}
