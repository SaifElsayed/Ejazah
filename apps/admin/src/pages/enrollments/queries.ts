// 006:T045 of specs/006-programme (B-MW lane g; SRS DEC-125; FR-785): an enrollment's weekly times
// and time requests over the client, through TanStack Query, as the monitor reads
// (`pages/sessions/queries.ts`). The read is an audited `time_requests.viewed` on the server, so it
// is kept a little while. An action reads it again, and the monitor's enrollment beside it.
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { useAdmin } from '../../lib/admin-context';
import type { AdminClient } from '../../lib/client';

type Enrollments = AdminClient['api']['enrollments'];
export type EnrollmentTimes = Awaited<ReturnType<Enrollments['timeRequests']['query']>>;
export type AdminTime = EnrollmentTimes['times'][number];
export type AdminTimeRequest = EnrollmentTimes['requests'][number];
export type WeeklyTime = AdminTimeRequest['proposed'];

const TIMES = ['enrollments', 'timeRequests'] as const;
/** How long a read stays fresh: going back to the enrollment does not read it again at once. */
const FRESH_MS = 30_000;

export function useEnrollmentTimes(enrollmentId: string) {
  const { client } = useAdmin();
  return useQuery({
    queryKey: [...TIMES, enrollmentId],
    queryFn: () => client.api.enrollments.timeRequests.query({ enrollmentId }),
    staleTime: FRESH_MS,
  });
}

/** Reads the times and requests again, and the monitor (`sessions`), after an action. */
export function useRereadTimes(): () => Promise<void> {
  const queries = useQueryClient();
  return async () => {
    await Promise.all([
      queries.invalidateQueries({ queryKey: TIMES }),
      queries.invalidateQueries({ queryKey: ['sessions'] }),
    ]);
  };
}
