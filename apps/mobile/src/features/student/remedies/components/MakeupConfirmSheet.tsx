// 003:T133 of specs/003-booking (SRS DEC-111, FR-MAKEUP-3 as amended; B-MK's conflict check §2.5):
// one free occurrence of the teacher's make-up times, confirmed and booked at once
// (`sessions.remedy.book`). The sheet shows its date and time in the time's zone and the viewer's
// (`ZoneLines`) and sends it under the key the picker minted when it opened the sheet, kept for this
// opening's retry. A refusal that the time is no longer free closes the sheet with the picker's notice
// (the options are read again); any other failure stays here in `useSend`'s words for the retry.
// 002:T266 (PR #185 r1 m15; frame 133, `mkc`): «الموعد» and «المدة» in rows, the line in the muted small
// text, «حجز الموعد» over «تراجع».
import type { MakeupOption, SessionsGetOutput } from '@ijazah/contracts';
import { View } from 'react-native';

import { Button, List, ListRow, Sheet, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { ZoneLines } from '../../../shared/room/components/ZoneLines';
import { isNoLongerFree, useRemedyActions } from '../api';
import { Failure } from './Failure';
import { useSend } from './use-send';

export function MakeupConfirmSheet({
  session,
  option,
  idempotencyKey,
  viewerZone,
  onNoLongerFree,
  onClose,
}: {
  readonly session: SessionsGetOutput;
  readonly option: MakeupOption;
  readonly idempotencyKey: string;
  readonly viewerZone: string;
  readonly onNoLongerFree: () => void;
  readonly onClose: () => void;
}) {
  const t = useT();
  const actions = useRemedyActions(session);
  const { busy, failure, send } = useSend(onClose);
  const book = () =>
    send(async () => {
      try {
        await actions.book(option, idempotencyKey);
      } catch (error) {
        if (!isNoLongerFree(error)) throw error;
        onNoLongerFree();
      }
    });
  return (
    <Sheet open onClose={onClose} title={t('student.makeupTimes.confirm.title')}>
      <Failure failure={failure} />
      <List>
        <ListRow
          label={t('session.pre.startsAt')}
          value={
            <ZoneLines
              instant={option.startsAt}
              sessionZone={option.timezone}
              viewerZone={viewerZone}
            />
          }
        />
        <ListRow
          label={t('session.pre.duration')}
          value={t('common.format.duration', { minutes: session.lengthMinutes })}
        />
      </List>
      <Text variant="callout" tone="muted">
        {t('student.makeupTimes.confirm.text')}
      </Text>
      <View style={{ gap: tokens.space['2'] }}>
        <Button
          label={t('student.makeupTimes.confirm.book')}
          layout="block"
          loading={busy}
          disabled={busy}
          onPress={() => void book()}
        />
        <Button
          label={t('student.makeupTimes.confirm.back')}
          variant="ghost"
          layout="block"
          onPress={onClose}
        />
      </View>
    </Sheet>
  );
}
