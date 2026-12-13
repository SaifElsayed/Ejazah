// R1 T205 as amended: the Terms version whose notice the person closed, kept on the phone per account
// (`expo-secure-store`, read synchronously as the kept appearance and language are), so the notice
// shows once per version: a newer version shows it again, another account on the same phone sees its
// own. A store that cannot be read shows the notice; one that cannot be written still hides it now.
import * as SecureStore from 'expo-secure-store';

const keptOptions: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

const keyOf = (userId: string) => `ijazah.termsNotice.closed.${userId}`;

/** The version this account's notice was closed for, or null. */
export function closedVersion(userId: string): string | null {
  try {
    return SecureStore.getItem(keyOf(userId), keptOptions) ?? null;
  } catch {
    return null;
  }
}

/** Keeps `version` as closed for this account. */
export function keepClosed(userId: string, version: string): void {
  try {
    SecureStore.setItem(keyOf(userId), version, keptOptions);
  } catch {
    console.warn('The closed Terms notice could not be kept on the phone.');
  }
}
