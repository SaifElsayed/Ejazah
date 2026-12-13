// T050 (FR-AUTH-1, ADR 0012 D1): the code that proves the new account's address. Six cells, the
// confirm button once six digits are in, the resend countdown and the way back to change the
// address. A proved address starts the onboarding (Role); one another method already holds opens
// the conflict sheet, told only now that the mailbox is proved (app-surface.md). T097: one that
// belongs to a banned person's deleted account lands on the signed-out banned state.
//
// R1 T194 and T203 (SRS FR-AUTH-1, NFR-SEC-10 as amended, DEC-135): the wait counts down from the
// seconds the request answered (kept beside the address, `pending.ts`) and «إعادة الإرسال» waits
// for it. A wrong code reads «الرمز غير صحيح.» and never what is left, and the boxes never turn
// red; the attempt that spends the code's last try carries the wait before a new one, so the
// screen says it and holds the confirm until a new code is sent.
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import {
  ActionBar,
  Banner,
  Button,
  Field,
  Otp as OtpCells,
  PageIntro,
  TextLink,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { errorCodeOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { BackBar, StackScreen } from '../../screen';
import { BANNED_ROUTE, useAuthApi } from '../api';
import { type SignInConflict, SignInConflictSheet } from '../components/SignInConflictSheet';
import { Resend, useCodeWait } from '../components/parts';
import { getPendingEmail } from '../pending';

const CODE_LENGTH = 6;

export function Otp() {
  const t = useT();
  const auth = useAuthApi();
  const pending = getPendingEmail();
  const email = pending?.email ?? '';
  const [code, setCode] = useState('');
  const [error, setError] = useState<'code' | ErrorMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<SignInConflict | null>(null);
  const wait = useCodeWait(pending?.nextCodeAt);

  const confirm = async () => {
    setError(null);
    setBusy(true);
    try {
      const outcome = await auth.verifySignUpCode(email, code, pending?.password ?? '');
      if (outcome.kind === 'onboarding') router.push('/(auth)/role');
      if (outcome.kind === 'conflict') setConflict(outcome);
      if (outcome.kind === 'banned') router.replace(BANNED_ROUTE);
    } catch (caught: unknown) {
      if (errorCodeOf(caught) !== 'CODE_INVALID') {
        setError(genericErrorKey(caught, 'common.state.actionError'));
      } else if (!wait.refused(caught)) {
        setError('code');
      }
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      wait.sent(await auth.requestSignUpCode(email));
      setCode('');
    } catch (caught: unknown) {
      if (!wait.refused(caught)) setError(genericErrorKey(caught, 'common.state.actionError'));
    }
  };

  return (
    <StackScreen
      header={<BackBar onPress={() => router.back()} />}
      footer={
        <ActionBar>
          <Button
            label={t('auth.otp.confirm')}
            layout="block"
            loading={busy}
            disabled={busy || wait.spent || code.length !== CODE_LENGTH}
            onPress={() => void confirm()}
          />
          <View style={{ alignSelf: 'center' }}>
            <TextLink label={t('auth.otp.changeEmail')} onPress={() => router.back()} />
          </View>
        </ActionBar>
      }
    >
      <PageIntro title={t('auth.otp.title')} lede={t('auth.otp.lede', { email })} />
      {error !== null && error !== 'code' ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(error.key, error.values)}
        </Banner>
      ) : null}
      <View style={{ gap: tokens.space['3'] }}>
        <Field
          label={t('auth.otp.code')}
          {...(error === 'code' ? { error: t('auth.code.wrong') } : {})}
        >
          <OtpCells value={code} onChange={setCode} />
        </Field>
        <Resend wait={wait} onResend={() => void resend()} />
      </View>
      <SignInConflictSheet
        conflict={conflict}
        onClose={() => setConflict(null)}
        onProvider={() => router.replace('/(auth)/welcome')}
      />
    </StackScreen>
  );
}
