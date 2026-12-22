// 002:T246 (diff E G7; the owner's Q2): «تم التحقق من حساب الاستلام» shows once, the first time the
// payout is opened after a verification. The verification shown is kept on the phone per teacher, as
// the closed Terms notice is (`features/shared/terms-notice/closed.ts`); a replaced account's own
// verification is another. A store that cannot be read shows it; one that cannot be written shows it
// again at the next visit.
import * as SecureStore from 'expo-secure-store';

const keptOptions: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

const keyOf = (userId: string) => `ijazah.payoutVerified.shown.${userId}`;

/** Whether this teacher has seen the outcome of the verification of `verifiedAt`. */
export function outcomeShown(userId: string, verifiedAt: string): boolean {
  try {
    return SecureStore.getItem(keyOf(userId), keptOptions) === verifiedAt;
  } catch {
    return false;
  }
}

/** Keeps the verification of `verifiedAt` as shown to this teacher. */
export function keepOutcomeShown(userId: string, verifiedAt: string): void {
  try {
    SecureStore.setItem(keyOf(userId), verifiedAt, keptOptions);
  } catch {
    console.warn('The payout outcome shown could not be kept on the phone.');
  }
}
