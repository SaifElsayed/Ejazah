// T050 (FR-AUTH-1, ADR 0012 D1, FR-128): a new account by email. The address, a password of the
// contract's length (no composition rule; the breached check is the server's at `complete`) and
// its confirmation; the code is sent and the password stays on the device until the onboarding
// sends it with `onboarding.complete`. The answer is the same for every address: a conflict is told
// only after the code proves the mailbox (app-surface.md).
//
// T137 (the owner's decision of 2026-11-01): the password goes with the code request, so a breached
// one is said under its field here, where the person can change it, and no code goes out. The
// onboarding's last step checks it again and, should it refuse, leads back here with the same words.
// 002:T232 (diff A G3; frame «حساب جديد بالبريد»): the title in the bar beside the back arrow, and
// «لديك حساب؟ الدخول» in the body under the fields.
import { emailAddress, PASSWORD_MIN_LENGTH } from '@ijazah/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import {
  ActionBar,
  Banner,
  BarHeader,
  Button,
  Field,
  InlineLink,
  Input,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { errorCodeOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { openPage } from '../../../../lib/navigate';
import { StackScreen } from '../../screen';
import { PASSWORD_WEAK_PROBLEM, useAuthApi } from '../api';
import { nextCodeAfter, resendWaitOf } from '../components/parts';
import { setPendingEmail } from '../pending';

type Problem = { readonly field: 'email' | 'password' | 'confirm'; readonly key: MessageKey };

const WEAK: Problem = { field: 'password', key: 'auth.password.weak' };

/** What is wrong with the form before anything is sent, if anything. */
export function signUpProblem(email: string, password: string, confirm: string): Problem | null {
  if (!emailAddress.safeParse(email.trim()).success) {
    return { field: 'email', key: 'auth.field.emailInvalid' };
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return { field: 'password', key: 'auth.password.minLength' };
  }
  if (password !== confirm) return { field: 'confirm', key: 'auth.password.mismatch' };
  return null;
}

export function EmailSignUp() {
  const t = useT();
  const auth = useAuthApi();
  const { problem: sentBack } = useLocalSearchParams<{ problem?: string }>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (sentBack === PASSWORD_WEAK_PROBLEM) setProblem(WEAK);
  }, [sentBack]);

  const submit = async () => {
    setFailure(null);
    const found = signUpProblem(email, password, confirm);
    setProblem(found);
    if (found !== null) return;
    setBusy(true);
    const openCode = (retryAfterSeconds: number) => {
      setPendingEmail(email.trim(), password, nextCodeAfter(retryAfterSeconds));
      openPage('/(auth)/otp');
    };
    try {
      openCode((await auth.requestSignUpCode(email.trim(), password)).retryAfterSeconds);
    } catch (caught: unknown) {
      const wait = resendWaitOf(caught);
      // L6-6: the code sent a moment ago still works; only a new one waits.
      if (wait !== undefined) openCode(wait);
      else if (errorCodeOf(caught) === 'PASSWORD_WEAK') setProblem(WEAK);
      else setFailure(genericErrorKey(caught, 'common.state.actionError'));
    } finally {
      setBusy(false);
    }
  };

  const errorOf = (field: Problem['field']) =>
    problem?.field === field ? { error: t(problem.key) } : {};

  return (
    <StackScreen
      header={
        <BarHeader
          title={t('auth.emailSignUp.title')}
          back={{ kind: 'back', onPress: () => router.back() }}
        />
      }
      footer={
        <ActionBar>
          <Button
            label={t('auth.emailSignUp.sendCode')}
            layout="block"
            loading={busy}
            disabled={busy}
            onPress={() => void submit()}
          />
        </ActionBar>
      }
    >
      {failure !== null ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      ) : null}
      <Field label={t('auth.field.email')} {...errorOf('email')}>
        <Input value={email} onChangeText={setEmail} keyboard="email" ltr />
      </Field>
      <Field
        label={t('auth.field.password')}
        {...(problem?.field === 'password' ? {} : { hint: t('auth.password.minLength') })}
        {...errorOf('password')}
      >
        <Input value={password} onChangeText={setPassword} secure ltr />
      </Field>
      <Field label={t('auth.field.confirmPassword')} {...errorOf('confirm')}>
        <Input value={confirm} onChangeText={setConfirm} secure ltr />
      </Field>
      <Text variant="callout" tone="muted">
        {t('auth.emailSignUp.haveAccount')}{' '}
        <InlineLink label={t('auth.emailSignUp.signIn')} onPress={() => router.back()} />
      </Text>
    </StackScreen>
  );
}
