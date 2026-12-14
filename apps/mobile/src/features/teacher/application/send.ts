// T058 (FR-150, ADR 0017 D1): sending the application from its last step, which is the ijazah step,
// or since 002:T209 the documents step when مسار الحفظ alone is chosen (the ijazah step is skipped).
// The first application is keyed, a reapplication not (`useApplicationActions().send`); once sent the
// status opens; a refusal keeps the draft and is said in place.
import { router } from 'expo-router';
import { useState } from 'react';

import { type ErrorMessage, genericErrorKey } from '../../../lib/error-message';
import { useApplicationActions } from './api';
import { getApplication } from './draft';

export function useSendApplication() {
  const actions = useApplicationActions();
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);

  async function send(): Promise<void> {
    setSending(true);
    setFailure(null);
    try {
      await actions.send(getApplication());
      router.replace('/(teacher)/application/status');
    } catch (caught: unknown) {
      setFailure(genericErrorKey(caught, 'common.state.actionError'));
    } finally {
      setSending(false);
    }
  }

  return { send, sending, failure };
}
