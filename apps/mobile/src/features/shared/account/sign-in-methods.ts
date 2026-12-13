// R2 T210 (the owner's Q1 (أ) of 2026-12-13; Saif's PR #172 follow-up 8): the ways the account
// signs in, as «إعدادات الحساب» lists them: `account.me`'s `signInMethods`, or, from an older server
// that sends no list, its one `signInMethod`.
import type { MeOutput, SignInMethod } from '@ijazah/contracts';

export function signInMethodsOf(
  me: Pick<MeOutput, 'signInMethod' | 'signInMethods'>,
): readonly SignInMethod[] {
  return me.signInMethods === undefined || me.signInMethods.length === 0
    ? [me.signInMethod]
    : me.signInMethods;
}
