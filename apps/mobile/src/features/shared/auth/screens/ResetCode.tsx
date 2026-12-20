// R1 T202 (SRS FR-AUTH-6 as amended, DEC-135; the owner's «ب» of 2026-12-13): «رمز الاستعادة», the
// reset's first page. The code is sent with the address to `auth.email.verifyResetCode`, which
// spends it and answers a short-lived permit, the same answer for every address; the permit goes
// to the host (`ResetPassword.tsx`), which keeps it in memory only. A wrong code reads
// «الرمز غير صحيح.»; the attempt that spends the last try carries the wait before a new code and
// holds «تحقق» (T203). A permit the password page saw refused brings the person back here, told to
// ask for a new code.
// 002:T232 (diff A G3; frame «رمز الاستعادة»): the title in the bar beside the back arrow,
// the lede under it.
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import {
  ActionBar,
  Banner,
  BarHeader,
  Button,
  Field,
  Otp as OtpCells,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { errorCodeOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { StackScreen } from '../../screen';
import { useAuthApi } from '../api';
import { type CodeWait, Resend } from '../components/parts';

const CODE_LENGTH = 6;

export function ResetCode({
  email,
  wait,
  askNew,
  onPermit,
}: {
  readonly email: string;
  /** The wait before a new code, the host's, so it outlives this page. */
  readonly wait: CodeWait;
  /** The password page saw the permit refused: a new code is needed. */
  readonly askNew: boolean;
  readonly onPermit: (resetToken: string) => void;
}) {
  const t = useT();
  const auth = useAuthApi();
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<'code' | ErrorMessage | null>(null);
  const [notice, setNotice] = useState(askNew);
  const [busy, setBusy] = useState(false);

  const verify = async () => {
    setProblem(null);
    setBusy(true);
    try {
      onPermit(await auth.verifyResetCode(email, code));
    } catch (caught: unknown) {
      if (errorCodeOf(caught) !== 'CODE_INVALID') {
        setProblem(genericErrorKey(caught, 'common.state.actionError'));
      } else if (!wait.refused(caught)) {
        setProblem('code');
      }
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setProblem(null);
    try {
      wait.sent(await auth.requestPasswordReset(email));
      setCode('');
      setNotice(false);
    } catch (caught: unknown) {
      if (!wait.refused(caught)) setProblem(genericErrorKey(caught, 'common.state.actionError'));
    }
  };

  return (
    <StackScreen
      header={
        <BarHeader
          title={t('auth.resetCode.title')}
          back={{ kind: 'back', onPress: () => router.back() }}
        />
      }
      footer={
        <ActionBar>
          <Button
            label={t('auth.resetCode.verify')}
            layout="block"
            loading={busy}
            disabled={busy || wait.spent || code.length !== CODE_LENGTH}
            onPress={() => void verify()}
          />
        </ActionBar>
      }
    >
      <Text tone="muted">{t('auth.resetCode.lede', { email })}</Text>
      {notice ? (
        <Banner icon={{ name: 'info' }} tone="info">
          {t('auth.resetCode.askNew')}
        </Banner>
      ) : null}
      {problem !== null && problem !== 'code' ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(problem.key, problem.values)}
        </Banner>
      ) : null}
      <View style={{ gap: tokens.space['3'] }}>
        <Field
          label={t('auth.resetPassword.code')}
          {...(problem === 'code' ? { error: t('auth.code.wrong') } : {})}
        >
          <OtpCells value={code} onChange={setCode} />
        </Field>
        <Resend wait={wait} onResend={() => void resend()} />
      </View>
    </StackScreen>
  );
}
