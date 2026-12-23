// 003:T105 (SRS DEC-89): «تحويلات المعلمين»'s reads and its one write over the client, through
// TanStack Query (research R-113), as the payments monitor reads (`pages/payments/queries.ts`). Each
// read is an audited `payouts.listed` or `payouts.viewed` on the server, so a page is kept a little
// while and the last page stays while the next of the same filter loads. The mark («تم الصرف») is
// keyed by the caller, and once it is done the list and the teacher's detail are read again.
import type { Piasters } from '@ijazah/money';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useAdmin } from '../../lib/admin-context';
import type { AdminClient } from '../../lib/client';
import { HOME } from '../home/queries';

type Payouts = AdminClient['api']['payouts'];
export type PayoutsFilter = Omit<Parameters<Payouts['list']['query']>[0], 'cursor'>;
export type PayoutsPage = Awaited<ReturnType<Payouts['list']['query']>>;
export type PayoutsRow = PayoutsPage['items'][number];
export type PayoutsDetail = Awaited<ReturnType<Payouts['get']['query']>>;
export type PayoutReleaseRow = PayoutsDetail['releases'][number];
export type PayoutUndeterminedRow = NonNullable<PayoutsDetail['undetermined']>[number];
export type PayoutDeductionRow = PayoutsDetail['deductions'][number];

const PAYOUTS = ['payouts'] as const;
/** How long a read stays fresh: going back to a page does not read it again at once. */
const FRESH_MS = 30_000;

export function usePayoutsPage(filter: PayoutsFilter, cursor: string | undefined) {
  const { client } = useAdmin();
  const filters = JSON.stringify(filter);
  return useQuery({
    queryKey: [...PAYOUTS, 'list', filters, cursor ?? null],
    queryFn: () =>
      client.api.payouts.list.query({ ...filter, ...(cursor === undefined ? {} : { cursor }) }),
    staleTime: FRESH_MS,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === filters ? previous : undefined,
  });
}

export function useTeacherPayouts(teacherUserId: string) {
  const { client } = useAdmin();
  return useQuery({
    queryKey: [...PAYOUTS, 'get', teacherUserId],
    queryFn: () => client.api.payouts.get.query({ teacherUserId }),
    staleTime: FRESH_MS,
  });
}

/** Reads the payouts and the side list's counts (L7-4) again, after a write. */
function useRereadPayouts() {
  const queries = useQueryClient();
  return () => {
    void queries.invalidateQueries({ queryKey: HOME });
    return queries.invalidateQueries({ queryKey: PAYOUTS });
  };
}

/**
 * «تم الصرف» on one written release of the amount shown, under the key its dialog minted when it opened.
 * 006:T065: read again once settled, a refusal included: it says the page was behind.
 */
export function useMarkPaid(
  release: { readonly releaseId: string; readonly amount_piasters: Piasters },
  idempotencyKey: string,
) {
  const { client } = useAdmin();
  const reread = useRereadPayouts();
  return useMutation({
    mutationFn: () => client.api.payouts.mark.mutate({ ...release, idempotencyKey }),
    onSettled: reread,
  });
}

/** «التراجع عن الصرف» on one marked release, with its reason, under the key its sheet minted. */
export function useUnmarkPaid(releaseId: string, idempotencyKey: string) {
  const { client } = useAdmin();
  const reread = useRereadPayouts();
  return useMutation({
    mutationFn: (reason: string) =>
      client.api.payouts.unmark.mutate({ releaseId, reason, idempotencyKey }),
    onSuccess: reread,
  });
}

/**
 * 006:T032 (SRS DEC-120, FR-762): «صرف بعذر» on a recitation teacher's dropout, its amount in whole
 * piasters and its reason, under the key its dialog minted; the payouts are read again after it.
 */
export function useAddExcused(enrollmentId: string, idempotencyKey: string) {
  const { client } = useAdmin();
  const reread = useRereadPayouts();
  return useMutation({
    mutationFn: (asked: { readonly amount_piasters: Piasters; readonly reason: string }) =>
      client.api.payouts.addExcused.mutate({ enrollmentId, ...asked, idempotencyKey }),
    onSuccess: reread,
  });
}

/** 006:T032 (the owner's (b)): the cancel of an unmarked excused release, with its reason. */
export function useCancelExcused(releaseId: string, idempotencyKey: string) {
  const { client } = useAdmin();
  const reread = useRereadPayouts();
  return useMutation({
    mutationFn: (reason: string) =>
      client.api.payouts.cancelExcused.mutate({ releaseId, reason, idempotencyKey }),
    onSuccess: reread,
  });
}
