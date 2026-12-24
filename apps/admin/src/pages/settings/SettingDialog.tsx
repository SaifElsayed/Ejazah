// 005:T024 (B49; FR-624; the note under T024): the change of one setting. It opens on the value now,
// in the setting's shape (one number, numbers separated by commas, a rate limit's two numbers, or a
// text), says before anything is sent when the change applies (002:T220, `AppliesLines`), and asks for the mandatory reason, trimmed,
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
// 002:T220 (the owner's decision 20 of 2026-12-16): the server judges the change against the settings it
// binds. A contradiction is said with the other setting; a warning is shown with a check, and the same
// change goes again with its code once ticked. Three settings are known to ask, so theirs stands from
// this step's opening. Another value typed forgets both.
import { adminReason, type SettingPairWarning } from '@ijazah/contracts/admin';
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
  appliesWords,
  boundsText,
  changeFailure,
  confirmationsOf,
  type Draft,
  draftOf,
  labelKey,
  NO_LIMIT_KEYS,
  parsedDraft,
  typedHint,
  valueText,
  warningsOf,
  warningWords,
} from './words';

/** The reason's bound, the contract's. */
const REASON_MAX = adminReason.maxLength ?? Number.POSITIVE_INFINITY;

/** 002:T220: when a change of `settingKey` applies and what it reaches, in a dialog's effects. */
export function AppliesLines({ settingKey }: { readonly settingKey: string }) {
  const t = useT();
  const applies = appliesWords(settingKey);
  if (applies === null) return null;
  return (
    <>
      <Line
        icon="triangle-alert"
        text={t('admin.settings.applies.line', { when: t(applies.when) })}
      />
      {applies.note === undefined ? null : <Line text={t(applies.note)} />}
    </>
  );
}

export function SettingDialog({
  setting,
  settings,
  onClose,
}: {
  readonly setting: SettingRow;
  /** The list as answered: a contradiction names another of its settings. */
  readonly settings: readonly SettingRow[];
  readonly onClose: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const change = useSettingChange();
  const stepped = useStepped();
  const [typed, setTyped] = useState('');
  const word = t('admin.settings.change');
  const [idempotencyKey] = useState(mintIdempotencyKey);
  const [draft, writeDraft] = useState<Draft>(() => draftOf(setting));
  const [warned, setWarned] = useState<readonly SettingPairWarning[]>([]);
  const [accepted, setAccepted] = useState<readonly SettingPairWarning[]>([]);
  /** A value typed: what was said of the one before it no longer holds. */
  const setDraft = (next: Draft) => {
    writeDraft(next);
    setWarned([]);
    setAccepted([]);
    setFailure(null);
  };
  const [reason, setReason] = useState('');
  const offersNoLimit = NO_LIMIT_KEYS.has(setting.key);
  const [noLimit, setNoLimit] = useState(() => offersNoLimit && setting.value === 0);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const send = useMutation({
    mutationFn: (asked: {
      readonly value: NonNullable<SettingRow['value']>;
      readonly reason: string;
      readonly warnings: SettingPairWarning[];
    }) =>
      change({
        key: setting.key,
        value: asked.value,
        reason: asked.reason,
        // 006:T038 (DEC-126; the review of d458a816): the typed word, checked by the server.
        confirmation: word as NonNullable<Parameters<typeof change>[0]['confirmation']>,
        idempotencyKey,
        ...(asked.warnings.length === 0 ? {} : { acceptedWarnings: asked.warnings }),
      }),
  });

  // 006:T002 (Q-6): the setting's unit, so an amount is typed in pounds and sent in piasters.
  const value = noLimit ? 0 : parsedDraft(setting, draft);
  const valued = value !== undefined && value !== null;
  const trimmed = reason.trim();
  const neighbours = { key: setting.key, settings, t, locale };
  const warnings = valued ? [...new Set([...confirmationsOf(setting, value), ...warned])] : [];
  const sendable =
    valued &&
    trimmed !== '' &&
    trimmed.length <= REASON_MAX &&
    warnings.every((code) => accepted.includes(code));
  const bounds = boundsText(t, locale, setting);
  const hint = typedHint(t, locale, setting);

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
            hint,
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
            ? `${t('admin.dialogs.confirm.changeSetting.listHint')} · ${hint}`
            : hint,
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
          { value, reason: trimmed, warnings },
          {
            onSuccess: onClose,
            onError: (error) => {
              const asked = warningsOf(error);
              if (asked.length > 0) setWarned(asked);
              else setFailure(changeFailure(error, bounds, neighbours));
            },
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
            <AppliesLines settingKey={setting.key} />
          </section>
          {warnings.map((code) => {
            const { text, accept } = warningWords(code, value, neighbours);
            return (
              <section key={code} className="section">
                <Line icon="triangle-alert" text={t(text.key, text.values)} />
                <CheckRow
                  label={t(accept.key, accept.values)}
                  checked={accepted.includes(code)}
                  onChange={(checked) =>
                    setAccepted((codes) => [
                      ...codes.filter((each) => each !== code),
                      ...(checked ? [code] : []),
                    ])
                  }
                />
              </section>
            );
          })}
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
