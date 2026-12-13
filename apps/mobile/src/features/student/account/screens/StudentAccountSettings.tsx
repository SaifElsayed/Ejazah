// R2 T210 (SRS DEC-134; frame «إعدادات الحساب»): the student's «إعدادات الحساب», at
// `(student)/account/settings`: the shared page, back to «حسابي», and «حذف الحساب» to the
// student's deletion.
import { router } from 'expo-router';

import { AccountSettingsScreen } from '../../../shared/account';
import { DELETE_ACCOUNT_ROUTE, leaveToAccount } from '../navigation';

export function StudentAccountSettings() {
  return (
    <AccountSettingsScreen
      onLeave={leaveToAccount}
      onDelete={() => router.push(DELETE_ACCOUNT_ROUTE)}
    />
  );
}
