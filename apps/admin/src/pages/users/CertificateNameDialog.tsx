// 005:T042 (V8; FR-602): the student's name on the ijazah, set or corrected by an administrator
// (`users.setCertificateName`), from the student's record, from a request not decided yet and from an
// ijazah not signed off. It says the name now, what the change prints and that a signed ijazah stays,
// then asks for the new name and a mandatory reason. The name is checked by the contract's own rule
// before it is sent; the key is minted when the dialog opens, so a retry is the same change. Once done
// it closes, and the record, the request, the ijazah and their lists are read again.
import { certificateName } from '@ijazah/contracts';
import { adminReason } from '@ijazah/contracts/admin';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Banner, Dialog, Field, Icon, IconTile, Input } from '../../design/components';
import { useT } from '../../i18n';
import { useAdmin } from '../../lib/admin-context';
import { errorCodeOf, errorDetailsOf } from '../../lib/client';
import { type ErrorMessage, errorMessageKey } from '../../lib/error-message';
import { mintIdempotencyKey } from '../_shared/idempotency-key';
import { IJAZAH_REQUESTS, IJAZAHS } from '../ijazahs/queries';
import { useRereadUsers } from './queries';

const REASON_MAX = adminReason.maxLength ?? Number.POSITIVE_INFINITY;
const NAME_LENGTH = { min: certificateName.minLength ?? 0, max: certificateName.maxLength ?? 0 };

const INVALID: ErrorMessage = { key: 'admin.dialogs.certificateName.invalid' };

function failureOf(error: unknown): ErrorMessage {
  const code = errorCodeOf(error);
  if (code === 'NOT_FOUND') return { key: 'admin.users.lift.refused.notFound' };
  if (code === 'VALIDATION_FAILED' && errorDetailsOf(error).some(({ path }) => path === 'name')) {
    return INVALID;
  }
  return errorMessageKey(error, 'admin.dialogs.submitError');
}

export interface CertificateNameDialogProps {
  readonly student: { readonly userId: string; readonly displayName: string };
  /** The name held or printed now; null while the student has written none. */
  readonly current: string | null;
  readonly onClose: () => void;
}

export function CertificateNameDialog({ student, current, onClose }: CertificateNameDialogProps) {
  const t = useT();
  const { client } = useAdmin();
  const queries = useQueryClient();
  const rereadUsers = useRereadUsers();
  const [idempotencyKey] = useState(mintIdempotencyKey);
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const send = useMutation({
    mutationFn: (asked: { readonly name: string; readonly reason: string }) =>
      client.api.users.setCertificateName.mutate({
        targetUserId: student.userId,
        ...asked,
        idempotencyKey,
      }),
  });
  const trimmed = reason.trim();
  const sendable = name.trim() !== '' && trimmed !== '' && trimmed.length <= REASON_MAX;

  const save = () => {
    if (!sendable) return;
    const checked = certificateName.safeParse(name);
    if (!checked.success) {
      setFailure(INVALID);
      return;
    }
    setFailure(null);
    send.mutate(
      { name: checked.data, reason: trimmed },
      {
        onSuccess: () => {
          onClose();
          void rereadUsers();
          void queries.invalidateQueries({ queryKey: IJAZAHS });
          void queries.invalidateQueries({ queryKey: IJAZAH_REQUESTS });
        },
        onError: (error) => setFailure(failureOf(error)),
      },
    );
  };

  return (
    <Dialog
      open
      title={t('admin.dialogs.certificateName.title', { name: student.displayName })}
      subtitle={
        current === null
          ? t('admin.dialogs.certificateName.currentNone')
          : t('admin.dialogs.certificateName.current', { name: current })
      }
      leading={<IconTile icon={{ name: 'pencil' }} tone="primary" />}
      note={t('admin.dialogs.confirm.common.footer')}
      actions={[
        {
          label: t('admin.dialogs.confirm.common.cancel'),
          variant: 'secondary',
          disabled: send.isPending,
          onPress: onClose,
        },
        {
          label: t('admin.dialogs.certificateName.confirm'),
          disabled: !sendable || send.isPending,
          loading: send.isPending,
          onPress: save,
        },
      ]}
    >
      <section className="section">
        <h3 className="group-label">{t('admin.dialogs.confirm.common.effectsTitle')}</h3>
        {(['next', 'unsigned', 'signed'] as const).map((effect) => (
          <p key={effect} className="row row--top gap-2 text-callout">
            <Icon name="info" size="sm" />
            <span>{t(`admin.dialogs.certificateName.effects.${effect}`)}</span>
          </p>
        ))}
      </section>
      <Field
        label={t('admin.dialogs.certificateName.nameLabel')}
        hint={t('admin.dialogs.certificateName.nameHint', NAME_LENGTH)}
      >
        <Input value={name} onChangeText={setName} />
      </Field>
      <Field label={t('admin.dialogs.certificateName.reasonLabel')}>
        <Input
          value={reason}
          onChangeText={setReason}
          multiline
          placeholder={t('admin.dialogs.confirm.common.reasonPlaceholder')}
        />
      </Field>
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </Dialog>
  );
}
