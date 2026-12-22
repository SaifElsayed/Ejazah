// 002:T255 (SRS DEC-169; the owner's «موافق» of 2026-12-22): whether the phone speaks of a payout
// account at all. With trial payments no gateway can take one and an approved teacher is shown to
// students without it (T251), so the approved screen and the account leave it out; with real payments
// both are as before, by themselves. A server that cannot be asked hides nothing.
import type { PublicConfig } from '@ijazah/contracts';
import { useQuery } from '@tanstack/react-query';

import { useApi } from '../../../lib/api';

/** Whether the payout account is shown; undefined until the payment mode is known. */
export function usePayoutShown(): boolean | undefined {
  const { client } = useApi();
  const config = useQuery<PublicConfig>({
    queryKey: ['platform', 'publicConfig'],
    queryFn: () => client.publicConfig(),
  });
  if (config.data !== undefined) return config.data.paymentMode !== 'test';
  return config.isError ? true : undefined;
}
