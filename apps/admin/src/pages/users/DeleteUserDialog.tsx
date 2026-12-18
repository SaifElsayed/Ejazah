// 002:T223 (decision 31; FR-512; `users.delete`, admin-surface.md): an administrator deletes an
// account at its owner's request, in the panel's three steps (`programmes/FreeOfferDialogs.tsx`, as
// `settings/SettingDialog.tsx` takes them) ⚠️ irreversible. There is no grace here: the account is
// erased at once (identity's `deletion.service.ts`), and the dialog says so at its first step and
// beside its last button.
// - The first step says what happens, with the running subscriptions a student's deletion ends. A
//   teacher who has any is refused by the server, so the step says so and goes no further.
// - The typed word is the panel's own guard: the published input has no field for it.
// - The last step takes the reason, which records the owner's request. Only it sends, with the key
//   minted when the dialog opened; a refusal is said in place by its cause.
// - 002:T230: and a current code of one's own second factor, as the admins page's dialogs ask it
//   (T149, `settings/admins/AdminDialogs.tsx`), in their words; a wrong or spent one said in place,
//   cleared by the next.
import { adminReason } from '@ijazah/contracts/admin';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { Banner, Dialog, Field, IconTile, Input, Otp, Steps } from '../../design/components';
import { type MessageKey, useT } from '../../i18n';
import { useAdmin } from '../../lib/admin-context';
import { errorCodeOf, errorDetailsOf } from '../../lib/client';
import { type ErrorMessage, errorMessageKey } from '../../lib/error-message';
import { mintIdempotencyKey } from '../_shared/idempotency-key';
import {
  actionsOf,
  Line,
  Refused,
  STEP_KEYS,
  useStepped,
  WordStep,
} from '../programmes/FreeOfferDialogs';
import { type UserRecord, useRereadUsers } from './queries';

const REASON_MAX = adminReason.maxLength ?? Number.POSITIVE_INFINITY;
/** 002:T230: a code of one's own second factor, as the admins page's dialogs count it. */
const CODE_LENGTH = 6;

/** Why a teacher's account is not deleted yet (the server's `cause`). */
const REFUSED: Readonly<Record<string, MessageKey>> = {
  active_enrollments: 'admin.dialogs.deleteUser.refused.activeEnrollments',
  pending_ijazah_requests: 'admin.dialogs.deleteUser.refused.pendingIjazahRequests',
  open_cases: 'admin.dialogs.deleteUser.refused.openCases',
};

function failureOf(error: unknown): ErrorMessage {
  if (errorCodeOf(error) === 'CODE_INVALID') return { key: 'admin.admins.recovery.codeInvalid' };
  if (errorCodeOf(error) === 'NOT_FOUND') {
    return { key: 'admin.dialogs.deleteUser.refused.notFound' };
  }
  const cause = errorDetailsOf(error).find(
    ({ path, code }) => path === 'cause' && Object.hasOwn(REFUSED, code),
  );
  return cause === undefined
    ? errorMessageKey(error, 'admin.dialogs.submitError')
    : { key: REFUSED[cause.code] as MessageKey };
}

export function DeleteUserDialog({
  record,
  name,
  onClose,
}: {
  readonly record: UserRecord;
  readonly name: string;
  readonly onClose: () => void;
}) {
  const t = useT();
  const { client } = useAdmin();
  const reread = useRereadUsers();
  const stepped = useStepped();
  const [idempotencyKey] = useState(mintIdempotencyKey);
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('');
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const send = useMutation({
    mutationFn: ({ asked, typedCode }: { readonly asked: string; readonly typedCode: string }) =>
      client.api.users.delete.mutate({
        targetUserId: record.userId,
        reason: asked,
        idempotencyKey,
        code: typedCode,
      }),
  });

  const word = t('admin.dialogs.deleteUser.word');
  const running = record.runningEnrollments;
  const refusedNow = record.role === 'teacher' && running !== undefined && running > 0;
  const trimmed = reason.trim();
  const sendable = trimmed !== '' && trimmed.length <= REASON_MAX && code.length === CODE_LENGTH;
  const now = <Line icon="triangle-alert" text={t('admin.dialogs.deleteUser.effects.now')} />;

  const [first, last] = actionsOf(t, stepped, {
    canNext: stepped.step === 0 || typed.trim() === word,
    pending: send.isPending,
    onClose,
    act: {
      label: t('admin.dialogs.deleteUser.confirm'),
      danger: true,
      onPress: () => {
        if (!sendable) return;
        setFailure(null);
        send.mutate(
          { asked: trimmed, typedCode: code },
          {
            onSuccess: () => {
              onClose();
              void reread();
            },
            onError: (error) => setFailure(failureOf(error)),
          },
        );
      },
    },
  });
  const lastStep = stepped.step === STEP_KEYS.length - 1;

  return (
    <Dialog
      open
      title={t('admin.dialogs.deleteUser.title', { name })}
      leading={<IconTile icon={{ name: 'trash' }} tone="danger" />}
      note={t('admin.dialogs.confirm.common.footer')}
      actions={[
        ...(first === undefined ? [] : [first]),
        ...(last === undefined || refusedNow
          ? []
          : [lastStep ? { ...last, disabled: last.disabled || !sendable } : last]),
      ]}
    >
      <Steps steps={STEP_KEYS.map((key) => t(key))} current={stepped.step} />
      {stepped.step === 0 && refusedNow ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t('admin.dialogs.deleteUser.refused.activeEnrollments')}
        </Banner>
      ) : null}
      {stepped.step === 0 && !refusedNow ? (
        <section className="section">
          <h3 className="group-label">{t('admin.dialogs.confirm.common.effectsTitle')}</h3>
          {now}
          {running === undefined ? null : (
            <Line
              text={
                running === 0
                  ? t('admin.dialogs.deleteUser.effects.none')
                  : t('admin.dialogs.deleteUser.effects.enrollments', { count: running })
              }
            />
          )}
          <Line text={t('admin.dialogs.deleteUser.effects.kept')} />
          {record.pendingDeletion === undefined || record.pendingDeletion === null ? null : (
            <Line text={t('admin.dialogs.deleteUser.effects.pending')} />
          )}
        </section>
      ) : null}
      {stepped.step === 1 ? <WordStep word={word} typed={typed} onType={setTyped} /> : null}
      {lastStep ? (
        <>
          {now}
          <Field
            label={t('admin.dialogs.deleteUser.reasonLabel')}
            hint={t('admin.dialogs.deleteUser.reasonHint')}
          >
            <Input value={reason} onChangeText={setReason} multiline />
          </Field>
          <div className="field">
            <span className="field__label">{t('admin.admins.recovery.codeLabel')}</span>
            <Otp
              value={code}
              onChange={(value) => {
                setCode(value);
                setFailure(null);
              }}
              error={failure?.key === 'admin.admins.recovery.codeInvalid'}
            />
          </div>
          <Refused failure={failure} />
        </>
      ) : null}
    </Dialog>
  );
}
