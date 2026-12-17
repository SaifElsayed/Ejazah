// T073 (FR-173, FR-174): the administrators' dialogs. Adding one by name and work address
// (`AdminAddAdminDialog`), an address already taken said in place; resetting another's second factor
// (`AdminMfaResetDialog`), sending another a new invitation (`reinviteAdmin`, 003:T148) and disabling
// another's account (`disableAdmin`), each with its effects and a reason, each of the four for a current code of one's own second factor (T149), a wrong one
// said in place; and new recovery codes on one's own account for a current code too (T096), shown
// once, the dialog closing once they are saved.
import { useState } from 'react';

import { Banner, Dialog, Field, Icon, IconTile, Input, Otp } from '../../../design/components';
import type { IconName } from '../../../design/icons';
import { type MessageKey, useLocale, useT } from '../../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../../lib/client';
import { type ErrorMessage, errorMessageKey } from '../../../lib/error-message';
import { dayMonthYear } from '../../../lib/format';
import { panelTimeZone } from '../../../lib/zone';
import { RecoveryCodes } from '../../mfa/RecoveryCodes';
import { type AdminRow, useAdminActions } from './queries';

const CODE_LENGTH = 6;

function Effects({ effects }: { readonly effects: readonly (readonly [IconName, string])[] }) {
  return (
    <ul className="stack gap-2 text-callout">
      {effects.map(([icon, text]) => (
        <li key={text} className="row row--top gap-2">
          <Icon name={icon} size="sm" />
          <span>{text}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * What a refusal of an action that takes a current code says: a wrong or spent code by its own words, and
 * so one's own account disabled or its password cleared meanwhile (003:T148).
 */
function refusalText(error: unknown): ErrorMessage {
  if (errorCodeOf(error) === 'CODE_INVALID') return { key: 'admin.admins.recovery.codeInvalid' };
  if (errorDetailsOf(error).some(({ code }) => code === 'caller_not_active')) {
    return { key: 'admin.admins.callerNotActive' };
  }
  return errorMessageKey(error, 'admin.dialogs.submitError');
}

/** The current code of one's own second factor (T096, T149). */
function CodeField({
  code,
  onChange,
  error,
}: {
  readonly code: string;
  readonly onChange: (code: string) => void;
  readonly error: boolean;
}) {
  const t = useT();
  return (
    <div className="field">
      <span className="field__label">{t('admin.admins.recovery.codeLabel')}</span>
      <Otp value={code} onChange={onChange} error={error} />
    </div>
  );
}

export function AddAdminDialog({ onClose }: { readonly onClose: () => void }) {
  const t = useT();
  const { add } = useAdminActions();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [refused, setRefused] = useState<ErrorMessage | null>(null);
  const [taken, setTaken] = useState(false);
  const ready = name.trim() !== '' && email.trim() !== '' && code.length === CODE_LENGTH;
  const send = () => {
    setRefused(null);
    setTaken(false);
    add.mutate(
      { displayName: name.trim(), email: email.trim(), code },
      {
        onSuccess: onClose,
        onError: (error) => {
          if (
            errorCodeOf(error) === 'CONFLICT' &&
            errorDetailsOf(error).some(({ path, code }) => path === 'email' && code === 'taken')
          ) {
            setTaken(true);
          } else {
            setRefused(refusalText(error));
          }
        },
      },
    );
  };
  return (
    <Dialog
      open
      title={t('admin.dialogs.addAdmin.title')}
      subtitle={t('admin.dialogs.addAdmin.lede')}
      leading={<IconTile icon={{ name: 'user' }} tone="primary" />}
      note={t('admin.dialogs.addAdmin.auditHint')}
      actions={[
        {
          label: t('admin.dialogs.addAdmin.cancel'),
          variant: 'secondary',
          disabled: add.isPending,
          onPress: onClose,
        },
        {
          label: t('admin.dialogs.addAdmin.send'),
          disabled: !ready,
          loading: add.isPending,
          onPress: send,
        },
      ]}
    >
      <Field label={t('admin.dialogs.addAdmin.name')}>
        <Input value={name} onChangeText={setName} />
      </Field>
      <Field
        label={t('admin.dialogs.addAdmin.workEmail')}
        {...(taken ? { error: t('admin.dialogs.addAdmin.emailTaken') } : {})}
      >
        <Input
          value={email}
          onChangeText={(value) => {
            setEmail(value);
            setTaken(false);
          }}
          keyboard="email"
          ltr
          error={taken}
        />
      </Field>
      <Effects
        effects={[
          ['mail', t('admin.dialogs.addAdmin.inviteHint')],
          ['shield-check', t('admin.dialogs.addAdmin.mfaHint')],
        ]}
      />
      <CodeField
        code={code}
        onChange={(value) => {
          setCode(value);
          setRefused(null);
        }}
        error={refused?.key === 'admin.admins.recovery.codeInvalid'}
      />
      {refused === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(refused.key, refused.values)}
        </Banner>
      )}
    </Dialog>
  );
}

export function MfaResetDialog({
  admin,
  onClose,
}: {
  readonly admin: AdminRow;
  readonly onClose: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const { resetMfa } = useAdminActions();
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('');
  const [failed, setFailed] = useState<ErrorMessage | null>(null);
  const since =
    admin.invitedAt === undefined ? null : dayMonthYear(admin.invitedAt, locale, panelTimeZone());
  return (
    <Dialog
      open
      title={t('admin.dialogs.mfaReset.title', { name: admin.displayName })}
      subtitle={
        since === null
          ? admin.email
          : t('admin.dialogs.mfaReset.subtitle', { email: admin.email, date: since })
      }
      leading={<IconTile icon={{ name: 'key-round' }} tone="warning" />}
      actions={[
        {
          label: t('admin.dialogs.mfaReset.cancel'),
          variant: 'secondary',
          disabled: resetMfa.isPending,
          onPress: onClose,
        },
        {
          label: t('admin.dialogs.mfaReset.confirm'),
          disabled: reason.trim() === '' || code.length !== CODE_LENGTH,
          loading: resetMfa.isPending,
          onPress: () => {
            setFailed(null);
            resetMfa.mutate(
              { adminId: admin.adminId, reason: reason.trim(), code },
              { onSuccess: onClose, onError: (error) => setFailed(refusalText(error)) },
            );
          },
        },
      ]}
    >
      <Effects
        effects={[
          ['x', t('admin.dialogs.mfaReset.effects.revoked')],
          ['refresh-cw', t('admin.dialogs.mfaReset.effects.nextSignIn')],
          ['lock', t('admin.dialogs.mfaReset.effects.sessionsEnded')],
          ['list', t('admin.dialogs.mfaReset.effects.audited')],
        ]}
      />
      <Field
        label={t('admin.dialogs.mfaReset.reasonLabel')}
        hint={t('admin.dialogs.mfaReset.verifyHint')}
      >
        <Input
          value={reason}
          onChangeText={setReason}
          multiline
          placeholder={t('admin.dialogs.mfaReset.reasonPlaceholder')}
        />
      </Field>
      <CodeField
        code={code}
        onChange={(value) => {
          setCode(value);
          setFailed(null);
        }}
        error={failed?.key === 'admin.admins.recovery.codeInvalid'}
      />
      {failed !== null ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failed.key, failed.values)}
        </Banner>
      ) : null}
    </Dialog>
  );
}

/** 003:T148 (SRS DEC-159): a new invitation, for a lost password and an expired invitation alike. */
export function ReinviteAdminDialog({
  admin,
  onClose,
}: {
  readonly admin: AdminRow;
  readonly onClose: () => void;
}) {
  const t = useT();
  const { reinvite } = useAdminActions();
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('');
  const [failed, setFailed] = useState<ErrorMessage | null>(null);
  return (
    <Dialog
      open
      title={t('admin.dialogs.reinviteAdmin.title', { name: admin.displayName })}
      subtitle={admin.email}
      leading={<IconTile icon={{ name: 'mail' }} tone="primary" />}
      actions={[
        {
          label: t('admin.dialogs.reinviteAdmin.cancel'),
          variant: 'secondary',
          disabled: reinvite.isPending,
          onPress: onClose,
        },
        {
          label: t('admin.dialogs.reinviteAdmin.confirm'),
          disabled: reason.trim() === '' || code.length !== CODE_LENGTH,
          loading: reinvite.isPending,
          onPress: () => {
            setFailed(null);
            reinvite.mutate(
              { adminId: admin.adminId, reason: reason.trim(), code },
              { onSuccess: onClose, onError: (error) => setFailed(refusalText(error)) },
            );
          },
        },
      ]}
    >
      <Effects
        effects={[
          ['lock', t('admin.dialogs.reinviteAdmin.effects.password')],
          ['mail', t('admin.dialogs.reinviteAdmin.effects.link')],
          ['shield-check', t('admin.dialogs.reinviteAdmin.effects.mfaKept')],
        ]}
      />
      <Field
        label={t('admin.dialogs.reinviteAdmin.reasonLabel')}
        hint={t('admin.dialogs.mfaReset.verifyHint')}
      >
        <Input
          value={reason}
          onChangeText={setReason}
          multiline
          placeholder={t('admin.dialogs.reinviteAdmin.reasonPlaceholder')}
        />
      </Field>
      <CodeField
        code={code}
        onChange={(value) => {
          setCode(value);
          setFailed(null);
        }}
        error={failed?.key === 'admin.admins.recovery.codeInvalid'}
      />
      {failed !== null ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failed.key, failed.values)}
        </Banner>
      ) : null}
    </Dialog>
  );
}

