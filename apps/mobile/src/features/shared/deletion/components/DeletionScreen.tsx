// T084 (FR-140, ADR 0015 D1): the frame both deletion screens draw (DeleteAccount and
// DeleteAccountTeacher): the nav header, the warning banner, «ما يُحذف» with its x marks and «ما
// يبقى» with its checks, the typed word with its hint, then the danger button, disabled until the
// word is either language's, and «إلغاء». The danger button opens the role's last confirmation
// (`sheet`) with the word the contract takes. Each role passes its own copy, so the student and the
// teacher trees never share a sentence by accident.
//
// R1 T206 (SRS DEC-136; frame «حذف الحساب»): the deletion closes the account at once and erases it
// when the grace ends, so the banner and the deleted and kept lists give way to two lines saying so
// (`lines`), with no number the server did not give; then the word, its hint that a new sign-in
// follows, and the button.
import type { MeOutput } from '@ijazah/contracts';
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';

import { ActionBar, Button, Field, Input, NavHeader, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useMe } from '../../../../lib/account';
import { AccountLoading } from '../../account';
import { StackScreen } from '../../screen';
import { NotLoaded } from '../../states';
import { confirmationOf, type DeletionConfirmation } from '../api';

export interface DeletionCopy {
  readonly title: string;
  /** R1 T206: what the deletion does now and at the grace's end, and how to cancel it meanwhile. */
  readonly lines: readonly string[];
  readonly confirmLabel: string;
  readonly confirmHint: string;
  readonly submit: string;
  readonly cancel: string;
}

export function DeletionScreen({
  copy,
  onLeave,
  sheet,
}: {
  readonly copy: DeletionCopy;
  /** Back and «إلغاء»: where the role's account tab is. */
  readonly onLeave: () => void;
  /** The role's last confirmation, open once the word is typed and the button pressed. */
  readonly sheet: (props: {
    readonly confirmation: DeletionConfirmation;
    readonly me: MeOutput;
    readonly onClose: () => void;
  }) => ReactNode;
}) {
  const me = useMe();
  const [typed, setTyped] = useState('');
  const [confirming, setConfirming] = useState<DeletionConfirmation | null>(null);
  const confirmation = confirmationOf(typed);
  const account = me.data;
  return (
    <StackScreen
      header={<NavHeader title={copy.title} back={{ kind: 'back', onPress: onLeave }} />}
      footer={
        <ActionBar>
          <Button
            label={copy.submit}
            variant="danger"
            icon={{ name: 'trash' }}
            layout="block"
            disabled={confirmation === null || account === undefined}
            onPress={() => setConfirming(confirmation)}
          />
          <Button label={copy.cancel} variant="ghost" layout="block" onPress={onLeave} />
        </ActionBar>
      }
    >
      {account === undefined ? (
        <NotLoaded
          failed={me.isError}
          error={me.error}
          onRetry={() => void me.refetch()}
          loading={<AccountLoading />}
        />
      ) : (
        <>
          <View style={{ gap: tokens.space['3'] }}>
            {copy.lines.map((line) => (
              <Text key={line}>{line}</Text>
            ))}
          </View>
          <Field label={copy.confirmLabel} hint={copy.confirmHint}>
            <Input value={typed} onChangeText={setTyped} />
          </Field>
          {confirming === null
            ? null
            : sheet({ confirmation: confirming, me: account, onClose: () => setConfirming(null) })}
        </>
      )}
    </StackScreen>
  );
}
