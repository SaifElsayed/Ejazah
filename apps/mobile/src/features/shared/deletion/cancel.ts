// R1 T206 (SRS DEC-136): what the landing of a deletion's grace does (components/DeletionPending.tsx).
// «إلغاء الحذف» sends `account.cancelDeletion({})` (its body rule, T099's, as `auth.signOut`), then
// reads `account.me` again, which lands the account where it now belongs; «تسجيل الخروج» is the
// account tab's sign-out (`useAccountActions`). Both are admitted while the deletion is pending.
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { ME_QUERY_KEY } from '../../../lib/account';
import { useApi } from '../../../lib/api';
import { useAccountActions } from '../account/hooks';

export function useCancelDeletion() {
  const { client } = useApi();
  const queries = useQueryClient();
  const actions = useAccountActions();
  return useMemo(
    () => ({
      async cancel(): Promise<void> {
        await client.api.account.cancelDeletion.mutate({});
        await queries.invalidateQueries({ queryKey: ME_QUERY_KEY });
      },
      signOut: () => actions.signOut(),
    }),
    [client, queries, actions],
  );
}