export function DisableAdminDialog({
  admin,
  onClose,
}: {
  readonly admin: AdminRow;
  readonly onClose: () => void;
}) {
  const t = useT();
  const { disable } = useAdminActions();
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('');
  const [failed, setFailed] = useState<ErrorMessage | null>(null);
  return (
    <Dialog
      open
      title={t('admin.dialogs.confirm.disableAdmin.title', { name: admin.displayName })}
      leading={<IconTile icon={{ name: 'user-x' }} tone="danger" />}
      note={t('admin.dialogs.confirm.common.footer')}
      actions={[
        {
          label: t('admin.dialogs.confirm.common.cancel'),
          variant: 'secondary',
          disabled: disable.isPending,
          onPress: onClose,
        },
        {
          label: t('admin.dialogs.confirm.disableAdmin.confirm'),
          variant: 'danger',
          disabled: reason.trim() === '' || code.length !== CODE_LENGTH,
          loading: disable.isPending,
          onPress: () => {
            setFailed(null);
            disable.mutate(
              { adminId: admin.adminId, reason: reason.trim(), code },
              { onSuccess: onClose, onError: (error) => setFailed(refusalText(error)) },
            );
          },
        },
      ]}
    >
      <section className="section">
        <h3 className="group-label">{t('admin.dialogs.confirm.common.effectsTitle')}</h3>
        <Effects
          effects={[
            ['lock', t('admin.dialogs.confirm.disableAdmin.effects.noSignIn')],
            ['x', t('admin.dialogs.confirm.disableAdmin.effects.final')],
            ['list', t('admin.dialogs.confirm.disableAdmin.effects.audit')],
          ]}
        />
      </section>
      <Field label={t('admin.dialogs.confirm.disableAdmin.reasonLabel')}>
        <Input
          value={reason}
          onChangeText={setReason}
          multiline
          placeholder={t('admin.dialogs.confirm.common.reasonPlaceholder')}
        />
      </Field>
      <CodeField
        code={code}
        onChange={(value) => {
          setCode(value);
          setFailed(null);
        }}
        error={failed?.key === 'admin.admins.recovery.codeInvalid'}
      />
      {failed !== null ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failed.key, failed.values)}
        </Banner>
      ) : null}
    </Dialog>
  );
}

