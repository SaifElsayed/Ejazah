// 005:T024 (B49; FR-624; the note under T024): the change of one setting. It opens on the value now,
// in the setting's shape (one number, numbers separated by commas, a rate limit's two numbers, or a
// text), says before anything is sent that the change applies at once to every later read (the
// signed-in default's within 60 s, `SIGNED_IN_DEFAULT`), and asks for the mandatory reason, trimmed,
// 1 to the contract's 1,000 characters (`adminReason`); the confirm stays disabled until the value
// and the reason are both there. Its key is minted when it opens, so a retry after a lost answer is
// the same change, and it is sent once per press (`settings.update`). A refusal is said in place by
// its own words (`changeFailure`); on success the dialog closes and the list is read again.
// 006:T031 (B-FA; the conflict check's §2.8): on a setting whose 0 is «no limit» (`NO_LIMIT_KEYS`),
// a check beside the number: checked (as it opens on a 0), the number field is closed and 0 is
// sent; cleared, the number typed.
// 006:T038 (SRS DEC-126; FR-788; the owner's §D 28, 2026-12-02): every change takes the top switches'
// three steps (`SwitchDialog`, the free offer's pieces): a confirm, where the value is typed in its
// shape and the next step waits for a value; the typed word in the panel's language, «تغيير» /
// "Change" (the change's own button word), sent as `confirmation` and checked by the server on
// every key (the review of d458a816); then what happens: the value now → the new one, the effect,
// and the mandatory reason. Only the last step sends.
import { adminReason } from '@ijazah/contracts/admin';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { CheckRow, Dialog, Field, IconTile, Input, Steps } from '../../design/components';
import { useLocale, useT } from '../../i18n';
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
import { type SettingRow, useSettingChange } from './queries';
import {
  boundsText,
  changeFailure,
  type Draft,
  draftOf,
  labelKey,
  NO_LIMIT_KEYS,
  parsedDraft,
  SIGNED_IN_DEFAULT,
  valueText,
} from './words';

/** The reason's bound, the contract's. */
const REASON_MAX = adminReason.maxLength ?? Number.POSITIVE_INFINITY;

export function SettingDialog({
  setting,
  onClose,
}: {
  readonly setting: SettingRow;
  readonly onClose: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const change = useSettingChange();
  const stepped = useStepped();
  const [typed, setTyped] = useState('');
  const word = t('admin.settings.change');
  const [idempotencyKey] = useState(mintIdempotencyKey);
  const [draft, setDraft] = useState<Draft>(() => draftOf(setting));
  const [reason, setReason] = useState('');
  const offersNoLimit = NO_LIMIT_KEYS.has(setting.key);
  const [noLimit, setNoLimit] = useState(() => offersNoLimit && setting.value === 0);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const send = useMutation({
    mutationFn: (asked: {
      readonly value: NonNullable<SettingRow['value']>;
      readonly reason: string;
    }) =>
      change({
        key: setting.key,
        value: asked.value,
        reason: asked.reason,
        // 006:T038 (DEC-126; the review of d458a816): the typed word, checked by the server.
        confirmation: word as NonNullable<Parameters<typeof change>[0]['confirmation']>,
        idempotencyKey,
      }),
  });

  // 006:T002 (Q-6): the setting's unit, so an amount is typed in pounds and sent in piasters.
  const value = noLimit ? 0 : parsedDraft(setting, draft);
  const valued = value !== undefined && value !== null;
  const trimmed = reason.trim();
  const sendable = valued && trimmed !== '' && trimmed.length <= REASON_MAX;
  const bounds = boundsText(t, locale, setting);
  const effect =
    setting.key === SIGNED_IN_DEFAULT
      ? 'admin.dialogs.confirm.changeSetting.effects.withinMinute'
      : 'admin.dialogs.confirm.changeSetting.effects.everyRead';

  const field = (
    label: Parameters<typeof t>[0],
    text: string,
    write: (next: string) => void,
    hint?: string,
    disabled = false,
  ) => (
    <Field label={t(label)} {...(hint === undefined ? {} : { hint })}>
      <Input
        value={text}
        onChangeText={write}
        disabled={disabled}
        ltr
        {...(setting.bounds.shape === 'text' || setting.bounds.shape === 'list'
          ? {}
          : { keyboard: 'numeric' as const })}
      />
    </Field>
  );

  /** A value as the old → new line says it; a «no limit» setting's 0 in those words. */
  const shown = (shownValue: SettingRow['value']) =>
    offersNoLimit && shownValue === 0
      ? t('admin.dialogs.confirm.changeSetting.noLimit')
      : valueText(t, locale, { value: shownValue, unit: setting.unit });

  const valueStep = (
    <>
      {setting.bounds.shape === 'rate_limit' ? (
        <>
          {field(
            'admin.dialogs.confirm.changeSetting.limitLabel',
            draft.first,
            (first) => setDraft({ ...draft, first }),
            bounds,
          )}
          {field('admin.dialogs.confirm.changeSetting.windowLabel', draft.second, (second) =>
            setDraft({ ...draft, second }),
          )}
        </>
      ) : (
        field(
          'admin.dialogs.confirm.changeSetting.valueLabel',
          draft.first,
          (first) => setDraft({ ...draft, first }),
          setting.bounds.shape === 'list'
            ? `${t('admin.dialogs.confirm.changeSetting.listHint')} · ${bounds}`
            : bounds,
          noLimit,
        )
      )}
      {offersNoLimit ? (
        <div className="stack gap-1">
          <CheckRow
            label={t('admin.dialogs.confirm.changeSetting.noLimit')}
            checked={noLimit}
            onChange={setNoLimit}
          />
          <p className="text-caption tone-muted">
            {t('admin.dialogs.confirm.changeSetting.noLimitHint')}
          </p>
        </div>
      ) : null}
    </>
  );

  const actions = actionsOf(t, stepped, {
    canNext: stepped.step === 0 ? valued : typed.trim() === word,
    pending: send.isPending,
    onClose,
    act: {
      label: t('admin.dialogs.confirm.changeSetting.confirm'),
      danger: false,
      onPress: () => {
        if (!sendable) return;
        setFailure(null);
        send.mutate(
          { value, reason: trimmed },
          {
            onSuccess: onClose,
            onError: (error) => setFailure(changeFailure(error, bounds)),
          },
        );
      },
    },
  });
  const last = actions.length - 1;

  return (
    <Dialog
      open
      title={t('admin.dialogs.confirm.changeSetting.title', { setting: t(labelKey(setting.key)) })}
      subtitle={t('admin.dialogs.confirm.changeSetting.subtitle', {
        value: valueText(t, locale, setting),
      })}
      leading={<IconTile icon={{ name: 'sliders-horizontal' }} tone="primary" />}
      note={t('admin.dialogs.confirm.common.footer')}
      actions={actions.map((action, index) =>
        index === last && stepped.step === STEP_KEYS.length - 1
          ? { ...action, disabled: action.disabled || !sendable }
          : action,
      )}
    >
      <Steps steps={STEP_KEYS.map((key) => t(key))} current={stepped.step} />
      {stepped.step === 0 ? valueStep : null}
      {stepped.step === 1 ? <WordStep word={word} typed={typed} onType={setTyped} /> : null}
      {stepped.step === 2 && valued ? (
        <>
          <section className="section">
            <h3 className="group-label">{t('admin.dialogs.confirm.common.effectsTitle')}</h3>
            <Line
              text={t('admin.dialogs.confirm.changeSetting.oldToNew', {
                old: shown(setting.value),
                new: shown(value),
              })}
            />
            <Line icon="triangle-alert" text={t(effect)} />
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
