// R2 T210 (the owner's A1 (أ)): «إجازاتي» is pushed from «حسابي», so back goes there; to the account
// tab when there is nothing to go back to. Its own, as the account's (`features/student/account`)
// carries the sign-in providers' modules with its index.
import { router } from 'expo-router';

export function leaveToAccount(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/(student)/(tabs)/account');
}