export function RecoveryCodesDialog({ onClose }: { readonly onClose: () => void }) {
  const t = useT();
  const { regenerate } = useAdminActions();
  const [code, setCode] = useState('');
  const [refused, setRefused] = useState<ErrorMessage | null>(null);
  const [codes, setCodes] = useState<readonly string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const create = () => {
    setRefused(null);
    regenerate.mutate(
      { code },
      {
        onSuccess: ({ recoveryCodes }) => setCodes(recoveryCodes),
        onError: (error) => setRefused(refusalText(error)),
      },
    );
  };
  return (
    <Dialog
      open
      title={t('admin.admins.recovery.title')}
      leading={<IconTile icon={{ name: 'key-round' }} tone="primary" />}
      actions={
        codes === null
          ? [
              {
                label: t('admin.dialogs.confirm.common.cancel'),
                variant: 'secondary',
                disabled: regenerate.isPending,
                onPress: onClose,
              },
              {
                label: t('admin.admins.recovery.confirm'),
                disabled: code.length !== CODE_LENGTH,
                loading: regenerate.isPending,
                onPress: create,
              },
            ]
          : [{ label: t('admin.admins.recovery.done'), disabled: !saved, onPress: onClose }]
      }
    >
      {codes === null ? (
        <>
          <p className="text-callout tone-muted">{t('admin.admins.recovery.text')}</p>
          <CodeField
            code={code}
            onChange={(value) => {
              setCode(value);
              setRefused(null);
            }}
            error={refused !== null}
          />
          {refused === null ? null : (
            <Banner icon={{ name: 'alert-circle' }} tone="danger">
              {t(refused.key, refused.values)}
            </Banner>
          )}
        </>
      ) : (
        <RecoveryCodes codes={codes} saved={saved} onSaved={setSaved} />
      )}
    </Dialog>
  );
}
