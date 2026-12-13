// T084: where the account's pushed screens lead. Back goes to the account tab when there is nothing to
// go back to (the boards' «رجوع» → StudentAccount).
// R2 T210 (SRS DEC-134; FR-202 as amended): «إعدادات الحساب» is the account's pushed page, and
// «إجازاتي», no longer a tab, keeps its route and opens from «حسابي».
import { router } from 'expo-router';

export const PROFILE_EDITOR_ROUTE = '/(student)/account/profile';
export const DELETE_ACCOUNT_ROUTE = '/(student)/account/delete';
export const ACCOUNT_SETTINGS_ROUTE = '/(student)/account/settings';
export const CREDENTIALS_ROUTE = '/(student)/(tabs)/credentials';

export function leaveToAccount(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/(student)/(tabs)/account');
}
