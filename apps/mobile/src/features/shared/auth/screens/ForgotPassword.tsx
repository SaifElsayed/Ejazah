// T050 (FR-AUTH-6, ADR 0012 D1; decision 4): the forgotten password. The same answer, the same work
// and the same timing for every address (the server's), so the screen moves on to the new password
// whatever the address, saying only that a code came if the address has a password. R1 T202
// (FR-129 as amended): «الدخول بطريقة أخرى» is removed; the code's page is «رمز الاستعادة».
// 002:T232 (diff A G3; frame «نسيت كلمة المرور»): the title in the bar beside the back arrow,
// the lede under it.
import { emailAddress } from '@ijazah/contracts';
import { router } from 'expo-router';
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
import { useT } from '../../../../i18n';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { openPage } from '../../../../lib/navigate';
import { StackScreen } from '../../screen';
import { useAuthApi } from '../api';
import { nextCodeAfter, resendWaitOf } from '../components/parts';
import { setPendingEmail } from '../pending';

export function ForgotPassword() {
  const t = useT();
  const auth = useAuthApi();
  const [email, setEmail] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setFailure(null);
    const address = email.trim();
    setInvalid(!emailAddress.safeParse(address).success);
    if (!emailAddress.safeParse(address).success) return;
    setBusy(true);
    const openCode = (retryAfterSeconds: number) => {
      setPendingEmail(address, undefined, nextCodeAfter(retryAfterSeconds));
      openPage('/(auth)/reset-password');
    };
    try {
      openCode((await auth.requestPasswordReset(address)).retryAfterSeconds);
    } catch (caught: unknown) {
      const wait = resendWaitOf(caught);
      // L6-6: the code sent a moment ago still works; only a new one waits.
      if (wait !== undefined) openCode(wait);
      else setFailure(genericErrorKey(caught, 'common.state.actionError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StackScreen
      header={
        <BarHeader
          title={t('auth.forgotPassword.title')}
          back={{ kind: 'back', onPress: () => router.back() }}
        />
      }
      footer={
        <ActionBar>
          <Button
            label={t('auth.forgotPassword.sendCode')}
            layout="block"
            loading={busy}
            disabled={busy || email.trim() === ''}
            onPress={() => void send()}
          />
        </ActionBar>
      }
    >
      <Text tone="muted">{t('auth.forgotPassword.lede')}</Text>
      {failure !== null ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      ) : null}
      <Field
        label={t('auth.field.email')}
        {...(invalid ? { error: t('auth.field.emailInvalid') } : {})}
      >
        <Input value={email} onChangeText={setEmail} keyboard="email" ltr />
      </Field>
    </StackScreen>
  );
}
