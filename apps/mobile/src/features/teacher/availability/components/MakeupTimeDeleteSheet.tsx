// 003:T132 (SRS DEC-111, FR-PROFILE-4 and FR-PROFILE-9 as amended; B-MK's conflict check §2.5;
// `SlotDisableSheet`'s pattern): the confirmation before a kept make-up time is deleted. It is no
// longer offered for make-up sessions. Offered only on a time with no booked make-up; the server
// decides under its locks, so a time booked or deleted meanwhile, or the minimum, is refused in its
// words here (`makeupDeleteRefusal`) and the times are read again. «إلغاء» closes the sheet, as does
// dismissing it.
import type { MakeupTime } from '@ijazah/contracts';
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, IconTile, Sheet, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { useMakeupTimeActions } from '../api';
import { makeupDeleteRefusal } from '../makeup-times';

export function MakeupTimeDeleteSheet({
  time,
  minimum,
  onCancel,
  onDone,
}: {
  readonly time: MakeupTime;
  /** The minimum the list answered, said in its refusal. */
  readonly minimum: number;
  readonly onCancel: () => void;
  readonly onDone: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const actions = useMakeupTimeActions();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);

  async function remove(): Promise<void> {
    setBusy(true);
    setFailure(null);
    try {
      await actions.remove({ id: time.id });
      onDone();
    } catch (caught: unknown) {
      setFailure(makeupDeleteRefusal(caught, minimum));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onCancel}>
      <View style={{ gap: tokens.space['3'] }}>
        <IconTile icon={{ name: 'trash' }} tone="danger" size="lg" />
        <Text variant="title-3">
          {t('teacher.makeupTimes.deleteSheet.title', {
            day: format.weekday(time.dayOfWeek),
            time: format.wallClock(time.startTimeLocal),
          })}
        </Text>
        <Text tone="muted">{t('teacher.makeupTimes.deleteSheet.text')}</Text>
      </View>
      {failure !== null ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      ) : null}
      <View style={{ gap: tokens.space['2'] }}>
        <Button
          label={t('teacher.makeupTimes.deleteSheet.confirm')}
          variant="danger"
          layout="block"
          loading={busy}
          disabled={busy}
          onPress={() => void remove()}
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
