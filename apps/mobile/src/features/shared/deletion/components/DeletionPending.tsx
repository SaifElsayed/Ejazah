// R1 T206 (SRS DEC-136; FR-AUTH-14, FR-AUTH-15 as amended; frame «الدخول أثناء مهلة الحذف»): the
// landing of a sign-in during a deletion's grace. The root draws it in place of every route while
// `account.me` answers `pending.deletion` (app/_layout.tsx), so nothing else is reachable: the date
// the account may be erased from (the server's `erasesAt`, in the account's zone), «إلغاء الحذف»,
// which restores the account (`account.cancelDeletion`) and lands where `account.me` then says, and
// «تسجيل الخروج». A failed cancel says so in place, with `genericErrorKey`.
import type { MeOutput } from '@ijazah/contracts';
import { useState } from 'react';
import { View } from 'react-native';

import { ActionBar, Banner, Button, IconTile, PageIntro } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { StackScreen } from '../../screen';
import { useCancelDeletion } from '../cancel';

export function DeletionPending({
  account,
  erasesAt,
}: {
  readonly account: Pick<MeOutput, 'timezone'>;
  readonly erasesAt: string;
}) {
  const t = useT();
  const format = useFormatters();
  const pending = useCancelDeletion();
  const [busy, setBusy] = useState<'cancel' | 'signOut' | null>(null);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);

  async function cancel(): Promise<void> {
    setFailure(null);
    setBusy('cancel');
    try {
      await pending.cancel();
    } catch (caught: unknown) {
      setFailure(genericErrorKey(caught, 'common.state.actionError'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <StackScreen
      header={<View style={{ height: tokens.space['6'] }} />}
      footer={
        <ActionBar>
          <Button
            label={t('account.deletionPending.cancel')}
            layout="block"
            loading={busy === 'cancel'}
            disabled={busy !== null}
            onPress={() => void cancel()}
          />
          <Button
            label={t('account.deletionPending.signOut')}
            variant="ghost"
            layout="block"
            disabled={busy !== null}
            onPress={() => {
              setBusy('signOut');
              void pending.signOut();
            }}
          />
        </ActionBar>
      }
    >
      <IconTile icon={{ name: 'trash' }} tone="warning" size="xl" />
      <PageIntro
        title={t('account.deletionPending.title', {
          date: format.fullDate(erasesAt, account.timezone),
        })}
        lede={t('account.deletionPending.lede')}
      />
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </StackScreen>
  );
}
