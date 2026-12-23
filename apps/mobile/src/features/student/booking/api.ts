// T044 (FR-350, FR-351): `booking.slots` and `checkout.hold` (T031, T032, T035) as the booking sheet
// calls them. The slots are read each time the sheet opens, a hold changing them for everyone; the
// hold is sent with the key the sheet keeps for the slot chosen, so a retry after a lost answer is
// one hold (FR-106, FR-357). A hold placed, or refused `PREVIOUS_CHECKOUT`, marks the checkout's
// `checkout.current` stale, so the screen it leads to reads it again (PR #121's review, round 1).
// 006:T030 (B-FA; SRS DEC-115; FR-738 to FR-745): the student's free allowance on a track
// (`booking.assessment.freeStatus`, read while the sheet of a programme package is open) and the free
// booking on a hold (`booking.assessment.bookFree`, keyed by the sheet: one key per slot chosen, so a
// retry after a lost answer is one booking). Any answer of the free booking reads the allowance again.
// 006:T030 (B-FA; SRS DEC-116, FR-761; Q-p4 (a)): a later recitation package with the same teacher
// booked on a hold with no assessment (`booking.programme.bookAgain`, keyed by the sheet as the free
// booking is); the teacher's profile read again after any answer, its `bookAgainOpen` the server's.
import type {
  BookAgainInput,
  BookAgainOutput,
  BookFreeInput,
  BookFreeOutput,
  BookingSlotsOutput,
  CheckoutHoldInput,
  CheckoutHoldOutput,
  FreeStatusOutput,
  PackageTrack,
} from '@ijazah/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useApi } from '../../../lib/api';
import { errorCodeOf } from '../../../lib/client';
import { readAgainAfterAct } from '../../../lib/live-channel';
import { CHECKOUT_CURRENT_QUERY_KEY } from '../checkout/keys';

export const bookingSlotsQueryKey = (packageId: string) =>
  ['student', 'booking', 'slots', packageId] as const;

export function useBookingSlots(packageId: string) {
  const { client } = useApi();
  return useQuery<BookingSlotsOutput>({
    queryKey: bookingSlotsQueryKey(packageId),
    queryFn: () => client.api.booking.slots.query({ packageId }),
  });
}

export function useHold() {
  const { client } = useApi();
  const queries = useQueryClient();
  return useMemo(() => {
    const stale = () => queries.invalidateQueries({ queryKey: CHECKOUT_CURRENT_QUERY_KEY });
    return {
      /** The slot held for the package; refused with `SLOT_TAKEN`, `PREVIOUS_CHECKOUT` and others. */
      place: async (input: CheckoutHoldInput): Promise<CheckoutHoldOutput> => {
        try {
          const held = await client.api.checkout.hold.mutate(input);
          await stale();
          return held;
        } catch (error) {
          if (errorCodeOf(error) === 'PREVIOUS_CHECKOUT') await stale();
          throw error;
        }
      },
    };
  }, [client, queries]);
}

export const freeStatusQueryKey = (track: PackageTrack) =>
  ['student', 'booking', 'freeStatus', track] as const;

/** The student's free allowance on `track`; idle until `enabled` (a programme package only). */
export function useFreeStatus(track: PackageTrack, enabled: boolean) {
  const { client } = useApi();
  return useQuery<FreeStatusOutput>({
    queryKey: freeStatusQueryKey(track),
    queryFn: () => client.api.booking.assessment.freeStatus.query({ track }),
    enabled,
  });
}

export function useBookFree(track: PackageTrack) {
  const { client } = useApi();
  const queries = useQueryClient();
  return useMemo(
    () => ({
      /** The hold booked free; refused `CONFLICT` with its cause, the allowance read again. */
      book: async (input: BookFreeInput): Promise<BookFreeOutput> => {
        try {
          const booked = await client.api.booking.assessment.bookFree.mutate(input);
          // L6-1 (deep review 3): the home and the enrollments' lists, open under the booking.
          void readAgainAfterAct(queries, []);
          return booked;
        } finally {
          await queries.invalidateQueries({ queryKey: freeStatusQueryKey(track) });
        }
      },
    }),
    [client, queries, track],
  );
}

export function useBookAgain() {
  const { client } = useApi();
  const queries = useQueryClient();
  return useMemo(
    () => ({
      /** The hold booked with no assessment; refused `CONFLICT` with its cause, the profile read again. */
      book: async (input: BookAgainInput): Promise<BookAgainOutput> => {
        try {
          const booked = await client.api.booking.programme.bookAgain.mutate(input);
          void readAgainAfterAct(queries, []);
          return booked;
        } finally {
          await queries.invalidateQueries({ queryKey: ['student', 'discovery'] });
        }
      },
    }),
    [client, queries],
  );
}
