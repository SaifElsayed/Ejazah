// T053: the payments monitor's reads over the client, through TanStack Query (research R-113). Each
// read is an audited `payments.listed` or `payments.viewed` on the server, so a page is kept a little
// while and the last page stays while the next of the same filters loads. The monitor moves nothing
// (FR-401); 006:T065 (FR-813): its one write records what an order in another currency brought in
// pounds, or corrects it, through the payouts' two procedures.
import type { PayoutsRecordReceivedInput } from '@ijazah/contracts/admin';
import type { Piasters } from '@ijazah/money';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAdmin } from '../../lib/admin-context';
import type { AdminClient } from '../../lib/client';
import { HOME } from '../home/queries';

type Api = AdminClient['api'];
export type PaymentsFilter = Omit<Parameters<Api['payments']['list']['query']>[0], 'cursor'>;
export type PaymentStatus = NonNullable<PaymentsFilter['status']>;
export type PaymentsPage = Awaited<ReturnType<Api['payments']['list']['query']>>;
export type PaymentRow = PaymentsPage['items'][number];
export type PaymentDetail = Awaited<ReturnType<Api['payments']['get']['query']>>;

const PAYMENTS = ['payments'] as const;
/** How long a read stays fresh: going back to a page does not read it again at once. */
const FRESH_MS = 30_000;

export function usePaymentsPage(filter: PaymentsFilter, cursor: string | undefined) {
  const { client } = useAdmin();
  const filters = JSON.stringify(filter);
  return useQuery({
    queryKey: [...PAYMENTS, 'list', filters, cursor ?? null],
    queryFn: () =>
      client.api.payments.list.query({ ...filter, ...(cursor === undefined ? {} : { cursor }) }),
    staleTime: FRESH_MS,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === filters ? previous : undefined,
  });
}

/** What rests on an order's pounds: the monitor, the payouts, the cases' amounts, the home's count. */
const AFTER_RECEIVED = [PAYMENTS, ['payouts'], ['cases'], HOME] as const;

/** A record's figure and reason; a correction's with the figure it replaces. */
export interface Received extends Pick<PayoutsRecordReceivedInput, 'reason'> {
  readonly received_piasters: Piasters;
  readonly current_piasters?: Piasters;
}

/**
 * 006:T065 (FR-813): records what the order brought, or corrects that record, under the key its dialog
 * minted. Read again once settled, a refusal included: it says the page was behind.
 */
export function useReceived(paymentId: string, idempotencyKey: string) {
  const { client } = useAdmin();
  const queries = useQueryClient();
  return useMutation({
    mutationFn: ({ current_piasters, ...asked }: Received) =>
      current_piasters === undefined
        ? client.api.payouts.recordReceived.mutate({ paymentId, ...asked, idempotencyKey })
        : client.api.payouts.correctReceived.mutate({
            paymentId,
            ...asked,
            current_piasters,
            idempotencyKey,
          }),
    onSettled: () =>
      Promise.all(AFTER_RECEIVED.map((queryKey) => queries.invalidateQueries({ queryKey }))),
  });
}

export function usePayment(paymentId: string) {
  const { client } = useAdmin();
  return useQuery({
    queryKey: [...PAYMENTS, 'get', paymentId],
    queryFn: () => client.api.payments.get.query({ paymentId }),
    staleTime: FRESH_MS,
  });
}
