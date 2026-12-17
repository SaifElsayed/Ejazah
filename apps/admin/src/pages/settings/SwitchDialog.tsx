// 006:T033 (B-FA; FR-763) and T034 (FR-764; the creation switches, 2026-12-01; the owner's «قفلها
// وفتحها يبقا على ٣ خطوات زي ما عملنا قبل كده / وأي زرار يتحط معاهم يبقى نفس النظام»): a top switch's
// turn-on or turn-off, the free offer's 3 steps (`FreeOfferDialogs`' pieces) on the design system's
// `Dialog` and `Steps`: a confirm, saying the switch's state now and that the change is for everyone
// at once; the typed word in the panel's language («تشغيل» / "turn on", «إيقاف» / "turn off"); then
// what happens, read from what the server does (`SWITCH_EFFECTS`; none of today's three switches
// has a number in force to state) and when it applies (002:T220), and the mandatory reason. Only the last step sends: `settings.update` with the
// value (1 on, 0 off), the trimmed reason, the word as `confirmation` and the key minted when the
// dialog opened, so a retry after a lost answer is the same change. A refusal is said in place
// (`switchFailure`: `confirmation_word` in words); on success the dialog closes and the list is read
// again.
import { adminReason } from '@ijazah/contracts/admin';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { Dialog, Field, IconTile, Input, Steps } from '../../design/components';
import { useT } from '../../i18n';
import type { ErrorMessage } from '../../lib/error-message';
import { mintIdempotencyKey } from '../_shared/idempotency-key';
import {
  actionsOf,
  Line,
  Refused,
  STEP_KEYS,
  useStepped,
  WordStep,
} from '../programmes/FreeOfferDialogs';
import { TYPED_WORD } from '../programmes/free-offer-words';
import { type SettingRow, useSettingChange } from './queries';
import { AppliesLines } from './SettingDialog';
import { labelKey, SWITCH_EFFECTS, switchFailure, type SwitchAct, switchIsOn } from './words';

/** The reason's bound, the contract's. */
const REASON_MAX = adminReason.maxLength ?? Number.POSITIVE_INFINITY;

export interface SwitchDialogProps {
  readonly setting: SettingRow;
  readonly onClose: () => void;
}

export function SwitchDialog({ setting, onClose }: SwitchDialogProps) {
  const t = useT();
  const change = useSettingChange();
  const stepped = useStepped();
  const [idempotencyKey] = useState(mintIdempotencyKey);
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const act: SwitchAct = switchIsOn(setting) ? 'off' : 'on';
  const word = t(act === 'on' ? TYPED_WORD.start : TYPED_WORD.end);
  const name = t(labelKey(setting.key));
  const trimmed = reason.trim();
  const sendable = trimmed !== '' && trimmed.length <= REASON_MAX;
  const send = useMutation({
    mutationFn: (asked: { readonly reason: string }) =>
      change({
        key: setting.key,
        value: act === 'on' ? 1 : 0,
        reason: asked.reason,
        confirmation: word as NonNullable<Parameters<typeof change>[0]['confirmation']>,
        idempotencyKey,
      }),
  });
  const canNext = stepped.step === 0 || typed.trim() === word;
  const effects = SWITCH_EFFECTS[setting.key]?.[act] ?? [];

  const actions = actionsOf(t, stepped, {
    canNext,
    pending: send.isPending,
    onClose,
    act: {
      label: t(act === 'on' ? 'admin.freeOffers.turnOn' : 'admin.freeOffers.turnOff'),
      danger: act === 'off',
      onPress: () => {
        if (!sendable) return;
        setFailure(null);
        send.mutate(
          { reason: trimmed },
          { onSuccess: onClose, onError: (error) => setFailure(switchFailure(error)) },
        );
      },
    },
  });
  const last = actions.length - 1;

  return (
    <Dialog
      open
      title={t(act === 'on' ? 'admin.settings.top.turnOnA11y' : 'admin.settings.top.turnOffA11y', {
        setting: name,
      })}
      leading={
        <IconTile
          icon={{ name: act === 'on' ? 'circle-check' : 'ban' }}
          tone={act === 'on' ? 'primary' : 'danger'}
        />
      }
      note={t('admin.dialogs.confirm.common.footer')}
      actions={actions.map((action, index) =>
        index === last && stepped.step === STEP_KEYS.length - 1
          ? { ...action, disabled: action.disabled || !sendable }
          : action,
      )}
    >
      <Steps steps={STEP_KEYS.map((key) => t(key))} current={stepped.step} />
      {stepped.step === 0 ? (
        <p className="text-callout">
          {t(act === 'on' ? 'admin.settings.switch.onLede' : 'admin.settings.switch.offLede', {
            setting: name,
          })}
        </p>
      ) : null}
      {stepped.step === 1 ? <WordStep word={word} typed={typed} onType={setTyped} /> : null}
      {stepped.step === 2 ? (
        <>
          <section className="section">
            <h3 className="group-label">{t('admin.dialogs.confirm.common.effectsTitle')}</h3>
            {effects.map((effect) => (
              <Line key={effect} text={t(effect)} />
            ))}
            <AppliesLines settingKey={setting.key} />
          </section>
          <Field label={t('admin.settings.reasonLabel')}>
            <Input
              value={reason}
              onChangeText={setReason}
              multiline
              placeholder={t('admin.settings.reasonPlaceholder')}
            />
          </Field>
          <Refused failure={failure} />
        </>
      ) : null}
    </Dialog>
  );
}
