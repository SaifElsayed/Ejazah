// R2 T211 (SRS DEC-134; frame «إعدادات الحساب»): the teacher's «إعدادات الحساب», at
// `(teacher)/account/settings`: the shared page (T210), back to «حسابي», and «حذف الحساب» to the
// teacher's deletion.
import { openPage } from '../../../../lib/navigate';
import { AccountSettingsScreen } from '../../../shared/account';
import { DELETE_ACCOUNT_TEACHER_ROUTE, leaveToAccount } from '../navigation';

export function TeacherAccountSettings() {
  return (
    <AccountSettingsScreen
      onLeave={leaveToAccount}
      onDelete={() => openPage(DELETE_ACCOUNT_TEACHER_ROUTE)}
    />
  );
}
