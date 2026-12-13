// 003:T140 (SRS DEC-134; FR-390, FR-391 as amended; the notes items 23 → 50و, 50ط): the details' two
// buttons, «المحادثة» and «تغيير الموعد», side by side. «تغيير الموعد» opens what develop already
// offers until `004:` T090 (Batch R3) points it at its choice sheet: the cancellation request of the
// next session (on that session's page, where its panel decides whether it may be sent), and, on a
// programme, the weekly times with their swap (the role's own component). It is drawn only when one
// of them is there, so it is never a dead button. The sheet's rows: the title in the row size, the
// explanation small (50ط). The server decides every request; this draws.
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';

import { Button, List, ListRow, Sheet, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';

export interface ChangeTimeOptions {
  /** The next session's cancellation request: its time, and the page it is sent from. */
  readonly cancelOne?: { readonly when: string; readonly onPress: () => void };
  /** The programme's weekly times with their swap, the role's own component. */
  readonly weekly?: ReactNode;
}

export function DetailButtons({
  onChat,
  change,
}: {
  /** Absent while the chat cannot be reached (`chatReachable`). */
  readonly onChat?: (() => void) | undefined;
  readonly change: ChangeTimeOptions;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const changeable = change.cancelOne !== undefined || change.weekly !== undefined;
  if (onChat === undefined && !changeable) return null;
  return (
    <View style={{ flexDirection: 'row', gap: tokens.space['2'] }}>
      {onChat === undefined ? null : (
        <Button
          label={t('chat.thread.title')}
          variant="secondary"
          size="md"
          layout="grow"
          icon={{ name: 'message-square' }}
          onPress={onChat}
        />
      )}
      {changeable ? (
        <Button
          label={t('common.enrollmentDetails.changeTime')}
          variant="secondary"
          size="md"
          layout="grow"
          icon={{ name: 'calendar' }}
          onPress={() => setOpen(true)}
        />
      ) : null}
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={t('common.enrollmentDetails.changeTime')}
      >
        {change.cancelOne === undefined ? null : (
          <List>
            <ListRow
              label={
                <View style={{ gap: tokens.space['1'] }}>
                  <Text weight="medium">{t('common.enrollmentDetails.cancelOne')}</Text>
                  <Text variant="caption" tone="muted">
                    {change.cancelOne.when}
                  </Text>
                </View>
              }
              onPress={() => {
                setOpen(false);
                change.cancelOne?.onPress();
              }}
            />
          </List>
        )}
        {change.weekly}
      </Sheet>
    </View>
  );
}
