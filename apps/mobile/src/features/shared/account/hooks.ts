// T052 (FR-131, FR-AUTH-7): what both account tabs do. The language switches in place and is
// stored on the account; sign-out revokes the device's session (`auth.signOut`, admitted for a
// restricted account) and forgets the tokens, the device signed out even when the server cannot be
// reached, so a shared phone is never left signed in.
//
// B50 T148: the sign-out signs the device out of the Google SDK too (`signOutProviders`), loaded
// only then, so this folder's entry still loads no provider's native module (deletion/api.ts).
//
// R3 (005:T020's follow-up Q-T3; FR-623): before the session is revoked, the device's push token
// held by the push binding is removed from the account (`account.pushToken.remove`), best effort:
// a failed removal never holds the sign-out.
//
// T201 (FR-131 as amended): the choice on «اللغة» is «لغة الجهاز», «العربية» or «English»; the
// account stores the language it opens in, and the phone keeps the choice (i18n/index.ts).
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { chooseLanguage, type LanguageChoice, localeOf } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import { useApi } from '../../../lib/api';
import { setSession } from '../../../lib/session';
import { removeHeldPushToken } from '../push';

/**
 * Signs the device out of the sign-in provider in the background: never waited on, so a provider
 * that fails or hangs never holds a session's end. A failure is logged with no data.
 */
export function signOutOfProviders(): void {
  void (async () => {
    try {
      // An inline require, as lib/plural-rules.ts loads its polyfill: Metro evaluates the module
      // only here, and the test run (CommonJS) cannot run `import()` without a Node flag.
      const providers = require('../auth/providers') as typeof import('../auth/providers');
      await providers.signOutProviders();
    } catch {
      console.warn('The sign-in provider sign-out could not run.');
    }
  })();
}

export function useAccountActions() {
  const { client, sessions } = useApi();
  const queries = useQueryClient();
  return useMemo(
    () => ({
      /**
       * Stores on the account the language `choice` opens in, then keeps the choice and switches the
       * screen: a change of direction reloads the app (lib/direction.ts), which would drop a call
       * still on its way. A failed store still switches the screen; the next choice stores it again.
       */
      async setLanguage(choice: LanguageChoice): Promise<void> {
        try {
          const language = localeOf(choice);
          await client.api.account.setLanguage.mutate({ language });
          await queries.invalidateQueries({ queryKey: ME_QUERY_KEY });
        } finally {
          chooseLanguage(choice);
        }
      },

      async signOut(): Promise<void> {
        signOutOfProviders();
        await removeHeldPushToken((input) => client.api.account.pushToken.remove.mutate(input));
        await client.api.auth.signOut.mutate({}).catch(() => undefined);
        await sessions.clear();
        setSession({ kind: 'signed-out' });
      },
    }),
    [client, sessions, queries],
  );
}
