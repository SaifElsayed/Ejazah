// 006:T020 (SRS DEC-112; FR-145): «تواصل مع الدعم» writes to the support address the public
// configuration serves (read once per launch, lib/client.ts); a failure to read it is said in place,
// with `genericErrorKey`. Used by the restricted screens and, since R2 T210, the account tabs.
import * as Linking from 'expo-linking';
import { useState } from 'react';

import { useApi } from '../../../lib/api';
import { type ErrorMessage, genericErrorKey } from '../../../lib/error-message';

export function useWriteToSupport() {
  const { client } = useApi();
  const [failure, setFailure] = useState<ErrorMessage | null>(null);

  async function writeToSupport(): Promise<void> {
    setFailure(null);
    try {
      const { supportEmail } = await client.publicConfig();
      await Linking.openURL(`mailto:${supportEmail}`);
    } catch (caught: unknown) {
      setFailure(genericErrorKey(caught, 'common.state.actionError'));
    }
  }

  return { failure, write: () => void writeToSupport() };
}
