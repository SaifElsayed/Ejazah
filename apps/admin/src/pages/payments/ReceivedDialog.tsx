// 006:T065 (FR-813, FR-817): an administrator records what a paid order in another currency brought in
// Egyptian pounds, or corrects that record. Two steps: the figure and the mandatory reason, then a
// confirmation that repeats the figure beside the order's charge, so a misplaced point is seen before it
// is sent. A correction names the figure it replaces, so one made after another administrator's is
// refused. The key is minted when the dialog opens, so a retry after a lost answer is the same act. A
// refusal is said in place (`receivedFailure`) and the order is read again, its figure beside the dialog.
import { payoutsRecordReceivedInput } from '@ijazah/contracts/admin';
import type { Piasters } from '@ijazah/money';
import { useState } from 'react';

import { Banner, Dialog, Field, Icon, IconTile, Input } from '../../design/components';
import { useLocale, useT } from '../../i18n';
import { UserText } from '../../i18n/UserText';
import type { ErrorMessage } from '../../lib/error-message';
import { formatPounds } from '../../lib/format';
import { mintIdempotencyKey } from '../_shared/idempotency-key';
import { useReceived } from './queries';
import { receivedFailure, receivedOf } from './received';

/** The reason's bound, the contract's. */
const REASON_MAX = payoutsRecordReceivedInput.shape.reason.maxLength ?? Number.POSITIVE_INFINITY;

export interface ReceivedDialogProps {
  readonly paymentId: string;
  /** What the student was charged, in words. */
  readonly charged: string;
  /** The figure a correction replaces; absent on a record. */
  readonly current_piasters?: Piasters;
  readonly onClose: () => void;
}

export function ReceivedDialog({
  paymentId,
  charged,
  current_piasters,
  onClose,
}: ReceivedDialogProps) {
  const t = useT();
  const locale = useLocale();
  const [idempotencyKey] = useState(mintIdempotencyKey);
  const send = useReceived(paymentId, idempotencyKey);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const act = current_piasters === undefined ? 'record' : 'correct';
  const current =
    current_piasters === undefined ? undefined : formatPounds(current_piasters, locale);
  const received_piasters = receivedOf(amount);
  const trimmed = reason.trim();
  const tooLong = trimmed.length > REASON_MAX;
  const ready =
    received_piasters !== undefined &&
    received_piasters !== current_piasters &&
    trimmed !== '' &&
    !tooLong;

  const confirm = () => {
    if (received_piasters === undefined) return;
    setFailure(null);
    send.mutate(
      {
        received_piasters,
        reason: trimmed,
        ...(current_piasters === undefined ? {} : { current_piasters }),
      },
      { onSuccess: onClose, onError: (error) => setFailure(receivedFailure(error)) },
    );
  };

  return (
    <Dialog
      open
      title={t(`admin.payments.received.${act}.title`)}
      subtitle={t('admin.payments.received.order', { charged })}
      leading={<IconTile icon={{ name: 'landmark' }} tone="primary" />}
      note={t('admin.dialogs.confirm.common.footer')}
      actions={
        checking
          ? [
              {
                label: t('admin.payments.received.back'),
                variant: 'secondary',
                disabled: send.isPending,
                onPress: () => {
                  setFailure(null);
                  setChecking(false);
                },
              },
              {
                label: t(`admin.payments.received.${act}.confirm`),
                variant: 'primary',
                disabled: send.isPending,
                loading: send.isPending,
                onPress: confirm,
              },
            ]
          : [
              {
                label: t('admin.dialogs.confirm.common.cancel'),
                variant: 'secondary',
                onPress: onClose,
              },
              {
                label: t('admin.payments.received.next'),
                variant: 'primary',
                disabled: !ready,
                onPress: () => setChecking(true),
              },
            ]
      }
    >
      {checking && received_piasters !== undefined ? (
        <>
          <p className="text-callout text-medium">
            {t('admin.payments.received.check', {
              charged,
              amount: formatPounds(received_piasters, locale),
            })}
          </p>
          <p className="text-callout">
            {t('admin.payments.received.reason')} <UserText>{trimmed}</UserText>
          </p>
          <p className="row row--top gap-2 text-callout">
            <Icon name="info" size="sm" />
            <span>
              {current === undefined
                ? t('admin.payments.received.record.effect')
                : t('admin.payments.received.correct.effect', { amount: current })}
            </span>
          </p>
        </>
      ) : (
        <>
          {current === undefined ? null : (
            <p className="text-callout text-medium">
              {t('admin.payments.received.correct.current', { amount: current })}
            </p>
          )}
          <Field
            label={t('admin.payments.received.amountLabel')}
            hint={t('admin.payments.received.amountHint')}
          >
            <Input value={amount} onChangeText={setAmount} keyboard="numeric" ltr />
          </Field>
          <Field
            label={t(`admin.payments.received.${act}.reasonLabel`)}
            {...(tooLong
              ? { error: t('admin.payments.received.reasonTooLong', { max: REASON_MAX }) }
              : {})}
          >
            <Input
              value={reason}
              onChangeText={setReason}
              multiline
              error={tooLong}
              placeholder={t('admin.dialogs.confirm.common.reasonPlaceholder')}
            />
          </Field>
        </>
      )}
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </Dialog>
  );
}
