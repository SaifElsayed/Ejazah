// R1 T202 (SRS FR-AUTH-6 as amended, FR-128; the owner's «ب» of 2026-12-13): «كلمة مرور جديدة», the
// reset's second page. The permit the code page earned and the new password go to
// `auth.email.setNewPassword`, which uses the permit once, revokes every other session
// (`password_reset`) and answers a session, stored as any sign-in's. A breached password
// (`PASSWORD_WEAK`) is said under its field and the permit stays good for the next try; a refused
// permit (`CODE_INVALID`: lapsed, already used) sends the person back to ask for a new code.
// 002:T232 (diff A G3; frame «كلمة مرور جديدة»): the title in the bar beside the back arrow,
// the lede under it.
import { PASSWORD_MIN_LENGTH } from '@ijazah/contracts';
import { useState } from 'react';

import {
  ActionBar,
  Banner,
  BarHeader,
  Button,
  Field,
  Input,
  Text,
} from '../../../../design/primitives';
import { type MessageKey, type MessageValues, useT } from '../../../../i18n';
import { errorCodeOf } from '../../../../lib/client';
import { genericErrorKey } from '../../../../lib/error-message';
import { StackScreen } from '../../screen';
import { useAuthApi } from '../api';

type Problem = {
  readonly field: 'password' | 'confirm' | 'form';
  readonly key: MessageKey;
  readonly values?: MessageValues;
};

export function NewPassword({
  resetToken,
  onBack,
  onRefused,
}: {
  /** The permit, held in memory by the host and nowhere else. */
  readonly resetToken: string;
  readonly onBack: () => void;
  /** The permit was refused: a new code is needed. */
  readonly onRefused: () => void;
}) {
  const t = useT();
  const auth = useAuthApi();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (password.length < PASSWORD_MIN_LENGTH) {
      setProblem({ field: 'password', key: 'auth.password.minLength' });
      return;
    }
    if (password !== confirm) {
      setProblem({ field: 'confirm', key: 'auth.password.mismatch' });
      return;
    }
    setProblem(null);
    setBusy(true);
    try {
      await auth.setNewPassword(resetToken, password);
    } catch (caught: unknown) {
      const code = errorCodeOf(caught);
      if (code === 'CODE_INVALID') {
        onRefused();
        return;
      }
      setProblem(
        code === 'PASSWORD_WEAK'
          ? { field: 'password', key: 'auth.password.weak' }
          : { field: 'form', ...genericErrorKey(caught, 'common.state.actionError') },
      );
    } finally {
      setBusy(false);
    }
  };

  const errorOf = (field: Problem['field']) =>
    problem?.field === field ? { error: t(problem.key) } : {};

  return (
    <StackScreen
      header={
        <BarHeader title={t('auth.resetPassword.title')} back={{ kind: 'back', onPress: onBack }} />
      }
      footer={
        <ActionBar>
          <Button
            label={t('auth.resetPassword.save')}
            layout="block"
            loading={busy}
            disabled={busy || password === ''}
            onPress={() => void save()}
          />
        </ActionBar>
      }
    >
      <Text tone="muted">{t('auth.newPassword.lede')}</Text>
      {problem?.field === 'form' ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(problem.key, problem.values)}
        </Banner>
      ) : null}
      <Field
        label={t('auth.field.newPassword')}
        {...(problem?.field === 'password' ? {} : { hint: t('auth.password.minLength') })}
        {...errorOf('password')}
      >
        <Input value={password} onChangeText={setPassword} secure ltr />
      </Field>
      <Field label={t('auth.field.confirmPassword')} {...errorOf('confirm')}>
        <Input value={confirm} onChangeText={setConfirm} secure ltr />
      </Field>
    </StackScreen>
  );
}
