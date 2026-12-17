// 006:T032 (B-FA; SRS DEC-120, FR-762; the owner's «ب» and his (b) of 2026-12-01): «صرف بعذر» and its
// cancel, after `UnmarkDialog`.
//
// `AddExcusedDialog`, opened from a case whose amount answers this package's cap: before anything is
// sent it says that a teacher who withdraws is paid nothing, that one excused release per package may
// be added up to the cap (his share of the sessions taken, each valued by its own order), and this
// package's own figures (003:T147, DEC-160: the sessions counted, the cap of the price before the
// discount, and what of it the platform pays; no general example) as the case's amount answered
// them (`excusableCap_piasters`, lane x's Q-a3; the add computes it again under the enrollment's lock
// and refuses `above_cap`), and that nothing is paid until it is executed in Paymob. The amount is
// typed in pounds, at most two decimals, and sent in whole piasters (`piastersOfPoundsText`); the
// reason is mandatory, trimmed, 1 to 500 characters (`payoutsAddExcusedInput`). The confirm stays
// disabled until both are there and the amount is above zero.
//
// `CancelExcusedDialog`, on an unmarked excused release: it says the release is kept as cancelled,
// that the correct amount can then be added, and that no money moves in Paymob; a mandatory reason,
// the same bound.
//
// Each key is minted when its dialog opens, so a retry after a lost answer is the same act, sent once
// per press. A refusal is said in place by its cause (`addExcusedFailure`, `cancelExcusedFailure`).
import { payoutsAddExcusedInput, payoutsCancelExcusedInput } from '@ijazah/contracts/admin';
import {
  type Piasters,
  piasters,
  piastersOfPoundsText,
  shareLeft,
  toPlainNumber,
} from '@ijazah/money';
import { useState } from 'react';

import { Banner, Dialog, Field, Icon, IconTile, Input } from '../../design/components';
import { type MessageKey, useLocale, useT } from '../../i18n';
import { formatPounds } from '../../lib/format';
import type { ErrorMessage } from '../../lib/error-message';
import { mintIdempotencyKey } from '../_shared/idempotency-key';
import { useAddExcused, useCancelExcused } from './queries';
import { addExcusedFailure, cancelExcusedFailure } from './words';

/** The reasons' bound, the contract's (500, the cancel column's). */
const ADD_REASON_MAX = payoutsAddExcusedInput.shape.reason.maxLength ?? Number.POSITIVE_INFINITY;
const CANCEL_REASON_MAX =
  payoutsCancelExcusedInput.shape.reason.maxLength ?? Number.POSITIVE_INFINITY;

/** The amount typed in pounds as whole piasters above zero; undefined otherwise. */
function amountOf(text: string): Piasters | undefined {
  const typed_piasters = piastersOfPoundsText(text);
  if (typed_piasters === null) return undefined;
  return toPlainNumber(typed_piasters) > 0 ? typed_piasters : undefined;
}

function Line({ text, icon = 'info' }: { readonly text: string; readonly icon?: 'info' }) {
  return (
    <p className="row row--top gap-2 text-callout">
      <Icon name={icon} size="sm" />
      <span>{text}</span>
    </p>
  );
}

function Refused({ failure }: { readonly failure: ErrorMessage | null }) {
  const t = useT();
  return failure === null ? null : (
    <Banner icon={{ name: 'alert-circle' }} tone="danger">
      {t(failure.key, failure.values)}
    </Banner>
  );
}

function ReasonField({
  label,
  max,
  value,
  onChange,
  tooLong,
}: {
  readonly label: MessageKey;
  readonly max: number;
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly tooLong: boolean;
}) {
  const t = useT();
  return (
    <Field
      label={t(label)}
      hint={t('admin.money.payouts.excuse.reasonHint', { max })}
      {...(tooLong ? { error: t('admin.money.payouts.excuse.reasonTooLong', { max }) } : {})}
    >
      <Input
        value={value}
        onChangeText={onChange}
        multiline
        error={tooLong}
        placeholder={t('admin.dialogs.confirm.common.reasonPlaceholder')}
      />
    </Field>
  );
}

/** 003:T147 (DEC-160): this package's cap now, as the case's amount answers it. */
export interface ExcusableFigures {
  readonly cap_piasters: Piasters;
  /** The part of it the platform pays, the discount it bears; undefined for none. */
  readonly addition_piasters?: Piasters | undefined;
  /** The sessions it counts; undefined from a server before T147. */
  readonly sessions?: number | undefined;
}

/** 003:T147: the figures in words, beside the button and in its dialog. */
export function ExcusableLines({ figures }: { readonly figures: ExcusableFigures }) {
  const t = useT();
  const locale = useLocale();
  const { cap_piasters, addition_piasters, sessions } = figures;
  const pounds = (amount_piasters: Piasters) => formatPounds(amount_piasters, locale);
  return (
    <span className="stack gap-1">
      <span className="text-callout text-medium">
        {t('admin.money.payouts.excuse.cap', { cap: pounds(cap_piasters) })}
      </span>
      {sessions === undefined ? null : (
        <span className="text-caption tone-muted">
          {t('admin.money.payouts.excuse.basis', { count: sessions })}
        </span>
      )}
      {addition_piasters === undefined ? null : (
        <span className="text-callout">
          {t('admin.money.payouts.excuse.difference', {
            share: pounds(shareLeft(cap_piasters, [addition_piasters], piasters(0))),
            addition: pounds(addition_piasters),
          })}
        </span>
      )}
    </span>
  );
}

