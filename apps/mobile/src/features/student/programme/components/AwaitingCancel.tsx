// 006:T083 (SRS DEC-199): «إلغاء الطلب» on the page awaiting the offer, to a student who has paid nothing
// for this request (`awaitingCancelOpen`), behind a confirmation that says what happens: the weekly time
// is freed, a free assessment stays counted (FR-744), an earlier fee stays the student's (DEC-186).
import type { ProgrammeGetOutput } from '@ijazah/contracts';
import { useState } from 'react';

import { Button, Sheet, Text } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { awaitingCancelOpen } from '../gates';

export function AwaitingCancel({
  programme,
  gender,
  busy,
  onCancel,
}: {
  readonly programme: ProgrammeGetOutput;
  readonly gender: 'male' | 'female';
  /** Whether the cancellation is being sent; `held` while another act is. */
  readonly busy: 'sending' | 'held' | null;
  readonly onCancel: () => void;
}) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  if (!awaitingCancelOpen(programme)) return null;
  const close = () => setAsking(false);
  return (
    <>
      <Button
        label={t('programme.student.awaiting.cancel.action')}
        variant="ghost"
        layout="block"
        loading={busy === 'sending'}
        disabled={busy === 'held'}
        onPress={() => setAsking(true)}
      />
      {asking ? (
        <Sheet open onClose={close} title={t('programme.student.awaiting.cancel.title')}>
          <Text tone="muted">{t('programme.student.awaiting.cancel.text')}</Text>
          {programme.assessmentKind === 'free' ? (
            <Text tone="muted">{t('programme.student.awaiting.cancel.free')}</Text>
          ) : null}
          {programme.feeCarries === true ? (
            <Text tone="muted">{t('programme.student.feeCarries', { gender })}</Text>
          ) : null}
          <Button
            label={t('programme.student.awaiting.cancel.confirm')}
            variant="danger"
            layout="block"
            onPress={() => {
              close();
              onCancel();
            }}
          />
          <Button
            label={t('programme.student.cancel.dialog.keep')}
            variant="ghost"
            layout="block"
            onPress={close}
          />
        </Sheet>
      ) : null}
    </>
  );
}
