// 006:T065 (FR-817): an administrator's act on a rate, a country, a user's country or a discount, as
// the panel asks for one: what it does, what the act itself needs (`children`), the mandatory reason,
// at most as long as the database keeps it, and the refusal said in place. The key is minted when the
// dialog opens and reused on its retry, so a lost answer is never a second act; `send` is given it and
// the discounts' procedures, which are not keyed, leave it. Once the server acted, the caller reads
// again and the dialog closes.
import { PRICING_REASON_MAX_LENGTH } from '@ijazah/contracts/admin';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { Banner, Dialog, Field, Icon, IconTile, Input } from '../../design/components';
import type { Content, IconSpec } from '../../design/components/types';
import { type MessageKey, useT } from '../../i18n';
import type { ErrorMessage } from '../../lib/error-message';
import { mintIdempotencyKey } from '../_shared/idempotency-key';

export interface ActDialogProps {
  readonly title: string;
  readonly icon: IconSpec;
  readonly danger?: boolean;
  /** What the act does, a line each. */
  readonly effects: readonly string[];
  readonly children?: Content;
  readonly reasonLabel: string;
  readonly confirm: string;
  /** Whether what the act itself needs is whole; the reason is the dialog's own. */
  readonly ready?: boolean;
  readonly send: (reason: string, idempotencyKey: string) => Promise<unknown>;
  readonly failureOf: (error: unknown) => ErrorMessage;
  readonly onClose: () => void;
}

/** What an act does, under «ما يحدث فور التأكيد». */
export function Effects({ lines }: { readonly lines: readonly string[] }) {
  const t = useT();
  return (
    <section className="section">
      <h3 className="group-label">{t('admin.dialogs.confirm.common.effectsTitle')}</h3>
      {lines.map((line) => (
        <p key={line} className="row row--top gap-2 text-callout">
          <Icon name="info" size="sm" />
          <span>{line}</span>
        </p>
      ))}
    </section>
  );
}

/** A reason as the server takes it, or undefined while it is missing or too long. */
export function reasonOf(typed: string): string | undefined {
  const reason = typed.trim();
  return reason === '' || reason.length > PRICING_REASON_MAX_LENGTH ? undefined : reason;
}

export function ReasonField({
  label,
  value,
  onChange,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const t = useT();
  const tooLong = value.trim().length > PRICING_REASON_MAX_LENGTH;
  return (
    <Field
      label={label}
      {...(tooLong
        ? { error: t('admin.pricing.reasonTooLong', { max: PRICING_REASON_MAX_LENGTH }) }
        : {})}
    >
      <Input
        value={value}
        onChangeText={onChange}
        multiline
        placeholder={t('admin.dialogs.confirm.common.reasonPlaceholder')}
      />
    </Field>
  );
}

export function Refusal({ failure }: { readonly failure: ErrorMessage | undefined }) {
  const t = useT();
  return failure === undefined ? null : (
    <Banner icon={{ name: 'alert-circle' }} tone="danger">
      {t(failure.key, failure.values)}
    </Banner>
  );
}

export function ActDialog({
  title,
  icon,
  danger = false,
  effects,
  children,
  reasonLabel,
  confirm,
  ready = true,
  send,
  failureOf,
  onClose,
}: ActDialogProps) {
  const t = useT();
  const [idempotencyKey] = useState(mintIdempotencyKey);
  const [typed, setTyped] = useState('');
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  const act = useMutation({ mutationFn: (reason: string) => send(reason, idempotencyKey) });
  const reason = reasonOf(typed);
  const cancel: MessageKey = 'admin.dialogs.confirm.common.cancel';
  return (
    <Dialog
      open
      title={title}
      leading={<IconTile icon={icon} tone={danger ? 'danger' : 'primary'} />}
      note={t('admin.dialogs.confirm.common.footer')}
      actions={[
        { label: t(cancel), variant: 'secondary', disabled: act.isPending, onPress: onClose },
        {
          label: confirm,
          variant: danger ? 'danger' : 'primary',
          disabled: !ready || reason === undefined,
          loading: act.isPending,
          onPress: () => {
            if (!ready || reason === undefined) return;
            setFailure(undefined);
            act.mutate(reason, {
              onSuccess: onClose,
              onError: (error) => setFailure(failureOf(error)),
            });
          },
        },
      ]}
    >
      {children}
      <Effects lines={effects} />
      <ReasonField label={reasonLabel} value={typed} onChange={setTyped} />
      <Refusal failure={failure} />
    </Dialog>
  );
}
