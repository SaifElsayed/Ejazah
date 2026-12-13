// T050 (FR-AUTH-6, FR-128): the forgotten password's reset, behind `(auth)/reset-password`.
//
// R1 T202 (SRS FR-AUTH-6 as amended, DEC-135; the owner's «ب» of 2026-12-13): two pages.
// «رمز الاستعادة» (`ResetCode`) spends the code for a short-lived permit; «كلمة مرور جديدة»
// (`NewPassword`) uses it once with the new password. The permit lives in this component's state
// and nowhere else: not the device's storage, not a route parameter, not the pending address; it
// is dropped when the person goes back to the code or the password page sees it refused. The wait
// before a new code is held here too, so it runs across both pages (T194, T203). The one-call
// `auth.email.resetPassword` stays on the server for old builds; this screen never calls it.
import { useState } from 'react';

import { useCodeWait } from '../components/parts';
import { getPendingEmail } from '../pending';
import { NewPassword } from './NewPassword';
import { ResetCode } from './ResetCode';

export function ResetPassword() {
  const pending = getPendingEmail();
  const wait = useCodeWait(pending?.nextCodeAt);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [askNew, setAskNew] = useState(false);

  if (resetToken === null) {
    return (
      <ResetCode
        email={pending?.email ?? ''}
        wait={wait}
        askNew={askNew}
        onPermit={(token) => {
          setAskNew(false);
          setResetToken(token);
        }}
      />
    );
  }
  return (
    <NewPassword
      resetToken={resetToken}
      onBack={() => setResetToken(null)}
      onRefused={() => {
        setResetToken(null);
        setAskNew(true);
      }}
    />
  );
}