export interface AddExcusedDialogProps {
  readonly enrollmentId: string;
  /** The teacher's name, or its stand-in for a deleted account. */
  readonly teacher: string;
  readonly figures: ExcusableFigures;
  readonly onClose: () => void;
}

export function AddExcusedDialog({
  enrollmentId,
  teacher,
  figures,
  onClose,
}: AddExcusedDialogProps) {
  const t = useT();
  const [idempotencyKey] = useState(mintIdempotencyKey);
  const add = useAddExcused(enrollmentId, idempotencyKey);
  const [amountText, setAmountText] = useState('');
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const amount_piasters = amountOf(amountText);
  const trimmed = reason.trim();
  const tooLong = trimmed.length > ADD_REASON_MAX;
  const sendable = amount_piasters !== undefined && trimmed !== '' && !tooLong;
  return (
    <Dialog
      open
      title={t('admin.money.payouts.excuse.title', { teacher })}
      leading={<IconTile icon={{ name: 'landmark' }} tone="primary" />}
      note={t('admin.money.payouts.excuse.footer')}
      actions={[
        {
          label: t('admin.dialogs.confirm.common.cancel'),
          variant: 'secondary',
          disabled: add.isPending,
          onPress: onClose,
        },
        {
          label: t('admin.money.payouts.excuse.confirm'),
          variant: 'primary',
          disabled: !sendable || add.isPending,
          loading: add.isPending,
          onPress: () => {
            if (!sendable) return;
            setFailure(null);
            add.mutate(
              { amount_piasters, reason: trimmed },
              { onSuccess: onClose, onError: (error) => setFailure(addExcusedFailure(error)) },
            );
          },
        },
      ]}
    >
      <section className="section">
        <h3 className="group-label">{t('admin.dialogs.confirm.common.effectsTitle')}</h3>
        <Line text={t('admin.money.payouts.excuse.effect')} />
        <ExcusableLines figures={figures} />
      </section>
      <Banner icon={{ name: 'info' }} tone="info">
        {t('admin.money.payouts.excuse.paymob')}
      </Banner>
      <Field
        label={t('admin.money.payouts.excuse.amountLabel')}
        hint={t('admin.money.payouts.excuse.amountHint')}
      >
        <Input value={amountText} onChangeText={setAmountText} keyboard="numeric" ltr />
      </Field>
      <ReasonField
        label="admin.money.payouts.excuse.reasonLabel"
        max={ADD_REASON_MAX}
        value={reason}
        onChange={setReason}
        tooLong={tooLong}
      />
      <Refused failure={failure} />
    </Dialog>
  );
}

export interface CancelExcusedDialogProps {
  readonly releaseId: string;
  readonly teacher: string;
  /** The release's part and amount, in words. */
  readonly lead: string;
  readonly onClose: () => void;
}

export function CancelExcusedDialog({
  releaseId,
  teacher,
  lead,
  onClose,
}: CancelExcusedDialogProps) {
  const t = useT();
  const [idempotencyKey] = useState(mintIdempotencyKey);
  const cancel = useCancelExcused(releaseId, idempotencyKey);
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const trimmed = reason.trim();
  const tooLong = trimmed.length > CANCEL_REASON_MAX;
  const sendable = trimmed !== '' && !tooLong;
  return (
    <Dialog
      open
      title={t('admin.money.payouts.cancelExcuse.title', { teacher })}
      subtitle={lead}
      leading={<IconTile icon={{ name: 'rotate-ccw' }} tone="danger" />}
      note={t('admin.money.payouts.cancelExcuse.footer')}
      actions={[
        {
          label: t('admin.money.payouts.cancelExcuse.back'),
          variant: 'secondary',
          disabled: cancel.isPending,
          onPress: onClose,
        },
        {
          label: t('admin.money.payouts.cancelExcuse.confirm'),
          variant: 'danger',
          disabled: !sendable || cancel.isPending,
          loading: cancel.isPending,
          onPress: () => {
            if (!sendable) return;
            setFailure(null);
            cancel.mutate(trimmed, {
              onSuccess: onClose,
              onError: (error) => setFailure(cancelExcusedFailure(error)),
            });
          },
        },
      ]}
    >
      <Line text={t('admin.money.payouts.cancelExcuse.effect')} />
      <ReasonField
        label="admin.money.payouts.cancelExcuse.reasonLabel"
        max={CANCEL_REASON_MAX}
        value={reason}
        onChange={setReason}
        tooLong={tooLong}
      />
      <Refused failure={failure} />
    </Dialog>
  );
}
