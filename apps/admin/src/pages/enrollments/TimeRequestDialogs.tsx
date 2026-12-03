// 006:T045 of specs/006-programme (B-MW lane g; SRS DEC-125; FR-785; owner-decisions §C3 23): the
// administrator's two actions on a time request, each a dialog with what it does and its mandatory
// reason, its idempotency key minted when the dialog opens and reused on its retry, and the server's
// refusal said in place (`words.ts`' `actionFailure`). The cancel frees the proposed time and keeps
// the request counted; the return takes a closed, counted request off its sender's count (T041's
// `enrollments.cancelTimeRequest`, `.returnTimeRequest`). Both reread the section and the monitor.
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { Banner, Dialog, Field, Icon, IconTile, Input } from '../../design/components';
import { useT } from '../../i18n';
import { useAdmin } from '../../lib/admin-context';
import type { ErrorMessage } from '../../lib/error-message';
import { mintIdempotencyKey } from '../_shared/idempotency-key';
import { type AdminTimeRequest, useRereadTimes } from './queries';
import { actionFailure, partyWord } from './words';

interface ReasonDialogProps {
  readonly title: string;
  readonly effect: string;
  readonly reasonLabel: string;
  readonly confirm: string;
  readonly pending: boolean;
  readonly failure: ErrorMessage | undefined;
  readonly onSend: (reason: string) => void;
  readonly onClose: () => void;
}

/** What the action does, its mandatory reason, and the refusal in place (the monitor's shape). */
function ReasonDialog({
  title,
  effect,
  reasonLabel,
  confirm,
  pending,
  failure,
  onSend,
  onClose,
}: ReasonDialogProps) {
  const t = useT();
  const [reason, setReason] = useState('');
  const trimmed = reason.trim();
  return (
    <Dialog
      open
      title={title}
      leading={<IconTile icon={{ name: 'calendar' }} tone="primary" />}
      note={t('admin.dialogs.confirm.common.footer')}
      actions={[
        {
          label: t('admin.dialogs.confirm.common.cancel'),
          variant: 'secondary',
          disabled: pending,
          onPress: onClose,
        },
        {
          label: confirm,
          disabled: trimmed === '',
          loading: pending,
          onPress: () => {
            if (trimmed === '') return;
            onSend(trimmed);
          },
        },
      ]}
    >
      <section className="section">
        <h3 className="group-label">{t('admin.dialogs.confirm.common.effectsTitle')}</h3>
        <p className="row row--top gap-2 text-callout">
          <Icon name="info" size="sm" />
          <span>{effect}</span>
        </p>
      </section>
      <Field label={reasonLabel}>
        <Input
          value={reason}
          onChangeText={setReason}
          multiline
          placeholder={t('admin.dialogs.confirm.common.reasonPlaceholder')}
        />
      </Field>
      {failure === undefined ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </Dialog>
  );
}

type Action = 'cancel' | 'return';

/** One action on `request`: its words, the call and what follows it. */
export function TimeRequestDialog({
  action,
  request,
  onClose,
}: {
  readonly action: Action;
  readonly request: AdminTimeRequest;
  readonly onClose: () => void;
}) {
  const t = useT();
  const { client } = useAdmin();
  const reread = useRereadTimes();
  const [idempotencyKey] = useState(mintIdempotencyKey);
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  const send = useMutation({
    mutationFn: (reason: string) => {
      const input = { requestId: request.id, reason, idempotencyKey };
      return action === 'cancel'
        ? client.api.enrollments.cancelTimeRequest.mutate(input)
        : client.api.enrollments.returnTimeRequest.mutate(input);
    },
  });
  const party = partyWord(request.sentBy, t);
  const words =
    action === 'cancel'
      ? {
          title: t('admin.enrollments.times.cancel.title'),
          effect: t('admin.enrollments.times.cancel.effect'),
          reasonLabel: t('admin.enrollments.times.cancel.reasonLabel'),
          confirm: t('admin.enrollments.times.cancel.confirm'),
        }
      : {
          title: t('admin.enrollments.times.exclude.title', { party }),
          effect: t('admin.enrollments.times.exclude.effect', { party }),
          reasonLabel: t('admin.enrollments.times.exclude.reasonLabel'),
          confirm: t('admin.enrollments.times.exclude.confirm'),
        };
  return (
    <ReasonDialog
      {...words}
      pending={send.isPending}
      failure={failure}
      onClose={onClose}
      onSend={(reason) => {
        setFailure(undefined);
        send.mutate(reason, {
          onSuccess: () => {
            void reread();
            onClose();
          },
          onError: (error) => setFailure(actionFailure(error)),
        });
      }}
    />
  );
}
