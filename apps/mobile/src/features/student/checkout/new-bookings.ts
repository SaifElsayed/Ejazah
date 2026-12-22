// 002:T250 (SRS §3.14, DEC-165): the switch of every new booking on the phone. Off, the teacher's page
// and the booking sheet say so in place of their booking buttons, and «احجز مجددًا» is hidden; what is
// already booked is untouched. `platform.publicConfig.newBookings` says it; absent (an older server, or
// the read not in yet) reads as on, the server refusing one as well.
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { errorCodeOf, errorDetailsOf } from '../../../lib/client';
import type { ErrorMessage } from '../../../lib/error-message';
import { PUBLIC_CONFIG_QUERY_KEY, usePublicConfig } from './outcome-api';

/** Whether a new booking may start, as the server last said. */
export function useNewBookingsOpen(): boolean {
  return usePublicConfig().data?.newBookings ?? true;
}

/**
 * Reads a booking's refusal: turned off while the student was booking, it answers the line to say and
 * reads the configuration again, so the buttons follow; undefined for any other failure.
 */
export function useTurnedOffWhileBooking(): (caught: unknown) => ErrorMessage | undefined {
  const queries = useQueryClient();
  return useCallback(
    (caught) => {
      const off =
        errorCodeOf(caught) === 'CONFLICT' &&
        errorDetailsOf(caught).some(
          ({ path, code }) => path === 'switch' && code === 'new_bookings',
        );
      if (!off) return undefined;
      void queries.invalidateQueries({ queryKey: PUBLIC_CONFIG_QUERY_KEY });
      return { key: 'student.booking.newBookings.turnedOff' };
    },
    [queries],
  );
}
