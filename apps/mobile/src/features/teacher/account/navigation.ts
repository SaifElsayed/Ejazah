// T084: where the teacher's deletion leads. Back goes to the account tab when there is nothing to
// go back to (the boards' «رجوع» → TeacherAccount).
// R2 T211 (SRS DEC-134; FR-202 as amended): «إعدادات الحساب» is the account's pushed page, and
// «باقاتي», no longer a tab, opens from «حسابي» as a page of its own (T257: no tab bar under it).
import { router } from 'expo-router';

export const DELETE_ACCOUNT_TEACHER_ROUTE = '/(teacher)/account/delete';
export const TEACHER_ACCOUNT_SETTINGS_ROUTE = '/(teacher)/account/settings';
export const PACKAGES_ROUTE = '/(teacher)/packages';

export function leaveToAccount(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/(teacher)/(tabs)/account');
}
