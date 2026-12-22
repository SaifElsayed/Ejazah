// 003:T140 (SRS DEC-134; FR-390, FR-391 as amended; the notes items 23 → 50و, 50ط): the details' two
// buttons, «المحادثة» and «تغيير الموعد», side by side. «تغيير الموعد» opens what develop already
// offers until `004:` T090 (Batch R3) points it at its choice sheet: the cancellation request of the
// next session (on that session's page, where its panel decides whether it may be sent), and, on a
// programme, the weekly times with their swap (the role's own component). It is drawn only when one
// of them is there, so it is never a dead button. The sheet's rows: the title in the row size, the
// explanation small (50ط). The server decides every request; this draws.
//
// 004:T090 (SRS DEC-132; the notes items 23 → 50و, 50ط): the sheet is the choice. «حلقة واحدة فقط»,
// its small line and the next session's time, leads to that session's page, where its move request is
// sent; the caller leaves it out while the move request's switch is off. «موعدك كل أسبوع» stands above
// the role's weekly component (`006:` T041's weekly change, unchanged).
//
// 002:T238 (frame st75, `chg` app.js:348; the owner's yes of 2026-12-19): two equal rows, each with
// its icon (calendar, refresh-cw), its title, its small line and a chevron, each opening its own sheet:
// the sheet closes, then the row's action runs. No time line under «حلقة واحدة فقط».
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Icon, List, ListRow, Sheet, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';

export interface ChangeTimeOptions {
  /** 004:T090, 002:T238: «حلقة واحدة فقط», opening the move request's sheet. */
  readonly moveOne?: { readonly onPress: () => void };
  /** 002:T238: «موعدك كل أسبوع», opening the role's weekly change. */
  readonly weekly?: { readonly onPress: () => void };
}

const ROWS = [
  {
    key: 'moveOne',
    icon: 'calendar',
    title: 'common.enrollmentDetails.cancelOne',
    line: 'common.enrollmentDetails.moveOneText',
  },
  {
    key: 'weekly',
    icon: 'refresh-cw',
    title: 'common.enrollmentDetails.weekly',
    line: 'common.enrollmentDetails.weeklyText',
  },
] as const satisfies readonly {
  key: keyof ChangeTimeOptions;
  icon: string;
  title: MessageKey;
  line: MessageKey;
}[];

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
  const changeable = change.moveOne !== undefined || change.weekly !== undefined;
  if (onChat === undefined && !changeable) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
      {onChat === undefined ? null : (
        <Button
          label={t('chat.thread.title')}
          variant="secondary"
          size="md"
          layout="half"
          icon={{ name: 'message-square', size: 'sm' }}
          onPress={onChat}
        />
      )}
      {changeable ? (
        <Button
          label={t('common.enrollmentDetails.changeTime')}
          variant="secondary"
          size="md"
          layout="half"
          icon={{ name: 'calendar', size: 'sm' }}
          onPress={() => setOpen(true)}
        />
      ) : null}
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={t('common.enrollmentDetails.changeTime')}
      >
        <View style={{ gap: tokens.space['3'] }}>
          {ROWS.map((row) => {
            const option = change[row.key];
            if (option === undefined) return null;
            return (
              <List key={row.key}>
                <ListRow
                  leading={<Icon name={row.icon} size="md" tone="primary" />}
                  label={
                    <View style={{ gap: tokens.space['1'] }}>
                      <Text weight="medium">{t(row.title)}</Text>
                      <Text variant="caption" tone="muted">
                        {t(row.line)}
                      </Text>
                    </View>
                  }
                  onPress={() => {
                    setOpen(false);
                    option.onPress();
                  }}
                />
              </List>
            );
          })}
        </View>
      </Sheet>
    </View>
  );
}
